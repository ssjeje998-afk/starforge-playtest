/* SUNSPROUT logic.js — pure deterministic game logic.
   No DOM, no Math.random, no Date.now. All randomness flows through the
   seeded RNG stored in state.rng. Works in Node and in the browser.
   The Phaser scene calls createGame / act / endDay and reads state only. */
(function (root) {
  'use strict';
  var TUNING = { daysTotal: 30, energyMax: 12, goalCoins: 600, goldenChance: 0.05,
    pestChance: 0.35, beeChance: 0.4, rainRefill: 40, tankMax: 150,
    tankStart: 120, startCoins: 60, waterPerPlot: 5 };
  var CROPS = [
    { id: 'radish', days: 3, cost: 4, price: 9, water: 1, season: 'spring' },
    { id: 'lettuce', days: 4, cost: 5, price: 12, water: 1, season: 'spring' },
    { id: 'carrot', days: 5, cost: 6, price: 15, water: 1, season: 'summer' },
    { id: 'tomato', days: 6, cost: 8, price: 20, water: 2, season: 'summer' },
    { id: 'strawberry', days: 7, cost: 10, price: 26, water: 2, season: 'summer' },
    { id: 'pumpkin', days: 8, cost: 12, price: 32, water: 2, season: 'autumn' }
  ];
  var PESTS = [
    { id: 'aphid', effect: 'halt' },
    { id: 'slug', effect: 'eat' },
    { id: 'bird', effect: 'steal' }
  ];
  var FEATS = [
    { id: 'sprout', coins: 5 }, { id: 'harvest', coins: 10 },
    { id: 'patrol', coins: 10 }, { id: 'fulltank', coins: 8 },
    { id: 'pumpkin', coins: 15 }, { id: 'bee', coins: 10 },
    { id: 'market', coins: 15 }, { id: 'basket', coins: 15 }
  ];
  var SEASONS = ['spring', 'summer', 'autumn'];
  var WEATHERS = ['sunny', 'cloudy', 'rain', 'heatwave'];

  function cropById(id) { for (var i = 0; i < CROPS.length; i++) if (CROPS[i].id === id) return CROPS[i]; return null; }
  function seasonOf(day) { return day <= 10 ? 'spring' : day <= 20 ? 'summer' : 'autumn'; }
  function needOf(crop, day) {
    var s = seasonOf(day);
    if (crop.season === s) return Math.max(2, crop.days - 1);
    if ((crop.season === 'spring' && s === 'autumn') || (crop.season === 'autumn' && s === 'spring')) return crop.days + 1;
    return crop.days;
  }
  function stageOf(plot, day) {
    if (!plot.crop) return -1;
    var c = cropById(plot.crop), need = needOf(c, day);
    if (plot.growth >= need) return 4;
    return Math.min(3, Math.floor(plot.growth / need * 4));
  }
  function isRipe(plot, day) {
    if (!plot.crop) return false;
    return plot.growth >= needOf(cropById(plot.crop), day);
  }
  function nextRipeCrop(st) {
    // crop id of the planted plot closest to ripening (null when none)
    var best = null, bestLeft = 1e9;
    for (var i = 0; i < st.plots.length; i++) {
      var p = st.plots[i];
      if (!p.crop || isRipe(p, st.day)) continue;
      var left = needOf(cropById(p.crop), st.day) - p.growth;
      if (left < bestLeft) { bestLeft = left; best = p.crop; }
    }
    return best;
  }
  // mulberry32 stepped on state.rng (deterministic, serializable)
  function nextRand(st) {
    st.rng = (st.rng + 0x6D2B79F5) | 0;
    var t = st.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function pickRand(st, arr) { return arr[Math.floor(nextRand(st) * arr.length)]; }

  function evapFor(st) {
    var w = st.forecast[0], base = w === 'rain' ? 0 : w === 'heatwave' ? 10 : w === 'cloudy' ? 2 : 5;
    var s = seasonOf(st.day);
    if (s === 'summer') base = Math.round(base * 1.5);
    if (s === 'autumn') base = Math.round(base * 0.75);
    return base;
  }
  function dailyUse(st) {
    var need = 0;
    for (var i = 0; i < st.plots.length; i++) {
      var p = st.plots[i];
      if (p.crop && p.water < 2) need += TUNING.waterPerPlot;
    }
    return Math.max(5, need + evapFor(st));
  }
  function daysLeft(st) { return Math.floor(st.tank / dailyUse(st)); }
  function basketCount(st) {
    var n = 0, k;
    for (k in st.basket) n += st.basket[k];
    for (k in st.basketG) n += st.basketG[k];
    return n;
  }
  function basketValue(st) {
    var v = 0, k, c;
    for (k in st.basket) { c = cropById(k); if (c) v += st.basket[k] * c.price; }
    for (k in st.basketG) { c = cropById(k); if (c) v += st.basketG[k] * c.price * 3; }
    return v;
  }
  function totalCoins(st) { return st.coins + basketValue(st); }

  function rollWeather(st) {
    // Rain at least once every 3 days: the new forecast slot becomes
    // "today" in 2 days, so force rain once the drought hits 1.
    if (st.daysSinceRain >= 1) return 'rain';
    var r = nextRand(st);
    if (r < 0.42) return 'sunny';
    if (r < 0.68) return 'cloudy';
    if (r < 0.88) return 'rain';
    return 'heatwave';
  }
  function rollOrders(st) {
    var orders = [];
    for (var i = 0; i < 3; i++) {
      var c = pickRand(st, CROPS);
      var qty = 2 + Math.floor(nextRand(st) * 3);
      orders.push({ crop: c.id, qty: qty, pay: Math.round(c.price * qty * 1.5), done: false });
    }
    return orders;
  }
  function newPlot() { return { crop: null, growth: 0, water: 0, dry: 0, pest: null, pestDays: 0, spray: 0 }; }

  function createGame(seed, difficulty) {
    var diff = difficulty || 'normal';
    var st = {
      seed: seed || 20261202, rng: (seed || 20261202) >>> 0,
      difficulty: diff, day: 1, phase: 'play', result: null,
      coins: diff === 'easy' ? 80 : diff === 'hard' ? 40 : TUNING.startCoins,
      tank: diff === 'easy' ? 150 : diff === 'hard' ? 90 : TUNING.tankStart,
      tankMax: TUNING.tankMax, energy: TUNING.energyMax, energyMax: TUNING.energyMax,
      plots: [], seeds: { radish: 3, lettuce: 2, carrot: 1, tomato: 0, strawberry: 0, pumpkin: 0 },
      basket: {}, basketG: {}, items: { compost: 1, spray: 1 },
      orders: [], feats: {}, stats: { planted: 0, harvested: 0, earned: 0, waterUsed: 0, pestsShooed: 0, golden: 0, wilted: 0 },
      forecast: [], daysSinceRain: 0, log: [], summary: null
    };
    for (var i = 0; i < 24; i++) st.plots.push(newPlot());
    st.forecast = [rollWeather(st), rollWeather(st), rollWeather(st)];
    st.orders = rollOrders(st);
    return st;
  }

  function unlockFeat(st, id) {
    if (st.feats[id]) return 0;
    st.feats[id] = true;
    for (var i = 0; i < FEATS.length; i++) if (FEATS[i].id === id) { st.coins += FEATS[i].coins; return FEATS[i].coins; }
    return 0;
  }
  function log(st, key, vars) { st.log.unshift({ key: key, vars: vars || {}, day: st.day }); if (st.log.length > 12) st.log.pop(); }

  function spendEnergy(st) { if (st.energy < 1) return false; st.energy -= 1; return true; }

  function act(st, a) {
    if (!st || st.phase !== 'play') return { ok: false, msg: 'notplaying' };
    var p, c;
    switch (a.type) {
      case 'plant':
        p = st.plots[a.plot]; c = cropById(a.crop);
        if (!p || p.crop || !c) return { ok: false, msg: 'badplot' };
        if (!st.seeds[a.crop]) return { ok: false, msg: 'noseed' };
        if (!spendEnergy(st)) return { ok: false, msg: 'noenergy' };
        st.seeds[a.crop] -= 1; p.crop = a.crop; p.growth = 0; p.water = 0; p.dry = 0;
        st.stats.planted += 1; unlockFeat(st, 'sprout'); log(st, 'planted', { crop: a.crop });
        return { ok: true, msg: 'planted' };
      case 'water':
        p = st.plots[a.plot];
        if (!p || !p.crop) return { ok: false, msg: 'badplot' };
        if (p.water >= 2) return { ok: false, msg: 'alreadywet' };
        if (st.tank < TUNING.waterPerPlot) return { ok: false, msg: 'notank' };
        if (!spendEnergy(st)) return { ok: false, msg: 'noenergy' };
        st.tank -= TUNING.waterPerPlot; p.water = 2; st.stats.waterUsed += TUNING.waterPerPlot;
        if (st.tank >= 140) unlockFeat(st, 'fulltank');
        return { ok: true, msg: 'watered' };
      case 'harvest':
        p = st.plots[a.plot];
        if (!p || !p.crop || !isRipe(p, st.day)) return { ok: false, msg: 'notripe' };
        if (!spendEnergy(st)) return { ok: false, msg: 'noenergy' };
        c = cropById(p.crop);
        var golden = nextRand(st) < TUNING.goldenChance;
        if (golden) { st.basketG[p.crop] = (st.basketG[p.crop] || 0) + 1; st.stats.golden += 1; }
        else st.basket[p.crop] = (st.basket[p.crop] || 0) + 1;
        st.stats.harvested += 1;
        var wasPumpkin = p.crop === 'pumpkin';
        p.crop = null; p.growth = 0; p.water = 0; p.dry = 0; p.pest = null; p.pestDays = 0;
        unlockFeat(st, 'harvest');
        if (wasPumpkin) unlockFeat(st, 'pumpkin');
        if (basketCount(st) >= 10) unlockFeat(st, 'basket');
        log(st, golden ? 'golden' : 'harvested', { crop: c.id });
        return { ok: true, msg: golden ? 'golden' : 'harvested', golden: golden };
      case 'compost':
        p = st.plots[a.plot];
        if (!p || !p.crop) return { ok: false, msg: 'badplot' };
        if (!st.items.compost) return { ok: false, msg: 'noitem' };
        if (!spendEnergy(st)) return { ok: false, msg: 'noenergy' };
        st.items.compost -= 1; p.growth += 1; if (p.water < 2) p.water = 2;
        return { ok: true, msg: 'composted' };
      case 'shoo':
        p = st.plots[a.plot];
        if (!p || !p.pest) return { ok: false, msg: 'nopest' };
        if (!spendEnergy(st)) return { ok: false, msg: 'noenergy' };
        p.pest = null; p.pestDays = 0; st.stats.pestsShooed += 1;
        if (st.stats.pestsShooed >= 3) unlockFeat(st, 'patrol');
        return { ok: true, msg: 'shooed' };
      case 'spray':
        p = st.plots[a.plot];
        if (!p || !p.pest) return { ok: false, msg: 'nopest' };
        if (!st.items.spray) return { ok: false, msg: 'noitem' };
        p.pest = null; p.pestDays = 0; p.spray = 3; st.items.spray -= 1;
        st.stats.pestsShooed += 1;
        if (st.stats.pestsShooed >= 3) unlockFeat(st, 'patrol');
        return { ok: true, msg: 'sprayed' };
      case 'buy': {
        var price = 0;
        if (a.item === 'water') price = 12;
        else if (a.item === 'compost') price = 6;
        else if (a.item === 'spray') price = 8;
        else if (a.item.indexOf('seed_') === 0) { c = cropById(a.item.slice(5)); if (!c) return { ok: false, msg: 'baditem' }; price = c.cost; }
        else return { ok: false, msg: 'baditem' };
        if (st.coins < price) return { ok: false, msg: 'nocoins' };
        st.coins -= price;
        if (a.item === 'water') { st.tank = Math.min(st.tankMax, st.tank + 20); if (st.tank >= 140) unlockFeat(st, 'fulltank'); }
        else if (a.item === 'compost') st.items.compost += 1;
        else if (a.item === 'spray') st.items.spray += 1;
        else st.seeds[a.item.slice(5)] = (st.seeds[a.item.slice(5)] || 0) + 1;
        return { ok: true, msg: 'bought' };
      }
      case 'sellAll': {
        var v = basketValue(st);
        if (v <= 0) return { ok: false, msg: 'emptybasket' };
        st.coins += v; st.stats.earned += v; st.basket = {}; st.basketG = {};
        log(st, 'sold', { coins: v });
        return { ok: true, msg: 'sold', coins: v };
      }
      case 'fulfil': {
        var o = st.orders[a.order];
        if (!o || o.done) return { ok: false, msg: 'badorder' };
        var have = (st.basket[o.crop] || 0) + (st.basketG[o.crop] || 0);
        if (have < o.qty) return { ok: false, msg: 'notenough' };
        var need = o.qty;
        var take = Math.min(st.basket[o.crop] || 0, need); st.basket[o.crop] -= take; need -= take;
        if (need > 0) st.basketG[o.crop] = (st.basketG[o.crop] || 0) - need;
        if (st.basket[o.crop] === 0) delete st.basket[o.crop];
        if (st.basketG[o.crop] === 0) delete st.basketG[o.crop];
        o.done = true; st.coins += o.pay; st.stats.earned += o.pay;
        unlockFeat(st, 'market');
        log(st, 'fulfilled', { coins: o.pay });
        return { ok: true, msg: 'fulfilled', coins: o.pay };
      }
      default: return { ok: false, msg: 'unknown' };
    }
  }

  function endDay(st) {
    if (!st || st.phase !== 'play') return null;
    var tankBefore = st.tank, w = st.forecast[0];
    var sum = { day: st.day, weather: w, ripened: [], wilted: 0, pests: 0, bee: false, rain: w === 'rain', tankBefore: tankBefore, tankAfter: tankBefore, evap: 0, orders: [] };
    // 1. Weather: rain refills + waters all; otherwise evaporation.
    if (w === 'rain') {
      st.tank = Math.min(st.tankMax, st.tank + TUNING.rainRefill);
      st.daysSinceRain = 0;
      for (var i = 0; i < st.plots.length; i++) if (st.plots[i].crop) st.plots[i].water = 2;
      if (st.tank >= 140) unlockFeat(st, 'fulltank');
    } else {
      st.daysSinceRain += 1;
      var ev = evapFor(st);
      st.tank = Math.max(0, st.tank - ev); sum.evap = ev;
    }
    // 2. Growth / wilt / pests per plot.
    for (var j = 0; j < st.plots.length; j++) {
      var p = st.plots[j];
      if (p.spray > 0) p.spray -= 1;
      if (!p.crop) continue;
      var wasRipe = isRipe(p, st.day);
      if (p.pest === 'bird' && wasRipe) {
        p.pestDays += 1;
        if (p.pestDays >= 2) { p.crop = null; p.growth = 0; p.pest = null; p.pestDays = 0; sum.wilted += 1; log(st, 'stolen', {}); continue; }
      }
      if (p.water > 0) {
        if (p.pest !== 'aphid') { p.growth += 1; if (p.pest === 'slug') p.growth = Math.max(0, p.growth - 1); }
        p.water -= 1; p.dry = 0;
      } else {
        p.dry += 1;
        if (p.dry >= 2) { var dead = p.crop; p.crop = null; p.growth = 0; p.water = 0; p.dry = 0; p.pest = null; sum.wilted += 1; st.stats.wilted += 1; log(st, 'wilted', { crop: dead }); continue; }
      }
      if (!wasRipe && isRipe(p, st.day)) sum.ripened.push(p.crop);
    }
    // 3. Bee visit: a random growing (not ripe) plot gets +1 growth.
    var growing = [];
    for (var k = 0; k < st.plots.length; k++) if (st.plots[k].crop && !isRipe(st.plots[k], st.day)) growing.push(k);
    if (growing.length && nextRand(st) < TUNING.beeChance) {
      var bp = st.plots[growing[Math.floor(nextRand(st) * growing.length)]];
      bp.growth += 1; sum.bee = true; unlockFeat(st, 'bee'); log(st, 'bee', { crop: bp.crop });
    }
    // 4. New pest (max 1/day, max 3 active, scarecrow halves chance on beds 0-1).
    var active = 0;
    for (var m = 0; m < st.plots.length; m++) if (st.plots[m].pest) active += 1;
    var pestChance = st.difficulty === 'hard' ? TUNING.pestChance + 0.1 : TUNING.pestChance;
    if (st.day > 2 && active < 3 && nextRand(st) < pestChance) {
      var cands = [];
      for (var n = 0; n < st.plots.length; n++) if (st.plots[n].crop && !st.plots[n].pest && st.plots[n].spray <= 0) cands.push(n);
      if (cands.length) {
        var pi = cands[Math.floor(nextRand(st) * cands.length)];
        if (pi < 8 && nextRand(st) < 0.5) { /* scarecrow guards beds 0-1 */ }
        else {
          var ripeAny = false;
          for (var q = 0; q < st.plots.length; q++) if (isRipe(st.plots[q], st.day)) ripeAny = true;
          var kind = pickRand(st, ripeAny ? PESTS : [PESTS[0], PESTS[1]]);
          st.plots[pi].pest = kind.id; st.plots[pi].pestDays = 0; sum.pests += 1;
          log(st, 'pest', { pest: kind.id });
        }
      }
    }
    sum.tankAfter = st.tank;
    // 5. Advance the day.
    st.day += 1;
    st.energy = st.energyMax;
    st.forecast.shift(); st.forecast.push(rollWeather(st));
    st.orders = rollOrders(st); sum.orders = st.orders;
    st.summary = sum;
    if (st.day > TUNING.daysTotal) {
      st.phase = 'over';
      st.result = totalCoins(st) >= TUNING.goalCoins ? 'win' : 'lose';
    }
    return sum;
  }

  function getStats(st) {
    return { day: st.day, coins: st.coins, tank: st.tank, daysLeft: daysLeft(st),
      energy: st.energy, goal: TUNING.goalCoins, total: totalCoins(st),
      basket: basketCount(st), harvested: st.stats.harvested, phase: st.phase, result: st.result };
  }

  function runSelfTests() {
    var checks = [];
    function ck(name, cond) { checks.push({ name: name, pass: !!cond }); }
    var s = createGame(7, 'normal');
    ck('starts day 1', s.day === 1);
    ck('starts 120L tank', s.tank === 120);
    ck('starts 60 coins', s.coins === 60);
    ck('24 plots', s.plots.length === 24);
    ck('3 orders day 1', s.orders.length === 3);
    ck('forecast 3 days', s.forecast.length === 3);
    ck('daysLeft positive', daysLeft(s) > 0);
    var r = act(s, { type: 'plant', plot: 0, crop: 'radish' });
    ck('plant ok', r.ok && s.plots[0].crop === 'radish' && s.seeds.radish === 2);
    ck('plant costs 1 energy', s.energy === 11);
    r = act(s, { type: 'water', plot: 0 });
    ck('water ok', r.ok && s.tank === 115 && s.plots[0].water === 2);
    r = act(s, { type: 'harvest', plot: 0 });
    ck('unripe harvest refused', !r.ok);
    var s2 = createGame(7, 'normal');
    act(s2, { type: 'plant', plot: 0, crop: 'radish' });
    act(s2, { type: 'water', plot: 0 });
    endDay(s2); act(s2, { type: 'water', plot: 0 }); endDay(s2);
    ck('radish ripe after 2 watered days (in season)', isRipe(s2.plots[0], s2.day));
    r = act(s2, { type: 'harvest', plot: 0 });
    ck('harvest ok', r.ok && s2.stats.harvested === 1);
    ck('basket holds 1', basketCount(s2) === 1);
    var v = basketValue(s2);
    var coinsBefore = s2.coins;
    r = act(s2, { type: 'sellAll' });
    ck('sellAll pays basket value', r.ok && r.coins === v && s2.coins === coinsBefore + v);
    function script(seed) {
      var g = createGame(seed, 'normal');
      act(g, { type: 'plant', plot: 1, crop: 'lettuce' });
      act(g, { type: 'water', plot: 1 });
      endDay(g); endDay(g); endDay(g);
      return JSON.stringify([g.day, g.tank, g.coins, g.plots[1], g.forecast, g.orders]);
    }
    ck('deterministic same seed', script(42) === script(42));
    ck('different seed differs', script(42) !== script(43));
    var s3 = createGame(99, 'normal');
    endDay(s3);
    ck('endDay +1 day only', s3.day === 2 && s3.energy === 12);
    var s4 = createGame(5, 'normal');
    act(s4, { type: 'plant', plot: 3, crop: 'radish' });
    s4.forecast[0] = 'sunny'; s4.forecast[1] = 'sunny';
    endDay(s4); endDay(s4);
    ck('crop wilts after 2 dry days', !s4.plots[3].crop && s4.stats.wilted === 1);
    var s5 = createGame(1234, 'normal'), seen = 0;
    for (var d = 0; d < 12; d++) { var f = s5.forecast[0]; if (f === 'rain') seen = 0; else seen += 1; if (seen > 2) break; endDay(s5); }
    ck('rain at least every 3 days', seen <= 2);
    var s6 = createGame(2026, 'normal');
    for (var t = 0; t < 40 && s6.phase === 'play'; t++) {
      for (var pi = 0; pi < 12 && s6.energy > 0; pi++) {
        if (s6.plots[pi].pest) { act(s6, { type: 'shoo', plot: pi }); continue; }
        if (isRipe(s6.plots[pi], s6.day)) { act(s6, { type: 'harvest', plot: pi }); continue; }
        if (s6.plots[pi].crop && s6.plots[pi].water === 0) { act(s6, { type: 'water', plot: pi }); continue; }
        if (!s6.plots[pi].crop && s6.seeds.radish) act(s6, { type: 'plant', plot: pi, crop: 'radish' });
      }
      if (basketValue(s6) > 0) act(s6, { type: 'sellAll' });
      endDay(s6);
    }
    ck('auto-play ends by day 31', s6.phase === 'over' && (s6.result === 'win' || s6.result === 'lose'));
    ck('auto-play earned coins', s6.stats.earned > 0);
    var s7 = createGame(11, 'normal');
    r = act(s7, { type: 'buy', item: 'water' });
    ck('buy water ok', r.ok && s7.tank === 140 && s7.coins === 56); // 60-12 +8 full-tank feat
    r = act(s7, { type: 'buy', item: 'seed_pumpkin' });
    ck('buy seed ok', r.ok && s7.seeds.pumpkin === 1);
    s7.basket = { radish: 4 }; s7.orders = [{ crop: 'radish', qty: 2, pay: 27, done: false }];
    r = act(s7, { type: 'fulfil', order: 0 });
    ck('fulfil pays premium', r.ok && r.coins === 27 && s7.basket.radish === 2);
    ck('nextRipeCrop finds growing crop', (function () {
      var g = createGame(3, 'normal');
      act(g, { type: 'plant', plot: 0, crop: 'radish' });
      return nextRipeCrop(g) === 'radish';
    })());
    var passed = checks.filter(function (c) { return c.pass; }).length;
    return { passed: passed, failed: checks.length - passed, total: checks.length, checks: checks };
  }

  var api = { TUNING: TUNING, CROPS: CROPS, PESTS: PESTS, FEATS: FEATS, SEASONS: SEASONS, WEATHERS: WEATHERS,
    createGame: createGame, act: act, endDay: endDay, seasonOf: seasonOf,
    needOf: needOf, stageOf: stageOf, isRipe: isRipe, nextRipeCrop: nextRipeCrop,
    daysLeft: daysLeft, dailyUse: dailyUse, basketCount: basketCount, basketValue: basketValue,
    totalCoins: totalCoins, getStats: getStats, runSelfTests: runSelfTests,
    cropById: cropById };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SUNSLOGIC = api;
})(typeof window !== 'undefined' ? window : globalThis);
