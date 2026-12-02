// STARFORGE — layers.js (round 5: visual depth by layers)
// The scene is split into far / mid / near FIRST, then four depth cues
// are applied together (Douyin 「这游戏真解压」《2D游戏怎么做出纵深感？》,
// KB note knowledge/douyin/extracts/7714581653418511656.md):
//   1. Multi-layer parallax — far moves slowest, mid medium, near fastest,
//      all relative to the ship's horizontal displacement from centre.
//   2. Atmospheric perspective — farther = lighter, bluer, lower contrast
//      (in the game's neon palette: dimmer, cooler, desaturated — never a
//      washed-out look).
//   3. Size & detail — farther objects smaller, fewer pixels.
//   4. Foreground occlusion — near-layer elements partially block the
//      mid/far layers at the screen edges, so depth reads instantly.
//
// The video gives NO fixed numbers, so every value below is tuned to
// STARFORGE's own visuals (960x640 canvas, neon furnace palette).
//
// This file is pure data + pure helpers: no DOM, no clock, no game state,
// so the headless tests (test-round5.mjs) can import it directly.
//
// READABILITY GUARANTEE (the playfield must stay clear):
// - OPAQUE occluders (edge debris silhouettes + the bottom furnace rim)
//   live ONLY inside FOREGROUND_OCCLUDERS. Those rects never enter the
//   ship band (y 460-560: the ship flies at y 488-548) and never touch a
//   meteorite's glyph zone (meteorite centres spawn at x >= 30, glyphs
//   are ~10px half-width, so the glyph zone starts at x >= 20; the side
//   strips end at x = 16; the bottom rim starts at y = 622 while a
//   meteorite is removed once it passes y = 558).
// - MOTES (near embers) drift across the whole screen, but they are
//   small (radius <= 7) and semi-transparent (alpha <= 0.85): a burning
//   mote in front of the lens, not a cover — a glyph or the ship always
//   reads through them. Their trails are thin low-alpha streaks.

import { CONFIG } from './config.js';
import { mulberry32 } from './random.js';

// ---- the three layers ------------------------------------------------------
// parallax: how far a layer shifts (px) per px the ship moves from centre.
//   far 0.10 — a 436px ship swing moves the far layer just 44px.
//   mid 0.35 — the same swing moves the mid layer 153px.
//   near 0.85 — the foreground moves 371px: almost 1:1 with the ship,
//   which is what makes it read as "right in front of the camera".
// alpha: the layer's ceiling (atmospheric perspective — farther is dimmer).
// tint: the layer's dominant hue (farther is cooler/bluer).
// size: the layer's detail scale (farther objects are smaller, fewer px).
export const LAYERS = {
  far: { parallax: 0.10, alpha: 0.65, tint: '#9db8d9', size: 0.6 },
  mid: { parallax: 0.35, alpha: 0.85, tint: '#c96a2e', size: 1.0 },
  near: { parallax: 0.85, alpha: 1.0, tint: '#ff7a2e', size: 1.6 },
};
export const LAYER_ORDER = ['far', 'mid', 'near'];

/** Horizontal shift of a layer for the ship's current x. */
export function layerOffset(shipX, factor) {
  return (shipX - CONFIG.WIDTH / 2) * factor;
}

/** Wrap an x coordinate into [0, width) so a layer field tiles forever. */
export function wrapX(x, width) {
  return ((x % width) + width) % width;
}

/** Screen x positions to draw an element of radius `r` at wrapped x `wx`,
    including the wrap-around copies so nothing pops at the screen edge. */
export function wrapCopies(wx, r, width = CONFIG.WIDTH) {
  const xs = [wx];
  if (wx < r) xs.push(wx + width);
  if (wx > width - r) xs.push(wx - width);
  return xs;
}

