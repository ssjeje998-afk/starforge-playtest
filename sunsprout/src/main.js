// SUNSPROUT — main.js
// Wiring: game loop, DOM overlays (title / game-over / almanac), buttons,
// and the bridge between world events and procedural audio. No gameplay
// logic lives here — that is world.js's job.

import { CONFIG, CROPS, CROP_ORDER, PESTS, PEST_ORDER } from './config.js';
import { createWorld, plotStage, seasonFor } from './world.js';
import { createInput } from './input.js';
import { draw, hitTest, plotRect } from './render.js';
import { AudioSys } from './audio.js';
import { installShots } from './shots.js';
import { freshSeed } from './random.js';
import { loadSprites } from './sprites.js';
import {
  t, getLang, setLang, nextLang, loadSavedLang, LANGS,
  cropName, cropDesc, pestName, pestEffect, pestCounter,
  seasonName, weatherName, featName, featDesc,
} from './i18n.js';

// Language first: the saved language (or the browser locale) must load
// BEFORE the world is created, so the first strings are already translated.
loadSavedLang();
window.__i18n = { getLang, setLang: setLanguage, nextLang: cycleLanguage, t, applyLanguage, cycleLanguage };

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const audio = new AudioSys();
const api = createWorld(freshSeed());
const w = api.state;
const input = createInput(canvas);

// ---- DOM overlays ---------------------------------------------------------

const titleEl = document.getElementById('title-screen');
const gameoverEl = document.getElementById('gameover-screen');
const almanacEl = document.getElementById('almanac-panel');
const almanacRowsEl = document.getElementById('almanac-rows');
const muteBtn = document.getElementById('mute-btn');
const finalStatsEl = document.getElementById('final-stats');
const bestLineEl = document.getElementById('best-line');

// Best score, kept in localStorage so it survives reloads (offline, local).
const BEST_KEY = 'sunsprout-best-v1';
let bestScore = 0;
try {
  bestScore = Number(localStorage.getItem(BEST_KEY) || 0) || 0;
} catch (e) {
  bestScore = 0;
}

function refreshBestLine() {
  if (!bestLineEl) return;
  bestLineEl.textContent = bestScore > 0
    ? t('best', { n: bestScore.toLocaleString('en-US') })
    : '';
}

function showTitle() {
  titleEl.classList.remove('hidden');
  gameoverEl.classList.add('hidden');
  almanacEl.classList.add('hidden');
  w.almanacOpen = false;
  refreshBestLine();
}

let gameOverIsBest = false;

function finalStatsHTML(isBest) {
  return (w.won ? t('ov.won') + '<br>' : t('ov.lost') + '<br>') +
    t('ov.earned', { e: w.earned, g: CONFIG.goalCoins, d: w.stats.daysPlayed }) + '<br>' +
    t('ov.stats', { p: w.stats.planted, w: w.stats.watered, h: w.stats.harvested }) + '<br>' +
    (isBest ? t('ov.newBest') : t('ov.best', { b: bestScore }));
}

function showGameOver() {
  gameoverEl.classList.remove('hidden');
  titleEl.classList.add('hidden');
  almanacEl.classList.add('hidden');
  w.almanacOpen = false;
  gameOverIsBest = w.earned > bestScore;
  if (gameOverIsBest) {
    bestScore = w.earned;
    try {
      localStorage.setItem(BEST_KEY, String(bestScore));
    } catch (e) {
      /* storage unavailable (private mode) — the run still counts */
    }
  }
  finalStatsEl.innerHTML = finalStatsHTML(gameOverIsBest);
}

function hideOverlays() {
  titleEl.classList.add('hidden');
  gameoverEl.classList.add('hidden');
  almanacEl.classList.add('hidden');
  w.almanacOpen = false;
}

