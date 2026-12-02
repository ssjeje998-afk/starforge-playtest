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
import { t } from './i18n.js';

function stageMeteorites(w, specs) {
  w.meteorites.length = 0;
  for (const s of specs) {
    w.meteorites.push({
      id: s.id, x: s.x, y: s.y,
      vy: s.vy || 110, r: s.r || 17, rot: s.rot || 0.6, spin: 0.4,
      wobble: s.wobble || 0, heavy: s.heavy || undefined,
      split: s.split || undefined, fragment: s.fragment || undefined,
      vx: s.vx || undefined,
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
      w.objective = { kind: 'boss', target: 5, progress: 2, label: t('objective.boss', { boss: t('boss.warden') }) };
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
      w.objective = { kind: 'boss', target: 3, progress: 1, label: t('objective.boss', { boss: t('boss.serpent') }) };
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
      w.objective = { kind: 'red', target: 17, progress: 17, label: t('objective.red', { n: 17 }) };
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
      w.objective = { kind: 'red', target: 19, progress: 11, label: t('objective.red', { n: 19 }) };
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

    /** Round 3 — danger state: heat 88%, LAST LIFE, a slag lined up with
        the ship (red warning lane + edge glow) and the CRITICAL label. */
    danger() {
      shots.gameplay();
      w.boss = null;
      w.heat = 88;
      w.lives = 1;
      w.score = 9200;
      w.wave = 4;
      w.objective = { kind: 'red', target: 17, progress: 9, label: t('objective.red', { n: 17 }) };
      w.banner = null;
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'gray', x: 480, y: 300, rot: 0.4 },
        { id: 'gray', x: 260, y: 180, rot: 0.9 },
        { id: 'red', x: 200, y: 140, rot: 0.4 },
        { id: 'blue', x: 340, y: 230, rot: 1.1 },
        { id: 'gold', x: 620, y: 120, rot: 0.2 },
        { id: 'green', x: 760, y: 280, rot: 0.5 },
      ]);
      stagePowerups(w, [{ id: 'shield', x: 660, y: 90 }]);
      return 'danger';
    },

    /** Round 3 — the instant after losing a life: red flash, big LIFE
        LOST banner, the breaking heart in the HUD. */
    lifelost() {
      shots.gameplay();
      w.boss = null;
      w.heat = 42;
      w.lives = 2;
      w.livesBeforeHit = 3;
      w.lifeLostT = CONFIG.LIFE_LOST_FLASH;
      w.invulnT = 1.2;
      w.shakeT = 0.4;
      w.banner = {
        text: '💔 LIFE LOST!', sub: 'Slag hit the ship — 2 lives left',
        kind: 'life', t: 0.1, life: CONFIG.LIFE_LOST_FLASH + 0.4,
      };
      w.score = 6100;
      w.wave = 3;
      w.objective = { kind: 'red', target: 15, progress: 7, label: t('objective.red', { n: 15 }) };
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'red', x: 220, y: 150, rot: 0.4 },
        { id: 'blue', x: 360, y: 240, rot: 1.1 },
        { id: 'gray', x: 640, y: 190, rot: 0.9 },
        { id: 'gold', x: 760, y: 120, rot: 0.2 },
      ]);
      return 'lifelost';
    },

    /** Round 3 — critical heat: 93% core, red heartbeat vignette, the
        CRITICAL label, a slag on screen. */
    critical() {
      shots.gameplay();
      w.boss = null;
      w.heat = 93;
      w.lives = 2;
      w.score = 11800;
      w.wave = 6;
      w.objective = { kind: 'red', target: 21, progress: 14, label: t('objective.red', { n: 21 }) };
      w.banner = null;
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'gray', x: 250, y: 170, rot: 0.9 },
        { id: 'red', x: 200, y: 300, rot: 0.4 },
        { id: 'blue', x: 420, y: 180, rot: 1.1 },
        { id: 'red', x: 620, y: 260, rot: 0.7 },
        { id: 'gold', x: 780, y: 140, rot: 0.2 },
      ]);
      return 'critical';
    },

    /** Round 3b — a survived close call: heat just back down from 97%,
        the CLOSE CALL banner up, DANGER still pulsing at 82% heat. */
    closecall() {
      shots.gameplay();
      w.boss = null;
      w.heat = 82;
      w.lives = 2;
      w.closeCalls = 1;
      w.closestCall = 97;
      w.banner = {
        text: '😮 CLOSE CALL!',
        sub: 'You were 3% from meltdown — +250 pts for nerves of steel!',
        kind: 'close', t: 0.2, life: 2.0,
      };
      w.score = 7400;
      w.wave = 4;
      w.objective = { kind: 'red', target: 17, progress: 11, label: t('objective.red', { n: 17 }) };
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'red', x: 220, y: 150, rot: 0.4 },
        { id: 'blue', x: 360, y: 240, rot: 1.1 },
        { id: 'gray', x: 640, y: 190, rot: 0.9 },
        { id: 'gold', x: 760, y: 120, rot: 0.2 },
      ]);
      return 'closecall';
    },

    /** Round 3b — the game-over screen with the "one more run" hooks:
        wave 8 vs a best of 9, 200 pts short of the FROST ship, best
        chain ×7, 2 close calls, scrap lost in the wreck. */
    gameoverhooks() {
      hooks.hideOverlays();
      baseRun(20261202);
      if (window.__meta) {
        window.__meta.totals.bestScore = 8200;
        window.__meta.totals.bestWave = 9;
        // Stage a clean unlock state so the hooks are deterministic no
        // matter what earlier play in this browser profile earned.
        window.__meta.totals.hardUnlocked = true;
        window.__meta.ships = { ember: true };
      }
      w.score = 9800;
      w.wave = 8;
      w.heat = 100;
      w.lives = 0;
      w.bestCombo = 5;
      w.bestChainLen = 7;
      w.bestFlawless = 3;
      w.closeCalls = 2;
      w.closestCall = 98;
      w.bossesBroken = 1;
      w.scrapSecured = 40;
      w.caughtTotal = 74;
      w.missedTotal = 5;
      w.bestiary = { red: 38, blue: 19, gold: 7, gray: 0, green: 9, purple: 4 };
      w.screen = 'gameover';
      hooks.showGameOver();
      return 'gameoverhooks';
    },

    /** Round 3c — escalation at wave 12: DANGER Lv.3, a HEAVY SLAG lined
        up with the ship (big skull, thick flashing rings, HEAVY label,
        red warning lane), and the furnace threat line spelling out the
        price of a hit. */
    escalation() {
      shots.gameplay();
      w.boss = null;
      w.heat = 55;
      w.lives = 2;
      w.score = 15400;
      w.wave = 12;
      w.objective = { kind: 'red', target: 25, progress: 14, label: t('objective.red', { n: 25 }) };
      w.banner = null;
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'gray', x: 480, y: 300, rot: 0.4, heavy: true, r: 26 },
        { id: 'gray', x: 260, y: 180, rot: 0.9 },
        { id: 'red', x: 200, y: 140, rot: 0.4 },
        { id: 'blue', x: 340, y: 230, rot: 1.1 },
        { id: 'gold', x: 620, y: 120, rot: 0.2 },
        { id: 'green', x: 760, y: 280, rot: 0.5 },
      ]);
      stagePowerups(w, [{ id: 'shield', x: 660, y: 90 }]);
      return 'escalation';
    },

    /** Round 3e — meltdown countdown at wave 8: heat 97%, the clock
        ticking down from ~3s, red edges pulsing, heat bar naming the
        deadline. The way out (vent ready, a blue falling) is in frame. */
    countdown() {
      shots.gameplay();
      w.boss = null;
      w.wave = 8;
      w.heat = 97;
      w.lives = 2;
      w.score = 11200;
      w.meltdownT = 3.4;
      w.inRedline = true;
      w.redlinePeak = 97;
      w.banner = null;
      w.objective = { kind: 'red', target: 20, progress: 8, label: t('objective.red', { n: 20 }) };
      w.ventCooldown = 0;
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'blue', x: 560, y: 180, rot: 1.1 },
        { id: 'red', x: 200, y: 150, rot: 0.4 },
        { id: 'red', x: 340, y: 260, rot: 0.7 },
        { id: 'gray', x: 700, y: 220, rot: 0.9 },
        { id: 'gold', x: 800, y: 130, rot: 0.2 },
      ]);
      stagePowerups(w, []);
      return 'countdown';
    },

    /** Round 3e — meteor shower at wave 7: a dense mixed rain, the
        SHOWER chip counting down, blues in the mix so cooling stays
        possible while the sky is full. */
    shower() {
      shots.gameplay();
      w.boss = null;
      w.wave = 7;
      w.heat = 45;
      w.lives = 3;
      w.score = 9800;
      w.crisis = { kind: 'shower', t: 4.5 };
      w.banner = null;
      w.objective = { kind: 'red', target: 20, progress: 11, label: t('objective.red', { n: 20 }) };
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'red', x: 120, y: 90, rot: 0.4 },
        { id: 'blue', x: 220, y: 180, rot: 1.1 },
        { id: 'red', x: 300, y: 60, rot: 0.7 },
        { id: 'gold', x: 400, y: 140, rot: 0.2 },
        { id: 'blue', x: 480, y: 230, rot: 0.5 },
        { id: 'red', x: 580, y: 80, rot: 0.9 },
        { id: 'gray', x: 660, y: 170, rot: 0.3 },
        { id: 'green', x: 740, y: 110, rot: 0.6 },
        { id: 'red', x: 830, y: 200, rot: 0.8 },
        { id: 'blue', x: 900, y: 70, rot: 0.4 },
      ]);
      stagePowerups(w, []);
      return 'shower';
    },

    /** Round 3e — furnace surge at wave 7: heat 78% and climbing on its
        own, the heat bar framed in pulsing orange, the SURGE chip
        counting down, the vent ready — the counter is in hand. */
    surge() {
      shots.gameplay();
      w.boss = null;
      w.wave = 7;
      w.heat = 78;
      w.lives = 3;
      w.score = 10100;
      w.crisis = { kind: 'surge', t: 5.0 };
      w.banner = null;
      w.objective = { kind: 'red', target: 20, progress: 9, label: t('objective.red', { n: 20 }) };
      w.ventCooldown = 0;
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'blue', x: 560, y: 180, rot: 1.1 },
        { id: 'red', x: 200, y: 150, rot: 0.4 },
        { id: 'gray', x: 700, y: 220, rot: 0.9 },
        { id: 'gold', x: 800, y: 130, rot: 0.2 },
        { id: 'green', x: 340, y: 260, rot: 0.5 },
      ]);
      stagePowerups(w, []);
      return 'surge';
    },

    /** Round 3e — splitter at wave 6: a big cracked red boulder (✹, white
        dashed ring) falling with its two small fragments already drifting
        apart beneath it. */
    splitter() {
      shots.gameplay();
      w.boss = null;
      w.wave = 6;
      w.heat = 52;
      w.lives = 3;
      w.score = 7600;
      w.banner = null;
      w.objective = { kind: 'red', target: 18, progress: 7, label: t('objective.red', { n: 18 }) };
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'red', x: 480, y: 180, rot: 0.4, split: true, r: 24 },
        { id: 'red', x: 442, y: 300, rot: 0.2, fragment: true, r: 11, vx: -38 },
        { id: 'red', x: 518, y: 320, rot: 0.8, fragment: true, r: 11, vx: 38 },
        { id: 'blue', x: 250, y: 200, rot: 1.1 },
        { id: 'gray', x: 700, y: 240, rot: 0.9 },
        { id: 'gold', x: 820, y: 140, rot: 0.2 },
      ]);
      stagePowerups(w, []);
      return 'splitter';
    },

    /** Round 3e — boss barrage on the Serpent wave: two flashing
        telegraph markers on the ship's line (dashed lanes from above)
        and a bolt already falling — the warning before the hit. */
    barrage() {
      shots.serpent();
      w.telegraphs = [
        { x: 480, t: 1.5 },
        { x: 620, t: 1.5 },
      ];
      w.bolts = [{ x: 300, y: 200, vy: 380, r: 10 }];
      return 'barrage';
    },

    /** Round 4 — the ship at base form (no boons): plain hull, no parts,
        a light field. The "before" shot for the form evolution. */
    formbase() {
      shots.gameplay();
      w.boss = null;
      w.wave = 2;
      w.heat = 40;
      w.score = 1200;
      w.boons = {};
      w.synergies = {};
      w.banner = null;
      w.objective = { kind: 'red', target: 14, progress: 3, label: t('objective.red', { n: 14 }) };
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'red', x: 220, y: 150, rot: 0.4 },
        { id: 'blue', x: 360, y: 240, rot: 1.1 },
        { id: 'gray', x: 640, y: 190, rot: 0.9 },
        { id: 'gold', x: 760, y: 120, rot: 0.2 },
      ]);
      stagePowerups(w, []);
      return 'formbase';
    },

    /** Round 4 — the ship at tier 2 (3 boons: MAGNET HEART ring, COOLANT
        fins + glow, SWIFT SAILS tail fins), no synergy yet. */
    formmid() {
      shots.gameplay();
      w.boss = null;
      w.wave = 4;
      w.heat = 52;
      w.score = 5400;
      w.boons = { magnet: true, cool: true, swift: true };
      w.synergies = {};
      w.banner = null;
      w.objective = { kind: 'red', target: 17, progress: 9, label: t('objective.red', { n: 17 }) };
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'red', x: 200, y: 140, rot: 0.4 },
        { id: 'blue', x: 340, y: 230, rot: 1.1 },
        { id: 'gray', x: 620, y: 200, rot: 0.9 },
        { id: 'gold', x: 760, y: 130, rot: 0.2 },
        { id: 'green', x: 120, y: 260, rot: 0.5 },
      ]);
      stagePowerups(w, []);
      return 'formmid';
    },

    /** Round 4 — the ship at full build (all 6 boons, all 4 synergies):
        scoop + fins + tail fins + magnet ring + core + dome, plus the
        tractor pull-ring, cryo frost glow, phantom ghosts and reaper
        blades. The "after" shot. */
    formfull() {
      shots.gameplay();
      w.boss = null;
      w.wave = 9;
      w.heat = 58;
      w.score = 14800;
      w.boons = { wide: true, cool: true, swift: true, magnet: true, overdrive: true, aegis: true };
      w.synergies = { tractor: true, cryo: true, phantom: true, reaper: true };
      w.catchDx = 84;
      w.banner = null;
      w.objective = { kind: 'red', target: 22, progress: 12, label: t('objective.red', { n: 22 }) };
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'red', x: 200, y: 140, rot: 0.4 },
        { id: 'blue', x: 340, y: 230, rot: 1.1 },
        { id: 'gray', x: 620, y: 200, rot: 0.9 },
        { id: 'gold', x: 760, y: 130, rot: 0.2 },
        { id: 'green', x: 120, y: 260, rot: 0.5 },
        { id: 'red', x: 880, y: 180, rot: 0.7 },
      ]);
      stagePowerups(w, []);
      return 'formfull';
    },

    /** Round 4 — the denser sky at wave 8: more reds/blues/golds and
        four slag on screen at once (the raised gray cap), a blue in the
        mix so cooling stays possible. */
    dense() {
      shots.gameplay();
      w.boss = null;
      w.wave = 8;
      w.heat = 55;
      w.lives = 3;
      w.score = 11200;
      w.banner = null;
      w.objective = { kind: 'red', target: 20, progress: 10, label: t('objective.red', { n: 20 }) };
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'red', x: 90, y: 90, rot: 0.4 },
        { id: 'blue', x: 180, y: 200, rot: 1.1 },
        { id: 'gray', x: 270, y: 120, rot: 0.9 },
        { id: 'red', x: 350, y: 70, rot: 0.7 },
        { id: 'gold', x: 430, y: 170, rot: 0.2 },
        { id: 'red', x: 520, y: 100, rot: 0.5 },
        { id: 'gray', x: 600, y: 210, rot: 0.3 },
        { id: 'blue', x: 680, y: 90, rot: 0.6 },
        { id: 'gray', x: 760, y: 160, rot: 0.8 },
        { id: 'red', x: 830, y: 230, rot: 0.4 },
        { id: 'green', x: 900, y: 110, rot: 0.5 },
        { id: 'gray', x: 150, y: 300, rot: 0.2 },
        { id: 'red', x: 720, y: 290, rot: 0.9 },
        { id: 'blue', x: 480, y: 260, rot: 1.0 },
      ]);
      stagePowerups(w, []);
      return 'dense';
    },

    /** Round 5 — visual depth: a clean wave-3 scene with no boss, so the
        three background layers read on their own: far nebula + stars,
        mid rocks, near embers / edge debris / bottom rim, with the ship
        centred and meteorites spread across the whole playfield. The
        parallax pair is staged from here by moving w.shipX (see
        shoot-round5.py). */
    depth() {
      shots.gameplay();
      w.boss = null;
      w.wave = 3;
      w.heat = 45;
      w.lives = 3;
      w.score = 5310;
      w.banner = null;
      w.objective = { kind: 'red', target: 19, progress: 11, label: t('objective.red', { n: 19 }) };
      w.shipX = 480;
      stageMeteorites(w, [
        { id: 'red', x: 90, y: 130, rot: 0.4 },
        { id: 'blue', x: 200, y: 230, rot: 1.1 },
        { id: 'gold', x: 320, y: 110, rot: 0.2 },
        { id: 'gray', x: 430, y: 200, rot: 0.9 },
        { id: 'red', x: 540, y: 150, rot: 0.7 },
        { id: 'green', x: 650, y: 260, rot: 0.5 },
        { id: 'blue', x: 760, y: 120, rot: 0.6 },
        { id: 'purple', x: 870, y: 210, rot: 1.0 },
      ]);
      stagePowerups(w, [{ id: 'shield', x: 590, y: 90 }]);
      return 'depth';
    },

    /** Names of every staged scene, for screenshot scripts. */
    list() {
      return ['title', 'gameplay', 'serpent', 'flare', 'bestiary', 'gameover', 'draft', 'forge', 'danger', 'lifelost', 'critical', 'closecall', 'gameoverhooks', 'escalation', 'countdown', 'shower', 'surge', 'splitter', 'barrage', 'formbase', 'formmid', 'formfull', 'dense', 'depth'];
    },
  };

  window.__shots = shots;
  return shots;
}

export { CONFIG, METEOR_TYPES };
