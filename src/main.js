// STARFORGE — main.js
// Wiring: game loop, DOM overlays (title / game-over / bestiary), buttons,
// and the bridge between world events and procedural audio. No gameplay
// logic lives here — that is world.js's job.

import { CONFIG, DIFFICULTY, METEOR_TYPES, METEOR_ORDER, POWERUP_TYPES, SHIPS, SHIP_ORDER } from './config.js';
import { createWorld, slagTier, slagScorePenalty } from './world.js';
import { createInput } from './input.js';
import { draw, draftCardRects, musicButtonRect } from './render.js';
import { AudioSys } from './audio.js';
import { MusicSys } from './music.js';
import { installShots } from './shots.js';
import { freshSeed } from './random.js';
import { loadSprites } from './sprites.js';
import { LAYERS } from './layers.js';
import {
  loadMeta, saveMeta, UPGRADES, UPGRADE_ORDER, UPGRADE_MAX_LEVEL, ACHIEVEMENTS, ACHIEVEMENT_ORDER,
  buyUpgrade, upgradeCost, checkAchievements,
  isShipUnlocked, checkShipUnlocks, nextGoal,
} from './meta.js';
import {
  t, getLang, setLang, nextLang, loadSavedLang, LANGS,
  meteorName, meteorCounter, meteorEffectText, powerupName,
  upgradeName, upgradeBlurb, achName, achBlurb,
  shipName, shipBlurb, diffName,
} from './i18n.js';

// Language first: the saved language must be loaded BEFORE the world is
// created, because the first objective label is translated at creation.
loadSavedLang();
window.__i18n = { getLang, setLang, nextLang, t };

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const audio = new AudioSys();
const music = new MusicSys(audio);
const api = createWorld(freshSeed());
const w = api.state;
const input = createInput(canvas);
// Test hooks: let verification scripts read the world state and config.
window.__world = w;
window.__config = CONFIG;
window.__layers = LAYERS; // round 5: the far/mid/near depth model

// Cross-run progression (scrap, forge upgrades, achievements), persisted.
const meta = loadMeta();
// Test hook: lets the screenshot/verification scripts read and stage the meta.
window.__meta = meta;

// Difficulty, picked on the title screen, persisted across sessions.
const DIFF_KEY = 'starforge-difficulty-v1';
let difficulty = 'normal';
try {
  const d = localStorage.getItem(DIFF_KEY);
  if (d && DIFFICULTY[d]) difficulty = d;
} catch (e) {
  difficulty = 'normal';
}
// HARD is earned: it stays locked until the Cinder Serpent is broken once.
if (difficulty === 'hard' && !meta.totals.hardUnlocked) difficulty = 'normal';

// Ship skin, picked on the title screen, persisted across sessions.
const SHIP_KEY = 'starforge-ship-v1';
let selectedShip = 'ember';
try {
  const s = localStorage.getItem(SHIP_KEY);
  if (s && SHIPS[s] && isShipUnlocked(meta, s)) selectedShip = s;
} catch (e) {
  selectedShip = 'ember';
}

// Tutorial: shown on the first run ever (until all 4 steps are done).
const TUTORIAL_KEY = 'starforge-tutorial-v1';
let tutorialDone = false;
try {
  tutorialDone = localStorage.getItem(TUTORIAL_KEY) === 'done';
} catch (e) {
  tutorialDone = false;
}

// Music preference, kept in localStorage so it survives reloads (offline, local).
const MUSIC_KEY = 'starforge-music-v1';
try {
  music.enabled = localStorage.getItem(MUSIC_KEY) !== 'off';
} catch (e) {
  music.enabled = true;
}
// Test hook: lets the screenshot/verification scripts read the music state.
window.__music = music;

// ---- DOM overlays ---------------------------------------------------------

const titleEl = document.getElementById('title-screen');
const gameoverEl = document.getElementById('gameover-screen');
const bestiaryEl = document.getElementById('bestiary-panel');
const bestiaryRowsEl = document.getElementById('bestiary-rows');
const forgeEl = document.getElementById('forge-panel');
const forgeRowsEl = document.getElementById('forge-rows');
const forgeScrapEl = document.getElementById('forge-scrap');
const achEl = document.getElementById('achievements-panel');
const achRowsEl = document.getElementById('achievements-rows');
const toastEl = document.getElementById('toast');
const scrapLineEl = document.getElementById('scrap-line');
const muteBtn = document.getElementById('mute-btn');
const musicBtn = document.getElementById('music-btn');
const finalStatsEl = document.getElementById('final-stats');
const bestLineEl = document.getElementById('best-line');

