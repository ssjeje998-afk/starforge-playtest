// race.js — race state: laps, positions, the gap to the car ahead, timing,
// nitro pads, contacts and finish order. Pure math, no Phaser: the headless
// tests run whole races through this in Node.
import { stepCar, resolveContact, createCar } from './car.js';
import { aiInput, isDrafting, DIFFICULTY, MISTAKE_AHEAD_WINDOW } from './ai.js';
import { nitroPads, wrapDelta, trackCurvatureAt, PAD_HALF_LEN, PAD_HALF_WID } from './track.js';

export const TOTAL_LAPS = 3;

// Fix tip for the results screen: pure function of the run's telemetry,
// so tests can check every branch. Priority = biggest concrete loss:
// hairpin > off-track > contacts > draft > consistency.
export function pickTip(s) {
  if (s.hairpinLoss > 0.3) return { key: 'tipHairpin', params: { s: s.hairpinLoss.toFixed(1) } };
  if (s.offTrackTime > 2) return { key: 'tipOffTrack', params: { s: s.offTrackTime.toFixed(1) } };
  if (s.contacts >= 3) return { key: 'tipContact', params: { n: s.contacts } };
  if (s.draftTime < 2 && s.gapToFirst > 0.5) return { key: 'tipDraft', params: {} };
  if (s.lapTimes.length >= 2) {
    const spread = Math.max(...s.lapTimes) - Math.min(...s.lapTimes);
    if (spread > 1.5) return { key: 'tipConsistent', params: { s: spread.toFixed(1) } };
  }
  return { key: 'tipDefault', params: {} };
}

export const RIVALS = [
  // Skill spread is tight on purpose (0.97-1.00): a 0.94 back marker fell
  // 11+ s behind in a 3-lap race, alone with no draft to catch, and a good
  // player could lap them. Three seconds cover the field now.
  { name: 'Mara Voss', color: 0x18b8a6, dark: 0x0e6b60, style: 'Smooth', skill: 0.98, lineOffset: -18, seed: 2 },
  { name: 'Kenji Arai', color: 0x8b5cf6, dark: 0x5b21b6, style: 'Aggressive', skill: 1.0, lineOffset: 12, seed: 3 },
  { name: 'Lena Cruz', color: 0x84cc16, dark: 0x4d7c0f, style: 'Steady', skill: 0.97, lineOffset: 30, seed: 4 },
  { name: 'Dario Fontaine', color: 0xec4899, dark: 0x9d174d, style: 'Late braker', skill: 0.99, lineOffset: -32, seed: 5 },
];

export class RaceState {
  constructor(track, difficulty = 'pro') {
    this.track = track;
    this.difficulty = difficulty;
    this.time = 0;
    this.phase = 'countdown'; // countdown -> racing -> finished
    this.countdown = 3.2;
    this.events = [];
    this.cars = [];
    this.pads = nitroPads(track);
    // Pairs currently touching: a bump counts once, on first touch — a
    // sustained rub is 1 bump, not one per substep.
    this._touching = new Set();
    this.player = null;
    this.results = null;
    this.fastestLap = null;
    this.fastestLapBy = null;
    // Lead-change telemetry (bookkeeping only): every player position
    // change is one car passed or passed by; mistakes are the AI
    // barrier-clip events; maxAiLead is the largest lead any rival ever
    // held over the player, in seconds.
    this.mistakes = [];
    this.leadChanges = 0;
    this.playerOvertakes = 0;
    this.aiOvertakesPlayer = 0;
    this.maxAiLead = 0;
    this._lastPlayerPos = null;
    this.stageMistake = null; // ?shot=mistake: car to clip at the green light
    // Hairpin = the tightest corner on the circuit (max |curvature|): the
    // fix-tip telemetry compares every car's time through this zone.
    let hairS = 0, hairC = 0;
    for (let s = 0; s < track.total; s += 40) {
      const c = Math.abs(trackCurvatureAt(track, s));
      if (c > hairC) { hairC = c; hairS = s; }
    }
    this.hairpinS = hairS;

    // Staggered single-file grid: one car per row, 120 px apart,
    // alternating sides. The old two-per-row grid put all five cars
    // inside each other's contact range at the green light, so the first
    // 10 s of every race were a 50-bump pile-up.
    const grid = [
      { d: -45, s: 0 },
      { d: 45, s: -120 },
      { d: -45, s: -240 },
      { d: 45, s: -360 },
      { d: 0, s: -480 },
    ];
    const playerDef = {
      name: 'You', color: 0xff7a1a, dark: 0x9a3d00, style: 'Sunset Orange', skill: 1, isPlayer: true, seed: 1,
    };
    const defs = [playerDef, ...RIVALS];
    defs.forEach((def, i) => {
      const car = createCar({ ...def, s: track.total + grid[i].s, d: grid[i].d });
      car.s = ((car.s % track.total) + track.total) % track.total;
      car.gridSlot = i;
      this.cars.push(car);
    });
    this.player = this.cars[0];
    // Back markers sit just behind the line (s wraps): their first
    // crossing arms them and starts lap 1, it is not a lap.
    for (const car of this.cars) {
      car.lap = 0;
      // Armed = already past the line at the green light (the polesitter).
      // Back markers cross it a beat later: that first crossing arms them
      // and starts lap 1, it is not a lap.
      car.armed = car.s < track.total * 0.25;
    }
    // Position every car on the grid now. stepCar only runs while racing,
    // so without this the cars sit at x=0,y=0 through the countdown and
    // no car is visible at the green light. dt=0 moves nothing; it only
    // runs the final positioning block. progress is restored: back
    // markers' wrapped s would otherwise sort them first in the tower.
    for (const car of this.cars) {
      const progress = car.progress;
      stepCar(car, { throttle: 0, brake: 0, steer: 0, nitro: false }, track, 0, { baseMax: 380, draft: false });
      car.progress = progress;
    }
  }

