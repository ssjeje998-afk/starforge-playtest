// 摘星星 · Phaser 演示游戏
// 全部原创代码，画面全部程序化绘制，无外部素材、无联网。
// 玩法：方向键 / WASD 移动，吃星星 +10 分；撞到红色陨石或时间到就结算。

const WIDTH = 800;
const HEIGHT = 600;
const GAME_TIME = Number(new URLSearchParams(location.search).get('time')) || 60;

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
  }

  preload() {
    // 程序化贴图：玩家（绿圆）、星星（黄五角星）、陨石（红三角）
    const g = this.make.graphics({ x: 0, y: 0, add: false });

    g.fillStyle(0x35d07f, 1);
    g.fillCircle(20, 20, 18);
    g.fillStyle(0x9ff0c0, 1);
    g.fillCircle(15, 15, 6);
    g.generateTexture('player', 40, 40);

    g.clear();
    g.fillStyle(0xffd93b, 1);
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 18 : 8;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const x = 20 + Math.cos(a) * r;
      const y = 20 + Math.sin(a) * r;
      i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.closePath();
    g.fillPath();
    g.generateTexture('star', 40, 40);

    g.clear();
    g.fillStyle(0xe5484d, 1);
    g.beginPath();
    g.moveTo(20, 2);
    g.lineTo(38, 36);
    g.lineTo(2, 36);
    g.closePath();
    g.fillPath();
    g.fillStyle(0xff8a8a, 1);
    g.fillTriangle(20, 12, 30, 30, 10, 30);
    g.generateTexture('hazard', 40, 40);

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

    // HUD
    this.scoreText = this.add.text(16, 14, '分数 0', { fontSize: '24px', color: '#ffffff' });
    this.timeText = this.add.text(WIDTH - 16, 14, `时间 ${GAME_TIME}s`, { fontSize: '24px', color: '#ffffff' }).setOrigin(1, 0);
    this.bestText = this.add.text(16, 46, `最高分 ${this.best}`, { fontSize: '16px', color: '#9aa5b1' });

    // 玩家
    this.player = this.physics.add.sprite(WIDTH / 2, HEIGHT / 2, 'player');
    this.player.setCollideWorldBounds(true);
    this.player.setVisible(false);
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
    this.menuBox = this.add.container(WIDTH / 2, HEIGHT / 2);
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
    s.setScale(0.9);
    this.tweens.add({ targets: s, scale: 1.1, duration: 500, yoyo: true, repeat: -1 });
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
    h.setVelocity(Phaser.Math.Between(-90, 90), Phaser.Math.Between(-90, 90));
    h.setCollideWorldBounds(true);
    h.setBounce(1, 1);
    this.tweens.add({ targets: h, angle: 360, duration: 2400, repeat: -1 });
  }

  collectStar(player, star) {
    star.destroy();
    this.score += 10;
    this.updateHUD();
    const pop = this.add.text(star.x, star.y, '+10', { fontSize: '20px', color: '#ffd93b' }).setOrigin(0.5);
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

    const isRecord = this.score > this.best;
    if (isRecord) {
      this.best = this.score;
      localStorage.setItem('star-catcher-best', String(this.best));
    }

    this.overBox = this.add.container(WIDTH / 2, HEIGHT / 2);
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
