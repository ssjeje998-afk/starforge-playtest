// SUNSPROUT — render.js
// Everything the player sees: sky, sun, scarecrow, the six hero beds, the
// tank tower, the season calendar, the inventories, the shop and the tool
// bar. Draws only from world state; the clickable rectangles are exported
// so main.js can turn a mouse click into the same verb the keyboard sends.

import { CONFIG, CROPS, CROP_ORDER, SEASONS, WEATHER } from './config.js';
import { t, cropName, seasonName, weatherName } from './i18n.js';
import { plotStage, seasonFor } from './world.js';
import { sprites, spriteReady } from './sprites.js';

const W = CONFIG.canvasW;
const H = CONFIG.canvasH;

// ---- layout (canvas pixels) -----------------------------------------------
// Top bar: 0..46. Garden: x 16..700, y 56..556. Right panel: x 716..944.
// Tool bar: y 566..632.
const GARDEN = { x: 16, y: 56, w: 684, h: 430 }; // beds 56..486, grass strip 486..556
const PANEL = { x: 716, y: 56, w: 228 };
const TOOLBAR = { y: 566, h: 66 };
const BED_GAP = 12;
const BED_COLS = 3;
const BED_ROWS = 2;

export function bedRect(bed) {
  const bw = (GARDEN.w - BED_GAP * (BED_COLS - 1)) / BED_COLS;
  const bh = (GARDEN.h - BED_GAP * (BED_ROWS - 1)) / BED_ROWS;
  const col = bed % BED_COLS;
  const row = Math.floor(bed / BED_COLS);
  return {
    x: GARDEN.x + col * (bw + BED_GAP),
    y: GARDEN.y + row * (bh + BED_GAP),
    w: bw, h: bh,
  };
}

/** Plot rect: 2x2 plots inside each bed. */
export function plotRect(i) {
  const bed = Math.floor(i / 4);
  const inBed = i % 4;
  const b = bedRect(bed);
  const pad = 10;
  const gap = 6;
  const pw = (b.w - pad * 2 - gap) / 2;
  const ph = (b.h - pad * 2 - gap - 18) / 2; // 18px for the bed label strip
  const col = inBed % 2;
  const row = Math.floor(inBed / 2);
  return {
    x: b.x + pad + col * (pw + gap),
    y: b.y + pad + 18 + row * (ph + gap),
    w: pw, h: ph,
  };
}

export function plotAt(x, y) {
  for (let i = 0; i < 24; i++) {
    const r = plotRect(i);
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return i;
  }
  return -1;
}

const TOOLS = [
  { id: 'plant', key: '1-6' },
  { id: 'water', key: 'W' },
  { id: 'harvest', key: 'H' },
  { id: 'pull', key: 'X' },
  { id: 'compost', key: 'C' },
];

export function toolRects() {
  const out = [];
  let x = 16;
  for (const t of TOOLS) {
    out.push({ ...t, x, y: TOOLBAR.y + 8, w: 104, h: 50 });
    x += 112;
  }
  return out;
}

export function endDayRect() {
  return { x: W - 180, y: TOOLBAR.y + 8, w: 164, h: 50 };
}

export function seedRowRects() {
  // Seed inventory rows in the right panel (click selects the seed + plant tool).
  const out = [];
  const y0 = 358;
  CROP_ORDER.forEach((id, i) => {
    out.push({ id, x: PANEL.x, y: y0 + i * 22, w: PANEL.w, h: 20 });
  });
  return out;
}

export function shopRects() {
  return [
    { id: 'water', x: PANEL.x, y: 508, w: 108, h: 22 },
    { id: 'compost', x: PANEL.x + 120, y: 508, w: 108, h: 22 },
    { id: 'sell', x: PANEL.x, y: 534, w: PANEL.w, h: 24 },
  ];
}

function inRect(r, x, y) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

export function hitTest(w, x, y) {
  for (const t of toolRects()) if (inRect(t, x, y)) return { kind: 'tool', id: t.id };
  if (inRect(endDayRect(), x, y)) return { kind: 'endday' };
  for (const s of seedRowRects()) if (inRect(s, x, y)) return { kind: 'seed', id: s.id };
  for (const s of shopRects()) if (inRect(s, x, y)) return { kind: 'shop', id: s.id };
  const plot = plotAt(x, y);
  if (plot >= 0) return { kind: 'plot', id: plot };
  return null;
}

