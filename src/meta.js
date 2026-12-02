// STARFORGE — meta.js
// Cross-run progression: scrap currency, permanent forge upgrades, and
// achievements. Everything persists in localStorage (offline, local), so a
// player's forge grows from run to run. This file is pure logic: no DOM, no
// canvas, no clock — main.js owns the panels and toasts that show it.

import { SHIPS, SHIP_ORDER } from './config.js';
import { t, shipName } from './i18n.js';

export const META_KEY = 'starforge-meta-v1';

// Permanent forge upgrades. Each has 2 levels; `cost` is the scrap price
// per level (index 0 = level 1, index 1 = level 2).
export const UPGRADES = {
  hull: {
    id: 'hull', name: 'REINFORCED HULL', color: '#ff6b81',
    blurb: '+1 starting life per level (max +2).',
    cost: [100, 250],
  },
  cool: {
    id: 'cool', name: 'COOLANT TANKS', color: '#2ec8ff',
    blurb: 'Start each run 10 heat cooler per level (max −20).',
    cost: [100, 250],
  },
  magnet: {
    id: 'magnet', name: 'MAGNET COILS', color: '#ff5fa2',
    blurb: 'Magnet pull reaches +40 px further per level (max +80).',
    cost: [80, 200],
  },
  scoop: {
    id: 'scoop', name: 'WIDE SCOOP', color: '#ffd23c',
    blurb: 'Catch window +6 px per level (max +12).',
    cost: [80, 200],
  },
  vent: {
    id: 'vent', name: 'VENT CAPACITOR', color: '#7de3ff',
    blurb: 'Vent cools down 1s faster per level (max −2s).',
    cost: [80, 200],
  },
};

export const UPGRADE_ORDER = ['hull', 'cool', 'magnet', 'scoop', 'vent'];
export const UPGRADE_MAX_LEVEL = 2;

// Achievements. `check` reads the run totals (and, for single-run records,
// the event payload) and returns true when the achievement is earned.
export const ACHIEVEMENTS = {
  'first-catch': {
    id: 'first-catch', name: 'FIRST SPARK', reward: 25,
    blurb: 'Catch your first meteorite.',
    check: (t) => t.caught >= 1,
    progress: (t) => [Math.min(t.caught, 1), 1],
  },
  'red-100': {
    id: 'red-100', name: 'FUEL MASTER', reward: 50,
    blurb: 'Catch 100 red meteorites (total).',
    check: (t) => t.red >= 100,
    progress: (t) => [Math.min(t.red, 100), 100],
  },
  'score-10k': {
    id: 'score-10k', name: 'TEN THOUSAND', reward: 50,
    blurb: 'Score 10,000 points in a single run.',
    check: (t) => t.bestScore >= 10000,
    progress: (t) => [Math.min(t.bestScore, 10000), 10000],
  },
  'boss-first': {
    id: 'boss-first', name: 'WARDEN SLAYER', reward: 100,
    blurb: 'Break your first boss.',
    check: (t) => t.bosses >= 1,
    progress: (t) => [Math.min(t.bosses, 1), 1],
  },
  'serpent-first': {
    id: 'serpent-first', name: 'SERPENT SLAYER', reward: 100,
    blurb: 'Break the Cinder Serpent.',
    check: (t) => t.serpentBreaks >= 1,
    progress: (t) => [Math.min(t.serpentBreaks, 1), 1],
  },
  'perfect-5': {
    id: 'perfect-5', name: 'FLAWLESS FORGE', reward: 75,
    blurb: 'Clear 5 perfect waves (total).',
    check: (t) => t.perfectWaves >= 5,
    progress: (t) => [Math.min(t.perfectWaves, 5), 5],
  },
  'wave-10': {
    id: 'wave-10', name: 'DEEP FORGE', reward: 75,
    blurb: 'Reach wave 10 in a single run.',
    check: (t) => t.bestWave >= 10,
    progress: (t) => [Math.min(t.bestWave, 10), 10],
  },
  'fever-first': {
    id: 'fever-first', name: 'FEVER PITCH', reward: 50,
    blurb: 'Trigger FURNACE FEVER.',
    check: (t) => t.fevers >= 1,
    progress: (t) => [Math.min(t.fevers, 1), 1],
  },
};

export const ACHIEVEMENT_ORDER = [
  'first-catch', 'red-100', 'score-10k', 'boss-first',
  'serpent-first', 'perfect-5', 'wave-10', 'fever-first',
];

// Ship skins live in config.js (colours + unlock rules); this file owns
// which ones the player has earned.

/** Is this ship unlocked? EMBER is always unlocked. */
export function isShipUnlocked(meta, id) {
  if (id === 'ember') return true;
  return !!(meta.ships && meta.ships[id]);
}

/** Check run records against locked ships; unlock any now earned.
    Returns the newly unlocked ship defs. */
export function checkShipUnlocks(meta, stats) {
  // stats: { score, wave }
  const unlocked = [];
  for (const id of SHIP_ORDER) {
    if (isShipUnlocked(meta, id)) continue;
    const def = SHIPS[id];
    if (!def.unlock) continue;
    const ok = def.unlock.type === 'score'
      ? stats.score >= def.unlock.value
      : def.unlock.type === 'wave'
        ? stats.wave >= def.unlock.value
        : false;
    if (ok) {
      if (!meta.ships) meta.ships = {};
      meta.ships[id] = true;
      unlocked.push(def);
    }
  }
  return unlocked;
}

