// ai.js — rival drivers. Each has a skill (target pace), a style (how early
// they brake, how wide they run) and a personality offset. They follow the
// ideal line, brake for corners, use nitro on straights, dodge the car ahead
// with a visible telegraph wobble first, and rubber-band gently so the field
// stays close but a good driver can still win. Pure math, no Phaser.
import { cornerSpeedLimit, idealLineAt, trackCurvatureAt, wrapDelta } from './track.js';

export const DIFFICULTY = {
  rookie: { label: 'Rookie', aiPace: 0.86, playerMax: 380 },
  pro: { label: 'Pro', aiPace: 0.95, playerMax: 395 },
  legend: { label: 'Legend', aiPace: 1.04, playerMax: 410 },
};

export function aiInput(car, race, dt) {
  const track = race.track;
  const diff = DIFFICULTY[race.difficulty];
  const ahead = trackCurvatureAt(track, car.s + 150);
  const limit = cornerSpeedLimit(track, car.s + 150, 380 * car.skill);
  let target = Math.min(380 * car.skill, limit * 1.02);

  // Rubber-band: rivals ahead of the player ease off a touch, rivals behind
  // push a touch harder. The gap never runs away in either direction.
  const player = race.player;
  if (player && car !== player && !player.finished) {
    const gap = wrapDelta(car.progress, player.progress, track.total * 3);
    if (gap > 700) target *= 0.93;
    else if (gap < -700) target *= 1.07;
  }
  target *= diff.aiPace;

  // Telegraph: when a car appears ahead in our lane, wobble for a beat, then
  // commit to one side. Overtakes are always readable.
  let avoid = 0;
  const aheadCar = race.carAheadOf(car, 240, 55);
  if (aheadCar) {
    if (car.telegraph <= 0 && car.avoidSide === 0) car.telegraph = 0.9;
    if (car.telegraph > 0) {
      car.telegraph -= dt;
      avoid = Math.sin(race.time * 14 + car.seed * 7) * 12;
    } else if (car.avoidSide === 0) {
      car.avoidSide = car.d > 0 ? -1 : 1;
      car.avoidTimer = 1.6;
    }
  }
  if (car.avoidSide !== 0) {
    avoid = car.avoidSide * 62;
    car.avoidTimer = (car.avoidTimer || 0) - dt;
    if (car.avoidTimer <= 0) car.avoidSide = 0;
  }

  const line = idealLineAt(track, car.s + 70) + car.lineOffset + avoid;
  const steer = Math.max(-1, Math.min(1, (line - car.d) / 42 + Math.sin(race.time * 0.6 + car.seed * 9) * 0.06));
  const throttle = car.v < target ? 1 : 0;
  const brake = car.v > target * 1.12 ? 1 : 0;
  const straightAhead = Math.abs(ahead) < 0.0012;
  const nitro = car.nitro > 85 && straightAhead && car.v > 300 && !aheadCar;
  return { throttle, brake, steer, nitro };
}

// Slipstream: a car directly behind a rival within ~280 px, roughly in line,
// gets a tow. Returns true when car is drafting anyone.
export function isDrafting(car, race) {
  for (const other of race.cars) {
    if (other === car) continue;
    const ds = wrapDelta(other.s, car.s, race.track.total);
    if (ds > 20 && ds < 300 && Math.abs(other.d - car.d) < 75) return true;
  }
  return false;
}
