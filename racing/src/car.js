// car.js — one car's physics on the rail model: distance-along-track (s),
// lateral offset (d), speed (v). Steering moves the car across the track,
// braking early pays off in corners, going wide costs speed but never stops
// the car. Pure math, no Phaser: the headless tests import this in Node.
import { trackPointAt, trackCurvatureAt, cornerSpeedLimit, idealLineAt, HALF_WIDTH, RUNOFF } from './track.js';

export const KMH_PER_PXS = 0.6;

export function createCar(def) {
  return {
    name: def.name,
    color: def.color,
    dark: def.dark,
    style: def.style,
    skill: def.skill,
    isPlayer: !!def.isPlayer,
    s: def.s || 0,
    d: def.d || 0,
    v: 0,
    vd: 0,
    nitro: 100,
    nitroActive: false,
    drafting: false,
    offTrack: false,
    drift: 0,
    // Drift boost (KartRider-style): steering hard at speed charges the
    // meter; a full meter fires a short speed boost automatically.
    driftCharge: 0,
    driftBoostT: 0,
    driftBoostFired: false,
    lap: 0,
    lapStart: 0,
    lapTimes: [],
    bestLap: null,
    finished: false,
    finishTime: null,
    progress: 0,
    x: 0,
    y: 0,
    angle: 0,
    seed: def.seed || 1,
    lineOffset: def.lineOffset || 0,
    avoidSide: 0,
    avoidTimer: 0,
    passTarget: null,
    telegraph: 0,
    // Chase pressure (ai.js): smoothed pace multiplier vs the player.
    chaseBoost: 1,
    // AI mistake (ai.js): seconds left running wide, outside of the
    // corner, and the corner-entry edge flag. mistakeFired is consumed
    // by race.js; lastMistakeAt enforces the 8 s cooldown.
    mistakeT: 0,
    mistakeSide: 0,
    mistakeFired: false,
    inCorner: false,
    lastMistakeAt: -999,
    mistakes: 0,
    padsHit: 0,
    draftTime: 0,
    contacts: 0,
    lastLapAt: 0,
    // Fix-tip telemetry (bookkeeping only, no physics): time spent off the
    // road, and time spent inside the hairpin zone per crossing.
    offTrackTime: 0,
    zoneEnter: null,
    zoneTimes: [],
  };
}

// Drift multiplier tier (top-bar value, visible before the player acts):
// charge < 1/3 -> x1, < 2/3 -> x2, full or boosting -> x3.
export function driftTier(charge, boostT) {
  if (boostT > 0) return 3;
  if (charge >= 0.66) return 3;
  if (charge >= 0.33) return 2;
  if (charge > 0.02) return 1;
  return 0;
}

