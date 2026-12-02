// STARFORGE — world.js
// Game state, spawning, waves, objectives, solar flares, heat, lives, combo,
// power-ups and the bestiary counts. Pure logic: no DOM, no canvas, no
// Date.now() — everything advances from the dt the game loop hands in, and
// all randomness comes from the seeded RNG, so a run is reproducible.

import { CONFIG, DIFFICULTY, METEOR_TYPES, METEOR_ORDER, POWERUP_TYPES, POWERUP_ORDER, WAVE_OBJECTIVES, BOONS, BOON_ORDER, BOON_REPEATABLES, SYNERGIES, SYNERGY_ORDER, SHIPS } from './config.js';
import { RNG } from './random.js';
import { scrapForRun } from './meta.js';
import { t, boonName, synergyName, synergyBlurb } from './i18n.js';

export { METEOR_TYPES, METEOR_ORDER, POWERUP_TYPES, POWERUP_ORDER, BOONS, BOON_ORDER, SYNERGIES, SYNERGY_ORDER, DIFFICULTY };

/** How many more reds until the core melts down at the current heat. */
export function redsUntilMeltdown(heat, flareActive) {
  const perRed = flareActive ? CONFIG.HEAT_RED_FLARE : CONFIG.HEAT_RED;
  return Math.max(0, Math.ceil((CONFIG.HEAT_MAX - heat) / perRed));
}

// ---- escalating punishment (round 3c) -------------------------------------
// Slag punishment tier by wave: 1 = waves 1-4 (1 life), 2 = waves 5-9
// (1 life + points), 3 = wave 10+ (1 life + more points, HEAVY SLAG).
export function slagTier(wave) {
  if (wave >= CONFIG.HEAVY_SLAG_MIN_WAVE) return 3;
  if (wave >= CONFIG.SLAG_TIER2_MIN_WAVE) return 2;
  return 1;
}

/** Score lost when a (normal) slag hits at this wave. Tier 1: none. */
export function slagScorePenalty(wave) {
  const t = slagTier(wave);
  if (t === 2) return CONFIG.SLAG_PENALTY_BASE * (wave - CONFIG.SLAG_TIER2_MIN_WAVE + 1);
  if (t === 3) return CONFIG.SLAG_PENALTY_TIER3_BASE + CONFIG.SLAG_PENALTY_BASE * (wave - CONFIG.HEAVY_SLAG_MIN_WAVE);
  return 0;
}

/** Short label for the current slag punishment (HUD + furnace line). */
export function slagThreatLabel(wave) {
  const t3 = slagTier(wave);
  if (t3 === 3) return t('threat.3', { p: slagScorePenalty(wave) });
  if (t3 === 2) return t('threat.2', { p: slagScorePenalty(wave) });
  return t('threat.1');
}

/** Gray spawn weight grows with the wave — more slag, more often. */
export function grayWeight(wave) {
  return Math.min(
    CONFIG.GRAY_WEIGHT_MAX,
    METEOR_TYPES.gray.weight + CONFIG.GRAY_WEIGHT_PER_WAVE * (wave - 1),
  );
}

/** Slag falls faster as the waves climb (multiplier on the base speed). */
export function slagSpeedMult(wave) {
  return Math.min(CONFIG.SLAG_SPEED_MAX, 1 + CONFIG.SLAG_SPEED_PER_WAVE * (wave - 1));
}

/** Share of gray spawns that are heavy (wave 10+ only). */
export function heavyChance(wave) {
  if (wave < CONFIG.HEAVY_SLAG_MIN_WAVE) return 0;
  return Math.min(
    CONFIG.HEAVY_CHANCE_MAX,
    CONFIG.HEAVY_CHANCE_BASE + CONFIG.HEAVY_CHANCE_PER_WAVE * (wave - CONFIG.HEAVY_SLAG_MIN_WAVE),
  );
}

/** Fairness floor (round 3d): how many gray slag may be on screen at
    once. Capped low on purpose — three or four slag can never cover the
    full width, so a dodgeable gap always exists. */
export function maxGrayOnScreen(wave) {
  return Math.min(
    CONFIG.GRAY_MAX_ON_SCREEN_MAX,
    CONFIG.GRAY_MAX_ON_SCREEN_BASE + Math.floor((wave - 1) / CONFIG.GRAY_MAX_ON_SCREEN_PER_WAVE),
  );
}

function makeObjective(wave) {
  const def = WAVE_OBJECTIVES[(wave - 1) % WAVE_OBJECTIVES.length];
  const cycles = Math.floor((wave - 1) / WAVE_OBJECTIVES.length);
  const target = def.base + def.perWave * (wave - 1) + cycles * 4;
  return {
    kind: def.kind,
    target,
    progress: 0,
    // Label comes from the i18n dictionary at creation time (and is
    // re-built by main.js on a language switch, so it never goes stale).
    label: t('objective.' + def.kind, { n: target }),
  };
}

function freshState(seed) {
  const rng = new RNG(seed);

  const state = {
    seed,
    screen: 'title', // 'title' | 'playing' | 'gameover'
    paused: false,
    bestiaryOpen: false,
    panelOpen: false, // a DOM panel (forge shop / achievements) is open
    time: 0, // seconds since the run started (game clock, not wall clock)

    // Ship.
    shipX: CONFIG.WIDTH / 2,

    // Run stats.
    score: 0,
    lives: CONFIG.LIVES_START,
    wave: 1,
    heat: CONFIG.HEAT_START,
    streak: 0, // consecutive catches without missing a catchable
    multiplier: 1,
    bestCombo: 1,
    caughtTotal: 0,
    missedTotal: 0,
    bossesBroken: 0, // bosses broken this run (scrap + achievements)
    perfectWaves: 0, // perfect waves cleared this run

    // Difficulty for this run ('easy' | 'normal' | 'hard'), set by
    // setDifficulty before startRun. Meta upgrades (from applyMeta) are
    // stored as levels; the helpers below read them.
    difficulty: 'normal',
    meta: null, // { hull, cool, magnet, scoop, vent } levels, or null

    // Step-by-step tutorial (wave 1 only, first run): 0 catch a red,
    // 1 catch a blue, 2 press Space to vent, 3 let a gray sail past.
    tutorial: { active: false, step: 0, done: false },
    hitStopT: 0, // >0 while a hit-stop freeze is running (game feel)

    // Entities.
    meteorites: [],
    powerups: [],
    particles: [],
    floaters: [], // floating score / warning texts

    // Spawning.
    spawnTimer: 0.6,
    powerTimer: CONFIG.POWERUP_FIRST_AT,
    nextFlareAt: CONFIG.FLARE_FIRST_AT,
    flare: 'idle', // 'idle' | 'warning' | 'active'
    flareT: 0,

    // Objective for the current wave.
    objective: makeObjective(1),
    waveClearT: 0, // >0 while the wave-clear banner is showing
    intermission: false,

    // Furnace chain: consecutive catches of the same colour. A different
    // colour starts a new chain; a miss (or a lost life) breaks it.
    chainColor: null,
    chainLen: 0,
    lastCatchId: null, // meteorite id of the previous catch (thermal swap)
    lastCatchT: -99,
    feverT: 0, // >0 while FURNACE FEVER doubles all points

    // Forge Warden boss (every 5th wave): null, or { kind, hp, maxHp, x, y,
    // dir, t, dropTimer, dropCount }. kind is 'warden' (waves 5, 15, 25...)
    // or 'serpent' (waves 10, 20, 30...). Only the boss's weak meteorite
    // dents its armor: purple for the Warden, gold for the Serpent.
    boss: null,
    // Between-wave draft: null, or an array of 3 boon ids to choose from.
    draft: null,
    boons: {}, // boon id -> true (owned this run)
    synergies: {}, // synergy id -> true (forged this run)
    freeMissUsed: false, // SKY REAPER: one forgiven miss per wave
    catchDx: CONFIG.CATCH_DX, // horizontal catch half-window (WIDE NET widens)
    missedAtWaveStart: 0, // missedTotal when this wave began (perfect wave)
    nextLifeAt: CONFIG.LIFE_MILESTONE, // next score that earns a bonus life

    // Player abilities.
    ventCooldown: 0,
    invulnT: 0,
    shield: false,
    magnetT: 0,
    slowT: 0,
    doubleT: 0,

    // Feedback + guidance.
    guidanceT: 0,
    shakeT: 0,
    meltdownFlash: 0,
    banner: null, // { text, sub, t, kind? } centre-screen banner

    // Round 3 — danger / tension feedback.
    danger: 0, // 0 safe, 1 DANGER (hot core), 2 CRITICAL (last life / near meltdown)
    lifeLostT: 0, // >0 while the life-lost flash + banner are playing
    livesBeforeHit: null, // lives before the hit (HUD draws the breaking heart)
    heartbeatT: 0, // timer for the heartbeat thump at CRITICAL danger

    // Round 3 retention — stakes: what this run has banked and can lose.
    scrapSecured: 0, // scrap locked in by clearing a boss (survives death)
    flawlessStreak: 0, // waves cleared in a row without losing a life
    bestFlawless: 0, // best flawless streak this run
    livesAtWaveStart: CONFIG.LIVES_START,
    bestChainLen: 0, // longest same-colour chain this run
    heavyDodged: 0, // heavy slag that sailed past untouched this run
    // Round 3 retention — near-death escapes.
    inRedline: false, // heat is >= 95% right now
    redlinePeak: 0, // hottest the core got during this red line
    closeCalls: 0, // red-line escapes survived this run
    closestCall: 0, // hottest heat ever survived this run
    lastStandShown: false, // LAST STAND banner shown for this boss
    ship: 'ember', // selected ship skin id (set by main.js at startRun)
    bestiary: {}, // meteorite id -> caught count
    powerupsCaught: {},

    // Round 3e — meltdown countdown: seconds left to cool below 85%
    // once the red line is crossed; null when the core is not counting.
    meltdownT: null,
    // Round 3e — timed crises (shower / surge), one at a time.
    crisis: null, // { kind, t } while a timed crisis is running
    crisisTimer: CONFIG.CRISIS_FIRST_AT, // seconds until the next one
    lastCrisisKind: null, // crises rotate: never the same kind twice in a row
    waveAge: 0, // seconds since this wave started
    // Round 3d — fairness floor: a blue is always coming when hot.
    timeSinceBlue: 0, // seconds since the last blue spawned
    // Round 3e — boss barrage: telegraphed bolts and their warnings.
    bolts: [], // { x, y, vy, r } falling boss bolts (hostile, not catchable)
    telegraphs: [], // { x, t } warning markers before a volley lands

    // Events the renderer / audio layer consumes each frame, then clears.
    events: [],
  };

  for (const id of METEOR_ORDER) state.bestiary[id] = 0;
  for (const id of POWERUP_ORDER) state.powerupsCaught[id] = 0;

  return { state, rng };
}