// ---- achievement toasts + feed ---------------------------------------------

let toastTimer = null;

function showToast(html) {
  if (!toastEl) return;
  toastEl.innerHTML = html;
  toastEl.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 3600);
}

/** Feed a run event into the achievement tracker; toast + save on unlocks. */
function feedAchievements(evt) {
  const unlocked = checkAchievements(meta, evt);
  if (unlocked.length > 0) {
    saveMeta(meta);
    refreshScrapLine();
    for (const def of unlocked) {
      showToast(t('toast.ach', { name: `<b>${achName(def.id)}</b>`, r: def.reward }));
      audio.waveClearSound();
    }
  }
  return unlocked;
}

function refreshScrapLine() {
  if (!scrapLineEl) return;
  scrapLineEl.textContent = meta.scrap > 0
    ? t('title.scrap', { n: meta.scrap.toLocaleString('en-US') })
    : '';
}

// Best score, kept in localStorage so it survives reloads (offline, local).
const BEST_KEY = 'starforge-best-v1';
let bestScore = 0;
try {
  bestScore = Number(localStorage.getItem(BEST_KEY) || 0) || 0;
} catch (e) {
  bestScore = 0;
}

function refreshBestLine() {
  if (!bestLineEl) return;
  bestLineEl.textContent = bestScore > 0
    ? t('title.best', { n: bestScore.toLocaleString('en-US') })
    : '';
}

function showTitle() {
  titleEl.classList.remove('hidden');
  gameoverEl.classList.add('hidden');
  bestiaryEl.classList.add('hidden');
  refreshBestLine();
  refreshScrapLine();
  refreshDifficultyUI();
  refreshShipUI();
  refreshGoalLine();
}

// The last death payout + unlocks, kept so a language switch can rebuild
// the game-over screen WITHOUT re-running showGameOver (which would pay
// the scrap out a second time).
let lastPayout = null;
let lastIsBest = false;
let lastNewShips = [];

/** The game-over stats block, built from the current language. Pure
    rendering — no meta writes, so applyLanguage can call it freely. */
function buildFinalStatsHTML() {
  const payout = lastPayout || { kept: 0, lost: 0, secured: 0 };
  const bestWave = meta.totals.bestWave;
  // "One more run" hooks: how close the player came, in every dimension.
  const waveHook = w.wave >= bestWave
    ? t('over.waveNewBest', { n: `<b>${w.wave}</b>` })
    : t('over.waveHook', { n: `<b>${w.wave}</b>`, b: `<b>${bestWave}</b>` });
  const chainHook = w.bestChainLen >= 3
    ? t('over.chainHook', { n: `<b>${w.bestChainLen}</b>` })
    : '';
  const flawlessHook = w.bestFlawless >= 2
    ? t('over.flawlessHook', { n: `<b>${w.bestFlawless}</b>` })
    : '';
  const closeHook = w.closeCalls > 0
    ? t('over.closeHook', { n: `<b>${w.closeCalls}</b>`, p: `<b>${Math.round(w.closestCall)}</b>` })
    : '';
  const scrapHook = payout.lost > 0
    ? t('over.scrapLost', { k: `<b>${payout.kept}</b>`, lost: `<b>${payout.lost}</b>` }) +
      (payout.secured > 0
        ? ' ' + t('over.scrapSecuredNote', { n: payout.secured })
        : ' ' + t('over.scrapSecureTip'))
    : t('over.scrapAllKept', { k: `<b>${payout.kept}</b>` });
  // Progress to the next locked ship, in exact numbers.
  let shipProgress = '';
  const lockedShip = SHIP_ORDER.find((id) => !isShipUnlocked(meta, id));
  if (lockedShip) {
    const def = SHIPS[lockedShip];
    const name = shipName(lockedShip);
    if (def.unlock.type === 'score') {
      const cur = meta.totals.bestScore;
      const need = def.unlock.value - cur;
      shipProgress = need > 0
        ? t('over.shipScore', { ship: name, cur: `<b>${cur.toLocaleString('en-US')}</b>`, need: def.unlock.value.toLocaleString('en-US'), left: `<b>${need.toLocaleString('en-US')}</b>` })
        : '';
    } else {
      const cur = meta.totals.bestWave;
      const need = def.unlock.value - cur;
      shipProgress = need > 0
        ? (need === 1
          ? t('over.shipWaveOne', { ship: name, cur: `<b>${cur}</b>`, need: def.unlock.value })
          : t('over.shipWaveMany', { ship: name, cur: `<b>${cur}</b>`, need: def.unlock.value, left: `<b>${need}</b>` }))
        : '';
    }
  }
  const shipHook = lastNewShips.length > 0
    ? lastNewShips.map((s) => t('over.shipUnlocked', { name: `<b>${shipName(s.id)}</b>` })).join('<br>')
    : '';
  const goal = nextGoal(meta);
  return `${t('over.finalScore')} <b>${w.score.toLocaleString('en-US')}</b> &nbsp;·&nbsp; ` +
    `${t('over.wave')} <b>${w.wave}</b> &nbsp;·&nbsp; ${t('over.bestCombo')} <b>×${w.bestCombo}</b><br>` +
    `${t('over.caught')} <b>${w.caughtTotal}</b> &nbsp;·&nbsp; ${t('over.missed')} <b>${w.missedTotal}</b> &nbsp;·&nbsp; ${t('over.bosses')} <b>${w.bossesBroken}</b><br>` +
    `${scrapHook} &nbsp;·&nbsp; ${t('over.totalScrap')} <b>${meta.scrap.toLocaleString('en-US')}</b><br>` +
    `${waveHook}<br>` +
    (chainHook ? `${chainHook}<br>` : '') +
    (flawlessHook ? `${flawlessHook}<br>` : '') +
    (closeHook ? `${closeHook}<br>` : '') +
    (shipProgress ? `${shipProgress}<br>` : '') +
    (shipHook ? `${shipHook}<br>` : '') +
    `🎯 ${t('over.next')} <b>${goal.text}</b><br>` +
    (lastIsBest ? t('over.newBest') : `${t('over.bestScore')} <b>${bestScore.toLocaleString('en-US')}</b>`);
}

