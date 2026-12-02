// STARFORGE — main.js
// Wiring: game loop, DOM overlays (title / game-over / bestiary), buttons,
// and the bridge between world events and procedural audio. No gameplay
// logic lives here — that is world.js's job.

import { CONFIG, METEOR_TYPES, METEOR_ORDER, POWERUP_TYPES } from './config.js';
import { createWorld } from './world.js';
import { createInput } from './input.js';
import { draw, draftCardRects } from './render.js';
import { AudioSys } from './audio.js';
import { installShots } from './shots.js';
import { freshSeed } from './random.js';
import { loadSprites } from './sprites.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const audio = new AudioSys();
const api = createWorld(freshSeed());
const w = api.state;
const input = createInput(canvas);

// ---- DOM overlays ---------------------------------------------------------

const titleEl = document.getElementById('title-screen');
const gameoverEl = document.getElementById('gameover-screen');
const bestiaryEl = document.getElementById('bestiary-panel');
const bestiaryRowsEl = document.getElementById('bestiary-rows');
const muteBtn = document.getElementById('mute-btn');
const finalStatsEl = document.getElementById('final-stats');
const bestLineEl = document.getElementById('best-line');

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
  finalStatsEl.innerHTML =
    `FINAL SCORE <b>${w.score.toLocaleString('en-US')}</b> &nbsp;·&nbsp; ` +
    `WAVE <b>${w.wave}</b> &nbsp;·&nbsp; BEST COMBO <b>×${w.bestCombo}</b><br>` +
    `METEORITES CAUGHT <b>${w.caughtTotal}</b> &nbsp;·&nbsp; MISSED <b>${w.missedTotal}</b><br>` +
    (isBest ? `★ NEW BEST SCORE! ★` : `BEST SCORE <b>${bestScore.toLocaleString('en-US')}</b>`);
}

function hideOverlays() {
  titleEl.classList.add('hidden');
  gameoverEl.classList.add('hidden');
  bestiaryEl.classList.add('hidden');
  w.bestiaryOpen = false;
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

function startGame() {
  audio.unlock();
  audio.clickSound();
  api.startRun(freshSeed());
  hideOverlays();
}

function toggleMute() {
  audio.unlock();
  const muted = audio.toggleMute();
  muteBtn.textContent = muted ? '🔇 SOUND OFF' : '🔊 SOUND ON';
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
muteBtn.addEventListener('click', toggleMute);
window.addEventListener('keydown', () => audio.unlock(), { once: true });

// ---- screenshot staging -----------------------------------------------------

installShots(api, { showTitle, showGameOver, showBestiary, hideOverlays });

// ---- events -> audio ---------------------------------------------------------

function handleEvents(events) {
  for (const e of events) {
    if (e.type === 'catch') audio.catchSound(e.kind, e.multiplier);
    else if (e.type === 'hit') audio.hitSound();
    else if (e.type === 'vent') audio.ventSound();
    else if (e.type === 'powerup') audio.powerSound();
    else if (e.type === 'waveclear') audio.waveClearSound();
    else if (e.type === 'flarewarning' || e.type === 'flare') audio.flareSound();
    else if (e.type === 'meltdown') audio.meltdownSound();
    else if (e.type === 'bosshit') audio.bossHitSound();
    else if (e.type === 'bossbreak') audio.waveClearSound();
    else if (e.type === 'bosswave') audio.flareSound();
    else if (e.type === 'graze') audio.grazeSound();
    else if (e.type === 'draft') audio.clickSound();
    else if (e.type === 'draftpick') audio.powerSound();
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
  if (inp.mutePressed) toggleMute();

  api.update(dt, inp);
  handleEvents(api.takeEvents());
  draw(ctx, w);

  input.endFrame();
  requestAnimationFrame(frame);
}

showTitle();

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
