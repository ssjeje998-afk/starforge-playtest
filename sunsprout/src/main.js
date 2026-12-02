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
    ? `BEST HARVEST ${bestScore.toLocaleString('en-US')}c`
    : '';
}

function showTitle() {
  titleEl.classList.remove('hidden');
  gameoverEl.classList.add('hidden');
  almanacEl.classList.add('hidden');
  w.almanacOpen = false;
  refreshBestLine();
}

function showGameOver() {
  gameoverEl.classList.remove('hidden');
  titleEl.classList.add('hidden');
  almanacEl.classList.add('hidden');
  w.almanacOpen = false;
  const isBest = w.earned > bestScore;
  if (isBest) {
    bestScore = w.earned;
    try {
      localStorage.setItem(BEST_KEY, String(bestScore));
    } catch (e) {
      /* storage unavailable (private mode) — the run still counts */
    }
  }
  finalStatsEl.innerHTML =
    (w.won
      ? `★ THE GARDEN PAID OFF — GOAL REACHED! ★<br>`
      : `The season ended short of the goal.<br>`) +
    `COINS EARNED <b>${w.earned}c</b> / ${CONFIG.goalCoins}c &nbsp;·&nbsp; ` +
    `DAYS <b>${w.stats.daysPlayed}</b><br>` +
    `PLANTED <b>${w.stats.planted}</b> &nbsp;·&nbsp; WATERED <b>${w.stats.watered}</b> &nbsp;·&nbsp; ` +
    `HARVESTED <b>${w.stats.harvested}</b><br>` +
    (isBest ? `★ NEW BEST HARVEST! ★` : `BEST HARVEST <b>${bestScore}c</b>`);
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
    const bonus = c.bonus[season] ? ` · ${season} ×${c.bonus[season]}` : '';
    const bee = id === 'sunflower' ? ' · bees +25% to neighbours' : '';
    return `<div class="a-row">
      <span class="a-dot" style="background:${c.color}"></span>
      <span class="a-name" style="color:${c.color}">${c.name}</span>
      <span class="a-effect">${c.days}d · ${c.water}L/day · seed ${c.price}c · sells ${c.value}c${bonus}${bee}<br><span class="a-counter">${c.desc}</span></span>
      <span class="a-count">grown: <b>${w.grown[id] || 0}</b></span>
    </div>`;
  }).join('');
  const pestRows = PEST_ORDER.map((id) => {
    const p = PESTS[id];
    return `<div class="a-row">
      <span class="a-dot" style="background:${p.color}"></span>
      <span class="a-name" style="color:${p.color}">${p.name}</span>
      <span class="a-effect">${p.effect}<br><span class="a-counter">Counter: ${p.counter}</span></span>
      <span class="a-count">dealt with: <b>${w.squashed[id] || 0}</b></span>
    </div>`;
  }).join('');
  return `<div class="a-head">🌱 CROPS — days to grow · water per day · seed cost · sale price</div>${cropRows}` +
    `<div class="a-head">🐛 PESTS — what they do, and how to stop them</div>${pestRows}`;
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
  muteBtn.textContent = muted ? '🔇 SOUND OFF' : '🔊 SOUND ON';
}

// ---- buttons ---------------------------------------------------------------

document.getElementById('start-btn').addEventListener('click', startGame);
document.getElementById('restart-btn').addEventListener('click', startGame);
document.getElementById('almanac-btn').addEventListener('click', () => {
  audio.unlock();
  audio.clickSound();
  if (w.almanacOpen) hideAlmanac();
  else if (w.screen !== 'title') showAlmanac();
});
document.getElementById('almanac-close').addEventListener('click', () => {
  audio.clickSound();
  hideAlmanac();
});
muteBtn.addEventListener('click', toggleMute);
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
      w.floaters.push({ x: c.x, y: c.y - 20, text: '+moisture', color: '#7cc4ff', t: 0, life: 1 });
    } else if (e.type === 'harvest') {
      audio.harvestSound(e.value);
      const c = plotCenter(e.plot);
      w.floaters.push({ x: c.x, y: c.y - 20, text: `+${e.value}c ${CROPS[e.crop].name}`, color: '#ffd23c', t: 0, life: 1.2 });
    } else if (e.type === 'squash' || e.type === 'pullweed' || e.type === 'clear') {
      audio.squishSound();
    } else if (e.type === 'compost') { audio.plantSound(); }
    else if (e.type === 'buy') { audio.clickSound(); }
    else if (e.type === 'sell') {
      audio.sellSound();
      w.floaters.push({ x: 480, y: 300, text: `SOLD +${e.value}c`, color: '#ffd23c', t: 0, life: 1.6 });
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
  if (w.screen !== 'playing' || w.paused) return;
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

function frame(t) {
  const dt = Math.min(0.05, lastT === 0 ? 0.016 : (t - lastT) / 1000);
  lastT = t;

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

  if (inp.almanacPressed) {
    if (w.almanacOpen) hideAlmanac();
    else if (w.screen !== 'title') showAlmanac();
  }
  if (inp.pausePressed && w.screen === 'playing' && !w.almanacOpen) {
    w.paused = !w.paused;
    audio.clickSound();
  }
  if (inp.mutePressed) toggleMute();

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
    w.floaters.push({ x: 480, y: 300, text: `ORDER +${paid}c`, color: '#ffd23c', t: 0, life: 1.6 });
    optRenderOrders();
    optCheckFeats();
  }
});

