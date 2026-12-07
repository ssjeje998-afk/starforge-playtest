// 猫跑酷 · Phaser 4.2.1 无尽跑酷
// 全部原创代码，画面全部程序化绘制，无外部素材、无联网。
// 玩法：猫自动向前跑，空格/上键/点屏幕跳（可二段跳），下键滑铲，
// 靠近高墙自动攀爬；跳过木箱和深坑、滑铲过横杆、吃小鱼干 +50 分。
// 难度只加障碍密度不加速度，出生点离猫足够远，永远留出路。

const WIDTH = 800;
const HEIGHT = 600;
const GROUND_Y = 520;
const CAT_X = 170;
const SCROLL = 300;          // 世界滚动速度（恒定，难度不加速度）
const GRAVITY = 2100;
const JUMP_V = -760;         // 一段跳，顶点约 137px
const DJUMP_V = -640;        // 二段跳，追加约 97px
const CAT_W = 44;
const CAT_H = 46;
const CAT_SLIDE_H = 26;

// ---- 猫皮肤：橘猫 / 白猫 / 灰猫（全部程序化绘制）----
// 橘猫、白猫按视频里那两只猫的样子画：橘猫橘色带条纹，白猫纯白。
const SKINS = {
  orange: { label: '橘猫', body: 0xe8913a, belly: 0xf7d9a0, stripe: 0xc96f1e, legDark: 0xc96f1e, legDarkBelly: 0xe8c48a, eye: 0x2f7d4f, whisker: 0xffffff, mouth: 0x8a5a2a },
  white: { label: '白猫', body: 0xf6f1e7, belly: 0xffffff, stripe: 0xd9d2c2, legDark: 0xd9d2c2, legDarkBelly: 0xf6f1e7, eye: 0x3b82c4, whisker: 0xb8b0a0, mouth: 0x9a8a7a },
  gray: { label: '灰猫', body: 0x9aa0a6, belly: 0xd3d7da, stripe: 0x6e747a, legDark: 0x6e747a, legDarkBelly: 0xb9bec2, eye: 0x2f7d4f, whisker: 0xffffff, mouth: 0x5a5f66 },
};
const SKIN_ORDER = ['orange', 'white', 'gray'];

// 背景音乐：C 大调轻快循环，16 步（8 分音符，约 132BPM）
const BGM_MELODY = ['E5', 'G5', 'A5', 'G5', 'E5', 'C5', 'D5', 'E5', 'G5', 'E5', 'D5', 'C5', 'D5', 'E5', 'C5', 0];
const BGM_BASS = ['C3', 0, 0, 0, 'F3', 0, 0, 0, 'G3', 0, 0, 0, 'C3', 0, 0, 0];
const BGM_STEP_MS = 227;

// 程序化音效：全部 WebAudio 合成，无外部音频文件。
// AudioContext 在第一次手势（点屏幕 / 按键）时才创建；创建失败时所有播放静默 no-op，不报错。
class Sfx {
  constructor() {
    this.ctx = null;
    this.noiseBuf = null;
    this.muted = false;
    try { this.muted = localStorage.getItem('cat-parkour-muted') === '1'; } catch (e) { /* 无痕迹模式 */ }
    this.log = []; // 播放记录（只给验收脚本用，记意图不记是否真出声）
  }
  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const len = this.ctx.sampleRate;
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    } catch (e) { this.ctx = null; }
  }
  noteFreq(n) {
    const names = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
    const m = /^([A-G]#?)(\d)$/.exec(n);
    const midi = 12 * (Number(m[2]) + 1) + names[m[1]];
    return 440 * Math.pow(2, (midi - 69) / 12);
  }
  tone({ f0, f1 = 0, dur = 0.15, type = 'sine', vol = 0.15, when = 0 }) {
    if (!this.ctx || this.muted) return;
    try {
      const t0 = this.ctx.currentTime + when;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t0);
      if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.02);
    } catch (e) { /* 播放失败不影响游戏 */ }
  }
  noise({ dur = 0.2, vol = 0.12, f0 = 1200, f1 = 300, when = 0 }) {
    if (!this.ctx || this.muted || !this.noiseBuf) return;
    try {
      const t0 = this.ctx.currentTime + when;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1;
      bp.frequency.setValueAtTime(f0, t0);
      bp.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.ctx.destination);
      src.start(t0);
      src.stop(t0 + dur + 0.02);
    } catch (e) { /* 播放失败不影响游戏 */ }
  }
  play(name) {
    this.log.push(name);
    if (this.log.length > 40) this.log.shift();
    if (!this.ctx || this.muted) return;
    switch (name) {
      case 'jump': this.tone({ f0: 300, f1: 620, dur: 0.14, type: 'triangle', vol: 0.18 }); break;
      case 'doubleJump': this.tone({ f0: 450, f1: 920, dur: 0.14, type: 'triangle', vol: 0.18 }); break;
      case 'fish':
        this.tone({ f0: 880, dur: 0.09, vol: 0.16 });
        this.tone({ f0: 1318, dur: 0.14, vol: 0.16, when: 0.08 });
        break;
      case 'slide': this.noise({ dur: 0.22, vol: 0.10, f0: 1400, f1: 320 }); break;
      case 'climb':
        [420, 540, 680].forEach((f, i) => this.tone({ f0: f, dur: 0.07, type: 'square', vol: 0.06, when: i * 0.07 }));
        break;
      case 'crash':
        this.noise({ dur: 0.25, vol: 0.2, f0: 900, f1: 150 });
        this.tone({ f0: 160, f1: 55, dur: 0.3, vol: 0.25 });
        break;
      case 'pit': this.tone({ f0: 760, f1: 190, dur: 0.5, vol: 0.18 }); break;
      case 'gameover':
        [523, 440, 349, 262].forEach((f, i) => this.tone({ f0: f, dur: 0.2, type: 'triangle', vol: 0.14, when: i * 0.17 }));
        break;
    }
  }
}