// input: { throttle 0..1, brake 0..1, steer -1..1, nitro bool }
// opts: { baseMax, draft bool, time }
export function stepCar(car, input, track, dt, opts) {
  const baseMax = opts.baseMax;
  const limit = cornerSpeedLimit(track, car.s + 90, baseMax);
  const ideal = idealLineAt(track, car.s + 60);
  const curvature = trackCurvatureAt(track, car.s);
  const onLine = Math.abs(car.d - ideal) < 28;
  let maxSpeed = limit;
  if (onLine) maxSpeed *= 1.05;
  if (opts.draft) maxSpeed *= 1.08;
  car.drafting = !!opts.draft;

  car.offTrack = Math.abs(car.d) > HALF_WIDTH;
  const grip = car.offTrack ? 0.45 : 1;
  if (car.offTrack) maxSpeed *= 0.55;

  car.nitroActive = false;
  if (input.nitro && car.nitro > 1 && car.v > 60) {
    car.nitroActive = true;
    car.nitro = Math.max(0, car.nitro - 38 * dt);
    maxSpeed += 120;
  } else {
    car.nitro = Math.min(100, car.nitro + 6 * dt);
  }

  // Drift boost: hard steering at speed charges the meter (~1.6 s of
  // continuous drift); a full meter fires a 1.4 s boost automatically.
  // The charge decays fast when not drifting, so it rewards holding a
  // drift through a corner, not wiggling the wheel on a straight.
  const drifting = Math.abs(input.steer) * Math.max(0, car.v) / baseMax > 0.55 && car.v > 240;
  if (car.driftBoostT > 0) {
    car.driftBoostT -= dt;
    maxSpeed += 90;
  } else if (drifting) {
    car.driftCharge += dt / 1.6;
    if (car.driftCharge >= 1) {
      car.driftCharge = 0;
      car.driftBoostT = 1.4;
      car.driftBoostFired = true;
      maxSpeed += 90;
    }
  } else {
    car.driftCharge = Math.max(0, car.driftCharge - dt * 0.8);
  }

  const accel = (input.throttle * 470 + (car.nitroActive ? 300 : 0) + (car.driftBoostT > 0 ? 200 : 0)) * grip;
  car.v += accel * dt;
  if (input.brake > 0) {
    car.v -= 820 * input.brake * dt;
    if (car.v < -130) car.v = -130;
  }
  // Rolling + aero drag, and a soft cap at maxSpeed.
  car.v -= car.v * 0.1 * dt + Math.sign(car.v) * 0.00012 * car.v * car.v * dt;
  if (car.v > maxSpeed) car.v += (maxSpeed - car.v) * Math.min(1, 1.6 * dt);

  // Too fast for the corner: the car washes wide and scrubs speed.
  const excess = car.v - limit;
  if (excess > 0 && car.v > 0) {
    const push = Math.sign(curvature) || 1;
    car.vd -= push * excess * 1.15 * dt;
    car.v -= excess * 0.3 * dt;
  }

  // Steering: lateral velocity target grows with speed; hard steering at
  // speed is a drift (visual + a little extra scrub).
  const steerTarget = input.steer * (150 + 0.42 * Math.max(0, car.v));
  car.vd += (steerTarget - car.vd) * Math.min(1, 5.5 * dt);
  car.d += car.vd * dt;
  const dMax = HALF_WIDTH + RUNOFF;
  if (car.d > dMax) {
    car.d = dMax;
    car.vd = Math.min(0, car.vd);
    car.v *= 1 - 0.45 * dt;
  } else if (car.d < -dMax) {
    car.d = -dMax;
    car.vd = Math.max(0, car.vd);
    car.v *= 1 - 0.45 * dt;
  }
  car.drift = Math.abs(input.steer) * Math.max(0, car.v) / baseMax;

  car.s += car.v * dt;
  if (car.s < 0) car.s = 0;
  if (car.s >= track.total) car.s -= track.total;
  car.progress = car.lap * track.total + car.s;

  const p = trackPointAt(track, car.s);
  const nx = -Math.sin(p.angle);
  const ny = Math.cos(p.angle);
  car.x = p.x + nx * car.d;
  car.y = p.y + ny * car.d;
  // Heading = track tangent + a tilt from lateral velocity (drift look).
  car.angle = p.angle + Math.atan2(car.vd, Math.max(120, Math.abs(car.v))) * 0.55;
  if (car.v < -5) car.angle = p.angle + Math.PI;
  return car;
}

// Bump only: push two overlapping cars apart laterally and trade a
// little speed. Nobody ever gets stuck or spun out. The separation is
// GENTLE on purpose (4 px per substep per car, faster car keeps 85% of
// the speed difference): the old values (14 px, 60%) were violent — a
// touch shoved the cars 28 px apart in one substep, so the "distinct
// bump" counter saw touch-separate-retouch cycles at ~10 Hz and a race
// reported 60-400 bumps, and the outside car got flung into the runoff
// by the shove itself. Gentle: a rub separates in ~0.15 s and counts as
// the one bump it is, and rubbing still costs speed.
export function resolveContact(a, b) {
  const ds = Math.abs(a.s - b.s);
  const dd = Math.abs(a.d - b.d);
  if (ds > 52 || dd > 36) return false;
  const dir = a.d >= b.d ? 1 : -1;
  a.d += dir * 4;
  b.d -= dir * 4;
  const avg = (a.v + b.v) / 2;
  a.v = avg + (a.v - avg) * 0.85;
  b.v = avg + (b.v - avg) * 0.85;
  // No counter here: race.js counts distinct bumps (first touch only), so
  // a sustained rub is 1 bump, not 30 (one per substep).
  return true;
}

export function speedKmh(car) {
  return Math.max(0, Math.round(Math.abs(car.v) * KMH_PER_PXS));
}