/** Which synergy (if any) would forging boon `id` complete, given the
    boons and synergies already owned? Pure helper so the draft screen can
    tag the card that unlocks a synergy. */
export function wouldSynergizeFor(boons, synergies, id) {
  for (const sid of SYNERGY_ORDER) {
    if (synergies && synergies[sid]) continue;
    const def = SYNERGIES[sid];
    if (!def.needs.includes(id)) continue;
    if (def.needs.every((b) => b === id || (boons && boons[b]))) return sid;
  }
  return null;
}

// ---- ship form evolution (round 4) --------------------------------------
// The ship's LOOK grows with its build: every owned boon adds a visible
// part on top of the pixel-art hull, and every forged synergy adds a
// whole-ship effect. This is pure data (boons/synergies in, parts out)
// so the renderer and the headless tests share one definition of the
// form — the draft preview, the in-game ship and the tests can never
// drift apart.
//
// Tiers: 0 = base hull, 1 = lightly upgraded (1-2 boons), 2 = heavily
// upgraded (3-4 boons), 3 = full build (5-6 boons). A forged synergy
// lifts the form one visual step further (its effect is drawn on top).
export const FORM_PARTS = {
  wide: 'scoop', // wider catch scoop flaring out under the nose
  cool: 'fins', // blue cooling fins on the flanks + cool glow
  swift: 'tailfins', // gold streamlined tail fins at the rear
  magnet: 'ring', // pink dashed magnet ring around the hull
  overdrive: 'core', // pulsing purple energy core in the hull
  aegis: 'dome', // cyan shield dome arched over the top
};

export const FORM_EFFECTS = {
  tractor: 'pullring', // bigger ring + rotating pull arcs
  cryo: 'frostglow', // whole-ship blue glow + frost sparkles
  phantom: 'ghosts', // translucent afterimage hulls trailing the ship
  reaper: 'blades', // golden wing blades out to the sides
};

/** The ship's form for a given build: which parts it wears, which
    synergy effects it shows, and which evolution tier it sits in. */
export function shipFormParts(boons, synergies) {
  const b = boons || {};
  const s = synergies || {};
  const parts = [];
  for (const id of BOON_ORDER) {
    if (b[id]) parts.push(FORM_PARTS[id]);
  }
  const effects = [];
  for (const id of SYNERGY_ORDER) {
    if (s[id]) effects.push(FORM_EFFECTS[id]);
  }
  const count = parts.length;
  const tier = count === 0 ? 0 : count <= 2 ? 1 : count <= 4 ? 2 : 3;
  return { parts, effects, count, tier, synergyCount: effects.length };
}

/** The form a draft card previews: the build as it would look WITH the
    candidate boon taken (owned boons + candidate, plus the synergy the
    pick would forge, if any). */
export function previewFormParts(boons, synergies, candidateId) {
  const owned = { ...(boons || {}), [candidateId]: true };
  const forged = { ...(synergies || {}) };
  const synId = wouldSynergizeFor(boons, synergies, candidateId);
  if (synId) forged[synId] = true;
  const form = shipFormParts(owned, forged);
  return { ...form, wouldForge: synId };
}

/** Pick a spawn x that stays clear of the given existing xs (best
    effort: after `tries` re-rolls the last pick is kept, so the caller
    never blocks). Pure so the spread rule is unit-testable. */
export function pickSeparatedX(nextRand, existingXs, minDx, tries = 6) {
  let x = nextRand();
  for (let i = 0; i < tries; i += 1) {
    if (!existingXs.some((ex) => Math.abs(ex - x) < minDx)) break;
    x = nextRand();
  }
  return x;
}

/** Seconds between spawns at a wave (before the difficulty multiplier).
    Pure so the density curve is unit-testable. */
export function spawnIntervalFor(wave, spawnMult = 1) {
  return Math.max(
    CONFIG.SPAWN_MIN_INTERVAL,
    CONFIG.SPAWN_BASE_INTERVAL - (wave - 1) * CONFIG.SPAWN_PER_WAVE,
  ) * spawnMult;
}