// 按皮肤配色画一套猫贴图：body / leg / leg-dark / tail
function drawCatTextures(g, key, pal) {
  // ---- 猫身体 + 头（100x64，朝右）----
  g.clear();
  g.fillStyle(pal.body, 1);
  g.fillEllipse(44, 42, 54, 32);
  g.fillStyle(pal.belly, 1);
  g.fillEllipse(46, 48, 38, 18);
  // 背部虎纹
  g.fillStyle(pal.stripe, 1);
  for (const [x, y, w] of [[26, 30, 5], [36, 27, 5], [48, 27, 5]]) {
    g.fillRoundedRect(x, y, w, 10, 2);
  }
  // 头
  g.fillStyle(pal.body, 1);
  g.fillCircle(72, 24, 15);
  // 耳朵（三角 + 粉色内耳）
  g.fillStyle(pal.body, 1);
  g.fillPoints([{ x: 60, y: 14 }, { x: 64, y: 0 }, { x: 70, y: 12 }], true);
  g.fillPoints([{ x: 74, y: 12 }, { x: 80, y: 0 }, { x: 84, y: 13 }], true);
  g.fillStyle(0xf2a0b5, 1);
  g.fillPoints([{ x: 63, y: 11 }, { x: 65, y: 4 }, { x: 68, y: 11 }], true);
  g.fillPoints([{ x: 76, y: 11 }, { x: 79, y: 4 }, { x: 81, y: 11 }], true);
  // 头顶纹
  g.fillStyle(pal.stripe, 1);
  g.fillRoundedRect(66, 10, 3, 7, 1);
  g.fillRoundedRect(72, 9, 3, 7, 1);
  g.fillRoundedRect(78, 10, 3, 7, 1);
  // 眼睛 + 鼻子 + 嘴 + 胡须
  g.fillStyle(pal.eye, 1);
  g.fillCircle(79, 22, 3);
  g.fillStyle(0x1c1c1c, 1);
  g.fillCircle(79, 22, 1.5);
  g.fillStyle(0xe86a7a, 1);
  g.fillPoints([{ x: 84, y: 28 }, { x: 89, y: 28 }, { x: 86.5, y: 31 }], true);
  g.lineStyle(1, pal.mouth, 0.8);
  g.beginPath(); g.moveTo(86, 31); g.lineTo(84, 35); g.lineTo(82, 34); g.strokePath();
  g.beginPath(); g.moveTo(86, 31); g.lineTo(88, 35); g.lineTo(90, 34); g.strokePath();
  g.lineStyle(1, pal.whisker, 0.7);
  for (const [x1, y1, x2, y2] of [[84, 24, 94, 20], [84, 28, 95, 28], [84, 32, 94, 36]]) {
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.strokePath();
  }
  // 腮红
  g.fillStyle(0xf2a0b5, 0.5);
  g.fillCircle(76, 30, 3);
  g.generateTexture(`cat-body-${key}`, 100, 64);

  // ---- 猫腿（12x30，支点在顶部）----
  g.clear();
  g.fillStyle(pal.body, 1);
  g.fillRoundedRect(2, 0, 8, 26, 4);
  g.fillStyle(pal.belly, 1);
  g.fillEllipse(6, 27, 9, 5);
  g.generateTexture(`cat-leg-${key}`, 12, 30);
  g.clear();
  g.fillStyle(pal.legDark, 0.9);
  g.fillRoundedRect(2, 0, 8, 26, 4);
  g.fillStyle(pal.legDarkBelly, 1);
  g.fillEllipse(6, 27, 9, 5);
  g.generateTexture(`cat-leg-dark-${key}`, 12, 30);

  // ---- 猫尾巴（44x16，支点在右端）----
  g.clear();
  g.fillStyle(pal.body, 1);
  g.fillEllipse(20, 8, 40, 9);
  g.fillStyle(pal.stripe, 1);
  g.fillEllipse(10, 8, 10, 9);
  g.fillEllipse(22, 8, 8, 9);
  g.fillStyle(pal.belly, 1);
  g.fillEllipse(40, 8, 8, 7);
  g.generateTexture(`cat-tail-${key}`, 44, 16);
}

function polyPoints(cx, cy, radii, rot = 0) {
  const pts = [];
  for (let i = 0; i < radii.length; i++) {
    const a = rot + (i * Math.PI * 2) / radii.length;
    pts.push({ x: cx + Math.cos(a) * radii[i], y: cy + Math.sin(a) * radii[i] });
  }
  return pts;
}

class CatParkour extends Phaser.Scene {
  constructor() {
    super('CatParkour');
    this.sfx = new Sfx();
    this.skin = 'orange';
    try {
      const saved = localStorage.getItem('cat-parkour-skin');
      if (saved && SKINS[saved]) this.skin = saved;
    } catch (e) { /* 无痕迹模式 */ }
    this.bgmEvent = null;
    this.bgmStepIdx = 0;
    this.skinItems = null;
    this.state = 'menu'; // menu | playing | dying | over
    this.score = 0;
    this.fishCount = 0;
    this.distPx = 0;
    this.best = Number(localStorage.getItem('cat-parkour-best') || 0);
    this.scrollSpeed = 0;
    this.spawnEnabled = true;
    this.spawnIn = 700;      // 开局 700px 内无障碍
    this.fishIn = 500;
    this.lastType = null;
    this.obstacles = [];     // {type, x, y, w, h, img, climbed}
    this.pits = [];           // {x, w, img}
    this.fishes = [];         // {x, y, img}
    this.dustT = 0;
  }