function showGameOver() {
  gameoverEl.classList.remove('hidden');
  titleEl.classList.add('hidden');
  bestiaryEl.classList.add('hidden');
  const isBest = w.score > bestScore;
  if (isBest) {
    bestScore = w.score;
    try {
      localStorage.setItem(BEST_KEY, String(bestScore));
    } catch (e) {
      /* storage unavailable (private mode) — the run still counts */
    }
  }
  // Retention — the death payout: secured scrap survives, 30% of the
  // unsecured bank is lost in the wreck. Losing something real is what
  // makes the next run matter.
  const payout = api.scrapPayout();
  meta.scrap += payout.kept;
  // Run records for the "one more run" hooks.
  meta.totals.bestFlawless = Math.max(meta.totals.bestFlawless || 0, w.bestFlawless);
  meta.totals.closeCalls = (meta.totals.closeCalls || 0) + w.closeCalls;
  meta.totals.closestCall = Math.max(meta.totals.closestCall || 0, w.closestCall);
  const newShips = checkShipUnlocks(meta, { score: w.score, wave: w.wave });
  feedAchievements({ type: 'gameover', score: w.score, wave: w.wave });
  saveMeta(meta);
  refreshScrapLine();
  refreshShipUI();
  refreshGoalLine();
  lastPayout = payout;
  lastIsBest = isBest;
  lastNewShips = newShips;
  finalStatsEl.innerHTML = buildFinalStatsHTML();
}

function hideOverlays() {
  titleEl.classList.add('hidden');
  gameoverEl.classList.add('hidden');
  bestiaryEl.classList.add('hidden');
  forgeEl.classList.add('hidden');
  achEl.classList.add('hidden');
  w.bestiaryOpen = false;
  w.panelOpen = false;
}