function almanacRowsHTML() {
  const season = seasonFor(w.day).name.toLowerCase();
  const cropRows = CROP_ORDER.map((id) => {
    const c = CROPS[id];
    const bonus = c.bonus[season] ? t('al.bonus', { s: seasonName(season), m: c.bonus[season] }) : '';
    return `<div class="a-row">
      <span class="a-dot" style="background:${c.color}"></span>
      <span class="a-name" style="color:${c.color}">${cropName(id)}</span>
      <span class="a-effect">${t('al.crop', { d: c.days, w: c.water, p: c.price, v: c.value })}${bonus}<br><span class="a-counter">${cropDesc(id)}</span></span>
      <span class="a-count">${t('al.grown', { n: w.grown[id] || 0 })}</span>
    </div>`;
  }).join('');
  const pestRows = PEST_ORDER.map((id) => {
    const p = PESTS[id];
    return `<div class="a-row">
      <span class="a-dot" style="background:${p.color}"></span>
      <span class="a-name" style="color:${p.color}">${pestName(id)}</span>
      <span class="a-effect">${pestEffect(id)}<br><span class="a-counter">${t('al.counter', { c: pestCounter(id) })}</span></span>
      <span class="a-count">${t('al.dealt', { n: w.squashed[id] || 0 })}</span>
    </div>`;
  }).join('');
  return `<div class="a-head">${t('al.crops')}</div>${cropRows}` +
    `<div class="a-head">${t('al.pests')}</div>${pestRows}`;
}

function showAlmanac() {
  almanacRowsEl.innerHTML = almanacRowsHTML();
  almanacEl.classList.remove('hidden');
  w.almanacOpen = true;
}

function hideAlmanac() {
  almanacEl.classList.add('hidden');
  w.almanacOpen = false;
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
  muteBtn.textContent = muted ? t('ct.muteOff') : t('ct.muteOn');
}

// ---- language ---------------------------------------------------------------
// Every DOM string lives in the i18n dictionary, so switching language is
// a re-render, never a reload. Canvas text reads t() live every frame, so
// it follows the switch on its own; open panels re-render here.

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
  setText('title-tagline', 'ti.tag');
  setText('title-volume', 'ti.vol');
  setHTML('howto', 'ti.howto');
  setText('start-btn', 'ti.start');
  setText('start-hint', 'ti.hint');
  setText('over-title', 'ov.title');
  setText('over-tagline', 'ov.tag');
  setText('restart-btn', 'ov.restart');
  setText('restart-hint', 'ov.hint');
  setText('almanac-title', 'al.title');
  setText('almanac-sub', 'al.sub');
  setText('almanac-close', 'al.close');
  setText('almanac-btn', 'ct.almanac');
  setText('lang-btn', 'ct.lang');
  const keysEl = document.getElementById('keys-line');
  if (keysEl) keysEl.innerHTML = t('k.1') + t('k.2');
  muteBtn.textContent = audio.muted ? t('ct.muteOff') : t('ct.muteOn');
  refreshBestLine();
  if (w.almanacOpen) almanacRowsEl.innerHTML = almanacRowsHTML();
  if (w.screen === 'gameover' && !gameoverEl.classList.contains('hidden')) {
    finalStatsEl.innerHTML = finalStatsHTML(gameOverIsBest);
  }
  optRenderOrders();
  optRenderFeats();
  if (optSummaryOpen) optRenderSummary();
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
  optShowToast(t('to.lang', { n: lang ? lang.native : code }));
  audio.clickSound();
}

// ---- buttons ---------------------------------------------------------------

document.getElementById('start-btn').addEventListener('click', startGame);
document.getElementById('restart-btn').addEventListener('click', startGame);
document.getElementById('almanac-btn').addEventListener('click', () => {
  audio.unlock();
  audio.clickSound();
  if (optSummaryOpen) return; // the day-summary modal owns the screen while up
  if (w.almanacOpen) hideAlmanac();
  else if (w.screen !== 'title') showAlmanac();
});
document.getElementById('almanac-close').addEventListener('click', () => {
  audio.clickSound();
  hideAlmanac();
});
muteBtn.addEventListener('click', toggleMute);
document.getElementById('lang-btn').addEventListener('click', () => {
  audio.unlock();
  cycleLanguage();
});
window.addEventListener('keydown', () => audio.unlock(), { once: true });