  preload() {
    const g = this.make.graphics({ x: 0, y: 0, add: false });

    // ---- 柔和圆点（尘土 / 星光粒子共用）----
    g.fillStyle(0xffffff, 0.25);
    g.fillCircle(8, 8, 7);
    g.fillStyle(0xffffff, 0.5);
    g.fillCircle(8, 8, 5);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(8, 8, 2.5);
    g.generateTexture('softdot', 16, 16);

    // ---- 三只猫的皮肤贴图（橘猫 / 白猫 / 灰猫，全部程序化绘制）----
    for (const key of SKIN_ORDER) drawCatTextures(g, key, SKINS[key]);

    // ---- 小鱼干（36x20，金色）----
    g.clear();
    g.fillStyle(0xffc93b, 1);
    g.fillEllipse(16, 10, 22, 13);
    g.fillStyle(0xff9f1c, 1);
    g.fillPoints([{ x: 26, y: 10 }, { x: 35, y: 3 }, { x: 35, y: 17 }], true);
    g.fillStyle(0xffd93b, 1);
    g.fillEllipse(14, 8, 12, 6);
    g.fillStyle(0x1c1c1c, 1);
    g.fillCircle(9, 9, 1.6);
    g.fillStyle(0xffffff, 0.9);
    g.fillCircle(8.4, 8.4, 0.7);
    g.lineStyle(1, 0xd97706, 0.8);
    g.beginPath(); g.arc(16, 10, 5, -0.9, 0.9); g.strokePath();
    g.generateTexture('fish', 36, 20);

    // ---- 木箱（46x46）----
    g.clear();
    g.fillStyle(0xb07a3e, 1);
    g.fillRect(0, 0, 46, 46);
    g.fillStyle(0x9c6a30, 1);
    g.fillRect(0, 0, 46, 8);
    g.fillRect(0, 19, 46, 8);
    g.fillRect(0, 38, 46, 8);
    g.lineStyle(2, 0x7a5222, 1);
    g.strokeRect(1, 1, 44, 44);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(46, 46); g.strokePath();
    g.beginPath(); g.moveTo(46, 0); g.lineTo(0, 46); g.strokePath();
    g.fillStyle(0x5d3a16, 1);
    for (const [x, y] of [[5, 5], [41, 5], [5, 41], [41, 41]]) g.fillCircle(x, y, 2);
    g.generateTexture('crate', 46, 46);

    // ---- 横杆（76x30，黄黑警示条纹，浮空的 limbo 杆）----
    g.clear();
    g.fillStyle(0xf5c518, 1);
    g.fillRoundedRect(0, 0, 76, 30, 6);
    g.fillStyle(0x1c1c1c, 1);
    for (let i = 0; i < 4; i++) {
      g.fillPoints([
        { x: i * 20, y: 30 }, { x: i * 20 + 10, y: 30 },
        { x: i * 20 + 20, y: 0 }, { x: i * 20 + 10, y: 0 },
      ], true);
    }
    g.lineStyle(2, 0x8a6d00, 1);
    g.strokeRoundedRect(1, 1, 74, 28, 6);
    g.generateTexture('bar', 76, 30);

    // ---- 砖墙（40x110）----
    g.clear();
    g.fillStyle(0xa4553a, 1);
    g.fillRect(0, 0, 40, 110);
    g.fillStyle(0x8a4630, 1);
    for (let row = 0; row < 7; row++) {
      const y = row * 16;
      g.fillRect(0, y, 40, 2);
      const off = row % 2 === 0 ? 0 : 10;
      g.fillRect(off, y, 2, 16);
      g.fillRect(off + 20, y, 2, 16);
    }
    g.fillStyle(0x7a3a26, 1);
    g.fillRect(0, 0, 40, 8);
    g.fillStyle(0x5d4a3a, 0.35);
    g.fillRect(28, 8, 12, 102);
    g.generateTexture('wall', 40, 110);

    // ---- 悬空木平台（130x18）----
    g.clear();
    g.fillStyle(0x8a5a2a, 1);
    g.fillRoundedRect(0, 4, 130, 14, 4);
    g.fillStyle(0xa9743c, 1);
    g.fillRoundedRect(0, 4, 130, 6, 3);
    g.lineStyle(1, 0x5d3a16, 1);
    for (const x of [32, 65, 98]) { g.beginPath(); g.moveTo(x, 4); g.lineTo(x, 18); g.strokePath(); }
    g.fillStyle(0x58a447, 1);
    g.fillRoundedRect(0, 0, 130, 6, 3);
    g.fillStyle(0x79c25f, 1);
    for (const x of [10, 40, 75, 105, 122]) {
      g.fillPoints([{ x, y: 0 }, { x: x + 3, y: -6 }, { x: x + 6, y: 0 }], true);
    }
    g.generateTexture('platform', 130, 18);

    // ---- 深坑（120x80，黑色洞 + 破碎土沿）----
    g.clear();
    g.fillStyle(0x0d0a08, 1);
    g.fillRoundedRect(6, 12, 108, 68, 6);
    g.fillStyle(0x5d3a16, 1);
    for (const [x, w] of [[0, 18], [24, 12], [44, 20], [70, 12], [90, 16], [108, 12]]) {
      g.fillPoints([{ x, y: 14 }, { x: x + w / 2, y: 2 }, { x: x + w, y: 14 }], true);
    }
    g.fillStyle(0x3d2f24, 1);
    for (const [x, y, r] of [[30, 40, 3], [80, 55, 4], [55, 65, 2.5]]) g.fillCircle(x, y, r);
    g.generateTexture('pit', 120, 80);

    // ---- 云 / 山丘 / 灌木（背景视差）----
    g.clear();
    g.fillStyle(0xffffff, 0.92);
    g.fillCircle(30, 32, 18);
    g.fillCircle(55, 26, 22);
    g.fillCircle(82, 32, 18);
    g.fillEllipse(56, 36, 100, 22);
    g.generateTexture('cloud', 120, 50);

    g.clear();
    g.fillStyle(0x7fb069, 1);
    g.fillEllipse(150, 90, 300, 90);
    g.fillStyle(0x8fbf7a, 1);
    g.fillEllipse(120, 84, 160, 60);
    g.generateTexture('hill', 300, 90);

    g.clear();
    g.fillStyle(0x4e9a51, 1);
    g.fillCircle(20, 30, 14);
    g.fillCircle(45, 24, 18);
    g.fillCircle(70, 30, 14);
    g.fillEllipse(45, 34, 80, 16);
    g.generateTexture('bush', 90, 40);

    // ---- 草叶 / 石子（地面滚动细节）----
    g.clear();
    g.fillStyle(0x4e9a51, 1);
    g.fillPoints([{ x: 0, y: 10 }, { x: 3, y: 0 }, { x: 6, y: 10 }], true);
    g.fillPoints([{ x: 5, y: 10 }, { x: 8, y: 2 }, { x: 11, y: 10 }], true);
    g.generateTexture('tuft', 12, 10);
    g.clear();
    g.fillStyle(0x9c8a76, 1);
    g.fillEllipse(5, 4, 10, 7);
    g.generateTexture('pebble', 10, 8);

    g.destroy();
  }

