// hud.js — everything pinned to the screen during a race: the top bar with
// LAP / POS / GAP / SPEED / NITRO (the gap to the car ahead is the core
// number), the minimap, the position tower, tutorial steps, toasts and the
// countdown lights. All objects use scrollFactor 0 so they stay put while
// the camera follows the car.
import { t } from './i18n.js';
import { speedKmh } from './car.js';
import { TOTAL_LAPS } from './race.js';
import { formatTime } from './achievements.js';

const W = 1280;
const H = 720;

export class RaceHud {
  constructor(scene, race) {
    this.scene = scene;
    this.race = race;
    const s = scene.add;
    // Top bar.
    this.bar = s.rectangle(W / 2, 26, 980, 44, 0x140a2e, 0.82).setScrollFactor(0).setStrokeStyle(2, 0xff7a1a, 0.9);
    this.lapText = s.text(330, 26, '', { fontSize: '20px', color: '#ffffff', fontFamily: 'Arial, sans-serif', fontStyle: 'bold' }).setOrigin(0.5).setScrollFactor(0);
    this.posText = s.text(480, 26, '', { fontSize: '20px', color: '#ffd76a', fontFamily: 'Arial, sans-serif', fontStyle: 'bold' }).setOrigin(0.5).setScrollFactor(0);
    this.gapText = s.text(640, 26, '', { fontSize: '22px', color: '#7fe7ff', fontFamily: 'Arial, sans-serif', fontStyle: 'bold' }).setOrigin(0.5).setScrollFactor(0);
    this.speedText = s.text(810, 26, '', { fontSize: '20px', color: '#ffffff', fontFamily: 'Arial, sans-serif', fontStyle: 'bold' }).setOrigin(0.5).setScrollFactor(0);
    this.nitroLabel = s.text(950, 14, 'NITRO', { fontSize: '11px', color: '#7fe7ff', fontFamily: 'Arial, sans-serif' }).setOrigin(0.5, 0).setScrollFactor(0);
    this.nitroBg = s.rectangle(950, 36, 110, 10, 0x222233, 0.9).setScrollFactor(0);
    this.nitroFill = s.rectangle(895, 36, 110, 10, 0x00e5ff, 1).setOrigin(0, 0.5).setScrollFactor(0);
    // Position tower (left).
    this.tower = s.text(14, 70, '', { fontSize: '15px', color: '#ffffff', fontFamily: 'Arial, sans-serif', backgroundColor: 'rgba(20,10,46,0.7)', padding: { x: 8, y: 6 }, lineSpacing: 4 }).setScrollFactor(0);
    // Minimap (top right, below the top bar): the whole circuit as a
    // corner map — track outline + live car dots (player highlighted).
    this.mapBg = s.rectangle(W - 130, 140, 240, 160, 0x140a2e, 0.75).setScrollFactor(0).setStrokeStyle(1, 0xffffff, 0.35);
    this.mapGfx = s.graphics().setScrollFactor(0);
    // Tutorial banner (bottom centre).
    this.tutBg = s.rectangle(W / 2, H - 34, 640, 34, 0x140a2e, 0.85).setScrollFactor(0);
    this.tutText = s.text(W / 2, H - 34, '', { fontSize: '17px', color: '#ffe9b0', fontFamily: 'Arial, sans-serif' }).setOrigin(0.5).setScrollFactor(0);
    // Toast (centre, under the bar).
    this.toastText = s.text(W / 2, 78, '', { fontSize: '22px', color: '#ffd76a', fontFamily: 'Arial, sans-serif', fontStyle: 'bold', stroke: '#000000', strokeThickness: 4 }).setOrigin(0.5).setScrollFactor(0).setVisible(false);
    // Draft indicator (centre, just under the top bar): shown while the
    // player sits in a rival's slipstream.
    this.draftText = s.text(W / 2, 56, '', { fontSize: '16px', color: '#9fe8ff', fontFamily: 'Arial, sans-serif', fontStyle: 'bold', stroke: '#000000', strokeThickness: 3 }).setOrigin(0.5).setScrollFactor(0).setVisible(false);
    // Countdown (centre).
    this.countText = s.text(W / 2, H / 2 - 40, '', { fontSize: '96px', color: '#ffffff', fontFamily: 'Arial, sans-serif', fontStyle: 'bold', stroke: '#ff7a1a', strokeThickness: 8 }).setOrigin(0.5).setScrollFactor(0);
    this.countDots = [];
    for (let i = 0; i < 3; i++) {
      const dot = s.circle(W / 2 - 60 + i * 60, H / 2 + 60, 22, 0x881111, 1).setScrollFactor(0).setStrokeStyle(3, 0xffffff, 0.8);
      this.countDots.push(dot);
    }
    this.toastUntil = 0;
    this.tutStep = 0;
    this.tutUntil = 0;
  }

