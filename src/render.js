// STARFORGE — render.js
// All canvas drawing: background, the glowing furnace landmark, the ship,
// meteorites, power-ups, particles, HUD and banners. Reads the world state
// and draws it; it never mutates game state.

import { CONFIG, DIFFICULTY, METEOR_TYPES, METEOR_ORDER, POWERUP_TYPES, BOONS, SYNERGIES, SHIPS } from './config.js';
import { mulberry32 } from './random.js';
import { redsUntilMeltdown, wouldSynergizeFor, slagTier, slagThreatLabel, shipFormParts, previewFormParts } from './world.js';
import { sprites, spriteReady } from './sprites.js';
import { t, colorName, boonName, boonBlurb, synergyName, powerupName, powerupBlurb } from './i18n.js';
import {
  LAYERS, layerOffset, wrapX, wrapCopies, hexRgb,
  FAR_NEBULA, MID_ROCKS, MID_MOTES, NEAR_DEBRIS, NEAR_EMBERS,
  emberState,
  FURNACE_FLAME_COUNT, furnaceFlameHeight,
  RIM_SEGMENT, rimTeeth, debrisBox,
} from './layers.js';

/** '#rrggbb' + alpha -> 'rgba(r,g,b,a)'. */
function hexA(hex, a) {
  const { r, g, b } = hexRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

// Ship tilt: the hull banks into the turn. Render-only state.
let prevShipX = CONFIG.WIDTH / 2;

// Fixed star field (visual only, seeded once so it never flickers).
// Round 6: more stars (90 -> 130), slightly bigger, brighter, and every
// 9th star is a bright one — the far sky must read, while staying dimmer
// and cooler than the mid/near layers.
const starRand = mulberry32(1337);
const STARS = [];
for (let i = 0; i < 130; i++) {
  const bright = i % 9 === 0;
  STARS.push({
    x: starRand() * CONFIG.WIDTH,
    y: starRand() * (CONFIG.HEIGHT - 140),
    r: bright ? 2.2 + starRand() * 0.8 : 0.6 + starRand() * 1.6,
    tw: starRand() * Math.PI * 2,
    bright,
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Shrink the font until `text` fits `maxW` (never below `minPx`).
    Translated text runs longer than English (German, French) — every
    long canvas label goes through this so nothing overflows its panel.
    Sets ctx.font as a side effect and returns the size used. */
function fitFont(ctx, text, basePx, weight, maxW, minPx = 9) {
  let px = basePx;
  ctx.font = `${weight} ${px}px monospace`;
  while (px > minPx && ctx.measureText(text).width > maxW) {
    px -= 1;
    ctx.font = `${weight} ${px}px monospace`;
  }
  return px;
}

function drawBackground(ctx, w) {
  const g = ctx.createLinearGradient(0, 0, 0, CONFIG.HEIGHT);
  g.addColorStop(0, '#070512');
  g.addColorStop(0.55, '#12081f');
  g.addColorStop(1, '#2a0e12');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
}

// Round 5 — FAR layer: distant stars, faint nebula, dim furnace haze.
// Slowest parallax (0.10), lightest/bluest/lowest-contrast, smallest
// detail. Round 6 raised the visibility (saturated nebula, brighter and
// more numerous stars) so the far layer reads at a glance — still dimmer
// and cooler than mid/near, just no longer invisible.
function drawFarLayer(ctx, w) {
  const off = layerOffset(w.shipX, LAYERS.far.parallax);
  for (const n of FAR_NEBULA) {
    const wx = wrapX(n.x - off, CONFIG.WIDTH);
    for (const x of wrapCopies(wx, n.r)) {
      const g = ctx.createRadialGradient(x, n.y, 0, x, n.y, n.r);
      g.addColorStop(0, hexA(n.color, n.alpha));
      g.addColorStop(1, hexA(n.color, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - n.r, n.y - n.r, n.r * 2, n.r * 2);
    }
  }
  for (const s of STARS) {
    const wx = wrapX(s.x - off, CONFIG.WIDTH);
    const a = (0.5 + 0.3 * Math.sin(w.time * 1.1 + s.tw)) * LAYERS.far.alpha
      * (s.bright ? 1.3 : 1);
    ctx.globalAlpha = Math.max(0.05, Math.min(1, a));
    ctx.fillStyle = LAYERS.far.tint;
    ctx.beginPath();
    ctx.arc(wx, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Distant furnace haze: a warm band just above the furnace mouth,
  // desaturated to a whisper so the far layer stays cool.
  const haze = ctx.createLinearGradient(0, 470, 0, 548);
  haze.addColorStop(0, 'rgba(255, 110, 30, 0)');
  haze.addColorStop(1, 'rgba(255, 110, 30, 0.12)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, 470, CONFIG.WIDTH, 78);
}

// Round 5 — MID layer: floating rocks and slow dust motes. Medium
// parallax (0.35), muted contrast. Round 6 redrew the rocks as real
// rocks: an irregular silhouette with a lit gradient (dark cool top,
// warm furnace-lit underside), a strong warm rim on the furnace-facing
// bottom edge, a soft glow spilling under the rock, and crater pits with
// lit lower rims — so they read as solid objects in the mid layer, never
// as smudges. Still no glow bright enough, no glyph, and no bright
// colour that could be mistaken for a meteorite.
function drawMidLayer(ctx, w) {
  const off = layerOffset(w.shipX, LAYERS.mid.parallax);
  for (const r of MID_ROCKS) {
    const wx = wrapX(r.x - off, CONFIG.WIDTH);
    for (const x of wrapCopies(wx, r.r)) {
      ctx.save();
      ctx.globalAlpha = LAYERS.mid.alpha;
      // Warm under-glow: furnace light bouncing off the rock's underside.
      const under = ctx.createRadialGradient(
        x, r.y + r.r * 0.9, r.r * 0.2, x, r.y + r.r * 0.9, r.r * 1.5);
      under.addColorStop(0, 'rgba(255, 110, 30, 0.20)');
      under.addColorStop(1, 'rgba(255, 110, 30, 0)');
      ctx.fillStyle = under;
      ctx.fillRect(x - r.r * 1.6, r.y - r.r * 0.6, r.r * 3.2, r.r * 2.6);
      // Body: vertical gradient, dark cool top to warm lit bottom.
      const body = ctx.createLinearGradient(0, r.y - r.r, 0, r.y + r.r);
      body.addColorStop(0, '#241a2e');
      body.addColorStop(0.55, '#33202a');
      body.addColorStop(1, '#54301c');
      ctx.fillStyle = body;
      ctx.beginPath();
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + r.rot;
        const rr = r.r * r.radii[k];
        const px = x + Math.cos(a) * rr;
        const py = r.y + Math.sin(a) * rr;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      // Craters: dark pits with a warm lit lower rim, so each pit reads
      // as a dent in a solid surface instead of a stain.
      for (const c of r.craters) {
        const cx = x + c.dx * r.r;
        const cy = r.y + c.dy * r.r;
        const cr = c.r * r.r;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
        ctx.beginPath();
        ctx.arc(cx, cy, cr, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 150, 60, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, cr, Math.PI * 0.15, Math.PI * 0.85);
        ctx.stroke();
      }
      // Faint cool rim on the top edge (sky light), strong warm rim on
      // the bottom edge (the furnace below). The bottom rim is what makes
      // the rock read as a solid object lit from below.
      ctx.strokeStyle = 'rgba(160, 180, 220, 0.28)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, r.y, r.r * 0.9, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 140, 50, 0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, r.y, r.r * 0.9, Math.PI * 0.1, Math.PI * 0.9);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 122, 46, 0.25)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(x, r.y, r.r * 0.9, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
      ctx.restore();
    }
  }
  for (const m of MID_MOTES) {
    const rise = (w.time * m.speed + m.phase * 40) % 420;
    const y = 480 - rise;
    const wx = wrapX(m.x - off, CONFIG.WIDTH);
    ctx.globalAlpha = 0.5 * (0.7 + 0.3 * Math.sin(w.time + m.phase));
    ctx.fillStyle = LAYERS.mid.tint;
    ctx.beginPath();
    ctx.arc(wx, y, m.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// Round 5 — NEAR / FOREGROUND layer: fast bright embers, opaque debris
// in the edge strips, and the jagged furnace rim along the bottom edge.
// Fastest parallax (0.85), full contrast, warmest colours — and the only
// layer allowed to occlude the mid/far layers. Drawn AFTER the gameplay
// entities but BEFORE the HUD, and confined to the occlusion bounds in
// layers.js, so it never covers the ship, a meteorite glyph, or HUD text.
function drawNearLayer(ctx, w) {
  // Foreground embers: large, bright, fast-rising motes with a short
  // trail and a glowing core — unmistakably in front of the lens and
  // moving faster than the far stars. Round 6 made them bigger (r 4-7),
  // brighter, warmer, and gave each one a visible trail whose length
  // grows with its speed, so the motion itself reads. Still
  // semi-transparent (alpha <= 0.85), so they never cover a glyph.
  for (const e of NEAR_EMBERS) {
    const st = emberState(e, w.time, w.shipX);
    for (const x of wrapCopies(st.x, st.r + st.trail)) {
      // Trail: a short streak below the ember (it rises, so the tail
      // trails downward), thin and low-alpha.
      ctx.globalAlpha = Math.max(0, st.alpha * 0.35);
      ctx.strokeStyle = e.warm ? '#ffd23c' : '#ff7a2e';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x, st.y + st.trail);
      ctx.lineTo(x, st.y + st.r * 0.4);
      ctx.stroke();
      // Head: a glowing ember with a hot white-yellow core.
      ctx.globalAlpha = st.alpha;
      ctx.fillStyle = e.warm ? '#ffd23c' : '#ff7a2e';
      ctx.shadowColor = '#ff7a2e';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255, 246, 200, 0.9)';
      ctx.beginPath();
      ctx.arc(x, st.y, st.r * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  // Edge debris: warm dark-brown chunks with a hot rim, drifting down
  // the furnace frame strips. The strips are the frame, so the chunks
  // are screen-anchored horizontally and only drift vertically (see
  // layers.js). The fill is deliberately lighter than the night sky so
  // the silhouette itself reads — a near-black chunk on a near-black
  // background occludes nothing the eye can see.
  for (const d of NEAR_DEBRIS) {
    const box = debrisBox(d, w.time);
    const cx = box.x + box.w / 2;
    ctx.fillStyle = '#241612';
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const t = k / 5;
      const px = cx + (k % 2 === 0 ? -1 : 1) * (box.w / 2) * d.jag[k];
      const py = box.y + t * box.h;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    // Hot rims on the top and bottom edges of the chunk.
    ctx.strokeStyle = 'rgba(255, 150, 60, 0.9)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(box.x, box.y + 2);
    ctx.lineTo(box.x + box.w, box.y + 2);
    ctx.moveTo(box.x, box.y + box.h - 2);
    ctx.lineTo(box.x + box.w, box.y + box.h - 2);
    ctx.stroke();
  }
  // Bottom rim: the near lip of the furnace pit, a repeating jagged
  // silhouette sliding with the near parallax. Each tooth is a vertical
  // gradient — hot at the lip, dark at the base — so the lip reads as
  // glowing metal against the furnace base instead of a dark-on-dark edge.
  for (const tooth of rimTeeth(w.shipX)) {
    const tg = ctx.createLinearGradient(0, tooth.y, 0, CONFIG.HEIGHT);
    tg.addColorStop(0, '#3a1c08');
    tg.addColorStop(0.35, '#1c1008');
    tg.addColorStop(1, '#0a0810');
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.moveTo(tooth.x, CONFIG.HEIGHT);
    ctx.lineTo(tooth.x, tooth.y + tooth.h * 0.4);
    ctx.lineTo(tooth.x + tooth.w / 2, tooth.y);
    ctx.lineTo(tooth.x + tooth.w, tooth.y + tooth.h * 0.4);
    ctx.lineTo(tooth.x + tooth.w, CONFIG.HEIGHT);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 150, 60, 0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tooth.x, tooth.y + tooth.h * 0.4);
    ctx.lineTo(tooth.x + tooth.w / 2, tooth.y);
    ctx.lineTo(tooth.x + tooth.w, tooth.y + tooth.h * 0.4);
    ctx.stroke();
  }
}

// The landmark: a huge glowing furnace spanning the bottom of the screen.
function drawFurnace(ctx, w, ui) {
  const top = CONFIG.HEIGHT - CONFIG.FURNACE_HEIGHT;
  const flareGlow = w.flare === 'active' ? 0.35 + 0.2 * Math.sin(w.time * 9) : 0;
  // The glow grows with the core heat: a hot core lights the whole screen.
  const heatGlow = 0.3 + (w.heat / CONFIG.HEAT_MAX) * 0.35;

  // Heat glow rising off the furnace mouth.
  const glow = ctx.createRadialGradient(
    CONFIG.WIDTH / 2, top + 10, 20,
    CONFIG.WIDTH / 2, top + 10, 320,
  );
  glow.addColorStop(0, `rgba(255, 110, 30, ${heatGlow + flareGlow})`);
  glow.addColorStop(0.5, 'rgba(255, 60, 20, 0.18)');
  glow.addColorStop(1, 'rgba(255, 60, 20, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, top - 220, CONFIG.WIDTH, 320);

  // Heat spilling upward: a soft column of warm light rising off the
  // mouth, so the furnace heats the air above it instead of just glowing
  // at its own edge.
  const spill = ctx.createLinearGradient(0, top - 190, 0, top);
  spill.addColorStop(0, 'rgba(255, 110, 30, 0)');
  spill.addColorStop(1, `rgba(255, 110, 30, ${0.05 + (w.heat / CONFIG.HEAT_MAX) * 0.08 + flareGlow * 0.1})`);
  ctx.fillStyle = spill;
  ctx.fillRect(CONFIG.WIDTH / 2 - 170, top - 190, 340, 190);

  // Metal base.
  const base = ctx.createLinearGradient(0, top, 0, CONFIG.HEIGHT);
  base.addColorStop(0, '#3a3f4a');
  base.addColorStop(0.25, '#23262e');
  base.addColorStop(1, '#121318');
  ctx.fillStyle = base;
  ctx.fillRect(0, top, CONFIG.WIDTH, CONFIG.FURNACE_HEIGHT);
  ctx.fillStyle = '#4a505e';
  ctx.fillRect(0, top, CONFIG.WIDTH, 4);

  // Side pipes.
  ctx.fillStyle = '#2c303a';
  ctx.fillRect(18, top + 14, 34, CONFIG.FURNACE_HEIGHT - 14);
  ctx.fillRect(CONFIG.WIDTH - 52, top + 14, 34, CONFIG.FURNACE_HEIGHT - 14);
  ctx.fillStyle = '#565e6e';
  ctx.fillRect(24, top + 14, 6, CONFIG.FURNACE_HEIGHT - 14);
  ctx.fillRect(CONFIG.WIDTH - 46, top + 14, 6, CONFIG.FURNACE_HEIGHT - 14);

  // Round 6 — the furnace mouth, rebuilt as a real furnace: a tall
  // arched opening (the apex rises well above the furnace body) framed
  // by a brick arch ring with joints and a keystone, live flame tongues
  // flickering inside, and a grate over the fire. The old flat glowing
  // strip read as a UI progress bar; the arch + stone + fire reads as a
  // furnace — the game's landmark.
  const mx = CONFIG.WIDTH / 2;
  const mouthW = 300;
  const mouthH = 58;
  const mouthSideY = top + 18; // where the vertical sides meet the arch
  const mouthApexY = top - 74; // bezier control point; the visible apex is ~top-28
  // The mouth outline, shared by the ring stroke, the fill and the clip.
  const mouthPath = () => {
    ctx.beginPath();
    ctx.moveTo(mx - mouthW / 2, top + mouthH);
    ctx.lineTo(mx - mouthW / 2, mouthSideY);
    ctx.quadraticCurveTo(mx, mouthApexY, mx + mouthW / 2, mouthSideY);
    ctx.lineTo(mx + mouthW / 2, top + mouthH);
    ctx.closePath();
  };
  // Point + normal on the arch curve, for the brick joints.
  const archPt = (tt) => {
    const u = 1 - tt;
    const bx = u * u * (mx - mouthW / 2) + 2 * u * tt * mx + tt * tt * (mx + mouthW / 2);
    const by = u * u * mouthSideY + 2 * u * tt * mouthApexY + tt * tt * mouthSideY;
    const tx = 2 * u * (mouthW / 2) + 2 * tt * (mouthW / 2);
    const ty = 2 * u * (mouthApexY - mouthSideY) + 2 * tt * (mouthSideY - mouthApexY);
    const len = Math.hypot(tx, ty) || 1;
    return { x: bx, y: by, nx: -ty / len, ny: tx / len };
  };

  // Brick arch ring: a thick stone stroke around the opening…
  ctx.save();
  ctx.shadowColor = '#ff7a2e';
  ctx.shadowBlur = 34 + flareGlow * 40;
  mouthPath();
  ctx.strokeStyle = '#3d3340';
  ctx.lineWidth = 16;
  ctx.stroke();
  // …brick joints across the ring (drawn before the fill, so the fill
  // trims their inner ends to the opening's edge)…
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#241d28';
  ctx.lineWidth = 2.5;
  for (const tt of [0.14, 0.28, 0.42, 0.58, 0.72, 0.86]) {
    const p = archPt(tt);
    ctx.beginPath();
    ctx.moveTo(p.x - p.nx * 9, p.y - p.ny * 9);
    ctx.lineTo(p.x + p.nx * 9, p.y + p.ny * 9);
    ctx.stroke();
  }
  // …and the glowing interior itself.
  const mouth = ctx.createRadialGradient(mx, top + mouthH, 6, mx, top + mouthH, mouthW / 2);
  mouth.addColorStop(0, '#fff3b0');
  mouth.addColorStop(0.35, '#ffb03c');
  mouth.addColorStop(0.75, '#ff5a1e');
  mouth.addColorStop(1, '#a31200');
  ctx.fillStyle = mouth;
  mouthPath();
  ctx.fill();
  ctx.restore();

  // Dark interior at the top of the arch: the fire burns at the bottom,
  // the top of the opening is deep shadow — depth inside the furnace.
  ctx.save();
  mouthPath();
  ctx.clip();
  const deep = ctx.createLinearGradient(0, top - 28, 0, top + 24);
  deep.addColorStop(0, 'rgba(40, 8, 4, 0.55)');
  deep.addColorStop(1, 'rgba(40, 8, 4, 0)');
  ctx.fillStyle = deep;
  ctx.fillRect(mx - mouthW / 2, top - 28, mouthW, 52);
  ctx.restore();

  // Flame tongues flickering inside the mouth (heights from layers.js,
  // deterministic in time). Each tongue is a fat teardrop — an outer
  // orange flame with a bright yellow core — so the mouth reads as
  // burning fire. The tongues sit 40px apart and the grate bars run in
  // the gaps between them, so fire and grate read as separate things
  // instead of one picket fence.
  const flameBaseY = top + mouthH - 2;
  ctx.save();
  ctx.shadowColor = '#ff7a2e';
  ctx.shadowBlur = 14;
  for (let i = 0; i < FURNACE_FLAME_COUNT; i++) {
    const fx = mx - 120 + i * 40;
    const fh = furnaceFlameHeight(i, w.time);
    const fg = ctx.createLinearGradient(0, flameBaseY, 0, flameBaseY - fh);
    fg.addColorStop(0, '#fff3b0');
    fg.addColorStop(0.55, '#ffb03c');
    fg.addColorStop(1, '#ff5a1e');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(fx - 13, flameBaseY);
    ctx.quadraticCurveTo(fx - 15, flameBaseY - fh * 0.6, fx, flameBaseY - fh);
    ctx.quadraticCurveTo(fx + 15, flameBaseY - fh * 0.6, fx + 13, flameBaseY);
    ctx.closePath();
    ctx.fill();
    // Hot core: a smaller, brighter teardrop inside the flame.
    ctx.fillStyle = '#fff6c0';
    ctx.beginPath();
    ctx.moveTo(fx - 7, flameBaseY);
    ctx.quadraticCurveTo(fx - 8, flameBaseY - fh * 0.4, fx, flameBaseY - fh * 0.7);
    ctx.quadraticCurveTo(fx + 8, flameBaseY - fh * 0.4, fx + 7, flameBaseY);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Furnace grate: thin bars in the gaps between the flame tongues.
  ctx.strokeStyle = '#1c1e24';
  ctx.lineWidth = 4;
  for (let i = 0; i < FURNACE_FLAME_COUNT - 1; i++) {
    const bx = mx - 100 + i * 40;
    ctx.beginPath();
    ctx.moveTo(bx, top);
    ctx.lineTo(bx, top + mouthH);
    ctx.stroke();
  }

  // Keystone: the wedge at the apex of the arch, straddling the ring.
  ctx.fillStyle = '#5a4632';
  ctx.strokeStyle = 'rgba(255, 150, 60, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(mx - 18, top - 48);
  ctx.lineTo(mx + 18, top - 48);
  ctx.lineTo(mx + 10, top - 12);
  ctx.lineTo(mx - 10, top - 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Glowing heat cracks in the metal base, flanking the mouth (kept in
  // the upper band of the base, above the goal/slag text lines).
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 90, 20, 0.85)';
  ctx.lineWidth = 2;
  ctx.shadowColor = '#ff5a1e';
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.moveTo(250, top + 8);
  ctx.lineTo(275, top + 16);
  ctx.lineTo(262, top + 24);
  ctx.lineTo(290, top + 30);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(710, top + 8);
  ctx.lineTo(685, top + 16);
  ctx.lineTo(698, top + 24);
  ctx.lineTo(670, top + 30);
  ctx.stroke();
  ctx.restore();

  // Rivets along the top strip, clear of the mouth opening (x 300-660).
  ctx.fillStyle = '#4a505e';
  ctx.strokeStyle = '#121318';
  ctx.lineWidth = 1;
  for (const rx of [40, 120, 200, 280, 680, 760, 840, 920]) {
    ctx.beginPath();
    ctx.arc(rx, top + 2, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Engraved name plate.
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  roundRect(ctx, mx - 92, CONFIG.HEIGHT - 30, 184, 22, 6);
  ctx.fill();
  ctx.fillStyle = '#ffb03c';
  ctx.font = 'bold 13px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★ STARFORGE FURNACE ★', mx, CONFIG.HEIGHT - 19);

  // Round 3 — the next goal and the scrap at stake, printed on the
  // furnace base where they are always visible but never in the way.
  // Round 6 — each line gets a dark plaque behind it: the taller furnace
  // mouth now burns bright right where the goal line crosses it, and
  // yellow on bright orange is unreadable without a backing. The plaques
  // sit clear of the centred name plate (x 388-572, y 610-632).
  if (ui && ui.goalText) {
    ctx.textAlign = 'left';
    const goalStr = `🎯 ${ui.goalText}`;
    fitFont(ctx, goalStr, 11, 'bold', 480);
    const gw = ctx.measureText(goalStr).width;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    roundRect(ctx, 58, CONFIG.HEIGHT - 57, gw + 12, 17, 5);
    ctx.fill();
    ctx.fillStyle = '#ffd23c';
    ctx.fillText(goalStr, 64, CONFIG.HEIGHT - 46);
    if (ui.scrapBanked !== undefined) {
      const scrapStr = t('hud.furnaceScrap', { n: ui.scrapBanked, m: ui.scrapSecured });
      ctx.font = '11px monospace';
      const sw = ctx.measureText(scrapStr).width;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      roundRect(ctx, 58, CONFIG.HEIGHT - 41, sw + 12, 17, 5);
      ctx.fill();
      ctx.fillStyle = '#e8eef5';
      ctx.fillText(scrapStr, 64, CONFIG.HEIGHT - 30);
    }
  }
  // Round 3c — the slag punishment at this wave, on the right of the
  // furnace base: the full price of a hit, in plain numbers.
  if (w.screen === 'playing') {
    const tier = slagTier(w.wave);
    ctx.textAlign = 'right';
    ctx.fillStyle = tier === 3 ? '#ff2e2e' : tier === 2 ? '#ff8a3c' : '#9aa3ad';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(`☠ ${slagThreatLabel(w.wave)}`, CONFIG.WIDTH - 64, CONFIG.HEIGHT - 46);
  }
}

// Embers rising off the furnace mouth. Positions come from (index, time)
// only, so the effect is deterministic and never touches game state.
function drawEmbers(ctx, w) {
  for (let i = 0; i < 26; i++) {
    const x = 120 + ((i * 137 + 53) % (CONFIG.WIDTH - 240));
    const rise = (w.time * (22 + (i % 5) * 7) + i * 61) % 240;
    const y = CONFIG.HEIGHT - CONFIG.FURNACE_HEIGHT + 6 - rise;
    const a = (0.25 + 0.45 * Math.abs(Math.sin(w.time * 2 + i))) * (1 - rise / 260);
    ctx.globalAlpha = Math.max(0, a);
    ctx.fillStyle = i % 3 === 0 ? '#ffd23c' : '#ff7a2e';
    ctx.beginPath();
    ctx.arc(x, y, 1 + (i % 3) * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawShip(ctx, w) {
  const x = w.shipX;
  const y = CONFIG.SHIP_Y;
  // The selected ship skin tints the glow and the engine flame.
  const shipDef = SHIPS[w.ship] || SHIPS.ember;
  // The hull banks into the turn.
  const tilt = Math.max(-0.16, Math.min(0.16, (w.shipX - prevShipX) * 0.012));
  prevShipX = w.shipX;
  const blink = w.invulnT > 0 && Math.floor(w.time * 12) % 2 === 0;
  ctx.save();
  if (blink) ctx.globalAlpha = 0.35;
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.translate(-x, -y);

  // Engine flame: a two-frame pixel sprite, flickering with time. The
  // gradient triangle below is the fallback if the sprite never loaded.
  const flameImg = Math.floor(w.time * 9) % 2 === 0 ? sprites.flame1 : sprites.flame2;
  if (spriteReady(flameImg)) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(flameImg, x - 10, y + 10, 20, 32);
  } else {
    const flameH = 16 + 8 * Math.sin(w.time * 22);
    const fg = ctx.createLinearGradient(0, y + 14, 0, y + 14 + flameH + 12);
    fg.addColorStop(0, '#fff3b0');
    fg.addColorStop(0.5, shipDef.flame);
    fg.addColorStop(1, 'rgba(255, 60, 20, 0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(x - 9, y + 12);
    ctx.lineTo(x, y + 14 + flameH + 10);
    ctx.lineTo(x + 9, y + 12);
    ctx.closePath();
    ctx.fill();
  }

  // Hull: the pixel-art ship sprite, or the procedural hull as fallback.
  if (spriteReady(sprites.ship)) {
    ctx.shadowColor = shipDef.color;
    ctx.shadowBlur = 18;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sprites.ship, x - 32, y - 20, 64, 40);
    ctx.shadowBlur = 0;
  } else {
    ctx.shadowColor = shipDef.color;
    ctx.shadowBlur = 18;
    const hull = ctx.createLinearGradient(0, y - 16, 0, y + 14);
    hull.addColorStop(0, shipDef.flame);
    hull.addColorStop(0.5, shipDef.color);
    hull.addColorStop(1, '#5a1400');
    ctx.fillStyle = hull;
    ctx.beginPath();
    ctx.moveTo(x, y - 18);
    ctx.lineTo(x + 30, y + 6);
    ctx.lineTo(x + 18, y + 14);
    ctx.lineTo(x - 18, y + 14);
    ctx.lineTo(x - 30, y + 6);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;

    // Cockpit.
    ctx.fillStyle = '#bfefff';
    ctx.beginPath();
    ctx.ellipse(x, y - 2, 7, 9, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Shield ring.
  if (w.shield) {
    ctx.strokeStyle = '#7de3ff';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#7de3ff';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(x, y, 42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // Round 4 — the ship's form: every owned boon wears a visible part on
  // top of the pixel-art hull, and every forged synergy adds a
  // whole-ship effect. All procedural canvas, so a missing sprite can
  // never break it; the parts are drawn from the same form model the
  // draft preview and the tests use (world.shipFormParts).
  drawShipParts(ctx, x, y, shipFormParts(w.boons, w.synergies), w.time, shipDef);
  ctx.restore();
}

// The procedural fallback hull path, centred on (x, y) — used for the
// PHANTOM HULL ghost afterimages (the sprite itself is drawn faded when
// it is available, this path is the fallback).
function ghostHull(ctx, x, y, alpha, color) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - 18);
  ctx.lineTo(x + 30, y + 6);
  ctx.lineTo(x + 18, y + 14);
  ctx.lineTo(x - 18, y + 14);
  ctx.lineTo(x - 30, y + 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Draw the visible ship-form parts for a build, centred on (cx, cy) in
    the caller's transform (the in-game call is inside the ship's tilt
    transform; the draft preview calls it scaled). `form` is the object
    world.shipFormParts returns. Pure drawing — never mutates state. */
function drawShipParts(ctx, cx, cy, form, time, shipDef) {
  if (!form) return;
  const parts = form.parts || [];
  const effects = form.effects || [];
  ctx.save();

  // Whole-ship glows first (behind everything else).
  if (parts.includes('fins')) {
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 56);
    g.addColorStop(0, 'rgba(46, 200, 255, 0.22)');
    g.addColorStop(1, 'rgba(46, 200, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 56, 0, Math.PI * 2);
    ctx.fill();
  }
  if (effects.includes('frostglow')) {
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 66);
    g.addColorStop(0, 'rgba(125, 227, 255, 0.34)');
    g.addColorStop(1, 'rgba(125, 227, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 66, 0, Math.PI * 2);
    ctx.fill();
  }

  // PHANTOM HULL: translucent afterimage hulls trailing to the sides.
  if (effects.includes('ghosts')) {
    if (spriteReady(sprites.ship)) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sprites.ship, cx - 32 - 24, cy - 20, 64, 40);
      ctx.globalAlpha = 0.13;
      ctx.drawImage(sprites.ship, cx - 32 + 24, cy - 20, 64, 40);
      ctx.restore();
    } else {
      ghostHull(ctx, cx - 24, cy, 0.22, shipDef.color);
      ghostHull(ctx, cx + 24, cy, 0.13, shipDef.color);
    }
  }

  // SKY REAPER: golden wing blades out to the sides.
  if (effects.includes('blades')) {
    ctx.fillStyle = '#ffd23c';
    ctx.shadowColor = '#ffd23c';
    ctx.shadowBlur = 10;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + s * 28, cy - 2);
      ctx.lineTo(cx + s * 58, cy - 8);
      ctx.lineTo(cx + s * 52, cy + 8);
      ctx.lineTo(cx + s * 28, cy + 8);
      ctx.closePath();
      ctx.fill();
    }
    ctx.shadowBlur = 0;
  }

  // WIDE NET: a wider catch scoop flaring out under the nose.
  if (parts.includes('scoop')) {
    ctx.strokeStyle = '#ff5fa2';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#ff5fa2';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(cx - 46, cy + 2);
    ctx.quadraticCurveTo(cx, cy + 26, cx + 46, cy + 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    for (const dx of [-22, 0, 22]) {
      ctx.beginPath();
      ctx.moveTo(cx + dx, cy + 10);
      ctx.lineTo(cx + dx * 1.4, cy + 20);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  // SWIFT SAILS: gold streamlined tail fins at the rear.
  if (parts.includes('tailfins')) {
    ctx.fillStyle = '#ffd23c';
    ctx.shadowColor = '#ffd23c';
    ctx.shadowBlur = 8;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + s * 18, cy + 8);
      ctx.lineTo(cx + s * 36, cy + 24);
      ctx.lineTo(cx + s * 12, cy + 14);
      ctx.closePath();
      ctx.fill();
    }
    ctx.shadowBlur = 0;
  }

  // COOLANT PLATING: blue cooling fins on the flanks.
  if (parts.includes('fins')) {
    ctx.fillStyle = '#2ec8ff';
    ctx.shadowColor = '#2ec8ff';
    ctx.shadowBlur = 8;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + s * 28, cy - 12);
      ctx.lineTo(cx + s * 46, cy - 4);
      ctx.lineTo(cx + s * 46, cy + 4);
      ctx.lineTo(cx + s * 28, cy + 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.shadowBlur = 0;
  }

  // AEGIS PLATING: a cyan shield dome arched over the top of the hull
  // (a dome, not the full shield ring — the ring means a shield charge
  // is up right now, the dome means the plating is owned).
  if (parts.includes('dome')) {
    ctx.strokeStyle = '#7de3ff';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#7de3ff';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, 40, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 2;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + s * 40, cy);
      ctx.lineTo(cx + s * 36, cy + 10);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  }

  // MAGNET HEART: a pink dashed magnet ring around the hull.
  if (parts.includes('ring')) {
    ctx.strokeStyle = '#ff5fa2';
    ctx.lineWidth = 2.5;
    ctx.shadowColor = '#ff5fa2';
    ctx.shadowBlur = 10;
    ctx.setLineDash([9, 7]);
    ctx.beginPath();
    ctx.arc(cx, cy, 48, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // Two bright arc segments slowly orbiting the ring.
    ctx.lineWidth = 4;
    for (const k of [0, 1]) {
      const a0 = time * 1.1 + k * Math.PI;
      ctx.beginPath();
      ctx.arc(cx, cy, 48, a0, a0 + 0.7);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  }

  // TRACTOR FIELD: a bigger outer ring + rotating pull arcs.
  if (effects.includes('pullring')) {
    ctx.strokeStyle = 'rgba(255, 95, 162, 0.75)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 9]);
    ctx.beginPath();
    ctx.arc(cx, cy, 60, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ff5fa2';
    for (let k = 0; k < 3; k += 1) {
      const a0 = time * 1.6 + (k * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 60, a0, a0 + 0.55);
      ctx.stroke();
    }
  }

  // OVERDRIVE CORE: a pulsing purple energy core in the hull.
  if (parts.includes('core')) {
    const pulse = 6 + 2 * Math.sin(time * 6);
    ctx.fillStyle = '#b44dff';
    ctx.shadowColor = '#b44dff';
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.arc(cx, cy - 2, pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy - 2, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // CRYO OVERDRIVE: frost sparkles drifting around the hull.
  if (effects.includes('frostglow')) {
    ctx.strokeStyle = '#bfefff';
    ctx.lineWidth = 1.5;
    const spots = [[-34, -16], [30, -20], [38, 12], [-38, 10], [0, -30]];
    spots.forEach(([dx, dy], i) => {
      const a = 0.5 + 0.4 * Math.sin(time * 3 + i * 1.7);
      ctx.globalAlpha = a;
      const px = cx + dx;
      const py = cy + dy + Math.sin(time * 2 + i) * 2;
      ctx.beginPath();
      ctx.moveTo(px - 3, py);
      ctx.lineTo(px + 3, py);
      ctx.moveTo(px, py - 3);
      ctx.lineTo(px, py + 3);
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/** Draw the ship as it would look with a given build, centred on
    (cx, cy) at `scale` — the draft-card preview. Hull sprite (or the
    procedural fallback) plus the same form parts the in-game ship wears,
    so the card shows the ship's future form, not just words. */
function drawShipForm(ctx, cx, cy, scale, shipDef, form, time) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  // Soft pad glow so the form reads against the dark card.
  const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 52);
  g.addColorStop(0, 'rgba(255, 122, 46, 0.20)');
  g.addColorStop(1, 'rgba(255, 122, 46, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 52, 0, Math.PI * 2);
  ctx.fill();
  if (spriteReady(sprites.ship)) {
    ctx.shadowColor = shipDef.color;
    ctx.shadowBlur = 14;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sprites.ship, -32, -20, 64, 40);
    ctx.shadowBlur = 0;
  } else {
    ctx.shadowColor = shipDef.color;
    ctx.shadowBlur = 14;
    const hull = ctx.createLinearGradient(0, -16, 0, 14);
    hull.addColorStop(0, shipDef.flame);
    hull.addColorStop(0.5, shipDef.color);
    hull.addColorStop(1, '#5a1400');
    ctx.fillStyle = hull;
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(30, 6);
    ctx.lineTo(18, 14);
    ctx.lineTo(-18, 14);
    ctx.lineTo(-30, 6);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#bfefff';
    ctx.beginPath();
    ctx.ellipse(0, -2, 7, 9, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  drawShipParts(ctx, 0, 0, form, time, shipDef);
  ctx.restore();
}

/** Icon for a repeatable draft card (no ship form to preview): a scrap
    cache is a stack of coins on a crate, a hull patch is a repair cross.
    Procedural, centred on (cx, cy). */
function drawDraftIcon(ctx, cx, cy, id) {
  ctx.save();
  ctx.translate(cx, cy);
  if (id === 'scrap') {
    ctx.fillStyle = '#5a5148';
    ctx.strokeStyle = '#9aa3ad';
    ctx.lineWidth = 2;
    ctx.fillRect(-20, -6, 40, 26);
    ctx.strokeRect(-20, -6, 40, 26);
    ctx.beginPath();
    ctx.moveTo(-20, 7);
    ctx.lineTo(20, 7);
    ctx.stroke();
    ctx.fillStyle = '#ffd23c';
    ctx.shadowColor = '#ffd23c';
    ctx.shadowBlur = 8;
    for (const [dx, dy] of [[-10, -14], [8, -16], [0, -24]]) {
      ctx.beginPath();
      ctx.arc(dx, dy, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#a86f00';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  } else {
    // repair: a green repair cross in a ring.
    ctx.strokeStyle = '#3dff7a';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#3dff7a';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(0, 0, 24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#3dff7a';
    ctx.fillRect(-4, -14, 8, 28);
    ctx.fillRect(-14, -4, 28, 8);
  }
  ctx.restore();
}

function drawMeteorite(ctx, m, w) {
  const type = METEOR_TYPES[m.id];
  const time = w ? w.time : 0;
  ctx.save();
  ctx.translate(m.x, m.y);
  ctx.shadowColor = type.glow;
  ctx.shadowBlur = 16;

  // Motion streak above the rock.
  ctx.strokeStyle = type.glow;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -m.r - 26);
  ctx.lineTo(0, -m.r - 4);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Pixel-art sprite when loaded; the procedural shapes below are the
  // fallback if a sprite file is missing.
  const img = sprites[m.id];
  if (spriteReady(img)) {
    const pulse = m.id === 'purple' ? 1 + 0.14 * Math.sin(m.wobble * 2) : 1;
    const size = (m.r * 2 + 14) * pulse;
    ctx.rotate(m.id === 'red' || m.id === 'gold' || m.id === 'gray' ? m.rot : m.rot * 0.4);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, -size / 2, -size / 2, size, size);
  } else if (m.id === 'blue' || m.id === 'green') {
    // Crystal: a diamond.
    ctx.rotate(m.rot * 0.4);
    ctx.fillStyle = type.color;
    ctx.beginPath();
    ctx.moveTo(0, -m.r - 4);
    ctx.lineTo(m.r * 0.75, 0);
    ctx.lineTo(0, m.r + 4);
    ctx.lineTo(-m.r * 0.75, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.moveTo(0, -m.r - 4);
    ctx.lineTo(m.r * 0.35, 0);
    ctx.lineTo(0, m.r + 4);
    ctx.lineTo(-m.r * 0.35, 0);
    ctx.closePath();
    ctx.fill();
  } else if (m.id === 'purple') {
    // Volatile core: pulsing orb with spikes.
    const pulse = 1 + 0.14 * Math.sin(m.wobble * 2);
    ctx.fillStyle = type.color;
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + m.rot;
      const rr = m.r * pulse * (k % 2 === 0 ? 1.25 : 0.8);
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, m.r * 0.32, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Rock: jagged polygon, deterministic from rotation.
    ctx.rotate(m.rot);
    ctx.fillStyle = type.color;
    ctx.beginPath();
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      const rr = m.r * (0.78 + 0.22 * Math.sin(k * 2.7 + m.rot));
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    // Craters.
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.arc(-m.r * 0.3, -m.r * 0.2, m.r * 0.22, 0, Math.PI * 2);
    ctx.arc(m.r * 0.35, m.r * 0.3, m.r * 0.16, 0, Math.PI * 2);
    ctx.fill();
    if (m.id === 'gold') {
      ctx.fillStyle = '#fff6c0';
      ctx.font = `bold ${Math.round(m.r)}px monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('$', 0, 1);
    }
    if (m.id === 'gray') {
      ctx.strokeStyle = '#5d646d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-m.r * 0.5, m.r * 0.1);
      ctx.lineTo(0, -m.r * 0.2);
      ctx.lineTo(m.r * 0.5, m.r * 0.35);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Round 3 — every meteorite carries a readable glyph, drawn unrotated on
  // top of the sprite or the shape, so colour is never the only channel.
  // Slag is unmistakably dangerous: a red skull, a flashing red ring, and
  // a rotating dashed outer ring — constant motion that reads as "live
  // danger", never as a collectible. Heavy slag (wave 10+) is bigger, its
  // rings are thicker and faster, and it wears a HEAVY label.
  ctx.save();
  ctx.translate(m.x, m.y);
  if (m.id === 'gray') {
    const pulse = 0.55 + 0.45 * Math.sin(time * (m.heavy ? 12 : 8));
    const ringR = m.heavy ? m.r + 12 : m.r + 9;
    ctx.strokeStyle = `rgba(255, 46, 46, ${pulse})`;
    ctx.lineWidth = m.heavy ? 5 : 3;
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255, 46, 46, ${pulse * 0.6})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 8]);
    ctx.lineDashOffset = -time * 30;
    ctx.beginPath();
    ctx.arc(0, 0, ringR + 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // Round 3e — a splitter is a big cracked boulder: a white dashed ring
  // and a ✹ glyph, so it never reads as an ordinary red.
  if (m.split) {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 6]);
    ctx.lineDashOffset = time * 20;
    ctx.beginPath();
    ctx.arc(0, 0, m.r + 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.font = `bold ${Math.round(m.r + (m.heavy ? 6 : 2))}px monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 4;
  ctx.fillStyle = m.id === 'gray' ? '#ff2e2e' : '#ffffff';
  ctx.fillText(m.split ? '✹' : type.glyph, 0, 1);
  if (m.heavy) {
    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = '#ff2e2e';
    ctx.fillText(t('meteor.heavy'), 0, m.r + 24);
  }
  ctx.restore();
}

// Round 3 — slag warnings: a gray slag lined up with the ship and still
// falling toward it gets a flashing red dashed lane down to the ship and a
// "⚠ SLAG!" marker, so the player sees the hit coming instead of being
// surprised by it. Returns whether any slag is threatening the ship.
function drawSlagWarnings(ctx, w) {
  const shipY = CONFIG.SHIP_Y;
  let threatened = false;
  for (const m of w.meteorites) {
    if (m.id !== 'gray') continue;
    const dx = m.x - w.shipX;
    if (Math.abs(dx) < 140 && m.y < shipY - 10 && m.y > 90) {
      threatened = true;
      const pulse = 0.35 + 0.3 * Math.sin(w.time * 9);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 46, 46, ${pulse})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 10]);
      ctx.lineDashOffset = -w.time * 60;
      ctx.beginPath();
      ctx.moveTo(m.x, m.y + m.r + 18);
      ctx.lineTo(m.x, shipY - 30);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = 'bold 15px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = `rgba(255, 46, 46, ${0.6 + 0.4 * Math.sin(w.time * 9)})`;
      ctx.fillText(t('hud.slagWarn'), m.x, shipY - 46);
      ctx.restore();
    }
  }
  return threatened;
}

// Round 3e — boss barrage telegraphs: a flashing red marker on the
// ship's line and a dashed lane from the boss, showing exactly where a
// bolt will land — the warning IS the fairness.
function drawTelegraph(ctx, tg, w) {
  const pulse = 0.5 + 0.5 * Math.sin(w.time * 14);
  ctx.save();
  ctx.strokeStyle = `rgba(255, 60, 20, ${0.35 + 0.35 * pulse})`;
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 8]);
  ctx.lineDashOffset = -w.time * 80;
  ctx.beginPath();
  ctx.moveTo(tg.x, 150);
  ctx.lineTo(tg.x, CONFIG.SHIP_Y - 34);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = `rgba(255, 46, 46, ${0.6 + 0.4 * pulse})`;
  ctx.fillText('▼', tg.x, CONFIG.SHIP_Y - 48);
  ctx.beginPath();
  ctx.strokeStyle = `rgba(255, 46, 46, ${0.5 + 0.5 * pulse})`;
  ctx.lineWidth = 3;
  ctx.arc(tg.x, CONFIG.SHIP_Y, 26 + 6 * pulse, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// Round 3e — a boss bolt: an orange fireball with a ✦ core.
function drawBolt(ctx, b, w) {
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.shadowColor = '#ff5a1e';
  ctx.shadowBlur = 16;
  ctx.fillStyle = '#ff7a2e';
  ctx.beginPath();
  ctx.arc(0, 0, b.r + 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffd23c';
  ctx.beginPath();
  ctx.arc(0, 0, b.r - 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = 'bold 13px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('✦', 0, 1);
  ctx.restore();
}

// Round 3e — the meltdown countdown: a big ticking number with a
// draining bar, dead centre above the banner. The deadline is the
// tension — the player watches it while they vent or hunt for blue.
function drawCountdown(ctx, w) {
  if (w.meltdownT === null || w.meltdownT === undefined) return;
  const secs = Math.max(0, Math.ceil(w.meltdownT));
  const pulse = 0.6 + 0.4 * Math.sin(w.time * 10);
  const frac = Math.max(0, Math.min(1, w.meltdownT / CONFIG.MELTDOWN_COUNTDOWN));
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#ff0000';
  ctx.shadowBlur = 26;
  fitFont(ctx, t('hud.countdownTitle', { s: secs }), 40, 'bold', CONFIG.WIDTH - 60);
  ctx.fillStyle = `rgba(255, 46, 46, ${pulse})`;
  ctx.fillText(t('hud.countdownTitle', { s: secs }), CONFIG.WIDTH / 2, 178);
  ctx.shadowBlur = 0;
  const bw = 300;
  const bx = (CONFIG.WIDTH - bw) / 2;
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  roundRect(ctx, bx - 2, 200 - 2, bw + 4, 12, 6);
  ctx.fill();
  ctx.fillStyle = secs <= 2 ? '#ff2e2e' : '#ff8a3c';
  if (frac > 0) {
    roundRect(ctx, bx, 200, bw * frac, 8, 4);
    ctx.fill();
  }
  ctx.font = 'bold 12px monospace';
  ctx.fillStyle = '#ffffff';
  fitFont(ctx, t('hud.countdownSub'), 12, 'bold', CONFIG.WIDTH - 60);
  ctx.fillText(t('hud.countdownSub'), CONFIG.WIDTH / 2, 224);
  ctx.restore();
}

// Round 3 — a coloured glow creeping in from the screen edges (radial
// vignette, transparent in the middle). `rgb` is "r,g,b", `alpha` the edge
// strength.
function drawVignette(ctx, rgb, alpha) {
  const g = ctx.createRadialGradient(
    CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2, 180,
    CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2, 560);
  g.addColorStop(0, `rgba(${rgb},0)`);
  g.addColorStop(1, `rgba(${rgb},${Math.max(0, Math.min(0.6, alpha))})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
}

// Round 3 — the pulsing danger label under the HUD: DANGER while the core
// runs hot, CRITICAL on the last life / near meltdown.
function drawDangerLabel(ctx, w, text, color) {
  const pulse = 0.6 + 0.4 * Math.sin(w.time * 8);
  ctx.save();
  ctx.font = 'bold 15px monospace';
  const tw = ctx.measureText(text).width + 28;
  const x = (CONFIG.WIDTH - tw) / 2;
  const y = 196;
  ctx.fillStyle = 'rgba(5, 6, 16, 0.78)';
  roundRect(ctx, x, y, tw, 26, 8);
  ctx.fill();
  ctx.globalAlpha = pulse;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, tw, 26, 8);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, CONFIG.WIDTH / 2, y + 13);
  ctx.restore();
}

// The Forge Warden: a giant spiky slag beast with a glowing purple core.
// The core shrinks as it takes hits, so its remaining HP reads at a glance.
// The Cinder Serpent: a segmented fire-serpent slithering in a sine wave.
// Drawn procedurally (glowing segments trailing the head) so it reads
// clearly apart from the Warden's single spiky body.
function drawSerpent(ctx, w) {
  const b = w.boss;
  if (!b || b.kind !== 'serpent') return;
  const y = b.y || CONFIG.SERPENT_Y;
  const segN = 10;
  ctx.save();
  // Body segments, trailing behind the head along the sine path.
  for (let i = segN - 1; i >= 0; i--) {
    const sx = b.x - b.dir * i * 26;
    const sy = y + Math.sin(b.t * 2.2 - i * 0.55) * 42;
    const r = 10 + (segN - i) * 1.1;
    ctx.fillStyle = i % 2 === 0 ? '#ff7a2e' : '#ff2e2e';
    ctx.shadowColor = '#ff5a1e';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 210, 60, 0.85)';
    ctx.beginPath();
    ctx.arc(sx, sy, r * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }
  // Head: bigger, with eyes and a gold weak-point glint.
  ctx.fillStyle = '#ff5a1e';
  ctx.shadowColor = '#ff8a3c';
  ctx.shadowBlur = 22;
  ctx.beginPath();
  ctx.arc(b.x, y, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  const eyeY = y - 6;
  const eyeDX = 9;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(b.x - eyeDX, eyeY, 5, 0, Math.PI * 2);
  ctx.arc(b.x + eyeDX, eyeY, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#101018';
  ctx.beginPath();
  ctx.arc(b.x - eyeDX + b.dir * 2, eyeY, 2.4, 0, Math.PI * 2);
  ctx.arc(b.x + eyeDX + b.dir * 2, eyeY, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffd23c';
  ctx.beginPath();
  ctx.arc(b.x, y + 10, 5 + 1.5 * Math.sin(w.time * 6), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // HP bar above the serpent.
  const bw = 130;
  const bx = b.x - bw / 2;
  const by = y - 58;
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  roundRect(ctx, bx - 2, by - 2, bw + 4, 12, 4);
  ctx.fill();
  ctx.fillStyle = '#ffd23c';
  const fw = Math.max(0, (b.hp / b.maxHp) * bw);
  if (fw > 0) {
    roundRect(ctx, bx, by, fw, 8, 3);
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 10px monospace';
  ctx.fillStyle = '#ffd23c';
  ctx.fillText(t('boss.serpent'), b.x, by - 10);
}

function drawBoss(ctx, w) {
  const b = w.boss;
  if (!b || b.kind === 'serpent') return;
  const x = b.x;
  const y = CONFIG.BOSS_Y;
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = '#b44dff';
  ctx.shadowBlur = 26;
  // Pixel-art body sprite; the spiky polygon below is the fallback.
  if (spriteReady(sprites.boss)) {
    ctx.imageSmoothingEnabled = false;
    const size = CONFIG.BOSS_R * 2 + 16;
    ctx.drawImage(sprites.boss, -size / 2, -size / 2, size, size);
  } else {
    ctx.fillStyle = '#3a3f4a';
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 + w.time * 0.15;
      const rr = CONFIG.BOSS_R * (k % 2 === 0 ? 1.15 : 0.8);
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.shadowBlur = 0;
  const coreR = (10 + 14 * (b.hp / b.maxHp)) * (1 + 0.12 * Math.sin(w.time * 5));
  ctx.fillStyle = '#b44dff';
  ctx.shadowColor = '#d68dff';
  ctx.shadowBlur = 20;
  ctx.beginPath();
  ctx.arc(0, 0, coreR, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, coreR * 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // HP bar above the boss.
  const bw = 130;
  const bx = x - bw / 2;
  const by = y - CONFIG.BOSS_R - 26;
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  roundRect(ctx, bx - 2, by - 2, bw + 4, 12, 4);
  ctx.fill();
  ctx.fillStyle = '#b44dff';
  const fw = Math.max(0, (b.hp / b.maxHp) * bw);
  if (fw > 0) {
    roundRect(ctx, bx, by, fw, 8, 3);
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 10px monospace';
  ctx.fillStyle = '#d68dff';
  ctx.fillText(t('boss.warden'), x, by - 10);
}

function drawPowerup(ctx, p) {
  const def = POWERUP_TYPES[p.id];
  const bob = Math.sin(p.t * 5) * 3;
  ctx.save();
  ctx.translate(p.x, p.y + bob);
  ctx.shadowColor = def.color;
  ctx.shadowBlur = 16;
  // Pixel-art badge; the ring + glyph below is the fallback.
  if (spriteReady(sprites[p.id])) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sprites[p.id], -18, -18, 36, 36);
  } else {
    ctx.fillStyle = 'rgba(8, 10, 24, 0.9)';
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = def.color;
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const glyph = { shield: 'S', magnet: 'M', slow: '◷', double: '×2', life: '♥' }[p.id] || '?';
    ctx.fillText(glyph, 0, 1);
  }
  ctx.shadowBlur = 0;
  // Round 3 — the badge's name and effect, printed under it, so what a
  // power-up does is obvious at a glance instead of a mystery glyph.
  // Translated via the i18n dictionary (not the English config strings),
  // shrunk to fit so long German/French blurbs stay under the badge.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = def.color;
  fitFont(ctx, powerupName(p.id), 10, 'bold', 120);
  ctx.fillText(powerupName(p.id), 0, 28);
  ctx.fillStyle = '#e8eef5';
  fitFont(ctx, powerupBlurb(p.id), 9, '', 200);
  ctx.fillText(powerupBlurb(p.id), 0, 41);
  ctx.restore();
}

function drawParticles(ctx, w) {
  for (const p of w.particles) {
    const a = 1 - p.t / p.life;
    ctx.globalAlpha = Math.max(0, a);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawFloaters(ctx, w) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const f of w.floaters) {
    const a = 1 - f.t / f.life;
    ctx.globalAlpha = Math.max(0, a);
    ctx.font = 'bold 15px monospace';
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
}

// ---- HUD -----------------------------------------------------------------

function heatColor(heat) {
  if (heat < 40) return '#3dff7a';
  if (heat < 65) return '#ffd23c';
  if (heat < 85) return '#ff8a3c';
  return '#ff2e2e';
}

/** Canvas-space rectangle of the HUD music toggle button (shared with clicks). */
export function musicButtonRect() {
  return { x: 848, y: 56, w: 96, h: 22 };
}

function drawHUD(ctx, w, ui) {
  // Top bar.
  ctx.fillStyle = 'rgba(5, 6, 16, 0.82)';
  ctx.fillRect(0, 0, CONFIG.WIDTH, 88);
  ctx.fillStyle = 'rgba(255, 122, 46, 0.35)';
  ctx.fillRect(0, 88, CONFIG.WIDTH, 2);

  // Lives, top-left — with a breaking-heart animation when one was just
  // lost, so the decrement itself is an event the eye cannot miss.
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 22px monospace';
  ctx.fillStyle = '#ff6b81';
  let hearts = '';
  for (let i = 0; i < w.lives; i++) hearts += '♥';
  ctx.fillText(hearts || '—', 16, 24);
  if (w.lifeLostT > 0 && w.livesBeforeHit !== null && w.livesBeforeHit > w.lives) {
    const a = Math.max(0, w.lifeLostT / CONFIG.LIFE_LOST_FLASH);
    const lostX = 16 + ctx.measureText(hearts).width + 8;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = '#ff2e2e';
    ctx.font = 'bold 22px monospace';
    ctx.fillText('💔', lostX, 24);
    ctx.font = 'bold 13px monospace';
    ctx.fillText(t('life.lostOne', { n: 1 }), lostX + 30, 24);
    ctx.restore();
  }
  ctx.font = 'bold 11px monospace';
  ctx.fillStyle = '#9aa3ad';
  ctx.fillText(t('hud.lives'), 16, 46);
  // Last life: a pulsing warning under the hearts.
  if (w.lives === 1 && w.screen === 'playing') {
    const pulse = 0.6 + 0.4 * Math.sin(w.time * 8);
    ctx.fillStyle = `rgba(255, 46, 46, ${pulse})`;
    ctx.font = 'bold 12px monospace';
    ctx.fillText(t('hud.lastLife'), 16, 62);
  }
  // Round 3c — the slag punishment tier, always visible: the stakes rise
  // with the wave, and the player can see exactly what a hit costs.
  const tier = slagTier(w.wave);
  const tierPulse = tier === 3 ? 0.6 + 0.4 * Math.sin(w.time * 8) : 1;
  ctx.fillStyle = tier === 3
    ? `rgba(255, 46, 46, ${tierPulse})`
    : tier === 2 ? '#ff8a3c' : '#9aa3ad';
  ctx.font = 'bold 11px monospace';
  ctx.fillText(t('hud.danger', { n: tier }), 16, 80);

  // Score, centred at top.
  ctx.textAlign = 'center';
  ctx.font = 'bold 26px monospace';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(w.score.toLocaleString('en-US'), CONFIG.WIDTH / 2, 22);
  ctx.font = 'bold 12px monospace';
  ctx.fillStyle = w.multiplier > 1 ? '#ffd23c' : '#9aa3ad';
  let comboTxt = w.multiplier > 1
    ? t('hud.combo', { m: w.multiplier, s: w.streak })
    : t('hud.combo1');
  // Furnace chain: same colour in a row pays a bonus — shown next to the combo.
  if (w.chainLen >= 2 && w.chainColor) {
    const chainPct = w.chainLen >= 8 ? 100 : w.chainLen >= 5 ? 50 : w.chainLen >= 3 ? 25 : 0;
    comboTxt += `  ·  ${t('hud.chain', { n: w.chainLen, color: colorName(w.chainColor), pct: chainPct ? ` +${chainPct}%` : '' })}`;
  }
  ctx.fillText(comboTxt, CONFIG.WIDTH / 2, 44);

  // Wave + objective, top-right.
  ctx.textAlign = 'right';
  ctx.font = 'bold 20px monospace';
  ctx.fillStyle = '#ffb03c';
  ctx.fillText(t('hud.wave', { n: w.wave }), CONFIG.WIDTH - 16, 22);
  ctx.fillStyle = '#e8eef5';
  const o = w.objective;
  fitFont(ctx, `${o.label}  ${o.progress}/${o.target}`, 11, 'bold', 420);
  ctx.fillText(`${o.label}  ${o.progress}/${o.target}`, CONFIG.WIDTH - 16, 44);

  // Heat bar — the survival number, prominent and centred.
  const barW = 540;
  const barX = (CONFIG.WIDTH - barW) / 2;
  const barY = 58;
  const barH = 20;
  const heat = w.heat;
  const reds = redsUntilMeltdown(heat, w.flare === 'active');
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  roundRect(ctx, barX - 3, barY - 3, barW + 6, barH + 6, 6);
  ctx.fill();
  const fill = ctx.createLinearGradient(barX, 0, barX + barW, 0);
  fill.addColorStop(0, '#3dff7a');
  fill.addColorStop(0.5, '#ffd23c');
  fill.addColorStop(0.8, '#ff8a3c');
  fill.addColorStop(1, '#ff2e2e');
  ctx.fillStyle = fill;
  const fw = Math.max(0, (heat / CONFIG.HEAT_MAX) * barW);
  if (fw > 0) {
    roundRect(ctx, barX, barY, fw, barH, 4);
    ctx.fill();
  }
  // Meltdown line at 100%.
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(barX + barW - 1, barY);
  ctx.lineTo(barX + barW - 1, barY + barH);
  ctx.stroke();

  ctx.textAlign = 'center';
  // Round 3e — while the countdown runs, the heat bar says the deadline,
  // not the red count: the player is racing the clock, not the next red.
  const heatTxt = (w.meltdownT !== null && w.meltdownT !== undefined)
    ? t('hud.countdown', { s: Math.max(0, Math.ceil(w.meltdownT)) })
    : (reds === 1 ? t('hud.heatOne', { n: Math.round(heat) }) : t('hud.heatMany', { n: Math.round(heat), r: reds }));
  fitFont(ctx, heatTxt, 13, 'bold', barW - 10);
  const textY = barY + barH / 2;
  // Light text over the unfilled (dark) part of the bar…
  ctx.fillStyle = '#ffffff';
  ctx.fillText(heatTxt, barX + barW / 2, textY);
  // …dark text clipped to the filled part, so the label stays readable
  // on both sides of the fill edge at any heat level.
  if (fw > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(barX, barY, fw, barH);
    ctx.clip();
    ctx.fillStyle = '#101018';
    ctx.fillText(heatTxt, barX + barW / 2, textY);
    ctx.restore();
  }
  // Round 3e — a furnace surge pulses an orange frame around the heat bar.
  if (w.crisis && w.crisis.kind === 'surge') {
    const pulse = 0.5 + 0.5 * Math.sin(w.time * 8);
    ctx.strokeStyle = `rgba(255, 90, 20, ${0.4 + 0.5 * pulse})`;
    ctx.lineWidth = 3;
    roundRect(ctx, barX - 3, barY - 3, barW + 6, barH + 6, 6);
    ctx.stroke();
  }

  // Active effect chips + vent status, under the heat bar.
  ctx.font = 'bold 11px monospace';
  const chips = [];
  const diffDef = DIFFICULTY[w.difficulty] || DIFFICULTY.normal;
  chips.push([`🎚 ${t('diff.' + w.difficulty)}`, diffDef.color]);
  // Round 3e — a live crisis gets the first chip: name + seconds left.
  if (w.crisis) {
    const left = Math.max(0, Math.ceil(w.crisis.t));
    chips.push(w.crisis.kind === 'shower'
      ? [t('hud.shower', { n: left }), '#ff8a3c']
      : [t('hud.surge', { n: left }), '#ff5a1e']);
  }
  if (w.flawlessStreak >= 2) chips.push([t('hud.flawless', { n: w.flawlessStreak }), '#ff8a3c']);
  if (w.shield) chips.push([t('hud.shield'), '#7de3ff']);
  if (w.magnetT > 0) chips.push([t('hud.magnet', { n: Math.ceil(w.magnetT) }), '#ff5fa2']);
  if (w.slowT > 0) chips.push([t('hud.slow', { n: Math.ceil(w.slowT) }), '#8dffb0']);
  if (w.doubleT > 0) chips.push([t('hud.double', { n: Math.ceil(w.doubleT) }), '#ffd23c']);
  if (w.feverT > 0) chips.push([t('hud.fever', { n: Math.ceil(w.feverT) }), '#ffd23c']);
  for (const sid of Object.keys(w.synergies || {})) {
    if (w.synergies[sid] && SYNERGIES[sid]) chips.push([`⚡ ${synergyName(sid)}`, '#d68dff']);
  }
  if (w.flare === 'active') chips.push([t('hud.flare'), '#ff5a1e']);
  else if (w.flare === 'warning') chips.push([t('hud.flareWarn'), '#ff5a1e']);
  const ventTxt = w.ventCooldown > 0
    ? t('hud.vent', { n: Math.ceil(w.ventCooldown) })
    : t('hud.ventReady');
  chips.push([ventTxt, w.ventCooldown > 0 ? '#9aa3ad' : '#7de3ff']);
  let chipX = 16;
  ctx.textAlign = 'left';
  for (const [txt, color] of chips) {
    const tw = ctx.measureText(txt).width + 16;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(ctx, chipX, 96, tw, 20, 10);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillText(txt, chipX + 8, 107);
    chipX += tw + 8;
    if (chipX > CONFIG.WIDTH - 120) break;
  }

  // Music toggle button — top-right, under the objective line. Clickable
  // (main.js hit-tests it) and mirrored by the DOM button below the canvas.
  const mb = musicButtonRect();
  const musicOn = !!(ui && ui.musicOn);
  ctx.fillStyle = musicOn ? 'rgba(46, 200, 255, 0.22)' : 'rgba(0,0,0,0.55)';
  roundRect(ctx, mb.x, mb.y, mb.w, mb.h, 10);
  ctx.fill();
  ctx.strokeStyle = musicOn ? '#2ec8ff' : '#5d646d';
  ctx.lineWidth = 1.5;
  roundRect(ctx, mb.x, mb.y, mb.w, mb.h, 10);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.font = 'bold 11px monospace';
  ctx.fillStyle = musicOn ? '#7de3ff' : '#9aa3ad';
  ctx.fillText(musicOn ? t('hud.musicOn') : t('hud.musicOff'), mb.x + mb.w / 2, mb.y + mb.h / 2 + 0.5);

  // Boss bar — whichever boss is up, with its name and weakness in one line.
  if (w.boss) {
    const isSerpent = w.boss.kind === 'serpent';
    const bw = 460;
    const bx = (CONFIG.WIDTH - bw) / 2;
    const by = 122;
    const bh = 16;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    roundRect(ctx, bx - 3, by - 3, bw + 6, bh + 6, 6);
    ctx.fill();
    ctx.fillStyle = isSerpent ? '#ffd23c' : '#b44dff';
    const fw = Math.max(0, (w.boss.hp / w.boss.maxHp) * bw);
    if (fw > 0) {
      roundRect(ctx, bx, by, fw, bh, 4);
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    const bossLabel = t('hud.bossBar', {
      boss: isSerpent ? t('boss.serpent') : t('boss.warden'),
      hp: w.boss.hp, max: w.boss.maxHp,
      weak: isSerpent ? t('boss.weakGold') : t('boss.weakPurple'),
    });
    fitFont(ctx, bossLabel, 11, 'bold', 440);
    ctx.fillText(bossLabel, bx + bw / 2, by + bh / 2);
  }
}

function drawBanner(ctx, w) {
  if (!w.banner) return;
  const b = w.banner;
  // Banner kinds: life = big red, danger = orange-red alarm,
  // close = gold for a survived close call, default = white/gold.
  const style = b.kind === 'life'
    ? { size: 54, color: '#ff4d4d', shadow: '#ff0000', sub: '#ffffff', outline: true }
    : b.kind === 'danger'
      ? { size: 44, color: '#ff8a3c', shadow: '#ff2e2e', sub: '#ffffff', outline: false }
      : b.kind === 'close'
        ? { size: 44, color: '#ffd23c', shadow: '#ff7a2e', sub: '#ffffff', outline: false }
        : { size: 44, color: '#ffffff', shadow: '#ff7a2e', sub: '#ffd23c', outline: false };
  const pop = b.t < 0.18 ? 0.7 + (b.t / 0.18) * 0.3 : 1;
  const alpha = b.t > b.life - 0.4 ? Math.max(0, (b.life - b.t) / 0.4) : 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(CONFIG.WIDTH / 2, 250);
  ctx.scale(pop, pop);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = style.shadow;
  ctx.shadowBlur = b.kind === 'life' ? 34 : 26;
  fitFont(ctx, b.text, style.size, 'bold', CONFIG.WIDTH - 40);
  ctx.fillStyle = style.color;
  // White outline so the big red text reads on any background.
  if (style.outline) {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2;
    ctx.strokeText(b.text, 0, 0);
  }
  ctx.fillText(b.text, 0, 0);
  ctx.shadowBlur = 0;
  fitFont(ctx, b.sub, 16, 'bold', CONFIG.WIDTH - 80);
  ctx.fillStyle = style.sub;
  ctx.fillText(b.sub, 0, 40);
  ctx.restore();
}

// ---- between-wave draft ----------------------------------------------------
// Round 4: cards are taller so each one can show the ship's future form
// on top (a picture of what the ship becomes with that upgrade), with
// the name and blurb below. The preview area is 100px tall because the
// form's rings reach radius 60 (tractor pull-ring) around the ship
// centre — the name sits below the rings, never under them. Card bottom
// (218 + 232 = 450) stays well above the furnace top (548).
const DRAFT_CARD_W = 260;
const DRAFT_CARD_H = 232;
const DRAFT_CARD_Y = 218;
const DRAFT_CARD_GAP = 18;

/** Canvas-space rectangles of the three draft cards (shared with clicks). */
export function draftCardRects() {
  const total = DRAFT_CARD_W * 3 + DRAFT_CARD_GAP * 2;
  const x0 = (CONFIG.WIDTH - total) / 2;
  return [0, 1, 2].map((i) => ({
    x: x0 + i * (DRAFT_CARD_W + DRAFT_CARD_GAP),
    y: DRAFT_CARD_Y, w: DRAFT_CARD_W, h: DRAFT_CARD_H,
  }));
}

function wrapLines(ctx, text, maxW) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawDraft(ctx, w) {
  if (!w.draft) return;
  ctx.fillStyle = 'rgba(5, 3, 12, 0.66)';
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#ff7a2e';
  ctx.shadowBlur = 18;
  fitFont(ctx, t('draft.title'), 30, 'bold', CONFIG.WIDTH - 40);
  ctx.fillStyle = '#ffd23c';
  ctx.fillText(t('draft.title'), CONFIG.WIDTH / 2, 168);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#e8eef5';
  fitFont(ctx, t('draft.sub'), 14, 'bold', CONFIG.WIDTH - 40);
  ctx.fillText(t('draft.sub'), CONFIG.WIDTH / 2, 196);
  const rects = draftCardRects();
  w.draft.forEach((id, i) => {
    const def = BOONS[id];
    const r = rects[i];
    ctx.fillStyle = 'rgba(12, 10, 28, 0.95)';
    roundRect(ctx, r.x, r.y, r.w, r.h, 12);
    ctx.fill();
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 2.5;
    roundRect(ctx, r.x, r.y, r.w, r.h, 12);
    ctx.stroke();
    // Round 4 — the ship's future form, on top of the card: the preview
    // shows the build WITH this boon (owned boons + candidate, plus the
    // synergy it would forge), so the upgrade's purpose reads at a
    // glance. Repeatables get a fitting icon instead of a ship.
    const shipDef = SHIPS[w.ship] || SHIPS.ember;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    roundRect(ctx, r.x + 10, r.y + 8, r.w - 20, 100, 8);
    ctx.fill();
    if (def.repeatable) {
      drawDraftIcon(ctx, r.x + r.w / 2, r.y + 58, id);
    } else {
      const form = previewFormParts(w.boons, w.synergies, id);
      drawShipForm(ctx, r.x + r.w / 2, r.y + 56, 1.0, shipDef, form, w.time);
    }
    // Key hint, top-left corner of the card.
    ctx.fillStyle = def.color;
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`[${i + 1}]`, r.x + 14, r.y + 18);
    ctx.textAlign = 'center';
    fitFont(ctx, boonName(id), 17, 'bold', r.w - 28);
    ctx.fillText(boonName(id), r.x + r.w / 2, r.y + 126);
    // Blurb: translated text runs longer — shrink to 12px if it wraps
    // past 3 lines, and truncate (with …) so it never collides with the
    // synergy tag at the bottom of the card.
    const synId = wouldSynergizeFor(w.boons, w.synergies, id);
    const maxBlurbLines = synId ? 3 : 4;
    ctx.fillStyle = '#e8eef5';
    ctx.font = '13px monospace';
    let blurbLines = wrapLines(ctx, boonBlurb(id), r.w - 28);
    let blurbSize = 13;
    let blurbH = 19;
    if (blurbLines.length > 3) {
      ctx.font = '12px monospace';
      blurbLines = wrapLines(ctx, boonBlurb(id), r.w - 28);
      blurbSize = 12;
      blurbH = 18;
    }
    if (blurbLines.length > maxBlurbLines) {
      blurbLines = blurbLines.slice(0, maxBlurbLines);
      blurbLines[maxBlurbLines - 1] = blurbLines[maxBlurbLines - 1].replace(/\s*\S*$/, '…');
    }
    ctx.font = `${blurbSize}px monospace`;
    blurbLines.forEach((l, li) => ctx.fillText(l, r.x + r.w / 2, r.y + 150 + li * blurbH));
    // If picking this boon completes a synergy, say so on the card.
    if (synId && SYNERGIES[synId]) {
      ctx.fillStyle = SYNERGIES[synId].color;
      ctx.font = 'bold 12px monospace';
      ctx.fillText(t('draft.synergy', { name: synergyName(synId) }), r.x + r.w / 2, r.y + r.h - 14);
    }
  });
}

// Tutorial step text comes from the dictionary (one key per step), so a
// language switch re-renders it immediately — never a frozen string.
function tutorialStepText(step) {
  return t('hud.tut' + (Math.min(step, 3) + 1));
}

function drawGuidance(ctx, w) {
  // Step-by-step tutorial (wave 1, first run): one instruction at a time.
  if (w.tutorial && w.tutorial.active && !w.tutorial.done) {
    const step = Math.min(w.tutorial.step, 3);
    const pulse = 0.6 + 0.4 * Math.sin(w.time * 5);
    ctx.save();
    ctx.fillStyle = 'rgba(5, 6, 16, 0.88)';
    roundRect(ctx, 110, 128, CONFIG.WIDTH - 220, 44, 8);
    ctx.fill();
    ctx.strokeStyle = `rgba(255, 210, 60, ${pulse})`;
    ctx.lineWidth = 2;
    roundRect(ctx, 110, 128, CONFIG.WIDTH - 220, 44, 8);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 14px monospace';
    ctx.fillStyle = '#ffd23c';
    fitFont(ctx, t('hud.tutorial', { n: step + 1 }), 14, 'bold', CONFIG.WIDTH - 260);
    ctx.fillText(t('hud.tutorial', { n: step + 1 }), CONFIG.WIDTH / 2, 143);
    ctx.font = 'bold 13px monospace';
    ctx.fillStyle = '#ffffff';
    fitFont(ctx, tutorialStepText(step), 13, 'bold', CONFIG.WIDTH - 260);
    ctx.fillText(tutorialStepText(step), CONFIG.WIDTH / 2, 161);
    ctx.restore();
    return;
  }
  if (w.guidanceT <= 0) return;
  const alpha = Math.min(1, w.guidanceT / 1.5);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(5, 6, 16, 0.85)';
  roundRect(ctx, 130, 128, CONFIG.WIDTH - 260, 44, 8);
  ctx.fill();
  ctx.strokeStyle = '#ffb03c';
  ctx.lineWidth = 1.5;
  roundRect(ctx, 130, 128, CONFIG.WIDTH - 260, 44, 8);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 14px monospace';
  ctx.fillStyle = '#ffffff';
  fitFont(ctx, t('hud.guidance1'), 14, 'bold', CONFIG.WIDTH - 280);
  ctx.fillText(t('hud.guidance1'), CONFIG.WIDTH / 2, 143);
  ctx.fillStyle = '#9aa3ad';
  fitFont(ctx, t('hud.guidance2'), 12, 'bold', CONFIG.WIDTH - 280);
  ctx.fillText(t('hud.guidance2'), CONFIG.WIDTH / 2, 161);
  ctx.restore();
}

// Decorative meteorites drifting behind the title screen.
function drawTitleDrift(ctx, w) {
  const ids = ['red', 'blue', 'gold', 'gray', 'green', 'purple'];
  for (let i = 0; i < 7; i++) {
    const speed = 26 + i * 7;
    const span = CONFIG.HEIGHT + 80;
    const y = ((w.time * speed + i * 97) % span) - 40;
    const x = 80 + ((i * 137) % (CONFIG.WIDTH - 160));
    drawMeteorite(ctx, {
      id: ids[i % ids.length],
      x, y,
      r: 17, rot: w.time * 0.4 + i, wobble: w.time + i,
    }, w);
  }
}

export function draw(ctx, w, ui) {
  ctx.clearRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
  ctx.save();
  // Screen shake while shakeT is active.
  if (w.shakeT > 0) {
    const s = w.shakeT / CONFIG.SHAKE_TIME;
    ctx.translate(
      Math.sin(w.time * 91) * 7 * s,
      Math.cos(w.time * 83) * 5 * s,
    );
  }

  drawBackground(ctx, w);
  drawFarLayer(ctx, w);
  drawMidLayer(ctx, w);
  drawFurnace(ctx, w, ui);
  drawEmbers(ctx, w);

  if (w.screen === 'title') {
    drawTitleDrift(ctx, w);
    drawShip(ctx, w);
    drawNearLayer(ctx, w);
  } else {
    drawBoss(ctx, w);
    drawSerpent(ctx, w);
    for (const m of w.meteorites) drawMeteorite(ctx, m, w);
    const slagThreat = drawSlagWarnings(ctx, w);
    // Round 3e — boss barrage: telegraphed warnings first, then the bolts.
    for (const tg of w.telegraphs) drawTelegraph(ctx, tg, w);
    for (const b of w.bolts) drawBolt(ctx, b, w);
    for (const p of w.powerups) drawPowerup(ctx, p);
    drawShip(ctx, w);
    drawParticles(ctx, w);
    drawFloaters(ctx, w);
    // Round 5 — the foreground occludes the gameplay layer's background,
    // never the gameplay itself (see layers.js bounds); the HUD stays on
    // top of it.
    drawNearLayer(ctx, w);
    drawHUD(ctx, w, ui);
    drawGuidance(ctx, w);

    // Round 3 — tension overlays, drawn before the banner so the banner
    // punches through them.
    // A slag anywhere on screen tints the edges red; one lined up with
    // the ship makes the glow stronger and faster.
    const slagOnScreen = w.meteorites.some((m) => m.id === 'gray');
    if (slagOnScreen) {
      const a = slagThreat
        ? 0.20 + 0.08 * Math.sin(w.time * 9)
        : 0.09 + 0.04 * Math.sin(w.time * 6);
      drawVignette(ctx, '255,46,46', a);
    }
    // Danger level: DANGER gets an orange pulse, CRITICAL a red
    // heartbeat-synced pulse plus a pulsing label. While the meltdown
    // countdown runs its pill sits on top of the countdown clock, so
    // the label hides for those seconds (the vignette keeps pulsing).
    const countdownOn = w.meltdownT !== null && w.meltdownT !== undefined;
    if (w.danger === 1) {
      drawVignette(ctx, '255,90,30', 0.10 + 0.05 * Math.sin(w.time * 4));
      if (!countdownOn) drawDangerLabel(ctx, w, t('hud.dangerLabel'), '#ff8a3c');
    } else if (w.danger === 2) {
      const beat = 0.5 + 0.5 * Math.sin(w.time * (Math.PI * 2 / 0.85));
      drawVignette(ctx, '255,30,10', 0.12 + 0.16 * beat);
      if (!countdownOn) drawDangerLabel(
        ctx, w,
        w.lives <= 1 ? t('hud.criticalLife') : t('hud.criticalLabel'),
        '#ff2e2e',
      );
    }
    // Life lost: a white crack at the instant of the hit, then a
    // sustained red wash while the banner plays.
    if (w.lifeLostT > 0) {
      if (w.lifeLostT > CONFIG.LIFE_LOST_FLASH - 0.1) {
        const wa = ((w.lifeLostT - (CONFIG.LIFE_LOST_FLASH - 0.1)) / 0.1) * 0.22;
        ctx.fillStyle = `rgba(255,255,255,${wa})`;
        ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
      }
      ctx.fillStyle = `rgba(255, 20, 10, ${Math.min(0.5, w.lifeLostT * 0.4)})`;
      ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
    }
    // Round 3e — the meltdown countdown pulses the edges red: the clock
    // is the most urgent thing on screen.
    if (w.meltdownT !== null && w.meltdownT !== undefined) {
      const beat = 0.5 + 0.5 * Math.sin(w.time * 10);
      drawVignette(ctx, '255,30,10', 0.10 + 0.12 * beat);
    }

    // The meltdown countdown IS the message while it runs: the regular
    // banner is hidden for those seconds so the two centre-screen texts
    // never print on top of each other.
    if (w.meltdownT === null || w.meltdownT === undefined) drawBanner(ctx, w);
    drawCountdown(ctx, w);
    drawDraft(ctx, w);

    if (w.flare === 'active') {
      const a = 0.1 + 0.06 * Math.sin(w.time * 9);
      ctx.fillStyle = `rgba(255, 60, 20, ${a})`;
      ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
    }
    // Round 3e — a furnace surge washes the screen orange while it runs.
    if (w.crisis && w.crisis.kind === 'surge') {
      const a = 0.08 + 0.05 * Math.sin(w.time * 7);
      ctx.fillStyle = `rgba(255, 90, 20, ${a})`;
      ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
    }
    // FURNACE FEVER: a pulsing gold rim around the whole screen.
    if (w.feverT > 0) {
      const pulse = 0.35 + 0.2 * Math.sin(w.time * 8);
      ctx.strokeStyle = `rgba(255, 210, 60, ${pulse})`;
      ctx.lineWidth = 6;
      ctx.shadowColor = '#ffd23c';
      ctx.shadowBlur = 22;
      ctx.strokeRect(3, 3, CONFIG.WIDTH - 6, CONFIG.HEIGHT - 6);
      ctx.shadowBlur = 0;
    }
    if (w.meltdownFlash > 0) {
      ctx.fillStyle = `rgba(255, 30, 10, ${w.meltdownFlash * 0.5})`;
      ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
    }
    if (w.paused) {
      ctx.fillStyle = 'rgba(5, 6, 16, 0.72)';
      ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      fitFont(ctx, t('paused.title'), 40, 'bold', CONFIG.WIDTH - 60);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(t('paused.title'), CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 - 12);
      fitFont(ctx, t('paused.sub'), 15, 'bold', CONFIG.WIDTH - 60);
      ctx.fillStyle = '#9aa3ad';
      ctx.fillText(t('paused.sub'), CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 + 28);
    }
  }
  ctx.restore();
}

export { METEOR_ORDER };
