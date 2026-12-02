// STARFORGE — world.js
// Game state, spawning, waves, objectives, solar flares, heat, lives, combo,
// power-ups and the bestiary counts. Pure logic: no DOM, no canvas, no
// Date.now() — everything advances from the dt the game loop hands in, and
// all randomness comes from the seeded RNG, so a run is reproducible.

import { CONFIG, METEOR_TYPES, METEOR_ORDER, POWERUP_TYPES, POWERUP_ORDER, WAVE_OBJECTIVES, BOONS, BOON_ORDER, BOON_REPEATABLES } from './config.js';
import { RNG } from './random.js';

export { METEOR_TYPES, METEOR_ORDER, POWERUP_TYPES, POWERUP_ORDER, BOONS, BOON_ORDER };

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

    // Forge Warden boss (every 5th wave): null, or { hp, maxHp, x, dir,
    // dropTimer, dropCount }. Only caught volatile cores dent its armor.
    boss: null,
    // Between-wave draft: null, or an array of 3 boon ids to choose from.
    draft: null,
    boons: {}, // boon id -> true (owned this run)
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
    // While the Warden is up, volatile cores rain more often: they are the
    // only thing that dents its armor, so the boss must stay beatable.
    const table = METEOR_ORDER.map((id) => ({
      key: id,
      weight: (id === 'purple' && world.boss)
        ? CONFIG.BOSS_PURPLE_WEIGHT
        : METEOR_TYPES[id].weight,
    }));
    const id = rng.weighted(table);
    const type = METEOR_TYPES[id];
    const speed = CONFIG.FALL_BASE_SPEED + (world.wave - 1) * CONFIG.FALL_PER_WAVE
      + rng.range(0, CONFIG.FALL_VARIANCE);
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
    if (id === 'red' && world.flare === 'active') return CONFIG.HEAT_RED_FLARE;
    // COOLANT PLATING: blue cools harder.
    if (id === 'blue' && world.boons.cool) return CONFIG.HEAT_BLUE - 4;
    return METEOR_TYPES[id].heat;
  }

  function ventCooling() {
    return world.boons.cool ? CONFIG.VENT_COOLING - 10 : CONFIG.VENT_COOLING;
  }

  function comboStep() {
    return world.boons.overdrive ? CONFIG.COMBO_STEP - 1 : CONFIG.COMBO_STEP;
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
    if (world.screen !== 'playing' || world.paused || world.bestiaryOpen) return;
    if (world.ventCooldown > 0) return;
    const cooling = ventCooling();
    world.heat = Math.max(0, world.heat + cooling);
    world.ventCooldown = CONFIG.VENT_COOLDOWN;
    burst(world.shipX, CONFIG.SHIP_Y - 10, '#7de3ff', 18, 160);
    addFloater(world.shipX, CONFIG.SHIP_Y - 44, `VENT ${cooling} HEAT`, '#7de3ff');
    world.events.push({ type: 'vent' });
  }

  function applyCatch(m) {
    const type = METEOR_TYPES[m.id];
    const mult = world.multiplier * (world.doubleT > 0 ? 2 : 1);
    const gained = type.points * mult;
    world.score += gained;
    world.heat = Math.min(CONFIG.HEAT_MAX, Math.max(0, world.heat + heatFor(m.id)));
    world.streak += 1;
    world.multiplier = Math.min(CONFIG.COMBO_MAX, 1 + Math.floor(world.streak / comboStep()));
    world.bestCombo = Math.max(world.bestCombo, world.multiplier);
    world.caughtTotal += 1;
    world.bestiary[m.id] += 1;
    burst(m.x, m.y, type.glow, 10, 130);
    const heatTxt = heatFor(m.id) > 0 ? `+${heatFor(m.id)} HEAT` : `${heatFor(m.id)} HEAT`;
    addFloater(m.x, m.y - 18, `+${gained}`, type.glow);
    addFloater(m.x, m.y + 2, heatTxt, heatFor(m.id) > 0 ? '#ff8a3c' : '#7de3ff');
    if (world.objective.kind === m.id || world.objective.kind === 'any') {
      world.objective.progress += 1;
    }
    // A caught volatile core dents the Warden's armor while it is up.
    if (m.id === 'purple' && world.boss) bossHit(m);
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
    world.streak = 0;
    world.multiplier = 1;
    world.missedTotal += 1;
    addFloater(m.x, CONFIG.HEIGHT - 130, 'MISSED', '#9aa3ad');
    world.events.push({ type: 'miss', kind: m.id });
  }

  function loseLife(reason, force = false) {
    if (world.invulnT > 0 && !force) return;
    world.lives -= 1;
    world.streak = 0;
    world.multiplier = 1;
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

  // ---- Forge Warden boss ---------------------------------------------------

  function isBossWave(wave) {
    return wave % CONFIG.BOSS_EVERY === 0;
  }

  function startBoss() {
    world.boss = {
      hp: CONFIG.BOSS_HP, maxHp: CONFIG.BOSS_HP,
      x: CONFIG.WIDTH / 2, dir: 1, dropTimer: CONFIG.BOSS_DROP_EVERY, dropCount: 0,
    };
    world.objective = {
      kind: 'boss',
      target: CONFIG.BOSS_HP,
      progress: 0,
      label: `Break the Forge Warden 0/${CONFIG.BOSS_HP}`,
    };
    world.banner = {
      text: '⚠ FORGE WARDEN ⚠',
      sub: 'A giant slag beast guards the furnace — catch PURPLE volatile cores to break its armor!',
      t: 0, life: 2.6,
    };
    world.events.push({ type: 'bosswave', wave: world.wave });
  }

  function bossHit(m) {
    const boss = world.boss;
    if (!boss) return;
    boss.hp -= 1;
    world.objective.progress += 1;
    burst(m.x, m.y, '#d68dff', 16, 180);
    addFloater(boss.x, CONFIG.BOSS_Y + 62, 'WARDEN HIT!', '#d68dff');
    burst(boss.x, CONFIG.BOSS_Y, '#b44dff', 12, 150);
    world.events.push({ type: 'bosshit', hp: boss.hp });
    if (boss.hp <= 0) bossBreak();
  }

  function bossBreak() {
    const boss = world.boss;
    world.boss = null;
    world.score += CONFIG.BOSS_SCORE;
    burst(boss.x, CONFIG.BOSS_Y, '#ffd23c', 40, 320);
    burst(boss.x, CONFIG.BOSS_Y, '#b44dff', 30, 260);
    // The wreck showers gold and coolant.
    for (let i = 0; i < 5; i++) {
      world.meteorites.push({
        id: 'gold', x: rng.range(60, CONFIG.WIDTH - 60), y: CONFIG.BOSS_Y + rng.range(0, 60),
        vy: 120, r: CONFIG.METEOR_RADIUS, rot: rng.range(0, Math.PI * 2),
        spin: rng.range(-1, 1), wobble: rng.range(0, Math.PI * 2),
      });
    }
    for (let i = 0; i < 3; i++) {
      world.meteorites.push({
        id: 'blue', x: rng.range(60, CONFIG.WIDTH - 60), y: CONFIG.BOSS_Y + rng.range(0, 60),
        vy: 120, r: CONFIG.METEOR_RADIUS, rot: rng.range(0, Math.PI * 2),
        spin: rng.range(-1, 1), wobble: rng.range(0, Math.PI * 2),
      });
    }
    world.banner = {
      text: 'WARDEN BROKEN!',
      sub: `+${CONFIG.BOSS_SCORE} points — the furnace is yours again`,
      t: 0, life: 2.2,
    };
    world.events.push({ type: 'bossbreak', wave: world.wave });
    checkObjective();
  }

  function bossDropSpread() {
    const boss = world.boss;
    if (!boss) return;
    boss.dropCount += 1;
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
    nextWave();
  }

  function checkMeltdown() {
    if (world.heat >= CONFIG.HEAT_MAX) {
      world.heat = CONFIG.HEAT_MELTDOWN_RESET;
      world.meltdownFlash = 0.6;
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
    // AEGIS PLATING: every wave starts with a shield up.
    if (world.boons.aegis) world.shield = true;
    if (isBossWave(world.wave)) {
      startBoss();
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
    if (world.paused || world.bestiaryOpen) return;
    // The draft pauses the run: the player is choosing a forge boon.
    if (world.draft) {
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

    // The Forge Warden sweeps the top of the screen and rains slag.
    if (world.boss) {
      const boss = world.boss;
      boss.x += boss.dir * CONFIG.BOSS_SWEEP_SPEED * dt;
      if (boss.x < 120) { boss.x = 120; boss.dir = 1; }
      if (boss.x > CONFIG.WIDTH - 120) { boss.x = CONFIG.WIDTH - 120; boss.dir = -1; }
      boss.dropTimer -= dt;
      if (boss.dropTimer <= 0) {
        bossDropSpread();
        boss.dropTimer = CONFIG.BOSS_DROP_EVERY * rng.range(0.85, 1.15);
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
      );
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
        if (Math.abs(dx) < 170) m.x += Math.max(-90 * dt, Math.min(90 * dt, dx * 1.5 * dt));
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
      // Graze: slag that brushes past the ship without hitting pays +25.
      if (m.id === 'gray' && !m.grazed && m.y > catchY + CONFIG.CATCH_DY
        && m.y < catchY + 90 && dx < CONFIG.GRAZE_BAND) {
        m.grazed = true;
        world.score += CONFIG.GRAZE_BONUS;
        addFloater(m.x, m.y - 18, `GRAZE +${CONFIG.GRAZE_BONUS}`, '#7de3ff');
        world.events.push({ type: 'graze' });
      }
      if (m.y > CONFIG.HEIGHT - CONFIG.FURNACE_HEIGHT + 10) {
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
    takeEvents,
    redsUntilMeltdown: () => redsUntilMeltdown(world.heat, world.flare === 'active'),
  };
}
