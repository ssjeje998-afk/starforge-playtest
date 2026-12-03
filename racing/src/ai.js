// ai.js — rival drivers: skill (target pace), style (braking, width) and
// personality offset. They follow the ideal line, brake for corners, use
// nitro on straights, dodge the car ahead with a visible telegraph wobble
// first, and rubber-band gently so the field stays close but a good driver
// can still win. Pure math, no Phaser.
import { cornerSpeedLimit, idealLineAt, trackCurvatureAt, wrapDelta } from './track.js';

// Pace design (2026-12-03, probe-tuned, not guessed: the AI brain driving
// the player car is the "competent player" proxy — these numbers make it
// contested on Pro, winning by a few seconds on Rookie, struggling on
// Legend). aiMax: rivals' straight-line cap — ABOVE the player's on
// Pro/Legend (405/418 vs 395/410), so the player wins with nitro/draft
// craft, not a faster car. chaseBoost/chaseEase: chase pressure vs the
// PLAYER (user feedback 17:33) — a rival behind drives harder the further
// back it is (full boost at 3+ s back), a rival ahead eases off (full ease
// at 1.5+ s ahead), so it CAN pass you but holds a small lead you can
// fight back against. The old ±2500 px band only rescued a rival a lap
// down; it never made the field feel close. The multiplier is smoothed
// in aiInput (~0.8/s) and applies to BOTH target and cap — a car already
// at its cap cannot go faster on target alone.
export const DIFFICULTY = {
  rookie: { label: 'Rookie', aiPace: 0.88, aiMax: 380, playerMax: 380, chaseBoost: 0.05, chaseEase: 0.05 },
  pro: { label: 'Pro', aiPace: 1.02, aiMax: 405, playerMax: 395, chaseBoost: 0.08, chaseEase: 0.08 },
  legend: { label: 'Legend', aiPace: 1.07, aiMax: 418, playerMax: 410, chaseBoost: 0.10, chaseEase: 0.10 },
};

// Chase-pressure multiplier for one gap (seconds, negative = behind).
// Bounded: ramps over gap seconds, never exceeds ±boost/ease — no
// teleporting, no obvious cheating. Pure, so tests can pin every point.
export function chaseMultiplier(gapSec, diff) {
  if (gapSec <= 0) {
    const k = Math.max(0, Math.min(1, -gapSec / 3));
    return 1 + diff.chaseBoost * k;
  }
  const k = Math.max(0, Math.min(1, gapSec / 1.5));
  return 1 - diff.chaseEase * k;
}

