// ai.js — rival drivers. Each has a skill (target pace), a style (how early
// they brake, how wide they run) and a personality offset. They follow the
// ideal line, brake for corners, use nitro on straights, dodge the car ahead
// with a visible telegraph wobble first, and rubber-band gently so the field
// stays close but a good driver can still win. Pure math, no Phaser.
import { cornerSpeedLimit, idealLineAt, trackCurvatureAt, wrapDelta } from './track.js';

// Pace design (2026-12-03, difficulty round — measured with the Node probe,
// not guessed: the AI brain driving the player car is the "competent
// player" proxy, so these numbers are tuned until that proxy finishes
// contested on Pro, wins by a few seconds on Rookie, and struggles on
// Legend — instead of winning P1 everywhere by 5 s as it did before).
//   aiMax    — the rivals' straight-line cap. On Pro/Legend it is ABOVE
//              the player's (405/418 vs 395/410): the player wins with
//              nitro/drift/draft craft, not with a faster car. On Rookie
//              it matches the player's cap and the 0.88 pace multiplier
//              keeps rivals clearly slower — note the Node probe's AI
//              brain obeys the AI target, so it understates a human's
//              rookie pace (a human holding full throttle is cap-limited,
//              not target-limited, and wins rookie by much more than the
//              brain's 0.2 s).
//   aiPace   — multiplier on the corner/straight target.
//   bandSlow / bandFast — rubber-band: a rival >~7 s ahead of the player
//              eases off, one >~7 s behind pushes harder. Loose on purpose:
//              it is anti-lap insurance, not a leash — a tight band
//              compressed the field into a permanent scrum (see below).
export const DIFFICULTY = {
  rookie: { label: 'Rookie', aiPace: 0.88, aiMax: 380, playerMax: 380, bandSlow: 0.96, bandFast: 1.04 },
  pro: { label: 'Pro', aiPace: 1.02, aiMax: 405, playerMax: 395, bandSlow: 0.95, bandFast: 1.05 },
  legend: { label: 'Legend', aiPace: 1.07, aiMax: 418, playerMax: 410, bandSlow: 0.93, bandFast: 1.06 },
};

export function aiInput(car, race, dt) {
  const track = race.track;
  const diff = DIFFICULTY[race.difficulty];
  const ahead = trackCurvatureAt(track, car.s + 150);
  const limit = cornerSpeedLimit(track, car.s + 150, diff.aiMax * car.skill);
  let target = Math.min(diff.aiMax * car.skill, limit * 1.02);

  // Rubber-band: rivals far ahead of the player ease off a touch, rivals
  // far behind push a touch harder. The band is LOOSE on purpose (~7 s,
  // 2500 px): it is anti-lap insurance, not a leash. The first version
  // pinned everyone within ~1.4 s of the player, which compressed the
  // whole field into a permanent 5-car scrum around the player — every
  // pass was a 3-wide move into occupied space and contacts exploded
  // (the player went from 81 to 768 bumps a race). The contest now comes
  // from base pace and clean passing; the band only rescues a rival that
  // has genuinely fallen 7+ s behind, or reins in a runaway leader.
  const player = race.player;
  if (player && car !== player && !player.finished) {
    const gap = wrapDelta(car.progress, player.progress, track.total * 3);
    if (gap > 2500) target *= diff.bandSlow;
    else if (gap < -2500) target *= diff.bandFast;
  }
  target *= diff.aiPace;

  // Don't ram: if a car is close ahead in our lane and we are faster than
  // it, lift off and sit in its draft (the draft is worth +8% anyway)
  // instead of driving into its bumper. This only applies while we are
  // NOT committed to a pass (avoidSide set) — mid-pass the leader is
  // beside us, not ahead of us.
  const closeAhead = race.carAheadOf(car, 110, 45);
  if (closeAhead && car.avoidSide === 0 && car.v > closeAhead.v) {
    target = Math.min(target, closeAhead.v * 0.98);
  }

  // Telegraph: when a car appears ahead in our lane, wobble for a beat, then
  // commit to one side. Overtakes are always readable.
  // Two real bugs lived here, found by instrumenting the probe (2026-12-03):
  // (1) THE AVOIDANCE NEVER RAN AT ALL. The old code re-armed the
  // telegraph in the same frame it expired — `if (telegraph <= 0)
  // telegraph = 0.4` ran before the `if (telegraph > 0) ... else commit`
  // check, so the commit branch could never fire while a car was ahead.
  // The probe showed telegraph > 0 on ~3400 of 3694 steps and ZERO
  // commits: every rival spent the whole race wobbling ±10 px and never
  // moving aside, which is why the field ground along each other for
  // 100-570 contacts a race. The telegraph is now a real countdown: it
  // arms once per fresh encounter and the commit fires in the frame it
  // expires. (2) Even with the commit fixed, clearing it when "nobody is
  // ahead any more" is exactly wrong — that is true while you are
  // ALONGSIDE the car you are passing, so the AI steered back into it
  // mid-pass. The commit is therefore tied to the car being passed: it
  // lasts until that car is 60 px BEHIND us, or the 4 s fallback expires.
  let avoid = 0;
  const aheadCar = race.carAheadOf(car, 240, 55);
  if (car.avoidSide !== 0) {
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
        // Commit — but only to a side that is actually clear. The old code
        // always went toward the centre, blind to traffic: in a train that
        // meant swinging into the car in the next "lane" and contacts
        // exploded (player 81 -> 768 bumps). Preferred side is toward the
        // centre; if it is occupied within 220 px ahead, take the other
        // side; if both are occupied, wait 1.2 s in the draft and look
        // again (telegraph < 0 is the wait timer) instead of forcing a
        // 3-wide move.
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
  // whenever they are near each other — so a bunched field ground along
  // itself for hundreds of bumps a race. Now every car repels laterally
  // from any car within ~130 px along the track and 70 px across it, so
  // the field settles into staggered slots instead of overlapping on the
  // same line. The repulsion is symmetric (both cars move apart) and it
  // keeps working in corners, where the ideal line swings and fixed
  // offsets converge. The pass commit below still provides the deliberate
  // overtake (+4% lift, telegraph); this just stops the grinding.
  let repel = 0;
  for (const other of race.cars) {
    if (other === car) continue;
    const ds = wrapDelta(other.s, car.s, track.total);
    const dd = other.d - car.d;
    if (Math.abs(ds) < 130 && Math.abs(dd) < 70) {
      repel += (dd >= 0 ? -1 : 1) * (1 - Math.abs(dd) / 70) * 55;
    }
  }

  const line = Math.max(-80, Math.min(80,
    idealLineAt(track, car.s + 70) + car.lineOffset + avoid + repel));
  const steer = Math.max(-1, Math.min(1, (line - car.d) / 42 + Math.sin(race.time * 0.6 + car.seed * 9) * 0.06));
  const throttle = car.v < target ? 1 : 0;
  const brake = car.v > target * 1.12 ? 1 : 0;
  const straightAhead = Math.abs(ahead) < 0.0012;
  // Nitro: spend it once the meter is past 60, not only when it is nearly
  // full — and on a straight you may nitro to close on a car that is still
  // a little way ahead (only a car right in front blocks it).
  const aheadDs = aheadCar ? wrapDelta(aheadCar.s, car.s, track.total) : Infinity;
  const nitro = car.nitro > 60 && straightAhead && car.v > 300 && aheadDs > 120;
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
