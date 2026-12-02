// STARFORGE — config.js
// Every tuning constant for the game lives here. Nothing in this file reads
// the clock, the network, or the DOM: it is pure data so the game stays
// deterministic and easy to retune.

export const CONFIG = {
  // Logical canvas size (CSS scales it to the window).
  WIDTH: 960,
  HEIGHT: 640,

  // The furnace occupies the bottom strip of the screen; the ship flies just
  // above it. The ship's y is fixed, it only moves left/right.
  FURNACE_HEIGHT: 92,
  SHIP_Y: 640 - 132,
  SHIP_WIDTH: 68,
  SHIP_HEIGHT: 30,
  SHIP_SPEED: 460, // px per second (keyboard)
  SHIP_MIN_X: 44,
  SHIP_MAX_X: 960 - 44,

  // Core heat loop. Catch red to score, catch blue to cool, never hit 100%.
  HEAT_MAX: 100,
  HEAT_START: 20,
  HEAT_RED: 8, // heat gained catching a red meteorite
  HEAT_RED_FLARE: 12, // ...during a solar flare
  HEAT_BLUE: -12,
  HEAT_GOLD: 12,
  HEAT_GREEN: -5,
  HEAT_PURPLE: 20,
  HEAT_MELTDOWN_RESET: 35, // heat after a meltdown costs a life
  HEAT_WAVE_CLEAR_BONUS: -10, // cooling breather between waves

  // Vent (Space): free coolant dump, but it has a cooldown.
  VENT_COOLING: -25,
  VENT_COOLDOWN: 5, // seconds

  LIVES_START: 3,
  LIVES_MAX: 5,

  // Scoring. Combo multiplier grows with consecutive catches.
  SCORE_RED: 100,
  SCORE_BLUE: 25,
  SCORE_GOLD: 300,
  SCORE_GREEN: 50,
  SCORE_PURPLE: 200,
  COMBO_STEP: 4, // every 4 consecutive catches raises the multiplier by 1
  COMBO_MAX: 8,
  WAVE_CLEAR_BONUS: 250, // x wave number

  // Falling meteorites.
  FALL_BASE_SPEED: 95, // px/s at wave 1
  FALL_PER_WAVE: 14, // extra px/s per wave
  FALL_VARIANCE: 55, // per-meteorite speed jitter (seeded RNG)
  SPAWN_BASE_INTERVAL: 1.05, // seconds between spawns at wave 1
  SPAWN_MIN_INTERVAL: 0.34,
  SPAWN_PER_WAVE: 0.055, // interval shrink per wave
  METEOR_RADIUS: 17,

  // Solar flares: warning, then faster falls and hotter reds.
  FLARE_FIRST_AT: 38, // seconds into the run
  FLARE_EVERY: 46, // seconds between flares
  FLARE_WARNING: 3, // seconds of warning before the flare hits
  FLARE_DURATION: 10, // seconds the flare lasts
  FLARE_SPEED_MULT: 1.5,

  // Power-ups.
  POWERUP_FALL_SPEED: 80,
  POWERUP_FIRST_AT: 16, // seconds into the run
  POWERUP_EVERY: 17, // seconds between drops (seeded jitter)
  POWERUP_MAGNET_TIME: 8,
  POWERUP_SLOW_TIME: 8,
  POWERUP_DOUBLE_TIME: 10,

  // Feel / feedback.
  INVULN_TIME: 1.6, // seconds of protection after losing a life
  WAVE_CLEAR_PAUSE: 2.6, // seconds of celebration before the next wave
  GUIDANCE_TIME: 10, // seconds the beginner guidance stays up
  SHAKE_TIME: 0.35,

  // Forge Warden boss: appears on every 5th wave, hovers at the top and
  // rains slag. Only a caught volatile core (purple) dents its armor.
  BOSS_EVERY: 5,
  BOSS_HP: 5,
  BOSS_Y: 132,
  BOSS_R: 46,
  BOSS_SWEEP_SPEED: 62, // px/s across the top of the screen
  BOSS_DROP_EVERY: 2.3, // seconds between spreads it drops
  BOSS_SCORE: 1000, // points for breaking the Warden
  BOSS_PURPLE_WEIGHT: 16, // purple spawn weight while a boss is up (was 4)

  // Risk reward: slag that brushes past the ship without hitting pays.
  GRAZE_BONUS: 25,
  GRAZE_BAND: 95, // px from the ship's centre that still counts as a graze

  // Furnace chain: consecutive catches of the SAME colour build a chain.
  // Chain tiers pay a bonus multiplier on every catch while the chain
  // holds; a different colour starts a new chain, a miss breaks it.
  CHAIN_TIER_3: 1.25, // chain 3-4: +25%
  CHAIN_TIER_5: 1.5, // chain 5-7: +50%
  CHAIN_TIER_8: 2, // chain 8+: +100% and triggers FURNACE FEVER
  FEVER_DURATION: 10, // seconds of double points once a chain hits 8
  // Thermal swap: catching a blue within this window of a red (or a red
  // within this window of a blue) pays a bonus and cools a little extra.
  SWAP_WINDOW: 2.5, // seconds
  SWAP_BONUS: 150,
  SWAP_HEAT: -5,

  // Cinder Serpent: the second boss, on waves 10, 20, 30... (alternating
  // with the Forge Warden on waves 5, 15, 25...). It slithers in a sine
  // wave and is broken by catching GOLD meteorites.
  SERPENT_HP: 3,
  SERPENT_SCORE: 1500,
  SERPENT_Y: 205,
  SERPENT_SWEEP_SPEED: 110, // px/s across the screen
  SERPENT_DROP_EVERY: 1.8, // seconds between ember trails it sheds
  SERPENT_GOLD_WEIGHT: 22, // gold spawn weight while the serpent is up

  // Wave bonuses.
  PERFECT_WAVE_BONUS: 500, // clearing a wave without missing a catchable
  LIFE_MILESTONE: 10000, // +1 life (max 5) every this many points

  // Catch window (the WIDE NET boon widens the horizontal half-window).
  CATCH_DX: 46,
  CATCH_DX_WIDE: 64,
  CATCH_DX_TRACTOR: 84, // WIDE NET + MAGNET HEART synergy
  CATCH_DY: 34,
};

