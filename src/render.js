// STARFORGE — render.js
// All canvas drawing: background, the glowing furnace landmark, the ship,
// meteorites, power-ups, particles, HUD and banners. Reads the world state
// and draws it; it never mutates game state.

import { CONFIG, DIFFICULTY, METEOR_TYPES, METEOR_ORDER, POWERUP_TYPES, BOONS, SYNERGIES } from './config.js';
import { mulberry32 } from './random.js';
import { redsUntilMeltdown, wouldSynergizeFor } from './world.js';
import { sprites, spriteReady } from './sprites.js';

// Ship tilt: the hull banks into the turn. Render-only state.
let prevShipX = CONFIG.WIDTH / 2;

// Fixed star field (visual only, seeded once so it never flickers).
const starRand = mulberry32(1337);
const STARS = [];
for (let i = 0; i < 90; i++) {
  STARS.push({
    x: starRand() * CONFIG.WIDTH,
    y: starRand() * (CONFIG.HEIGHT - 140),
    r: 0.5 + starRand() * 1.6,
    tw: starRand() * Math.PI * 2,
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

function drawBackground(ctx, w) {
  const g = ctx.createLinearGradient(0, 0, 0, CONFIG.HEIGHT);
  g.addColorStop(0, '#070512');
  g.addColorStop(0.55, '#12081f');
  g.addColorStop(1, '#2a0e12');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

  for (const s of STARS) {
    const a = 0.35 + 0.3 * Math.sin(w.time * 1.4 + s.tw);
    ctx.globalAlpha = Math.max(0.05, a);
    ctx.fillStyle = '#cfe8ff';
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// The landmark: a huge glowing furnace spanning the bottom of the screen.
function drawFurnace(ctx, w) {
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

  // The glowing furnace mouth (arched opening, centre).
  const mx = CONFIG.WIDTH / 2;
  const mouthW = 300;
  const mouthH = 58;
  const mouth = ctx.createRadialGradient(mx, top + mouthH, 6, mx, top + mouthH, mouthW / 2);
  mouth.addColorStop(0, '#fff3b0');
  mouth.addColorStop(0.35, '#ffb03c');
  mouth.addColorStop(0.75, '#ff5a1e');
  mouth.addColorStop(1, '#a31200');
  ctx.save();
  ctx.shadowColor = '#ff7a2e';
  ctx.shadowBlur = 34 + flareGlow * 40;
  ctx.fillStyle = mouth;
  ctx.beginPath();
  ctx.moveTo(mx - mouthW / 2, top + mouthH);
  ctx.lineTo(mx - mouthW / 2, top + 22);
  ctx.quadraticCurveTo(mx, top - 16, mx + mouthW / 2, top + 22);
  ctx.lineTo(mx + mouthW / 2, top + mouthH);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Furnace bars over the mouth.
  ctx.strokeStyle = '#1c1e24';
  ctx.lineWidth = 5;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(mx + i * 52, top + 6);
    ctx.lineTo(mx + i * 52, top + mouthH);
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
    fg.addColorStop(0.5, '#ff8a3c');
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
    ctx.shadowColor = '#ff5a1e';
    ctx.shadowBlur = 18;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sprites.ship, x - 32, y - 20, 64, 40);
    ctx.shadowBlur = 0;
  } else {
    ctx.shadowColor = '#ff5a1e';
    ctx.shadowBlur = 18;
    const hull = ctx.createLinearGradient(0, y - 16, 0, y + 14);
    hull.addColorStop(0, '#ffd23c');
    hull.addColorStop(0.5, '#ff7a2e');
    hull.addColorStop(1, '#c22e00');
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
  ctx.restore();
}

function drawMeteorite(ctx, m) {
  const type = METEOR_TYPES[m.id];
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
    ctx.restore();
    return;
  }

  if (m.id === 'blue' || m.id === 'green') {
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
  ctx.fillText('CINDER SERPENT', b.x, by - 10);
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
  ctx.fillText('FORGE WARDEN', x, by - 10);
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
    ctx.restore();
    return;
  }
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

  // Lives, top-left.
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 22px monospace';
  ctx.fillStyle = '#ff6b81';
  let hearts = '';
  for (let i = 0; i < w.lives; i++) hearts += '♥';
  ctx.fillText(hearts || '—', 16, 24);
  ctx.font = 'bold 11px monospace';
  ctx.fillStyle = '#9aa3ad';
  ctx.fillText('LIVES', 16, 46);

  // Score, centred at top.
  ctx.textAlign = 'center';
  ctx.font = 'bold 26px monospace';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(w.score.toLocaleString('en-US'), CONFIG.WIDTH / 2, 22);
  ctx.font = 'bold 12px monospace';
  ctx.fillStyle = w.multiplier > 1 ? '#ffd23c' : '#9aa3ad';
  let comboTxt = w.multiplier > 1
    ? `COMBO ×${w.multiplier}  (${w.streak} streak)`
    : 'COMBO ×1 — catch 4 in a row to raise it';
  // Furnace chain: same colour in a row pays a bonus — shown next to the combo.
  if (w.chainLen >= 2 && w.chainColor) {
    const chainPct = w.chainLen >= 8 ? 100 : w.chainLen >= 5 ? 50 : w.chainLen >= 3 ? 25 : 0;
    const chainName = { red: 'RED', blue: 'BLUE', gold: 'GOLD', green: 'EMERALD', purple: 'VOLATILE' }[w.chainColor] || w.chainColor.toUpperCase();
    comboTxt += `  ·  🔥 CHAIN ×${w.chainLen} ${chainName}${chainPct ? ` +${chainPct}%` : ''}`;
  }
  ctx.fillText(comboTxt, CONFIG.WIDTH / 2, 44);

  // Wave + objective, top-right.
  ctx.textAlign = 'right';
  ctx.font = 'bold 20px monospace';
  ctx.fillStyle = '#ffb03c';
  ctx.fillText(`WAVE ${w.wave}`, CONFIG.WIDTH - 16, 22);
  ctx.font = 'bold 11px monospace';
  ctx.fillStyle = '#e8eef5';
  const o = w.objective;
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
  ctx.font = 'bold 13px monospace';
  const heatTxt = `HEAT ${Math.round(heat)}% — ${reds} more red${reds === 1 ? '' : 's'} until meltdown`;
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

  // Active effect chips + vent status, under the heat bar.
  ctx.font = 'bold 11px monospace';
  const chips = [];
  const diffDef = DIFFICULTY[w.difficulty] || DIFFICULTY.normal;
  chips.push([`🎚 ${diffDef.name}`, diffDef.color]);
  if (w.shield) chips.push(['🛡 SHIELD', '#7de3ff']);
  if (w.magnetT > 0) chips.push([`MAGNET ${Math.ceil(w.magnetT)}s`, '#ff5fa2']);
  if (w.slowT > 0) chips.push([`SLOW ${Math.ceil(w.slowT)}s`, '#8dffb0']);
  if (w.doubleT > 0) chips.push([`2× SCORE ${Math.ceil(w.doubleT)}s`, '#ffd23c']);
  if (w.feverT > 0) chips.push([`🔥 FURNACE FEVER ${Math.ceil(w.feverT)}s — 2× POINTS!`, '#ffd23c']);
  for (const sid of Object.keys(w.synergies || {})) {
    if (w.synergies[sid] && SYNERGIES[sid]) chips.push([`⚡ ${SYNERGIES[sid].name}`, '#d68dff']);
  }
  if (w.flare === 'active') chips.push(['☀ SOLAR FLARE — reds +12 heat!', '#ff5a1e']);
  else if (w.flare === 'warning') chips.push(['⚠ FLARE INCOMING…', '#ff5a1e']);
  const ventTxt = w.ventCooldown > 0
    ? `VENT ${Math.ceil(w.ventCooldown)}s`
    : 'VENT READY [SPACE]';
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
  ctx.fillText(musicOn ? '♪ MUSIC ON' : '♪ MUSIC OFF', mb.x + mb.w / 2, mb.y + mb.h / 2 + 0.5);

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
    ctx.font = 'bold 11px monospace';
    ctx.fillStyle = '#ffffff';
    const bossLabel = isSerpent
      ? `CINDER SERPENT  ${w.boss.hp}/${w.boss.maxHp} — catch GOLD to break it`
      : `FORGE WARDEN  ${w.boss.hp}/${w.boss.maxHp} — catch PURPLE cores to break it`;
    ctx.fillText(bossLabel, bx + bw / 2, by + bh / 2);
  }
}

function drawBanner(ctx, w) {
  if (!w.banner) return;
  const b = w.banner;
  const pop = b.t < 0.18 ? 0.7 + (b.t / 0.18) * 0.3 : 1;
  const alpha = b.t > b.life - 0.4 ? Math.max(0, (b.life - b.t) / 0.4) : 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(CONFIG.WIDTH / 2, 250);
  ctx.scale(pop, pop);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#ff7a2e';
  ctx.shadowBlur = 26;
  ctx.font = 'bold 44px monospace';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(b.text, 0, 0);
  ctx.shadowBlur = 0;
  ctx.font = 'bold 16px monospace';
  ctx.fillStyle = '#ffd23c';
  ctx.fillText(b.sub, 0, 36);
  ctx.restore();
}

// ---- between-wave draft ----------------------------------------------------

const DRAFT_CARD_W = 260;
const DRAFT_CARD_H = 168;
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

function wrapText(ctx, text, cx, y, maxW, lineH) {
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
  lines.forEach((l, i) => ctx.fillText(l, cx, y + i * lineH));
}

function drawDraft(ctx, w) {
  if (!w.draft) return;
  ctx.fillStyle = 'rgba(5, 3, 12, 0.66)';
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#ff7a2e';
  ctx.shadowBlur = 18;
  ctx.font = 'bold 30px monospace';
  ctx.fillStyle = '#ffd23c';
  ctx.fillText('⚒ FORGE BOON — CHOOSE ONE', CONFIG.WIDTH / 2, 168);
  ctx.shadowBlur = 0;
  ctx.font = 'bold 14px monospace';
  ctx.fillStyle = '#e8eef5';
  ctx.fillText('The wave is clear. Pick a boon — press 1, 2 or 3, or click a card.', CONFIG.WIDTH / 2, 196);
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
    ctx.fillStyle = def.color;
    ctx.font = 'bold 15px monospace';
    ctx.fillText(`[${i + 1}]`, r.x + r.w / 2, r.y + 26);
    ctx.font = 'bold 17px monospace';
    ctx.fillText(def.name, r.x + r.w / 2, r.y + 56);
    ctx.font = '13px monospace';
    ctx.fillStyle = '#e8eef5';
    wrapText(ctx, def.blurb, r.x + r.w / 2, r.y + 94, r.w - 28, 19);
    // If picking this boon completes a synergy, say so on the card.
    const synId = wouldSynergizeFor(w.boons, w.synergies, id);
    if (synId && SYNERGIES[synId]) {
      ctx.fillStyle = SYNERGIES[synId].color;
      ctx.font = 'bold 12px monospace';
      ctx.fillText(`⚡ SYNERGY: ${SYNERGIES[synId].name}!`, r.x + r.w / 2, r.y + r.h - 14);
    }
  });
}