// ---- screenshot staging -----------------------------------------------------

installShots(api, { showTitle, showGameOver, showAlmanac, hideOverlays });

// ---- events -> audio + floaters ----------------------------------------------

function plotCenter(plot) {
  const r = plotRect(plot);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

function handleEvents(events) {
  for (const e of events) {
    if (e.type === 'plant') { audio.plantSound(); }
    else if (e.type === 'water') {
      audio.waterSound();
      const c = plotCenter(e.plot);
      w.floaters.push({ x: c.x, y: c.y - 20, text: t('f.moist'), color: '#7cc4ff', t: 0, life: 1 });
    } else if (e.type === 'harvest') {
      audio.harvestSound(e.value);
      const c = plotCenter(e.plot);
      w.floaters.push({ x: c.x, y: c.y - 20, text: t('f.harvest', { v: e.value, c: cropName(e.crop) }), color: '#ffd23c', t: 0, life: 1.2 });
    } else if (e.type === 'squash' || e.type === 'pullweed' || e.type === 'clear') {
      audio.squishSound();
    } else if (e.type === 'compost') { audio.plantSound(); }
    else if (e.type === 'buy') { audio.clickSound(); }
    else if (e.type === 'sell') {
      audio.sellSound();
      w.floaters.push({ x: 480, y: 300, text: t('f.sold', { v: e.value }), color: '#ffd23c', t: 0, life: 1.6 });
    } else if (e.type === 'mature') { audio.matureSound(); }
    else if (e.type === 'wither') { audio.witherSound(); }
    else if (e.type === 'eaten') { audio.witherSound(); }
    else if (e.type === 'dayend') { audio.dayEndSound(); }
    else if (e.type === 'gameover') {
      if (e.won) audio.winSound();
      else audio.gameOverSound();
      showGameOver();
    }
  }
}

// ---- clicks ------------------------------------------------------------------

function applyToolToPlot(plot) {
  const p = w.plots[plot];
  if (p.pest && p.pest !== 'weed') { api.removePest(plot); return; }
  if (w.tool === 'plant') api.plant(plot, w.selectedSeed);
  else if (w.tool === 'water') api.water(plot);
  else if (w.tool === 'harvest') api.harvest(plot);
  else if (w.tool === 'pull') api.pull(plot);
  else if (w.tool === 'compost') api.applyCompost(plot);
}

function handleClick(x, y) {
  if (w.screen !== 'playing' || w.paused || optSummaryOpen) return;
  if (w.almanacOpen) return;
  const hit = hitTest(w, x, y);
  if (!hit) return;
  audio.unlock();
  if (hit.kind === 'tool') {
    w.tool = hit.id;
    audio.clickSound();
  } else if (hit.kind === 'endday') {
    api.endDay();
  } else if (hit.kind === 'seed') {
    w.selectedSeed = hit.id;
    w.tool = 'plant';
    audio.clickSound();
  } else if (hit.kind === 'shop') {
    if (hit.id === 'water') api.buyWater();
    else if (hit.id === 'compost') api.buyCompost();
    else if (hit.id === 'sell') api.sellAll();
  } else if (hit.kind === 'plot') {
    applyToolToPlot(hit.id);
  }
}

// ---- main loop ---------------------------------------------------------------

let lastT = 0;

function frame(now) {
  const dt = Math.min(0.05, lastT === 0 ? 0.016 : (now - lastT) / 1000);
  lastT = now;

  const inp = input.poll();
  w.mouseX = inp.mouseX;
  w.mouseY = inp.mouseY;

  if (w.screen === 'title' && inp.startPressed) {
    inp.startPressed = false;
    startGame();
  } else if (w.screen === 'gameover' && inp.startPressed) {
    inp.startPressed = false;
    startGame();
  }

  if (inp.langPressed) cycleLanguage();
  if (inp.mutePressed) toggleMute();

  // E-KEY FIX (2026-12-02): the day-summary modal used to leave the game
  // listening for E, so the button's own "[E]" hint ended ANOTHER day
  // instead of dismissing the modal — and Esc paused the game behind it.
  // While the modal is up it owns the keyboard: E / Enter / Space / Esc
  // dismiss it, and no game key acts on the garden behind it.
  if (optSummaryOpen) {
    if (inp.endDayPressed || inp.startPressed || inp.dismissPressed || inp.pausePressed) {
      optHideSummary();
    }
  } else {
    if (inp.almanacPressed) {
      if (w.almanacOpen) hideAlmanac();
      else if (w.screen !== 'title') showAlmanac();
    }
    if (inp.pausePressed && w.screen === 'playing' && !w.almanacOpen) {
      w.paused = !w.paused;
      audio.clickSound();
    }

    if (w.screen === 'playing' && !w.paused && !w.almanacOpen) {
      if (inp.seedPressed >= 1 && inp.seedPressed <= 6) {
        w.selectedSeed = CROP_ORDER[inp.seedPressed - 1];
        w.tool = 'plant';
      }
      if (inp.waterPressed) w.tool = 'water';
      if (inp.harvestPressed) w.tool = 'harvest';
      if (inp.pullPressed) w.tool = 'pull';
      if (inp.compostPressed) w.tool = 'compost';
      if (inp.endDayPressed) api.endDay();
      if (inp.clickPressed && inp.clickX !== null && inp.clickY !== null) {
        handleClick(inp.clickX, inp.clickY);
      }
    }
  }

  api.update(dt, inp);
  handleEvents(api.takeEvents());
  draw(ctx, w);

  input.endFrame();
  requestAnimationFrame(frame);
}

// ---- debug bridge for real-play screenshots -----------------------------------
// Playwright drives the real game through this: plot/tool rectangles in
// canvas space, and a read-only snapshot of the state.

window.__debug = {
  plotRects() {
    const out = [];
    for (let i = 0; i < 24; i++) out.push(plotRect(i));
    return out;
  },
  state() {
    return {
      screen: w.screen, day: w.day, tank: w.tank, coins: w.coins,
      earned: w.earned, energy: w.energy, tool: w.tool,
      selectedSeed: w.selectedSeed, weather: w.weather[w.day - 1],
      plots: w.plots.map((p) => ({
        crop: p.crop, stage: plotStage(p), mature: p.mature,
        moisture: Math.round(p.moisture), pest: p.pest, dead: p.dead,
        goneToSeed: p.goneToSeed,
      })),
      seeds: { ...w.seeds },
      harvest: { ...w.harvest },
    };
  },
};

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

// ---- SUNSPROUT optimisation round (2026-12-02) ---------------------------
// Village orders, gardener feats and the day summary. Everything below is
// new code wired in by wrapping the world's verbs — the game above is
// untouched. The panels are plain DOM beside the canvas, so they show in
// every screenshot without touching the canvas layout.
import { initOrders, refreshOrdersForDay, canFulfilOrder, fulfilOrder } from './orders.js';
import { FEATS, createFeatTracker } from './feats.js';

const optFeatTracker = createFeatTracker();
const optCtx = { lastSell: 0 };
let optPanelsShown = false;
let optSummaryTimer = null;
let optSummaryOpen = false; // the day-summary modal owns the keyboard while up (E-key fix)
let optLastSummary = null; // { before, after, weatherToday } — re-rendered on language switch

function optCountWhere(pred) {
  let n = 0;
  for (const p of w.plots) if (pred(p)) n += 1;
  return n;
}
const optCountMature = () => optCountWhere((p) => p.crop && p.mature && !p.dead && !p.goneToSeed);
const optCountPests = () => optCountWhere((p) => !!p.pest);
const optCountWilted = () => optCountWhere((p) => p.dead || p.goneToSeed);

// ---- DOM: side panels, toasts, summary modal ------------------------------
const optStyle = document.createElement('style');
optStyle.textContent = [
  '#opt-orders, #opt-feats { position: fixed; top: 50%; transform: translateY(-50%); width: 146px;',
  '  background: #f5ead2; color: #3a2a18; border: 2px solid #8a5a2e; border-radius: 12px;',
  '  box-shadow: 0 0 18px rgba(255,176,60,0.25); padding: 10px 11px; z-index: 20;',
  '  font-family: "Courier New", ui-monospace, monospace; font-size: 12px; line-height: 1.5; }',
  '#opt-orders { left: 6px; } #opt-feats { right: 6px; }',
  '.opt-head { font-weight: bold; font-size: 13px; color: #2f7d32; letter-spacing: 0.04em; }',
  '.opt-sub { color: #6b5a3a; font-size: 11px; line-height: 1.45; margin: 3px 0 7px; }',
  '.opt-order { border-top: 1px solid rgba(58,42,24,0.2); padding: 6px 0 5px; }',
  '.opt-order .opt-crop { font-weight: bold; }',
  '.opt-order .opt-pay { color: #8a5a2e; }',
  '.opt-fulfil { font-family: inherit; font-size: 11px; font-weight: bold; color: #fff; background: #2f7d32;',
  '  border: none; border-radius: 6px; padding: 3px 10px; cursor: pointer; margin-top: 3px; }',
  '.opt-fulfil:disabled { background: #9a8a6a; cursor: default; }',
  '.opt-fulfil.done { background: #d9a400; color: #1a0a00; }',
  '.opt-foot { border-top: 1px solid rgba(58,42,24,0.2); margin-top: 6px; padding-top: 6px; color: #8a5a2e; font-size: 11px; }',
  '.opt-feat { border-top: 1px solid rgba(58,42,24,0.15); padding: 4px 0; }',
  '.opt-feat.locked { color: #9a8a6a; } .opt-feat.unlocked { color: #3a2a18; font-weight: bold; }',
  '.opt-feat .opt-rew { color: #d9a400; }',
  '#opt-toasts { position: fixed; top: 12px; left: 50%; transform: translateX(-50%); z-index: 30;',
  '  display: flex; flex-direction: column; gap: 6px; align-items: center; pointer-events: none; }',
  '.opt-toast { background: #2f7d32; color: #fff; font-family: "Courier New", ui-monospace, monospace;',
  '  font-size: 13px; font-weight: bold; padding: 8px 18px; border-radius: 20px;',
  '  box-shadow: 0 0 16px rgba(126,217,87,0.6); }',
  '#opt-summary { position: fixed; inset: 0; z-index: 40; display: flex; align-items: center; justify-content: center;',
  '  background: rgba(42,31,16,0.72); font-family: "Courier New", ui-monospace, monospace; }',
  '#opt-summary.hidden { display: none; }',
  '.opt-card { width: min(520px, 92vw); background: #f5ead2; color: #3a2a18; border: 2px solid #8a5a2e;',
  '  border-radius: 12px; box-shadow: 0 0 30px rgba(255,176,60,0.35); padding: 20px 26px; text-align: center; }',
  '.opt-card h2 { color: #2f7d32; font-size: 22px; letter-spacing: 0.06em; }',
  '.opt-card .opt-lines { margin-top: 12px; font-size: 14px; line-height: 2; text-align: left; }',
  '.opt-card .opt-lines b { color: #8a5a2e; }',
  '.opt-continue { margin-top: 16px; font-family: inherit; font-size: 16px; font-weight: bold; color: #fff;',
  '  background: #2f7d32; border: none; border-radius: 8px; padding: 10px 30px; cursor: pointer; }',
  '.opt-hint { margin-top: 12px; font-size: 12px; color: #6b5a3a; line-height: 1.5; }',
  '@media (max-width: 1180px) { #opt-orders, #opt-feats { display: none !important; } }',
].join('\n');
document.head.appendChild(optStyle);

const optOrdersEl = document.createElement('div');
optOrdersEl.id = 'opt-orders';
optOrdersEl.style.display = 'none';
document.body.appendChild(optOrdersEl);

const optFeatsEl = document.createElement('div');
optFeatsEl.id = 'opt-feats';
optFeatsEl.style.display = 'none';
document.body.appendChild(optFeatsEl);

const optToastsEl = document.createElement('div');
optToastsEl.id = 'opt-toasts';
document.body.appendChild(optToastsEl);

const optSummaryEl = document.createElement('div');
optSummaryEl.id = 'opt-summary';
optSummaryEl.classList.add('hidden');
optSummaryEl.innerHTML = '<div class="opt-card"><h2 id="opt-sum-title"></h2><div class="opt-lines" id="opt-sum-lines"></div>'
  + '<div class="opt-hint" id="opt-sum-hint"></div>'
  + '<button class="opt-continue" id="opt-sum-close">CONTINUE → [E]</button></div>';
document.body.appendChild(optSummaryEl);
document.getElementById('opt-sum-close').addEventListener('click', () => optHideSummary());
optSummaryEl.addEventListener('click', (e) => { if (e.target === optSummaryEl) optHideSummary(); });

optOrdersEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-order]');
  if (!btn || btn.disabled) return;
  audio.unlock();
  const paid = fulfilOrder(w, Number(btn.dataset.order));
  if (paid > 0) {
    audio.sellSound();
    w.floaters.push({ x: 480, y: 300, text: t('f.order', { v: paid }), color: '#ffd23c', t: 0, life: 1.6 });
    optRenderOrders();
    optCheckFeats();
  }
});

