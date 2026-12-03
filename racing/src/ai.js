// ai.js — rival drivers: skill, style, personality. Follow the ideal
// line, brake for corners, nitro on straights, telegraph then dodge the
// car ahead, rubber-band so the field stays close. Pure math, no Phaser.
import { cornerSpeedLimit, idealLineAt, trackCurvatureAt, wrapDelta } from './track.js';

// Pace design: aiMax is ABOVE the player's on Pro/Legend, so the player
// wins with nitro/draft craft, not a faster car. chaseBoost/chaseEase:
// a rival behind drives harder the further back it is (full boost at
// 3+ s), a rival ahead eases off (full ease at 1.5+ s).
export const DIFFICULTY = {
  rookie: { label: 'Rookie', aiPace: 0.80, aiMax: 380, playerMax: 380, chaseBoost: 0.10, chaseEase: 0.12, corner: 1.05, hyst: 1.12, nitroMin: 60 },
  pro: { label: 'Pro', aiPace: 1.02, aiMax: 405, playerMax: 395, chaseBoost: 0.30, chaseEase: 0.07, corner: 1.5, hyst: 1.5, nitroMin: 1 },
  legend: { label: 'Legend', aiPace: 1.07, aiMax: 418, playerMax: 410, chaseBoost: 0.35, chaseEase: 0.08, corner: 1.6, hyst: 1.6, nitroMin: 1 },
};

// Chase-pressure multiplier for one gap (seconds, negative = behind).
// Bounded, ramps over gap seconds, never exceeds ±boost/ease. Pure, so
// tests can pin every point. Full boost at 3 s back: the ramp is the
// discriminator — a small gap means a small boost, a big gap a big one.
export function chaseMultiplier(gapSec, diff) {
  if (gapSec <= 0) {
    const k = Math.max(0, Math.min(1, -gapSec / 3));
    return 1 + diff.chaseBoost * k;
  }
  const k = Math.max(0, Math.min(1, gapSec / 1.5));
  return 1 - diff.chaseEase * k;
}