// Deterministic roll in [0,1): hash of (seed, corner bucket, lap).
// Same race, same mistakes — builds stay byte-identical, tests can
// reproduce any race exactly.
export function mistakeRoll(seed, cornerBucket, lap) {
  let h = (seed * 2654435761 + cornerBucket * 40503 + lap * 97) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

// How far ahead of the player a rival counts as "just ahead" for the
// mistake bonus (and the race record): close enough that its error hands
// the player a re-pass, not a distant incident.
export const MISTAKE_AHEAD_WINDOW = 2.0;

// Per-corner-entry chance an AI car overcooks the corner and clips the
// barrier (2026-12-03, user feedback 17:34: the lead-change loop — AI
// passes you, AI errs, you pass it back). Organic, not a handout: it
// fires for every AI car, against each other too. +7% just ahead of the
// player, x1.5 while pushing hard on chase boost (chasing hard overcooks
// corners). Never mid-pass, never twice within 8 s, never above 20% —
// the AI must still be able to win.
export function mistakeChance(car, race) {
  if (car.isPlayer || car.finished) return 0;
  if (car.avoidSide !== 0) return 0;
  if (car.mistakeT > 0) return 0;
  if (race.time - (car.lastMistakeAt ?? -999) < 8) return 0;
  let p = 0.06;
  const player = race.player;
  if (player && !player.finished) {
    const gapSec = wrapDelta(car.progress, player.progress, race.track.total * 3) / Math.max(140, car.v);
    if (gapSec > 0 && gapSec < MISTAKE_AHEAD_WINDOW) p += 0.07;
  }
  if ((car.chaseBoost || 1) > 1.05) p *= 1.5;
  return Math.min(p, 0.20);
}

export function aiInput(car, race, dt) {
  const track = race.track;
  const diff = DIFFICULTY[race.difficulty];
  const ahead = trackCurvatureAt(track, car.s + 150);

  // Chase pressure: the multiplier chases its target at ~0.8/s, so it
  // ramps over ~1.5 s instead of jumping. Applies to target AND cap
  // (race.js passes the same value to stepCar). The player never gets
  // it — rivals chase the player, not the other way round; in AUTO the
  // player brain runs through here too, so the guard is isPlayer.
  if (!car.isPlayer && race.player && !race.player.finished) {
    const gapPx = wrapDelta(car.progress, race.player.progress, track.total * 3);
    const gapSec = gapPx / Math.max(140, car.v);
    const want = chaseMultiplier(gapSec, diff);
    car.chaseBoost += (want - car.chaseBoost) * Math.min(1, dt * 0.8);
  } else {
    car.chaseBoost += (1 - car.chaseBoost) * Math.min(1, dt * 0.8);
  }
  const cap = diff.aiMax * car.chaseBoost;
  const limit = cornerSpeedLimit(track, car.s + 150, cap * car.skill);
  let target = Math.min(cap * car.skill, limit * 1.02);
  target *= diff.aiPace;

  // Mistake roll: once per corner entry (rising edge of |curvature|),
  // only while carrying speed. The roll is a hash, so it is stable per
  // race and needs no RNG state.
  const inCornerNow = Math.abs(ahead) > 0.0012 && car.v > 250;
  if (inCornerNow && !car.inCorner && car.mistakeT <= 0) {
    const bucket = Math.floor(car.s / 200);
    if (mistakeRoll(car.seed, bucket, car.lap) < mistakeChance(car, race)) {
      car.mistakeT = 1.5;
      car.mistakeSide = Math.sign(ahead) || 1;
      car.lastMistakeAt = race.time;
      car.mistakes = (car.mistakes || 0) + 1;
      car.mistakeFired = true;
    }
  }
  car.inCorner = inCornerNow;

  // Mid-mistake the driver lifts off (target x0.65) and runs wide — the
  // line override below steers them to the outside of the corner, past
  // the road edge into the runoff, where stepCar scrubs their speed.
  // No pass attempts and no nitro while a mistake is running.
  if (car.mistakeT > 0) {
    car.mistakeT -= dt;
    // mistakeTarget lets screenshot staging hold the car ahead longer
    // (0.85); real mistakes use 0.65.
    target *= car.mistakeTarget || 0.65;
  }

  // Don't ram: if a car is close ahead in our lane and we are faster than
  // it, lift off and sit in its draft (the draft is worth +8% anyway)
  // instead of driving into its bumper. This only applies while we are
  // NOT committed to a pass (avoidSide set) — mid-pass the leader is
  // beside us, not ahead of us.
  const closeAhead = race.carAheadOf(car, 110, 45);
  if (closeAhead && car.avoidSide === 0 && car.v > closeAhead.v) {
    target = Math.min(target, closeAhead.v * 0.98);
  }

  // Telegraph: when a car appears ahead in our lane, wobble for a beat,
  // then commit to one side — overtakes are always readable. Two real
  // bugs lived here (2026-12-03, found by instrumenting the probe): (1)
  // the old code re-armed the telegraph in the same frame it expired, so
  // the commit branch could never fire — every rival spent the whole race
  // wobbling ±10 px and never moving aside (telegraph > 0 on ~3400 of
  // 3694 steps, ZERO commits). It is now a real countdown: it arms once
  // per fresh encounter and the commit fires in the frame it expires. (2)
  // Clearing the commit when "nobody is ahead" is exactly wrong — that is
  // true while you are ALONGSIDE the car you are passing, so the AI
  // steered back into it mid-pass. The commit is tied to the car being
  // passed: it lasts until that car is 60 px BEHIND us, or 4 s expires.
  let avoid = 0;
  const aheadCar = race.carAheadOf(car, 240, 55);
  if (car.mistakeT > 0) {
    // Running wide: no pass attempts while the driver is off the road.
  } else if (car.avoidSide !== 0) {
    if (car.passTarget) {
      const rel = wrapDelta(car.passTarget.s, car.s, track.total);
      if (rel < -60) { car.avoidSide = 0; car.passTarget = null; car.avoidTimer = 0; }
    }
    if (car.avoidSide !== 0) {
      avoid = car.avoidSide * 70;
      car.avoidTimer = (car.avoidTimer || 0) - dt;
      if (car.avoidTimer <= 0) { car.avoidSide = 0; car.passTarget = null; }
      // Commit to the pass: a small lift while alongside, so the move
      // completes instead of stalling into a side-by-side grind.
      target *= 1.04;
    }
  } else if (aheadCar) {
    if (car.telegraph > 0) {
      car.telegraph -= dt;
      avoid = Math.sin(race.time * 14 + car.seed * 7) * 10;
      if (car.telegraph <= 0) {
        // Commit — but only to a side that is actually clear. The old
        // code always went toward the centre, blind to traffic: in a
        // train that meant swinging into the next "lane" and contacts
        // exploded (player 81 -> 768 bumps). Preferred side is toward
        // the centre; if it is occupied within 220 px ahead, take the
        // other side; if both are occupied, wait 1.2 s in the draft and
        // look again (telegraph < 0 is the wait timer).
        const sideClear = (s) => {
          const dCenter = car.d + s * 70;
          for (const other of race.cars) {
            if (other === car) continue;
            const ds = wrapDelta(other.s, car.s, track.total);
            if (ds > 0 && ds < 220 && Math.abs(other.d - dCenter) < 45) return false;
          }
          return true;
        };
        const pref = car.d > 0 ? -1 : 1;
        if (sideClear(pref)) car.avoidSide = pref;
        else if (sideClear(-pref)) car.avoidSide = -pref;
        else car.telegraph = -1.2; // both sides blocked: wait in the draft
        if (car.avoidSide !== 0) {
          car.passTarget = aheadCar;
          car.avoidTimer = 4.0;
        }
      }
    } else if (car.telegraph < 0) {
      car.telegraph += dt; // waiting for a clear side
    } else {
      // Fresh encounter (telegraph idle at 0): start the wobble.
      car.telegraph = 0.4;
    }
  } else {
    // Lane clear and not committed: a stale telegraph must not survive
    // to shorten the next encounter's warning.
    car.telegraph = 0;
  }

  // Personal space: the racing line is shared, and the rivals' fixed
  // lineOffsets (-32..+30) put two cars within contact distance (dd < 36)
  // whenever they are near — so a bunched field ground along itself for
  // hundreds of bumps a race. Now every car repels laterally from any car
  // within ~130 px along the track and 70 px across it, so the field
  // settles into staggered slots. The repulsion is symmetric (both cars
  // move apart) and keeps working in corners, where the ideal line swings
  // and fixed offsets converge.
  let repel = 0;
  for (const other of race.cars) {
    if (other === car) continue;
    const ds = wrapDelta(other.s, car.s, track.total);
    const dd = other.d - car.d;
    if (Math.abs(ds) < 130 && Math.abs(dd) < 70) {
      repel += (dd >= 0 ? -1 : 1) * (1 - Math.abs(dd) / 70) * 55;
    }
  }

  let line = Math.max(-80, Math.min(80,
    idealLineAt(track, car.s + 70) + car.lineOffset + avoid + repel));
  // Mid-mistake the car runs wide: the line target leaves the road
  // (HALF_WIDTH 95) for the runoff, past the barrier line.
  if (car.mistakeT > 0) line = car.mistakeSide * 150;
  const steer = Math.max(-1, Math.min(1, (line - car.d) / 42 + Math.sin(race.time * 0.6 + car.seed * 9) * 0.06));
  const throttle = car.v < target ? 1 : 0;
  const brake = car.v > target * 1.12 ? 1 : 0;
  const straightAhead = Math.abs(ahead) < 0.0012;
  // Nitro: spend it once the meter is past 60, not only when it is nearly
  // full — and on a straight you may nitro to close on a car that is still
  // a little way ahead (only a car right in front blocks it).
  const aheadDs = aheadCar ? wrapDelta(aheadCar.s, car.s, track.total) : Infinity;
  const nitro = car.nitro > 60 && straightAhead && car.v > 300 && aheadDs > 120 && car.mistakeT <= 0;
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