  carAheadOf(car, maxDs, maxDd) {
    let best = null;
    let bestDs = Infinity;
    for (const other of this.cars) {
      if (other === car) continue;
      const ds = wrapDelta(other.s, car.s, this.track.total);
      if (ds > 10 && ds < maxDs && Math.abs(other.d - car.d) < maxDd && ds < bestDs) {
        best = other;
        bestDs = ds;
      }
    }
    return best;
  }

  positions() {
    const order = [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    const pos = new Map(order.map((c, i) => [c, i + 1]));
    return { order, pos };
  }

  // Gap in seconds from car to the car directly ahead of it.
  gapToAhead(car) {
    const { order, pos } = this.positions();
    const p = pos.get(car);
    if (p === 1) {
      const behind = order[1];
      if (!behind) return { seconds: 0, leading: true };
      const ds = Math.max(0, car.progress - behind.progress);
      return { seconds: ds / Math.max(140, behind.v), leading: true };
    }
    const ahead = order[p - 2];
    const ds = Math.max(0, ahead.progress - car.progress);
    return { seconds: ds / Math.max(140, car.v), leading: false };
  }

  // Gap in seconds to the car directly behind (the nearest threat).
  // seconds is null when nobody is behind (last place).
  gapToBehind(car) {
    const { order, pos } = this.positions();
    const p = pos.get(car);
    const behind = order[p]; // 0-based: order[p] sits one place behind
    if (!behind) return { seconds: null, behind: null };
    const ds = Math.max(0, car.progress - behind.progress);
    return { seconds: ds / Math.max(140, behind.v), behind };
  }

  // Distance (px, ~1 px = 1 m) to the next nitro pad ahead of the car.
  nextPadDs(car) {
    let best = null;
    for (const pad of this.pads) {
      const ds = wrapDelta(pad.s, car.s, this.track.total);
      if (ds > 0 && (best === null || ds < best)) best = ds;
    }
    return best;
  }

  update(dt, playerInput) {
    this.time += dt;
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = 'racing';
        this.events.push({ type: 'go', time: this.time });
        // Staged mistake (?shot=mistake): the lead rival clips the
        // barrier at the green light. 8 s (a real one is 1.5 s) because
        // each SwiftShader capture eats ~4 s of race time.
        if (this.stageMistake) {
          const car = this.stageMistake;
          car.mistakeT = 8.0;
          car.mistakeSide = Math.sign(trackCurvatureAt(this.track, car.s)) || 1;
          car.lastMistakeAt = 0;
          car.mistakes = (car.mistakes || 0) + 1;
          car.mistakeFired = true;
          this.stageMistake = null;
        }
        // The clock starts at the green light, so total time is the sum
        // of the lap times — the 3.2 s countdown is not part of the race.
        this.time = 0;
        for (const car of this.cars) car.lapStart = 0;
      }
      return;
    }
    if (this.phase === 'finished') return;
    const diff = DIFFICULTY[this.difficulty];
    for (const car of this.cars) {
      const input = car.isPlayer ? playerInput : aiInput(car, this, dt);
      const draft = isDrafting(car, this);
      if (draft) car.draftTime += dt;
      const prevS = car.s;
      // Chase pressure raises the AI's straight-line cap too (ai.js
      // smooths chaseBoost and uses it for the target); a car already
      // at its cap could not go faster on target alone.
      stepCar(car, input, this.track, dt, { baseMax: car.isPlayer ? diff.playerMax : diff.aiMax * (car.chaseBoost || 1), draft });
      // Fix-tip telemetry (bookkeeping only): hairpin-zone crossings and
      // time spent off the road. Never touches the physics above.
      const inZone = Math.abs(wrapDelta(car.s, this.hairpinS, this.track.total)) < 250;
      if (inZone && car.zoneEnter === null) car.zoneEnter = this.time;
      else if (!inZone && car.zoneEnter !== null) {
        car.zoneTimes.push(this.time - car.zoneEnter);
        car.zoneEnter = null;
      }
      if (car.offTrack) car.offTrackTime += dt;
      // Drift boost fired this step: surface it as an event for the scene.
      if (car.driftBoostFired) {
        car.driftBoostFired = false;
        this.events.push({ type: 'driftboost', car, time: this.time });
      }
      // Lap counting: a wrap from the far end back past s = 0.
      if (prevS > this.track.total * 0.75 && car.s < this.track.total * 0.25) {
        if (car.armed) {
          car.lap++;
          const lapTime = this.time - car.lapStart;
          car.lapStart = this.time;
          if (car.lap <= TOTAL_LAPS) {
            car.lapTimes.push(lapTime);
            if (car.bestLap === null || lapTime < car.bestLap) car.bestLap = lapTime;
            if (this.fastestLap === null || lapTime < this.fastestLap) {
              this.fastestLap = lapTime;
              this.fastestLapBy = car.name;
            }
            this.events.push({ type: 'lap', car, lap: car.lap, lapTime, time: this.time });
          }
          if (car.lap >= TOTAL_LAPS && !car.finished) {
            car.finished = true;
            car.finishTime = this.time;
            this.events.push({ type: 'finish', car, time: this.time });
          }
        } else {
          car.armed = true;
          car.lapStart = this.time;
        }
      }
      car.progress = car.lap * this.track.total + car.s;
    }
    // Mistake events: ai.js sets car.mistakeFired; the race records the
    // beat and emits the event for the scene (toast + sparks + thud).
    for (const car of this.cars) {
      if (car.mistakeFired) {
        car.mistakeFired = false;
        const gapSec = wrapDelta(car.progress, this.player.progress, this.track.total * 3) / Math.max(140, car.v);
        this.mistakes.push({ name: car.name, time: +this.time.toFixed(1), lap: car.lap, s: Math.round(car.s), aheadOfPlayer: gapSec > 0 && gapSec < MISTAKE_AHEAD_WINDOW });
        this.events.push({ type: 'mistake', car, time: this.time });
      }
    }
    // Lead-change telemetry: sample the player's position every substep.
    // Each change is one car passed or passed by. Only while the player
    // is still racing, and only after the field has sorted itself out
    // (race.time > 3): at the green light the un-armed back markers
    // still carry progress ≈ 7900 while the player sits at ~0, so they
    // sort "ahead" for the first second — phantom lead changes.
    if (this.time > 3 && !this.player.finished) {
      const { order, pos } = this.positions();
      const pPos = pos.get(this.player);
      if (this._lastPlayerPos !== null && pPos !== this._lastPlayerPos) {
        this.leadChanges++;
        if (pPos < this._lastPlayerPos) this.playerOvertakes++;
        else this.aiOvertakesPlayer++;
      }
      this._lastPlayerPos = pPos;
      if (pPos > 1) {
        const leadSec = (order[0].progress - this.player.progress) / Math.max(140, this.player.v);
        if (leadSec > this.maxAiLead) this.maxAiLead = leadSec;
      }
    }
    // Contacts: bump only, counted once per distinct bump (first touch).
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) {
        const key = i + ',' + j;
        if (resolveContact(this.cars[i], this.cars[j])) {
          if (!this._touching.has(key)) {
            this._touching.add(key);
            this.cars[i].contacts++;
            this.cars[j].contacts++;
            this.events.push({ type: 'contact', a: this.cars[i], b: this.cars[j], time: this.time });
          }
        } else {
          this._touching.delete(key);
        }
      }
    }
    // Nitro pads: crossing one refills the meter. The zone is the single
    // PAD_HALF_LEN / PAD_HALF_WID definition in track.js — the same size
    // the 3D pad glows at, so the visible pad IS the pickup zone.
    for (const pad of this.pads) {
      for (const car of this.cars) {
        if (car.padCooldown && car.padCooldown > this.time) continue;
        const ds = Math.abs(wrapDelta(car.s, pad.s, this.track.total));
        if (ds < PAD_HALF_LEN && Math.abs(car.d - pad.d) < PAD_HALF_WID) {
          car.nitro = Math.min(100, car.nitro + 25);
          car.padsHit++;
          car.padCooldown = this.time + 2;
          this.events.push({ type: 'pad', car, time: this.time });
        }
      }
    }
    if (this.player.finished && !this.results) {
      const { order, pos } = this.positions();
      const winner = order[0];
      // Time gaps for cars that have not finished yet are estimated from
      // the distance they still have to cover. The divisor is the winner's
      // AVERAGE speed (progress / finish time, ~470 px/s) — the old
      // hardcoded 140 was a leftover from the 2D game (~140 px/s) and it
      // inflated the tail gaps on the results screen 3x.
      const winnerAvg = winner.finishTime > 0 ? winner.progress / winner.finishTime : 430;
      const gapToFirst =
        this.player === winner ? 0 : (winner.progress - this.player.progress) / winnerAvg;
      this.results = {
        position: pos.get(this.player),
        totalTime: this.player.finishTime,
        bestLap: this.player.bestLap,
        lapTimes: [...this.player.lapTimes],
        fastestLap: this.fastestLap,
        fastestLapBy: this.fastestLapBy,
        gapToFirst,
        // Race drama, for the probe and the results screen: lead changes,
        // AI passes of the player, the biggest rival lead, and every
        // barrier-clip mistake with its context.
        raceStats: {
          leadChanges: this.leadChanges,
          playerOvertakes: this.playerOvertakes,
          aiOvertakesPlayer: this.aiOvertakesPlayer,
          maxAiLead: +this.maxAiLead.toFixed(2),
          mistakes: this.mistakes.map((m) => ({ ...m })),
        },
        tipStats: {
          hairpinLoss: (() => {
            const zoneBest = (c) => (c.zoneTimes.length ? Math.min(...c.zoneTimes) : null);
            const playerZone = zoneBest(this.player);
            let bestZone = null;
            for (const c of this.cars) {
              const z = zoneBest(c);
              if (z !== null && (bestZone === null || z < bestZone)) bestZone = z;
            }
            return (playerZone !== null && bestZone !== null)
              ? Math.max(0, playerZone - bestZone) : 0;
          })(),
          offTrackTime: this.player.offTrackTime || 0,
          contacts: this.player.contacts,
          draftTime: this.player.draftTime,
          padsHit: this.player.padsHit,
          lapTimes: [...this.player.lapTimes],
          bestLap: this.player.bestLap,
          gapToFirst,
        },
        order: order.map((c) => ({
          name: c.name,
          color: c.color,
          finished: c.finished,
          finishTime: c.finishTime,
          // Clamped at 0: a later finisher's progress can overshoot the
          // winner's frozen progress by a hair, which used to print
          // "-0.0s". Finished cars use their exact time gap; unfinished
          // cars get the distance / winner-average-speed estimate.
          gap: c === winner ? 0
            : c.finished ? Math.max(0, c.finishTime - winner.finishTime)
            : Math.max(0, (winner.progress - c.progress) / winnerAvg),
          bestLap: c.bestLap,
        })),
      };
      this.phase = 'finished';
      this.events.push({ type: 'results', time: this.time });
    }
  }

  drainEvents() {
    const ev = this.events;
    this.events = [];
    return ev;
  }
}