  create() {
    // ---- 天空（纵向平滑渐变）----
    const sky = this.add.graphics().setDepth(-5);
    sky.fillGradientStyle(0x79b5e8, 0x79b5e8, 0xdff3fb, 0xdff3fb, 1);
    sky.fillRect(0, 0, WIDTH, HEIGHT);
    // 太阳
    this.add.circle(680, 84, 42, 0xfff3b0, 0.35).setDepth(-4);
    this.add.circle(680, 84, 30, 0xffdf6b).setDepth(-4);
    this.add.circle(680, 84, 22, 0xffe98a).setDepth(-4);

    // 云 / 山丘 / 灌木
    this.clouds = [];
    for (const [x, y, s] of [[120, 90, 1], [420, 60, 0.8], [650, 130, 1.1]]) {
      const c = this.add.image(x, y, 'cloud').setScale(s).setDepth(-3).setAlpha(0.95);
      this.clouds.push(c);
    }
    this.hills = [];
    for (const x of [100, 560]) {
      this.hills.push(this.add.image(x, GROUND_Y - 40, 'hill').setDepth(-2));
    }
    this.bushes = [];
    for (const [x, y] of [[80, GROUND_Y - 14], [380, GROUND_Y - 12], [660, GROUND_Y - 15]]) {
      this.bushes.push(this.add.image(x, y, 'bush').setDepth(-1));
    }

    // 地面（静态底 + 草皮边）+ 滚动细节
    this.add.rectangle(0, GROUND_Y, WIDTH, HEIGHT - GROUND_Y, 0x7a5230).setOrigin(0).setDepth(0);
    this.add.rectangle(0, GROUND_Y, WIDTH, 12, 0x58a447).setOrigin(0).setDepth(0);
    this.add.rectangle(0, GROUND_Y + 12, WIDTH, 3, 0x79c25f).setOrigin(0).setDepth(0);
    this.groundDetails = [];
    for (let i = 0; i < 14; i++) {
      const tex = Math.random() < 0.6 ? 'tuft' : 'pebble';
      const d = this.add.image(Phaser.Math.Between(0, WIDTH),
        GROUND_Y + Phaser.Math.Between(18, 62), tex).setDepth(1);
      this.groundDetails.push(d);
    }

    // ---- 猫（容器：尾巴 + 后腿 + 身体 + 前腿，支点在脚底中心）----
    this.cat = {
      x: CAT_X, feetY: GROUND_Y, prevFeetY: GROUND_Y,
      vy: 0, grounded: true, support: 'ground', supportObj: null,
      jumps: 0, sliding: false, climbing: false, climbT: 0, climbWall: null,
      phase: 0, bob: 0, rotation: 0, scaleX: 1, scaleY: 1,
      sqX: 1, sqY: 1, chargeT: 0, // sq* 为 squash&stretch 叠加系数；chargeT 为起跳蓄力计时
      inPitFall: false, // 掉坑中（锁死，坑滑走也救不回来）
    };
    const c = this.cat;
    c.tail = this.add.image(-30, -46, 'cat-tail-' + this.skin).setOrigin(1, 0.5);
    c.legBL1 = this.add.image(-16, -34, 'cat-leg-dark-' + this.skin).setOrigin(0.5, 0.08);
    c.legBL2 = this.add.image(-10, -34, 'cat-leg-dark-' + this.skin).setOrigin(0.5, 0.08);
    c.legFL1 = this.add.image(14, -34, 'cat-leg-' + this.skin).setOrigin(0.5, 0.08);
    c.legFL2 = this.add.image(20, -34, 'cat-leg-' + this.skin).setOrigin(0.5, 0.08);
    c.body = this.add.image(0, -36, 'cat-body-' + this.skin);
    c.shadow = this.add.ellipse(CAT_X, GROUND_Y + 8, 44, 9, 0x000000, 0.22).setDepth(1);
    this.catContainer = this.add.container(CAT_X, GROUND_Y,
      [c.tail, c.legBL1, c.legBL2, c.body, c.legFL1, c.legFL2]).setDepth(5);

    // 粒子：尘土（脚下）/ 星光（吃鱼）
    this.dustFx = this.add.particles(0, 0, 'softdot', {
      speed: { min: 10, max: 55 }, lifespan: 420, frequency: -1,
      scale: { start: 0.7, end: 0 }, alpha: { start: 0.5, end: 0 },
      tint: 0xd8cdb8, emitting: false,
    }).setDepth(2);
    this.sparkFx = this.add.particles(0, 0, 'softdot', {
      speed: { min: 30, max: 110 }, lifespan: 500, frequency: -1,
      scale: { start: 0.9, end: 0 }, alpha: { start: 1, end: 0 },
      tint: [0xffffff, 0xffd93b, 0xff9f1c], blendMode: 'ADD', emitting: false,
    }).setDepth(6);

    // HUD（置顶）
    this.scoreText = this.add.text(16, 12, '分数 0', { fontSize: '24px', color: '#ffffff' })
      .setDepth(10).setStroke('#1c3a5e', 4);
    this.distText = this.add.text(16, 44, '距离 0m', { fontSize: '18px', color: '#e8f4ff' })
      .setDepth(10).setStroke('#1c3a5e', 3);
    this.bestText = this.add.text(WIDTH - 16, 12, `最高分 ${this.best}`, { fontSize: '18px', color: '#ffffff' })
      .setOrigin(1, 0).setDepth(10).setStroke('#1c3a5e', 3);
    this.fishText = this.add.text(WIDTH - 16, 40, '小鱼干 0', { fontSize: '18px', color: '#ffd93b' })
      .setOrigin(1, 0).setDepth(10).setStroke('#1c3a5e', 3);

    // 静音开关（右下角按钮 + M 键），默认开，状态存 localStorage
    this.muteBg = this.add.rectangle(WIDTH - 12, HEIGHT - 12, 96, 30, 0x14263e, 0.85)
      .setOrigin(1, 1).setDepth(21).setInteractive({ useHandCursor: true });
    this.muteText = this.add.text(WIDTH - 18, HEIGHT - 40, this.sfx.muted ? '音效：关' : '音效：开',
      { fontSize: '15px', color: '#ffffff' }).setOrigin(1, 0).setDepth(22);
    this.muteBg.on('pointerdown', () => this.toggleMute());

    // 输入：空格/上键跳，下键滑铲，R 重开
    this.keys = this.input.keyboard.addKeys('UP,DOWN,LEFT,RIGHT,SPACE,W,A,S,D,R');
    this.input.keyboard.addCapture(['UP', 'DOWN', 'LEFT', 'RIGHT', 'SPACE']);
    this.input.keyboard.on('keydown-SPACE', () => this.onJumpKey());
    this.input.keyboard.on('keydown-UP', () => this.onJumpKey());
    this.input.keyboard.on('keydown-W', () => this.onJumpKey());
    this.input.keyboard.on('keydown-DOWN', () => { if (this.state === 'playing') this.startSlide(); });
    this.input.keyboard.on('keydown-S', () => { if (this.state === 'playing') this.startSlide(); });
    this.input.keyboard.on('keyup-DOWN', () => this.endSlide());
    this.input.keyboard.on('keyup-S', () => this.endSlide());
    this.input.keyboard.on('keydown-M', () => this.toggleMute());
    this.input.keyboard.on('keydown', () => this.sfx.unlock());
    // 手机：点屏幕跳，下滑滑铲
    this.touchStartY = null;
    this.touchSliding = false;
    this.input.on('pointerdown', (p) => {
      this.sfx.unlock();
      if (this.state !== 'playing') return;
      if (p.x > WIDTH - 120 && p.y > HEIGHT - 48) return; // 静音按钮区域，不触发跳
      this.touchStartY = p.y;
      this.onJumpKey();
    });
    this.input.on('pointermove', (p) => {
      if (this.state !== 'playing' || this.touchStartY === null) return;
      if (p.y - this.touchStartY > 50 && !this.touchSliding) {
        this.touchSliding = true;
        this.startSlide();
      }
    });
    this.input.on('pointerup', () => {
      this.touchStartY = null;
      if (this.touchSliding) { this.touchSliding = false; this.endSlide(); }
    });

    this.showMenu();
    this.exposeDebug();
  }

  // ---------------- 菜单 / 结算 ----------------

  showMenu() {
    this.state = 'menu';
    this.scrollSpeed = 60; // 菜单里猫原地慢跑，背景缓缓走
    this.menuBox = this.add.container(WIDTH / 2, HEIGHT / 2).setDepth(20);
    const panel = this.add.rectangle(0, 0, 560, 340, 0x14263e, 0.95).setStrokeStyle(2, 0xffc93b);
    const title = this.add.text(0, -130, '猫跑酷', { fontSize: '56px', color: '#ffd93b' }).setOrigin(0.5);
    // 皮肤选择：三只猫，点中即换（标题屏下方的猫实时换装）
    const skinLabel = this.add.text(0, -96, '选一只猫：', { fontSize: '16px', color: '#9aa5b1' }).setOrigin(0.5);
    this.skinItems = {};
    const skinRow = [];
    SKIN_ORDER.forEach((key, i) => {
      const x = (i - 1) * 130;
      const item = this.add.container(x, -48);
      const bg = this.add.rectangle(0, 0, 112, 74, 0x0f1e33)
        .setStrokeStyle(key === this.skin ? 3 : 1, key === this.skin ? 0xffc93b : 0x3a4a63)
        .setInteractive({ useHandCursor: true });
      const img = this.add.image(0, -12, 'cat-body-' + key).setScale(0.55);
      const label = this.add.text(0, 24, SKINS[key].label, { fontSize: '15px', color: '#ffffff' }).setOrigin(0.5);
      bg.on('pointerdown', () => this.applySkin(key));
      item.add([bg, img, label]);
      this.skinItems[key] = { item, bg };
      skinRow.push(item);
    });
    const sub = this.add.text(0, 12, '空格 / 上键 / 点屏幕：跳（可二段跳）\n下键：滑铲过横杆 · 靠近高墙自动攀爬', {
      fontSize: '17px', color: '#ffffff', align: 'center', lineSpacing: 8,
    }).setOrigin(0.5);
    const btn = this.add.rectangle(0, 100, 220, 60, 0x35d07f).setInteractive({ useHandCursor: true });
    const btnText = this.add.text(0, 100, '开始跑酷', { fontSize: '26px', color: '#06281a' }).setOrigin(0.5);
    const bestLine = this.add.text(0, 152, this.best > 0 ? `最高分 ${this.best}` : '跑起来，像猫一样丝滑',
      { fontSize: '16px', color: '#9aa5b1' }).setOrigin(0.5);
    btn.on('pointerdown', () => this.startGame());
    this.menuBox.add([panel, title, skinLabel, ...skinRow, sub, btn, btnText, bestLine]);
    this.input.keyboard.once('keydown-SPACE', () => { if (this.state === 'menu') this.startGame(); });
  }