function bestiaryRowsHTML() {
  // Round 3c: the slag row shows the punishment at the CURRENT wave, so
  // the rising stakes are readable in the bestiary too.
  const slagEffect = meteorEffectText(0, 0, false, true, slagTier(w.wave), slagScorePenalty(w.wave));
  return METEOR_ORDER.map((id) => {
    const ty = METEOR_TYPES[id];
    const n = w.bestiary[id] || 0;
    const effect = id === 'gray' ? slagEffect : meteorEffectText(ty.points, ty.heat, id === 'purple', false, 1);
    return `<div class="b-row${id === 'gray' ? ' b-danger' : ''}">
      <span class="b-dot" style="background:${ty.color};box-shadow:0 0 12px ${ty.glow}"></span>
      <span class="b-name" style="color:${ty.color}">${ty.glyph} ${meteorName(id)}</span>
      <span class="b-effect">${effect}</span>
      <span class="b-counter">${meteorCounter(id)}</span>
      <span class="b-count">${t('bestiary.caught')} <b>${n}</b></span>
    </div>`;
  }).join('') +
  // Heavy slag: bigger, slower, flashing red — a hit costs 2 lives.
  `<div class="b-row b-danger">
      <span class="b-dot" style="background:#ff2e2e;box-shadow:0 0 12px #ff0000"></span>
      <span class="b-name" style="color:#ff2e2e">${t('bestiary.heavyName')}</span>
      <span class="b-effect">${t('bestiary.heavyEffect')}</span>
      <span class="b-counter">${w.wave >= 10 ? t('bestiary.heavyHere') : t('bestiary.heavySoon')}</span>
      <span class="b-count">${t('bestiary.dodged')} <b>${w.heavyDodged || 0}</b></span>
    </div>` +
  `<div class="b-foot">${t('bestiary.powerups')}` +
  Object.keys(POWERUP_TYPES).map((id) => `${powerupName(id)}: <b>${w.powerupsCaught[id] || 0}</b>`).join(' · ') +
  `</div>`;
}

function showBestiary() {
  bestiaryRowsEl.innerHTML = bestiaryRowsHTML();
  bestiaryEl.classList.remove('hidden');
  w.bestiaryOpen = true;
}

function hideBestiary() {
  bestiaryEl.classList.add('hidden');
  w.bestiaryOpen = false;
}

// ---- the forge (permanent upgrades) ---------------------------------------

function forgeRowsHTML() {
  return UPGRADE_ORDER.map((id) => {
    const lvl = meta.upgrades[id];
    const maxed = lvl >= UPGRADE_MAX_LEVEL;
    const cost = maxed ? null : upgradeCost(meta, id);
    const afford = cost !== null && meta.scrap >= cost;
    const pip = '●'.repeat(lvl) + '○'.repeat(UPGRADE_MAX_LEVEL - lvl);
    const btn = maxed
      ? `<span class="forge-max">${t('forge.maxed')}</span>`
      : `<button class="forge-buy" data-upgrade="${id}" ${afford ? '' : 'disabled'}>${t('forge.buy', { n: cost })}</button>`;
    return `<div class="forge-row">
      <div class="forge-info">
        <div class="forge-name">${upgradeName(id)} <span class="forge-pips">${pip}</span></div>
        <div class="forge-desc">${upgradeBlurb(id)}</div>
      </div>${btn}</div>`;
  }).join('');
}

function renderForge() {
  forgeScrapEl.innerHTML = t('forge.scrap', { n: `<b>${meta.scrap.toLocaleString('en-US')}</b>` });
  forgeRowsEl.innerHTML = forgeRowsHTML();
}

function showForge() {
  audio.clickSound();
  renderForge();
  forgeEl.classList.remove('hidden');
  w.panelOpen = true;
}

function hideForge() {
  audio.clickSound();
  forgeEl.classList.add('hidden');
  w.panelOpen = false;
}

function buyUpgradeHandler(ev) {
  const btn = ev.target.closest('[data-upgrade]');
  if (!btn || btn.disabled) return;
  const bought = buyUpgrade(meta, btn.dataset.upgrade);
  if (bought) {
    saveMeta(meta);
    audio.waveClearSound();
    renderForge();
    refreshScrapLine();
    showToast(t('toast.forge', { name: `<b>${upgradeName(btn.dataset.upgrade)}</b>`, n: meta.upgrades[btn.dataset.upgrade] }));
  } else {
    audio.boonSound();
  }
}

// ---- achievements -----------------------------------------------------------

function achievementsRowsHTML() {
  return ACHIEVEMENT_ORDER.map((id) => {
    const def = ACHIEVEMENTS[id];
    const unlocked = meta.achievements[id];
    const prog = def.progress ? def.progress(meta.totals) : null;
    const progTxt = prog ? `<div class="ach-progress">${prog[0]} / ${prog[1]}</div>` : '';
    const cls = unlocked ? 'ach-unlocked' : 'ach-locked';
    return `<div class="ach-row ${cls}">
      <div class="ach-icon">${unlocked ? '🏆' : '🔒'}</div>
      <div class="ach-info">
        <div class="ach-name">${achName(id)} <span class="ach-reward">${t('ach.reward', { n: def.reward })}</span></div>
        <div class="ach-desc">${achBlurb(id)}</div>${progTxt}
      </div></div>`;
  }).join('');
}