// Pace floor: extra boost from the player's average speed since GO.
// The gap alone cannot tell a fast player from a slow one; the average
// speed can (fast ~460 px/s, AUTO ~430). Pure, so tests can pin it.
export function paceFloor(playerAvg, aiMax) {
  return Math.max(0, Math.min(0.15, playerAvg / (aiMax * 1.06) - 1));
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
// barrier (the lead-change loop: AI passes you, AI errs, you pass it
// back). +10% just ahead of the player, x1.5 while pushing hard on chase
// boost. Never mid-pass, never twice within 8 s, never above 25%.
export function mistakeChance(car, race) {
  if (car.isPlayer || car.finished) return 0;
  if (car.avoidSide !== 0) return 0;
  if (car.mistakeT > 0) return 0;
  if (race.time - (car.lastMistakeAt ?? -999) < 8) return 0;
  let p = 0.06;
  const player = race.player;
  if (player && !player.finished) {
    const gapSec = wrapDelta(car.progress, player.progress, race.track.total * 3) / Math.max(140, car.v);
    if (gapSec > 0 && gapSec < MISTAKE_AHEAD_WINDOW) p += 0.10;
  }
  if ((car.chaseBoost || 1) > 1.05) p *= 1.5;
  return Math.min(p, 0.25);
}

export function aiInput(car, race, dt) {
  const track = race.track;
  const diff = DIFFICULTY[race.difficulty];
  const ahead = trackCurvatureAt(track, car.s + 150);

  // Chase pressure: the multiplier chases its target at ~0.8/s (no
  // jumps). Applies to target AND cap. The player never gets it — the
  // guard is isPlayer (in AUTO the player brain runs through here too).
  if (!car.isPlayer && race.player && !race.player.finished) {
    const gapPx = wrapDelta(car.progress, race.player.progress, track.total * 3);
    const gapSec = gapPx / Math.max(140, car.v);
    let want = chaseMultiplier(gapSec, diff);
    // Pace floor: when behind and the player is genuinely fast, hold at
    // least that extra boost, so the AI can match corner pace and finish
    // a pass. Never overrides the ease: only while behind.
    if (gapSec <= 0 && race.time > 5) {
      const extra = paceFloor(race.player.progress / race.time, diff.aiMax);
      if (1 + extra > want) want = 1 + extra;
    }
    car.chaseBoost += (want - car.chaseBoost) * Math.min(1, dt * 0.8);
  } else {
    car.chaseBoost += (1 - car.chaseBoost) * Math.min(1, dt * 0.8);
  }
  const cap = diff.aiMax * car.chaseBoost;
  const limit = cornerSpeedLimit(track, car.s + 150, cap * car.skill);
  let target = Math.min(cap * car.skill, limit * diff.corner);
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

  // Mid-mistake the driver lifts off (target x0.65) and runs wide into
  // the runoff, where stepCar scrubs their speed. No passes, no nitro.
  if (car.mistakeT > 0) {
    car.mistakeT -= dt;
    // mistakeTarget lets screenshot staging hold the car ahead longer
    // (0.85); real mistakes use 0.65.
    target *= car.mistakeTarget || 0.65;
  }

  // Don't ram: if a car is close ahead in our lane and we are faster,
  // lift off and sit in its draft instead of driving into its bumper.
  // Only while NOT committed to a pass (avoidSide set).
  const closeAhead = race.carAheadOf(car, 110, 45);
  if (closeAhead && car.avoidSide === 0 && car.v > closeAhead.v) {
    target = Math.min(target, closeAhead.v * 0.94);
  }

  // Telegraph: wobble for a beat, then commit to one side. The commit
  // lasts until the passed car is 60 px BEHIND us, or 4 s expires.
  let avoid = 0;
  // Telegraph range is WIDE (80 px): personal-space repulsion pushes a
  // chasing car ~70 px aside, outside the old 55 px window — the AI
  // followed forever and never tried to pass.
  const aheadCar = race.carAheadOf(car, 240, 80);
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
      // Commit to the pass: a bigger lift while alongside, so the move
      // completes instead of stalling into a side-by-side grind.
      target *= 1.12;
    }
  } else if (aheadCar) {
    if (car.telegraph > 0) {
      car.telegraph -= dt;
      avoid = Math.sin(race.time * 14 + car.seed * 7) * 10;
      if (car.telegraph <= 0) {
        // Commit — but only to a side that is actually clear. Preferred
        // side is toward the centre; if occupied within 220 px ahead,
        // take the other side; if both are occupied, wait 1.2 s in the
        // draft and look again (telegraph < 0 is the wait timer).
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

  // Personal space: every car repels laterally from any car within
  // ~130 px along the track and 70 px across it, so the field settles
  // into staggered slots instead of grinding along itself.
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
  // Obstacles: steer around the nearest one ahead that sits on our line.
  let obNear = null, obDs = 220;
  for (const ob of race.obstacles || []) {
    const ds = wrapDelta(ob.s, car.s, track.total);
    if (ds > 0 && ds < obDs && Math.abs(ob.d - line) < ob.r + 25) { obNear = ob; obDs = ds; }
  }
  if (obNear) line = Math.max(-80, Math.min(80, line + (obNear.d >= line ? -1 : 1) * (obNear.r + 20)));
  // Mid-mistake the car runs wide: the line target leaves the road
  // (HALF_WIDTH 95) for the runoff, past the barrier line.
  if (car.mistakeT > 0) line = car.mistakeSide * 150;
  const cornering = Math.abs(ahead) > 0.0012 && diff.corner > 1.2;
  const steer = Math.max(-1, Math.min(1, (line - car.d) / (cornering ? 22 : 42) + Math.sin(race.time * 0.6 + car.seed * 9) * 0.06));
  const throttle = car.v < target * diff.hyst ? 1 : 0;
  const brake = car.v > target * diff.hyst ? 1 : 0;
  const straightAhead = Math.abs(ahead) < 0.0012;
  // Nitro: spend it once the meter is past 60, not only when it is nearly
  // full — and on a straight you may nitro to close on a car that is still
  // a little way ahead (only a car right in front blocks it).
  const aheadDs = aheadCar ? wrapDelta(aheadCar.s, car.s, track.total) : Infinity;
  const nitro = car.nitro > diff.nitroMin && straightAhead && car.v > 200 && (aheadDs > 120 || car.avoidSide !== 0) && car.mistakeT <= 0;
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