  startGame() {
    if (this.menuBox) { this.menuBox.destroy(); this.menuBox = null; }
    this.skinItems = null;
    if (this.overBox) { this.overBox.destroy(); this.overBox = null; }
    this.sfx.unlock();
    this.startBgm();
    this.clearWorld();
    this.score = 0;
    this.fishCount = 0;
    this.distPx = 0;
    this.spawnIn = 700;
    this.fishIn = 500;
    this.lastType = null;
    const c = this.cat;
    c.x = CAT_X; c.feetY = GROUND_Y; c.prevFeetY = GROUND_Y;
    c.vy = 0; c.grounded = true; c.support = 'ground'; c.supportObj = null;
    c.jumps = 0; c.sliding = false; c.climbing = false; c.climbT = 0;
    c.scaleX = 1; c.scaleY = 1; c.rotation = 0;
    c.sqX = 1; c.sqY = 1; c.chargeT = 0; c.inPitFall = false;
    this.catContainer.setPosition(CAT_X, GROUND_Y).setScale(1, 1).setRotation(0).setAlpha(1);
    // 滚动速度不直接置位，update 里缓动逼近目标速度（视频观察 4：没有急刹）
    this.state = 'playing';
    this.updateHUD();
  }

  // ---------------- 皮肤 / 音效 ----------------

  applySkin(skin) {
    if (!SKINS[skin]) return;
    this.skin = skin;
    try { localStorage.setItem('cat-parkour-skin', skin); } catch (e) { /* 无痕迹模式 */ }
    const c = this.cat;
    if (c.body) {
      c.body.setTexture('cat-body-' + skin);
      c.legBL1.setTexture('cat-leg-dark-' + skin);
      c.legBL2.setTexture('cat-leg-dark-' + skin);
      c.legFL1.setTexture('cat-leg-' + skin);
      c.legFL2.setTexture('cat-leg-' + skin);
      c.tail.setTexture('cat-tail-' + skin);
    }
    if (this.skinItems) {
      for (const [key, item] of Object.entries(this.skinItems)) {
        item.bg.setStrokeStyle(key === skin ? 3 : 1, key === skin ? 0xffc93b : 0x3a4a63);
      }
    }
  }

  toggleMute() {
    this.sfx.muted = !this.sfx.muted;
    try { localStorage.setItem('cat-parkour-muted', this.sfx.muted ? '1' : '0'); } catch (e) { /* 无痕迹模式 */ }
    if (this.muteText) this.muteText.setText(this.sfx.muted ? '音效：关' : '音效：开');
    return this.sfx.muted;
  }

  startBgm() {
    this.bgmStepIdx = 0;
    if (this.bgmEvent) this.bgmEvent.remove();
    this.bgmEvent = this.time.addEvent({
      delay: BGM_STEP_MS, loop: true, callback: () => this.bgmStep(),
    });
  }

  stopBgm() {
    if (this.bgmEvent) { this.bgmEvent.remove(); this.bgmEvent = null; }
  }

  bgmStep() {
    if (this.state !== 'playing') return;
    const i = this.bgmStepIdx % 16;
    this.bgmStepIdx++;
    const m = BGM_MELODY[i];
    if (m) this.sfx.tone({ f0: this.sfx.noteFreq(m), dur: 0.2, type: 'triangle', vol: 0.06 });
    const b = BGM_BASS[i];
    if (b) this.sfx.tone({ f0: this.sfx.noteFreq(b), dur: 0.24, type: 'sine', vol: 0.08 });
  }

  gameOver(reason) {
    if (this.state !== 'playing' && this.state !== 'dying') return;
    this.state = 'over';
    this.scrollSpeed = 0;
    this.sfx.play('gameover');
    const distM = Math.floor(this.distPx / 50);
    const isRecord = this.score > this.best;
    if (isRecord) {
      this.best = this.score;
      localStorage.setItem('cat-parkour-best', String(this.best));
    }
    this.overBox = this.add.container(WIDTH / 2, HEIGHT / 2).setDepth(20);
    const panel = this.add.rectangle(0, 0, 560, 360, 0x14263e, 0.97).setStrokeStyle(2, 0xe5484d);
    const title = this.add.text(0, -125, reason, { fontSize: '42px', color: '#ff6b6b' }).setOrigin(0.5);
    const scoreLine = this.add.text(0, -55, `分数：${this.score}`, { fontSize: '26px', color: '#ffffff' }).setOrigin(0.5);
    const distLine = this.add.text(0, -12, `跑了 ${distM}m · 吃到 ${this.fishCount} 条小鱼干`, { fontSize: '20px', color: '#e8f4ff' }).setOrigin(0.5);
    const recordLine = this.add.text(0, 30, isRecord ? '新纪录！' : `最高分：${this.best}`, {
      fontSize: '20px', color: isRecord ? '#ffd93b' : '#9aa5b1',
    }).setOrigin(0.5);
    const btn = this.add.rectangle(0, 100, 220, 60, 0x35d07f).setInteractive({ useHandCursor: true });
    const btnText = this.add.text(0, 100, '再来一把', { fontSize: '26px', color: '#06281a' }).setOrigin(0.5);
    const hint = this.add.text(0, 150, '或按 R 键', { fontSize: '16px', color: '#9aa5b1' }).setOrigin(0.5);
    btn.on('pointerdown', () => this.startGame());
    this.overBox.add([panel, title, scoreLine, distLine, recordLine, btn, btnText, hint]);
    this.input.keyboard.once('keydown-R', () => { if (this.state === 'over') this.startGame(); });
  }

  // ---------------- 操作 ----------------

  onJumpKey() {
    if (this.state === 'menu') { this.startGame(); return; }
    if (this.state !== 'playing') return;
    const c = this.cat;
    if (c.climbing) return;
    if (c.grounded) {
      // 视频观察 4：起跳前先下压蓄力 2-3 帧（约 45ms），再发力起跳
      if (c.chargeT > 0) return; // 蓄力中不再重复触发
      c.chargeT = 0.045;
      c.sliding = false;
    } else if (c.jumps < 2) {
      c.vy = DJUMP_V;
      c.jumps = 2;
      c.sqY = 1.12; c.sqX = 0.94;
      this.dustFx.explode(4, c.x, c.feetY + 6);
      this.sfx.play('doubleJump');
    }
  }

  doJump() {
    const c = this.cat;
    c.vy = JUMP_V;
    c.grounded = false;
    c.support = null;
    c.jumps = 1;
    c.sqY = 1.14; c.sqX = 0.92; // 起跳拉伸
    this.dustFx.explode(5, c.x, GROUND_Y);
    this.sfx.play('jump');
  }

  startSlide() {
    const c = this.cat;
    if (this.state !== 'playing' || c.climbing || !c.grounded || c.sliding) return;
    c.sliding = true;
    this.sfx.play('slide');
  }

  endSlide() {
    this.cat.sliding = false;
  }