function renderAchievements() {
  const done = ACHIEVEMENT_ORDER.filter((id) => meta.achievements[id]).length;
  achRowsEl.innerHTML = `<div class="ach-count">${t('ach.count', { done, total: ACHIEVEMENT_ORDER.length })}</div>` + achievementsRowsHTML();
}

function showAchievements() {
  audio.clickSound();
  renderAchievements();
  achEl.classList.remove('hidden');
  w.panelOpen = true;
}

function hideAchievements() {
  audio.clickSound();
  achEl.classList.add('hidden');
  w.panelOpen = false;
}

function startGame() {
  audio.unlock();
  audio.clickSound();
  api.startRun(freshSeed());
  api.setDifficulty(difficulty);
  api.setShip(selectedShip);
  api.applyMeta(meta);
  // Step-by-step tutorial on the first run ever (until all 4 steps done).
  if (!tutorialDone) {
    w.tutorial.active = true;
    w.tutorial.step = 0;
    w.tutorial.done = false;
  }
  hideOverlays();
}

function toggleMute() {
  audio.unlock();
  const muted = audio.toggleMute();
  muteBtn.textContent = muted ? t('controls.sfxOff') : t('controls.sfxOn');
}

/** The music toggle: background music only, sound effects are untouched.
    Works on every screen (title, playing, game over). */
function refreshMusicBtn() {
  if (!musicBtn) return;
  musicBtn.textContent = music.enabled ? t('controls.musicOn') : t('controls.musicOff');
}

function toggleMusic() {
  audio.unlock();
  const on = music.toggle();
  try {
    localStorage.setItem(MUSIC_KEY, on ? 'on' : 'off');
  } catch (e) {
    /* storage unavailable (private mode) — the toggle still works */
  }
  refreshMusicBtn();
  if (on) music.maybeStart();
}
refreshMusicBtn();

// Difficulty picker (title screen).
function setDifficultyUI(d) {
  if (!DIFFICULTY[d]) return;
  // HARD is earned: locked until the Cinder Serpent is broken once.
  if (d === 'hard' && !meta.totals.hardUnlocked) {
    showToast(t('toast.hardLocked'));
    audio.clickSound();
    return;
  }
  difficulty = d;
  try {
    localStorage.setItem(DIFF_KEY, d);
  } catch (e) {
    /* storage unavailable — the pick still applies to this session */
  }
  refreshDifficultyUI();
  audio.clickSound();
}

function refreshDifficultyUI() {
  document.querySelectorAll('.diff-btn').forEach((b) => {
    b.classList.toggle('diff-selected', b.dataset.diff === difficulty);
  });
  const labels = { easy: '🟢 ', normal: '🟡 ', hard: '🔴 ' };
  document.querySelectorAll('.diff-btn').forEach((b) => {
    const locked = b.dataset.diff === 'hard' && !meta.totals.hardUnlocked;
    b.textContent = (locked ? '🔒 ' : labels[b.dataset.diff]) + diffName(b.dataset.diff);
    b.classList.toggle('diff-locked', locked);
  });
}

// Ship picker (title screen): locked ships show what unlocks them.
function setShipUI(id) {
  if (!SHIPS[id]) return;
  if (!isShipUnlocked(meta, id)) {
    showToast(t('toast.shipLocked', { name: `<b>${shipName(id)}</b>`, blurb: shipBlurb(id) }));
    audio.clickSound();
    return;
  }
  selectedShip = id;
  try {
    localStorage.setItem(SHIP_KEY, id);
  } catch (e) {
    /* storage unavailable — the pick still applies to this session */
  }
  refreshShipUI();
  audio.clickSound();
}

function refreshShipUI() {
  document.querySelectorAll('.ship-btn').forEach((b) => {
    const locked = !isShipUnlocked(meta, b.dataset.ship);
    b.classList.toggle('ship-selected', b.dataset.ship === selectedShip);
    b.classList.toggle('ship-locked', locked);
    b.textContent = locked ? `🔒 ${shipName(b.dataset.ship)}` : `● ${shipName(b.dataset.ship)}`;
    b.title = locked ? shipBlurb(b.dataset.ship) : `${shipName(b.dataset.ship)} — ${shipBlurb(b.dataset.ship)}`;
  });
}

