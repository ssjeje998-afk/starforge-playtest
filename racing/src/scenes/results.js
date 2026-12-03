// scenes/results.js — the finish: position, total + best lap, the full order
// with gaps, the "one more race" hook that names exactly how close it was,
// freshly unlocked achievements, and Race Again / Title buttons.
import { t } from '../i18n.js';
import { formatTime, ACHIEVEMENTS } from '../achievements.js';

const W = 1280;
const H = 720;

const POS_WORDS = ['1st', '2nd', '3rd', '4th', '5th'];

export class ResultsScene extends Phaser.Scene {
  constructor() {
    super('Results');
  }

  create() {
    const data = this.scene.settings.data || {};
    this.results = data.results;
    this.difficulty = data.difficulty || 'pro';
    this.achievements = data.achievements || [];
    this.improved = !!data.improved;
    this.add.image(W / 2, H / 2, 'title-bg').setDisplaySize(W, H);
    this.add.rectangle(W / 2, H / 2, W, H, 0x140a2e, 0.55);

    const r = this.results;
    const pos = r.position;
    const title = pos === 1 ? t('youWon') : `${t('results')} — P${pos}`;
    this.add.text(W / 2, 64, title, {
      fontSize: pos === 1 ? '52px' : '44px', color: '#ffd76a', fontFamily: 'Arial, sans-serif', fontStyle: 'bold',
      stroke: '#000000', strokeThickness: 6,
    }).setOrigin(0.5);
    if (this.improved) {
      this.add.text(W / 2, 112, `★ ${t('newBest')} ★`, { fontSize: '22px', color: '#8dff9e', fontFamily: 'Arial, sans-serif', fontStyle: 'bold' }).setOrigin(0.5);
    }

    // The hook: exactly how close it was (winners already have the headline).
    const hook = pos === 1 ? '' : t('youWere', { gap: r.gapToFirst.toFixed(1) });
    this.add.text(W / 2, 148, hook, { fontSize: '22px', color: '#ffffff', fontFamily: 'Arial, sans-serif', fontStyle: 'italic' }).setOrigin(0.5);

    // Times.
    this.add.text(W / 2, 196, `${t('totalTime')}: ${formatTime(r.totalTime)}    ${t('bestLap')}: ${formatTime(r.bestLap)}    ${t('fastestLap')}: ${formatTime(r.fastestLap)} (${r.fastestLapBy})`,
      { fontSize: '19px', color: '#7fe7ff', fontFamily: 'Arial, sans-serif' }).setOrigin(0.5);

    // Order table.
    const colorOf = (name) => {
      const map = { You: 0xff7a1a, 'Mara Voss': 0x18b8a6, 'Kenji Arai': 0x8b5cf6, 'Lena Cruz': 0x84cc16, 'Dario Fontaine': 0xec4899 };
      return map[name] ?? 0xffffff;
    };
    r.order.forEach((row, i) => {
      const y = 250 + i * 40;
      const isPlayer = row.name === 'You';
      this.add.rectangle(W / 2, y, 560, 34, isPlayer ? 0xff7a1a : 0x2a1650, isPlayer ? 0.95 : 0.75)
        .setStrokeStyle(1, 0xffffff, isPlayer ? 0.9 : 0.3);
      this.add.text(W / 2 - 260, y, `${POS_WORDS[i]}`, { fontSize: '19px', color: '#ffffff', fontFamily: 'Arial, sans-serif', fontStyle: 'bold' }).setOrigin(0, 0.5);
      const chip = this.add.rectangle(W / 2 - 200, y, 22, 14, colorOf(row.name), 1).setOrigin(0, 0.5);
      void chip;
      this.add.text(W / 2 - 168, y, row.name, { fontSize: '19px', color: '#ffffff', fontFamily: 'Arial, sans-serif' }).setOrigin(0, 0.5);
      const right = row.finished ? formatTime(row.finishTime) : (i === 0 ? '—' : `+${row.gap.toFixed(1)}s`);
      const lapTxt = row.bestLap ? `  ${t('bestLap')} ${formatTime(row.bestLap)}` : '';
      this.add.text(W / 2 + 260, y, `${right}${lapTxt}`, { fontSize: '17px', color: '#ffe9b0', fontFamily: 'Arial, sans-serif' }).setOrigin(1, 0.5);
    });

    // Lap times.
    const laps = r.lapTimes.map((lt, i) => `L${i + 1} ${formatTime(lt)}`).join('   ');
    this.add.text(W / 2, 470, laps, { fontSize: '18px', color: '#ffffff', fontFamily: 'Arial, sans-serif' }).setOrigin(0.5);

    // Achievements unlocked this race.
    if (this.achievements.length) {
      const names = this.achievements.map((id) => {
        const a = ACHIEVEMENTS.find((x) => x.id === id);
        return a ? a.name : id;
      });
      this.add.text(W / 2, 510, `🏆 ${t('unlocked', { name: names.join(', ') })}`, { fontSize: '19px', color: '#8dff9e', fontFamily: 'Arial, sans-serif', fontStyle: 'bold' }).setOrigin(0.5);
    }

    // Buttons.
    const againBtn = this.add.rectangle(W / 2 - 190, 600, 330, 60, 0xff7a1a, 1)
      .setStrokeStyle(3, 0xffffff, 0.9).setInteractive({ useHandCursor: true });
    this.add.text(W / 2 - 190, 600, `▶  ${t('raceAgain')}`, { fontSize: '24px', color: '#ffffff', fontFamily: 'Arial, sans-serif', fontStyle: 'bold' }).setOrigin(0.5);
    againBtn.on('pointerdown', () => this.scene.start('Race', { difficulty: this.difficulty }));
    const titleBtn = this.add.rectangle(W / 2 + 190, 600, 240, 60, 0x2a1650, 1)
      .setStrokeStyle(2, 0xffffff, 0.6).setInteractive({ useHandCursor: true });
    this.add.text(W / 2 + 190, 600, t('toTitle'), { fontSize: '24px', color: '#ffffff', fontFamily: 'Arial, sans-serif', fontStyle: 'bold' }).setOrigin(0.5);
    titleBtn.on('pointerdown', () => this.scene.start('Title', { difficulty: this.difficulty }));

    this.keys = this.input.keyboard.addKeys('ENTER,R');
    window.__game = { scene: 'results', position: pos, totalTime: r.totalTime };
  }

  update() {
    if (Phaser.Input.Keyboard.JustDown(this.keys.ENTER) || Phaser.Input.Keyboard.JustDown(this.keys.R)) {
      this.scene.start('Race', { difficulty: this.difficulty });
    }
  }
}