  // ---------------- 生成 ----------------

  clearWorld() {
    for (const o of this.obstacles) o.img.destroy();
    for (const p of this.pits) p.img.destroy();
    for (const f of this.fishes) f.img.destroy();
    this.obstacles = [];
    this.pits = [];
    this.fishes = [];
  }

  difficulty() {
    return Math.min(1, this.distPx / 3000); // 3000px 后满难度
  }

  nextGap() {
    const d = this.difficulty();
    let gap = 340 + Phaser.Math.Between(0, 140) - d * 90;
    if (this.lastType === 'pit') gap += 100; // 坑后多留落地空间
    if (this.lastType === 'wall') gap += 40;
    return Math.max(280, gap);
  }

  spawnPattern() {
    const x = WIDTH + 80;
    const r = Math.random();
    if (r < 0.30) this.addObstacle('crate', x);
    else if (r < 0.50) this.addObstacle('bar', x);
    else if (r < 0.68) this.addObstacle('wall', x);
    else if (r < 0.85) this.addPit(x, 100 + Phaser.Math.Between(0, 30));
    else this.addPlatform(x, true);
    if (Math.random() < 0.45) this.spawnFishArc(x + 130);
  }

  addObstacle(type, x) {
    const defs = {
      crate: { tex: 'crate', w: 46, h: 46, y: GROUND_Y - 46 },
      bar: { tex: 'bar', w: 76, h: 30, y: GROUND_Y - 64 },
      wall: { tex: 'wall', w: 40, h: 110, y: GROUND_Y - 110 },
    };
    const d = defs[type];
    const img = this.add.image(x + d.w / 2, d.y + d.h / 2, d.tex).setDepth(4);
    const o = { type, x, y: d.y, w: d.w, h: d.h, img, climbed: false };
    this.obstacles.push(o);
    this.lastType = type;
    return o;
  }

  addPit(x, w) {
    const img = this.add.image(x + w / 2, GROUND_Y + 40, 'pit')
      .setDisplaySize(w, 80).setDepth(2);
    const p = { x, w, img };
    this.pits.push(p);
    this.lastType = 'pit';
    return p;
  }

  addPlatform(x, withFish) {
    const top = 400;
    const img = this.add.image(x + 65, top + 9, 'platform').setDepth(3);
    const o = { type: 'platform', x, y: top, w: 130, h: 18, img, top, climbed: false };
    this.obstacles.push(o);
    this.lastType = 'platform';
    if (withFish) {
      for (const dx of [25, 65, 105]) this.addFish(x + dx, top - 28);
    }
    return o;
  }

  addFish(x, y) {
    const img = this.add.image(x, y, 'fish').setDepth(3);
    const f = { x, y, img };
    this.fishes.push(f);
    return f;
  }

  spawnFishArc(x) {
    this.addFish(x, GROUND_Y - 80);
    this.addFish(x + 46, GROUND_Y - 120);
    this.addFish(x + 92, GROUND_Y - 80);
  }

  spawnFishLine(x) {
    for (const dx of [0, 46, 92]) this.addFish(x + dx, GROUND_Y - 40);
  }

  // ---------------- 碰撞 / 物理 ----------------

  catBox() {
    const c = this.cat;
    const h = c.sliding ? CAT_SLIDE_H : CAT_H;
    return { x0: c.x - CAT_W / 2, x1: c.x + CAT_W / 2, y0: c.feetY - h, y1: c.feetY };
  }

  inPit(x) {
    for (const p of this.pits) {
      if (x > p.x + 8 && x < p.x + p.w - 8) return true;
    }
    return false;
  }

  platformAt(x) {
    for (const o of this.obstacles) {
      if (o.type === 'platform' && x > o.x - 6 && x < o.x + o.w + 6) return o;
    }
    return null;
  }

  landOn(y, support, obj) {
    const c = this.cat;
    const fallSpeed = c.vy;
    c.feetY = y;
    c.vy = 0;
    const wasAir = !c.grounded;
    c.grounded = true;
    c.support = support;
    c.supportObj = obj;
    c.jumps = 0;
    c.inPitFall = false;
    if (wasAir && fallSpeed > 350) {
      // 落地压缩：掉得越狠压得越扁，随后回弹（视频观察 2/3：落地极软、落地即跑）
      c.sqY = Math.max(0.75, 1 - fallSpeed * 0.00045);
      c.sqX = 1 + (1 - c.sqY) * 0.7;
      this.dustFx.explode(6, c.x, y);
    }
  }

  startClimb(wall) {
    const c = this.cat;
    c.climbing = true;
    this.sfx.play('climb');
    c.climbT = 0;
    c.climbWall = wall;
    c.vy = 0;
    c.grounded = false;
    c.support = null;
    c.sliding = false;
    c.inPitFall = false;
    wall.climbed = true;
    // 世界滚动速度由 update 里的缓动逼近 0，不急刹（视频观察 4）
  }

  updateClimb(dt) {
    const c = this.cat;
    const wall = c.climbWall;
    c.climbT += dt;
    const t = c.climbT;
    const wallTop = GROUND_Y - 110;
    // 腿快速蹬墙，越接近墙顶步幅渐收（视频观察 4）
    const climbK = Math.min(1, t / 0.55);
    c.phase += dt * 26 * (1 - 0.55 * climbK);
    c.legFL1.rotation = Math.sin(c.phase) * 1.1;
    c.legFL2.rotation = Math.sin(c.phase + 0.6) * 1.1;
    c.legBL1.rotation = Math.sin(c.phase + Math.PI) * 1.1;
    c.legBL2.rotation = Math.sin(c.phase + Math.PI + 0.6) * 1.1;
    // 尾巴竖直当平衡器（视频观察 5）
    c.tail.rotation = -0.9 + Math.sin(c.phase * 0.5) * 0.12;
    if (t < 0.55) {
      // 沿墙面向上爬
      const k = t / 0.55;
      const s = k * k * (3 - 2 * k); // smoothstep
      c.feetY = GROUND_Y + (wallTop - GROUND_Y) * s;
      c.rotation = -0.95 * k;
      c.x = wall.x + wall.w / 2 + 26;
    } else if (t < 0.95) {
      // 翻过墙顶：小跳弧线，墙从身后滑走
      const k = (t - 0.55) / 0.4;
      c.feetY = wallTop - Math.sin(k * Math.PI) * 46;
      c.rotation = -0.95 * (1 - k);
      c.x = CAT_X;
      wall.x = Phaser.Math.Linear(wall.x, CAT_X - 90, k * k);
      wall.img.setPosition(wall.x + wall.w / 2, wall.y + wall.h / 2);
    } else {
      // 落地
      c.climbing = false;
      c.climbWall = null;
      c.rotation = 0;
      c.feetY = GROUND_Y;
      c.grounded = true;
      c.support = 'ground';
      c.jumps = 0;
      c.sqY = 0.8; c.sqX = 1.1;
      this.dustFx.explode(6, c.x, GROUND_Y);
    }
    this.catContainer.setPosition(c.x, c.feetY + c.bob);
    this.catContainer.setScale(c.scaleX * c.sqX, c.scaleY * c.sqY);
    this.catContainer.setRotation(c.rotation);
  }

