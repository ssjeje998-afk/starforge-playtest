// race.js — race state: laps, positions, the gap to the car ahead, timing,
// nitro pads, contacts and finish order. Pure math, no Phaser: the headless
// tests run whole races through this in Node.
import { stepCar, resolveContact, createCar } from './car.js';
import { aiInput, isDrafting, DIFFICULTY } from './ai.js';
import { nitroPads, wrapDelta } from './track.js';

export const TOTAL_LAPS = 3;

export const RIVALS = [
  { name: 'Mara Voss', color: 0x18b8a6, dark: 0x0e6b60, style: 'Smooth', skill: 0.97, lineOffset: -18, seed: 2 },
  { name: 'Kenji Arai', color: 0x8b5cf6, dark: 0x5b21b6, style: 'Aggressive', skill: 1.0, lineOffset: 12, seed: 3 },
  { name: 'Lena Cruz', color: 0x84cc16, dark: 0x4d7c0f, style: 'Steady', skill: 0.94, lineOffset: 30, seed: 4 },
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
    this.player = null;
    this.results = null;
    this.fastestLap = null;
    this.fastestLapBy = null;

    const grid = [
      { d: -45, s: 0 },
      { d: 45, s: 0 },
      { d: -45, s: -70 },
      { d: 45, s: -70 },
      { d: 0, s: -140 },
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
      stepCar(car, input, this.track, dt, { baseMax: car.isPlayer ? diff.playerMax : 380, draft });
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
    // Contacts: bump only.
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) {
        if (resolveContact(this.cars[i], this.cars[j])) {
          this.events.push({ type: 'contact', a: this.cars[i], b: this.cars[j], time: this.time });
        }
      }
    }
    // Nitro pads: crossing one refills the meter.
    for (const pad of this.pads) {
      for (const car of this.cars) {
        if (car.padCooldown && car.padCooldown > this.time) continue;
        const ds = Math.abs(wrapDelta(car.s, pad.s, this.track.total));
        if (ds < 34 && Math.abs(car.d - pad.d) < 60) {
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
      const gapToFirst =
        this.player === winner ? 0 : (winner.progress - this.player.progress) / Math.max(140, this.player.v);
      this.results = {
        position: pos.get(this.player),
        totalTime: this.player.finishTime,
        bestLap: this.player.bestLap,
        lapTimes: [...this.player.lapTimes],
        fastestLap: this.fastestLap,
        fastestLapBy: this.fastestLapBy,
        gapToFirst,
        order: order.map((c) => ({
          name: c.name,
          color: c.color,
          finished: c.finished,
          finishTime: c.finishTime,
          gap: c === winner ? 0 : (winner.progress - c.progress) / 140,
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
