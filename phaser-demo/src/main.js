// 摘星星 · Phaser 演示游戏
// 全部原创代码，画面全部程序化绘制，无外部素材、无联网。
// 玩法：方向键 / WASD 移动，吃星星 +10 分；撞到红色陨石或时间到就结算。

const WIDTH = 800;
const HEIGHT = 600;
const GAME_TIME = Number(new URLSearchParams(location.search).get('time')) || 60;

// 五角星顶点（10 个点，外 / 内半径交替）
function starPoints(cx, cy, outerR, innerR, rot = -Math.PI / 2) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = rot + (i * Math.PI) / 5;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

// 不规则多边形顶点（固定半径表，保证每次画出来一样）
function polyPoints(cx, cy, radii, rot = 0) {
  const pts = [];
  for (let i = 0; i < radii.length; i++) {
    const a = rot + (i * Math.PI * 2) / radii.length;
    pts.push({ x: cx + Math.cos(a) * radii[i], y: cy + Math.sin(a) * radii[i] });
  }
  return pts;
}

class StarGame extends Phaser.Scene {
  constructor() {
    super('StarGame');
    this.state = 'menu'; // menu | playing | over
    this.score = 0;
    this.best = Number(localStorage.getItem('star-catcher-best') || 0);
    this.timeLeft = GAME_TIME;
    this.starTimer = null;
    this.hazardTimer = null;
    this.countdown = null;
    this.hazardFx = new Map(); // 陨石 -> { flame, smoke } 粒子发射器
  }

  preload() {
    const g = this.make.graphics({ x: 0, y: 0, add: false });

    // ---- 柔和圆点（粒子贴图，火焰 / 烟雾 / 星光共用）----
    g.fillStyle(0xffffff, 0.25);
    g.fillCircle(8, 8, 7);
    g.fillStyle(0xffffff, 0.5);
    g.fillCircle(8, 8, 5);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(8, 8, 2.5);
    g.generateTexture('softdot', 16, 16);

    // ---- 玩家：绿球（光晕环 + 深绿边 + 高光 + 亮点 + 底影）----
    g.clear();
    g.lineStyle(3, 0x35d07f, 0.35);
    g.strokeCircle(20, 20, 18.5);
    g.fillStyle(0x1e9e5a, 1);
    g.fillCircle(20, 20, 17);
    g.fillStyle(0x35d07f, 1);
    g.fillCircle(20, 20, 14.5);
    g.fillStyle(0x1e7a45, 0.5);
    g.fillCircle(24, 26, 6);
    g.fillStyle(0x9ff0c0, 0.9);
    g.fillCircle(15, 14, 5);
    g.fillStyle(0xffffff, 0.95);
    g.fillCircle(13.5, 12.5, 2);
    g.generateTexture('player', 40, 40);

    // ---- 星星：金色五角星（光晕层 + 深琥珀描边 + 分层金色刻面 + 白色亮点 + 四角星芒）----
    g.clear();
    g.fillStyle(0xff9f1c, 0.16);
    g.fillPoints(starPoints(40, 40, 33, 14), true);
    g.fillStyle(0xffc93b, 0.22);
    g.fillPoints(starPoints(40, 40, 30, 13), true);
    g.fillStyle(0xd97706, 1);
    g.fillPoints(starPoints(40, 40, 27, 11.5), true);
    g.fillStyle(0xffc93b, 1);
    g.fillPoints(starPoints(40, 40, 25, 10.5), true);
    g.fillStyle(0xffd93b, 1);
    g.fillPoints(starPoints(40, 40, 19, 8), true);
    g.fillStyle(0xffe98a, 1);
    g.fillPoints(starPoints(40, 40, 12, 5), true);
    g.fillStyle(0xfff6c9, 0.95);
    g.fillCircle(40, 40, 3.5);
    g.fillStyle(0xffffff, 0.9);
    g.fillCircle(35, 34, 1.8);
    // 大星芒（右上）
    g.fillStyle(0xffffff, 0.95);
    g.fillPoints([
      { x: 62, y: 6 }, { x: 65, y: 13 },
      { x: 72, y: 16 }, { x: 65, y: 19 },
      { x: 62, y: 26 }, { x: 59, y: 19 },
      { x: 52, y: 16 }, { x: 59, y: 13 },
    ], true);
    // 小星芒（左下）
    g.fillStyle(0xffffff, 0.8);
    g.fillPoints([
      { x: 18, y: 54 }, { x: 20, y: 58 },
      { x: 24, y: 60 }, { x: 20, y: 62 },
      { x: 18, y: 66 }, { x: 16, y: 62 },
      { x: 12, y: 60 }, { x: 16, y: 58 },
    ], true);
    g.generateTexture('star', 80, 80);

    // ---- 陨石：不规则岩石球（刻面明暗 + 陨石坑 + 迎风面烧红亮边 + 余烬点）----
    g.clear();
    const ROCK = [30, 27, 31, 26, 29, 32, 27, 30, 26, 31];
    g.fillStyle(0x5d4a3a, 1);
    g.fillPoints(polyPoints(40, 40, ROCK), true);
    // 底影（右下）
    g.fillStyle(0x3d2f24, 0.55);
    g.fillPoints(polyPoints(44, 45, ROCK.map(r => r * 0.72)), true);
    // 受光面（左上）
    g.fillStyle(0x8a7360, 0.5);
    g.fillPoints(polyPoints(36, 35, ROCK.map(r => r * 0.62)), true);
    // 陨石坑：暗底 + 左上高光弧
    const craters = [[30, 32, 7], [52, 48, 8], [50, 26, 5]];
    for (const [cx, cy, r] of craters) {
      g.fillStyle(0x2e2118, 1);
      g.fillCircle(cx, cy, r);
      g.lineStyle(1, 0x1f150e, 1);
      g.strokeCircle(cx, cy, r);
      g.lineStyle(2, 0xa08a70, 0.75);
      g.beginPath();
      g.arc(cx, cy, r - 1.5, Math.PI, Math.PI * 1.5);
      g.strokePath();
    }
    // 迎风面烧红亮边（右上弧，三层由外向内收紧变亮）
    const rimPasses = [
      [8, 0xff6b35, 0.22],
      [5, 0xff8c42, 0.5],
      [2.5, 0xffd93b, 0.95],
    ];
    for (const [w, color, alpha] of rimPasses) {
      g.lineStyle(w, color, alpha);
      g.beginPath();
      g.arc(40, 40, 30, -1.2, 0.6);
      g.strokePath();
    }
    // 余烬点（沿亮边）
    for (const a of [-1.0, -0.5, 0.1, 0.45]) {
      g.fillStyle(0xffd93b, 0.9);
      g.fillCircle(40 + Math.cos(a) * 30, 40 + Math.sin(a) * 30, 2);
    }
    // 岩石斑点
    g.fillStyle(0x9c8874, 0.5);
    for (const [x, y, r] of [[26, 44, 1.5], [34, 54, 1.2], [58, 36, 1.5], [62, 58, 1.2], [44, 62, 1.5], [28, 20, 1.2], [58, 20, 1.2], [36, 42, 1]]) {
      g.fillCircle(x, y, r);
    }
    g.generateTexture('hazard', 80, 80);

    g.destroy();
  }

