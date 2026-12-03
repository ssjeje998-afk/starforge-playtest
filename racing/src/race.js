// race.js — race state: laps, positions, the gap to the car ahead, timing,
// nitro pads, contacts and finish order. Pure math, no Phaser: the headless
// tests run whole races through this in Node.
import { stepCar, resolveContact, createCar } from './car.js';
import { aiInput, isDrafting, DIFFICULTY } from './ai.js';
import { nitroPads, wrapDelta, trackCurvatureAt, PAD_HALF_LEN, PAD_HALF_WID } from './track.js';

export const TOTAL_LAPS = 3;

// The fix tip for the results screen: a pure function of the run's
// telemetry, so the headless tests can check every branch. Priority is the
// biggest concrete loss: hairpin > off-track > contacts > draft > consistency.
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
  // 11+ s behind in a 3-lap race — alone, with no draft to catch — and a
  // good player could lap them. Three seconds cover the field now.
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
    // Hairpin = the tightest corner on the circuit (max |curvature|): the
    // fix-tip telemetry compares every car's time through this zone.
    let hairS = 0, hairC = 0;
    for (let s = 0; s < track.total; s += 40) {
      const c = Math.abs(trackCurvatureAt(track, s));
      if (c > hairC) { hairC = c; hairS = s; }
    }
    this.hairpinS = hairS;

    // Staggered single-file grid: one car per row, 120 px apart,
    // alternating sides. The old two-per-row grid (rows 70 px apart) put
    // all five cars inside each other's contact range at the green light,
    // so the first 10 s of every race were a 50-bump pile-up while they
    // converged on the racing line. A staggered grid is also how a real
    // race starts — the field sorts itself out down the start straight
    // instead of in the first corner.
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
    // Stagger the grid so nobody starts overlapped: s wraps, so place the
    // back markers just behind the line and count their first crossing as
    // the race start, not a lap.
    for (const car of this.cars) {
      car.lap = 0;
      // Armed = already past the line at the green light (the polesitter).
      // Back markers cross it a beat later: that first crossing arms them
      // and starts lap 1, it is not a lap.
      car.armed = car.s < track.total * 0.25;
    }
    // Position every car on the grid now. stepCar only runs while racing,
    // so without this the cars sit at x=0,y=0 (world corner) through the
    // whole countdown: the camera follows the player sprite there instead
    // of the start line, and no car is visible at the green light. dt=0
    // moves nothing; it only runs the final positioning block. progress is
    // restored: back markers' wrapped s would otherwise sort them first
    // in the tower / gap display before the race starts.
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
      stepCar(car, input, this.track, dt, { baseMax: car.isPlayer ? diff.playerMax : diff.aiMax, draft });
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
      // AVERAGE speed (progress / finish time, ~470 px/s here) — the old
      // hardcoded 140 was a leftover from the 2D game, where cars ran at
      // ~140 px/s, and it inflated the tail gaps on the results screen 3x
      // (a real 2.6 s gap printed as 8.0 s).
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
          // winner's frozen progress by a hair, which used to print "-0.0s".
          // Finished cars use their exact time gap; unfinished cars get the
          // distance-to-cover / winner-average-speed estimate (see above).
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