function optRenderOrders() {
  const board = w.orders;
  let html = `<div class="opt-head">${t('or.head')}</div>`
    + `<div class="opt-sub">${t('or.sub')}</div>`;
  if (!board) {
    html += `<div class="opt-order">${t('or.empty')}</div>`;
  } else {
    board.forEach((o, i) => {
      const c = CROPS[o.crop];
      const ok = canFulfilOrder(w, o);
      const btn = o.done
        ? `<button class="opt-fulfil done" disabled>${t('or.done')}</button>`
        : `<button class="opt-fulfil" data-order="${i}" ${ok ? '' : 'disabled'}>${t('or.fulfil')}</button>`;
      const have = w.harvest[o.crop] || 0;
      html += `<div class="opt-order"><span class="opt-crop" style="color:${c.color}">${o.qty}× ${cropName(o.crop)}</span>`
        + `<br><span class="opt-pay">${t('or.pay', { p: o.payout, h: have, q: o.qty })}</span><br>${btn}</div>`;
    });
    html += `<div class="opt-foot">${t('or.foot', { n: w.ordersDone || 0, c: w.ordersEarned || 0 })}</div>`;
  }
  optOrdersEl.innerHTML = html;
}

function optRenderFeats() {
  let html = `<div class="opt-head">${t('fe.head')}</div>`
    + `<div class="opt-sub">${t('fe.sub')}</div>`;
  for (const f of FEATS) {
    const got = !!optFeatTracker.unlocked[f.id];
    html += `<div class="opt-feat ${got ? 'unlocked' : 'locked'}">${got ? '★' : '○'} ${featName(f.id)} `
      + `<span class="opt-rew">+${f.reward}c</span><br><span style="font-weight:normal;font-size:11px">${featDesc(f.id)}</span></div>`;
  }
  optFeatsEl.innerHTML = html;
}