  create() {
    // 背景点点星空
    this.add.rectangle(0, 0, WIDTH, HEIGHT, 0x0b1020).setOrigin(0);
    const bg = this.add.graphics();
    for (let i = 0; i < 90; i++) {
      bg.fillStyle(0xffffff, Phaser.Math.FloatBetween(0.15, 0.7));
      bg.fillCircle(Phaser.Math.Between(0, WIDTH), Phaser.Math.Between(0, HEIGHT), Phaser.Math.Between(1, 2));
    }

    // HUD（置顶，避免被粒子盖住）
    this.scoreText = this.add.text(16, 14, '分数 0', { fontSize: '24px', color: '#ffffff' }).setDepth(10);
    this.timeText = this.add.text(WIDTH - 16, 14, `时间 ${GAME_TIME}s`, { fontSize: '24px', color: '#ffffff' }).setOrigin(1, 0).setDepth(10);
    this.bestText = this.add.text(16, 46, `最高分 ${this.best}`, { fontSize: '16px', color: '#9aa5b1' }).setDepth(10);

    // 玩家
    this.player = this.physics.add.sprite(WIDTH / 2, HEIGHT / 2, 'player');
    this.player.setCollideWorldBounds(true);
    this.player.setVisible(false);
    this.player.setDepth(3);
    this.player.body.enable = false;

    this.stars = this.physics.add.group();
    this.hazards = this.physics.add.group();
    this.physics.add.overlap(this.player, this.stars, this.collectStar, null, this);
    this.physics.add.overlap(this.player, this.hazards, this.hitHazard, null, this);

    // 输入：方向键 + WASD（Phaser 4 没有 createCursorObjects，用 addKeys）
    this.cursors = this.input.keyboard.addKeys('UP,DOWN,LEFT,RIGHT');
    this.keys = this.input.keyboard.addKeys('W,A,S,D,R');
    this.input.keyboard.addCapture(['UP', 'DOWN', 'LEFT', 'RIGHT', 'SPACE']);

    this.showMenu();
    this.exposeDebug();
  }

