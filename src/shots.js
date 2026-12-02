// STARFORGE — shots.js
// Screenshot staging helper. Exposes window.__shots so a screenshot run can
// put the game into a deterministic, photogenic state without playing it:
// title screen, mid-wave gameplay, a solar flare, the bestiary, game over.
// Every scene uses fixed seeds and fixed numbers, so repeated screenshots
// of the same scene look the same.
//
// `hooks` are the DOM-overlay callbacks main.js provides (show/hide the
// title, game-over and bestiary panels); shots.js never touches the DOM
// directly.

import { CONFIG, METEOR_TYPES } from './config.js';

function stageMeteorites(w, specs) {
  w.meteorites.length = 0;
  for (const s of specs) {
    w.meteorites.push({
      id: s.id, x: s.x, y: s.y,
      vy: 110, r: 17, rot: s.rot || 0.6, spin: 0.4,
      wobble: s.wobble || 0,
    });
  }
}

function stagePowerups(w, specs) {
  w.powerups.length = 0;
  for (const s of specs) {
    w.powerups.push({ id: s.id, x: s.x, y: s.y, vy: 80, t: 0 });
  }
}

export function installShots(api, hooks) {
  const w = api.state;

  function baseRun(seed) {
    api.startRun(seed);
    w.time = 24; // mid-run clock so flares / timers read as "in progress"
    w.guidanceT = 0;
    w.banner = null;
  }

  const shots = {
    /** The title screen, with the furnace and drifting meteorites behind it. */
    title() {
      hooks.showTitle();
      w.screen = 'title';
      w.time = 3;
      return 'title';
    },

    /** Mid-wave action: the Forge Warden boss fight (wave 5), heat at 58%,
        combo x4, boss armor 3/5, a graze floater showing. */
    gameplay() {
      hooks.hideOverlays();
      baseRun(20261201);
      w.score = 8450;
      w.wave = 5;
      w.heat = 58;
      w.streak = 12;
      w.multiplier = 4;
      w.bestCombo = 4;
      w.lives = 3;
      w.boss = {
        kind: 'warden', hp: 3, maxHp: 5, x: 480, y: 132, dir: 1, t: 0,
        dropTimer: 1.6, dropCount: 3,
      };
      w.objective = { kind: 'boss', target: 5, progress: 2, label: 'Break the Forge Warden 2/5' };
      w.ventCooldown = 0;
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'purple', x: 430, y: 300, rot: 0.4 },
        { id: 'red', x: 200, y: 150, rot: 0.4 },
        { id: 'blue', x: 330, y: 240, rot: 1.1 },
        { id: 'gold', x: 560, y: 120, rot: 0.2 },
        { id: 'gray', x: 610, y: 200, rot: 0.9 },
        { id: 'green', x: 730, y: 300, rot: 0.5 },
        { id: 'red', x: 850, y: 170, rot: 0.7 },
      ]);
      stagePowerups(w, [{ id: 'shield', x: 660, y: 90 }]);
      w.floaters.push(
        { x: 610, y: 260, text: 'GRAZE +25', color: '#7de3ff', t: 0.2, life: 1.1 },
        { x: 430, y: 280, text: '+200', color: '#d68dff', t: 0.1, life: 1.1 },
      );
      return 'gameplay';
    },

    /** The Cinder Serpent boss fight (wave 10): a chain ×5 running, FURNACE
        FEVER burning (gold rim), the TRACTOR FIELD synergy owned, and a
        THERMAL SWAP floater showing — the new depth, all in one frame. */
    serpent() {
      hooks.hideOverlays();
      baseRun(20261202);
      w.score = 12400;
      w.wave = 10;
      w.heat = 58;
      w.streak = 15;
      w.multiplier = 4;
      w.bestCombo = 4;
      w.lives = 3;
      w.chainColor = 'red';
      w.chainLen = 5;
      w.feverT = 6;
      w.boons = { magnet: true, wide: true };
      w.synergies = { tractor: true };
      w.catchDx = 84;
      w.boss = {
        kind: 'serpent', hp: 2, maxHp: 3, x: 480, y: 205, dir: 1, t: 1.2,
        dropTimer: 1.2, dropCount: 2,
      };
      w.objective = { kind: 'boss', target: 3, progress: 1, label: 'Break the Cinder Serpent 1/3' };
      w.ventCooldown = 0;
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'gold', x: 430, y: 300, rot: 0.4 },
        { id: 'red', x: 200, y: 150, rot: 0.4 },
        { id: 'blue', x: 330, y: 240, rot: 1.1 },
        { id: 'gold', x: 560, y: 120, rot: 0.2 },
        { id: 'gray', x: 610, y: 200, rot: 0.9 },
        { id: 'green', x: 730, y: 300, rot: 0.5 },
        { id: 'red', x: 850, y: 170, rot: 0.7 },
      ]);
      stagePowerups(w, [{ id: 'double', x: 660, y: 90 }]);
      w.floaters.push(
        { x: 430, y: 280, text: 'CHAIN ×5 +50%', color: '#ffd23c', t: 0.1, life: 1.1 },
        { x: 330, y: 220, text: 'THERMAL SWAP +150', color: '#7de3ff', t: 0.2, life: 1.1 },
      );
      return 'serpent';
    },

    /** Between-wave draft: three forge boon cards to choose from. The player
        already owns MAGNET HEART, so the WIDE NET card completes the
        TRACTOR FIELD synergy — the card is tagged ⚡ SYNERGY. */
    draft() {
      shots.gameplay();
      w.boss = null;
      w.wave = 4;
      w.objective = { kind: 'red', target: 17, progress: 17, label: 'Smelt 17 red meteorites' };
      w.banner = null;
      w.boons = { magnet: true };
      w.synergies = {};
      w.draft = ['wide', 'cool', 'swift'];
      return 'draft';
    },

    /** A solar flare in full swing: faster falls, hotter reds, heat at 71%. */
    flare() {
      shots.gameplay();
      w.boss = null;
      w.flare = 'active';
      w.flareT = 2;
      w.heat = 71;
      w.score = 5310;
      w.wave = 3;
      w.objective = { kind: 'red', target: 19, progress: 11, label: 'Smelt 19 red meteorites' };
      w.banner = { text: '☀ SOLAR FLARE!', sub: 'Meteorites fall faster — reds give +12 heat!', t: 0.4, life: 2.2 };
      stageMeteorites(w, [
        { id: 'red', x: 180, y: 130, rot: 0.3 },
        { id: 'red', x: 300, y: 260, rot: 0.8 },
        { id: 'blue', x: 430, y: 180, rot: 1.2 },
        { id: 'gold', x: 560, y: 110, rot: 0.1 },
        { id: 'gray', x: 690, y: 240, rot: 0.6 },
        { id: 'purple', x: 820, y: 160, rot: 1.0 },
      ]);
      return 'flare';
    },

    /** The bestiary panel open over a live game, with collected counts. */
    bestiary() {
      shots.gameplay();
      w.boss = null;
      w.bestiary = { red: 14, blue: 9, gold: 3, gray: 0, green: 5, purple: 1 };
      hooks.showBestiary();
      return 'bestiary';
    },

    /** The game-over screen after a long run. */
    gameover() {
      hooks.hideOverlays();
      baseRun(20261202);
      w.score = 12840;
      w.wave = 6;
      w.heat = 100;
      w.lives = 0;
      w.bestCombo = 5;
      w.caughtTotal = 87;
      w.missedTotal = 6;
      w.bestiary = { red: 41, blue: 22, gold: 8, gray: 0, green: 11, purple: 5 };
      w.screen = 'gameover';
      hooks.showGameOver();
      return 'gameover';
    },

    /** The forge panel: permanent upgrades bought with scrap (cross-run
        meta-progression). Staged with 250 scrap and one hull plate owned,
        so a buy button is live and a MAXED pip row shows. */
    forge() {
      shots.gameplay();
      w.boss = null;
      if (window.__meta) {
        window.__meta.scrap = 250;
        window.__meta.upgrades.hull = 1;
      }
      hooks.showForge();
      return 'forge';
    },

    /** Names of every staged scene, for screenshot scripts. */
    list() {
      return ['title', 'gameplay', 'serpent', 'flare', 'bestiary', 'gameover', 'draft', 'forge'];
    },
  };

  window.__shots = shots;
  return shots;
}

export { CONFIG, METEOR_TYPES };