// Difficulty: picked on the title screen, applies to the whole run.
// fall = meteorite fall speed, heat = heat gained per catch,
// bossHp = extra boss armor, spawn = spawn interval (higher = slower).
export const DIFFICULTY = {
  easy: {
    id: 'easy', name: 'EASY', color: '#3dff7a',
    fall: 0.8, heat: 0.8, bossHp: -1, spawn: 1.15,
    blurb: 'Slower falls, a cooler core, weaker bosses. Learn the forge.',
  },
  normal: {
    id: 'normal', name: 'NORMAL', color: '#ffd23c',
    fall: 1, heat: 1, bossHp: 0, spawn: 1,
    blurb: 'The forge as intended.',
  },
  hard: {
    id: 'hard', name: 'HARD', color: '#ff4d2e',
    fall: 1.25, heat: 1.25, bossHp: 2, spawn: 0.85,
    blurb: 'Faster falls, a hotter core, tougher bosses. For veterans.',
  },
};

export const DIFFICULTY_ORDER = ['easy', 'normal', 'hard'];

// The six meteorite types. `counter` is the survival advice shown in the
// bestiary; `weight` is the spawn share (weights are normalised at spawn).
export const METEOR_TYPES = {
  red: {
    id: 'red', name: 'FUEL METEORITE', color: '#ff4d2e', glow: '#ff8a3c',
    points: 100, heat: 8, weight: 42,
    effect: '+100 pts, +8 heat',
    counter: 'Catch it to score — but watch the heat bar.',
  },
  blue: {
    id: 'blue', name: 'COOLANT METEORITE', color: '#2ec8ff', glow: '#7de3ff',
    points: 25, heat: -12, weight: 22,
    effect: '+25 pts, −12 heat',
    counter: 'Catch it whenever the core runs hot.',
  },
  gold: {
    id: 'gold', name: 'GOLD METEORITE', color: '#ffd23c', glow: '#fff07a',
    points: 300, heat: 12, weight: 10,
    effect: '+300 pts, +12 heat',
    counter: 'Big score, big heat. Grab it, then grab a blue.',
  },
  gray: {
    id: 'gray', name: 'SLAG', color: '#9aa3ad', glow: '#c9d1d8',
    points: 0, heat: 0, weight: 14,
    effect: 'HIT = lose 1 life',
    counter: 'DODGE it. Never catch slag. Shield blocks one hit.',
  },
  green: {
    id: 'green', name: 'EMERALD CRYSTAL', color: '#3dff7a', glow: '#8dffb0',
    points: 50, heat: -5, weight: 8,
    effect: '+50 pts, −5 heat',
    counter: 'Free points and a little cooling. Always catch.',
  },
  purple: {
    id: 'purple', name: 'VOLATILE CORE', color: '#b44dff', glow: '#d68dff',
    points: 200, heat: 20, weight: 4,
    effect: '+200 pts, +20 heat — RARE',
    counter: 'Huge score, huge heat. Only catch if heat is low.',
  },
};

export const METEOR_ORDER = ['red', 'blue', 'gold', 'gray', 'green', 'purple'];

