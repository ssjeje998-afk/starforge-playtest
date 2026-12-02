/* SUNSPROUT main.js — glue: input, DOM panels, modals, game loop, autosave.
   Modal keyboard rule: while any modal is open, ONLY E/Enter/Space/Esc/click
   dismiss it — no game key acts underneath. */
(function () {
  'use strict';
  var L = window.SUNSLOGIC, I = window.SUNSI18N, R = window.SUNSRENDER, A = window.SUNSAUDIO;
  var canvas, ctx;
  var S = null, tool = 'water', seedSel = 'radish', modal = 'title', paused = false;
  var hoverIdx = -1, difficulty = 'normal';
  var fx = { particles: [], floats: [], bees: [{ x: 300, y: 300, ph: 0, tx: 300, ty: 300 }, { x: 600, y: 350, ph: 2, tx: 600, ty: 350 }] };
  var frames = 0, fps = 0, lastFpsT = 0;
  var $ = function (id) { return document.getElementById(id); };

  function save() { try { localStorage.setItem('sunsprout-save-v2', JSON.stringify(S)); } catch (e) {} }
  function load() { try { var s = localStorage.getItem('sunsprout-save-v2'); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function clearSave() { try { localStorage.removeItem('sunsprout-save-v2'); } catch (e) {} }

  function toast(msgKey, vars, ms) {
    var el = $('toast');
    el.textContent = I.t(msgKey, vars);
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('show'); }, ms || 2600);
  }
  function burst(x, y, kind, n) {
    for (var i = 0; i < (n || 10); i++) {
      var a = Math.random() * 6.283, sp = 0.6 + Math.random() * 2.2;
      fx.particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, life: 40 + Math.random() * 20, max: 60,
        size: 2 + Math.random() * 3, color: kind === 'water' ? '#5db9ff' : kind === 'coin' ? '#ffd94d' : kind === 'gold' ? '#ffd94d' : '#7ed957', kind: kind === 'gold' ? 'spark' : kind === 'coin' ? 'coin' : 'dot' });
    }
  }
  function floatText(x, y, text, color, size) {
    fx.floats.push({ x: x, y: y, text: text, color: color || '#fff', size: size || 18, life: 70, max: 70 });
  }
  function tickFx() {
    for (var i = fx.particles.length - 1; i >= 0; i--) {
      var p = fx.particles[i];
      p.x += p.vx; p.y += p.vy; p.vy += 0.06; p.life -= 1;
      if (p.life <= 0) fx.particles.splice(i, 1);
    }
    for (var j = fx.floats.length - 1; j >= 0; j--) {
      var f = fx.floats[j]; f.y -= 0.7; f.life -= 1;
      if (f.life <= 0) fx.floats.splice(j, 1);
    }
    for (var b = 0; b < fx.bees.length; b++) {
      var bee = fx.bees[b];
      var dx = bee.tx - bee.x, dy = bee.ty - bee.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d < 8) { bee.tx = 120 + Math.random() * 640; bee.ty = 220 + Math.random() * 300; }
      else { bee.x += dx / d * 1.4; bee.y += dy / d * 1.4; }
    }
  }

  function featNames() {
    return { sprout: '🌱', harvest: '🧺', patrol: '🛡', fulltank: '💧', pumpkin: '🎃', bee: '🐝', market: '📋', basket: '🧺' };
  }
  function featLabel(id) {
    return { sprout: 'First Sprout', harvest: 'First Harvest', patrol: 'Pest Patrol', fulltank: 'Full Tank', pumpkin: 'Pumpkin King', bee: 'Bee Friend', market: 'Market Day', basket: 'Full Basket' }[id] || id;
  }
  function afterAct(res, plotIdx, vars) {
    if (!res) return;
    if (res.ok) {
      var p = plotIdx >= 0 ? R.PLOTS[plotIdx] : null;
      if (res.msg === 'planted' && p) { burst(p.cx, p.cy, 'leaf', 8); A.sfx('plant'); }
      if (res.msg === 'watered' && p) { burst(p.cx, p.cy, 'water', 12); A.sfx('water'); }
      if ((res.msg === 'harvested' || res.msg === 'golden') && p) {
        burst(p.cx, p.cy, res.msg === 'golden' ? 'gold' : 'leaf', 14);
        if (res.msg === 'golden') { burst(p.cx, p.cy, 'gold', 10); A.sfx('golden'); floatText(p.cx, p.cy - 30, '✨ 3×', '#ffd94d', 22); }
        else A.sfx('harvest');
      }
      if (res.msg === 'composted') A.sfx('plant');
      if (res.msg === 'shooed' || res.msg === 'sprayed') A.sfx('click');
      if (res.msg === 'sold') { A.sfx('coin'); floatText(440, 300, '+' + res.coins + ' 🪙', '#ffd94d', 24); }
      if (res.msg === 'fulfilled') { A.sfx('coin'); floatText(440, 300, '+' + res.coins + ' 🪙', '#ffd94d', 24); }
      if (res.msg === 'bought') A.sfx('coin');
      var before = afterAct._feats || {};
      for (var id in S.feats) if (!before[id]) {
        var fc = 0;
        L.FEATS.forEach(function (f) { if (f.id === id) fc = f.coins; });
        toast('newFeat', { f: featLabel(id), n: fc }, 3200); A.sfx('feat');
      }
      afterAct._feats = Object.assign({}, S.feats);
      if (res.coins !== undefined) vars = Object.assign({}, vars, { n: res.coins });
      if (res.msg && res.msg !== 'bought') toast('m_' + res.msg, vars || {}, 2200);
      save();
    } else if (res.msg && res.msg !== 'notplaying' && res.msg !== 'unknown') {
      toast('m_' + res.msg, vars || {}, 2200);
      if (res.msg === 'noenergy') A.sfx('pest');
    }
    refreshUI();
  }
  function useTool(plotIdx) {
    if (!S || S.phase !== 'play' || modal || paused) return;
    var p = S.plots[plotIdx];
    var cropName = p.crop ? I.cropName(p.crop) : (tool === 'plant' ? I.cropName(seedSel) : '');
    var vars = { crop: cropName, n: 0 };
    if (tool === 'plant') { afterAct(L.act(S, { type: 'plant', plot: plotIdx, crop: seedSel }), plotIdx, vars); return; }
    if (tool === 'water') { afterAct(L.act(S, { type: 'water', plot: plotIdx }), plotIdx, vars); return; }
    if (tool === 'harvest') { afterAct(L.act(S, { type: 'harvest', plot: plotIdx }), plotIdx, vars); return; }
    if (tool === 'compost') { afterAct(L.act(S, { type: 'compost', plot: plotIdx }), plotIdx, vars); return; }
    if (tool === 'shoo') { afterAct(L.act(S, { type: 'shoo', plot: plotIdx }), plotIdx, vars); return; }
  }
  function endDayFlow() {
    if (!S || S.phase !== 'play' || modal || paused) return;
    var sum = L.endDay(S);
    if (!sum) return;
    if (sum.rain) { A.sfx('rain'); toast('m_rain', {}, 3000); }
    if (sum.bee) A.sfx('bee');
    if (sum.wilted) A.sfx('wilt');
    if (sum.pests) A.sfx('pest');
    save();
    refreshUI();
    showSummary(sum);
  }
  function showSummary(sum) {
    modal = 'summary';
    var day = sum.day, next = S.day;
    var html = '<div class="modalCard"><h2>' + I.t('sumTitle', { n: day }) + '</h2>' +
      '<p class="dim">' + I.t('sumDayOver') + '</p>' +
      '<div class="sumLines">' +
      '<div>' + I.t('sumWeather', { w: I.weatherName(sum.weather) }) + '</div>' +
      (sum.ripened.length ? '<div>' + I.t('sumRipe', { n: sum.ripened.length }) + '</div>' : '') +
      (sum.wilted ? '<div>' + I.t('sumWilted', { n: sum.wilted }) + '</div>' : '') +
      (sum.pests ? '<div>' + I.t('sumPests', { n: sum.pests }) + '</div>' : '') +
      (sum.bee ? '<div>' + I.t('sumBee') + '</div>' : '') +
      '<div>' + I.t('sumTank', { a: sum.tankBefore, b: sum.tankAfter }) + '</div>' +
      (sum.rain ? '<div>🌧 ' + I.t('sumRainSaved') + '</div>' : '') +
      '<div>' + I.t('sumOrders') + '</div></div>' +
      '<button class="bigBtn" id="sumGo">' + (S.phase === 'over' ? '▶ ' + I.t('cont') : I.t('sumGo', { n: Math.min(next, 30) })) + '</button>' +
      '<p class="dim small">' + I.t('sumHint') + '</p></div>';
    $('modalRoot').innerHTML = '<div class="scrim">' + html + '</div>';
    $('sumGo').addEventListener('click', dismissSummary);
    $('sumGo').focus();
  }
  function dismissSummary() {
    if (modal !== 'summary') return;
    modal = null;
    $('modalRoot').innerHTML = '';
    A.sfx('click');
    if (S.phase === 'over') showGameOver();
    refreshUI();
  }
  function showGameOver() {
    modal = 'over';
    var total = L.totalCoins(S), win = S.result === 'win';
    var best = null;
    try { best = JSON.parse(localStorage.getItem('sunsprout-best-v2') || 'null'); } catch (e) {}
    var cur = { h: S.stats.harvested, g: S.stats.golden, d: Math.min(S.day, 30), c: total };
    if (!best || cur.c > best.c) { try { localStorage.setItem('sunsprout-best-v2', JSON.stringify(cur)); } catch (e) {} best = cur; }
    var html = '<div class="modalCard"><h2>' + I.t(win ? 'winTitle' : 'loseTitle') + '</h2>' +
      '<p>' + I.t(win ? 'winBody' : 'loseBody', { n: total, m: Math.max(0, 600 - total) }) + '</p>' +
      '<p class="dim">' + I.t('bestLine', { h: best.h, g: best.g, d: best.d }) + '</p>' +
      '<button class="bigBtn" id="againBtn">' + I.t('playAgain') + '</button></div>';
    $('modalRoot').innerHTML = '<div class="scrim">' + html + '</div>';
    $('againBtn').addEventListener('click', function () { newGame(difficulty); });
    if (win) A.sfx('win');
  }
  function showShop() {
    modal = 'shop';
    var rows = '';
    L.CROPS.forEach(function (c) {
      rows += '<div class="shopRow"><span>🌱 ' + I.cropName(c.id) + ' <b class="dim">×' + (S.seeds[c.id] || 0) + '</b></span><button data-buy="seed_' + c.id + '">' + I.t('cost', { n: c.cost }) + '</button></div>';
    });
    rows += '<div class="shopRow"><span>💧 ' + I.t('water20') + '</span><button data-buy="water">' + I.t('cost', { n: 12 }) + '</button></div>' +
      '<div class="shopRow"><span>🌿 ' + I.t('compost') + ' <b class="dim">×' + S.items.compost + '</b></span><button data-buy="compost">' + I.t('cost', { n: 6 }) + '</button></div>' +
      '<div class="shopRow"><span>🧴 ' + I.t('spray') + ' <b class="dim">×' + S.items.spray + '</b></span><button data-buy="spray">' + I.t('cost', { n: 8 }) + '</button></div>';
    $('modalRoot').innerHTML = '<div class="scrim"><div class="modalCard"><h2>🛒 ' + I.t('shop') + ' · 🪙 ' + S.coins + '</h2>' + rows +
      '<button class="bigBtn" id="shopClose">' + I.t('close') + '</button></div></div>';
    $('shopClose').addEventListener('click', closeModal);
    Array.prototype.forEach.call(document.querySelectorAll('[data-buy]'), function (b) {
      b.addEventListener('click', function () {
        var r = L.act(S, { type: 'buy', item: b.getAttribute('data-buy') });
        afterAct(r, -1);
        if (r.ok) showShop();
      });
    });
  }
  function showAlmanac() {
    modal = 'almanac';
    var crops = L.CROPS.map(function (c) {
      var s = c.season === 'spring' ? '🌸' : c.season === 'summer' ? '☀️' : '🍂';
      return '<div class="almRow"><b>' + I.cropName(c.id) + '</b> <span class="dim">' + c.days + 'd · ' + s + ' ' + I.seasonName(c.season) + ' · ' + c.price + 'c</span></div>';
    }).join('');
    var pests = L.PESTS.map(function (p) {
      return '<div class="almRow"><b>' + I.pestName(p.id) + '</b><div class="dim">' + I.t('tip_' + p.id) + '</div></div>';
    }).join('');
    $('modalRoot').innerHTML = '<div class="scrim"><div class="modalCard"><h2>📖 ' + I.t('almanac') + '</h2>' +
      '<h3>' + I.t('almCrops') + '</h3>' + crops + '<h3>' + I.t('almPests') + '</h3>' + pests +
      '<button class="bigBtn" id="almClose">' + I.t('close') + '</button></div></div>';
    $('almClose').addEventListener('click', closeModal);
  }
  function showPause() {
    modal = 'pause';
    $('modalRoot').innerHTML = '<div class="scrim"><div class="modalCard"><h2>' + I.t('paused') + '</h2><p class="dim">' + I.t('pauseHint') + '</p>' +
      '<button class="bigBtn" id="pauseGo">' + I.t('cont') + '</button></div></div>';
    $('pauseGo').addEventListener('click', closeModal);
  }
  function closeModal() {
    if (!modal || modal === 'summary' || modal === 'over' || modal === 'title') return;
    modal = null; $('modalRoot').innerHTML = ''; A.sfx('click'); refreshUI();
  }
  function openModal(kind) {
    if (modal || !S || S.phase !== 'play') return;
    if (kind === 'shop') showShop();
    else if (kind === 'almanac') showAlmanac();
    else if (kind === 'pause') showPause();
  }
  function setTool(t) {
    tool = t;
    Array.prototype.forEach.call(document.querySelectorAll('[data-tool]'), function (b) {
      b.classList.toggle('active', b.getAttribute('data-tool') === t);
    });
    $('seedPick').style.display = t === 'plant' ? 'inline-block' : 'none';
    refreshUI();
  }
  function refreshUI() {
    if (!S) return;
    // sidebar: forecast
    var fc = S.forecast.map(function (w, i) {
      var icon = w === 'rain' ? '🌧' : w === 'heatwave' ? '🔥' : w === 'cloudy' ? '☁️' : '☀️';
      return '<div class="fcDay"><div class="fcIcon">' + icon + '</div><div>' + I.weatherName(w) + '</div><div class="dim small">' + (i === 0 ? I.t('today') : I.t('day') + ' ' + Math.min(S.day + i, 30)) + '</div></div>';
    }).join('');
    $('forecastBody').innerHTML = fc;
    // today chip: orders left + ripe count
    var ripe = 0, thirsty = 0;
    S.plots.forEach(function (p) { if (p.crop && L.isRipe(p, S.day)) ripe += 1; if (p.crop && p.water === 0) thirsty += 1; });
    var ordersLeft = S.orders.filter(function (o) { return !o.done; }).length;
    var chip = '🎯 ' + ordersLeft + ' ' + I.t('orders') + ' · ' + ripe + ' ' + I.t('ripe');
    if (thirsty) chip += ' · 💧 ' + thirsty + ' ' + I.t('thirsty');
    $('todayChip').textContent = chip;
    // orders
    var oh = S.orders.map(function (o, i) {
      var have = (S.basket[o.crop] || 0) + (S.basketG[o.crop] || 0);
      var btn = o.done ? '<span class="done">' + I.t('orderDone') + '</span>' :
        '<button data-order="' + i + '" ' + (have >= o.qty ? '' : 'disabled') + '>' + I.t('fulfil') + '</button>';
      return '<div class="ordRow"><span>' + I.cropName(o.crop) + ' ×' + o.qty + ' <b class="dim">(' + have + ')</b> → 🪙' + o.pay + '</span>' + btn + '</div>';
    }).join('');
    $('ordersBody').innerHTML = oh || ('<div class="dim">' + I.t('noOrders') + '</div>');
    Array.prototype.forEach.call(document.querySelectorAll('[data-order]'), function (b) {
      b.addEventListener('click', function () { afterAct(L.act(S, { type: 'fulfil', order: +b.getAttribute('data-order') }), -1); });
    });
    // feats
    var fh = L.FEATS.map(function (f) {
      var got = !!S.feats[f.id];
      return '<div class="featRow' + (got ? ' got' : '') + '"><span>' + (got ? '🏆' : I.t('featLocked')) + ' ' + featLabel(f.id) + '</span><b>+' + f.coins + 'c</b></div>';
    }).join('');
    $('featsBody').innerHTML = fh;
    // inventory
    var seeds = L.CROPS.map(function (c) { return '<span class="pill">🌱 ' + I.cropName(c.id) + ' ×' + (S.seeds[c.id] || 0) + '</span>'; }).join(' ');
    var bk = [];
    for (var k in S.basket) if (S.basket[k]) bk.push(I.cropName(k) + ' ×' + S.basket[k]);
    for (var g in S.basketG) if (S.basketG[g]) bk.push('✨' + I.cropName(g) + ' ×' + S.basketG[g]);
    $('invBody').innerHTML = '<div class="lbl">' + I.t('seeds') + '</div><div>' + seeds + '</div>' +
      '<div class="lbl">' + I.t('basket') + ' · ' + L.basketValue(S) + 'c</div><div>' + (bk.join(' · ') || '—') + '</div>' +
      '<button id="sellBtn" class="bigBtn small">' + I.t('sellAll') + '</button>';
    $('sellBtn').addEventListener('click', function () { afterAct(L.act(S, { type: 'sellAll' }), -1); });
    // toolbar labels
    $('endDayBtn').textContent = I.t('endDay');
    $('shopBtn').textContent = '🛒 ' + I.t('shop');
    $('almBtn').textContent = '📖 ' + I.t('almanac');
    $('langBtn').textContent = I.t('lang') + ' · ' + I.LANG_NAMES[I.getLang()];
    $('sndBtn').textContent = I.t('sound') + ' ' + (A.isMuted() ? '🔇' : '🔊');
    var tools = { plant: 'tPlant', water: 'tWater', harvest: 'tHarvest', compost: 'tCompost', shoo: 'tShoo' };
    Object.keys(tools).forEach(function (k) {
      var b = document.querySelector('[data-tool="' + k + '"]');
      if (b) b.textContent = (k === 'plant' ? '🌱 ' : k === 'water' ? '💧 ' : k === 'harvest' ? '🧺 ' : k === 'compost' ? '🌿 ' : '🐛 ') + I.t(tools[k]);
    });
    // seed picker options
    var sel = $('seedPick');
    var cur = sel.value;
    sel.innerHTML = L.CROPS.map(function (c) {
      return '<option value="' + c.id + '"' + (seedSel === c.id ? ' selected' : '') + '>' + I.cropName(c.id) + ' ×' + (S.seeds[c.id] || 0) + ' · ' + c.cost + 'c</option>';
    }).join('');
    if (cur && sel.value !== cur) sel.value = cur;
  }
  function applyLanguage() {
    document.documentElement.lang = I.getLang();
    $('titleText').textContent = I.t('title');
    $('tagText').textContent = I.t('tag');
    $('howText').textContent = I.t('how');
    $('diffLabel').textContent = I.t('diff');
    $('startBtn').textContent = I.t('start');
    var saved = load();
    $('contBtn').style.display = saved && saved.phase === 'play' ? 'inline-block' : 'none';
    $('contBtn').textContent = I.t('cont');
    document.querySelectorAll('#diffSel option').forEach(function (o) { o.textContent = I.t(o.value); });
    var season = S.day <= 10 ? 'spring' : S.day <= 20 ? 'summer' : 'autumn';
    $('fcTitle').textContent = '🌦 ' + I.t('forecast') + ' · ' + I.seasonName(season);
    $('ordTitle').textContent = '📋 ' + I.t('orders');
    $('featTitle').textContent = '🏆 ' + I.t('feats');
    $('invTitle').textContent = '🎒 ' + I.t('seeds') + ' / ' + I.t('basket');
    if (S) refreshUI();
    if (modal === 'summary' && S && S.summary) showSummary(S.summary);
  }
  function newGame(diff, seed) {
    difficulty = diff || difficulty;
    S = L.createGame(seed || ((Date.now() % 100000) | 0) + 1, difficulty);
    afterAct._feats = {};
    modal = null; paused = false;
    $('modalRoot').innerHTML = ''; $('titleOverlay').style.display = 'none';
    clearSave(); save();
    setTool('water');
    refreshUI();
  }
  function loop(now) {
    requestAnimationFrame(loop);
    if (!S) return;
    frames += 1;
    if (now - lastFpsT >= 1000) { fps = frames; frames = 0; lastFpsT = now; }
    tickFx();
    R.draw(ctx, S, fx, now, hoverIdx, tool);
  }
  function bind() {
    canvas = $('game'); ctx = canvas.getContext('2d');
    canvas.addEventListener('mousemove', function (e) {
      var r = canvas.getBoundingClientRect();
      hoverIdx = R.plotAt((e.clientX - r.left) * R.W / r.width, (e.clientY - r.top) * R.H / r.height);
    });
    canvas.addEventListener('mouseleave', function () { hoverIdx = -1; });
    canvas.addEventListener('click', function (e) {
      A.unlock();
      if (modal || paused || !S || S.phase !== 'play') return;
      var r = canvas.getBoundingClientRect();
      var idx = R.plotAt((e.clientX - r.left) * R.W / r.width, (e.clientY - r.top) * R.H / r.height);
      if (idx >= 0) useTool(idx);
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-tool]'), function (b) {
      b.addEventListener('click', function () { A.unlock(); setTool(b.getAttribute('data-tool')); A.sfx('click'); });
    });
    $('seedPick').addEventListener('change', function (e) { seedSel = e.target.value; });
    $('endDayBtn').addEventListener('click', function () { A.unlock(); endDayFlow(); });
    $('shopBtn').addEventListener('click', function () { A.unlock(); openModal('shop'); });
    $('almBtn').addEventListener('click', function () { A.unlock(); openModal('almanac'); });
    $('langBtn').addEventListener('click', function () { I.nextLang(); applyLanguage(); toast('lang', {}, 1200); });
    $('sndBtn').addEventListener('click', function () { A.setMuted(!A.isMuted()); refreshUI(); });
    $('startBtn').addEventListener('click', function () { A.unlock(); newGame($('diffSel').value); });
    $('contBtn').addEventListener('click', function () {
      A.unlock();
      var saved = load();
      if (saved && saved.phase === 'play') {
        S = saved; difficulty = S.difficulty || 'normal';
        afterAct._feats = Object.assign({}, S.feats);
        modal = null; $('modalRoot').innerHTML = ''; $('titleOverlay').style.display = 'none';
        setTool('water'); refreshUI();
      }
    });
    $('titleLangBtn').addEventListener('click', function () { I.nextLang(); applyLanguage(); });
    document.addEventListener('keydown', function (e) {
      if (modal) {
        // modal owns the keyboard: only dismiss keys work, nothing else
        if (e.code === 'KeyE' || e.code === 'Enter' || e.code === 'Space' || e.code === 'Escape') {
          e.preventDefault();
          if (modal === 'summary') dismissSummary();
          else if (modal === 'over') { if (e.code === 'KeyR' || e.code === 'Enter') newGame(difficulty); }
          else if (modal === 'title') { /* ignore */ }
          else closeModal();
        }
        return;
      }
      if (!S) return;
      if (e.code === 'KeyE') { endDayFlow(); }
      else if (e.code === 'KeyS') { openModal('shop'); }
      else if (e.code === 'KeyA') { openModal('almanac'); }
      else if (e.code === 'KeyL') { I.nextLang(); applyLanguage(); }
      else if (e.code === 'KeyM') { A.setMuted(!A.isMuted()); refreshUI(); }
      else if (e.code === 'KeyP' || e.code === 'Escape') { openModal('pause'); }
      else if (e.code === 'Digit1') setTool('plant');
      else if (e.code === 'Digit2') setTool('water');
      else if (e.code === 'Digit3') setTool('harvest');
      else if (e.code === 'Digit4') setTool('compost');
      else if (e.code === 'Digit5') setTool('shoo');
      else if (e.code === 'KeyR' && S.phase === 'over') { newGame(difficulty); }
    });
  }
  function boot() {
    I.loadSavedLang();
    bind();
    // preview state behind the title screen (a living garden, not boxes)
    S = L.createGame(20261202, 'normal');
    L.act(S, { type: 'plant', plot: 0, crop: 'radish' }); L.act(S, { type: 'plant', plot: 1, crop: 'lettuce' });
    L.act(S, { type: 'plant', plot: 4, crop: 'carrot' }); L.act(S, { type: 'plant', plot: 5, crop: 'tomato' });
    L.act(S, { type: 'plant', plot: 8, crop: 'strawberry' }); L.act(S, { type: 'plant', plot: 9, crop: 'pumpkin' });
    S.plots[0].growth = 2; S.plots[1].growth = 3; S.plots[4].growth = 4; S.plots[5].growth = 5;
    S.plots[8].growth = 6; S.plots[9].growth = 7;
    S.plots[0].water = 2; S.plots[1].water = 2; S.plots[4].water = 2; S.plots[5].water = 1; S.plots[8].water = 2; S.plots[9].water = 2;
    setTool('water');
    applyLanguage();
    refreshUI();
    requestAnimationFrame(loop);
    // OpenGame hook
    window.__omGame = {
      getState: function () { return { selfId: 'player-1', players: { 'player-1': { connected: true, x: 0, y: 0, z: 0 } }, phase: S ? S.phase : 'title', result: S ? S.result : null }; },
      getStats: function () { return { fps: fps, drawCalls: 1, triangles: 0, entities: S ? S.plots.filter(function (p) { return p.crop; }).length : 0, tick: S ? S.day : 0 }; },
      sendAction: function (a) {
        if (!S) return { ok: false };
        if (a === 'endDay') { endDayFlow(); return { ok: true }; }
        if (a && a.type) { var r = L.act(S, a); afterAct(r, a.plot >= 0 ? a.plot : -1); return r; }
        return { ok: false };
      },
      runSelfTests: function () { return L.runSelfTests(); }
    };
    window.__sunsprout = {
      state: function () { return S; },
      summaryOpen: function () { return modal === 'summary'; },
      modal: function () { return modal; },
      lang: function () { return I.getLang(); },
      setLang: function (l) { I.setLang(l); applyLanguage(); return I.getLang(); },
      newGame: function (d) { newGame(d || 'normal', 7); return S; },
      version: 'rebuild-1'
    };
  }
  document.addEventListener('DOMContentLoaded', boot);
})();