function optShowToast(text) {
  const el = document.createElement('div');
  el.className = 'opt-toast';
  el.textContent = text;
  optToastsEl.appendChild(el);
  setTimeout(() => { el.remove(); }, 3200);
}

function optCheckFeats() {
  const fresh = optFeatTracker.check(w, optCtx);
  for (const f of fresh) {
    audio.matureSound();
    optShowToast(t('to.feat', { n: featName(f.id), r: f.reward }));
  }
  if (fresh.length > 0) optRenderFeats();
}

function optHideSummary() {
  optSummaryEl.classList.add('hidden');
  optSummaryOpen = false;
  if (optSummaryTimer) { clearTimeout(optSummaryTimer); optSummaryTimer = null; }
}

// The modal says, in the player's language, that the DAY is over (not the
// game), what happened overnight, and exactly how to continue — a big
// button, a plain-language hint, and E / Enter / Space / Esc / click.
function optRenderSummary() {
  if (!optLastSummary) return;
  const { before, after, weatherToday } = optLastSummary;
  const ripened = Math.max(0, after.mature - before.mature);
  const pestsIn = Math.max(0, after.pests - before.pests);
  const wilted = Math.max(0, after.wilted - before.wilted);
  const season = seasonFor(before.day);
  const weatherLine = weatherToday === 'rain' ? t('su.rain')
    : weatherToday === 'heatwave' ? t('su.heat')
    : t('b.sub', { w: weatherName(weatherToday) });
  document.getElementById('opt-sum-title').textContent =
    t('su.title', { d: before.day, s: seasonName(season.name).toUpperCase() });
  document.getElementById('opt-sum-lines').innerHTML =
    `<div>${weatherLine}</div>`
    + `<div>${t('su.ripe', { r: ripened, p: pestsIn, w: wilted })}</div>`
    + `<div>${t('su.tank', { a: before.tank, b: after.tank })}</div>`
    + `<div>${t('su.orders', { d: after.day })}</div>`;
  document.getElementById('opt-sum-close').textContent = t('su.go', { d: after.day });
  document.getElementById('opt-sum-hint').textContent = t('su.hint');
}