// The next goal, on the title screen — always one visible target.
function refreshGoalLine() {
  const el = document.getElementById('goal-line');
  if (!el) return;
  el.textContent = `🎯 ${t('over.next')} ${nextGoal(meta).text}`;
}

// ---- language -------------------------------------------------------------
// Every DOM string lives in the i18n dictionary, so switching language is
// a re-render, never a reload. Canvas text (HUD, banners, draft) reads
// t() live every frame, so it follows the switch on its own. The world
// objective label is stored state, so it is rebuilt here; the game-over
// stats are rebuilt from the saved payout (never by re-running
// showGameOver — that would pay the scrap out twice).

function applyLanguage() {
  document.documentElement.lang = getLang();
  const setText = (id, key) => {
    const el = document.getElementById(id);
    if (el) el.textContent = t(key);
  };
  const setHTML = (id, key) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = t(key);
  };
  setText('title-tagline', 'title.tagline');
  setText('title-volume', 'title.volume');
  setText('diff-label', 'title.difficulty');
  setText('ship-label', 'title.ship');
  setHTML('howto', 'howto.body');
  setText('start-btn', 'title.start');
  setText('start-hint', 'title.startHint');
  setText('gameover-title', 'gameover.title');
  setText('gameover-tagline', 'gameover.tagline');
  setText('restart-btn', 'gameover.restart');
  setText('restart-hint', 'gameover.restartHint');
  setText('bestiary-title', 'bestiary.title');
  setText('bestiary-sub', 'bestiary.sub');
  setText('bestiary-close', 'bestiary.close');
  setText('forge-title', 'forge.title');
  setText('forge-sub', 'forge.sub');
  setText('forge-close', 'forge.close');
  setText('forge-start-btn', 'forge.start');
  setText('ach-title', 'ach.title');
  setText('ach-sub', 'ach.sub');
  setText('achievements-close', 'ach.close');
  setText('achievements-start-btn', 'ach.play');
  setText('bestiary-btn', 'controls.bestiary');
  setText('forge-btn', 'controls.forge');
  setText('achievements-btn', 'controls.achievements');
  setText('lang-btn', 'controls.lang');
  setHTML('keys-line', 'keys.line1');
  const keysEl = document.getElementById('keys-line');
  if (keysEl) keysEl.innerHTML += t('keys.line2');
  refreshBestLine();
  refreshScrapLine();
  refreshDifficultyUI();
  refreshShipUI();
  refreshGoalLine();
  refreshMusicBtn();
  if (muteBtn) muteBtn.textContent = audio.muted ? t('controls.sfxOff') : t('controls.sfxOn');
  // Open panels re-render in the new language.
  if (w.bestiaryOpen) bestiaryRowsEl.innerHTML = bestiaryRowsHTML();
  if (!forgeEl.classList.contains('hidden')) renderForge();
  if (!achEl.classList.contains('hidden')) renderAchievements();
  // The stored objective label (frozen at wave creation) is rebuilt.
  if (w.objective) {
    if (w.objective.kind === 'boss' && w.boss) {
      w.objective.label = t('objective.boss', { boss: api.bossName(w.boss.kind) });
    } else if (w.objective.kind !== 'boss') {
      w.objective.label = t('objective.' + w.objective.kind, { n: w.objective.target });
    }
  }
  // The game-over screen rebuilds from the saved payout — no re-payment.
  if (w.screen === 'gameover' && !gameoverEl.classList.contains('hidden')) {
    finalStatsEl.innerHTML = buildFinalStatsHTML();
  }
}

/** Switch to a language code (button / programmatic). Unknown codes are ignored. */
function setLanguage(code) {
  if (!setLang(code)) return;
  applyLanguage();
}

/** Cycle to the next language (L key / 🌐 button) and say which one. */
function cycleLanguage() {
  const code = nextLang();
  applyLanguage();
  const lang = LANGS.find((l) => l.code === code);
  showToast(t('toast.lang', { name: lang ? lang.native : code }));
  audio.clickSound();
}

// ---- buttons ---------------------------------------------------------------