/** The next visible goal: the first locked thing, or the endless chase
    once everything is unlocked. `short` fits the in-game goal line,
    `text` is the full sentence for the title / game-over screens. */
export function nextGoal(meta) {
  if (!meta.totals.hardUnlocked) {
    return {
      short: t('goal.hardShort'),
      text: t('goal.hard'),
    };
  }
  for (const id of SHIP_ORDER) {
    if (!isShipUnlocked(meta, id)) {
      const def = SHIPS[id];
      const name = shipName(id);
      if (def.unlock.type === 'score') {
        return {
          short: t('goal.shipScoreShort', { n: def.unlock.value.toLocaleString('en-US'), ship: name }),
          text: t('goal.ship', { need: t('goal.shipScore', { n: def.unlock.value.toLocaleString('en-US') }), ship: name }),
        };
      }
      return {
        short: t('goal.shipWaveShort', { n: def.unlock.value, ship: name }),
        text: t('goal.ship', { need: t('goal.shipWave', { n: def.unlock.value }), ship: name }),
      };
    }
  }
  const tt = meta.totals;
  return {
    short: t('goal.bestShort', { w: tt.bestWave, n: tt.bestScore.toLocaleString('en-US') }),
    text: t('goal.best', { w: tt.bestWave, n: tt.bestScore.toLocaleString('en-US') }),
  };
}

export function defaultMeta() {
  return {
    scrap: 0,
    upgrades: { hull: 0, cool: 0, magnet: 0, scoop: 0, vent: 0 },
    achievements: {},
    ships: { ember: true },
    totals: {
      caught: 0, red: 0, perfectWaves: 0, bosses: 0,
      serpentBreaks: 0, fevers: 0, bestScore: 0, bestWave: 0, runs: 0,
      bestFlawless: 0, closeCalls: 0, closestCall: 0, hardUnlocked: false,
    },
  };
}

export function loadMeta() {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return defaultMeta();
    const m = JSON.parse(raw);
    const d = defaultMeta();
    return {
      scrap: typeof m.scrap === 'number' ? m.scrap : 0,
      upgrades: { ...d.upgrades, ...(m.upgrades || {}) },
      achievements: { ...(m.achievements || {}) },
      ships: { ember: true, ...(m.ships || {}) },
      totals: { ...d.totals, ...(m.totals || {}) },
    };
  } catch (e) {
    return defaultMeta();
  }
}

export function saveMeta(meta) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch (e) {
    /* storage unavailable (private mode) — the run still counts */
  }
}

/** Scrap earned for a finished run. */
export function scrapForRun(stats) {
  // stats: { score, wave, bossesBroken }
  return Math.floor(stats.score / 100)
    + 25 * (stats.bossesBroken || 0)
    + 5 * Math.max(0, (stats.wave || 1) - 1);
}

/** Price of the next level of an upgrade, or null when maxed / unknown. */
export function upgradeCost(meta, id) {
  const def = UPGRADES[id];
  if (!def) return null;
  const level = (meta.upgrades && meta.upgrades[id]) || 0;
  if (level >= UPGRADE_MAX_LEVEL) return null;
  return def.cost[level];
}

/** Buy one level of an upgrade. Returns true when the purchase went through. */
export function buyUpgrade(meta, id) {
  const def = UPGRADES[id];
  if (!def) return false;
  const cost = upgradeCost(meta, id);
  if (cost === null || meta.scrap < cost) return false;
  meta.scrap -= cost;
  meta.upgrades[id] = ((meta.upgrades && meta.upgrades[id]) || 0) + 1;
  return true;
}

/** Feed a run event into the totals, then unlock every achievement whose
    condition is now met. Returns the newly unlocked achievements (each with
    its scrap reward already added to meta.scrap). */
export function checkAchievements(meta, evt) {
  const t = meta.totals;
  if (evt.type === 'catch') {
    t.caught += 1;
    if (evt.kind === 'red') t.red += 1;
    // Live records: a 10k run unlocks the moment the score crosses it.
    if (typeof evt.score === 'number') t.bestScore = Math.max(t.bestScore, evt.score);
  } else if (evt.type === 'bossbreak') {
    t.bosses += 1;
    if (evt.kind === 'serpent') t.serpentBreaks += 1;
  } else if (evt.type === 'perfectwave') {
    t.perfectWaves += 1;
  } else if (evt.type === 'fever') {
    t.fevers += 1;
  } else if (evt.type === 'wave') {
    if (typeof evt.wave === 'number') t.bestWave = Math.max(t.bestWave, evt.wave);
  } else if (evt.type === 'gameover') {
    t.runs += 1;
    t.bestScore = Math.max(t.bestScore, evt.score || 0);
    t.bestWave = Math.max(t.bestWave, evt.wave || 0);
  }
  const unlocked = [];
  for (const id of ACHIEVEMENT_ORDER) {
    if (meta.achievements[id]) continue;
    const def = ACHIEVEMENTS[id];
    if (def.check(t, evt)) {
      meta.achievements[id] = true;
      meta.scrap += def.reward;
      unlocked.push(def);
    }
  }
  return unlocked;
}