  die(reason) {
    if (this.state !== 'playing') return;
    this.state = 'dying';
    this.scrollSpeed = 0;
    this.stopBgm();
    this.sfx.play(reason === '掉进坑里了！' ? 'pit' : 'crash');
    const c = this.cat;
    c.sliding = false;
    c.chargeT = 0;
    this.tweens.add({
      targets: this.catContainer, angle: 140, y: c.feetY + 46,
      duration: 420, ease: 'Cubic.easeIn',
    });
    this.time.delayedCall(550, () => this.gameOver(reason));
  }

  updateHUD() {
    this.score = Math.floor(this.distPx / 50) + this.fishCount * 50;
    this.scoreText.setText(`分数 ${this.score}`);
    this.distText.setText(`距离 ${Math.floor(this.distPx / 50)}m`);
    this.bestText.setText(`最高分 ${this.best}`);
    this.fishText.setText(`小鱼干 ${this.fishCount}`);
  }

  // ---------------- 主循环 ----------------

  update(time, delta) {
    const dt = Math.min(delta / 1000, 0.05);
    const c = this.cat;

    // 背景视差（菜单和游玩都走）
    const bgSpeed = this.state === 'menu' ? 60 : this.scrollSpeed;
    for (const cl of this.clouds) {
      cl.x -= 18 * dt;
      if (cl.x < -140) cl.x = WIDTH + 140;
    }
    for (const h of this.hills) {
      h.x -= bgSpeed * 0.2 * dt;
      if (h.x < -160) h.x += 960;
    }
    for (const b of this.bushes) {
      b.x -= bgSpeed * 0.5 * dt;
      if (b.x < -60) b.x += 920;
    }
    for (const d of this.groundDetails) {
      d.x -= bgSpeed * dt;
      if (d.x < -20) {
        d.x = WIDTH + Phaser.Math.Between(0, 60);
        d.y = GROUND_Y + Phaser.Math.Between(18, 62);
      }
    }

    // 菜单：猫原地跑
    if (this.state === 'menu') {
      this.animateRun(dt);
      this.catContainer.setPosition(c.x, c.feetY + c.bob);
      this.catContainer.setScale(c.scaleX * c.sqX, c.scaleY * c.sqY);
      this.catContainer.setRotation(c.rotation);
      return;
    }
    if (this.state === 'dying' || this.state === 'over') return;

    // ---- playing ----
    // 速度全程缓动：滚动速度向目标值平滑逼近，不急刹（视频观察 4）
    this.scrollSpeed += ((c.climbing ? 0 : SCROLL) - this.scrollSpeed) * Math.min(1, dt * 12);
    // 起跳蓄力：下压约 45ms（2-3 帧）后发力（视频观察 4）
    if (c.chargeT > 0) {
      c.chargeT -= dt;
      if (c.grounded) {
        c.sqY += (0.78 - c.sqY) * Math.min(1, dt * 18);
        c.sqX += (1.08 - c.sqX) * Math.min(1, dt * 18);
      }
      if (c.chargeT <= 0) {
        c.chargeT = 0;
        if (c.grounded) this.doJump();
      }
    }
    if (c.climbing) {
      this.updateClimb(dt);
      return;
    }

    const move = this.scrollSpeed * dt;
    this.distPx += move;

    // 移动世界
    for (const o of this.obstacles) {
      o.x -= move;
      o.img.setPosition(o.x + o.w / 2, o.y + o.h / 2);
    }
    for (const p of this.pits) {
      p.x -= move;
      p.img.setPosition(p.x + p.w / 2, GROUND_Y + 40);
    }
    for (const f of this.fishes) {
      f.x -= move;
      f.img.setPosition(f.x, f.y + Math.sin((time + f.x) / 300) * 3);
    }
    // 清理出界
    this.obstacles = this.obstacles.filter((o) => {
      if (o.x + o.w < -80) { o.img.destroy(); return false; }
      return true;
    });
    this.pits = this.pits.filter((p) => {
      if (p.x + p.w < -80) { p.img.destroy(); return false; }
      return true;
    });
    this.fishes = this.fishes.filter((f) => {
      if (f.x < -60) { f.img.destroy(); return false; }
      return true;
    });

    // 生成
    if (this.spawnEnabled) {
      this.spawnIn -= move;
      if (this.spawnIn <= 0) {
        this.spawnPattern();
        this.spawnIn = this.nextGap();
      }
      this.fishIn -= move;
      if (this.fishIn <= 0) {
        this.spawnFishLine(WIDTH + 80);
        this.fishIn = 1400 + Phaser.Math.Between(0, 900);
      }
    }

    // ---- 猫物理 ----
    c.prevFeetY = c.feetY;
    c.vy += GRAVITY * dt;
    c.feetY += c.vy * dt;
    if (c.vy >= 0) {
      const plat = this.platformAt(c.x);
      if (plat && c.prevFeetY <= plat.top + 8 && c.feetY >= plat.top) {
        this.landOn(plat.top, 'platform', plat);
      } else if (c.feetY >= GROUND_Y) {
        if (this.inPit(c.x)) {
          // 脚下是坑：开始掉坑，锁死状态（坑滑走也救不回来），落地标志清掉
          if (c.grounded) {
            c.grounded = false;
            c.support = null;
            c.inPitFall = true;
          }
        } else {
          this.landOn(GROUND_Y, 'ground', null);
        }
      }
    }
    // 掉进坑里（掉下地面 60px 即判定，不用等掉出屏幕）
    if (c.inPitFall && c.feetY > GROUND_Y + 60) {
      this.die('掉进坑里了！');
      return;
    }
    // 走出平台边缘 -> 掉落
    if (c.grounded && c.support === 'platform' && !this.platformAt(c.x)) {
      c.grounded = false;
      c.support = null;
      c.vy = 0;
    }
    // 掉进坑里
    if (c.feetY > HEIGHT + 60) {
      this.die('掉进坑里了！');
      return;
    }

    // ---- 动作动画（丝滑跑动循环）----
    this.animateRun(dt);
    // squash & stretch 叠加系数回弹
    const rec = Math.min(1, dt * 10);
    c.sqY += (1 - c.sqY) * rec;
    c.sqX += (1 - c.sqX) * rec;
    this.catContainer.setPosition(c.x, c.feetY + c.bob);
    this.catContainer.setScale(c.scaleX * c.sqX, c.scaleY * c.sqY);
    this.catContainer.setRotation(c.rotation);

    // 影子：离地越高越小越淡
    const hAbove = Math.max(0, GROUND_Y - c.feetY);
    const shScale = 1 - Math.min(0.55, hAbove / 400);
    c.shadow.setScale(shScale, shScale).setAlpha(0.22 * shScale);
    c.shadow.setPosition(c.x, (c.support === 'platform' && c.grounded ? c.feetY : GROUND_Y) + 8);

    // 跑步尘土
    if (c.grounded && !c.sliding) {
      this.dustT += dt;
      if (this.dustT > 0.24) {
        this.dustT = 0;
        this.dustFx.explode(2, c.x - 14, GROUND_Y);
      }
    }

    // ---- 碰撞 ----
    const box = this.catBox();
    for (const o of this.obstacles) {
      if (o.type === 'platform') continue;
      const ox0 = o.x, ox1 = o.x + o.w, oy0 = o.y, oy1 = o.y + o.h;
      if (box.x1 < ox0 + 4 || box.x0 > ox1 - 4 || box.y1 < oy0 + 4 || box.y0 > oy1 - 4) continue;
      if (o.type === 'crate') { this.die('撞到木箱了！'); return; }
      if (o.type === 'bar') { this.die('撞到横杆了！'); return; }
      if (o.type === 'wall' && !o.climbed && c.feetY > o.y + 16) {
        this.startClimb(o);
        return;
      }
    }

    // ---- 吃鱼 ----
    const cx = c.x, cy = c.feetY - 24;
    for (const f of this.fishes) {
      if (Math.abs(f.x - cx) < 32 && Math.abs(f.y - cy) < 34) {
        f.img.destroy();
        this.fishes.splice(this.fishes.indexOf(f), 1);
        this.fishCount += 1;
        this.sfx.play('fish');
        this.sparkFx.explode(10, f.x, f.y);
        const pop = this.add.text(f.x, f.y - 10, '+50', { fontSize: '20px', color: '#ffd93b' })
          .setOrigin(0.5).setDepth(11).setStroke('#7a5222', 3);
        this.tweens.add({ targets: pop, y: f.y - 44, alpha: 0, duration: 650, onComplete: () => pop.destroy() });
        break;
      }
    }

    this.updateHUD();
  }