document.getElementById('start-btn').addEventListener('click', startGame);
document.getElementById('restart-btn').addEventListener('click', startGame);
document.getElementById('bestiary-btn').addEventListener('click', () => {
  audio.unlock();
  audio.clickSound();
  if (w.bestiaryOpen) hideBestiary();
  else showBestiary();
});
document.getElementById('bestiary-close').addEventListener('click', () => {
  audio.clickSound();
  hideBestiary();
});
document.getElementById('forge-btn').addEventListener('click', showForge);
document.getElementById('forge-close').addEventListener('click', hideForge);
document.getElementById('forge-start-btn').addEventListener('click', startGame);
document.getElementById('achievements-btn').addEventListener('click', showAchievements);
document.getElementById('achievements-close').addEventListener('click', hideAchievements);
document.getElementById('achievements-start-btn').addEventListener('click', startGame);
forgeRowsEl.addEventListener('click', buyUpgradeHandler);
document.querySelectorAll('.diff-btn').forEach((b) => {
  b.addEventListener('click', () => setDifficultyUI(b.dataset.diff));
});
document.querySelectorAll('.ship-btn').forEach((b) => {
  b.addEventListener('click', () => setShipUI(b.dataset.ship));
});
muteBtn.addEventListener('click', toggleMute);
musicBtn.addEventListener('click', toggleMusic);
document.getElementById('lang-btn').addEventListener('click', () => {
  audio.unlock();
  cycleLanguage();
});
window.addEventListener('keydown', () => audio.unlock(), { once: true });

// ---- screenshot staging -----------------------------------------------------

installShots(api, { showTitle, showGameOver, showBestiary, showForge, hideOverlays });

// ---- events -> audio ---------------------------------------------------------

function handleEvents(events) {
  for (const e of events) {
    if (e.type === 'catch') {
      audio.catchSound(e.kind, e.multiplier);
      feedAchievements({ type: 'catch', kind: e.kind, score: w.score });
    } else if (e.type === 'hit') audio.lifeLostSound();
    else if (e.type === 'shieldblock') audio.hitSound();
    else if (e.type === 'heartbeat') audio.heartbeatSound();
    else if (e.type === 'danger' && e.level === 2) audio.dangerSound();
    else if (e.type === 'vent') audio.ventSound();
    else if (e.type === 'powerup') audio.powerSound();
    else if (e.type === 'waveclear') {
      audio.waveClearSound();
      feedAchievements({ type: 'wave', wave: e.wave });
    }
    else if (e.type === 'flarewarning' || e.type === 'flare') audio.flareSound();
    else if (e.type === 'meltdown') audio.meltdownSound();
    else if (e.type === 'bosshit') audio.bossHitSound();
    else if (e.type === 'bossbreak') {
      audio.waveClearSound();
      feedAchievements({ type: 'bossbreak', kind: e.kind });
      // Breaking the Cinder Serpent unlocks HARD mode — the next goal
      // the title screen was pointing at.
      if (e.kind === 'serpent' && !meta.totals.hardUnlocked) {
        meta.totals.hardUnlocked = true;
        saveMeta(meta);
        refreshDifficultyUI();
        refreshGoalLine();
        showToast(t('toast.hardUnlocked'));
      }
    }
    else if (e.type === 'redline') audio.dangerSound();
    else if (e.type === 'countdown') audio.dangerSound();
    else if (e.type === 'crisis') {
      // A timed crisis lands — alarm sting + a toast naming the counter,
      // so the player knows what to do, not just that something is wrong.
      audio.flareSound();
      showToast(e.kind === 'shower' ? t('toast.crisisShower') : t('toast.crisisSurge'));
    }
    else if (e.type === 'crisisend') showToast(t('toast.crisisEnd'));
    else if (e.type === 'bossattack') audio.dangerSound();
    else if (e.type === 'split') audio.grazeSound();
    else if (e.type === 'closecall') audio.powerSound();
    else if (e.type === 'laststand') audio.dangerSound();
    else if (e.type === 'tierup') {
      // The punishment tier just rose — say the full story in a toast,
      // so the player knows the new price before paying it.
      audio.dangerSound();
      showToast(e.tier === 2 ? t('toast.tierup2') : t('toast.tierup3'));
    }
    else if (e.type === 'bosswave') audio.flareSound();
    else if (e.type === 'graze') audio.grazeSound();
    else if (e.type === 'draft') audio.clickSound();
    else if (e.type === 'draftpick') audio.powerSound();
    else if (e.type === 'fever') {
      audio.waveClearSound();
      feedAchievements({ type: 'fever' });
    }
    else if (e.type === 'swap') audio.powerSound();
    else if (e.type === 'synergy') audio.waveClearSound();
    else if (e.type === 'reaper') audio.grazeSound();
    else if (e.type === 'perfectwave') feedAchievements({ type: 'perfectwave', wave: e.wave });
    else if (e.type === 'tutorialdone') {
      tutorialDone = true;
      try {
        localStorage.setItem(TUTORIAL_KEY, 'done');
      } catch (err) {
        /* storage unavailable — the tutorial just shows again next time */
      }
    }
    else if (e.type === 'gameover') {
      audio.gameOverSound();
      showGameOver();
    }
  }
}