// ---- drawing helpers -------------------------------------------------------

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx, s, x, y, size, color, align = 'left', bold = false) {
  ctx.fillStyle = color;
  ctx.font = `${bold ? 'bold ' : ''}${size}px "Courier New", ui-monospace, monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}

/** Procedural fallback for a crop stage (used when its PNG is missing).
 *  Each crop keeps its silhouette and colour at every stage. */
function drawCropFallback(ctx, cropId, stage, cx, cy, size) {
  const c = CROPS[cropId];
  const s = size / 32;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  if (stage === 0) {
    // Seeds: three small dots in the soil.
    ctx.fillStyle = c.dark;
    ctx.beginPath(); ctx.arc(-6, 4, 2.5, 0, 7); ctx.arc(0, 7, 2.5, 0, 7); ctx.arc(6, 4, 2.5, 0, 7); ctx.fill();
  } else if (stage === 1) {
    // Sprout: two small leaves.
    ctx.strokeStyle = '#2f7d32'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(0, -2); ctx.stroke();
    ctx.fillStyle = c.leaf;
    ctx.beginPath(); ctx.ellipse(-5, -3, 5, 2.5, -0.5, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(5, -3, 5, 2.5, 0.5, 0, 7); ctx.fill();
  } else if (stage === 2) {
    ctx.strokeStyle = '#2f7d32'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(0, -8); ctx.stroke();
    ctx.fillStyle = c.leaf;
    for (const [dx, dy, rot] of [[-7, -4, -0.7], [7, -4, 0.7], [0, -10, 0]]) {
      ctx.beginPath(); ctx.ellipse(dx, dy, 7, 3.5, rot, 0, 7); ctx.fill();
    }
  } else if (stage === 3) {
    ctx.strokeStyle = '#2f7d32'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(0, -10); ctx.stroke();
    ctx.fillStyle = c.leaf;
    for (const [dx, dy, rot] of [[-8, 0, -0.7], [8, 0, 0.7], [-5, -8, -0.4], [5, -8, 0.4]]) {
      ctx.beginPath(); ctx.ellipse(dx, dy, 7, 3.5, rot, 0, 7); ctx.fill();
    }
    // Flower bud / first fruit.
    ctx.fillStyle = cropId === 'sunflower' ? '#ffd23c' : c.color;
    ctx.beginPath(); ctx.arc(0, -13, 5, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff3b0';
    ctx.beginPath(); ctx.arc(-2, -14, 1.5, 0, 7); ctx.arc(2, -14, 1.5, 0, 7); ctx.fill();
  } else {
    // Mature: the full plant with its fruit, crop-specific.
    if (cropId === 'radish') {
      ctx.fillStyle = c.leaf;
      for (const [dx, dy, rot] of [[-7, -8, -0.6], [7, -8, 0.6], [0, -12, 0]]) {
        ctx.beginPath(); ctx.ellipse(dx, dy, 7, 3.5, rot, 0, 7); ctx.fill();
      }
      ctx.fillStyle = c.color;
      ctx.beginPath(); ctx.arc(0, 4, 9, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(-3, 2, 2, 0, 7); ctx.fill();
    } else if (cropId === 'lettuce') {
      ctx.fillStyle = c.color;
      ctx.beginPath(); ctx.arc(0, 0, 11, 0, 7); ctx.fill();
      ctx.fillStyle = c.dark;
      ctx.beginPath(); ctx.arc(-4, -4, 4, 0, 7); ctx.arc(4, -4, 4, 0, 7); ctx.arc(0, 4, 4, 0, 7); ctx.fill();
    } else if (cropId === 'carrot') {
      ctx.fillStyle = c.leaf;
      for (const [dx, dy, rot] of [[-6, -10, -0.5], [6, -10, 0.5], [0, -13, 0]]) {
        ctx.beginPath(); ctx.ellipse(dx, dy, 6, 3, rot, 0, 7); ctx.fill();
      }
      ctx.fillStyle = c.color;
      ctx.beginPath(); ctx.moveTo(-6, -4); ctx.lineTo(6, -4); ctx.lineTo(0, 12); ctx.closePath(); ctx.fill();
    } else if (cropId === 'tomato') {
      ctx.fillStyle = c.leaf;
      for (const [dx, dy, rot] of [[-9, -2, -0.7], [9, -2, 0.7], [0, -10, 0]]) {
        ctx.beginPath(); ctx.ellipse(dx, dy, 8, 4, rot, 0, 7); ctx.fill();
      }
      ctx.fillStyle = c.color;
      for (const [dx, dy] of [[-6, 4], [6, 4], [0, 9]]) {
        ctx.beginPath(); ctx.arc(dx, dy, 5, 0, 7); ctx.fill();
      }
    } else if (cropId === 'sunflower') {
      ctx.strokeStyle = '#2f7d32'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, 12); ctx.lineTo(0, -4); ctx.stroke();
      ctx.fillStyle = c.color;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath(); ctx.ellipse(Math.cos(a) * 9, -8 + Math.sin(a) * 9, 5, 2.5, a, 0, 7); ctx.fill();
      }
      ctx.fillStyle = '#8a5a00';
      ctx.beginPath(); ctx.arc(0, -8, 6, 0, 7); ctx.fill();
    } else { // pumpkin
      ctx.fillStyle = c.leaf;
      for (const [dx, dy, rot] of [[-10, -6, -0.6], [10, -6, 0.6]]) {
        ctx.beginPath(); ctx.ellipse(dx, dy, 8, 4, rot, 0, 7); ctx.fill();
      }
      ctx.fillStyle = c.color;
      ctx.beginPath(); ctx.ellipse(0, 3, 12, 9, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = c.dark; ctx.lineWidth = 1.5;
      for (const dx of [-5, 0, 5]) {
        ctx.beginPath(); ctx.moveTo(dx, -5); ctx.quadraticCurveTo(dx, 3, dx, 11); ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function drawPestFallback(ctx, pest, cx, cy) {
  ctx.save();
  ctx.translate(cx, cy);
  if (pest === 'aphid') {
    ctx.fillStyle = '#7a5c2e';
    for (const [dx, dy] of [[-5, 0], [0, -4], [5, 0], [0, 4]]) {
      ctx.beginPath(); ctx.arc(dx, dy, 3, 0, 7); ctx.fill();
    }
  } else if (pest === 'weed') {
    ctx.strokeStyle = '#2f7d32'; ctx.lineWidth = 2;
    for (const dx of [-6, 0, 6]) {
      ctx.beginPath(); ctx.moveTo(dx, 6); ctx.quadraticCurveTo(dx - 3, -4, dx, -10); ctx.stroke();
    }
  } else { // snail
    ctx.fillStyle = '#8a7a5c';
    ctx.beginPath(); ctx.ellipse(0, 2, 9, 5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#6b4f2a';
    ctx.beginPath(); ctx.arc(0, -2, 6, 0, 7); ctx.fill();
    ctx.strokeStyle = '#8a7a5c'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(7, -2); ctx.lineTo(11, -7); ctx.stroke();
  }
  ctx.restore();
}

function drawCanFallback(ctx, cx, cy, size) {
  const s = size / 32;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.fillStyle = '#2e9bff';
  roundRect(ctx, -10, -4, 18, 12, 3); ctx.fill();
  ctx.fillStyle = '#1d6fb8';
  ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(16, -6); ctx.lineTo(16, -2); ctx.lineTo(8, 4); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#7cc4ff';
  for (const [dx, dy] of [[18, -9], [21, -6], [17, -4]]) {
    ctx.beginPath(); ctx.arc(dx, dy, 1.6, 0, 7); ctx.fill();
  }
  ctx.strokeStyle = '#1d6fb8'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(-11, 2, 5, Math.PI * 0.6, Math.PI * 1.6); ctx.stroke();
  ctx.restore();
}

// ---- the frame ---------------------------------------------------------------

export function draw(ctx, w) {
  ctx.imageSmoothingEnabled = false; // the sprites are pixel art: keep them crisp when scaled
  const season = seasonFor(w.day);
  const weather = w.weather[w.day - 1];

  // Sky.
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, season.sky);
  sky.addColorStop(1, '#fff8e0');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  drawTopBar(ctx, w);
  drawSun(ctx, w); // the big sun, a landmark in the header strip
  drawGarden(ctx, w);
  drawScarecrow(ctx, w);
  drawRightPanel(ctx, w);
  drawToolBar(ctx, w);
  drawRain(ctx, w);
  drawFloaters(ctx, w);
  drawBanner(ctx, w);
  drawGuidance(ctx, w);
  drawMessage(ctx, w);
  drawCanInHand(ctx, w);
  if (w.paused && w.screen === 'playing') {
    ctx.fillStyle = 'rgba(20, 30, 10, 0.55)';
    ctx.fillRect(0, 0, W, H);
    text(ctx, t('pa.title'), W / 2, H / 2 - 10, 44, '#fff3b0', 'center', true);
    text(ctx, t('pa.sub'), W / 2, H / 2 + 30, 16, '#e8eef5', 'center');
  }
}

function drawSun(ctx, w) {
  const img = sprites.sun;
  const cx = 598, cy = 23, r = 15;
  if (spriteReady(img)) {
    ctx.drawImage(img, cx - 28, cy - 28, 56, 56);
  } else {
    ctx.fillStyle = '#ffd23c';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
    ctx.strokeStyle = '#ffb03c'; ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r + 4), cy + Math.sin(a) * (r + 4));
      ctx.lineTo(cx + Math.cos(a) * (r + 12), cy + Math.sin(a) * (r + 12));
      ctx.stroke();
    }
  }
}

// Deterministic hash: stable texture that never flickers between frames.
function hash(n) {
  let x = (n * 2654435761) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0x5bd1e995);
  x ^= x >>> 15;
  return (x >>> 0) / 4294967296;
}

function drawClouds(ctx, w) {
  // Faint clouds drifting across the sky strip in the top bar.
  ctx.fillStyle = 'rgba(255,255,255,0.20)';
  const t = (w.time || 0) * 6;
  for (const [bx, by, s] of [[120, 16, 0.7], [420, 10, 0.55], [820, 18, 0.65]]) {
    const x = ((bx + t) % 980) - 20;
    ctx.beginPath();
    ctx.ellipse(x, by, 22 * s, 7 * s, 0, 0, 7);
    ctx.ellipse(x + 14 * s, by + 2, 14 * s, 5 * s, 0, 0, 7);
    ctx.ellipse(x - 14 * s, by + 2, 12 * s, 5 * s, 0, 0, 7);
    ctx.fill();
  }
}

function drawTopBar(ctx, w) {
  // The top of the scene is sky at dusk: blue above, earthy below, with
  // faint clouds drifting past the sun. The HUD text sits on top of it.
  const sky = ctx.createLinearGradient(0, 0, 0, 46);
  sky.addColorStop(0, '#4a6a9a');
  sky.addColorStop(1, '#2a1f10');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, 46);
  ctx.fillStyle = '#ffd23c';
  ctx.fillRect(0, 46, W, 3);
  drawClouds(ctx, w);

  const use = dailyUseOf(w);
  const rainIn = nextRainIn(w);
  const daysLeft = daysLeftOf(w);
  const rainText = rainIn === null ? t('h.rainNone')
    : rainIn === 0 ? t('h.rainToday')
    : rainIn === 1 ? t('h.rainOne')
    : t('h.rainMany', { n: rainIn });
  const left = t('h.tank', { t: Math.floor(w.tank), u: use, r: rainText });
  text(ctx, left, 14, 17, 15, '#fff3b0', 'left', true);
  text(ctx, t('h.left', { n: daysLeft === null ? '—' : daysLeft }), 14, 36, 13, daysLeft !== null && daysLeft <= 1 ? '#ff6b5e' : '#7de3ff', 'left', true);
  text(ctx, t('h.goal', { e: w.earned, g: CONFIG.goalCoins }), W - 14, 17, 15, '#ffd23c', 'right', true);
  text(ctx, t('h.status', { c: w.coins, e: w.energy, m: CONFIG.energyPerDay, d: w.day }), W - 14, 36, 13, '#e8eef5', 'right');
}

function dailyUseOf(w) {
  let use = 0;
  for (const p of w.plots) if (p.crop && !p.dead && !p.goneToSeed) use += CROPS[p.crop].water;
  if (w.weather[w.day - 1] === 'heatwave') use *= 2;
  return use;
}

/** Days the tank lasts at the usual pace: each planted plot is watered
 *  about once every 3 days at 4L a watering. The crops' biological demand
 *  (CROPS DRINK) is paid from soil moisture, not straight from the tank. */
function daysLeftOf(w) {
  let planted = 0;
  for (const p of w.plots) if (p.crop && !p.dead && !p.goneToSeed) planted += 1;
  if (planted <= 0) return null;
  const pace = (planted * CONFIG.waterCostPerPlot) / 3;
  return Math.floor(w.tank / pace);
}

function nextRainIn(w) {
  for (let d = w.day; d <= CONFIG.totalDays; d++) {
    if (w.weather[d - 1] === 'rain') return d - w.day;
  }
  return null;
}

function drawGarden(ctx, w) {
  // Grass base: covers the beds and the strip below them (to y 556).
  ctx.fillStyle = '#8fce6e';
  roundRect(ctx, GARDEN.x - 6, GARDEN.y - 6, GARDEN.w + 12, 506, 12);
  ctx.fill();
  ctx.fillStyle = '#7cc35e';
  for (let i = 0; i < 40; i++) {
    const gx = GARDEN.x + ((i * 53) % GARDEN.w);
    const gy = GARDEN.y + ((i * 97) % 440);
    ctx.fillRect(gx, gy, 3, 6);
  }
  // Soft patches of lighter and darker grass, so the lawn is not one flat
  // green — most show in the gaps between beds and the strip below them.
  for (let i = 0; i < 16; i++) {
    const hx = hash(i * 3 + 1);
    const hy = hash(i * 5 + 2);
    ctx.fillStyle = i % 2 ? 'rgba(124,195,94,0.55)' : 'rgba(155,214,126,0.45)';
    ctx.beginPath();
    ctx.ellipse(GARDEN.x + hx * GARDEN.w, GARDEN.y + hy * 500, 26 + hx * 30, 12 + hy * 10, 0, 0, 7);
    ctx.fill();
  }
  // Clover dots scattered over the lawn.
  ctx.fillStyle = '#5da244';
  for (let i = 0; i < 24; i++) {
    const hx = hash(i * 11 + 5);
    const hy = hash(i * 13 + 7);
    ctx.beginPath();
    ctx.arc(GARDEN.x + hx * GARDEN.w, GARDEN.y + hy * 500, 2.5, 0, 7);
    ctx.fill();
  }

  for (let bed = 0; bed < 6; bed++) {
    const b = bedRect(bed);
    // A raised bed, not a box: a warm wooden plank frame with corner
    // posts, and dark soil inside it.
    ctx.fillStyle = '#9a6a35';
    roundRect(ctx, b.x, b.y, b.w, b.h, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(58,42,24,0.5)';
    ctx.lineWidth = 1.5;
    for (const yy of [b.y + b.h * 0.33, b.y + b.h * 0.66]) {
      ctx.beginPath();
      ctx.moveTo(b.x + 4, yy);
      ctx.lineTo(b.x + b.w - 4, yy);
      ctx.stroke();
    }
    ctx.fillStyle = '#6b4423';
    for (const [px, py] of [[b.x, b.y], [b.x + b.w - 10, b.y], [b.x, b.y + b.h - 10], [b.x + b.w - 10, b.y + b.h - 10]]) {
      roundRect(ctx, px + 1, py + 1, 8, 8, 2);
      ctx.fill();
    }
    ctx.fillStyle = '#5f3d20';
    roundRect(ctx, b.x + 5, b.y + 5, b.w - 10, b.h - 10, 9);
    ctx.fill();
    text(ctx, t('bed', { n: bed + 1 }), b.x + 12, b.y + 12, 12, '#ffd9a8', 'left', true);
    const fertile = w.plots.slice(bed * 4, bed * 4 + 4).reduce((a, p) => a + p.fertility, 0) / 4;
    text(ctx, t('soil', { n: Math.round(fertile) }), b.x + b.w - 10, b.y + 12, 11, '#e8c98a', 'right');

    for (let i = 0; i < 4; i++) {
      const idx = bed * 4 + i;
      const p = w.plots[idx];
      const r = plotRect(idx);
      // Plot soil: not flat brown — speckles and furrows, so each plot
      // reads as a patch of earth.
      ctx.fillStyle = p.moisture > 40 ? '#5a3a1e' : '#7a5230';
      roundRect(ctx, r.x, r.y, r.w, r.h, 8);
      ctx.fill();
      ctx.strokeStyle = '#4a2f16';
      ctx.lineWidth = 1;
      roundRect(ctx, r.x, r.y, r.w, r.h, 8);
      ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      for (let sIdx = 0; sIdx < 9; sIdx++) {
        const hx = hash(idx * 31 + sIdx * 7);
        const hy = hash(idx * 47 + sIdx * 13);
        ctx.beginPath();
        ctx.arc(r.x + 6 + hx * (r.w - 12), r.y + 6 + hy * (r.h - 18), 1.4 + hx * 1.2, 0, 7);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,235,200,0.10)';
      for (let sIdx = 0; sIdx < 5; sIdx++) {
        const hx = hash(idx * 17 + sIdx * 11);
        const hy = hash(idx * 23 + sIdx * 5);
        ctx.beginPath();
        ctx.arc(r.x + 6 + hx * (r.w - 12), r.y + 6 + hy * (r.h - 18), 1.2, 0, 7);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 2;
      for (const fy of [r.y + r.h * 0.32, r.y + r.h * 0.62]) {
        ctx.beginPath();
        ctx.moveTo(r.x + 8, fy);
        ctx.lineTo(r.x + r.w - 8, fy);
        ctx.stroke();
      }
      // Moisture strip.
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(r.x + 6, r.y + r.h - 10, r.w - 12, 5);
      ctx.fillStyle = p.moisture > 40 ? '#2e9bff' : p.moisture > 15 ? '#7cc4ff' : '#ff6b5e';
      ctx.fillRect(r.x + 6, r.y + r.h - 10, (r.w - 12) * (p.moisture / 100), 5);

      if (p.crop) {
        const stage = plotStage(p);
        const cx = r.x + r.w / 2;
        const cy = r.y + r.h / 2 + 7;
        const img = sprites[`${p.crop}-${stage}`];
        if (p.mature && !p.dead && !p.goneToSeed) {
          ctx.strokeStyle = '#ffd23c';
          ctx.lineWidth = 3;
          roundRect(ctx, r.x + 1, r.y + 1, r.w - 2, r.h - 2, 6);
          ctx.stroke();
        }
        if (p.dead || p.goneToSeed) ctx.globalAlpha = 0.45;
        if (spriteReady(img)) ctx.drawImage(img, cx - 33, cy - 33, 66, 66);
        else drawCropFallback(ctx, p.crop, stage, cx, cy, 66);
        ctx.globalAlpha = 1;
        if (p.dead) text(ctx, t('p.wilt'), cx, r.y + 14, 11, '#ff6b5e', 'center', true);
        else if (p.goneToSeed) text(ctx, t('p.seed'), cx, r.y + 14, 11, '#c9a86a', 'center', true);
        else if (p.mature) text(ctx, t('p.ripe'), cx, r.y + 14, 11, '#ffd23c', 'center', true);
        if (p.beeBoosted) text(ctx, t('p.bee'), cx, r.y + r.h - 18, 10, '#ffd23c', 'center', true);
      } else {
        text(ctx, '·', r.x + r.w / 2, r.y + r.h / 2, 20, 'rgba(0,0,0,0.25)', 'center');
      }

      if (p.pest) {
        const img = sprites[p.pest];
        const px = r.x + r.w - 18, py = r.y + 16;
        ctx.fillStyle = 'rgba(255,240,200,0.9)';
        ctx.beginPath(); ctx.arc(px, py, 13, 0, 7); ctx.fill();
        if (spriteReady(img)) ctx.drawImage(img, px - 11, py - 11, 22, 22);
        else drawPestFallback(ctx, p.pest, px, py);
        text(ctx, '!', px, py - 20, 12, '#ff4d2e', 'center', true);
      }
    }
  }

  // Bees around mature sunflowers.
  for (const b of w.bees) {
    const r = plotRect(b.plot);
    const cx = r.x + r.w / 2 + Math.cos(b.t * 3 + b.phase) * 18;
    const cy = r.y + r.h / 2 + Math.sin(b.t * 4 + b.phase) * 10;
    const img = sprites.bee;
    if (spriteReady(img)) ctx.drawImage(img, cx - 8, cy - 8, 16, 16);
    else {
      ctx.fillStyle = '#ffd23c';
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, 7); ctx.fill();
      ctx.strokeStyle = '#3a2a18'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx - 2, cy - 3); ctx.lineTo(cx - 2, cy + 3); ctx.stroke();
    }
  }
}

function drawScarecrow(ctx, w) {
  // The garden's edge: a wooden fence, a dirt path, flowers, and the
  // scarecrow standing on the path — the strip below the beds (y 486..556).
  ctx.fillStyle = '#8a5a2e';
  ctx.fillRect(GARDEN.x, 494, GARDEN.w, 4);
  ctx.fillRect(GARDEN.x, 508, GARDEN.w, 4);
  ctx.fillStyle = '#6b4423';
  for (let x = GARDEN.x + 8; x < GARDEN.x + GARDEN.w; x += 56) {
    roundRect(ctx, x, 488, 7, 30, 3);
    ctx.fill();
  }
  // Dirt path: a wavy light band along the bottom of the strip.
  ctx.fillStyle = '#d9b380';
  ctx.beginPath();
  ctx.moveTo(GARDEN.x - 6, 556);
  ctx.lineTo(GARDEN.x - 6, 528);
  for (let x = GARDEN.x - 6; x <= GARDEN.x + GARDEN.w + 6; x += 28) {
    ctx.lineTo(x, 526 + Math.sin(x * 0.02) * 2);
  }
  ctx.lineTo(GARDEN.x + GARDEN.w + 6, 556);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(90,58,30,0.35)';
  for (let i = 0; i < 26; i++) {
    const hx = hash(i * 7 + 3);
    const hy = hash(i * 11 + 9);
    ctx.beginPath();
    ctx.arc(GARDEN.x + hx * GARDEN.w, 530 + hy * 22, 1.6, 0, 7);
    ctx.fill();
  }
  const img = sprites.scarecrow;
  const cx = GARDEN.x + GARDEN.w - 40;
  const baseY = 556;
  if (spriteReady(img)) {
    ctx.drawImage(img, cx - 32, baseY - 80, 64, 80);
  } else {
    ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(cx, baseY); ctx.lineTo(cx, baseY - 52); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - 20, baseY - 44); ctx.lineTo(cx + 20, baseY - 44); ctx.stroke();
    ctx.fillStyle = '#ffd23c';
    ctx.beginPath(); ctx.arc(cx, baseY - 60, 11, 0, 7); ctx.fill();
    ctx.fillStyle = '#c85a00';
    ctx.fillRect(cx - 15, baseY - 72, 30, 5);
    ctx.fillStyle = '#2f7d32';
    ctx.beginPath(); ctx.moveTo(cx - 20, baseY - 44); ctx.lineTo(cx - 11, baseY - 18); ctx.lineTo(cx - 3, baseY - 44); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx + 20, baseY - 44); ctx.lineTo(cx + 11, baseY - 18); ctx.lineTo(cx + 3, baseY - 44); ctx.closePath(); ctx.fill();
  }
  // A few flowers in the strip, left of the scarecrow.
  const flowerColors = ['#ff6b9d', '#ffd23c', '#fff', '#c9a0ff'];
  for (let i = 0; i < 8; i++) {
    const fx = 40 + i * 52;
    const fy = 516 + (i % 2) * 14;
    ctx.fillStyle = flowerColors[i % flowerColors.length];
    ctx.beginPath(); ctx.arc(fx, fy, 4, 0, 7); ctx.fill();
    ctx.fillStyle = '#2f7d32';
    ctx.fillRect(fx - 1, fy + 4, 2, 8);
  }
}

function drawRightPanel(ctx, w) {
  // Tank tower: y 56..196.
  const tx = PANEL.x, ty = PANEL.y, tw = PANEL.w, th = 140;
  ctx.fillStyle = '#f5ead2';
  roundRect(ctx, tx, ty, tw, th, 10);
  ctx.fill();
  ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 2;
  roundRect(ctx, tx, ty, tw, th, 10);
  ctx.stroke();
  text(ctx, t('tk.title'), tx + 12, ty + 15, 13, '#3a2a18', 'left', true);
  // Tower body with level gauge.
  const gx = tx + 14, gy = ty + 28, gw = 64, gh = 98;
  ctx.fillStyle = '#d9c9a8';
  roundRect(ctx, gx, gy, gw, gh, 6);
  ctx.fill();
  const level = w.tank / CONFIG.tankCapacity;
  ctx.fillStyle = '#2e9bff';
  const fh = gh * level;
  roundRect(ctx, gx + 3, gy + gh - fh, gw - 6, Math.max(fh - 3, 0), 4);
  ctx.fill();
  ctx.strokeStyle = '#8a6d3b'; ctx.lineWidth = 2;
  roundRect(ctx, gx, gy, gw, gh, 6);
  ctx.stroke();
  text(ctx, `${Math.floor(w.tank)}L`, gx + gw / 2, gy + gh / 2, 15, '#0b2a4a', 'center', true);
  text(ctx, `/ ${CONFIG.tankCapacity}L`, gx + gw / 2, gy + gh / 2 + 18, 11, '#0b2a4a', 'center');
  const tankLines = t('tk.lines').split('|');
  tankLines.forEach((line, i) => text(ctx, line, tx + 92, ty + 42 + i * 17, 11, '#6b5a3a', 'left'));

  // Season calendar: y 208..316.
  const cy = ty + th + 12, ch = 108;
  ctx.fillStyle = '#f5ead2';
  roundRect(ctx, tx, cy, tw, ch, 10);
  ctx.fill();
  ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 2;
  roundRect(ctx, tx, cy, tw, ch, 10);
  ctx.stroke();
  const season = seasonFor(w.day);
  text(ctx, t('ca.title', { s: seasonName(season.name).toUpperCase(), d: w.day }), tx + 12, cy + 15, 13, '#3a2a18', 'left', true);
  for (let i = 0; i < 3; i++) {
    const d = w.day + i;
    if (d > CONFIG.totalDays) break;
    const kind = w.weather[d - 1];
    const wk = WEATHER[kind];
    const y = cy + 38 + i * 24;
    text(ctx, i === 0 ? t('ca.today') : t('ca.day', { d }), tx + 12, y, 12, '#6b5a3a', 'left', true);
    text(ctx, `${wk.icon} ${weatherName(kind)}`, tx + 78, y, 12, wk.color === '#9aa3ad' ? '#6b5a3a' : wk.color, 'left', true);
    if (kind === 'rain') text(ctx, t('ca.rain'), tx + tw - 12, y, 12, '#2e9bff', 'right', true);
    if (kind === 'heatwave') text(ctx, t('ca.heat'), tx + tw - 12, y, 12, '#ff4d2e', 'right', true);
  }

  // Seed + harvest inventory: y 328..500.
  const iy = cy + ch + 12;
  ctx.fillStyle = '#f5ead2';
  roundRect(ctx, tx, iy, tw, 172, 10);
  ctx.fill();
  ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 2;
  roundRect(ctx, tx, iy, tw, 172, 10);
  ctx.stroke();
  text(ctx, t('se.title'), tx + 12, iy + 13, 12, '#3a2a18', 'left', true);
  CROP_ORDER.forEach((id, i) => {
    const c = CROPS[id];
    const y = iy + 30 + i * 22;
    const selected = w.tool === 'plant' && w.selectedSeed === id;
    if (selected) {
      ctx.fillStyle = '#ffe9a8';
      roundRect(ctx, tx + 4, y - 10, tw - 8, 20, 5);
      ctx.fill();
    }
    ctx.fillStyle = c.color;
    ctx.beginPath(); ctx.arc(tx + 20, y, 6, 0, 7); ctx.fill();
    text(ctx, t('se.line', { n: cropName(id), d: c.days, w: c.water, v: c.value }), tx + 32, y, 11, '#3a2a18', 'left');
    text(ctx, `×${w.seeds[id] || 0}`, tx + tw - 12, y, 12, '#3a2a18', 'right', true);
  });
  const held = CROP_ORDER.filter((id) => (w.harvest[id] || 0) > 0);
  const hv = harvestValueOf(w);
  text(ctx, held.length === 0
    ? t('se.empty')
    : t('se.have', { list: held.map((id) => `${cropName(id)} ×${w.harvest[id]}`).join(' '), v: hv }),
    tx + 12, iy + 158, 11, '#3a2a18', 'left');

  // Shop: y 508..558.
  const shops = shopRects();
  ctx.fillStyle = '#2f7d32';
  roundRect(ctx, shops[0].x, shops[0].y, shops[0].w, shops[0].h, 6); ctx.fill();
  text(ctx, t('sh.water'), shops[0].x + shops[0].w / 2, shops[0].y + 11, 11, '#fff', 'center', true);
  ctx.fillStyle = '#8a5a2e';
  roundRect(ctx, shops[1].x, shops[1].y, shops[1].w, shops[1].h, 6); ctx.fill();
  text(ctx, t('sh.compost', { n: w.compost }), shops[1].x + shops[1].w / 2, shops[1].y + 11, 11, '#fff', 'center', true);
  const sell = shops[2];
  ctx.fillStyle = hv > 0 ? '#d9a400' : '#9a8a6a';
  roundRect(ctx, sell.x, sell.y, sell.w, sell.h, 6); ctx.fill();
  text(ctx, t('sh.sell', { v: hv }), sell.x + sell.w / 2, sell.y + 12, 13, '#1a0a00', 'center', true);
}

function harvestValueOf(w) {
  let total = 0;
  for (const id of CROP_ORDER) {
    const n = w.harvest[id] || 0;
    if (!n) continue;
    const season = seasonFor(w.day).name.toLowerCase();
    total += n * Math.round(CROPS[id].value * (CROPS[id].bonus[season] || 1));
  }
  return total;
}

function drawToolBar(ctx, w) {
  ctx.fillStyle = '#3a2a18';
  ctx.fillRect(0, TOOLBAR.y, W, TOOLBAR.h);
  for (const tool of toolRects()) {
    const active = w.tool === tool.id;
    ctx.fillStyle = active ? '#ffd23c' : '#5a4630';
    roundRect(ctx, tool.x, tool.y, tool.w, tool.h, 8);
    ctx.fill();
    ctx.strokeStyle = active ? '#fff3b0' : '#8a6d3b';
    ctx.lineWidth = 2;
    roundRect(ctx, tool.x, tool.y, tool.w, tool.h, 8);
    ctx.stroke();
    const icon = tool.id === 'plant' ? '🌱' : tool.id === 'water' ? '💧' : tool.id === 'harvest' ? '🧺' : tool.id === 'pull' ? '✋' : '♻';
    text(ctx, `${icon} ${t('tl.' + tool.id)}`, tool.x + tool.w / 2, tool.y + 18, 13, active ? '#1a0a00' : '#ffe9a8', 'center', true);
    text(ctx, `[${tool.key}]`, tool.x + tool.w / 2, tool.y + 36, 11, active ? '#5a3a00' : '#c9a86a', 'center');
  }
  // Selected seed chip.
  text(ctx, t('tl.seed', { n: cropName(w.selectedSeed), c: w.seeds[w.selectedSeed] || 0 }), 592, TOOLBAR.y + 33, 13, '#fff3b0', 'left', true);
  const ed = endDayRect();
  ctx.fillStyle = '#2e9bff';
  roundRect(ctx, ed.x, ed.y, ed.w, ed.h, 8);
  ctx.fill();
  ctx.strokeStyle = '#bfe3ff'; ctx.lineWidth = 2;
  roundRect(ctx, ed.x, ed.y, ed.w, ed.h, 8);
  ctx.stroke();
  text(ctx, t('tl.end'), ed.x + ed.w / 2, ed.y + 25, 14, '#fff', 'center', true);
}

function drawRain(ctx, w) {
  if (w.rainT <= 0 && w.weather[w.day - 1] !== 'rain') return;
  ctx.strokeStyle = 'rgba(46,155,255,0.55)';
  ctx.lineWidth = 2;
  const t = (w.time || 0) * 900;
  for (let i = 0; i < 60; i++) {
    const x = (i * 67 + t) % 980 - 10;
    const y = (i * 131 + t * 1.7) % 660 - 10;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 4, y + 14);
    ctx.stroke();
  }
}

function drawFloaters(ctx, w) {
  for (const f of w.floaters) {
    ctx.globalAlpha = 1 - f.t / f.life;
    text(ctx, f.text, f.x, f.y - f.t * 24, 15, f.color, 'center', true);
  }
  ctx.globalAlpha = 1;
}

function drawBanner(ctx, w) {
  if (!w.banner) return;
  const b = w.banner;
  ctx.globalAlpha = Math.min(1, (b.life - b.t) * 2);
  ctx.fillStyle = 'rgba(26, 18, 8, 0.82)';
  roundRect(ctx, W / 2 - 260, 70, 520, 64, 10);
  ctx.fill();
  text(ctx, b.text, W / 2, 92, 22, '#ffd23c', 'center', true);
  text(ctx, b.sub, W / 2, 116, 13, '#e8eef5', 'center');
  ctx.globalAlpha = 1;
}

function drawGuidance(ctx, w) {
  if (w.guidanceT <= 0 || w.screen !== 'playing') return;
  // On the dirt path at the bottom of the garden, dark on light earth.
  text(ctx, t('guide'), 24, 542, 13, '#4a2f16', 'left', true);
}

function drawMessage(ctx, w) {
  if (!w.message) return;
  ctx.fillStyle = 'rgba(26, 18, 8, 0.85)';
  const mw = ctx.measureText(w.message).width + 30;
  roundRect(ctx, W / 2 - mw / 2, 150, mw, 30, 8);
  ctx.fill();
  text(ctx, w.message, W / 2, 165, 13, '#ffd23c', 'center');
}

function drawCanInHand(ctx, w) {
  if (w.screen !== 'playing' || w.tool !== 'water' || w.mouseX === null || w.mouseX === undefined) return;
  const img = sprites.can;
  if (spriteReady(img)) ctx.drawImage(img, w.mouseX - 16, w.mouseY - 16, 44, 44);
  else drawCanFallback(ctx, w.mouseX, w.mouseY, 44);
}

export { SEASONS };