/** Parse '#rrggbb' into { r, g, b } (for the atmospheric-order tests). */
export function hexRgb(hex) {
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

// ---- the readability bounds ------------------------------------------------
// The ship flies at SHIP_Y (508) with a 64x40 hull and a flame below it:
// its whole y-band is 488-548. Nothing opaque from the foreground may
// enter y 460-560 (a safety margin above and below the ship).
export const SHIP_BAND = { y0: 460, y1: 560 };
// A meteorite glyph is drawn centred on the meteorite, ~10px half-width.
// Centres spawn at x >= 30 (world.js), so no glyph ever starts before x 20.
export const GLYPH_HALF_WIDTH = 10;
export const METEOR_MIN_X = 30;
// A meteorite is removed once it passes the furnace top + 10.
export const METEOR_MAX_Y = CONFIG.HEIGHT - CONFIG.FURNACE_HEIGHT + 10; // 558

// Opaque foreground occluders — the ONLY places an opaque near-layer
// element may be drawn. Side strips are 16px slivers at the screen edges
// (above the ship band); the bottom rim is the near lip of the furnace
// pit, split in two so it never covers the centred name plate
// (x 388-572) or the goal / slag text on the furnace (which ends at y 616).
export const FOREGROUND_OCCLUDERS = [
  { id: 'leftStrip', x: 0, y: 130, w: 16, h: 330 }, // y 130-460
  { id: 'rightStrip', x: 944, y: 130, w: 16, h: 330 }, // y 130-460
  { id: 'rimLeft', x: 0, y: 622, w: 360, h: 18 }, // y 622-640
  { id: 'rimRight', x: 600, y: 622, w: 360, h: 18 }, // y 622-640
];

/** True when a rect never enters the ship's y-band. */
export function rectClearOfShipBand(r) {
  return r.y + r.h <= SHIP_BAND.y0 || r.y >= SHIP_BAND.y1;
}

/** True when a rect never touches a meteorite glyph zone or a meteorite's
    fall path: side strips stop before the first possible glyph (x >= 20)
    and the rim sits below the lowest point a meteorite ever reaches. */
export function rectClearOfMeteorites(r) {
  const clearsGlyphs = r.x + r.w <= METEOR_MIN_X - GLYPH_HALF_WIDTH
    || r.x >= CONFIG.WIDTH - (METEOR_MIN_X - GLYPH_HALF_WIDTH);
  const clearsFallPath = r.y >= METEOR_MAX_Y;
  return clearsGlyphs || clearsFallPath;
}

// ---- the layer element tables (seeded once, deterministic) -----------------
const nebRand = mulberry32(5150);
// FAR: 5 huge, cool nebula blobs — the deep-space backdrop. Round 6
// raised them from barely-there (alpha 0.10-0.14, washed-out colours)
// to clearly visible (alpha 0.20-0.28, saturated blue-violet): the far
// layer must read at a glance, while staying dimmer and cooler than the
// mid/near layers (atmospheric perspective — far is visible, not loud).
export const FAR_NEBULA = [];
const NEBULA_COLORS = ['#3d3d8f', '#2e4a8f', '#4a2e7a', '#243a7a', '#3d2a8a'];
for (let i = 0; i < 5; i++) {
  FAR_NEBULA.push({
    x: nebRand() * CONFIG.WIDTH,
    y: 40 + nebRand() * 300,
    r: 120 + nebRand() * 100,
    color: NEBULA_COLORS[i % NEBULA_COLORS.length],
    alpha: 0.20 + nebRand() * 0.08,
  });
}

const rockRand = mulberry32(5151);
// MID: 6 floating rocks, solid silhouettes with a warm rim on the
// furnace-facing side and real surface detail. Round 6 redrew them as
// rocks instead of flat dark hexagons: a lit gradient (dark cool top,
// warm furnace-lit underside), a strong warm rim on the bottom edge, and
// 3 craters each (dx/dy/r as fractions of the rock radius, so the pits
// scale with the rock and never escape its silhouette).
export const MID_ROCKS = [];
for (let i = 0; i < 6; i++) {
  const radii = [];
  for (let k = 0; k < 7; k++) radii.push(0.78 + 0.22 * rockRand());
  const craters = [];
  for (let c = 0; c < 3; c++) {
    craters.push({
      dx: (rockRand() - 0.5) * 0.9,
      dy: (rockRand() - 0.5) * 0.9,
      r: 0.12 + rockRand() * 0.12,
    });
  }
  MID_ROCKS.push({
    x: rockRand() * CONFIG.WIDTH,
    y: 140 + rockRand() * 280,
    r: 18 + rockRand() * 24,
    rot: rockRand() * Math.PI * 2,
    radii,
    craters,
  });
}

const moteRand = mulberry32(5152);
// MID motes: 8 slow, small, muted-orange dust motes drifting in the
// mid-distance — the mid layer's own atmosphere.
export const MID_MOTES = [];
for (let i = 0; i < 8; i++) {
  MID_MOTES.push({
    x: moteRand() * CONFIG.WIDTH,
    y: 120 + moteRand() * 360,
    r: 1.5 + moteRand() * 1.0,
    speed: 6 + moteRand() * 8, // px/s upward drift
    phase: moteRand() * Math.PI * 2,
  });
}

const debRand = mulberry32(5153);
// NEAR debris: 8 opaque chunks clinging to the edge strips — the
// occlusion that makes the depth read instantly. Warm dark-brown
// silhouettes (light enough to read against the night sky) with a hot
// rim, so they read as furnace debris, not UI.
// Each chunk's bounding box stays inside its strip: width 8-14px inside
// the 16px strip, height 18-34px, y 150-440 so the box never leaves the
// strip's y 130-460.
export const NEAR_DEBRIS = [];
for (let i = 0; i < 8; i++) {
  const side = i % 2 === 0 ? 'left' : 'right';
  const jag = [];
  for (let k = 0; k < 5; k++) jag.push(0.7 + 0.3 * debRand());
  NEAR_DEBRIS.push({
    side,
    y: 150 + debRand() * 290,
    w: 8 + debRand() * 6,
    h: 18 + debRand() * 16,
    jag,
  });
}

// NEAR embers: fast, large, bright foreground motes. Round 6 made them
// unmistakably foreground: radius 4-7px (was 2-4), speed 60-124 px/s
// (was 40-96), a brighter alpha floor, and a short trail behind each one
// (see render.js) so the motion itself reads. Positions come from
// (index, time) only — deterministic, never game state. Still
// semi-transparent (alpha <= 0.85) and small next to a glyph, so a glyph
// or the ship always reads through them; the trail is a thin low-alpha
// streak, not a cover.
export const NEAR_EMBERS = [];
for (let i = 0; i < 14; i++) {
  NEAR_EMBERS.push({
    baseX: (i * 137 + 53) % CONFIG.WIDTH,
    speed: 60 + (i % 5) * 16, // px/s upward — much faster than the mid motes
    phase: i * 61,
    r: 4 + (i % 4), // 4-7px
    warm: i % 3 === 0,
  });
}
// The near embers' hard ceilings (the readability guarantee, tested).
export const NEAR_EMBER_MAX_R = 7;
export const NEAR_EMBER_MAX_ALPHA = 0.85;

/** Screen state of one near ember at `time` for the ship's current x:
    wrapped x, rising y, alpha, radius and how far it has risen this cycle.
    Pure (index, time, shipX) -> state, so the headless tests can check the
    speed and the brightness without a canvas. The renderer draws the
    trail from the speed: trail length = speed * NEAR_EMBER_TRAIL_S. */
export const NEAR_EMBER_TRAIL_S = 0.10;
export function emberState(e, time, shipX) {
  const off = layerOffset(shipX, LAYERS.near.parallax);
  const rise = (time * e.speed + e.phase) % 560;
  const y = 580 - rise;
  const wx = wrapX(e.baseX - off, CONFIG.WIDTH);
  const a = Math.min(
    NEAR_EMBER_MAX_ALPHA,
    (0.6 + 0.3 * Math.abs(Math.sin(time * 2 + e.phase))) * (1 - rise / 620),
  );
  return { x: wx, y, alpha: Math.max(0, a), r: e.r, rise, trail: e.speed * NEAR_EMBER_TRAIL_S };
}

// ---- the furnace mouth flames (round 6) -----------------------------------
// The furnace mouth holds FURNACE_FLAME_COUNT flame tongues across its
// interior, flickering deterministically with time. Pure function of
// (tongue index, time), so the headless tests can check the flicker
// without a canvas. Heights stay inside [10, 32]px: tall enough to read
// as fire inside the opening, short enough to stay inside the mouth.
export const FURNACE_FLAME_COUNT = 7;
export function furnaceFlameHeight(i, time) {
  return 14 + 10 * Math.abs(Math.sin(time * 3.1 + i * 1.7))
    + 6 * Math.abs(Math.sin(time * 7.3 + i * 2.3));
}

// NEAR bottom rim: the near lip of the furnace pit. A repeating jagged
// silhouette, one tooth per 48px; the tooth height is a pure function of
// the segment index so the pattern tiles seamlessly under parallax.
export const RIM_SEGMENT = 48;
export function rimToothHeight(segIndex) {
  return 8 + ((segIndex * 37) % 11); // 8-18px
}

/** The rim teeth visible for a ship x: each tooth's screen rect, skipping
    any tooth that would cross the name-plate gap (x 360-600) so the rim
    never covers the furnace name plate. Teeth may start off-screen left;
    their x-interval still never touches the gap. */
export function rimTeeth(shipX) {
  const off = layerOffset(shipX, LAYERS.near.parallax);
  const teeth = [];
  const startSeg = Math.floor((off - RIM_SEGMENT) / RIM_SEGMENT);
  for (let s = startSeg; ; s += 1) {
    const sx = s * RIM_SEGMENT - off;
    if (sx >= CONFIG.WIDTH) break;
    if (sx + RIM_SEGMENT <= 360 || sx >= 600) {
      const h = rimToothHeight(s);
      teeth.push({ x: sx, y: CONFIG.HEIGHT - h, w: RIM_SEGMENT, h });
    }
  }
  return teeth;
}

/** The edge debris drifts VERTICALLY (26 px/s — the fastest drift in the
    scene) instead of horizontally: the strips are the furnace's own frame,
    screen-anchored, so the chunks belong to the frame and scroll down it
    rather than sliding across the playfield. The drift keeps the chunk's
    bounding box inside its strip for every time value. */
export function debrisBox(d, time) {
  const span = 330 - d.h;
  const y = 130 + d.h / 2 + (((d.y - 130 + time * 26) % span) + span) % span;
  const cx = d.side === 'left' ? 8 : CONFIG.WIDTH - 8;
  return { x: cx - d.w / 2, y: y - d.h / 2, w: d.w, h: d.h };
}