// ---- main loop ---------------------------------------------------------------

let lastT = 0;

function frame(t) {
  const dt = Math.min(0.05, lastT === 0 ? 0.016 : (t - lastT) / 1000);
  lastT = t;

  const inp = input.poll();

  // Start the background music as soon as audio is unlocked (any gesture)
  // if the user has it enabled. Runs every frame; cheap no-op otherwise.
  music.maybeStart();

  // Music toggle: M key, or a click on the HUD music button (top-right).
  // Works on every screen; the draft overlay blocks canvas clicks while
  // a draft is open, so the button is only live outside drafts.
  if (inp.musicPressed) toggleMusic();
  // Language: L key cycles through all 9 languages, anywhere — title,
  // playing, paused, game over. Immediate, no restart.
  if (inp.langPressed) cycleLanguage();
  if (inp.clickPressed && !w.draft && inp.clickX !== null && inp.clickY !== null) {
    const mb = musicButtonRect();
    if (inp.clickX >= mb.x && inp.clickX <= mb.x + mb.w
      && inp.clickY >= mb.y && inp.clickY <= mb.y + mb.h) {
      toggleMusic();
    }
  }

  // Between-wave draft: 1/2/3 keys or a click on a card picks the boon.
  // Nothing else runs while the draft is open.
  if (w.draft) {
    let pick = 0;
    if (inp.draftPressed >= 1 && inp.draftPressed <= 3) pick = inp.draftPressed;
    else if (inp.clickPressed && inp.clickX !== null && inp.clickY !== null) {
      const rects = draftCardRects();
      rects.forEach((r, i) => {
        if (inp.clickX >= r.x && inp.clickX <= r.x + r.w
          && inp.clickY >= r.y && inp.clickY <= r.y + r.h) pick = i + 1;
      });
    }
    if (pick > 0 && w.draft[pick - 1]) {
      audio.unlock();
      api.applyDraft(w.draft[pick - 1]);
    }
  }

  // Title screen: Enter / Space / click starts. Swallow the Space so the
  // same press does not also fire a vent on the first frame of play.
  if (w.screen === 'title' && (inp.startPressed || inp.ventPressed)) {
    inp.ventPressed = false;
    startGame();
  } else if (w.screen === 'gameover' && inp.startPressed) {
    inp.ventPressed = false;
    startGame();
  }

  if (inp.bestiaryPressed) {
    if (w.bestiaryOpen) hideBestiary();
    else if (w.screen !== 'title') showBestiary();
  }
  if (inp.pausePressed && w.screen === 'playing' && !w.bestiaryOpen && !w.draft) {
    w.paused = !w.paused;
    audio.clickSound();
  }

  api.update(dt, inp);
  handleEvents(api.takeEvents());
  // Round 3 — danger speeds the music up: DANGER 112 BPM, CRITICAL 128.
  // Off-run (title / game over) the music is calm again — the danger
  // level goes stale when the run is not playing.
  music.setTempo(w.screen === 'playing'
    ? (w.danger === 2 ? 1.28 : w.danger === 1 ? 1.12 : 1)
    : 1);
  // Round 3 — the goal line + the scrap at stake, printed on the furnace.
  draw(ctx, w, {
    musicOn: music.enabled,
    goalText: nextGoal(meta).short,
    scrapBanked: api.scrapBanked(),
    scrapSecured: w.scrapSecured,
  });

  input.endFrame();
  requestAnimationFrame(frame);
}

showTitle();
applyLanguage();
refreshScrapLine();
refreshDifficultyUI();
refreshShipUI();
refreshGoalLine();

// Test hooks for language verification.
window.__i18n.applyLanguage = applyLanguage;
window.__i18n.cycleLanguage = cycleLanguage;

// Load the pixel-art sprites first (local files, fast), but never wait more
// than 3s: render falls back to procedural shapes for any sprite still
// missing, so the game always starts.
window.__spritesReady = false;
Promise.race([
  loadSprites(),
  new Promise((resolve) => setTimeout(resolve, 3000)),
]).then(() => {
  window.__spritesReady = true;
  requestAnimationFrame(frame);
});