  showMenu() {
    this.state = 'menu';
    this.menuBox = this.add.container(WIDTH / 2, HEIGHT / 2).setDepth(20);
    const panel = this.add.rectangle(0, 0, 520, 300, 0x141b33, 0.95).setStrokeStyle(2, 0x3b82f6);
    const title = this.add.text(0, -100, '摘星星', { fontSize: '56px', color: '#ffd93b' }).setOrigin(0.5);
    const sub = this.add.text(0, -30, '方向键 / WASD 移动，吃星星 +10 分\n别碰红色陨石，时间到就结算', {
      fontSize: '20px', color: '#ffffff', align: 'center', lineSpacing: 10,
    }).setOrigin(0.5);
    const btn = this.add.rectangle(0, 90, 200, 56, 0x35d07f).setInteractive({ useHandCursor: true });
    const btnText = this.add.text(0, 90, '开始游戏', { fontSize: '24px', color: '#06281a' }).setOrigin(0.5);
    btn.on('pointerdown', () => this.startGame());
    this.menuBox.add([panel, title, sub, btn, btnText]);
  }

  startGame() {
    if (this.menuBox) this.menuBox.destroy();
    if (this.overBox) this.overBox.destroy();
    // 先清掉上一局的粒子发射器，再清游戏对象
    this.stars.getChildren().forEach(s => { if (s.fx) s.fx.destroy(); });
    this.hazards.getChildren().forEach(h => this.destroyHazardFx(h));
    this.hazardFx.clear();
    this.stars.clear(true, true);
    this.hazards.clear(true, true);
    this.score = 0;
    this.timeLeft = GAME_TIME;
    this.updateHUD();
    this.player.setVisible(true);
    this.player.body.enable = true;
    this.player.setPosition(WIDTH / 2, HEIGHT / 2);
    this.player.setVelocity(0, 0);
    this.state = 'playing';

    // 先放 3 颗星星开局
    for (let i = 0; i < 3; i++) this.spawnStar();
    this.starTimer = this.time.addEvent({ delay: 900, loop: true, callback: () => {
      if (this.stars.getLength() < 6) this.spawnStar();
    }});
    this.hazardTimer = this.time.addEvent({ delay: 2600, loop: true, callback: () => {
      if (this.hazards.getLength() < 6) this.spawnHazard();
    }});
    this.countdown = this.time.addEvent({ delay: 1000, loop: true, callback: () => {
      this.timeLeft -= 1;
      this.updateHUD();
      if (this.timeLeft <= 0) this.gameOver('时间到！');
    }});
  }

  spawnStar() {
    const x = Phaser.Math.Between(50, WIDTH - 50);
    const y = Phaser.Math.Between(90, HEIGHT - 50);
    const s = this.stars.create(x, y, 'star');
    s.setScale(0.5);
    s.setDepth(1);
    // 呼吸缩放 + 左右轻摇
    this.tweens.add({ targets: s, scale: 0.58, duration: 500, yoyo: true, repeat: -1 });
    s.setAngle(-12);
    this.tweens.add({ targets: s, angle: 12, duration: 900, yoyo: true, repeat: -1 });
    // 星光粒子：跟着星星闪
    const tw = this.add.particles(0, 0, 'softdot', {
      speed: { min: 5, max: 20 },
      lifespan: 550,
      frequency: 220,
      scale: { start: 0.45, end: 0 },
      alpha: { start: 1, end: 0 },
      tint: [0xffffff, 0xffe98a],
      blendMode: 'ADD',
    });
    tw.startFollow(s);
    tw.setDepth(0);
    s.fx = tw;
  }

