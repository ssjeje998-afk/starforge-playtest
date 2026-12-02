// SUNSPROUT — feats.js (optimisation round, 2026-12-02)
// Gardener feats: eight milestones that pay coins the moment they are
// earned. Every test reads plain world state, so a feat can never fire on
// a stale snapshot — the tracker is checked once per frame from the main
// loop and unlocks each feat at most once per run.

import { CROP_ORDER } from './config.js';

function squashedTotal(w) {
  let n = 0;
  for (const k of Object.keys(w.squashed || {})) n += w.squashed[k] || 0;
  return n;
}

function distinctGrown(w) {
  let n = 0;
  for (const id of CROP_ORDER) if ((w.grown[id] || 0) > 0) n += 1;
  return n;
}

function beeBoostedCount(w) {
  let n = 0;
  for (const p of w.plots) if (p.beeBoosted) n += 1;
  return n;
}

export const FEATS = [
  {
    id: 'first-sprout', name: 'First Sprout', reward: 5,
    desc: 'Plant your first seed.',
    test: (w) => (w.stats.planted || 0) >= 1,
  },
  {
    id: 'first-harvest', name: 'First Harvest', reward: 10,
    desc: 'Bring in your first ripe crop.',
    test: (w) => (w.stats.harvested || 0) >= 1,
  },
  {
    id: 'pest-patrol', name: 'Pest Patrol', reward: 10,
    desc: 'Deal with 5 pests.',
    test: (w) => squashedTotal(w) >= 5,
  },
  {
    id: 'full-tank', name: 'Full Tank', reward: 8,
    desc: 'Hold 120L or more in the tank.',
    test: (w) => w.tank >= 120,
  },
  {
    id: 'pumpkin-king', name: 'Pumpkin King', reward: 15,
    desc: 'Grow 3 pumpkins.',
    test: (w) => (w.grown.pumpkin || 0) >= 3,
  },
  {
    id: 'bee-friend', name: 'Bee Friend', reward: 10,
    desc: 'Have 3 bee-boosted plots at once.',
    test: (w) => beeBoostedCount(w) >= 3,
  },
  {
    id: 'market-day', name: 'Market Day', reward: 15,
    desc: 'Sell 100c or more in one go.',
    test: (w, ctx) => (ctx.lastSell || 0) >= 100,
  },
  {
    id: 'full-basket', name: 'Full Basket', reward: 15,
    desc: 'Grow 5 different crops.',
    test: (w) => distinctGrown(w) >= 5,
  },
];

/** A per-run tracker: `check` returns the feats unlocked by this call. */
export function createFeatTracker() {
  const unlocked = {};
  return {
    unlocked,
    reset() {
      for (const k of Object.keys(unlocked)) delete unlocked[k];
    },
    check(w, ctx) {
      const fresh = [];
      for (const f of FEATS) {
        if (unlocked[f.id]) continue;
        let ok = false;
        try { ok = !!f.test(w, ctx || {}); } catch (e) { ok = false; }
        if (ok) {
          unlocked[f.id] = true;
          w.coins += f.reward;
          fresh.push(f);
        }
      }
      return fresh;
    },
  };
}