function optShowSummary(before, after, weatherToday) {
  optLastSummary = { before, after, weatherToday };
  optRenderSummary();
  optSummaryEl.classList.remove('hidden');
  optSummaryOpen = true;
  if (optSummaryTimer) clearTimeout(optSummaryTimer);
  optSummaryTimer = setTimeout(optHideSummary, 8000);
}

// ---- wrappers: run the new systems around the world's own verbs -----------
const optOrigStartRun = api.startRun;
api.startRun = function (seedArg) {
  optOrigStartRun(seedArg);
  initOrders(w);
  optFeatTracker.reset();
  optCtx.lastSell = 0;
  optHideSummary();
  optRenderOrders();
  optRenderFeats();
};

const optOrigEndDay = api.endDay;
api.endDay = function () {
  if (w.screen !== 'playing' || w.over) return;
  const before = { day: w.day, tank: Math.floor(w.tank), mature: optCountMature(), pests: optCountPests(), wilted: optCountWilted() };
  const weatherToday = w.weather[w.day - 1];
  optOrigEndDay();
  if (w.over) { optRenderOrders(); return; }
  const after = { day: w.day, tank: Math.floor(w.tank), mature: optCountMature(), pests: optCountPests(), wilted: optCountWilted() };
  refreshOrdersForDay(w);
  optRenderOrders();
  optCheckFeats();
  optShowSummary(before, after, weatherToday);
};