export function createWorld(seed) {
  let { state: world, rng } = freshState(seed);

  // ---- helpers -----------------------------------------------------------

  function addFloater(x, y, text, color) {
    world.floaters.push({ x, y, text, color, t: 0, life: 1.1 });
  }

  function burst(x, y, color, n, speed) {
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2);
      const s = rng.range(speed * 0.3, speed);
      world.particles.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40,
        color, t: 0, life: rng.range(0.35, 0.8), size: rng.range(2, 5),
      });
    }
  }

  function spawnMeteorite() {
    // While a boss is up, its weak meteorite rains more often: the boss
    // must stay beatable (purple for the Warden, gold for the Serpent).
    // Gray slag gets heavier in the mix as the waves climb. During a
    // meteor shower the rain is denser and bluer, so cooling stays
    // available even while the sky is full.
    const shower = world.crisis && world.crisis.kind === 'shower';
    const tableFor = (excludeGray) => METEOR_ORDER.map((id) => ({
      key: id,
      weight: excludeGray && id === 'gray' ? 0
        : (id === 'purple' && world.boss && world.boss.kind === 'warden')
          ? CONFIG.BOSS_PURPLE_WEIGHT
          : (id === 'gold' && world.boss && world.boss.kind === 'serpent')
            ? CONFIG.SERPENT_GOLD_WEIGHT
            : (id === 'gray' ? grayWeight(world.wave)
              : (shower && id === 'blue') ? 30
                : (shower && id === 'red') ? 50
                  : METEOR_TYPES[id].weight),
    }));
    let id = rng.weighted(tableFor(false));
    // Fairness floor: never more gray on screen than the cap allows.
    // A capped spawn becomes something else — the sky never fills with
    // slag, so a dodgeable gap always exists.
    if (id === 'gray') {
      const grays = world.meteorites.filter((m) => m.id === 'gray').length;
      if (grays >= maxGrayOnScreen(world.wave)) {
        id = rng.weighted(tableFor(true));
      }
    }
    const type = METEOR_TYPES[id];
    const speed = (CONFIG.FALL_BASE_SPEED + (world.wave - 1) * CONFIG.FALL_PER_WAVE
      + rng.range(0, CONFIG.FALL_VARIANCE)) * diff().fall;
    // Heavy slag (wave 10+): bigger, slower, unmistakable — and it costs
    // 2 lives. The roll is seeded, so a run stays reproducible.
    const heavy = id === 'gray' && rng.float() < heavyChance(world.wave);
    // Splitter (wave 3+): a big cracked red boulder that breaks into two
    // small fragments when caught. Same red, new question: where do the
    // pieces go?
    const split = id === 'red' && world.wave >= CONFIG.SPLITTER_MIN_WAVE
      && rng.float() < CONFIG.SPLITTER_CHANCE;
    // Round 4 — slag spreads out: a new gray re-rolls its x until it is
    // clear of the grays still near the top, so slag never stacks into
    // a wall. (Best effort; the on-screen cap is the hard guarantee.)
    let spawnX = rng.range(30, CONFIG.WIDTH - 30);
    if (id === 'gray') {
      const nearTop = world.meteorites
        .filter((m) => m.id === 'gray' && m.y < CONFIG.GRAY_SPAWN_BAND_Y)
        .map((m) => m.x);
      spawnX = pickSeparatedX(
        () => rng.range(30, CONFIG.WIDTH - 30),
        nearTop, CONFIG.GRAY_SPAWN_MIN_DX,
      );
    }
    if (id === 'blue') world.timeSinceBlue = 0;
    world.meteorites.push({
      id, x: spawnX, y: -24,
      vy: speed * (id === 'gray' ? slagSpeedMult(world.wave) : 1)
        * (heavy ? CONFIG.HEAVY_SLAG_SPEED : 1),
      r: heavy ? CONFIG.HEAVY_SLAG_RADIUS
        : split ? CONFIG.SPLITTER_RADIUS
          : CONFIG.METEOR_RADIUS + rng.range(-2, 4),
      rot: rng.range(0, Math.PI * 2), spin: rng.range(-1.2, 1.2),
      wobble: rng.range(0, Math.PI * 2),
      heavy: heavy || undefined,
      split: split || undefined,
    });
  }

  /** Fairness floor: when the core is hot and no blue has shown up for a
      while, one is dropped near the ship — the way out, made visible. */
  function spawnBlueNearShip() {
    world.timeSinceBlue = 0;
    const x = Math.max(
      30,
      Math.min(
        CONFIG.WIDTH - 30,
        world.shipX + rng.range(-CONFIG.BLUE_FLOOR_RANGE, CONFIG.BLUE_FLOOR_RANGE),
      ),
    );
    world.meteorites.push({
      id: 'blue', x, y: -24, vy: 120, r: CONFIG.METEOR_RADIUS,
      rot: rng.range(0, Math.PI * 2), spin: rng.range(-1, 1),
      wobble: rng.range(0, Math.PI * 2),
    });
    world.events.push({ type: 'bluefloor' });
  }

  function spawnPowerup() {
    // Extra life is rare: weight 1 vs 3 for the others.
    const table = POWERUP_ORDER.map((id) => ({
      key: id, weight: id === 'life' ? 1 : 3,
    }));
    const id = rng.weighted(table);
    world.powerups.push({
      id, x: rng.range(40, CONFIG.WIDTH - 40), y: -22,
      vy: CONFIG.POWERUP_FALL_SPEED, t: 0,
    });
  }

  function fallSpeedMult() {
    let m = 1;
    if (world.flare === 'active') m *= CONFIG.FLARE_SPEED_MULT;
    if (world.slowT > 0) m *= 0.5;
    // Danger escalates the fall speed: the hotter the core / the fewer
    // lives left, the faster everything drops.
    if (world.danger === 2) m *= CONFIG.DANGER_SPEED_2;
    else if (world.danger === 1) m *= CONFIG.DANGER_SPEED_1;
    return m;
  }

  /** Danger level for this run: 2 = CRITICAL (last life, or the core is
      about to melt), 1 = DANGER (core running hot), 0 = safe. */
  function dangerLevel() {
    if (world.lives <= 1 || world.heat >= CONFIG.DANGER_HEAT_CRIT) return 2;
    if (world.heat >= CONFIG.DANGER_HEAT_WARN) return 1;
    return 0;
  }

  /** Scrap banked so far this run (live — the stakes). Clearing a boss
      secures everything banked so far; the rest is at risk. */
  function scrapBanked() {
    return scrapForRun({
      score: world.score, wave: world.wave, bossesBroken: world.bossesBroken,
    });
  }

  /** The death payout: secured scrap survives, a share of the unsecured
      bank is lost in the wreck. */
  function scrapPayout() {
    const total = scrapBanked();
    const secured = Math.min(world.scrapSecured, total);
    const atRisk = total - secured;
    const lost = Math.floor(atRisk * CONFIG.SCRAP_LOSS_FRACTION);
    return { total, secured, atRisk, lost, kept: total - lost };
  }

  /** Pick the ship skin for this run (set by main.js after startRun). */
  function setShip(id) {
    if (SHIPS[id]) world.ship = id;
  }

  function heatFor(id) {
    let h;
    if (id === 'red' && world.flare === 'active') h = CONFIG.HEAT_RED_FLARE;
    // COOLANT PLATING: blue cools harder.
    else if (id === 'blue' && world.boons.cool) h = CONFIG.HEAT_BLUE - 4;
    else h = METEOR_TYPES[id].heat;
    // Difficulty scales how fast the core heats (and cools).
    return Math.round(h * diff().heat);
  }

  function ventCooling() {
    return world.boons.cool ? CONFIG.VENT_COOLING - 10 : CONFIG.VENT_COOLING;
  }

  function ventCooldownMax() {
    // VENT CAPACITOR: the vent cools down faster.
    return Math.max(2, CONFIG.VENT_COOLDOWN - ((world.meta && world.meta.vent) || 0));
  }

  function comboStep() {
    // CRYO OVERDRIVE: the combo climbs every 2 catches.
    if (world.synergies.cryo) return 2;
    return world.boons.overdrive ? CONFIG.COMBO_STEP - 1 : CONFIG.COMBO_STEP;
  }

  /** Difficulty table for this run. */
  function diff() {
    return DIFFICULTY[world.difficulty] || DIFFICULTY.normal;
  }

  /** Set the difficulty for the next run ('easy' | 'normal' | 'hard'). */
  function setDifficulty(d) {
    if (DIFFICULTY[d]) world.difficulty = d;
  }

  /** Apply permanent forge upgrades (from meta.js) to a fresh run:
      extra starting lives, cooler starting heat, wider catch window.
      Magnet radius and vent cooldown read world.meta live. */
  function applyMeta(meta) {
    if (!meta || !meta.upgrades) return;
    const u = meta.upgrades;
    world.meta = {
      hull: u.hull || 0, cool: u.cool || 0, magnet: u.magnet || 0,
      scoop: u.scoop || 0, vent: u.vent || 0,
    };
    world.lives = Math.min(CONFIG.LIVES_MAX, CONFIG.LIVES_START + world.meta.hull);
    world.heat = Math.max(0, CONFIG.HEAT_START - 10 * world.meta.cool);
    world.catchDx = CONFIG.CATCH_DX + 6 * world.meta.scoop;
  }

  /** Chain bonus multiplier for a chain of this length (1 = no bonus). */
  function chainMultiplier(len) {
    if (len >= 8) return CONFIG.CHAIN_TIER_8;
    if (len >= 5) return CONFIG.CHAIN_TIER_5;
    if (len >= 3) return CONFIG.CHAIN_TIER_3;
    return 1;
  }

  /** Magnet pull radius: TRACTOR FIELD doubles it; MAGNET COILS add +40/level. */
  function magnetRadius() {
    const base = world.synergies.tractor ? 280 : 170;
    return base + 40 * ((world.meta && world.meta.magnet) || 0);
  }

  /** Graze window / bonus: PHANTOM HULL widens the window and pays more. */
  function grazeBand() {
    return world.synergies.phantom ? 150 : CONFIG.GRAZE_BAND;
  }

  function grazeBonus() {
    return world.synergies.phantom ? 40 : CONFIG.GRAZE_BONUS;
  }

  // ---- public actions ----------------------------------------------------

  function startRun(newSeed) {
    const seed = newSeed === undefined ? world.seed : newSeed;
    const fresh = freshState(seed);
    rng = fresh.rng;
    // Keep the same object identity so render / shots keep their reference.
    for (const key of Object.keys(fresh.state)) world[key] = fresh.state[key];
    world.screen = 'playing';
    world.guidanceT = CONFIG.GUIDANCE_TIME;
    world.banner = { text: t('banner.wave', { n: 1 }), sub: world.objective.label, t: 0, life: 2.2 };
    world.events.push({ type: 'start' });
  }

  function vent() {
    if (world.screen !== 'playing' || world.paused || world.bestiaryOpen || world.panelOpen) return;
    if (world.ventCooldown > 0) return;
    const cooling = ventCooling();
    world.heat = Math.max(0, world.heat + cooling);
    world.ventCooldown = ventCooldownMax();
    burst(world.shipX, CONFIG.SHIP_Y - 10, '#7de3ff', 18, 160);
    addFloater(world.shipX, CONFIG.SHIP_Y - 44, t('floater.vent', { n: cooling }), '#7de3ff');
    world.events.push({ type: 'vent' });
    // Tutorial step 3: press Space to vent.
    if (world.tutorial.active && world.tutorial.step === 2) {
      world.tutorial.step = 3;
      world.events.push({ type: 'tutorial', step: 3 });
    }
  }

  function applyCatch(m) {
    const type = METEOR_TYPES[m.id];
    // Fragments (round 3e): a splitter's pieces are worth a flat +10 each
    // and nothing else — no heat, no chain, no objective, no combo cost
    // if they are missed. Catching the big rock must never punish you
    // for the pieces it leaves behind.
    if (m.fragment) {
      world.score += CONFIG.FRAGMENT_POINTS;
      addFloater(m.x, m.y - 18, `+${CONFIG.FRAGMENT_POINTS}`, type.glow);
      burst(m.x, m.y, type.glow, 6, 100);
      world.events.push({ type: 'catch', kind: 'fragment' });
      return;
    }
    // Furnace chain: same colour in a row builds a chain (a different
    // colour starts a new chain of 1). Chain tiers pay a bonus on every
    // catch while the chain holds.
    if (world.chainColor === m.id) world.chainLen += 1;
    else { world.chainColor = m.id; world.chainLen = 1; }
    world.bestChainLen = Math.max(world.bestChainLen, world.chainLen);
    const chainMult = chainMultiplier(world.chainLen);
    // Chain tier-ups burst with light at the ship (game feel).
    if (world.chainLen === 3 || world.chainLen === 5 || world.chainLen === 8) {
      burst(world.shipX, CONFIG.SHIP_Y - 10, type.glow, 16, 200);
    }
    // A chain of 8 ignites FURNACE FEVER: double points for 10 seconds.
    if (world.chainLen === 8 && world.feverT <= 0) {
      world.feverT = CONFIG.FEVER_DURATION;
      burst(world.shipX, CONFIG.SHIP_Y - 10, '#ffd23c', 30, 280);
      world.banner = {
        text: t('banner.fever'),
        sub: t('banner.feverSub', { n: CONFIG.FEVER_DURATION }),
        t: 0, life: 2.0,
      };
      world.events.push({ type: 'fever' });
    }
    // Thermal swap: a blue right after a red (or a red right after a blue)
    // pays a bonus and cools a little extra — the core loop's hot/cold
    // tension, rewarded.
    let swapBonus = 0;
    if (world.lastCatchId !== null && world.time - world.lastCatchT <= CONFIG.SWAP_WINDOW
      && ((world.lastCatchId === 'red' && m.id === 'blue')
        || (world.lastCatchId === 'blue' && m.id === 'red'))) {
      swapBonus = CONFIG.SWAP_BONUS;
      world.heat = Math.max(0, world.heat + CONFIG.SWAP_HEAT);
      addFloater(m.x, m.y - 38, t('floater.swap', { n: swapBonus }), '#7de3ff');
      world.events.push({ type: 'swap' });
    }
    world.lastCatchId = m.id;
    world.lastCatchT = world.time;

    const mult = world.multiplier * (world.doubleT > 0 ? 2 : 1);
    const feverMult = world.feverT > 0 ? 2 : 1;
    const gained = Math.round(type.points * mult * chainMult * feverMult) + swapBonus;
    world.score += gained;
    world.heat = Math.min(CONFIG.HEAT_MAX, Math.max(0, world.heat + heatFor(m.id)));
    // Game feel: a gold catch lands with a tiny hit-stop freeze.
    if (m.id === 'gold') world.hitStopT = Math.max(world.hitStopT, 0.04);
    world.streak += 1;
    world.multiplier = Math.min(CONFIG.COMBO_MAX, 1 + Math.floor(world.streak / comboStep()));
    world.bestCombo = Math.max(world.bestCombo, world.multiplier);
    world.caughtTotal += 1;
    world.bestiary[m.id] += 1;
    burst(m.x, m.y, type.glow, 10, 130);
    const heatTxt = heatFor(m.id) > 0
      ? t('floater.heatUp', { n: heatFor(m.id) })
      : t('floater.heatDown', { n: heatFor(m.id) });
    addFloater(m.x, m.y - 18, `+${gained}`, type.glow);
    addFloater(m.x, m.y + 2, heatTxt, heatFor(m.id) > 0 ? '#ff8a3c' : '#7de3ff');
    if (world.chainLen >= 3) {
      addFloater(m.x, m.y + 22, t('floater.chain', { n: world.chainLen, p: Math.round((chainMult - 1) * 100) }), '#ffd23c');
    }
    // Tutorial steps 1-2: catch a red, then a blue.
    if (world.tutorial.active && !world.tutorial.done) {
      if (world.tutorial.step === 0 && m.id === 'red') {
        world.tutorial.step = 1;
        world.events.push({ type: 'tutorial', step: 1 });
      } else if (world.tutorial.step === 1 && m.id === 'blue') {
        world.tutorial.step = 2;
        world.events.push({ type: 'tutorial', step: 2 });
      }
    }
    if (world.objective.kind === m.id || world.objective.kind === 'any') {
      world.objective.progress += 1;
    }
    // A caught splitter breaks into two small fragments that drift apart
    // — the player chose to engage the big rock, and now judges where the
    // pieces go. Fragments are worth a flat +10 and cost nothing if missed.
    if (m.split) {
      for (const vx of [-38, 38]) {
        world.meteorites.push({
          id: 'red',
          x: Math.max(30, Math.min(CONFIG.WIDTH - 30, m.x + vx)),
          y: m.y, vy: m.vy, vx, r: CONFIG.FRAGMENT_RADIUS,
          rot: rng.range(0, Math.PI * 2), spin: 1.5,
          wobble: rng.range(0, Math.PI * 2), fragment: true,
        });
      }
      world.events.push({ type: 'split' });
    }
    // A caught weak meteorite dents the boss's armor while it is up.
    if (world.boss) bossHit(m);
    world.events.push({ type: 'catch', kind: m.id, multiplier: world.multiplier });
    // Bonus life every 10,000 points.
    if (world.score >= world.nextLifeAt) {
      world.nextLifeAt += CONFIG.LIFE_MILESTONE;
      if (world.lives < CONFIG.LIVES_MAX) {
        world.lives += 1;
        addFloater(world.shipX, CONFIG.SHIP_Y - 64, t('floater.lifeMilestone'), '#ff6b81');
        world.events.push({ type: 'powerup', kind: 'life' });
      }
    }
    checkObjective();
    // No checkMeltdown() here any more (round 3e): the core no longer
    // melts the instant it hits 100% — crossing 95% starts a 5-second
    // countdown, and the countdown is what takes the life.
  }

  function applyMiss(m) {
    // Only catchable meteorites cost the combo when missed. Slag sailing
    // past is a successful dodge — dodging a heavy one is worth counting.
    if (m.id === 'gray') {
      if (m.heavy) world.heavyDodged += 1;
      return;
    }
    // Fragments cost nothing when missed — the splitter's pieces are a
    // bonus, never a punishment.
    if (m.fragment) return;
    // SKY REAPER: the first missed catchable each wave is forgiven —
    // streak, chain and perfect wave all survive.
    if (world.synergies.reaper && !world.freeMissUsed) {
      world.freeMissUsed = true;
      addFloater(m.x, CONFIG.HEIGHT - 130, t('floater.reaper'), '#ffd23c');
      world.events.push({ type: 'reaper' });
      return;
    }
    world.streak = 0;
    world.multiplier = 1;
    world.chainColor = null;
    world.chainLen = 0;
    world.missedTotal += 1;
    addFloater(m.x, CONFIG.HEIGHT - 130, t('floater.missed'), '#9aa3ad');
    world.events.push({ type: 'miss', kind: m.id });
  }

  function loseLife(reason, force = false, livesLost = 1) {
    if (world.invulnT > 0 && !force) return;
    world.livesBeforeHit = world.lives;
    world.lives = Math.max(0, world.lives - livesLost);
    world.streak = 0;
    world.multiplier = 1;
    world.chainColor = null;
    world.chainLen = 0;
    world.flawlessStreak = 0; // a lost life breaks the flawless streak
    world.invulnT = CONFIG.INVULN_TIME;
    // Round 3: losing a life is an EVENT, not a number change — red flash,
    // hard shake, a freeze-frame, and a banner that says so in big red
    // letters, so it can never be mistaken for losing points.
    world.lifeLostT = CONFIG.LIFE_LOST_FLASH;
    world.hitStopT = Math.max(world.hitStopT, CONFIG.LIFE_LOST_HITSTOP);
    world.shakeT = Math.max(world.shakeT, CONFIG.LIFE_LOST_SHAKE);
    burst(world.shipX, CONFIG.SHIP_Y, '#ff4d2e', 26, 220);
    // Round 3c: from wave 5 a (normal) slag hit also costs points — the
    // penalty grows with the wave, and it is shown, not hidden. A heavy
    // hit costs 2 lives instead; the lives ARE the price, no points on top.
    let penalty = 0;
    if (reason === 'slag' && livesLost === 1) {
      penalty = Math.min(world.score, slagScorePenalty(world.wave));
      world.score -= penalty;
    }
    const left = Math.max(0, world.lives);
    const penaltyTxt = penalty > 0 ? t('banner.hitPenalty', { p: penalty }) : '';
    const hitDesc = reason === 'bolt' ? t('hit.bolt')
      : livesLost > 1 ? t('hit.heavy') : t('hit.slag');
    // A meltdown keeps its own banner (set by triggerMeltdown just before
    // this call); every other hit gets the LIFE LOST banner.
    if (reason !== 'meltdown') {
      world.banner = {
        text: livesLost > 1 ? t('banner.lifeLost2') : t('banner.lifeLost'),
        sub: left === 1
          ? t('banner.hitSubLast', { desc: hitDesc }) + penaltyTxt
          : left === 0
            ? t('banner.hitSubDead', { desc: hitDesc }) + penaltyTxt
            : t('banner.hitSub', { desc: hitDesc, n: left }) + penaltyTxt,
        kind: 'life',
        t: 0, life: CONFIG.LIFE_LOST_FLASH + 0.4,
      };
    }
    addFloater(world.shipX, CONFIG.SHIP_Y - 64, livesLost > 1 ? t('life.lostMany', { n: livesLost }) : t('life.lostOne', { n: livesLost }), '#ff2e2e');
    if (penalty > 0) {
      addFloater(world.shipX, CONFIG.SHIP_Y - 84, t('floater.ptsLost', { n: penalty }), '#ff8a3c');
    }
    world.events.push({ type: 'hit', reason, livesLost, penalty });
    if (world.lives <= 0) {
      world.screen = 'gameover';
      world.events.push({ type: 'gameover' });
    }
  }

  function checkObjective() {
    if (world.objective.progress >= world.objective.target && !world.intermission) {
      world.intermission = true;
      world.waveClearT = CONFIG.WAVE_CLEAR_PAUSE;
      const perfect = world.missedTotal === world.missedAtWaveStart;
      if (perfect) {
        world.perfectWaves += 1;
        world.events.push({ type: 'perfectwave', wave: world.wave });
      }
      // Flawless streak: a wave cleared without losing a life extends it.
      if (world.lives >= world.livesAtWaveStart) {
        world.flawlessStreak += 1;
        world.bestFlawless = Math.max(world.bestFlawless, world.flawlessStreak);
      }
      const bonus = CONFIG.WAVE_CLEAR_BONUS * world.wave
        + (perfect ? CONFIG.PERFECT_WAVE_BONUS : 0);
      world.score += bonus;
      world.heat = Math.max(0, world.heat + CONFIG.HEAT_WAVE_CLEAR_BONUS);
      world.banner = {
        text: t('banner.waveClear', { n: world.wave }),
        sub: perfect
          ? t('banner.waveClearPerfect', { b: bonus })
          : t('banner.waveClearSub', { b: bonus }),
        t: 0, life: CONFIG.WAVE_CLEAR_PAUSE,
      };
      world.events.push({ type: 'waveclear', wave: world.wave });
    }
  }

  // ---- bosses ---------------------------------------------------------------

  function isBossWave(wave) {
    return wave % CONFIG.BOSS_EVERY === 0;
  }

  /** Which boss guards this wave: the Warden on 5/15/25..., the Serpent
      on 10/20/30... — the two bosses alternate. */
  function bossKindFor(wave) {
    return wave % (CONFIG.BOSS_EVERY * 2) === 0 ? 'serpent' : 'warden';
  }

  function bossName(kind) {
    return t(kind === 'serpent' ? 'boss.serpent' : 'boss.warden');
  }

  function bossWeak(kind) {
    return kind === 'serpent' ? 'gold' : 'purple';
  }

  function bossWeakName(kind) {
    return t(kind === 'serpent' ? 'boss.weakGold' : 'boss.weakPurple');
  }

  function startBoss(kind) {
    const isSerpent = kind === 'serpent';
    const baseHp = isSerpent ? CONFIG.SERPENT_HP : CONFIG.BOSS_HP;
    const hp = Math.max(1, baseHp + diff().bossHp);
    world.boss = {
      kind,
      hp, maxHp: hp,
      x: CONFIG.WIDTH / 2,
      y: isSerpent ? CONFIG.SERPENT_Y : CONFIG.BOSS_Y,
      dir: 1, t: 0,
      dropTimer: isSerpent ? CONFIG.SERPENT_DROP_EVERY : CONFIG.BOSS_DROP_EVERY,
      dropCount: 0,
      attackT: CONFIG.BARRAGE_EVERY, // seconds until the first telegraphed volley
    };
    world.lastStandShown = false;
    world.objective = {
      kind: 'boss',
      target: world.boss.hp,
      progress: 0,
      // No "0/5" counter: the boss bar in the HUD carries the HP, so the
      // objective line just names the target (translated at creation time,
      // re-built by main.js on a language switch).
      label: t('objective.boss', { boss: bossName(kind) }),
    };
    world.banner = {
      text: isSerpent ? t('banner.bossSerpent') : t('banner.bossWarden'),
      sub: isSerpent ? t('banner.bossSerpentSub') : t('banner.bossWardenSub'),
      t: 0, life: 2.6,
    };
    world.events.push({ type: 'bosswave', wave: world.wave, kind });
  }

  function bossHit(m) {
    const boss = world.boss;
    if (!boss) return;
    // Only the boss's weak meteorite dents its armor.
    if (m.id !== bossWeak(boss.kind)) return;
    boss.hp -= 1;
    world.objective.progress += 1;
    const glow = boss.kind === 'serpent' ? '#ffd23c' : '#d68dff';
    burst(m.x, m.y, glow, 16, 180);
    addFloater(boss.x, (boss.y || CONFIG.BOSS_Y) + 62, t('floater.bossHit', { boss: bossName(boss.kind) }), glow);
    burst(boss.x, boss.y || CONFIG.BOSS_Y, glow, 12, 150);
    world.shakeT = Math.max(world.shakeT, 0.12);
    world.events.push({ type: 'bosshit', hp: boss.hp, kind: boss.kind });
    if (boss.hp <= 0) bossBreak();
  }

  function bossBreak() {
    const boss = world.boss;
    const isSerpent = boss.kind === 'serpent';
    const score = isSerpent ? CONFIG.SERPENT_SCORE : CONFIG.BOSS_SCORE;
    const by = boss.y || CONFIG.BOSS_Y;
    world.boss = null;
    // Last stand: breaking a boss on your last life pays a bonus — the
    // run's bravest moment, and the story you tell next run.
    const lastStandBonus = world.lives === 1 ? CONFIG.LAST_STAND_BONUS : 0;
    world.score += score + lastStandBonus;
    world.bossesBroken += 1;
    world.hitStopT = 0.12; // hit-stop: the break lands with a freeze-frame
    world.shakeT = Math.max(world.shakeT, 0.3);
    burst(boss.x, by, '#ffd23c', 40, 320);
    burst(boss.x, by, isSerpent ? '#ff7a2e' : '#b44dff', 30, 260);
    // The wreck showers loot: the Warden drops gold + coolant, the
    // Serpent drops emeralds + gold.
    const shower = isSerpent
      ? [{ id: 'green', n: 5 }, { id: 'gold', n: 3 }]
      : [{ id: 'gold', n: 5 }, { id: 'blue', n: 3 }];
    for (const s of shower) {
      for (let i = 0; i < s.n; i++) {
        world.meteorites.push({
          id: s.id, x: rng.range(60, CONFIG.WIDTH - 60), y: by + rng.range(0, 60),
          vy: 120, r: CONFIG.METEOR_RADIUS, rot: rng.range(0, Math.PI * 2),
          spin: rng.range(-1, 1), wobble: rng.range(0, Math.PI * 2),
        });
      }
    }
    world.events.push({ type: 'bossbreak', wave: world.wave, kind: boss.kind, lastStand: lastStandBonus > 0 });
    checkObjective();
    // The boss-break banner goes up AFTER checkObjective: the wave-clear
    // banner would otherwise overwrite it the same frame, and the player
    // would never see the boss break (or the LAST STAND WON line).
    world.banner = {
      text: t('banner.bossBroken', { boss: bossName(boss.kind) }),
      sub: lastStandBonus > 0
        ? t('banner.lastStandWon', { n: score + lastStandBonus })
        : t('banner.bossBrokenSub', { n: score }),
      kind: 'bossbreak',
      t: 0, life: 2.2,
    };
    // Clearing a boss secures everything banked so far — including the
    // wave-clear bonus — so the scrap is safe even if the run ends in
    // the wreck later. Set after checkObjective, so the bonus lands first.
    world.scrapSecured = scrapBanked();
    addFloater(world.shipX, CONFIG.SHIP_Y - 64, t('floater.scrapSecured', { n: world.scrapSecured }), '#ffd23c');
  }

  function bossDropSpread() {
    const boss = world.boss;
    if (!boss) return;
    boss.dropCount += 1;
    if (boss.kind === 'serpent') {
      // The Serpent sheds a mixed ember trail; every 3rd trail carries
      // a gold — the very thing that breaks it.
      const every3rd = boss.dropCount % 3 === 0;
      const drops = [
        { id: 'red', dx: -60 }, { id: 'blue', dx: 0 },
        { id: every3rd ? 'gold' : 'gray', dx: 60 },
      ];
      for (const d of drops) {
        world.meteorites.push({
          id: d.id, x: Math.max(30, Math.min(CONFIG.WIDTH - 30, boss.x + d.dx)),
          y: (boss.y || CONFIG.SERPENT_Y) + 46,
          vy: CONFIG.FALL_BASE_SPEED + 40, r: CONFIG.METEOR_RADIUS,
          rot: rng.range(0, Math.PI * 2), spin: rng.range(-1, 1),
          wobble: rng.range(0, Math.PI * 2),
        });
      }
      return;
    }
    const every4th = boss.dropCount % 4 === 0;
    const drops = [
      { id: 'gray', dx: -70 }, { id: 'gray', dx: 70 },
      { id: 'red', dx: -28 }, { id: every4th ? 'purple' : 'red', dx: 28 },
    ];
    for (const d of drops) {
      world.meteorites.push({
        id: d.id, x: Math.max(30, Math.min(CONFIG.WIDTH - 30, boss.x + d.dx)),
        y: CONFIG.BOSS_Y + 52,
        vy: CONFIG.FALL_BASE_SPEED + 55, r: CONFIG.METEOR_RADIUS,
        rot: rng.range(0, Math.PI * 2), spin: rng.range(-1, 1),
        wobble: rng.range(0, Math.PI * 2),
      });
    }
  }

  // ---- timed crises (round 3e) ------------------------------------------
  // Two timed crises rotate, one at a time, never during a boss wave:
  // a METEOR SHOWER (dense mixed rain — judge fast, move fast) and a
  // FURNACE SURGE (heat climbs on its own — vent or catch blue, fast).
  // A surge always starts with the vent ready: the counter is in hand
  // before the crisis lands.

  function startCrisis(kind) {
    world.crisis = {
      kind,
      t: kind === 'shower' ? CONFIG.SHOWER_DURATION : CONFIG.SURGE_DURATION,
    };
    world.lastCrisisKind = kind;
    if (kind === 'shower') {
      world.banner = {
        text: t('banner.shower'),
        sub: t('banner.showerSub'),
        kind: 'danger', t: 0, life: 2.0,
      };
    } else {
      world.ventCooldown = 0; // the vent is always ready when a surge hits
      world.banner = {
        text: t('banner.surge'),
        sub: t('banner.surgeSub'),
        kind: 'danger', t: 0, life: 2.0,
      };
    }
    world.events.push({ type: 'crisis', kind });
  }

  function endCrisis() {
    const kind = world.crisis.kind;
    world.crisis = null;
    world.crisisTimer = CONFIG.CRISIS_MIN_GAP
      + rng.float() * (CONFIG.CRISIS_MAX_GAP - CONFIG.CRISIS_MIN_GAP);
    world.events.push({ type: 'crisisend', kind });
  }

  /** Boss barrage (round 3e): the boss fires a volley of bolts at the
      ship's neighbourhood — but every bolt is telegraphed first. The
      flashing markers show exactly where they will land, 0.8s before
      they fall. Move away and they miss. Never a guaranteed hit. */
  function fireBarrage(boss) {
    for (let i = 0; i < CONFIG.BARRAGE_BOLTS; i++) {
      const x = Math.max(
        40,
        Math.min(
          CONFIG.WIDTH - 40,
          world.shipX + (i - 1) * CONFIG.BARRAGE_SPREAD + rng.range(-30, 30),
        ),
      );
      world.telegraphs.push({ x, t: CONFIG.BARRAGE_TELEGRAPH });
    }
    world.events.push({ type: 'bossattack', bolts: CONFIG.BARRAGE_BOLTS });
  }

  // ---- between-wave draft ----------------------------------------------------

  function openDraft() {
    const unowned = BOON_ORDER.filter((id) => !world.boons[id]);
    // Shuffle the unowned boons (seeded) and take up to 3; fill the rest
    // with the repeatable fillers so there are always 3 cards.
    for (let i = unowned.length - 1; i > 0; i--) {
      const j = Math.floor(rng.float() * (i + 1));
      [unowned[i], unowned[j]] = [unowned[j], unowned[i]];
    }
    const options = unowned.slice(0, 3);
    for (const id of BOON_REPEATABLES) {
      if (options.length >= 3) break;
      options.push(id);
    }
    world.draft = options;
    world.events.push({ type: 'draft', options });
  }

  function applyDraft(id) {
    if (!world.draft || !world.draft.includes(id)) return;
    const def = BOONS[id];
    world.draft = null;
    if (id === 'scrap') {
      world.score += 500;
      addFloater(world.shipX, CONFIG.SHIP_Y - 44, t('floater.scrapCache'), def.color);
    } else if (id === 'repair') {
      if (world.lives < CONFIG.LIVES_MAX) {
        world.lives += 1;
        addFloater(world.shipX, CONFIG.SHIP_Y - 44, t('floater.hullPatch'), def.color);
      } else {
        world.score += 500;
        addFloater(world.shipX, CONFIG.SHIP_Y - 44, t('floater.hullPatchPts'), def.color);
      }
    } else {
      world.boons[id] = true;
      if (id === 'wide') world.catchDx = CONFIG.CATCH_DX_WIDE;
      if (id === 'aegis') world.shield = true;
      addFloater(world.shipX, CONFIG.SHIP_Y - 44, t('floater.boonForged', { name: boonName(id) }), def.color);
    }
    burst(world.shipX, CONFIG.SHIP_Y - 10, def.color, 18, 170);
    world.events.push({ type: 'draftpick', boon: id });
    checkSynergies();
    nextWave();
  }

  // ---- forge synergies -----------------------------------------------------

  /** After a draft pick, forge every synergy whose two boons are now owned. */
  function checkSynergies() {
    for (const id of SYNERGY_ORDER) {
      if (world.synergies[id]) continue;
      const def = SYNERGIES[id];
      if (!def.needs.every((b) => world.boons[b])) continue;
      world.synergies[id] = true;
      if (id === 'tractor') world.catchDx = CONFIG.CATCH_DX_TRACTOR;
      world.banner = {
        text: t('banner.synergy', { name: synergyName(id) }),
        sub: synergyBlurb(id),
        t: 0, life: 2.4,
      };
      burst(world.shipX, CONFIG.SHIP_Y - 10, def.color, 26, 220);
      addFloater(world.shipX, CONFIG.SHIP_Y - 64, t('floater.synergyForged', { name: synergyName(id) }), def.color);
      world.events.push({ type: 'synergy', synergy: id });
    }
  }

  /** Which synergy (if any) would forging boon `id` complete? Used by the
      draft screen to tag the card that unlocks a synergy. */
  function wouldSynergize(id) {
    return wouldSynergizeFor(world.boons, world.synergies, id);
  }

  /** Meltdown (round 3e): fired only when the 5-second countdown runs
      out with the core still above 85%. The banner is set here, before
      loseLife, so the LIFE LOST banner never overwrites it. */
  function triggerMeltdown() {
    world.heat = CONFIG.HEAT_MELTDOWN_RESET;
    world.inRedline = false; // you did not escape — you melted down
    world.meltdownT = null;
    world.meltdownFlash = 0.6;
    world.hitStopT = 0.1;
    world.shakeT = CONFIG.SHAKE_TIME;
    world.banner = { text: t('banner.meltdown'), sub: t('banner.meltdownSub'), kind: 'life', t: 0, life: 1.8 };
    world.events.push({ type: 'meltdown' });
    loseLife('meltdown', true);
  }

  function nextWave() {
    const prevTier = slagTier(world.wave);
    world.wave += 1;
    world.missedAtWaveStart = world.missedTotal;
    world.livesAtWaveStart = world.lives;
    world.intermission = false;
    world.meteorites.length = 0;
    world.telegraphs.length = 0; // a new wave clears the old warnings
    world.bolts.length = 0;
    world.waveAge = 0;
    // SKY REAPER: the forgiven miss refreshes every wave.
    world.freeMissUsed = false;
    // AEGIS PLATING: every wave starts with a shield up.
    if (world.boons.aegis) world.shield = true;
    if (isBossWave(world.wave)) {
      startBoss(bossKindFor(world.wave));
    } else {
      world.objective = makeObjective(world.wave);
      world.banner = { text: t('banner.wave', { n: world.wave }), sub: world.objective.label, t: 0, life: 2.2 };
    }
    // Round 3c: the punishment tier rises at waves 5 and 10 — announced
    // on the banner (short, so it fits) and by a toast (the full story).
    // No surprises: the player sees the stakes rise before they pay them.
    const newTier = slagTier(world.wave);
    if (newTier > prevTier && world.banner) {
      world.banner.sub += isBossWave(world.wave)
        ? (newTier === 2 ? t('banner.tierUp2Short') : t('banner.tierUp3Short'))
        : (newTier === 2 ? t('banner.tierUp2') : t('banner.tierUp3'));
      world.events.push({ type: 'tierup', tier: newTier });
    }
    world.events.push({ type: 'wave', wave: world.wave });
  }

  function applyPowerup(p) {
    const def = POWERUP_TYPES[p.id];
    world.powerupsCaught[p.id] += 1;
    if (p.id === 'shield') {
      world.shield = true;
      addFloater(p.x, p.y - 16, t('floater.shieldUp'), def.color);
    } else if (p.id === 'magnet') {
      world.magnetT = CONFIG.POWERUP_MAGNET_TIME;
      addFloater(p.x, p.y - 16, t('floater.magnet'), def.color);
    } else if (p.id === 'slow') {
      world.slowT = CONFIG.POWERUP_SLOW_TIME;
      addFloater(p.x, p.y - 16, t('floater.slow'), def.color);
    } else if (p.id === 'double') {
      world.doubleT = CONFIG.POWERUP_DOUBLE_TIME;
      addFloater(p.x, p.y - 16, t('floater.double'), def.color);
    } else if (p.id === 'life') {
      world.lives = Math.min(CONFIG.LIVES_MAX, world.lives + 1);
      addFloater(p.x, p.y - 16, t('floater.life'), def.color);
    }
    burst(p.x, p.y, def.color, 14, 150);
    world.events.push({ type: 'powerup', kind: p.id });
  }

  // ---- per-frame update --------------------------------------------------

  function update(dt, input) {
    // Timers that run even on the title screen (ambient embers use world.time).
    world.time += dt;

    if (world.screen !== 'playing') return;
    if (world.paused || world.bestiaryOpen || world.panelOpen) return;
    // The draft pauses the run: the player is choosing a forge boon.
    if (world.draft) {
      updateParticles(dt);
      updateFloaters(dt);
      return;
    }

    // Hit-stop: a brief freeze-frame after a big hit (boss break,
    // meltdown, gold catch). Particles and floaters still drift.
    if (world.hitStopT > 0) {
      world.hitStopT = Math.max(0, world.hitStopT - dt);
      updateParticles(dt);
      updateFloaters(dt);
      return;
    }

    // Cooldowns / effect timers.
    world.ventCooldown = Math.max(0, world.ventCooldown - dt);
    world.invulnT = Math.max(0, world.invulnT - dt);
    world.magnetT = Math.max(0, world.magnetT - dt);
    world.slowT = Math.max(0, world.slowT - dt);
    world.doubleT = Math.max(0, world.doubleT - dt);
    world.feverT = Math.max(0, world.feverT - dt);
    world.shakeT = Math.max(0, world.shakeT - dt);
    world.meltdownFlash = Math.max(0, world.meltdownFlash - dt);
    world.lifeLostT = Math.max(0, world.lifeLostT - dt);
    world.guidanceT = Math.max(0, world.guidanceT - dt);
    // Danger level, recomputed every frame from heat + lives. Rising a
    // level fires an event (alarm sting + faster music); at CRITICAL the
    // heart beats until the danger passes.
    const prevDanger = world.danger;
    world.danger = dangerLevel();
    if (world.danger > prevDanger) {
      world.events.push({ type: 'danger', level: world.danger });
    }
    if (world.danger === 2) {
      world.heartbeatT -= dt;
      if (world.heartbeatT <= 0) {
        world.heartbeatT = world.heat >= 95
          ? CONFIG.HEARTBEAT_INTERVAL_HOT
          : CONFIG.HEARTBEAT_INTERVAL;
        world.events.push({ type: 'heartbeat' });
      }
    } else {
      world.heartbeatT = 0;
    }
    // Near-death escapes: the core crossing 95% sounds the red-line
    // alarm AND starts a 5-second MELTDOWN COUNTDOWN (round 3e) — a
    // visible deadline, not an instant death. Cool below 85% before it
    // runs out and it is a CLOSE CALL; let it run out and the core melts.
    if (world.heat >= CONFIG.REDLINE_HEAT && !world.inRedline) {
      world.inRedline = true;
      world.redlinePeak = world.heat;
      world.meltdownT = CONFIG.MELTDOWN_COUNTDOWN;
      world.banner = {
        text: t('banner.redline'),
        sub: t('banner.redlineSub'),
        kind: 'danger', t: 0, life: 1.8,
      };
      world.events.push({ type: 'redline', heat: world.heat });
      world.events.push({ type: 'countdown', seconds: CONFIG.MELTDOWN_COUNTDOWN });
    } else if (world.inRedline) {
      world.redlinePeak = Math.max(world.redlinePeak, world.heat);
      if (world.heat < CONFIG.REDLINE_SAFE_HEAT) {
        world.inRedline = false;
        world.meltdownT = null;
        world.closeCalls += 1;
        world.closestCall = Math.max(world.closestCall, world.redlinePeak);
        const bonus = CONFIG.CLOSE_CALL_BONUS;
        world.score += bonus;
        world.banner = {
          text: t('banner.closeCall'),
          sub: t('banner.closeCallSub', { n: 100 - Math.round(world.redlinePeak), b: bonus }),
          kind: 'close', t: 0, life: 2.0,
        };
        world.events.push({ type: 'closecall', peak: world.redlinePeak, bonus });
      } else if (world.meltdownT !== null && !world.intermission && !world.draft) {
        // The countdown freezes while the wave is clearing or a draft is
        // open — the player cannot act then, so the clock cannot run.
        world.meltdownT -= dt;
        if (world.meltdownT <= 0) triggerMeltdown();
      }
    }
    // Last stand: one life left and the boss one hit from breaking.
    if (world.boss && world.lives === 1 && world.boss.hp === 1 && !world.lastStandShown) {
      world.lastStandShown = true;
      world.banner = {
        text: t('banner.lastStand'),
        sub: t('banner.lastStandSub', { boss: bossName(world.boss.kind) }),
        kind: 'danger', t: 0, life: 2.2,
      };
      world.events.push({ type: 'laststand' });
    }
    if (world.banner) {
      world.banner.t += dt;
      if (world.banner.t >= world.banner.life) world.banner = null;
    }

    // Wave-clear intermission: let the banner play, then open the draft.
    if (world.intermission) {
      world.waveClearT -= dt;
      updateParticles(dt);
      updateFloaters(dt);
      if (world.waveClearT <= 0) openDraft();
      return;
    }

    // The boss sweeps the top of the screen and rains meteorites. The
    // Warden lumbers side to side; the Serpent slithers in a sine wave,
    // faster and lower.
    if (world.boss) {
      const boss = world.boss;
      const isSerpent = boss.kind === 'serpent';
      const speed = isSerpent ? CONFIG.SERPENT_SWEEP_SPEED : CONFIG.BOSS_SWEEP_SPEED;
      const edge = isSerpent ? 100 : 120;
      boss.t += dt;
      boss.x += boss.dir * speed * dt;
      if (boss.x < edge) { boss.x = edge; boss.dir = 1; }
      if (boss.x > CONFIG.WIDTH - edge) { boss.x = CONFIG.WIDTH - edge; boss.dir = -1; }
      if (isSerpent) {
        boss.y = CONFIG.SERPENT_Y + Math.sin(boss.t * 2.2) * 45;
      }
      boss.dropTimer -= dt;
      if (boss.dropTimer <= 0) {
        bossDropSpread();
        const every = isSerpent ? CONFIG.SERPENT_DROP_EVERY : CONFIG.BOSS_DROP_EVERY;
        boss.dropTimer = every * rng.range(0.85, 1.15);
      }
      // Boss barrage: a telegraphed volley every few seconds while the
      // boss is up. The markers come first; the bolts come 0.8s later.
      // (attackT may be missing on staged boss objects — default it.)
      boss.attackT = (boss.attackT === undefined ? CONFIG.BARRAGE_EVERY : boss.attackT) - dt;
      if (boss.attackT <= 0) {
        fireBarrage(boss);
        boss.attackT = CONFIG.BARRAGE_EVERY * rng.range(0.9, 1.1);
      }
    }

    // Solar flare schedule.
    if (world.flare === 'idle' && world.time >= world.nextFlareAt) {
      world.flare = 'warning';
      world.flareT = 0;
      world.banner = { text: t('banner.flareWarn'), sub: t('banner.flareWarnSub'), t: 0, life: CONFIG.FLARE_WARNING };
      world.events.push({ type: 'flarewarning' });
    } else if (world.flare === 'warning') {
      world.flareT += dt;
      if (world.flareT >= CONFIG.FLARE_WARNING) {
        world.flare = 'active';
        world.flareT = 0;
        world.events.push({ type: 'flare' });
      }
    } else if (world.flare === 'active') {
      world.flareT += dt;
      if (world.flareT >= CONFIG.FLARE_DURATION) {
        world.flare = 'idle';
        world.flareT = 0;
        world.nextFlareAt = world.time + CONFIG.FLARE_EVERY;
        world.banner = { text: t('banner.flarePassed'), sub: t('banner.flarePassedSub'), t: 0, life: 1.6 };
      }
    }

    // Timed crises (round 3e): one at a time, never during a boss wave
    // or the first seconds of a wave, and never twice in a row the same
    // kind — the rotation itself is the fairness. A surge heats the core
    // on its own while it runs.
    world.waveAge += dt;
    world.crisisTimer -= dt;
    if (!world.crisis && world.crisisTimer <= 0 && !world.boss
      && world.wave >= 2 && world.waveAge > 5) {
      const kind = world.lastCrisisKind === 'shower' ? 'surge'
        : world.lastCrisisKind === 'surge' ? 'shower'
          : (rng.float() < 0.5 ? 'shower' : 'surge');
      startCrisis(kind);
    }
    if (world.crisis) {
      world.crisis.t -= dt;
      if (world.crisis.kind === 'surge') {
        world.heat = Math.min(CONFIG.HEAT_MAX, world.heat + CONFIG.SURGE_HEAT_PER_S * dt);
      }
      if (world.crisis.t <= 0) endCrisis();
    }

    // Ship movement: keyboard, or mouse target if the pointer moved recently.
    // SWIFT SAILS: the ship flies 25% faster.
    const speed = CONFIG.SHIP_SPEED * (world.boons.swift ? 1.25 : 1);
    if (input.left) world.shipX -= speed * dt;
    if (input.right) world.shipX += speed * dt;
    if (input.mouseActive && input.mouseX !== null && !input.left && !input.right) {
      const dx = input.mouseX - world.shipX;
      const step = speed * 1.4 * dt;
      world.shipX += Math.max(-step, Math.min(step, dx));
    }
    world.shipX = Math.max(CONFIG.SHIP_MIN_X, Math.min(CONFIG.SHIP_MAX_X, world.shipX));

    if (input.ventPressed) vent();

    // Spawning. During a meteor shower the rain comes much denser.
    world.spawnTimer -= dt;
    if (world.spawnTimer <= 0) {
      spawnMeteorite();
      const interval = (world.crisis && world.crisis.kind === 'shower')
        ? CONFIG.SHOWER_INTERVAL
        : spawnIntervalFor(world.wave, diff().spawn);
      world.spawnTimer = interval * rng.range(0.75, 1.25);
    }
    // Fairness floor: when the core is hot and no blue has shown up for
    // a while, one is dropped near the ship — the way out, made visible.
    world.timeSinceBlue += dt;
    if (world.timeSinceBlue > CONFIG.BLUE_FLOOR_DELAY
      && world.heat >= CONFIG.BLUE_FLOOR_HEAT
      && !world.meteorites.some((m) => m.id === 'blue')) {
      spawnBlueNearShip();
    }
    world.powerTimer -= dt;
    if (world.powerTimer <= 0) {
      spawnPowerup();
      world.powerTimer = CONFIG.POWERUP_EVERY * rng.range(0.8, 1.25);
    }

    // Meteorites fall, wobble, get magnet-pulled, get caught or missed.
    const mult = fallSpeedMult();
    const catchY = CONFIG.SHIP_Y;
    for (let i = world.meteorites.length - 1; i >= 0; i--) {
      const m = world.meteorites[i];
      // Fairness floor: gray slag can never fall faster than the cap —
      // not even during a solar flare — so the player always has at
      // least ~0.9s to react to a slag that appears at the top.
      const effVy = m.id === 'gray' ? Math.min(m.vy * mult, CONFIG.GRAY_MAX_VY) : m.vy * mult;
      m.y += effVy * dt;
      m.rot += m.spin * dt;
      m.wobble += dt * 3;
      m.x += Math.sin(m.wobble) * 12 * dt;
      // Splitter fragments drift apart sideways.
      if (m.vx) m.x += m.vx * dt;
      m.x = Math.max(16, Math.min(CONFIG.WIDTH - 16, m.x));
      if (world.magnetT > 0 && m.id !== 'gray') {
        const dx = world.shipX - m.x;
        m.x += Math.max(-260 * dt, Math.min(260 * dt, dx * 3 * dt));
      }
      // MAGNET HEART: nearby meteorites always drift a little toward the ship.
      if (world.boons.magnet && m.id !== 'gray') {
        const dx = world.shipX - m.x;
        const radius = magnetRadius();
        if (Math.abs(dx) < radius) m.x += Math.max(-90 * dt, Math.min(90 * dt, dx * 1.5 * dt));
      }
      const dx = Math.abs(m.x - world.shipX);
      const dy = Math.abs(m.y - catchY);
      if (dy < CONFIG.CATCH_DY && dx < world.catchDx) {
        if (m.id === 'gray') {
          if (world.shield) {
            world.shield = false;
            burst(m.x, m.y, '#7de3ff', 18, 180);
            addFloater(m.x, m.y - 18, t('floater.shieldBlock'), '#7de3ff');
            world.events.push({ type: 'shieldblock' });
          } else {
            // Heavy slag (wave 10+) costs 2 lives.
            loseLife('slag', false, m.heavy ? 2 : 1);
          }
          world.meteorites.splice(i, 1);
        } else {
          applyCatch(m);
          world.meteorites.splice(i, 1);
        }
        continue;
      }
      // Graze: slag that brushes past the ship without hitting pays —
      // heavy slag pays double, for the bigger risk.
      if (m.id === 'gray' && !m.grazed && m.y > catchY + CONFIG.CATCH_DY
        && m.y < catchY + 90 && dx < grazeBand()) {
        m.grazed = true;
        const bonus = m.heavy
          ? Math.max(CONFIG.HEAVY_GRAZE_BONUS, grazeBonus())
          : grazeBonus();
        world.score += bonus;
        addFloater(m.x, m.y - 18, t('floater.graze', { n: bonus }), '#7de3ff');
        world.events.push({ type: 'graze' });
      }
      if (m.y > CONFIG.HEIGHT - CONFIG.FURNACE_HEIGHT + 10) {
        // Tutorial step 4: let a gray slag sail past untouched.
        if (m.id === 'gray' && world.tutorial.active && !world.tutorial.done
          && world.tutorial.step === 3) {
          world.tutorial.step = 4;
          world.tutorial.done = true;
          world.tutorial.active = false;
          world.banner = {
            text: t('banner.tutorialDone'),
            sub: t('banner.tutorialDoneSub'),
            t: 0, life: 2.4,
          };
          world.events.push({ type: 'tutorialdone' });
        }
        applyMiss(m);
        world.meteorites.splice(i, 1);
      }
    }

    // Boss barrage: telegraphs count down, then become falling bolts.
    // A bolt is hostile, not catchable — it hits like slag (1 life),
    // but a shield blocks it, and simply not being there dodges it.
    for (let i = world.telegraphs.length - 1; i >= 0; i--) {
      const tg = world.telegraphs[i];
      tg.t -= dt;
      if (tg.t <= 0) {
        world.bolts.push({
          x: tg.x,
          y: (world.boss ? (world.boss.y || CONFIG.BOSS_Y) : CONFIG.BOSS_Y) + 50,
          vy: CONFIG.BARRAGE_BOLT_SPEED, r: 10,
        });
        world.telegraphs.splice(i, 1);
      }
    }
    for (let i = world.bolts.length - 1; i >= 0; i--) {
      const b = world.bolts[i];
      b.y += b.vy * dt;
      if (Math.abs(b.y - catchY) < CONFIG.CATCH_DY && Math.abs(b.x - world.shipX) < world.catchDx) {
        if (world.shield) {
          world.shield = false;
          burst(b.x, b.y, '#7de3ff', 18, 180);
          addFloater(b.x, b.y - 18, t('floater.shieldBlock'), '#7de3ff');
          world.events.push({ type: 'shieldblock' });
        } else {
          loseLife('bolt');
        }
        world.bolts.splice(i, 1);
        continue;
      }
      if (b.y > CONFIG.HEIGHT - CONFIG.FURNACE_HEIGHT + 10) world.bolts.splice(i, 1);
    }

    // Power-ups fall and get caught.
    for (let i = world.powerups.length - 1; i >= 0; i--) {
      const p = world.powerups[i];
      p.y += p.vy * dt;
      p.t += dt;
      if (Math.abs(p.y - catchY) < CONFIG.CATCH_DY && Math.abs(p.x - world.shipX) < world.catchDx) {
        applyPowerup(p);
        world.powerups.splice(i, 1);
        continue;
      }
      if (p.y > CONFIG.HEIGHT - CONFIG.FURNACE_HEIGHT + 10) world.powerups.splice(i, 1);
    }

    updateParticles(dt);
    updateFloaters(dt);
  }

  function updateParticles(dt) {
    for (let i = world.particles.length - 1; i >= 0; i--) {
      const p = world.particles[i];
      p.t += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 160 * dt;
      if (p.t >= p.life) world.particles.splice(i, 1);
    }
    // Cap the particle list so a long run cannot grow memory unboundedly.
    if (world.particles.length > 400) world.particles.splice(0, world.particles.length - 400);
  }

  function updateFloaters(dt) {
    for (let i = world.floaters.length - 1; i >= 0; i--) {
      const f = world.floaters[i];
      f.t += dt;
      f.y -= 34 * dt;
      if (f.t >= f.life) world.floaters.splice(i, 1);
    }
  }

  /** Drain the event queue (called by main.js once per frame). */
  function takeEvents() {
    const evts = world.events;
    world.events = [];
    return evts;
  }

  return {
    state: world,
    startRun,
    update,
    vent,
    loseLife,
    openDraft,
    applyDraft,
    applyMeta,
    setDifficulty,
    setShip,
    scrapBanked,
    scrapPayout,
    takeEvents,
    wouldSynergize,
    chainMultiplier,
    bossKindFor,
    bossName,
    bossWeakName,
    redsUntilMeltdown: () => redsUntilMeltdown(world.heat, world.flare === 'active'),
  };
}
