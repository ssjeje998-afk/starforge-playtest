// STARFORGE — world.js
// Game state, spawning, waves, objectives, solar flares, heat, lives, combo,
// power-ups and the bestiary counts. Pure logic: no DOM, no canvas, no
// Date.now() — everything advances from the dt the game loop hands in, and
// all randomness comes from the seeded RNG, so a run is reproducible.

import { CONFIG, DIFFICULTY, METEOR_TYPES, METEOR_ORDER, POWERUP_TYPES, POWERUP_ORDER, WAVE_OBJECTIVES, BOONS, BOON_ORDER, BOON_REPEATABLES, SYNERGIES, SYNERGY_ORDER } from './config.js';
import { RNG } from './random.js';

export { METEOR_TYPES, METEOR_ORDER, POWERUP_TYPES, POWERUP_ORDER, BOONS, BOON_ORDER, SYNERGIES, SYNERGY_ORDER, DIFFICULTY };

/** How many more reds until the core melts down at the current heat. */
export function redsUntilMeltdown(heat, flareActive) {
  const perRed = flareActive ? CONFIG.HEAT_RED_FLARE : CONFIG.HEAT_RED;
  return Math.max(0, Math.ceil((CONFIG.HEAT_MAX - heat) / perRed));
}

function makeObjective(wave) {
  const def = WAVE_OBJECTIVES[(wave - 1) % WAVE_OBJECTIVES.length];
  const cycles = Math.floor((wave - 1) / WAVE_OBJECTIVES.length);
  const target = def.base + def.perWave * (wave - 1) + cycles * 4;
  return {
    kind: def.kind,
    target,
    progress: 0,
    label: `${def.verb} ${target} ${def.noun}`,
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
    banner: null, // { text, sub, t } centre-screen banner
    bestiary: {}, // meteorite id -> caught count
    powerupsCaught: {},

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
    const table = METEOR_ORDER.map((id) => ({
      key: id,
      weight: (id === 'purple' && world.boss && world.boss.kind === 'warden')
        ? CONFIG.BOSS_PURPLE_WEIGHT
        : (id === 'gold' && world.boss && world.boss.kind === 'serpent')
          ? CONFIG.SERPENT_GOLD_WEIGHT
          : METEOR_TYPES[id].weight,
    }));
    const id = rng.weighted(table);
    const type = METEOR_TYPES[id];
    const speed = (CONFIG.FALL_BASE_SPEED + (world.wave - 1) * CONFIG.FALL_PER_WAVE
      + rng.range(0, CONFIG.FALL_VARIANCE)) * diff().fall;
    world.meteorites.push({
      id, x: rng.range(30, CONFIG.WIDTH - 30), y: -24,
      vy: speed, r: CONFIG.METEOR_RADIUS + rng.range(-2, 4),
      rot: rng.range(0, Math.PI * 2), spin: rng.range(-1.2, 1.2),
      wobble: rng.range(0, Math.PI * 2),
    });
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
    return m;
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
    world.banner = { text: 'WAVE 1', sub: world.objective.label, t: 0, life: 2.2 };
    world.events.push({ type: 'start' });
  }

  function vent() {
    if (world.screen !== 'playing' || world.paused || world.bestiaryOpen || world.panelOpen) return;
    if (world.ventCooldown > 0) return;
    const cooling = ventCooling();
    world.heat = Math.max(0, world.heat + cooling);
    world.ventCooldown = ventCooldownMax();
    burst(world.shipX, CONFIG.SHIP_Y - 10, '#7de3ff', 18, 160);
    addFloater(world.shipX, CONFIG.SHIP_Y - 44, `VENT ${cooling} HEAT`, '#7de3ff');
    world.events.push({ type: 'vent' });
    // Tutorial step 3: press Space to vent.
    if (world.tutorial.active && world.tutorial.step === 2) {
      world.tutorial.step = 3;
      world.events.push({ type: 'tutorial', step: 3 });
    }
  }

  function applyCatch(m) {
    const type = METEOR_TYPES[m.id];
    // Furnace chain: same colour in a row builds a chain (a different
    // colour starts a new chain of 1). Chain tiers pay a bonus on every
    // catch while the chain holds.
    if (world.chainColor === m.id) world.chainLen += 1;
    else { world.chainColor = m.id; world.chainLen = 1; }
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
        text: '🔥 FURNACE FEVER! 🔥',
        sub: `Chain ×8 — every point DOUBLED for ${CONFIG.FEVER_DURATION}s!`,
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
      addFloater(m.x, m.y - 38, `THERMAL SWAP +${swapBonus}`, '#7de3ff');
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
    const heatTxt = heatFor(m.id) > 0 ? `+${heatFor(m.id)} HEAT` : `${heatFor(m.id)} HEAT`;
    addFloater(m.x, m.y - 18, `+${gained}`, type.glow);
    addFloater(m.x, m.y + 2, heatTxt, heatFor(m.id) > 0 ? '#ff8a3c' : '#7de3ff');
    if (world.chainLen >= 3) {
      addFloater(m.x, m.y + 22, `CHAIN ×${world.chainLen} +${Math.round((chainMult - 1) * 100)}%`, '#ffd23c');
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
    // A caught weak meteorite dents the boss's armor while it is up.
    if (world.boss) bossHit(m);
    world.events.push({ type: 'catch', kind: m.id, multiplier: world.multiplier });
    // Bonus life every 10,000 points.
    if (world.score >= world.nextLifeAt) {
      world.nextLifeAt += CONFIG.LIFE_MILESTONE;
      if (world.lives < CONFIG.LIVES_MAX) {
        world.lives += 1;
        addFloater(world.shipX, CONFIG.SHIP_Y - 64, '+1 LIFE — 10,000 PTS!', '#ff6b81');
        world.events.push({ type: 'powerup', kind: 'life' });
      }
    }
    checkObjective();
    checkMeltdown();
  }

  function applyMiss(m) {
    // Only catchable meteorites cost the combo when missed. Slag sailing
    // past is a successful dodge.
    if (m.id === 'gray') return;
    // SKY REAPER: the first missed catchable each wave is forgiven —
    // streak, chain and perfect wave all survive.
    if (world.synergies.reaper && !world.freeMissUsed) {
      world.freeMissUsed = true;
      addFloater(m.x, CONFIG.HEIGHT - 130, 'SKY REAPER — miss forgiven!', '#ffd23c');
      world.events.push({ type: 'reaper' });
      return;
    }
    world.streak = 0;
    world.multiplier = 1;
    world.chainColor = null;
    world.chainLen = 0;
    world.missedTotal += 1;
    addFloater(m.x, CONFIG.HEIGHT - 130, 'MISSED', '#9aa3ad');
    world.events.push({ type: 'miss', kind: m.id });
  }

  function loseLife(reason, force = false) {
    if (world.invulnT > 0 && !force) return;
    world.lives -= 1;
    world.streak = 0;
    world.multiplier = 1;
    world.chainColor = null;
    world.chainLen = 0;
    world.invulnT = CONFIG.INVULN_TIME;
    world.shakeT = CONFIG.SHAKE_TIME;
    burst(world.shipX, CONFIG.SHIP_Y, '#ff4d2e', 26, 220);
    world.events.push({ type: 'hit', reason });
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
      const bonus = CONFIG.WAVE_CLEAR_BONUS * world.wave
        + (perfect ? CONFIG.PERFECT_WAVE_BONUS : 0);
      world.score += bonus;
      world.heat = Math.max(0, world.heat + CONFIG.HEAT_WAVE_CLEAR_BONUS);
      world.banner = {
        text: `WAVE ${world.wave} CLEAR!`,
        sub: perfect
          ? `PERFECT WAVE — nothing missed!  +${bonus} bonus  ·  core cooled −10`
          : `Objective complete  +${bonus} bonus  ·  core cooled −10`,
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
    return kind === 'serpent' ? 'CINDER SERPENT' : 'FORGE WARDEN';
  }

  function bossWeak(kind) {
    return kind === 'serpent' ? 'gold' : 'purple';
  }

  function bossWeakName(kind) {
    return kind === 'serpent' ? 'GOLD meteorites' : 'PURPLE volatile cores';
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
    };
    world.objective = {
      kind: 'boss',
      target: world.boss.hp,
      progress: 0,
      label: `Break the ${bossName(kind)} 0/${world.boss.hp}`,
    };
    world.banner = {
      text: isSerpent ? '🐍 CINDER SERPENT 🐍' : '⚠ FORGE WARDEN ⚠',
      sub: isSerpent
        ? 'A fire-serpent coils above the furnace — catch GOLD meteorites to break it!'
        : 'A giant slag beast guards the furnace — catch PURPLE volatile cores to break its armor!',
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
    addFloater(boss.x, (boss.y || CONFIG.BOSS_Y) + 62, `${bossName(boss.kind)} HIT!`, glow);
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
    world.score += score;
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
    world.banner = {
      text: `${bossName(boss.kind)} BROKEN!`,
      sub: `+${score} points — the furnace is yours again`,
      t: 0, life: 2.2,
    };
    world.events.push({ type: 'bossbreak', wave: world.wave, kind: boss.kind });
    checkObjective();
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
      addFloater(world.shipX, CONFIG.SHIP_Y - 44, 'SCRAP CACHE +500', def.color);
    } else if (id === 'repair') {
      if (world.lives < CONFIG.LIVES_MAX) {
        world.lives += 1;
        addFloater(world.shipX, CONFIG.SHIP_Y - 44, 'HULL PATCH +1 LIFE', def.color);
      } else {
        world.score += 500;
        addFloater(world.shipX, CONFIG.SHIP_Y - 44, 'HULL PATCH +500', def.color);
      }
    } else {
      world.boons[id] = true;
      if (id === 'wide') world.catchDx = CONFIG.CATCH_DX_WIDE;
      if (id === 'aegis') world.shield = true;
      addFloater(world.shipX, CONFIG.SHIP_Y - 44, `${def.name} FORGED!`, def.color);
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
        text: `⚡ SYNERGY FORGED: ${def.name}! ⚡`,
        sub: def.blurb,
        t: 0, life: 2.4,
      };
      burst(world.shipX, CONFIG.SHIP_Y - 10, def.color, 26, 220);
      addFloater(world.shipX, CONFIG.SHIP_Y - 64, `⚡ ${def.name} FORGED!`, def.color);
      world.events.push({ type: 'synergy', synergy: id });
    }
  }

  /** Which synergy (if any) would forging boon `id` complete? Used by the
      draft screen to tag the card that unlocks a synergy. */
  function wouldSynergize(id) {
    return wouldSynergizeFor(world.boons, world.synergies, id);
  }

  function checkMeltdown() {
    if (world.heat >= CONFIG.HEAT_MAX) {
      world.heat = CONFIG.HEAT_MELTDOWN_RESET;
      world.meltdownFlash = 0.6;
      world.hitStopT = 0.1;
      world.shakeT = CONFIG.SHAKE_TIME;
      world.banner = { text: 'CORE MELTDOWN!', sub: 'Emergency vent — 1 life lost', t: 0, life: 1.8 };
      world.events.push({ type: 'meltdown' });
      loseLife('meltdown', true);
    }
  }

  function nextWave() {
    world.wave += 1;
    world.missedAtWaveStart = world.missedTotal;
    world.intermission = false;
    world.meteorites.length = 0;
    // SKY REAPER: the forgiven miss refreshes every wave.
    world.freeMissUsed = false;
    // AEGIS PLATING: every wave starts with a shield up.
    if (world.boons.aegis) world.shield = true;
    if (isBossWave(world.wave)) {
      startBoss(bossKindFor(world.wave));
    } else {
      world.objective = makeObjective(world.wave);
      world.banner = { text: `WAVE ${world.wave}`, sub: world.objective.label, t: 0, life: 2.2 };
    }
    world.events.push({ type: 'wave', wave: world.wave });
  }

  function applyPowerup(p) {
    const def = POWERUP_TYPES[p.id];
    world.powerupsCaught[p.id] += 1;
    if (p.id === 'shield') {
      world.shield = true;
      addFloater(p.x, p.y - 16, 'SHIELD UP', def.color);
    } else if (p.id === 'magnet') {
      world.magnetT = CONFIG.POWERUP_MAGNET_TIME;
      addFloater(p.x, p.y - 16, 'MAGNET 8s', def.color);
    } else if (p.id === 'slow') {
      world.slowT = CONFIG.POWERUP_SLOW_TIME;
      addFloater(p.x, p.y - 16, 'SLOW TIME 8s', def.color);
    } else if (p.id === 'double') {
      world.doubleT = CONFIG.POWERUP_DOUBLE_TIME;
      addFloater(p.x, p.y - 16, 'DOUBLE SCORE 10s', def.color);
    } else if (p.id === 'life') {
      world.lives = Math.min(CONFIG.LIVES_MAX, world.lives + 1);
      addFloater(p.x, p.y - 16, '+1 LIFE', def.color);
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
      world.hitStopT -= dt;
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
    world.guidanceT = Math.max(0, world.guidanceT - dt);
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
    }

    // Solar flare schedule.
    if (world.flare === 'idle' && world.time >= world.nextFlareAt) {
      world.flare = 'warning';
      world.flareT = 0;
      world.banner = { text: '⚠ SOLAR FLARE INCOMING ⚠', sub: 'Meteorites will fall faster — reds run hotter!', t: 0, life: CONFIG.FLARE_WARNING };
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
        world.banner = { text: 'FLARE PASSED', sub: 'The furnace steadies… for now.', t: 0, life: 1.6 };
      }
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

    // Spawning.
    world.spawnTimer -= dt;
    if (world.spawnTimer <= 0) {
      spawnMeteorite();
      const interval = Math.max(
        CONFIG.SPAWN_MIN_INTERVAL,
        CONFIG.SPAWN_BASE_INTERVAL - (world.wave - 1) * CONFIG.SPAWN_PER_WAVE,
      ) * diff().spawn;
      world.spawnTimer = interval * rng.range(0.75, 1.25);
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
      m.y += m.vy * mult * dt;
      m.rot += m.spin * dt;
      m.wobble += dt * 3;
      m.x += Math.sin(m.wobble) * 12 * dt;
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
            addFloater(m.x, m.y - 18, 'SHIELD BLOCKED!', '#7de3ff');
            world.events.push({ type: 'shieldblock' });
          } else {
            loseLife('slag');
          }
          world.meteorites.splice(i, 1);
        } else {
          applyCatch(m);
          world.meteorites.splice(i, 1);
        }
        continue;
      }
      // Graze: slag that brushes past the ship without hitting pays.
      if (m.id === 'gray' && !m.grazed && m.y > catchY + CONFIG.CATCH_DY
        && m.y < catchY + 90 && dx < grazeBand()) {
        m.grazed = true;
        world.score += grazeBonus();
        addFloater(m.x, m.y - 18, `GRAZE +${grazeBonus()}`, '#7de3ff');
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
            text: 'TUTORIAL COMPLETE!',
            sub: 'You know the forge now — catch red, cool with blue, vent with Space.',
            t: 0, life: 2.4,
          };
          world.events.push({ type: 'tutorialdone' });
        }
        applyMiss(m);
        world.meteorites.splice(i, 1);
      }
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
    takeEvents,
    wouldSynergize,
    chainMultiplier,
    bossKindFor,
    bossName,
    bossWeakName,
    redsUntilMeltdown: () => redsUntilMeltdown(world.heat, world.flare === 'active'),
  };
}