function optRenderOrders() {
  const board = w.orders;
  let html = '<div class="opt-head">📋 VILLAGE ORDERS</div>'
    + '<div class="opt-sub">The village pays a premium — fulfil from your harvest basket.</div>';
  if (!board) {
    html += '<div class="opt-order">Orders appear once you start planting.</div>';
  } else {
    board.forEach((o, i) => {
      const c = CROPS[o.crop];
      const ok = canFulfilOrder(w, o);
      const btn = o.done
        ? '<button class="opt-fulfil done" disabled>✓ DONE</button>'
        : `<button class="opt-fulfil" data-order="${i}" ${ok ? '' : 'disabled'}>FULFIL</button>`;
      const have = w.harvest[o.crop] || 0;
      html += `<div class="opt-order"><span class="opt-crop" style="color:${c.color}">${o.qty}× ${c.name}</span>`
        + `<br><span class="opt-pay">${o.payout}c · have ${have}/${o.qty}</span><br>${btn}</div>`;
    });
    html += `<div class="opt-foot">Fulfilled: <b>${w.ordersDone || 0}</b> · earned <b>${w.ordersEarned || 0}c</b></div>`;
  }
  optOrdersEl.innerHTML = html;
}

function optRenderFeats() {
  let html = '<div class="opt-head">🏆 GARDENER FEATS</div>'
    + '<div class="opt-sub">Milestones pay coins the moment you earn them.</div>';
  for (const f of FEATS) {
    const got = !!optFeatTracker.unlocked[f.id];
    html += `<div class="opt-feat ${got ? 'unlocked' : 'locked'}">${got ? '★' : '○'} ${f.name} `
      + `<span class="opt-rew">+${f.reward}c</span><br><span style="font-weight:normal;font-size:11px">${f.desc}</span></div>`;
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
    optShowToast(`🏆 FEAT: ${f.name} +${f.reward}c`);
  }
  if (fresh.length > 0) optRenderFeats();
}

function optHideSummary() {
  optSummaryEl.classList.add('hidden');
  if (optSummaryTimer) { clearTimeout(optSummaryTimer); optSummaryTimer = null; }
}

function optShowSummary(before, after, weatherToday) {
  const ripened = Math.max(0, after.mature - before.mature);
  const pestsIn = Math.max(0, after.pests - before.pests);
  const wilted = Math.max(0, after.wilted - before.wilted);
  const season = seasonFor(before.day);
  const weatherLine = weatherToday === 'rain'
    ? '🌧 Rain — the tank drank +40L and every plot drank.'
    : weatherToday === 'heatwave'
      ? '♨ Heatwave — the crops drank double water today.'
      : `A ${weatherToday} day in the garden.`;
  document.getElementById('opt-sum-title').textContent = `🌙 DAY ${before.day} DONE — ${season.name.toUpperCase()}`;
  document.getElementById('opt-sum-lines').innerHTML =
    `<div>${weatherLine}</div>`
    + `<div>🌱 Crops ripened overnight: <b>${ripened}</b> &nbsp;·&nbsp; 🐛 New pests: <b>${pestsIn}</b> &nbsp;·&nbsp; 🥀 Wilted: <b>${wilted}</b></div>`
    + `<div>💧 Tank: <b>${before.tank}L → ${after.tank}L</b> &nbsp;·&nbsp; Energy restored: <b>12</b></div>`
    + `<div>📋 Fresh village orders are posted for Day ${after.day}.</div>`;
  optSummaryEl.classList.remove('hidden');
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
  let html = '<div class="a-head">🏆 FEATS — milestones that pay coins</div>';
  for (const f of FEATS) {
    const got = !!optFeatTracker.unlocked[f.id];
    html += `<div class="a-row"><span class="a-dot" style="background:${got ? '#d9a400' : '#9a8a6a'}"></span>`
      + `<span class="a-name">${got ? '★' : '○'} ${f.name}</span>`
      + `<span class="a-effect">${f.desc}</span>`
      + `<span class="a-count">+${f.reward}c</span></div>`;
  }
  block.innerHTML = html;
  rows.appendChild(block);
});
optAlmanacObserver.observe(document.getElementById('almanac-rows'), { childList: true });

// ---- title screen: name the new systems ------------------------------------
const optVolumeLine = document.querySelector('.volume');
if (optVolumeLine) optVolumeLine.textContent = '6 crops · 3 seasons · village orders · feats · 24 plots · 30 days to earn 600c';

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
};

optRenderOrders();
optRenderFeats();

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
