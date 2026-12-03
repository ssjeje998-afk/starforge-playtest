// scenes/title.js — the title screen: sunset art, the game name, the one
// sentence core mechanic, real content numbers, difficulty select, the rival
// roster, best times and a big START button. Mouse or Enter starts.
import { t, getLang, cycleLang, LANGUAGES } from '../i18n.js';
import { RIVALS, TOTAL_LAPS } from '../race.js';
import { loadUnlocked, loadBest, formatTime, ACHIEVEMENTS } from '../achievements.js';
import { makeProceduralTextures } from '../sprites.js';

const W = 1280;
const H = 720;

export class TitleScene extends Phaser.Scene {
  constructor() {
    super('Title');
  }

  preload() {
    this.load.image('title-bg', 'assets/title-bg.png');
    // The race's big asset (track.png, 3600x2400) is preloaded here, on the
    // title screen, so clicking START never waits on a download + decode +
    // GPU upload behind a black screen: RaceScene finds it cached and its
    // preload skips it (Phaser dedupes by texture key).
    this.load.image('track', 'assets/track.png');
    this.load.image('car-player', 'assets/car-player.png');
    this.load.image('car-teal', 'assets/car-teal.png');
    this.load.image('car-violet', 'assets/car-violet.png');
    this.load.image('car-lime', 'assets/car-lime.png');
    this.load.image('car-magenta', 'assets/car-magenta.png');
  }