  spawnHazard() {
    // 离玩家至少 150px，避免出生即撞
    let x, y, tries = 0;
    do {
      x = Phaser.Math.Between(50, WIDTH - 50);
      y = Phaser.Math.Between(90, HEIGHT - 50);
      tries++;
    } while (tries < 20 && Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y) < 150);
    const h = this.hazards.create(x, y, 'hazard');
    h.setScale(0.5);
    h.setDepth(2);
    h.setVelocity(Phaser.Math.Between(-90, 90), Phaser.Math.Between(-90, 90));
    h.setCollideWorldBounds(true);
    h.setBounce(1, 1);
    // 缓慢自转
    this.tweens.add({ targets: h, angle: 360, duration: 5200, repeat: -1 });
    // 火焰尾迹（加色发光，短命、缩到 0）
    const flame = this.add.particles(0, 0, 'softdot', {
      speed: { min: 5, max: 35 },
      lifespan: 380,
      frequency: 30,
      scale: { start: 1.0, end: 0 },
      alpha: { start: 0.95, end: 0 },
      tint: [0xffe98a, 0xff9f1c, 0xff5e3a],
      blendMode: 'ADD',
    });
    flame.startFollow(h);
    flame.setDepth(0);
    // 烟雾尾迹（灰色、变大变淡、命长）
    const smoke = this.add.particles(0, 0, 'softdot', {
      speed: { min: 2, max: 15 },
      lifespan: 900,
      frequency: 110,
      scale: { start: 0.5, end: 1.6 },
      alpha: { start: 0.32, end: 0 },
      tint: 0x8a8a8a,
      blendMode: 'NORMAL',
    });
    smoke.startFollow(h);
    smoke.setDepth(0);
    this.hazardFx.set(h, { flame, smoke });
  }

  destroyHazardFx(h) {
    const fx = this.hazardFx.get(h);
    if (!fx) return;
    fx.flame.destroy();
    fx.smoke.destroy();
    this.hazardFx.delete(h);
  }

  collectStar(player, star) {
    if (star.fx) star.fx.destroy();
    star.destroy();
    this.score += 10;
    this.updateHUD();
    const pop = this.add.text(star.x, star.y, '+10', { fontSize: '20px', color: '#ffd93b' }).setOrigin(0.5).setDepth(11);
    this.tweens.add({ targets: pop, y: star.y - 40, alpha: 0, duration: 600, onComplete: () => pop.destroy() });
  }

  hitHazard() {
    if (this.state !== 'playing') return;
    this.gameOver('撞到陨石了！');
  }

  gameOver(reason) {
    if (this.state !== 'playing') return;
    this.state = 'over';
    this.starTimer?.remove(false);
    this.hazardTimer?.remove(false);
    this.countdown?.remove(false);
    this.player.setVelocity(0, 0);
    this.player.body.enable = false;
    // 停掉所有尾迹粒子（画面用，不影响玩法）
    this.stars.getChildren().forEach(s => { if (s.fx) s.fx.stop(); });
    this.hazardFx.forEach(({ flame, smoke }) => { flame.stop(); smoke.stop(); });

    const isRecord = this.score > this.best;
    if (isRecord) {
      this.best = this.score;
      localStorage.setItem('star-catcher-best', String(this.best));
    }

    this.overBox = this.add.container(WIDTH / 2, HEIGHT / 2).setDepth(20);
    const panel = this.add.rectangle(0, 0, 520, 320, 0x141b33, 0.97).setStrokeStyle(2, 0xe5484d);
    const title = this.add.text(0, -110, reason, { fontSize: '44px', color: '#ff6b6b' }).setOrigin(0.5);
    const scoreLine = this.add.text(0, -40, `本局分数：${this.score}`, { fontSize: '26px', color: '#ffffff' }).setOrigin(0.5);
    const recordLine = this.add.text(0, 0, isRecord ? '新纪录！' : `最高分：${this.best}`, {
      fontSize: '20px', color: isRecord ? '#ffd93b' : '#9aa5b1',
    }).setOrigin(0.5);
    const btn = this.add.rectangle(0, 80, 220, 56, 0x35d07f).setInteractive({ useHandCursor: true });
    const btnText = this.add.text(0, 80, '再来一把', { fontSize: '24px', color: '#06281a' }).setOrigin(0.5);
    const hint = this.add.text(0, 130, '或按 R 键', { fontSize: '16px', color: '#9aa5b1' }).setOrigin(0.5);
    btn.on('pointerdown', () => this.startGame());
    this.overBox.add([panel, title, scoreLine, recordLine, btn, btnText, hint]);

    this.input.keyboard.once('keydown-R', () => { if (this.state === 'over') this.startGame(); });
  }

  updateHUD() {
    this.scoreText.setText(`分数 ${this.score}`);
    this.timeText.setText(`时间 ${Math.max(0, this.timeLeft)}s`);
    this.bestText.setText(`最高分 ${this.best}`);
  }

  update() {
    if (this.state !== 'playing') return;
    const speed = 260;
    let vx = 0, vy = 0;
    if (this.cursors.LEFT.isDown || this.keys.A.isDown) vx = -speed;
    if (this.cursors.RIGHT.isDown || this.keys.D.isDown) vx = speed;
    if (this.cursors.UP.isDown || this.keys.W.isDown) vy = -speed;
    if (this.cursors.DOWN.isDown || this.keys.S.isDown) vy = speed;
    this.player.setVelocity(vx, vy);
  }

  exposeDebug() {
    // 验收用快照（不影响玩法）
    window.__game = {
      scene: this,
      state: () => this.state,
      score: () => this.score,
      timeLeft: () => this.timeLeft,
      player: () => ({ x: Math.round(this.player.x), y: Math.round(this.player.y) }),
      stars: () => this.stars.getChildren().map(s => ({ x: Math.round(s.x), y: Math.round(s.y) })),
      hazards: () => this.hazards.getChildren().map(h => ({ x: Math.round(h.x), y: Math.round(h.y) })),
      start: () => this.startGame(),
      teleport: (x, y) => this.player.setPosition(x, y),
    };
  }
}

window.__phaserVersion = Phaser.VERSION;

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: WIDTH,
  height: HEIGHT,
  backgroundColor: '#0b1020',
  physics: { default: 'arcade', arcade: { debug: false } },
  scene: [StarGame],
});
