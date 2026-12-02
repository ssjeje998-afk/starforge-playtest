// STARFORGE — main.js
// Wiring: game loop, DOM overlays (title / game-over / bestiary), buttons,
// and the bridge between world events and procedural audio. No gameplay
// logic lives here — that is world.js's job.

import { CONFIG, DIFFICULTY, METEOR_TYPES, METEOR_ORDER, POWERUP_TYPES } from './config.js';
import { createWorld } from './world.js';
import { createInput } from './input.js';
import { draw, draftCardRects, musicButtonRect } from './render.js';
import { AudioSys } from './audio.js';
import { MusicSys } from './music.js';
import { installShots } from './shots.js';
import { freshSeed } from './random.js';
import { loadSprites } from './sprites.js';
import {
  loadMeta, saveMeta, UPGRADES, UPGRADE_ORDER, UPGRADE_MAX_LEVEL, ACHIEVEMENTS, ACHIEVEMENT_ORDER,
  scrapForRun, buyUpgrade, upgradeCost, checkAchievements,
} from './meta.js';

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
      showToast(`🏆 ACHIEVEMENT UNLOCKED: <b>${def.name}</b> — +${def.reward} scrap!`);
      audio.waveClearSound();
    }
  }
  return unlocked;
}

function refreshScrapLine() {
  if (!scrapLineEl) return;
  scrapLineEl.textContent = meta.scrap > 0
    ? `🔧 SCRAP ${meta.scrap.toLocaleString('en-US')} — spend it in the FORGE`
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
    ? `BEST SCORE ${bestScore.toLocaleString('en-US')}`
    : '';
}

function showTitle() {
  titleEl.classList.remove('hidden');
  gameoverEl.classList.add('hidden');
  bestiaryEl.classList.add('hidden');
  refreshBestLine();
  refreshScrapLine();
  refreshDifficultyUI();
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
  // Scrap payout for the finished run (cross-run currency).
  const earned = scrapForRun({ score: w.score, wave: w.wave, bossesBroken: w.bossesBroken });
  meta.scrap += earned;
  feedAchievements({ type: 'gameover', score: w.score, wave: w.wave });
  saveMeta(meta);
  refreshScrapLine();
  finalStatsEl.innerHTML =
    `FINAL SCORE <b>${w.score.toLocaleString('en-US')}</b> &nbsp;·&nbsp; ` +
    `WAVE <b>${w.wave}</b> &nbsp;·&nbsp; BEST COMBO <b>×${w.bestCombo}</b><br>` +
    `METEORITES CAUGHT <b>${w.caughtTotal}</b> &nbsp;·&nbsp; MISSED <b>${w.missedTotal}</b> &nbsp;·&nbsp; BOSSES BROKEN <b>${w.bossesBroken}</b><br>` +
    `🔧 SCRAP EARNED <b>+${earned}</b> &nbsp;·&nbsp; TOTAL SCRAP <b>${meta.scrap.toLocaleString('en-US')}</b><br>` +
    (isBest ? `★ NEW BEST SCORE! ★` : `BEST SCORE <b>${bestScore.toLocaleString('en-US')}</b>`);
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
  return METEOR_ORDER.map((id) => {
    const t = METEOR_TYPES[id];
    const n = w.bestiary[id] || 0;
    return `<div class="b-row">
      <span class="b-dot" style="background:${t.color};box-shadow:0 0 12px ${t.glow}"></span>
      <span class="b-name" style="color:${t.color}">${t.name}</span>
      <span class="b-effect">${t.effect}</span>
      <span class="b-counter">${t.counter}</span>
      <span class="b-count">caught: <b>${n}</b></span>
    </div>`;
  }).join('') +
  `<div class="b-foot">Power-ups caught — ` +
  Object.keys(POWERUP_TYPES).map((id) => `${POWERUP_TYPES[id].name}: <b>${w.powerupsCaught[id] || 0}</b>`).join(' · ') +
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
    const def = UPGRADES[id];
    const lvl = meta.upgrades[id];
    const maxed = lvl >= UPGRADE_MAX_LEVEL;
    const cost = maxed ? null : upgradeCost(meta, id);
    const afford = cost !== null && meta.scrap >= cost;
    const pip = '●'.repeat(lvl) + '○'.repeat(UPGRADE_MAX_LEVEL - lvl);
    const btn = maxed
      ? `<span class="forge-max">MAXED ✓</span>`
      : `<button class="forge-buy" data-upgrade="${id}" ${afford ? '' : 'disabled'}>${cost} scrap</button>`;
    return `<div class="forge-row">
      <div class="forge-info">
        <div class="forge-name">${def.name} <span class="forge-pips">${pip}</span></div>
        <div class="forge-desc">${def.blurb}</div>
      </div>${btn}</div>`;
  }).join('');
}

function renderForge() {
  forgeScrapEl.innerHTML = `🔧 SCRAP <b>${meta.scrap.toLocaleString('en-US')}</b> — earn scrap every run (1 per 100 points + bosses + waves)`;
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
    showToast(`🔧 FORGE: <b>${UPGRADES[btn.dataset.upgrade].name}</b> upgraded to level ${meta.upgrades[btn.dataset.upgrade]}!`);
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
        <div class="ach-name">${def.name} <span class="ach-reward">+${def.reward} scrap</span></div>
        <div class="ach-desc">${def.blurb}</div>${progTxt}
      </div></div>`;
  }).join('');
}

function renderAchievements() {
  const done = ACHIEVEMENT_ORDER.filter((id) => meta.achievements[id]).length;
  achRowsEl.innerHTML = `<div class="ach-count">Unlocked ${done} of ${ACHIEVEMENT_ORDER.length} — each one pays scrap.</div>` + achievementsRowsHTML();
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
  muteBtn.textContent = muted ? '🔇 SFX OFF' : '🔊 SFX ON';
}

/** The music toggle: background music only, sound effects are untouched.
    Works on every screen (title, playing, game over). */
function refreshMusicBtn() {
  if (!musicBtn) return;
  musicBtn.textContent = music.enabled ? '🎵 MUSIC ON' : '🔇 MUSIC OFF';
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
muteBtn.addEventListener('click', toggleMute);
musicBtn.addEventListener('click', toggleMusic);
window.addEventListener('keydown', () => audio.unlock(), { once: true });

// ---- screenshot staging -----------------------------------------------------

installShots(api, { showTitle, showGameOver, showBestiary, showForge, hideOverlays });

// ---- events -> audio ---------------------------------------------------------

function handleEvents(events) {
  for (const e of events) {
    if (e.type === 'catch') {
      audio.catchSound(e.kind, e.multiplier);
      feedAchievements({ type: 'catch', kind: e.kind, score: w.score });
    } else if (e.type === 'hit') audio.hitSound();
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
  draw(ctx, w, { musicOn: music.enabled });

  input.endFrame();
  requestAnimationFrame(frame);
}

showTitle();
refreshScrapLine();
refreshDifficultyUI();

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