  showToast(text, seconds = 2) {
    this.toastText.setText(text).setVisible(true);
    this.toastUntil = this.scene.time.now + seconds * 1000;
  }

  showTutorial(step) {
    this.tutStep = step;
    this.tutText.setText(t(`tut${step}`));
    this.tutUntil = this.scene.time.now + 5000;
  }

  update(time) {
    const race = this.race;
    const player = race.player;
    if (this.toastUntil && time > this.toastUntil) this.toastText.setVisible(false);
    if (this.tutUntil && time > this.tutUntil) {
      if (this.tutStep < 3) this.showTutorial(this.tutStep + 1);
      else { this.tutText.setText(''); this.tutBg.setVisible(false); this.tutUntil = 0; }
    }
    const lap = Math.min(TOTAL_LAPS, Math.max(1, player.lap + (player.armed ? 1 : 0)));
    this.lapText.setText(`${t('lap')} ${lap}/${TOTAL_LAPS}`);
    const { order, pos } = race.positions();
    const p = pos.get(player);
    this.posText.setText(`${t('pos')} ${p}/5`);
    const gap = race.gapToAhead(player);
    if (gap.leading) {
      this.gapText.setText(`${t('lead')} +${gap.seconds.toFixed(1)}s`).setColor('#8dff9e');
    } else {
      this.gapText.setText(`${t('gap')} +${gap.seconds.toFixed(1)}s`).setColor(gap.seconds < 1 ? '#ffd76a' : '#7fe7ff');
    }
    this.speedText.setText(`${speedKmh(player)} km/h`);
    // Draft indicator: only while racing, tucked behind a rival.
    const drafting = race.phase === 'racing' && player.drafting;
    this.draftText.setVisible(drafting);
    if (drafting) this.draftText.setText(`≫ ${t('draft')} ≪`);
    const nw = 110 * Math.max(0, player.nitro) / 100;
    this.nitroFill.width = nw;
    this.nitroFill.setFillStyle(player.nitroActive ? 0xff9d00 : 0x00e5ff, 1);
    const towerLines = order.map((c, i) => {
      const mark = c.isPlayer ? '▶ ' : '   ';
      const gapTxt = i === 0 ? '—' : `+${((order[0].progress - c.progress) / Math.max(140, c.v)).toFixed(1)}s`;
      return `${mark}${i + 1}. ${c.name}  ${gapTxt}`;
    });
    this.tower.setText(towerLines.join('\n'));
    this.drawMinimap(order);
    // Countdown lights + number.
    if (race.phase === 'countdown') {
      const left = Math.max(0, race.countdown);
      const num = Math.ceil(left - 0.2);
      this.countText.setText(num > 0 ? String(num) : t('go'));
      this.countDots.forEach((d, i) => d.setFillStyle(i < 3 - num ? 0xff2222 : 0x881111, 1));
    } else {
      this.countText.setText('');
      this.countDots.forEach((d) => d.setVisible(false));
    }
  }

  drawMinimap(order) {
    const g = this.mapGfx;
    g.clear();
    const track = this.race.track;
    const minX = 300, maxX = 3300, minY = 300, maxY = 2000;
    // Map rect: x 1030-1270, y 60-220 (240x160 box centred at W-130, 140).
    const ox = W - 250, oy = 60;
    const sx = 220 / (maxX - minX), sy = 140 / (maxY - minY);
    const px = (x) => ox + 10 + (x - minX) * sx;
    const py = (y) => oy + 10 + (y - minY) * sy;
    g.lineStyle(5, 0x3a3f4a, 1);
    g.beginPath();
    for (let i = 0; i < track.count; i += 8) {
      const x = px(track.xs[i]), y = py(track.ys[i]);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.strokePath();
    for (const c of order) {
      g.fillStyle(c.isPlayer ? 0xff7a1a : c.color, 1);
      g.fillCircle(px(c.x), py(c.y), c.isPlayer ? 5 : 4);
    }
  }

  showPause(paused) {
    if (paused) {
      this.toastText.setText(`${t('paused')} — ${t('resume')}: P`).setVisible(true);
      this.toastUntil = 0;
    } else {
      this.toastText.setVisible(false);
    }
  }

  destroy() {
    // Phaser destroys children with the scene; nothing to do.
  }
}

export function formatGap(seconds) {
  return `+${seconds.toFixed(1)}s`;
}

export { formatTime };