// The five falling power-ups.
export const POWERUP_TYPES = {
  shield: {
    id: 'shield', name: 'SHIELD', color: '#7de3ff',
    blurb: 'Blocks one slag hit',
  },
  magnet: {
    id: 'magnet', name: 'MAGNET', color: '#ff5fa2',
    blurb: 'Attracts meteorites for 8s',
  },
  slow: {
    id: 'slow', name: 'SLOW TIME', color: '#8dffb0',
    blurb: 'Meteorites fall at half speed for 8s',
  },
  double: {
    id: 'double', name: 'DOUBLE SCORE', color: '#ffd23c',
    blurb: '2× points for 10s',
  },
  life: {
    id: 'life', name: 'EXTRA LIFE', color: '#ff6b81',
    blurb: '+1 life (rare)',
  },
};

export const POWERUP_ORDER = ['shield', 'magnet', 'slow', 'double', 'life'];

// One objective per wave. `kind` is a meteorite id (or 'any' for any
// catchable catch); `count` scales with the wave number. The list cycles.
export const WAVE_OBJECTIVES = [
  { kind: 'red', base: 12, perWave: 2, verb: 'Smelt', noun: 'red meteorites' },
  { kind: 'blue', base: 8, perWave: 1, verb: 'Catch', noun: 'blue meteorites' },
  { kind: 'red', base: 15, perWave: 2, verb: 'Smelt', noun: 'red meteorites' },
  { kind: 'gold', base: 3, perWave: 1, verb: 'Collect', noun: 'gold meteorites' },
  { kind: 'any', base: 20, perWave: 3, verb: 'Catch', noun: 'meteorites' },
  { kind: 'green', base: 5, perWave: 1, verb: 'Collect', noun: 'emerald crystals' },
  { kind: 'blue', base: 10, perWave: 2, verb: 'Catch', noun: 'blue meteorites' },
  { kind: 'purple', base: 2, perWave: 1, verb: 'Capture', noun: 'volatile cores' },
];

// Forge boons: after every cleared wave the player drafts 1 of 3. The six
// named boons are one-run upgrades; `scrap` and `repair` are repeatable
// fillers once the named ones are all owned.
export const BOONS = {
  wide: {
    id: 'wide', name: 'WIDE NET', color: '#ff5fa2',
    blurb: 'Catch window +40% — the ship scoops a wider lane.',
  },
  cool: {
    id: 'cool', name: 'COOLANT PLATING', color: '#2ec8ff',
    blurb: 'Blue cools −16, vent dumps −35 heat. Run hotter, longer.',
  },
  swift: {
    id: 'swift', name: 'SWIFT SAILS', color: '#ffd23c',
    blurb: 'Ship flies 25% faster. Cross the furnace in a blink.',
  },
  magnet: {
    id: 'magnet', name: 'MAGNET HEART', color: '#ff5fa2',
    blurb: 'Nearby meteorites drift toward the ship, always on.',
  },
  overdrive: {
    id: 'overdrive', name: 'OVERDRIVE CORE', color: '#b44dff',
    blurb: 'Combo climbs every 3 catches instead of 4.',
  },
  aegis: {
    id: 'aegis', name: 'AEGIS PLATING', color: '#7de3ff',
    blurb: 'Start every wave with a shield up.',
  },
  scrap: {
    id: 'scrap', name: 'SCRAP CACHE', color: '#9aa3ad', repeatable: true,
    blurb: '+500 points, straight into the score.',
  },
  repair: {
    id: 'repair', name: 'HULL PATCH', color: '#3dff7a', repeatable: true,
    blurb: '+1 life (or +500 points if already at max lives).',
  },
};

export const BOON_ORDER = ['wide', 'cool', 'swift', 'magnet', 'overdrive', 'aegis'];
export const BOON_REPEATABLES = ['scrap', 'repair'];

// Forge synergies: owning BOTH boons of a pair forges a synergy — a named
// build that is stronger than its parts. Synergies are checked every time
// a boon is drafted; each one is announced with a banner when it forges.
export const SYNERGIES = {
  tractor: {
    id: 'tractor', name: 'TRACTOR FIELD', color: '#ff5fa2',
    needs: ['magnet', 'wide'],
    blurb: 'MAGNET HEART + WIDE NET — the net pulls meteorites from across the furnace. Catch window +20, magnet pull doubled.',
  },
  cryo: {
    id: 'cryo', name: 'CRYO OVERDRIVE', color: '#2ec8ff',
    needs: ['cool', 'overdrive'],
    blurb: 'COOLANT PLATING + OVERDRIVE CORE — the combo climbs every 2 catches.',
  },
  phantom: {
    id: 'phantom', name: 'PHANTOM HULL', color: '#7de3ff',
    needs: ['swift', 'aegis'],
    blurb: 'SWIFT SAILS + AEGIS PLATING — the hull slips past slag: graze window wider, graze pays +40.',
  },
  reaper: {
    id: 'reaper', name: 'SKY REAPER', color: '#ffd23c',
    needs: ['wide', 'swift'],
    blurb: 'WIDE NET + SWIFT SAILS — the first missed catchable each wave is forgiven, streak unbroken.',
  },
};

export const SYNERGY_ORDER = ['tractor', 'cryo', 'phantom', 'reaper'];