  create() {
    makeProceduralTextures(this);
    const data = this.scene.settings.data || {};
    this.difficulty = data.difficulty || 'pro';
    this.add.image(W / 2, H / 2, 'title-bg').setDisplaySize(W, H);
    this.add.rectangle(W / 2, H / 2, W, H, 0x140a2e, 0.18);

    this.add.text(W / 2, 74, 'SUNSET GP', {
      fontSize: '84px', color: '#ffffff', fontFamily: 'Arial, sans-serif', fontStyle: 'bold',
      stroke: '#ff7a1a', strokeThickness: 10,
    }).setOrigin(0.5);
    this.add.text(W / 2, 138, t('tagline'), {
      fontSize: '21px', color: '#ffe9b0', fontFamily: 'Arial, sans-serif', fontStyle: 'italic',
    }).setOrigin(0.5);
    this.add.text(W / 2, 172, t('contentLine'), {
      fontSize: '17px', color: '#7fe7ff', fontFamily: 'Arial, sans-serif',
    }).setOrigin(0.5);

    // Difficulty select.
    this.add.text(W / 2, 218, t('difficulty'), { fontSize: '18px', color: '#ffffff', fontFamily: 'Arial, sans-serif', fontStyle: 'bold' }).setOrigin(0.5);
    this.diffButtons = {};
    ['rookie', 'pro', 'legend'].forEach((d, i) => {
      const x = W / 2 - 190 + i * 190;
      const btn = this.add.rectangle(x, 256, 170, 46, this.difficulty === d ? 0xff7a1a : 0x2a1650, 0.95)
        .setStrokeStyle(2, 0xffffff, 0.6).setInteractive({ useHandCursor: true });
      const label = this.add.text(x, 256, t(d), { fontSize: '20px', color: '#ffffff', fontFamily: 'Arial, sans-serif', fontStyle: 'bold' }).setOrigin(0.5);
      btn.on('pointerdown', () => {
        this.difficulty = d;
        Object.entries(this.diffButtons).forEach(([k, b]) => b.setFillStyle(k === d ? 0xff7a1a : 0x2a1650, 0.95));
        this.soundEngine?.ensure();
      });
      this.diffButtons[d] = btn;
      btn.label = label;
    });

    // Rival roster.
    this.add.text(90, 316, t('roster'), { fontSize: '18px', color: '#ffffff', fontFamily: 'Arial, sans-serif', fontStyle: 'bold' });
    const roster = [{ name: 'You — Sunset Orange', style: 'Sunset Orange', key: 'car-player' },
      ...RIVALS.map((r, i) => ({ name: r.name, style: r.style, key: ['car-teal', 'car-violet', 'car-lime', 'car-magenta'][i] }))];
    roster.forEach((r, i) => {
      const y = 346 + i * 34;
      this.add.image(112, y, r.key).setScale(0.55).setRotation(0);
      this.add.text(150, y, `${r.name}  ·  ${r.style}`, { fontSize: '16px', color: '#ffffff', fontFamily: 'Arial, sans-serif' }).setOrigin(0, 0.5);
    });

    // Best times + achievements count.
    const best = loadBest();
    const unlocked = loadUnlocked();
    const bestLines = ['rookie', 'pro', 'legend'].map((d) => {
      const b = best[d];
      return `${t(d)}: ${b && b.total ? formatTime(b.total) : '--:--.---'}`;
    });
    this.add.text(90, 530, `${t('best')}  ${bestLines.join('   ')}`, { fontSize: '16px', color: '#ffd76a', fontFamily: 'Arial, sans-serif' });
    this.add.text(90, 558, `${t('achievements')}: ${unlocked.size}/${ACHIEVEMENTS.length}`, { fontSize: '16px', color: '#8dff9e', fontFamily: 'Arial, sans-serif' });
    this.add.text(90, 586, `${TOTAL_LAPS} laps · Sunset Coast Circuit · 8.0 km`, { fontSize: '15px', color: '#cccccc', fontFamily: 'Arial, sans-serif' });

    // START — the one big button.
    const startBtn = this.add.rectangle(W / 2, 640, 360, 64, 0xff7a1a, 1)
      .setStrokeStyle(3, 0xffffff, 0.9).setInteractive({ useHandCursor: true });
    this.add.text(W / 2, 640, `▶  ${t('start')}`, { fontSize: '30px', color: '#ffffff', fontFamily: 'Arial, sans-serif', fontStyle: 'bold' }).setOrigin(0.5);
    startBtn.on('pointerdown', () => this.startRace());
    this.tweens.add({ targets: startBtn, scaleX: 1.04, scaleY: 1.06, duration: 700, yoyo: true, repeat: -1 });

    // Language button.
    const langBtn = this.add.rectangle(W - 90, 40, 130, 40, 0x2a1650, 0.9)
      .setStrokeStyle(2, 0xffffff, 0.5).setInteractive({ useHandCursor: true });
    this.langLabel = this.add.text(W - 90, 40, `🌐 ${getLang()}`, { fontSize: '17px', color: '#ffffff', fontFamily: 'Arial, sans-serif' }).setOrigin(0.5);
    langBtn.on('pointerdown', () => {
      cycleLang();
      this.scene.restart({ difficulty: this.difficulty });
    });

    this.add.text(W / 2, 690, t('howTo'), { fontSize: '14px', color: '#bbbbbb', fontFamily: 'Arial, sans-serif' }).setOrigin(0.5);
    this.add.text(W / 2, 300, t('pressEnter'), { fontSize: '15px', color: '#ffffff', fontFamily: 'Arial, sans-serif', stroke: '#000000', strokeThickness: 4 }).setOrigin(0.5).setAlpha(0.9);

    this.keys = this.input.keyboard.addKeys('ENTER,SPACE,L');
    // Event-based (not JustDown polling): a fast keydown+keyup between two
    // frames must still start the race.
    this.input.keyboard.on('keydown-ENTER', () => this.startRace());
    this.input.keyboard.on('keydown-SPACE', () => this.startRace());
    this.input.keyboard.on('keydown-L', () => {
      cycleLang();
      this.scene.restart({ difficulty: this.difficulty });
    });
    this.soundEngine = this.registry.get('sound');
    window.__game = { scene: 'title', difficulty: this.difficulty, lang: getLang() };
  }

  startRace() {
    if (this.started) return;
    this.started = true;
    this.soundEngine?.ensure();
    this.scene.start('Race', { difficulty: this.difficulty });
  }
}