  // 丝滑跑动循环（按视频观察 1/2/4/5 实现）：
  // 疾驰步态在“落地蜷缩”与“腾空伸展”两个极端姿态之间平滑过渡，
  // 脊柱像弹簧，重心高度走平滑正弦曲线；约一半步态时间四爪离地。
  animateRun(dt) {
    const c = this.cat;
    if (c.climbing) return;
    if (c.sliding && c.grounded) {
      const t = Math.min(1, dt * 12);
      c.legFL1.rotation += (1.25 - c.legFL1.rotation) * t;
      c.legFL2.rotation += (1.1 - c.legFL2.rotation) * t;
      c.legBL1.rotation += (-1.25 - c.legBL1.rotation) * t;
      c.legBL2.rotation += (-1.1 - c.legBL2.rotation) * t;
      c.tail.rotation = -0.7; // 滑铲时尾巴上翘
      c.bob = 0;
      c.scaleY += (0.62 - c.scaleY) * t;
      c.scaleX += (1.12 - c.scaleX) * t;
      return;
    }
    if (c.grounded) {
      // 蓄力时腿定住、身体下压（视频观察 4）
      if (c.chargeT > 0) {
        c.bob = 2;
        c.rotation = 0.04;
        c.scaleX = 1.05;
        c.scaleY = 0.95;
        return;
      }
      c.phase += dt * 20; // 步频与 300px/s 滚动速度匹配
      const p = c.phase;
      const smooth = (x) => { const s = (Math.sin(x) + 1) / 2; return s * s * (3 - 2 * s); };
      const kF = smooth(p);            // 前腿：伸展 <-> 蜷缩
      const kB = smooth(p + 0.9);      // 后腿滞后约半拍
      const k = (kF + kB) / 2;
      const lerp = (a, b, t) => a + (b - a) * t;
      // 前腿：落地时前探撑地，腾空时收回胸下；后腿反之
      c.legFL1.rotation = lerp(0.95, -0.75, kF);
      c.legFL2.rotation = lerp(0.85, -0.6, smooth(p + 0.35));
      c.legBL1.rotation = lerp(-0.95, 0.75, kB);
      c.legBL2.rotation = lerp(-0.85, 0.6, smooth(p + 0.9 + 0.35));
      c.bob = lerp(2.5, -6, k);                 // 起伏：蜷缩低、伸展高
      c.rotation = lerp(0.06, -0.04, k);        // 身体轻微俯仰
      c.scaleX = lerp(1.08, 1.14, k);           // 伸展时身体拉长
      c.scaleY = lerp(0.88, 0.96, k);           // 蜷缩时身体压扁
      // 视频观察 5：尾巴是独立平衡器，奔跑时向后上方扬，摆动滞后身体约半拍
      c.tail.rotation = lerp(-0.25, -0.6, k) + Math.sin(p * 0.5 - 1.0) * 0.2;
    } else {
      // 空中：前腿前探、后腿后蹬的腾跃姿势，身体拉成直线
      const t = Math.min(1, dt * 10);
      c.legFL1.rotation += (1.05 - c.legFL1.rotation) * t;
      c.legFL2.rotation += (0.7 - c.legFL2.rotation) * t;
      c.legBL1.rotation += (-0.9 - c.legBL1.rotation) * t;
      c.legBL2.rotation += (-0.6 - c.legBL2.rotation) * t;
      // 视频观察 5：腾空时尾巴竖直
      c.tail.rotation += (-1.2 - c.tail.rotation) * t;
      c.bob = 0;
      c.scaleX += (1.12 - c.scaleX) * t;
      c.scaleY += (0.96 - c.scaleY) * t;
    }
  }

  exposeDebug() {
    window.__game = {
      scene: this,
      state: () => this.state,
      score: () => this.score,
      distance: () => Math.floor(this.distPx / 50),
      fishCount: () => this.fishCount,
      cat: () => ({
        x: Math.round(this.cat.x), y: Math.round(this.cat.feetY),
        vy: Math.round(this.cat.vy), grounded: this.cat.grounded,
        sliding: this.cat.sliding, climbing: this.cat.climbing, jumps: this.cat.jumps,
      }),
      obstacles: () => this.obstacles.map((o) => ({ type: o.type, x: Math.round(o.x), y: o.y, w: o.w, h: o.h })),
      pits: () => this.pits.map((p) => ({ x: Math.round(p.x), w: p.w })),
      fishes: () => this.fishes.map((f) => ({ x: Math.round(f.x), y: Math.round(f.y) })),
      start: () => this.startGame(),
      jump: () => this.onJumpKey(),
      slide: (on) => (on ? this.startSlide() : this.endSlide()),
      setSpawn: (on) => { this.spawnEnabled = on; },
      // 生成类调试函数只返回纯数据（不含 Phaser 对象），避免跨进程序列化问题
      spawnCrate: (x) => { const o = this.addObstacle('crate', x); return { type: o.type, x: o.x }; },
      spawnBar: (x) => { const o = this.addObstacle('bar', x); return { type: o.type, x: o.x }; },
      spawnWall: (x) => { const o = this.addObstacle('wall', x); return { type: o.type, x: o.x }; },
      spawnPit: (x, w) => { const o = this.addPit(x, w); return { x: o.x, w: o.w }; },
      spawnPlatform: (x) => { const o = this.addPlatform(x, true); return { type: o.type, x: o.x }; },
      spawnFish: (x, y) => { const f = this.addFish(x, y); return { x: f.x, y: f.y }; },
      teleport: (x, y) => { this.cat.feetY = y; this.cat.x = x; },
      skin: () => this.skin,
      setSkin: (s) => { this.applySkin(s); return this.skin; },
      muted: () => this.sfx.muted,
      toggleMute: () => this.toggleMute(),
      sfxLog: () => [...this.sfx.log],
      bgmPlaying: () => !!this.bgmEvent && this.state === 'playing',
    };
  }
}

window.__phaserVersion = Phaser.VERSION;

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: WIDTH,
  height: HEIGHT,
  backgroundColor: '#79b5e8',
  scene: [CatParkour],
});