const optOrigTakeEvents = api.takeEvents;
api.takeEvents = function () {
  const evs = optOrigTakeEvents();
  let touched = false;
  for (const e of evs) {
    if (e.type === 'sell') { optCtx.lastSell = e.value; touched = true; }
    if (e.type === 'harvest') touched = true;
  }
  if (touched) optRenderOrders();
  optCheckFeats();
  const wantPanels = w.screen === 'playing';
  if (wantPanels !== optPanelsShown) {
    optPanelsShown = wantPanels;
    optOrdersEl.style.display = wantPanels ? 'block' : 'none';
    optFeatsEl.style.display = wantPanels ? 'block' : 'none';
  }
  return evs;
};

// ---- almanac: append the feats list under the crop and pest rows -----------
const optAlmanacObserver = new MutationObserver(() => {
  const rows = document.getElementById('almanac-rows');
  if (!rows || rows.querySelector('.opt-feats-block')) return;
  const block = document.createElement('div');
  block.className = 'opt-feats-block';
  let html = `<div class="a-head">${t('al.feats')}</div>`;
  for (const f of FEATS) {
    const got = !!optFeatTracker.unlocked[f.id];
    html += `<div class="a-row"><span class="a-dot" style="background:${got ? '#d9a400' : '#9a8a6a'}"></span>`
      + `<span class="a-name">${got ? '★' : '○'} ${featName(f.id)}</span>`
      + `<span class="a-effect">${featDesc(f.id)}</span>`
      + `<span class="a-count">+${f.reward}c</span></div>`;
  }
  block.innerHTML = html;
  rows.appendChild(block);
});
optAlmanacObserver.observe(document.getElementById('almanac-rows'), { childList: true });

