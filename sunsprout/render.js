/* SUNSPROUT render.js — all canvas drawing. Far/mid/near layers + particles.
   No game rules here; geometry is shared with main.js for clicks. */
(function (root) {
  'use strict';
  var W = 880, H = 640;
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  // 6 beds, 2 rows x 3 cols; plot i -> bed (i/4|0), slot (i%4)
  var BEDS = [];
  for (var b = 0; b < 6; b++) {
    var col = b % 3, row = (b / 3) | 0;
    BEDS.push({ x: 24 + col * 283 + (hash(b * 3 + 1) - 0.5) * 14, y: 218 + row * 168 + (hash(b * 5 + 2) - 0.5) * 10,
      w: 262, h: 142, rot: (hash(b * 7 + 3) - 0.5) * 0.03 });
  }
  var PLOTS = [];
  for (var i = 0; i < 24; i++) {
    var bed = BEDS[(i / 4) | 0], s = i % 4;
    var px = bed.x + 10 + (s % 2) * 124, py = bed.y + 10 + ((s / 2) | 0) * 64;
    PLOTS.push({ x: px, y: py, w: 118, h: 58, cx: px + 59, cy: py + 40, bed: (i / 4) | 0 });
  }
  function plotAt(x, y) {
    for (var i = PLOTS.length - 1; i >= 0; i--) {
      var p = PLOTS[i];
      if (x >= p.x - 4 && x <= p.x + p.w + 4 && y >= p.y - 4 && y <= p.y + p.h + 4) return i;
    }
    return -1;
  }
  function rr(c, x, y, w, h, r) {
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  var CROP_COLORS = { radish: '#e33e3e', lettuce: '#7ed957', carrot: '#ff8c2f', tomato: '#e5382a', strawberry: '#ff4d6d', pumpkin: '#ff7f1a' };
  var CROP_LEAF = { radish: '#3f9e4d', lettuce: '#8fd96a', carrot: '#4da34d', tomato: '#2f7d32', strawberry: '#3a8f3a', pumpkin: '#2e7d32' };

  function drawSky(c, st, time) {
    var season = st.day <= 10 ? 'spring' : st.day <= 20 ? 'summer' : 'autumn';
    var top = season === 'autumn' ? '#f2b879' : season === 'summer' ? '#6ec1f5' : '#8fd4f7';
    var bot = season === 'autumn' ? '#fdeecf' : '#dff3ff';
    var g = c.createLinearGradient(0, 0, 0, 175);
    g.addColorStop(0, top); g.addColorStop(1, bot);
    c.fillStyle = g; c.fillRect(0, 0, W, 175);
    // sun with bloom
    var sx = 790, sy = 92;
    var glow = c.createRadialGradient(sx, sy, 4, sx, sy, 70);
    glow.addColorStop(0, 'rgba(255,236,140,0.95)'); glow.addColorStop(0.4, 'rgba(255,214,90,0.45)'); glow.addColorStop(1, 'rgba(255,214,90,0)');
    c.fillStyle = glow; c.fillRect(sx - 70, sy - 70, 140, 140);
    c.fillStyle = '#ffd94d'; c.beginPath(); c.arc(sx, sy, 26, 0, 7); c.fill();
    c.fillStyle = '#fff3b0'; c.beginPath(); c.arc(sx, sy, 19, 0, 7); c.fill();
    // clouds: 3 layers, parallax drift
    var layers = [{ y: 66, s: 0.7, v: 6, a: 0.85 }, { y: 100, s: 1, v: 11, a: 0.95 }, { y: 138, s: 1.35, v: 18, a: 1 }];
    for (var li = 0; li < layers.length; li++) {
      var L = layers[li];
      for (var k = 0; k < 3; k++) {
        var bx = ((hash(li * 10 + k) * 900 + time * L.v) % 980) - 50;
        c.fillStyle = 'rgba(255,255,255,' + L.a + ')';
        c.beginPath();
        c.ellipse(bx, L.y + hash(k) * 8, 34 * L.s, 13 * L.s, 0, 0, 7);
        c.ellipse(bx + 26 * L.s, L.y + 4, 26 * L.s, 11 * L.s, 0, 0, 7);
        c.ellipse(bx - 26 * L.s, L.y + 5, 22 * L.s, 10 * L.s, 0, 0, 7);
        c.fill();
      }
    }
    // distant hills — atmospheric perspective: pale, low contrast
    c.fillStyle = season === 'autumn' ? '#c9b18a' : '#a8c8a8';
    c.beginPath(); c.moveTo(0, 175);
    c.quadraticCurveTo(180, 118, 380, 165); c.quadraticCurveTo(560, 128, 720, 162); c.quadraticCurveTo(820, 140, 880, 168);
    c.lineTo(880, 175); c.lineTo(0, 175); c.fill();
    c.fillStyle = season === 'autumn' ? '#b39a72' : '#8fb08f';
    c.beginPath(); c.moveTo(0, 175);
    c.quadraticCurveTo(240, 138, 470, 168); c.quadraticCurveTo(660, 148, 880, 172);
    c.lineTo(880, 175); c.lineTo(0, 175); c.fill();
  }
  function drawFence(c) {
    c.strokeStyle = '#8b5a2b'; c.lineWidth = 7; c.lineCap = 'round';
    c.beginPath(); c.moveTo(0, 178); c.lineTo(W, 176); c.moveTo(0, 196); c.lineTo(W, 194); c.stroke();
    for (var x = 20; x < W; x += 92) {
      c.fillStyle = '#7a4e24';
      c.fillRect(x, 168, 12, 40);
      c.fillStyle = '#a06a35'; c.fillRect(x, 168, 12, 5);
    }
  }
  function drawTree(c, time) {
    var sway = Math.sin(time * 0.0006) * 2;
    c.strokeStyle = '#6b4226'; c.lineWidth = 13; c.lineCap = 'round';
    c.beginPath(); c.moveTo(70, 178); c.quadraticCurveTo(66, 140, 72 + sway, 108); c.stroke();
    c.strokeStyle = '#7d5233'; c.lineWidth = 6;
    c.beginPath(); c.moveTo(70, 140); c.lineTo(48, 112); c.moveTo(71, 132); c.lineTo(94, 108); c.stroke();
    var blobs = [[72, 92, 46], [42, 108, 32], [102, 106, 34], [70, 66, 36]];
    for (var i = 0; i < blobs.length; i++) {
      var b = blobs[i];
      c.fillStyle = i === 3 ? '#7cc35f' : '#5da244';
      c.beginPath(); c.arc(b[0] + sway, b[1], b[2], 0, 7); c.fill();
    }
    c.fillStyle = '#8fd96a';
    c.beginPath(); c.arc(66 + sway, 62, 18, 0, 7); c.fill();
  }
  function drawScarecrow(c, st, time) {
    var x = 432, y = 196, birdNear = false;
    for (var i = 0; i < st.plots.length; i++) if (st.plots[i].pest === 'bird') birdNear = true;
    var bob = Math.sin(time * 0.0012) * 1.5;
    c.save(); c.translate(x, y + bob);
    // pole + arms
    c.strokeStyle = '#6b4226'; c.lineWidth = 5; c.lineCap = 'round';
    c.beginPath(); c.moveTo(0, 4); c.lineTo(0, 78); c.moveTo(-26, 26); c.lineTo(26, 22); c.stroke();
    // shirt
    c.fillStyle = '#b8543f'; rr(c, -20, 14, 40, 34, 6); c.fill();
    c.fillStyle = '#8e3b2c'; c.fillRect(-20, 28, 40, 4);
    // head
    c.fillStyle = '#e8c98a'; c.beginPath(); c.arc(0, 2, 12, 0, 7); c.fill();
    // straw hat
    c.fillStyle = '#d9a441';
    c.beginPath(); c.moveTo(-16, -4); c.lineTo(16, -4); c.lineTo(10, -14); c.lineTo(-10, -14); c.closePath(); c.fill();
    c.fillRect(-20, -6, 40, 4);
    // face: eyes widen when a bird pest is near
    c.fillStyle = '#2b2118';
    var er = birdNear ? 2.6 : 1.6;
    c.beginPath(); c.arc(-4.5, 1, er, 0, 7); c.arc(4.5, 1, er, 0, 7); c.fill();
    c.strokeStyle = '#2b2118'; c.lineWidth = 1.4;
    c.beginPath(); c.arc(0, 6, 4, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
    c.restore();
  }
  function drawGrass(c, st, time) {
    var season = st.day <= 10 ? 'spring' : st.day <= 20 ? 'summer' : 'autumn';
    var base = season === 'autumn' ? '#9aa04e' : '#69a84f';
    c.fillStyle = base; c.fillRect(0, 170, W, H - 170);
    // textured patches (deterministic hash)
    for (var i = 0; i < 260; i++) {
      var px = hash(i * 2 + 1) * W, py = 176 + hash(i * 2 + 2) * (H - 190);
      c.fillStyle = hash(i) > 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.08)';
      c.beginPath(); c.ellipse(px, py, 6 + hash(i * 3) * 14, 3 + hash(i * 4) * 5, 0, 0, 7); c.fill();
    }
    // clover dots + wildflowers
    for (var j = 0; j < 60; j++) {
      var fx = hash(j * 7 + 11) * W, fy = 200 + hash(j * 7 + 12) * 340;
      if (hash(j * 13) > 0.86) {
        c.fillStyle = ['#ff8fb3', '#ffd94d', '#ffffff'][j % 3];
        c.beginPath(); c.arc(fx, fy, 2.6, 0, 7); c.fill();
        c.fillStyle = '#3f9e4d'; c.fillRect(fx - 0.7, fy + 2, 1.4, 5);
      } else {
        c.fillStyle = 'rgba(46,125,50,0.5)';
        c.beginPath(); c.arc(fx, fy, 1.8, 0, 7); c.fill();
      }
    }
  }
  function drawPath(c, time) {
    // winding dirt path across the foreground
    c.fillStyle = '#c9a06a';
    c.beginPath();
    c.moveTo(0, 592);
    c.bezierCurveTo(220, 572, 300, 606, 480, 588);
    c.bezierCurveTo(640, 572, 760, 604, 880, 586);
    c.lineTo(880, 640); c.lineTo(0, 640); c.closePath(); c.fill();
    c.fillStyle = '#b78d55';
    c.beginPath();
    c.moveTo(0, 612);
    c.bezierCurveTo(240, 596, 340, 624, 520, 608);
    c.bezierCurveTo(680, 594, 780, 622, 880, 606);
    c.lineTo(880, 640); c.lineTo(0, 640); c.closePath(); c.fill();
    for (var i = 0; i < 40; i++) {
      c.fillStyle = 'rgba(90,60,30,0.25)';
      c.beginPath(); c.arc(hash(i * 3 + 5) * W, 596 + hash(i * 3 + 6) * 40, 1.5 + hash(i) * 2, 0, 7); c.fill();
    }
    // flowers edging the path
    for (var j = 0; j < 14; j++) {
      var fx = 30 + j * 62 + hash(j * 9) * 20, fy = 584 + (j % 2) * 8;
      c.fillStyle = ['#ff8fb3', '#ffd94d', '#c9a0ff'][j % 3];
      c.beginPath(); c.arc(fx, fy, 3.4, 0, 7); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(fx, fy, 1.3, 0, 7); c.fill();
    }
    // foreground grass blades overlapping the bottom edge (occlusion)
    c.strokeStyle = '#4e8a3c'; c.lineWidth = 2.4; c.lineCap = 'round';
    for (var k = 0; k < 26; k++) {
      var gx = hash(k * 11 + 21) * W, sway = Math.sin(time * 0.001 + k) * 2;
      c.beginPath(); c.moveTo(gx, 640); c.quadraticCurveTo(gx + sway, 626, gx + sway * 2, 616 + hash(k * 5) * 8); c.stroke();
    }
  }
  function drawPlant(c, plot, st, time, idx) {
    if (!plot.crop) return;
    var stage = (function () {
      var L = root.SUNSLOGIC, need = L.needOf(L.cropById(plot.crop), st.day);
      if (plot.growth >= need) return 4;
      return Math.min(3, Math.floor(plot.growth / need * 4));
    })();
    var p = PLOTS[idx], cx = p.cx, base = p.cy + 12;
    var ripe = stage === 4;
    var sway = Math.sin(time * 0.0011 + idx * 1.7) * (ripe ? 0.05 : 0.03);
    var sc = 0.55 + stage * 0.22;
    if (ripe) { c.save(); c.shadowColor = 'rgba(255,215,80,0.9)'; c.shadowBlur = 16; }
    c.save(); c.translate(cx, base); c.rotate(sway); c.scale(sc, sc);
    var leaf = CROP_LEAF[plot.crop], fruit = CROP_COLORS[plot.crop];
    // stem
    c.strokeStyle = '#2f7d32'; c.lineWidth = 3; c.lineCap = 'round';
    c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -26 - stage * 4); c.stroke();
    // leaves
    c.fillStyle = leaf;
    for (var li = -1; li <= 1; li++) {
      c.beginPath(); c.ellipse(li * 9, -12 - stage * 3, 9, 5, li * 0.6, 0, 7); c.fill();
    }
    if (stage >= 2) {
      c.beginPath(); c.ellipse(-12, -20, 10, 5, -0.5, 0, 7); c.fill();
      c.beginPath(); c.ellipse(12, -20, 10, 5, 0.5, 0, 7); c.fill();
    }
    // fruit / veg by crop
    c.fillStyle = fruit;
    if (plot.crop === 'radish') { c.beginPath(); c.arc(0, 2, 8, 0, 7); c.fill(); }
    else if (plot.crop === 'lettuce') {
      c.fillStyle = '#8fd96a';
      c.beginPath(); c.arc(-6, -4, 8, 0, 7); c.arc(6, -4, 8, 0, 7); c.arc(0, -10, 9, 0, 7); c.fill();
    }
    else if (plot.crop === 'carrot') { c.fillStyle = '#ff8c2f'; c.beginPath(); c.moveTo(-6, 0); c.lineTo(6, 0); c.lineTo(0, 12); c.closePath(); c.fill(); }
    else if (plot.crop === 'tomato') {
      for (var ti = 0; ti < 3; ti++) { c.beginPath(); c.arc(-9 + ti * 9, -16 - (ti % 2) * 6, 5.5, 0, 7); c.fill(); }
    }
    else if (plot.crop === 'strawberry') {
      for (var si = 0; si < 3; si++) { c.beginPath(); c.arc(-9 + si * 9, -8 - (si % 2) * 5, 4.5, 0, 7); c.fill(); }
    }
    else if (plot.crop === 'pumpkin') { c.beginPath(); c.ellipse(0, -2, 13, 10, 0, 0, 7); c.fill(); }
    c.restore();
    if (ripe) c.restore();
    // pest drawing
    if (plot.pest === 'aphid') {
      c.fillStyle = '#2b2118';
      for (var a = 0; a < 5; a++) { c.beginPath(); c.arc(cx - 8 + hash(idx * 9 + a) * 16, base - 18 - hash(idx * 4 + a) * 12, 1.8, 0, 7); c.fill(); }
    } else if (plot.pest === 'slug') {
      c.fillStyle = '#8a6d3b';
      c.beginPath(); c.ellipse(cx + 14, base + 2, 10, 5, 0, 0, 7); c.fill();
      c.fillStyle = '#6b4e24'; c.beginPath(); c.arc(cx + 20, base - 2, 3, 0, 7); c.fill();
    } else if (plot.pest === 'bird') {
      var flap = Math.sin(time * 0.012 + idx) * 4;
      c.fillStyle = '#5b7fa6';
      c.beginPath(); c.ellipse(cx, base - 30, 9, 6, 0, 0, 7); c.fill();
      c.beginPath(); c.arc(cx + 9, base - 33, 4.5, 0, 7); c.fill();
      c.fillStyle = '#ffcf3f'; c.beginPath(); c.moveTo(cx + 13, base - 33); c.lineTo(cx + 18, base - 31); c.lineTo(cx + 13, base - 30); c.fill();
      c.strokeStyle = '#5b7fa6'; c.lineWidth = 2.5;
      c.beginPath(); c.moveTo(cx - 4, base - 32); c.lineTo(cx - 12, base - 38 - flap); c.stroke();
    }
    // dry cracks when thirsty
    if (plot.crop && plot.water === 0 && !ripe) {
      c.strokeStyle = 'rgba(74,44,23,0.7)'; c.lineWidth = 1.4;
      c.beginPath(); c.moveTo(p.x + 14, p.y + p.h - 10); c.lineTo(p.x + 26, p.y + p.h - 18); c.lineTo(p.x + 34, p.y + p.h - 10); c.stroke();
    }
  }
  function drawBed(c, bed, bIdx, st, time) {
    c.save();
    c.translate(bed.x + bed.w / 2, bed.y + bed.h / 2); c.rotate(bed.rot); c.translate(-bed.w / 2, -bed.h / 2);
    // wooden frame
    c.fillStyle = '#8b5a2b'; rr(c, 0, 0, bed.w, bed.h, 10); c.fill();
    c.fillStyle = '#a06a35'; rr(c, 4, 4, bed.w - 8, bed.h - 8, 8); c.fill();
    // corner posts
    c.fillStyle = '#6b4226';
    [[2, 2], [bed.w - 14, 2], [2, bed.h - 14], [bed.w - 14, bed.h - 14]].forEach(function (q) { c.fillRect(q[0], q[1], 12, 12); });
    // soil mounds per plot
    for (var s = 0; s < 4; s++) {
      var px = 10 + (s % 2) * 124, py = 10 + ((s / 2) | 0) * 64;
      var plot = st.plots[bIdx * 4 + s];
      var wet = plot.crop && plot.water > 0;
      c.fillStyle = wet ? '#5d3a20' : '#7d5233';
      rr(c, px, py, 118, 58, 12); c.fill();
      // furrows + speckles
      c.strokeStyle = 'rgba(0,0,0,0.18)'; c.lineWidth = 2;
      for (var f = 0; f < 3; f++) {
        c.beginPath(); c.moveTo(px + 10, py + 14 + f * 16); c.lineTo(px + 108, py + 12 + f * 16); c.stroke();
      }
      for (var sp = 0; sp < 12; sp++) {
        c.fillStyle = 'rgba(0,0,0,0.22)';
        c.beginPath(); c.arc(px + 8 + hash(bIdx * 40 + s * 12 + sp) * 102, py + 6 + hash(bIdx * 31 + s * 7 + sp) * 46, 1.4, 0, 7); c.fill();
      }
    }
    c.restore();
  }
  function drawTopBar(c, st, time) {
    var L = root.SUNSLOGIC, I = root.SUNSI18N;
    var days = L.daysLeft(st);
    c.fillStyle = '#2e4d2a'; c.fillRect(0, 0, W, 58);
    c.fillStyle = '#3c6336'; c.fillRect(0, 54, W, 4);
    c.fillStyle = '#fff'; c.font = 'bold 20px sans-serif'; c.textBaseline = 'middle'; c.textAlign = 'left';
    c.fillText('🌱 ' + I.t('title') + '  ·  ' + I.t('day') + ' ' + Math.min(st.day, 30) + '/30', 14, 30);
    c.font = 'bold 17px sans-serif';
    c.fillStyle = '#ffd94d';
    c.fillText('🪙 ' + st.coins, 330, 30);
    // tank — red pulse when ≤2 days left
    var low = days <= 2;
    var pulse = low ? 0.6 + 0.4 * Math.sin(time * 0.012) : 1;
    c.globalAlpha = pulse;
    c.fillStyle = low ? '#ff7a6b' : '#8fd8ff';
    c.fillText('💧 ' + st.tank + 'L · ' + days + ' ' + I.t('daysLeft'), 450, 30);
    c.globalAlpha = 1;
    c.fillStyle = '#fff';
    c.fillText('⚡ ' + st.energy + '/' + st.energyMax, 660, 30);
    // goal bar
    var total = L.totalCoins(st), frac = Math.min(1, total / 600);
    c.fillStyle = 'rgba(0,0,0,0.35)'; rr(c, 730, 18, 140, 22, 11); c.fill();
    c.fillStyle = '#ffd94d'; rr(c, 732, 20, Math.max(4, 136 * frac), 18, 9); c.fill();
    c.font = 'bold 12px sans-serif'; c.textAlign = 'center';
    c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,0.6)';
    c.strokeText(total + '/600', 800, 30);
    c.fillStyle = '#fff'; c.fillText(total + '/600', 800, 30);
    c.textAlign = 'left';
  }
  function drawParticles(c, fx, time) {
    for (var i = 0; i < fx.particles.length; i++) {
      var p = fx.particles[i], a = Math.max(0, p.life / p.max);
      c.globalAlpha = a;
      if (p.kind === 'spark') {
        c.fillStyle = '#ffd94d';
        c.save(); c.translate(p.x, p.y); c.rotate(p.life * 0.02);
        c.fillRect(-p.size, -1.5, p.size * 2, 3); c.fillRect(-1.5, -p.size, 3, p.size * 2);
        c.restore();
      } else if (p.kind === 'coin') {
        c.fillStyle = '#ffd94d'; c.beginPath(); c.arc(p.x, p.y, p.size, 0, 7); c.fill();
        c.fillStyle = '#b8860b'; c.font = 'bold 9px sans-serif'; c.textAlign = 'center'; c.fillText('¢', p.x, p.y + 3); c.textAlign = 'left';
      } else {
        c.fillStyle = p.color; c.beginPath(); c.arc(p.x, p.y, p.size, 0, 7); c.fill();
      }
    }
    c.globalAlpha = 1;
    for (var j = 0; j < fx.floats.length; j++) {
      var f = fx.floats[j], fa = Math.max(0, f.life / f.max);
      c.globalAlpha = fa;
      c.font = 'bold ' + f.size + 'px sans-serif'; c.textAlign = 'center';
      c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,0.55)';
      c.strokeText(f.text, f.x, f.y); c.fillStyle = f.color; c.fillText(f.text, f.x, f.y);
      c.textAlign = 'left';
    }
    c.globalAlpha = 1;
  }
  function drawBees(c, fx, time) {
    for (var i = 0; i < fx.bees.length; i++) {
      var b = fx.bees[i];
      var bx = b.x + Math.sin(time * 0.002 + b.ph) * 26, by = b.y + Math.cos(time * 0.0031 + b.ph) * 14;
      var flap = Math.sin(time * 0.05 + b.ph) * 3;
      c.fillStyle = 'rgba(255,255,255,0.8)';
      c.beginPath(); c.ellipse(bx - 3, by - 5 - flap, 4, 2.5, -0.5, 0, 7); c.fill();
      c.beginPath(); c.ellipse(bx + 3, by - 5 + flap, 4, 2.5, 0.5, 0, 7); c.fill();
      c.fillStyle = '#ffcf3f'; c.beginPath(); c.ellipse(bx, by, 5.5, 4, 0, 0, 7); c.fill();
      c.fillStyle = '#2b2118'; c.fillRect(bx - 1, by - 4, 2, 8);
    }
  }
  function drawWeatherFx(c, st, fx, time) {
    if (st.forecast[0] === 'rain') {
      c.strokeStyle = 'rgba(174,216,255,0.75)'; c.lineWidth = 2;
      for (var i = 0; i < 70; i++) {
        var rx = (hash(i * 3 + 1) * 1000 + time * 0.55) % 900 - 10;
        var ry = (hash(i * 5 + 2) * 700 + time * 0.9) % 640;
        c.beginPath(); c.moveTo(rx, ry); c.lineTo(rx - 4, ry + 16); c.stroke();
      }
    }
    var season = st.day <= 10 ? 'spring' : st.day <= 20 ? 'summer' : 'autumn';
    if (season === 'autumn') {
      for (var j = 0; j < 12; j++) {
        var lx = (hash(j * 7 + 3) * 900 + time * 0.02 * (1 + j % 3)) % 900;
        var ly = (hash(j * 11 + 4) * 500 + time * 0.06 * (1 + j % 2)) % 560 + 60;
        c.save(); c.translate(lx, ly); c.rotate(time * 0.001 + j);
        c.fillStyle = ['#e8862a', '#d9a441', '#c96a2e'][j % 3];
        c.beginPath(); c.ellipse(0, 0, 5, 3, 0, 0, 7); c.fill();
        c.restore();
      }
    } else {
      // ambient pollen drifting
      for (var k = 0; k < 22; k++) {
        var px = (hash(k * 13 + 7) * 880 + time * 0.012 * (1 + k % 3)) % 880;
        var py = 180 + hash(k * 17 + 8) * 380 + Math.sin(time * 0.0009 + k) * 8;
        c.fillStyle = 'rgba(255,244,180,0.7)';
        c.beginPath(); c.arc(px, py, 1.8, 0, 7); c.fill();
      }
    }
  }
  function drawVignette(c) {
    var g = c.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(20,30,10,0.22)');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
  }
  function draw(c, st, fx, time, hoverIdx, tool) {
    drawSky(c, st, time);
    drawGrass(c, st, time);
    drawFence(c);
    drawTree(c, time);
    drawScarecrow(c, st, time);
    for (var b = 0; b < 6; b++) drawBed(c, BEDS[b], b, st, time);
    for (var i = 0; i < 24; i++) drawPlant(c, st.plots[i], st, time, i);
    drawPath(c, time);
    drawWeatherFx(c, st, fx, time);
    drawBees(c, fx, time);
    drawParticles(c, fx, time);
    // hover ring + tool hint
    if (hoverIdx >= 0 && hoverIdx < 24) {
      var p = PLOTS[hoverIdx];
      c.strokeStyle = tool === 'harvest' ? '#ffd94d' : '#ffffff';
      c.lineWidth = 3; c.setLineDash([6, 4]);
      rr(c, p.x - 3, p.y - 3, p.w + 6, p.h + 6, 12); c.stroke();
      c.setLineDash([]);
    }
    drawTopBar(c, st, time);
    drawVignette(c);
  }
  var api = { W: W, H: H, PLOTS: PLOTS, BEDS: BEDS, plotAt: plotAt, draw: draw };
  root.SUNSRENDER = api;
})(typeof window !== 'undefined' ? window : globalThis);
