/* SUNSPROUT — Phaser 4.2.1 rebuild. One Scene: menu -> playing -> over.
   All art is procedural (make.graphics + generateTexture), no external
   assets, no network. Rules live in logic.js (deterministic, seeded);
   strings in i18n.js; sound in audio.js. This file is the Phaser
   presentation: scene, input, tweens, particles, HUD, sidebar, modals. */
(function () {
  'use strict';
  var L = window.SUNSLOGIC, I = window.SUNSI18N, A = window.SUNSAUDIO;
  var W = 1280, H = 800, GW = 960, SBX = 972, SBW = 296; // garden width, sidebar x/width
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  // 6 beds, 2 rows x 3 cols; plot i -> bed (i/4|0), slot (i%4)
  var BEDS = [];
  for (var b = 0; b < 6; b++) {
    var col = b % 3, row = (b / 3) | 0;
    BEDS.push({ x: 24 + col * 310 + (hash(b * 3 + 1) - 0.5) * 14, y: 218 + row * 168 + (hash(b * 5 + 2) - 0.5) * 10, w: 262, h: 142 });
  }
  var PLOTS = [];
  for (var i = 0; i < 24; i++) {
    var bed = BEDS[(i / 4) | 0], s = i % 4;
    var px = bed.x + 10 + (s % 2) * 124, py = bed.y + 10 + ((s / 2) | 0) * 64;
    PLOTS.push({ x: px, y: py, w: 118, h: 58, cx: px + 59, cy: py + 40 });
  }
  var CROP_TINT = { radish: 0xe33e3e, lettuce: 0x7ed957, carrot: 0xff8c2f, tomato: 0xe5382a, strawberry: 0xff4d6d, pumpkin: 0xff7f1a };
  var CROP_LEAF = { radish: 0x3f9e4d, lettuce: 0x8fd96a, carrot: 0x4da34d, tomato: 0x2f7d32, strawberry: 0x3a8f3a, pumpkin: 0x2e7d32 };
  var CROP_IDS = ['radish', 'lettuce', 'carrot', 'tomato', 'strawberry', 'pumpkin'];
  var WEATHER_ICON = { sunny: '☀️', cloudy: '☁️', rain: '🌧', heatwave: '🔥' };

  var GardenScene = new Phaser.Class({
    Extends: Phaser.Scene,
    initialize: function () { Phaser.Scene.call(this, { key: 'Garden' }); },
    // ---------- sprite loading: PNG pixel art first, procedural fallback ----------
    // Every sprite below has a code-drawn fallback in makeTextures()/refreshPlot/
    // (same key), so a missing file never breaks the game — it just looks plainer.
    preload: function () {
      var self = this;
      this._pngOK = {};
      this.load.on('filecomplete', function (key) { self._pngOK[key] = true; });
      var keys = ['tree', 'sun', 'cloud', 'scarecrow', 'soil', 'soilWet', 'bedframe',
        'bee', 'bird', 'slug', 'aphid', 'can', 'sprout', 'basket'];
      CROP_IDS.forEach(function (cid) {
        for (var s = 0; s < 5; s++) keys.push('crop_' + cid + '_' + s);
      });
      keys.forEach(function (k) { self.load.image(k, 'sprites/' + k + '.png'); });
    },
    create: function () {
      var self = this;
      var params = new URLSearchParams(window.location.search);
      this.urlSeed = params.get('seed') ? parseInt(params.get('seed'), 10) : null;
      this.urlLang = params.get('lang');
      I.loadSavedLang();
      if (this.urlLang) I.setLang(this.urlLang);
      this.phase = 'menu';           // menu | playing | over
      this.modal = 'title';          // null | title | summary | shop | almanac | feats | pause | over
      this.tool = 'water';
      this.seedSel = 'radish';
      this.difficulty = 'normal';
      this.hoverIdx = -1;
      this.lastPointer = { x: 440, y: 400 };
      this.rainOn = false;
      this.soundOn = true;
      this.featsSeen = {};
      this.makeTextures();
      this.buildBackground();
      this.buildBeds();
      this.buildParticles();
      this.buildHud();
      this.buildSidebar();
      this.buildToolbar();
      this.buildToast();
      this.buildTitle();
      this.modalLayer = this.add.container(0, 0).setDepth(50);
      this.bindInput();
      // preview garden behind the title (a living garden, not boxes)
      this.S = L.createGame(20261202, 'normal');
      this.S.seeds.tomato = 1; this.S.seeds.strawberry = 1; this.S.seeds.pumpkin = 1;
      var demo = [[0, 'radish', 2], [1, 'lettuce', 3], [4, 'carrot', 4], [5, 'tomato', 5], [8, 'strawberry', 6], [9, 'pumpkin', 7]];
      demo.forEach(function (d) {
        L.act(self.S, { type: 'plant', plot: d[0], crop: d[1] });
        self.S.plots[d[0]].growth = d[2]; self.S.plots[d[0]].water = 2;
      });
      this.refreshAll();
      this.applyLanguage();
      window.__phaserVersion = Phaser.VERSION;
      window.__game = this.gameHook();
      this.startBees();
    },
    // ---------- procedural textures (no external assets) ----------
    makeTextures: function () {
      var g;
      function tex(key, w, h, draw) {
        if (this.textures.exists(key)) return; // PNG sprite won the load race
        g = this.make.graphics({ x: 0, y: 0, add: false });
        draw(g);
        g.generateTexture(key, w, h);
        g.destroy();
      }
      tex.call(this, 'dot', 16, 16, function (g) { g.fillStyle(0xffffff, 1); g.fillCircle(8, 8, 7); });
      tex.call(this, 'ellipse', 32, 22, function (g) { g.fillStyle(0xffffff, 1); g.fillEllipse(16, 11, 30, 20); });
      tex.call(this, 'rect', 16, 16, function (g) { g.fillStyle(0xffffff, 1); g.fillRect(0, 0, 16, 16); });
      tex.call(this, 'star', 24, 24, function (g) {
        g.fillStyle(0xffffff, 1);
        g.fillPoints([{ x: 12, y: 0 }, { x: 15, y: 9 }, { x: 24, y: 12 }, { x: 15, y: 15 }, { x: 12, y: 24 }, { x: 9, y: 15 }, { x: 0, y: 12 }, { x: 9, y: 9 }], true);
      });
      tex.call(this, 'drop', 16, 22, function (g) {
        g.fillStyle(0xffffff, 1);
        g.fillTriangle(8, 0, 2, 12, 14, 12);
        g.fillCircle(8, 14, 7);
      });
      tex.call(this, 'soil', 118, 58, function (g) {
        g.fillStyle(0x7d5233, 1); g.fillRoundedRect(0, 0, 118, 58, 12);
        g.lineStyle(2, 0x000000, 0.18);
        for (var f = 0; f < 3; f++) g.lineBetween(10, 14 + f * 16, 108, 12 + f * 16);
        g.fillStyle(0x000000, 0.22);
        for (var s = 0; s < 14; s++) g.fillCircle(8 + hash(s * 3 + 1) * 102, 6 + hash(s * 7 + 2) * 46, 1.6);
      });
      tex.call(this, 'soilWet', 118, 58, function (g) {
        g.fillStyle(0x5d3a20, 1); g.fillRoundedRect(0, 0, 118, 58, 12);
        g.lineStyle(2, 0x000000, 0.22);
        for (var f = 0; f < 3; f++) g.lineBetween(10, 14 + f * 16, 108, 12 + f * 16);
        g.fillStyle(0x000000, 0.25);
        for (var s = 0; s < 14; s++) g.fillCircle(8 + hash(s * 3 + 1) * 102, 6 + hash(s * 7 + 2) * 46, 1.6);
      });
      tex.call(this, 'cloud', 120, 44, function (g) {
        g.fillStyle(0xffffff, 1);
        g.fillEllipse(38, 26, 62, 24); g.fillEllipse(66, 22, 56, 22); g.fillEllipse(92, 28, 44, 18);
      });
      tex.call(this, 'sun', 96, 96, function (g) {
        g.fillStyle(0xffd94d, 1); g.fillCircle(48, 48, 26);
        g.fillStyle(0xfff3b0, 1); g.fillCircle(48, 48, 19);
      });
      tex.call(this, 'tree', 150, 190, function (g) {
        g.fillStyle(0x6b4226, 1); g.fillRoundedRect(66, 96, 16, 84, 6);
        g.fillStyle(0x7d5233, 1); g.fillTriangle(74, 120, 40, 88, 52, 100); g.fillTriangle(74, 110, 112, 86, 100, 100);
        g.fillStyle(0x5da244, 1);
        g.fillCircle(75, 66, 44); g.fillCircle(42, 84, 30); g.fillCircle(108, 82, 32);
        g.fillStyle(0x7cc35f, 1); g.fillCircle(70, 46, 26); g.fillCircle(96, 60, 18);
      });
      tex.call(this, 'scarecrow', 72, 100, function (g) {
        g.lineStyle(5, 0x6b4226, 1);
        g.lineBetween(36, 32, 36, 96); g.lineBetween(8, 52, 64, 48);
        g.fillStyle(0xb8543f, 1); g.fillRoundedRect(14, 40, 44, 36, 6);
        g.fillStyle(0x8e3b2c, 1); g.fillRect(14, 56, 44, 4);
        g.fillStyle(0xe8c98a, 1); g.fillCircle(36, 26, 13);
        g.fillStyle(0xd9a441, 1);
        g.fillTriangle(18, 12, 54, 12, 36, 0);
        g.fillRect(12, 12, 48, 5);
        g.lineStyle(1.5, 0x2b2118, 1);
        g.beginPath(); g.arc(36, 27, 6, 0.5, Math.PI - 0.5); g.strokePath();
      });
      tex.call(this, 'bird', 40, 28, function (g) {
        g.fillStyle(0x5b7fa6, 1); g.fillEllipse(18, 16, 26, 15); g.fillCircle(32, 10, 7);
        g.fillStyle(0xffcf3f, 1); g.fillTriangle(38, 10, 46 - 6, 12, 38, 13);
        g.fillStyle(0x2b2118, 1); g.fillCircle(34, 8, 1.6);
      });
      tex.call(this, 'bee', 20, 14, function (g) {
        g.fillStyle(0xffffff, 0.85); g.fillEllipse(5, 3, 8, 5); g.fillEllipse(15, 3, 8, 5);
        g.fillStyle(0xffcf3f, 1); g.fillEllipse(10, 8, 12, 9);
        g.fillStyle(0x2b2118, 1); g.fillRect(9, 4, 2, 9);
      });
      tex.call(this, 'can', 44, 30, function (g) {
        g.fillStyle(0x5db9ff, 1); g.fillRoundedRect(6, 8, 26, 18, 5);
        g.fillStyle(0x3a8fd9, 1); g.fillTriangle(30, 12, 42, 4, 42, 12);
        g.lineStyle(3, 0x3a8fd9, 1); g.lineBetween(8, 10, 4, 2); g.lineBetween(4, 2, 14, 2);
        g.fillStyle(0xffffff, 0.9); g.fillCircle(12, 14, 3);
      });
      tex.call(this, 'sprout', 22, 22, function (g) {
        g.lineStyle(2, 0x2f7d32, 1); g.lineBetween(11, 20, 11, 8);
        g.fillStyle(0x3f9e4d, 1); g.fillEllipse(6, 8, 10, 6); g.fillEllipse(16, 8, 10, 6);
      });
      tex.call(this, 'basket', 32, 24, function (g) {
        g.fillStyle(0x8b5a2b, 1); g.fillTriangle(4, 8, 28, 8, 24, 22); g.fillTriangle(4, 8, 28, 8, 8, 22);
        g.fillStyle(0xa06a35, 1); g.fillRect(2, 6, 28, 5);
      });
    },
    seasonOfDay: function (day) { return day <= 10 ? 'spring' : day <= 20 ? 'summer' : 'autumn'; },
    // ---------- garden background: sky, hills, grass, fence, path ----------
    buildBackground: function () {
      this.bgGfx = this.add.graphics().setDepth(0);
      this.drawBackground('spring');
      // sun with a soft bloom ring
      this.sunImg = this.add.image(760, 112, 'sun').setDepth(1).setScale(1.15);
      var bloom = this.add.image(760, 112, 'dot').setDepth(0).setTint(0xfff3b0).setScale(11, 11).setAlpha(0.35);
      this.tweens.add({ targets: bloom, alpha: 0.22, duration: 2600, yoyo: true, repeat: -1 });
      // drifting clouds on 3 parallax layers (moved in update())
      this.clouds = [];
      var self = this;
      [0.5, 0.75, 1].forEach(function (scale, li) {
        for (var c = 0; c < 2; c++) {
          var cl = self.add.image(-140 + hash(li * 7 + c) * 700, 78 + li * 34 + hash(c * 3 + li) * 14, 'cloud')
            .setDepth(1).setScale(scale).setAlpha(0.92);
          self.clouds.push({ img: cl, speed: 6 + li * 4 + hash(li * 11 + c) * 5 });
        }
      });
      // distant pale hills (atmospheric perspective)
      this.add.image(150, 168, 'ellipse').setDepth(1).setTint(0x9ccb8f).setScale(16, 3.2).setAlpha(0.7);
      this.add.image(700, 172, 'ellipse').setDepth(1).setTint(0xa8d49a).setScale(14, 2.6).setAlpha(0.6);
      // landmark oak + scarecrow
      this.add.image(64, 132, 'tree').setDepth(2).setScale(0.62);
      this.scarecrowImg = this.add.image(838, 158, 'scarecrow').setDepth(2).setScale(0.9);
      this.scarecrowFace = this.add.text(838, 135, '•  •', { fontSize: '10px', color: '#2b2118' }).setDepth(3).setOrigin(0.5);
    },
    drawBackground: function (season) {
      var g = this.bgGfx;
      g.clear();
      var top = season === 'autumn' ? 0x8ec9e8 : season === 'summer' ? 0x7cc8f5 : 0x8fd4f7;
      var bot = season === 'autumn' ? 0xf7e3c8 : 0xdff3ff;
      g.fillGradientStyle(top, top, bot, bot, 1);
      g.fillRect(0, 56, GW, 128);
      // grass
      g.fillStyle(0x69b34c, 1); g.fillRect(0, 184, GW, 544);
      g.fillStyle(0x5aa243, 1);
      for (var s = 0; s < 240; s++) g.fillCircle(8 + hash(s * 3 + 1) * 944, 190 + hash(s * 7 + 2) * 520, 2.5);
      g.fillStyle(0x7cc35f, 1);
      for (var s2 = 0; s2 < 140; s2++) g.fillCircle(8 + hash(s2 * 11 + 5) * 944, 190 + hash(s2 * 13 + 6) * 520, 1.8);
      // wildflowers
      var petal = [0xff8fb3, 0xfff3b0, 0xffffff];
      for (var f = 0; f < 18; f++) {
        g.fillStyle(petal[f % 3], 1);
        g.fillCircle(30 + hash(f * 17 + 3) * 900, 200 + hash(f * 19 + 4) * 480, 3);
      }
      // fence
      g.fillStyle(0xa0764a, 1);
      for (var x = 16; x < GW; x += 88) g.fillRect(x, 168, 10, 44);
      g.fillStyle(0x8b5a2b, 1);
      g.fillRect(0, 172, GW, 7); g.fillRect(0, 192, GW, 7);
      // winding dirt path
      g.fillStyle(0xd9b98a, 1);
      var pts = [];
      for (var px = 0; px <= GW; px += 20) pts.push({ x: px, y: 640 + Math.sin(px * 0.006) * 14 + (px < 300 ? 0 : 0) });
      g.fillPoints(pts.concat([{ x: GW, y: 700 }, { x: 0, y: 700 }]), true);
      g.fillStyle(0xc4a06e, 1);
      for (var st = 0; st < 24; st++) g.fillCircle(20 + hash(st * 23 + 9) * 920, 640 + hash(st * 29 + 11) * 56, 3);
      // foreground grass blades (occlusion layer over the beds' feet)
      g.fillStyle(0x4e9440, 1);
      for (var bl = 0; bl < 66; bl++) {
        var bx = 4 + hash(bl * 31 + 7) * 952, by = 724 + hash(bl * 37 + 8) * 4;
        g.fillTriangle(bx, by, bx + 3, by - 12 - hash(bl) * 8, bx + 6, by);
      }
    },
    // ---------- beds, plots, plants, pests ----------
    buildBeds: function () {
      var self = this;
      this.plotSoils = []; this.plotPlants = []; this.plotPests = []; this.zones = [];
      BEDS.forEach(function (bed) {
        if (self.textures.exists('bedframe')) {
          self.add.image(bed.x - 4, bed.y - 4, 'bedframe').setDepth(1).setOrigin(0, 0);
          return;
        }
        var g = self.add.graphics().setDepth(1);
        g.fillStyle(0x8b5a2b, 1); g.fillRoundedRect(bed.x - 4, bed.y - 4, bed.w + 8, bed.h + 8, 12);
        g.fillStyle(0xa0764a, 1); g.fillRoundedRect(bed.x - 4, bed.y - 4, bed.w + 8, 10, 6);
        g.fillStyle(0x6b4226, 1);
        g.fillCircle(bed.x + 2, bed.y + 2, 3); g.fillCircle(bed.x + bed.w - 2, bed.y + 2, 3);
        g.fillCircle(bed.x + 2, bed.y + bed.h - 2, 3); g.fillCircle(bed.x + bed.w - 2, bed.y + bed.h - 2, 3);
      });
      PLOTS.forEach(function (p, i) {
        var soil = self.add.image(p.x, p.y, 'soil').setDepth(2).setOrigin(0, 0);
        self.plotSoils.push(soil);
        var plant = self.add.container(p.cx, p.y + 52).setDepth(3);
        self.plotPlants.push(plant);
        var pest = self.add.container(p.cx, p.y + 12).setDepth(4).setVisible(false);
        self.plotPests.push(pest);
        var z = self.add.zone(p.cx, p.cy, p.w, p.h).setInteractive().setDepth(5);
        z.on('pointerdown', function () { self.useTool(i); });
        z.on('pointerover', function () { self.hoverIdx = i; self.updateHover(); });
        z.on('pointerout', function () { if (self.hoverIdx === i) { self.hoverIdx = -1; self.updateHover(); } });
        self.zones.push(z);
      });
      this.hoverRing = this.add.rectangle(0, 0, 124, 64).setDepth(6).setStrokeStyle(3, 0xffffff, 0.9).setFillStyle(0xffffff, 0.08).setVisible(false);
      // floating tool icon ("in hand")
      this.toolIcon = this.add.image(0, 0, 'can').setDepth(7).setVisible(false).setScale(0.9);
    },
    refreshPlot: function (i) {
      var self = this, st = this.S, plot = st.plots[i], p = PLOTS[i];
      this.plotSoils[i].setTexture(plot.water > 0 ? 'soilWet' : 'soil');
      var c = this.plotPlants[i];
      c.removeAll(true);
      if (this.plotFx && this.plotFx[i]) { this.plotFx[i].forEach(function (tw) { tw.stop(); }); }
      this.plotFx = this.plotFx || []; this.plotFx[i] = [];
      if (!plot.crop) return;
      var crop = L.cropById(plot.crop);
      var leaf = CROP_LEAF[plot.crop], fruit = CROP_TINT[plot.crop];
      var stage = L.stageOf(plot, this.S.day);
      // pixel-art sprite when the PNG loaded; the procedural drawing below
      // stays as the fallback when it did not
      var spriteKey = 'crop_' + plot.crop + '_' + stage;
      if (self.textures.exists(spriteKey)) {
        c.add(self.add.image(0, 0, spriteKey).setOrigin(0.5, 1));
        if (stage >= 4) {
          var sGlow = self.add.image(0, -14, 'dot').setScale(3.2).setTint(0xffd94d).setAlpha(0.32);
          c.add(sGlow);
          self.plotFx[i].push(self.tweens.add({ targets: sGlow, alpha: 0.55, duration: 700, yoyo: true, repeat: -1 }));
          self.plotFx[i].push(self.tweens.add({ targets: c, y: p.y + 48, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.inOut' }));
        }
        self.plotFx[i].push(self.tweens.add({ targets: c, angle: 2.5, duration: 1600 + hash(i * 7) * 900, yoyo: true, repeat: -1, ease: 'Sine.inOut', delay: hash(i * 13) * 800 }));
        return;
      }
      var img = function (key, x, y, sx, sy, tint) { var im = self.add.image(x, y, key).setScale(sx, sy || sx); if (tint !== undefined) im.setTint(tint); c.add(im); return im; };
      if (stage === 0) { img('ellipse', -7, -4, 0.5, 0.3, leaf); img('ellipse', 7, -5, 0.5, 0.3, leaf); }
      if (stage === 1) {
        img('rect', 0, -10, 0.14, 1.2, 0x2f7d32);
        img('ellipse', -8, -14, 0.6, 0.35, leaf); img('ellipse', 8, -14, 0.6, 0.35, leaf); img('ellipse', 0, -20, 0.6, 0.35, leaf);
      }
      if (stage === 2) {
        img('rect', 0, -14, 0.16, 1.7, 0x2f7d32);
        img('ellipse', -12, -18, 0.8, 0.45, leaf); img('ellipse', 12, -18, 0.8, 0.45, leaf); img('ellipse', 0, -28, 0.8, 0.45, leaf);
        img('ellipse', -6, -8, 0.6, 0.35, leaf); img('ellipse', 6, -8, 0.6, 0.35, leaf);
      }
      if (stage >= 3) {
        img('rect', 0, -16, 0.18, 2, 0x2f7d32);
        img('ellipse', -14, -22, 0.9, 0.5, leaf); img('ellipse', 14, -22, 0.9, 0.5, leaf); img('ellipse', 0, -34, 0.9, 0.5, leaf);
        img('ellipse', -9, -10, 0.7, 0.4, leaf); img('ellipse', 9, -10, 0.7, 0.4, leaf);
        img('dot', -5, -38, 0.35, 0.35, 0xffffff); img('dot', 6, -36, 0.35, 0.35, 0xffffff);
      }
      if (stage >= 4) {
        var fruitY = crop.id === 'pumpkin' ? -4 : crop.id === 'radish' || crop.id === 'carrot' ? -2 : -12;
        var fs = crop.id === 'pumpkin' ? 1.7 : crop.id === 'tomato' || crop.id === 'strawberry' ? 0.8 : 0.65;
        var glow = img('dot', 0, fruitY, 3.2, 3.2, 0xffd94d).setAlpha(0.32);
        self.plotFx[i].push(self.tweens.add({ targets: glow, alpha: 0.55, duration: 700, yoyo: true, repeat: -1 }));
        if (crop.id === 'pumpkin') img('ellipse', 0, fruitY, 1.7, 1.35, fruit);
        else if (crop.id === 'radish') { img('dot', -6, fruitY, 0.7, 0.7, fruit); img('dot', 6, fruitY - 2, 0.7, 0.7, fruit); }
        else if (crop.id === 'carrot') { img('ellipse', -6, fruitY, 0.5, 0.8, fruit); img('ellipse', 6, fruitY - 2, 0.5, 0.8, fruit); }
        else { img('dot', -7, fruitY, 0.8, 0.8, fruit); img('dot', 7, fruitY - 4, 0.8, 0.8, fruit); img('dot', 0, fruitY + 4, 0.8, 0.8, fruit); }
        this.plotFx[i].push(this.tweens.add({ targets: c, y: p.y + 48, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.inOut' }));
      }
      this.plotFx[i].push(this.tweens.add({ targets: c, angle: 2.5, duration: 1600 + hash(i * 7) * 900, yoyo: true, repeat: -1, ease: 'Sine.inOut', delay: hash(i * 13) * 800 }));
    },
    refreshPests: function () {
      var self = this, st = this.S;
      this.pestFx = this.pestFx || [];
      this.pestFx.forEach(function (tw) { tw.stop(); });
      this.pestFx = [];
      st.plots.forEach(function (plot, i) {
        var pc = self.plotPests[i];
        pc.removeAll(true);
        if (!plot.pest) { pc.setVisible(false); return; }
        pc.setVisible(true);
        if (plot.pest === 'aphid') {
          if (self.textures.exists('aphid')) pc.add(self.add.image(0, 0, 'aphid'));
          else for (var a = 0; a < 3; a++) pc.add(self.add.image(-8 + a * 8, -2 + (a % 2) * 4, 'dot').setScale(0.35).setTint(0x1a1a1a));
        } else if (plot.pest === 'slug') {
          if (self.textures.exists('slug')) pc.add(self.add.image(0, 0, 'slug'));
          else {
            pc.add(self.add.image(0, 0, 'ellipse').setScale(0.9, 0.5).setTint(0x7a4a2b));
            pc.add(self.add.image(-6, -4, 'dot').setScale(0.2).setTint(0x1a1a1a));
            pc.add(self.add.image(-2, -4, 'dot').setScale(0.2).setTint(0x1a1a1a));
          }
        } else if (plot.pest === 'bird') {
          pc.add(self.add.image(0, 0, 'bird'));
        }
        if (plot.pest === 'bird') self.pestFx.push(self.tweens.add({ targets: pc, y: PLOTS[i].y + 6, duration: 500, yoyo: true, repeat: -1, ease: 'Sine.inOut' }));
        else pc.y = PLOTS[i].y + 12;
      });
      // scarecrow eyes widen when a bird is near
      var birdNear = st.plots.some(function (pl) { return pl.pest === 'bird'; });
      this.scarecrowFace.setText(birdNear ? 'O  O' : '•  •');
    },
    // ---------- particles & bees ----------
    buildParticles: function () {
      this.harvestFx = this.add.particles(0, 0, 'star', { speed: { min: 40, max: 130 }, lifespan: 700, quantity: 10, scale: { start: 0.8, end: 0 }, tint: 0xffd94d, emitting: false }).setDepth(8);
      this.waterFx = this.add.particles(0, 0, 'drop', { speed: { min: 30, max: 90 }, angle: { min: 60, max: 120 }, lifespan: 500, quantity: 12, scale: { start: 0.7, end: 0 }, tint: 0x5db9ff, emitting: false }).setDepth(8);
      this.coinFx = this.add.particles(0, 0, 'dot', { speed: { min: 50, max: 140 }, lifespan: 600, quantity: 8, scale: { start: 0.8, end: 0 }, tint: 0xffcf3f, emitting: false }).setDepth(8);
      this.pollenFx = this.add.particles(0, 0, 'dot', {
        emitZone: { source: new Phaser.Geom.Rectangle(0, 180, GW, 380) },
        lifespan: 9000, quantity: 1, frequency: 900,
        speed: { min: 4, max: 14 }, angle: { min: 150, max: 210 }, scale: { start: 0.35, end: 0.15 }, alpha: { start: 0.5, end: 0 }, tint: 0xfff3b0
      }).setDepth(7);
      this.rainFx = this.add.particles(0, 0, 'drop', {
        emitZone: { source: new Phaser.Geom.Line(0, -10, GW, -10) },
        lifespan: 1100, quantity: 2, frequency: 40,
        speedY: { min: 380, max: 480 }, speedX: { min: -30, max: -10 }, scale: { start: 0.6, end: 0.5 }, alpha: 0.5, tint: 0x7db8e8
      }).setDepth(9).stop();
    },
    startBees: function () {
      var self = this;
      this.bees = [];
      for (var b = 0; b < 2; b++) {
        var bee = this.add.image(200 + b * 300, 260 + b * 60, 'bee').setDepth(8);
        this.bees.push(bee);
        (function (bee, idx) {
          function wander() {
            if (!self.S) return;
            var tx = 60 + Math.random() * 760, ty = 200 + Math.random() * 320;
            self.tweens.add({ targets: bee, x: tx, y: ty, duration: 2600 + Math.random() * 1800, ease: 'Sine.inOut', onComplete: function () { self.time.delayedCall(600 + Math.random() * 1400, wander); } });
          }
          self.time.delayedCall(idx * 900, wander);
        })(bee, b);
      }
    },
    // ---------- HUD ----------
    buildHud: function () {
      var self = this;
      this.add.rectangle(0, 0, W, 56, 0x2b2118, 0.92).setOrigin(0, 0).setDepth(10);
      var sty = { fontSize: '19px', fontFamily: 'system-ui, sans-serif', color: '#ffffff' };
      this.hudDay = this.add.text(14, 15, '', { fontSize: '22px', fontFamily: 'system-ui, sans-serif', color: '#ffe9a8', fontStyle: 'bold' }).setDepth(11);
      this.hudCoins = this.add.text(270, 16, '', sty).setDepth(11);
      // the tank is the lifeline: biggest number on the bar
      this.hudTank = this.add.text(360, 14, '', { fontSize: '21px', fontFamily: 'system-ui, sans-serif', color: '#7dd3fc', fontStyle: 'bold' }).setDepth(11);
      this.hudEnergy = this.add.text(640, 16, '', sty).setDepth(11);
      this.goalBg = this.add.rectangle(750, 28, 150, 14, 0x000000, 0.45).setDepth(11);
      this.goalFill = this.add.rectangle(750, 28, 0, 14, 0xffd94d).setDepth(11).setOrigin(0, 0.5);
      this.goalText = this.add.text(750, 8, '', { fontSize: '13px', fontFamily: 'system-ui, sans-serif', color: '#ffffff' }).setDepth(12);
      // right side: sound + language quick buttons
      this.hudLangBtn = this.add.text(1064, 14, '🌐 EN', { fontSize: '18px', fontFamily: 'system-ui, sans-serif', color: '#ffffff', backgroundColor: '#4a6b3a', padding: { x: 10, y: 6 } }).setDepth(11).setInteractive({ useHandCursor: true });
      this.hudLangBtn.on('pointerdown', function () { I.nextLang(); self.applyLanguage(); });
      this.hudSoundBtn = this.add.text(1180, 14, '🔊', { fontSize: '18px', fontFamily: 'system-ui, sans-serif', color: '#ffffff', backgroundColor: '#4a6b3a', padding: { x: 10, y: 6 } }).setDepth(11).setInteractive({ useHandCursor: true });
      this.hudSoundBtn.on('pointerdown', function () { self.toggleSound(); });
    },
    // ---------- sidebar ----------
    panel: function (x, y, w, h) {
      var g = this.add.graphics().setDepth(10);
      g.fillStyle(0xf7f1e3, 0.96); g.fillRoundedRect(x, y, w, h, 10);
      g.lineStyle(2, 0x8b5a2b, 0.5); g.strokeRoundedRect(x, y, w, h, 10);
      return g;
    },
    buildSidebar: function () {
      var self = this;
      var X = SBX, Wd = SBW;
      // panel 1: today + forecast + 30-day calendar (one card, was two)
      this.panel(X, 64, Wd, 182);
      this.sbToday = this.add.text(X + 12, 72, '', { fontSize: '16px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', fontStyle: 'bold' }).setDepth(11);
      this.sbNextRipe = this.add.text(X + 12, 94, '', { fontSize: '12px', fontFamily: 'system-ui, sans-serif', color: '#6b4226' }).setDepth(11);
      this.sbFcTitle = this.add.text(X + 12, 122, '', { fontSize: '15px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', fontStyle: 'bold' }).setDepth(11);
      this.sbFc = [];
      for (var d = 0; d < 3; d++) {
        this.sbFc.push(this.add.text(X + 12 + d * 94, 148, '', { fontSize: '14px', fontFamily: 'system-ui, sans-serif', color: '#2b2118' }).setDepth(11));
      }
      // 30-day season calendar strip
      this.calCells = [];
      for (var cd = 0; cd < 30; cd++) {
        var cell = this.add.rectangle(X + 14 + cd * 9.0, 214, 7.5, 12, cd < 10 ? 0x7cc35f : cd < 20 ? 0xffcf3f : 0xff8c2f).setDepth(11);
        this.calCells.push(cell);
      }
      this.calMarker = this.add.rectangle(0, 214, 10, 16).setDepth(12).setStrokeStyle(2, 0xffffff, 1).setFillStyle(0x000000, 0).setVisible(false);
      // panel 2: village orders
      this.panel(X, 256, Wd, 140);
      this.sbOrdTitle = this.add.text(X + 12, 264, '', { fontSize: '15px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', fontStyle: 'bold' }).setDepth(11);
      this.ordRows = [];
      for (var o = 0; o < 3; o++) {
        var label = this.add.text(X + 12, 292 + o * 32, '', { fontSize: '14px', fontFamily: 'system-ui, sans-serif', color: '#2b2118' }).setDepth(11);
        var btn = this.add.text(X + 222, 290 + o * 32, '', { fontSize: '13px', fontFamily: 'system-ui, sans-serif', color: '#ffffff', backgroundColor: '#4a6b3a', padding: { x: 8, y: 4 } }).setDepth(11).setInteractive({ useHandCursor: true });
        (function (idx, b) { b.on('pointerdown', function () { self.fulfilOrder(idx); }); })(o, btn);
        this.ordRows.push({ label: label, btn: btn });
      }
      // panel 3: seeds + basket + sell
      this.panel(X, 406, Wd, 186);
      this.sbInvTitle = this.add.text(X + 12, 414, '', { fontSize: '15px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', fontStyle: 'bold' }).setDepth(11);
      this.sbSeeds = this.add.text(X + 12, 440, '', { fontSize: '13px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', wordWrap: { width: 272 } }).setDepth(11);
      this.sbBasket = this.add.text(X + 12, 500, '', { fontSize: '13px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', wordWrap: { width: 272 } }).setDepth(11);
      this.sellBtn = this.add.text(X + Wd - 12, 560, '', { fontSize: '14px', fontFamily: 'system-ui, sans-serif', color: '#ffffff', backgroundColor: '#b8543f', padding: { x: 10, y: 6 } }).setDepth(11).setOrigin(1, 0).setInteractive({ useHandCursor: true });
      this.sellBtn.on('pointerdown', function () { self.sellBasket(); });
      // seasonal art strip at the bottom (decorative: sky + sun + season dressing)
      this.seasonGfx = this.add.graphics().setDepth(10);
      this.seasonSun = this.add.image(X + 40, 660, 'sun').setDepth(11).setScale(0.5);
      this.seasonCloud = this.add.image(X + 190, 640, 'cloud').setDepth(11).setScale(0.7).setAlpha(0.95);
      this.drawSeasonStrip('spring');
    },
    drawSeasonStrip: function (season) {
      var X = SBX, Wd = SBW, y0 = 602, h = 190;
      var g = this.seasonGfx;
      if (!g) return;
      g.clear();
      var top = season === 'autumn' ? 0xf7d9a0 : season === 'summer' ? 0x8fd4f7 : 0xa8d8f0;
      var bot = season === 'autumn' ? 0xe8a85c : 0xdff3ff;
      g.fillStyle(top, 1); g.fillRoundedRect(X, y0, Wd, h, 10);
      g.fillStyle(bot, 1); g.fillRect(X, y0 + 70, Wd, h - 70);
      g.fillStyle(0x69b34c, 1); g.fillRect(X, y0 + 140, Wd, 50);
      if (season === 'spring') {
        var petal = [0xff8fb3, 0xfff3b0, 0xffffff];
        for (var f = 0; f < 10; f++) {
          g.fillStyle(petal[f % 3], 1);
          g.fillCircle(X + 20 + hash(f * 17 + 3) * 250, y0 + 150 + hash(f * 19 + 4) * 30, 3);
        }
      } else if (season === 'summer') {
        g.fillStyle(0xfff3b0, 0.8);
        for (var r = 0; r < 6; r++) {
          var a = r * Math.PI / 3;
          g.fillTriangle(X + 40, 660, X + 40 + Math.cos(a) * 46, 660 + Math.sin(a) * 46, X + 40 + Math.cos(a + 0.35) * 46, 660 + Math.sin(a + 0.35) * 46);
        }
      } else {
        var leafC = [0xff8c2f, 0xffcf3f, 0xe5382a];
        for (var lf = 0; lf < 8; lf++) {
          g.fillStyle(leafC[lf % 3], 1);
          g.fillEllipse(X + 24 + hash(lf * 23 + 5) * 240, y0 + 80 + hash(lf * 29 + 7) * 90, 8, 5);
        }
      }
      g.lineStyle(2, 0x8b5a2b, 0.5); g.strokeRoundedRect(X, y0, Wd, h, 10);
    },
    // ---------- toolbar ----------
    toolButton: function (x, y, label, cb) {
      var t = this.add.text(x, y, label, { fontSize: '15px', fontFamily: 'system-ui, sans-serif', color: '#ffffff', backgroundColor: '#4a6b3a', padding: { x: 10, y: 7 } }).setDepth(11).setInteractive({ useHandCursor: true });
      t.on('pointerdown', cb);
      return t;
    },
    buildToolbar: function () {
      var self = this;
      this.add.rectangle(0, 724, GW, 76, 0x2b2118, 0.92).setOrigin(0, 0).setDepth(10);
      var x = 12, y1 = 734;
      this.toolBtns = {};
      [['plant', '🌱 '], ['water', '💧 '], ['harvest', '🧺 '], ['compost', '🌿 '], ['shoo', '🐛 ']].forEach(function (kv) {
        var key = kv[0];
        self.toolBtns[key] = self.toolButton(x, y1, kv[1] + I.t('t' + key.charAt(0).toUpperCase() + key.slice(1)), function () { self.setTool(key); });
        x += self.toolBtns[key].width + 8;
      });
      this.endDayBtn = this.toolButton(x, y1, I.t('endDay'), function () { self.endDayFlow(); });
      this.endDayBtn.setBackgroundColor('#b8543f');
      // row 2: shop / almanac / feats (feats moved out of the sidebar)
      this.shopBtn = this.toolButton(12, 766, '🛒 ' + I.t('shop'), function () { self.showShop(); });
      this.almBtn = this.toolButton(130, 766, '📖 ' + I.t('almanac'), function () { self.showAlmanac(); });
      this.featBtn = this.toolButton(248, 766, '🏆 ' + I.t('feats'), function () { self.showFeats(); });
      this.toolHint = this.add.text(280, 772, '', { fontSize: '13px', fontFamily: 'system-ui, sans-serif', color: '#cfe8c0' }).setDepth(11);
      // seed picker row (appears above the toolbar when plant tool is active)
      this.seedRow = this.add.container(0, 0).setDepth(11).setVisible(false);
      var sx = 12;
      CROP_IDS.forEach(function (cid) {
        var chip = self.add.text(sx, 694, '', { fontSize: '13px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', backgroundColor: '#ffe9a8', padding: { x: 8, y: 5 } }).setInteractive({ useHandCursor: true });
        chip.on('pointerdown', function () { self.seedSel = cid; self.refreshSeedRow(); });
        self.seedRow.add(chip);
        sx += 132;
      });
      this.seedRowChips = this.seedRow.list;
    },
    refreshSeedRow: function () {
      var self = this;
      this.seedRow.setVisible(this.tool === 'plant' && this.phase === 'playing' && !this.modal);
      this.seedRowChips.forEach(function (chip, idx) {
        var cid = CROP_IDS[idx], crop = L.cropById(cid);
        chip.setText('🌱 ' + I.cropName(cid) + ' ' + crop.cost + 'c ×' + (self.S ? self.S.seeds[cid] : 0));
        chip.setBackgroundColor(cid === self.seedSel ? '#ffd94d' : '#ffe9a8');
      });
    },
    buildToast: function () {
      this.toastText = this.add.text(440, 660, '', { fontSize: '16px', fontFamily: 'system-ui, sans-serif', color: '#ffffff', backgroundColor: '#2b2118', padding: { x: 12, y: 8 } }).setDepth(20).setOrigin(0.5).setVisible(false);
    },
    toast: function (msg) {
      if (!msg) return;
      this.toastText.setText(msg).setVisible(true).setAlpha(1);
      this.tweens.killTweensOf(this.toastText);
      this.tweens.add({ targets: this.toastText, alpha: 0, duration: 400, delay: 2100, onComplete: function () { this.toastText.setVisible(false); }.bind(this) });
    },
    floatText: function (x, y, msg, color) {
      var t = this.add.text(x, y, msg, { fontSize: '17px', fontFamily: 'system-ui, sans-serif', color: color || '#ffffff', fontStyle: 'bold', stroke: '#2b2118', strokeThickness: 3 }).setDepth(15).setOrigin(0.5);
      this.tweens.add({ targets: t, y: y - 46, alpha: 0, duration: 1100, ease: 'Cubic.easeOut', onComplete: function () { t.destroy(); } });
    },
    // ---------- generic modal helpers ----------
    modalBase: function () {
      var c = this.add.container(0, 0).setDepth(60);
      var dim = this.add.rectangle(0, 0, W, H, 0x14230f, 0.6).setOrigin(0, 0).setInteractive();
      c.add(dim);
      var g = this.add.graphics();
      g.fillStyle(0xf7f1e3, 1); g.fillRoundedRect(340, 110, 600, 560, 16);
      g.lineStyle(3, 0x8b5a2b, 1); g.strokeRoundedRect(340, 110, 600, 560, 16);
      c.add(g);
      return c;
    },
    modalTitle: function (c, text, y) {
      c.add(this.add.text(640, y || 136, text, { fontSize: '28px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', fontStyle: 'bold' }).setOrigin(0.5, 0));
    },
    modalButton: function (c, x, y, label, cb, color) {
      var t = this.add.text(x, y, label, { fontSize: '18px', fontFamily: 'system-ui, sans-serif', color: '#ffffff', backgroundColor: color || '#4a6b3a', padding: { x: 16, y: 10 } }).setOrigin(0.5).setInteractive({ useHandCursor: true });
      t.on('pointerdown', cb);
      c.add(t);
      return t;
    },
    closeModal: function () {
      if (this.modalLayer) { this.modalLayer.removeAll(true); }
      this.modal = null;
      this.refreshSeedRow();
    },
    // ---------- title screen ----------
    buildTitle: function () {
      var self = this;
      this.titleLayer = this.add.container(0, 0).setDepth(40);
      var dim = this.add.rectangle(0, 0, W, H, 0x14230f, 0.45).setOrigin(0, 0);
      this.titleLayer.add(dim);
      var g = this.add.graphics();
      g.fillStyle(0xf7f1e3, 0.97); g.fillRoundedRect(290, 90, 700, 620, 18);
      g.lineStyle(3, 0x8b5a2b, 1); g.strokeRoundedRect(290, 90, 700, 620, 18);
      this.titleLayer.add(g);
      this.titleText = this.add.text(640, 120, '🌻 SUNSPROUT', { fontSize: '52px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', fontStyle: 'bold' }).setOrigin(0.5);
      this.titleLayer.add(this.titleText);
      this.tagText = this.add.text(640, 186, '', { fontSize: '17px', fontFamily: 'system-ui, sans-serif', color: '#6b4226' }).setOrigin(0.5);
      this.titleLayer.add(this.tagText);
      this.howText = this.add.text(640, 226, '', { fontSize: '15px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', wordWrap: { width: 620 }, align: 'center' }).setOrigin(0.5, 0);
      this.titleLayer.add(this.howText);
      this.diffText = this.add.text(640, 340, '', { fontSize: '16px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', fontStyle: 'bold' }).setOrigin(0.5);
      this.titleLayer.add(this.diffText);
      this.diffBtns = {};
      ['easy', 'normal', 'hard'].forEach(function (d, idx) {
        var b = self.add.text(490 + idx * 110, 372, '', { fontSize: '16px', fontFamily: 'system-ui, sans-serif', color: '#ffffff', backgroundColor: '#4a6b3a', padding: { x: 12, y: 8 } }).setOrigin(0.5).setInteractive({ useHandCursor: true });
        b.on('pointerdown', function () { self.difficulty = d; self.refreshDiffBtns(); });
        self.diffBtns[d] = b;
        self.titleLayer.add(b);
      });
      this.startBtn = this.add.text(640, 440, '', { fontSize: '24px', fontFamily: 'system-ui, sans-serif', color: '#ffffff', backgroundColor: '#b8543f', padding: { x: 26, y: 12 } }).setOrigin(0.5).setInteractive({ useHandCursor: true });
      this.startBtn.on('pointerdown', function () { self.startGame(); });
      this.titleLayer.add(this.startBtn);
      this.contBtn = this.add.text(640, 506, '', { fontSize: '18px', fontFamily: 'system-ui, sans-serif', color: '#ffffff', backgroundColor: '#4a6b3a', padding: { x: 20, y: 10 } }).setOrigin(0.5).setInteractive({ useHandCursor: true });
      this.contBtn.on('pointerdown', function () { self.continueGame(); });
      this.titleLayer.add(this.contBtn);
      this.titleLangBtn = this.add.text(640, 566, '', { fontSize: '15px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', backgroundColor: '#ffe9a8', padding: { x: 12, y: 8 } }).setOrigin(0.5).setInteractive({ useHandCursor: true });
      this.titleLangBtn.on('pointerdown', function () { I.nextLang(); self.applyLanguage(); });
      this.titleLayer.add(this.titleLangBtn);
      this.titleStat = this.add.text(640, 620, '', { fontSize: '14px', fontFamily: 'system-ui, sans-serif', color: '#6b4226' }).setOrigin(0.5);
      this.titleLayer.add(this.titleStat);
      this.titleFooter = this.add.text(640, 660, '6 crops · 24 plots · 3 seasons · 3 pests · 8 feats · 9 languages · 30 days → 600 coins', { fontSize: '13px', fontFamily: 'system-ui, sans-serif', color: '#6b4226' }).setOrigin(0.5);
      this.titleLayer.add(this.titleFooter);
      this.refreshDiffBtns();
    },
    refreshDiffBtns: function () {
      var self = this;
      ['easy', 'normal', 'hard'].forEach(function (d) {
        self.diffBtns[d].setText(I.t(d));
        self.diffBtns[d].setBackgroundColor(d === self.difficulty ? '#b8543f' : '#4a6b3a');
      });
    },
    // ---------- day summary modal (owns the keyboard) ----------
    showSummary: function (sum) {
      var self = this;
      this.modal = 'summary';
      var c = this.modalBase();
      this.modalLayer.add(c);
      this.modalTitle(c, I.t('sumTitle', { n: sum.day }));
      c.add(this.add.text(640, 186, I.t('sumDayOver'), { fontSize: '16px', fontFamily: 'system-ui, sans-serif', color: '#b8543f', fontStyle: 'bold', wordWrap: { width: 520 }, align: 'center' }).setOrigin(0.5, 0));
      var lines = [];
      lines.push('⛅ ' + I.t('sumWeather', { w: I.weatherName(sum.weather) }));
      if (sum.rain) lines.push(I.t('sumRainSaved'));
      if (sum.ripened.length) lines.push(I.t('sumRipe', { n: sum.ripened.length }));
      if (sum.wilted) lines.push(I.t('sumWilted', { n: sum.wilted }));
      if (sum.pests) lines.push(I.t('sumPests', { n: sum.pests }));
      if (sum.bee) lines.push(I.t('sumBee'));
      lines.push(I.t('sumTank', { a: sum.tankBefore, b: sum.tankAfter }));
      lines.push(I.t('sumOrders'));
      lines.forEach(function (ln, idx) {
        c.add(self.add.text(400, 240 + idx * 30, ln, { fontSize: '16px', fontFamily: 'system-ui, sans-serif', color: '#2b2118' }));
      });
      var nextDay = Math.min(30, sum.day + 1);
      this.modalButton(c, 640, 560, I.t('sumGo', { n: nextDay }), function () { self.dismissSummary(sum); }, '#b8543f');
      c.add(this.add.text(640, 606, I.t('sumHint'), { fontSize: '13px', fontFamily: 'system-ui, sans-serif', color: '#6b4226' }).setOrigin(0.5));
      this.summaryData = sum;
    },
    dismissSummary: function (sum) {
      sum = sum || this.summaryData;
      this.closeModal();
      if (sum && sum.day >= 30) this.showGameOver();
    },
    showGameOver: function () {
      var self = this;
      this.phase = 'over';
      this.modal = 'over';
      var st = this.S;
      var won = st.coins >= 600;
      var c = this.modalBase();
      this.modalLayer.add(c);
      this.modalTitle(c, won ? I.t('winTitle') : I.t('loseTitle'));
      c.add(this.add.text(640, 200, won ? I.t('winBody', { n: st.coins }) : I.t('loseBody', { n: st.coins, m: 600 - st.coins }), { fontSize: '17px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', wordWrap: { width: 520 }, align: 'center' }).setOrigin(0.5, 0));
      c.add(this.add.text(640, 300, I.t('bestLine', { h: st.stats.harvested, g: st.stats.golden, d: Math.min(30, st.day) }), { fontSize: '15px', fontFamily: 'system-ui, sans-serif', color: '#6b4226' }).setOrigin(0.5));
      try {
        var prev = JSON.parse(localStorage.getItem('sunsprout-best-v2') || 'null');
        if (!prev || st.coins > (prev.coins || 0)) localStorage.setItem('sunsprout-best-v2', JSON.stringify({ h: st.stats.harvested, g: st.stats.golden, d: Math.min(30, st.day), coins: st.coins }));
      } catch (e) {}
      this.modalButton(c, 640, 400, I.t('playAgain'), function () { self.closeModal(); self.startGame(); }, '#b8543f');
      A.sfx(won ? 'win' : 'wilt');
    },
    showPause: function () {
      var self = this;
      this.modal = 'pause';
      var c = this.modalBase();
      this.modalLayer.add(c);
      this.modalTitle(c, I.t('paused'));
      c.add(this.add.text(640, 220, I.t('pauseHint'), { fontSize: '16px', fontFamily: 'system-ui, sans-serif', color: '#2b2118' }).setOrigin(0.5));
      this.modalButton(c, 640, 300, I.t('close'), function () { self.closeModal(); });
    },
    // ---------- shop ----------
    showShop: function () {
      if (this.phase !== 'playing') return;
      var self = this;
      this.modal = 'shop';
      var c = this.modalBase();
      this.modalLayer.add(c);
      this.modalTitle(c, '🛒 ' + I.t('shop'));
      var y = 200;
      var row = function (label, price, cb, owned) {
        c.add(self.add.text(400, y, label + (owned !== undefined ? '  ' + I.t('owned', { n: owned }) : ''), { fontSize: '16px', fontFamily: 'system-ui, sans-serif', color: '#2b2118' }));
        var b = self.add.text(820, y - 4, I.t('cost', { n: price }), { fontSize: '15px', fontFamily: 'system-ui, sans-serif', color: '#ffffff', backgroundColor: '#4a6b3a', padding: { x: 10, y: 6 } }).setInteractive({ useHandCursor: true });
        b.on('pointerdown', function () { cb(); });
        c.add(b);
        y += 42;
      };
      CROP_IDS.forEach(function (cid) {
        var crop = L.cropById(cid);
        row('🌱 ' + I.cropName(cid), crop.cost, function () {
          var fb = Object.keys(self.S.feats);
          var r = L.act(self.S, { type: 'buy', item: 'seed_' + cid });
          self.applyAct(r, undefined, cid, fb);
        }, self.S.seeds[cid]);
      });
      row('💧 ' + I.t('water20'), 12, function () { var fb = Object.keys(self.S.feats); var r = L.act(self.S, { type: 'buy', item: 'water' }); self.applyAct(r, undefined, undefined, fb); });
      row('🌿 ' + I.t('compost'), 6, function () { var fb = Object.keys(self.S.feats); var r = L.act(self.S, { type: 'buy', item: 'compost' }); self.applyAct(r, undefined, undefined, fb); }, self.S.items.compost);
      row('🧴 ' + I.t('spray'), 8, function () { var fb = Object.keys(self.S.feats); var r = L.act(self.S, { type: 'buy', item: 'spray' }); self.applyAct(r, undefined, undefined, fb); }, self.S.items.spray);
      c.add(this.add.text(640, 600, '💰 ' + I.t('coins') + ': ' + this.S.coins, { fontSize: '16px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', fontStyle: 'bold' }).setOrigin(0.5));
      this.modalButton(c, 640, 636, I.t('close'), function () { self.closeModal(); });
    },
    // ---------- almanac ----------
    showAlmanac: function () {
      if (this.phase !== 'playing') return;
      var self = this;
      this.modal = 'almanac';
      var c = this.modalBase();
      this.modalLayer.add(c);
      this.modalTitle(c, '📖 ' + I.t('almanac'));
      c.add(this.add.text(400, 190, I.t('almCrops'), { fontSize: '15px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', fontStyle: 'bold' }));
      CROP_IDS.forEach(function (cid, idx) {
        var crop = L.cropById(cid);
        var season = I.seasonName(crop.season);
        c.add(self.add.text(400, 220 + idx * 28, '● ' + I.cropName(cid) + ' — ' + crop.days + 'd · ' + season + ' · ' + crop.price + 'c', { fontSize: '15px', fontFamily: 'system-ui, sans-serif', color: '#2b2118' }));
      });
      c.add(this.add.text(400, 400, I.t('almPests'), { fontSize: '15px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', fontStyle: 'bold' }));
      ['aphid', 'slug', 'bird'].forEach(function (pid, idx) {
        c.add(self.add.text(400, 430 + idx * 28, '● ' + I.pestName(pid) + ' — ' + I.t('tip_' + pid), { fontSize: '14px', fontFamily: 'system-ui, sans-serif', color: '#2b2118', wordWrap: { width: 520 } }));
      });
      this.modalButton(c, 640, 636, I.t('close'), function () { self.closeModal(); });
    },
    // ---------- gardener feats (moved out of the sidebar) ----------
    showFeats: function () {
      if (this.phase !== 'playing') return;
      var self = this;
      this.modal = 'feats';
      var c = this.modalBase();
      this.modalLayer.add(c);
      this.modalTitle(c, '🏆 ' + I.t('feats'));
      L.FEATS.forEach(function (f, idx) {
        var got = !!self.S.feats[f.id];
        c.add(self.add.text(400, 200 + idx * 30, (got ? '🏆 ' : I.t('featLocked') + ' ') + I.featName(f.id) + '  +' + f.coins + 'c', { fontSize: '16px', fontFamily: 'system-ui, sans-serif', color: got ? '#2b7a2b' : '#2b2118' }));
      });
      this.modalButton(c, 640, 636, I.t('close'), function () { self.closeModal(); });
    },
    // ---------- input ----------
    bindInput: function () {
      var self = this;
      this.input.on('pointermove', function (pointer) {
        self.lastPointer = { x: pointer.x, y: pointer.y };
        self.toolIcon.setPosition(pointer.x + 14, pointer.y - 14);
        self.toolIcon.setVisible(self.phase === 'playing' && !self.modal && pointer.x < GW && pointer.y > 56 && pointer.y < 724);
      });
      this.input.keyboard.on('keydown', function (event) {
        var code = event.code;
        // language switch is global (same as the 🌐 buttons): works on the
        // title screen, during play, and with a modal open
        if (code === 'KeyL') { I.nextLang(); self.applyLanguage(); return; }
        // the open modal owns the keyboard: dismiss keys only
        if (self.modal) {
          if (self.modal === 'summary' && (code === 'KeyE' || code === 'Enter' || code === 'Space' || code === 'Escape')) {
            event.preventDefault(); self.dismissSummary();
          } else if (self.modal === 'over' && (code === 'KeyR' || code === 'Enter' || code === 'Space')) {
            event.preventDefault(); self.closeModal(); self.startGame();
          } else if ((self.modal === 'shop' || self.modal === 'almanac' || self.modal === 'feats' || self.modal === 'pause') && (code === 'Escape' || code === 'Enter')) {
            event.preventDefault(); self.closeModal();
          } else if (self.modal === 'title' && (code === 'Enter' || code === 'Space')) {
            event.preventDefault(); self.startGame();
          }
          return;
        }
        if (self.phase !== 'playing') return;
        if (code === 'KeyE') self.endDayFlow();
        else if (code === 'KeyP' || code === 'Escape') self.showPause();
        else if (code === 'KeyM') self.toggleSound();
        else if (code === 'Digit1') self.setTool('plant');
        else if (code === 'Digit2') self.setTool('water');
        else if (code === 'Digit3') self.setTool('harvest');
        else if (code === 'Digit4') self.setTool('compost');
        else if (code === 'Digit5') self.setTool('shoo');
        else if (code === 'KeyS') self.showShop();
        else if (code === 'KeyA') self.showAlmanac();
        else if (code === 'KeyF') self.showFeats();
      });
    },
    setTool: function (tool) {
      this.tool = tool;
      this.toolIcon.setTexture(tool === 'water' ? 'can' : tool === 'plant' ? 'sprout' : tool === 'harvest' ? 'basket' : tool === 'compost' ? 'ellipse' : 'dot');
      if (tool === 'compost') this.toolIcon.setTint(0x3f9e4d);
      else if (tool === 'shoo') this.toolIcon.setTint(0x8a8a8a);
      else this.toolIcon.clearTint();
      this.refreshToolBtns();
      this.refreshSeedRow();
      this.updateHint();
    },
    refreshToolBtns: function () {
      var self = this;
      Object.keys(this.toolBtns).forEach(function (k) {
        self.toolBtns[k].setBackgroundColor(k === self.tool ? '#b8543f' : '#4a6b3a');
      });
    },
    updateHint: function () {
      var msg = '';
      if (this.tool === 'plant') msg = '🌱 ' + I.cropName(this.seedSel);
      else if (this.tool === 'water') msg = '💧 ' + I.t('tWater');
      else if (this.tool === 'harvest') msg = '🧺 ' + I.t('tHarvest');
      else if (this.tool === 'compost') msg = '🌿 ' + I.t('tCompost');
      else if (this.tool === 'shoo') msg = '🐛 ' + I.t('tShoo');
      this.toolHint.setText(msg);
    },
    updateHover: function () {
      if (this.hoverIdx < 0 || this.phase !== 'playing' || this.modal) { this.hoverRing.setVisible(false); return; }
      var p = PLOTS[this.hoverIdx];
      this.hoverRing.setPosition(p.cx, p.cy).setVisible(true);
    },
    // ---------- actions ----------
    useTool: function (i) {
      if (this.phase !== 'playing' || this.modal) return;
      var st = this.S, plot = st.plots[i];
      var featsBefore = Object.keys(st.feats);
      var cropBefore = plot.crop;
      var r = null;
      if (this.tool === 'plant') r = L.act(st, { type: 'plant', plot: i, crop: this.seedSel });
      else if (this.tool === 'water') r = L.act(st, { type: 'water', plot: i });
      else if (this.tool === 'harvest') r = L.act(st, { type: 'harvest', plot: i });
      else if (this.tool === 'compost') r = L.act(st, { type: 'compost', plot: i });
      else if (this.tool === 'shoo') {
        // shoo uses a spray when owned: same shoo, plus 3-day protection
        if (plot.pest && st.items.spray > 0) r = L.act(st, { type: 'spray', plot: i });
        else r = L.act(st, { type: 'shoo', plot: i });
      }
      if (!r) return;
      var msgCrop = this.tool === 'plant' ? this.seedSel : cropBefore;
      this.applyAct(r, i, msgCrop, featsBefore);
    },
    msgText: function (r, crop) {
      var key = 'm_' + (r.msg || 'badplot');
      var vars = {};
      if (crop) vars.crop = I.cropName(crop);
      if (r.coins !== undefined) vars.n = r.coins;
      var s = I.t(key, vars);
      if (s === key) s = I.t('m_badplot');
      return s;
    },
    toastNewFeats: function (featsBefore) {
      var self = this;
      Object.keys(this.S.feats).forEach(function (id) {
        if (featsBefore.indexOf(id) >= 0) return;
        var f = null;
        L.FEATS.forEach(function (x) { if (x.id === id) f = x; });
        A.sfx('feat');
        self.toast(I.t('newFeat', { f: I.featName(id), n: f ? f.coins : 0 }));
      });
    },
    applyAct: function (r, plotIdx, msgCrop, featsBefore) {
      if (r.ok) {
        if (r.msg === 'planted') A.sfx('plant');
        else if (r.msg === 'watered') { A.sfx('water'); if (plotIdx !== undefined) this.waterFx.explode(12, PLOTS[plotIdx].cx, PLOTS[plotIdx].cy - 10); }
        else if (r.msg === 'harvested' || r.msg === 'golden') {
          A.sfx(r.msg === 'golden' ? 'golden' : 'harvest');
          if (plotIdx !== undefined) {
            this.harvestFx.explode(14, PLOTS[plotIdx].cx, PLOTS[plotIdx].cy - 16);
            this.floatText(PLOTS[plotIdx].cx, PLOTS[plotIdx].cy - 30, '+1 ' + I.cropName(msgCrop), '#ffd94d');
            if (r.msg === 'golden') this.coinFx.explode(10, PLOTS[plotIdx].cx, PLOTS[plotIdx].cy - 16);
          }
        }
        else if (r.msg === 'bought') { A.sfx('coin'); this.closeModal(); this.showShop(); }
        else if (r.msg === 'sold') { A.sfx('coin'); this.floatText(1080, 700, '+' + r.coins + ' 🪙', '#ffd94d'); }
        else if (r.msg === 'fulfilled') { A.sfx('coin'); this.floatText(1080, 300, '+' + r.coins + ' 🪙', '#ffd94d'); }
        else if (r.msg === 'composted') A.sfx('plant');
        else A.sfx('click');
      } else {
        A.sfx('click');
      }
      if (featsBefore) this.toastNewFeats(featsBefore);
      if (r.msg) this.toast(this.msgText(r, msgCrop));
      this.refreshAll();
      this.saveGame();
    },
    fulfilOrder: function (idx) {
      if (this.phase !== 'playing' || this.modal) return;
      var fb = Object.keys(this.S.feats);
      var r = L.act(this.S, { type: 'fulfil', order: idx });
      this.applyAct(r, undefined, undefined, fb);
    },
    sellBasket: function () {
      if (this.phase !== 'playing' || this.modal) return;
      var fb = Object.keys(this.S.feats);
      var r = L.act(this.S, { type: 'sellAll' });
      this.applyAct(r, undefined, undefined, fb);
    },
    // ---------- day flow ----------
    endDayFlow: function () {
      if (this.phase !== 'playing' || this.modal) return;
      var fb = Object.keys(this.S.feats);
      var sum = L.endDay(this.S);
      if (!sum) return;
      if (sum.rain) { A.sfx('rain'); this.rainFx.start(); this.time.delayedCall(1800, function () { this.rainFx.stop(); }.bind(this)); }
      if (sum.bee) A.sfx('bee');
      if (sum.wilted) A.sfx('wilt');
      if (sum.pests) A.sfx('pest');
      this.drawBackground(this.seasonOfDay(this.S.day));
      this.refreshAll();
      this.saveGame();
      this.toastNewFeats(fb);
      this.showSummary(sum);
    },
    // ---------- game flow ----------
    startGame: function () {
      A.unlock();
      this.S = L.createGame(this.urlSeed || (Math.random() * 1e9) | 0, this.difficulty);
      this.phase = 'playing';
      this.modal = null;
      this.titleLayer.setVisible(false);
      this.featsSeen = {};
      try { localStorage.removeItem('sunsprout-save-v2'); } catch (e) {}
      this.setTool('water');
      this.drawBackground('spring');
      this.refreshAll();
      this.saveGame();
    },
    continueGame: function () {
      var saved = null;
      try { saved = JSON.parse(localStorage.getItem('sunsprout-save-v2') || 'null'); } catch (e) {}
      if (!saved) { this.startGame(); return; }
      A.unlock();
      this.S = saved;
      this.phase = 'playing';
      this.modal = null;
      this.titleLayer.setVisible(false);
      this.setTool('water');
      this.drawBackground(this.seasonOfDay(this.S.day));
      this.refreshAll();
    },
    saveGame: function () {
      if (this.phase !== 'playing' || !this.S) return;
      try { localStorage.setItem('sunsprout-save-v2', JSON.stringify(this.S)); } catch (e) {}
    },
    toggleSound: function () {
      this.soundOn = !this.soundOn;
      A.setMuted(!this.soundOn);
      this.hudSoundBtn.setText(this.soundOn ? '🔊' : '🔇');
    },
    // ---------- refresh ----------
    refreshAll: function () {
      if (!this.S) return;
      for (var i = 0; i < 24; i++) this.refreshPlot(i);
      this.refreshPests();
      this.refreshHud();
      this.refreshSidebar();
      this.refreshSeedRow();
      this.updateHint();
      this.updateHover();
    },
    refreshHud: function () {
      var st = this.S;
      this.hudDay.setText('🌻 ' + I.t('day') + ' ' + Math.min(30, st.day) + ' / 30 · ' + I.seasonName(L.seasonOf(st.day)));
      this.hudCoins.setText('🪙 ' + st.coins);
      var dl = L.daysLeft(st);
      this.hudTank.setText('💧 ' + st.tank + 'L · ' + dl + ' ' + I.t('daysLeft'));
      this.hudTank.setColor(dl <= 2 ? '#ff8a80' : '#7dd3fc');
      if (dl <= 2 && !this.tweens.isTweening(this.hudTank)) this.tweens.add({ targets: this.hudTank, alpha: 0.35, duration: 500, yoyo: true, repeat: 3 });
      this.hudEnergy.setText('⚡ ' + st.energy + '/12');
      var frac = Math.min(1, st.coins / 600);
      this.goalFill.setSize(150 * frac, 14);
      this.goalText.setText('🎯 ' + st.coins + ' / 600');
    },
    refreshSidebar: function () {
      var st = this.S, self = this;
      var day = Math.min(30, st.day);
      var ripe = st.plots.filter(function (p) { return p.crop && L.isRipe(p, st.day); }).length;
      this.sbToday.setText('📅 ' + I.t('today') + ' · ' + I.seasonName(L.seasonOf(st.day)) + ' · ' + I.weatherName(st.forecast[0]));
      var nr = L.nextRipeCrop(st);
      this.sbNextRipe.setText('🌱 ' + ripe + ' ' + I.t('ripe') + (nr ? ' · ' + I.t('nextRipe', { crop: I.cropName(nr) }) : ''));
      this.sbFcTitle.setText('🌤 ' + I.t('forecast'));
      for (var d = 0; d < 3; d++) {
        var label = d === 0 ? I.t('today') : I.t('day') + ' ' + Math.min(30, st.day + d);
        this.sbFc[d].setText(label + '\n' + WEATHER_ICON[st.forecast[d]] + ' ' + I.weatherName(st.forecast[d]));
      }
      this.calCells.forEach(function (cell, idx) { cell.setAlpha(idx < day ? 0.35 : 1); });
      this.calMarker.setVisible(true).setPosition(SBX + 14 + (day - 1) * 9.0, 214);
      // orders
      var done = st.orders.every(function (o) { return o.done; });
      this.sbOrdTitle.setText('📋 ' + I.t('orders'));
      st.orders.forEach(function (o, idx) {
        var row = self.ordRows[idx];
        if (o.done) { row.label.setText('✓ ' + I.cropName(o.crop) + ' ×' + o.qty); row.btn.setText(I.t('orderDone')).setBackgroundColor('#8a8a8a'); row.btn.disableInteractive(); }
        else {
          var have = st.basket[o.crop] || 0;
          row.label.setText(I.cropName(o.crop) + ' ×' + o.qty + '  →  +' + o.pay + 'c  (' + have + '/' + o.qty + ')');
          row.btn.setText(I.t('fulfil')).setBackgroundColor(have >= o.qty ? '#4a6b3a' : '#8a8a8a');
          if (have >= o.qty) row.btn.setInteractive({ useHandCursor: true }); else row.btn.disableInteractive();
        }
      });
      if (done) this.sbOrdTitle.setText('📋 ' + I.t('orders') + ' — ' + I.t('noOrders'));
      // inventory
      this.sbInvTitle.setText('🎒 ' + I.t('seeds') + ' · ' + I.t('basket'));
      var seedLines = CROP_IDS.map(function (cid) { return I.cropName(cid) + ' ×' + (st.seeds[cid] || 0); }).join('  ');
      this.sbSeeds.setText(seedLines + '\n💧 ' + I.t('water20') + ' 12c   🌿 ' + I.t('compost') + ' ×' + st.items.compost + '   🧴 ' + I.t('spray') + ' ×' + st.items.spray);
      var bItems = CROP_IDS.filter(function (cid) { return (st.basket[cid] || 0) > 0; });
      this.sbBasket.setText(bItems.length ? bItems.map(function (cid) { return I.cropName(cid) + ' ×' + st.basket[cid]; }).join('  ') : '—');
      this.sellBtn.setText('💰 ' + I.t('sellAll'));
      this.sellBtn.setBackgroundColor(bItems.length ? '#b8543f' : '#8a8a8a');
      this.drawSeasonStrip(L.seasonOf(st.day));
    },
    // ---------- language ----------
    applyLanguage: function () {
      var lang = I.getLang();
      this.hudLangBtn.setText('🌐 ' + I.LANG_NAMES[lang]);
      this.tagText.setText(I.t('tag'));
      this.howText.setText(I.t('how'));
      this.diffText.setText(I.t('diff'));
      this.refreshDiffBtns();
      this.startBtn.setText(I.t('start'));
      var hasSave = false;
      try { hasSave = !!localStorage.getItem('sunsprout-save-v2'); } catch (e) {}
      this.contBtn.setVisible(hasSave && this.phase === 'menu');
      this.contBtn.setText(I.t('cont'));
      this.titleLangBtn.setText(I.t('lang') + ': ' + I.LANG_NAMES[lang]);
      var best = null;
      try { best = JSON.parse(localStorage.getItem('sunsprout-best-v2') || 'null'); } catch (e) {}
      this.titleStat.setText(best ? I.t('bestLine', { h: best.h, g: best.g, d: best.d }) : '');
      // toolbar labels
      var self = this;
      Object.keys(this.toolBtns).forEach(function (k) {
        var icon = k === 'plant' ? '🌱 ' : k === 'water' ? '💧 ' : k === 'harvest' ? '🧺 ' : k === 'compost' ? '🌿 ' : '🐛 ';
        self.toolBtns[k].setText(icon + I.t('t' + k.charAt(0).toUpperCase() + k.slice(1)));
      });
      this.endDayBtn.setText(I.t('endDay'));
      this.shopBtn.setText('🛒 ' + I.t('shop'));
      this.almBtn.setText('📖 ' + I.t('almanac'));
      this.featBtn.setText('🏆 ' + I.t('feats'));
      this.featBtn.setPosition(this.almBtn.x + this.almBtn.width + 8, 766);
      this.toolHint.setPosition(this.featBtn.x + this.featBtn.width + 12, 772);
      this.refreshAll();
    },
    update: function (time, delta) {
      if (!this.clouds) return;
      var dt = delta / 1000;
      this.clouds.forEach(function (c) {
        c.img.x += c.speed * dt;
        if (c.img.x > GW + 160) c.img.x = -160;
      });
    },
    // ---------- debug hook for verification scripts ----------
    gameHook: function () {
      var self = this;
      return {
        version: 'phaser-1',
        state: function () { return self.phase; },
        modal: function () { return self.modal; },
        coins: function () { return self.S ? self.S.coins : 0; },
        day: function () { return self.S ? self.S.day : 0; },
        tank: function () { return self.S ? self.S.tank : 0; },
        energy: function () { return self.S ? self.S.energy : 0; },
        lang: function () { return I.getLang(); },
        pngSprites: function () { return self._pngOK || {}; },
        plots: function () { return self.S ? self.S.plots.map(function (p) { return { crop: p.crop, growth: p.growth, water: p.water, pest: p.pest }; }) : []; },
        start: function (diff) { if (diff) self.difficulty = diff; self.startGame(); },
        endDay: function () { self.endDayFlow(); return self.S ? self.S.day : 0; },
        useTool: function (tool, plot) { self.setTool(tool); self.useTool(plot); },
        plantAt: function (plot, crop) { self.seedSel = crop; self.setTool('plant'); self.useTool(plot); },
        setLang: function (l) { I.setLang(l); self.applyLanguage(); },
        pressKey: function (code) { self.input.keyboard.emit('keydown', { code: code, preventDefault: function () {} }); },
        selfTests: function () { return L.runSelfTests(); },
        i18nParity: function () {
          var keys = I.keySet('en');
          var bad = {};
          I.LANGS.forEach(function (l) {
            var miss = keys.filter(function (k) { return I.keySet(l).indexOf(k) < 0; });
            if (miss.length) bad[l] = miss;
          });
          return bad;
        }
      };
    }
  });

  var config = {
    type: Phaser.AUTO,
    parent: 'game',
    width: W,
    height: H,
    backgroundColor: '#1e3a1a',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: GardenScene
  };
  new Phaser.Game(config);
})();