// ---- title screen: the volume line is set by applyLanguage ('ti.vol') ----

// ---- screenshot staging: a finale that ends the day under the summary ------
window.__shots.finale = function () {
  hideOverlays();
  api.startRun(20261202);
  const dayOne = [[4, 'radish'], [5, 'radish'], [6, 'radish'], [8, 'lettuce'], [9, 'carrot'], [12, 'tomato'], [13, 'tomato'], [16, 'sunflower'], [20, 'pumpkin']];
  for (const [plot, crop] of dayOne) api.plant(plot, crop);
  api.water(20);
  api.water(13);
  api.endDay();
  api.water(4);
  api.water(5);
  api.water(6);
  api.water(8);
  api.water(9);
  api.plant(10, 'lettuce');
  api.plant(17, 'sunflower');
  api.endDay();
  api.harvest(4);
  api.harvest(5);
  api.harvest(6);
  api.sellAll();
  w.tool = 'harvest';
  api.endDay();
  return 'finale';
};

// ---- debug bridge for the optimisation round --------------------------------
window.__opt = {
  orders() { return (w.orders || []).map((o) => ({ crop: o.crop, qty: o.qty, payout: o.payout, done: o.done })); },
  feats() { return FEATS.map((f) => ({ id: f.id, name: f.name, unlocked: !!optFeatTracker.unlocked[f.id] })); },
  summaryVisible() { return !optSummaryEl.classList.contains('hidden'); },
  summaryOpen() { return optSummaryOpen; },
  lang() { return getLang(); },
};

optRenderOrders();
optRenderFeats();

// First paint in the player's language (saved choice, else browser locale).
applyLanguage();

// ---- optimisation round, second staged scene --------------------------------
// finale2: four radishes fill the village's radish order on day 3, so the
// screenshot run can fulfil a real order with a real button click before
// ending the day under the summary modal.
window.__shots.finale2 = function () {
  hideOverlays();
  api.startRun(20261202);
  const firstDay = [[4, 'radish'], [5, 'radish'], [6, 'radish'], [7, 'radish'], [8, 'lettuce'], [9, 'lettuce'], [12, 'carrot'], [13, 'tomato'], [16, 'sunflower'], [20, 'pumpkin']];
  for (const [plot, crop] of firstDay) api.plant(plot, crop);
  api.water(20);
  api.water(13);
  api.endDay();
  for (const plot of [4, 5, 6, 7, 8]) api.water(plot);
  api.plant(10, 'lettuce');
  api.plant(17, 'sunflower');
  api.endDay();
  api.harvest(4);
  api.harvest(5);
  api.harvest(6);
  api.harvest(7);
  w.tool = 'harvest';
  return 'finale2';
};