const TUTORIAL_STEPS = [
  'STEP 1/4 — Catch a RED meteorite! It scores +100 but heats the core (+8).',
  'STEP 2/4 — Now catch a BLUE meteorite to cool the core down (−12 heat).',
  'STEP 3/4 — Press SPACE to vent coolant (−25 heat)!',
  'STEP 4/4 — Let a GRAY slag sail past — dodging it is a win.',
];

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
    ctx.fillText(`📖 TUTORIAL  ${step + 1}/4`, CONFIG.WIDTH / 2, 143);
    ctx.font = 'bold 13px monospace';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(TUTORIAL_STEPS[step], CONFIG.WIDTH / 2, 161);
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
  ctx.fillText('← → / A D move · catch RED to score · BLUE cools · dodge GRAY slag · SPACE vent', CONFIG.WIDTH / 2, 143);
  ctx.font = 'bold 12px monospace';
  ctx.fillStyle = '#9aa3ad';
  ctx.fillText('Press B for the bestiary — every meteorite has a counter.', CONFIG.WIDTH / 2, 161);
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
    });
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
  drawFurnace(ctx, w);
  drawEmbers(ctx, w);

  if (w.screen === 'title') {
    drawTitleDrift(ctx, w);
    drawShip(ctx, w);
  } else {
    drawBoss(ctx, w);
    drawSerpent(ctx, w);
    for (const m of w.meteorites) drawMeteorite(ctx, m);
    for (const p of w.powerups) drawPowerup(ctx, p);
    drawShip(ctx, w);
    drawParticles(ctx, w);
    drawFloaters(ctx, w);
    drawHUD(ctx, w, ui);
    drawGuidance(ctx, w);
    drawBanner(ctx, w);
    drawDraft(ctx, w);

    if (w.flare === 'active') {
      const a = 0.1 + 0.06 * Math.sin(w.time * 9);
      ctx.fillStyle = `rgba(255, 60, 20, ${a})`;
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
      ctx.font = 'bold 40px monospace';
      ctx.fillStyle = '#ffffff';
      ctx.fillText('PAUSED', CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 - 12);
      ctx.font = 'bold 15px monospace';
      ctx.fillStyle = '#9aa3ad';
      ctx.fillText('Press P to resume', CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 + 28);
    }
  }
  ctx.restore();
}

export { METEOR_ORDER };
