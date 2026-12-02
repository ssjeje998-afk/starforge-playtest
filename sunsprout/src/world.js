// SUNSPROUT — world.js
// The garden itself: plots, crops, water, soil, pests, seasons and the
// day cycle. All rules live here; render.js only draws this state and
// main.js only calls these verbs. No DOM, no audio, no canvas in this file.

import { CONFIG, CROPS, CROP_ORDER, PESTS, SEASONS, WEATHER, START_SEEDS } from './config.js';
import { RNG } from './random.js';

const BED_COUNT = 6;
const PLOTS_PER_BED = 4;
export const PLOT_COUNT = BED_COUNT * PLOTS_PER_BED;

export function seasonFor(day) {
  for (const s of SEASONS) if (day >= s.days[0] && day <= s.days[1]) return s;
  return SEASONS[SEASONS.length - 1];
}

export function weatherName(kind) {
  return WEATHER[kind].name;
}

function newPlot() {
  return {
    crop: null,        // crop id or null
    progress: 0,       // days of growth banked (float)
    moisture: 60,      // 0-100
    fertility: 100,    // 0-100
    dryDays: 0,        // consecutive days at moisture 0
    mature: false,
    matureDays: 0,     // days spent mature (3 -> goes to seed)
    goneToSeed: false, // mature crop left too long: worthless, must clear
    dead: false,       // died of thirst: must clear
    pest: null,        // 'aphid' | 'weed' | 'snail' | null
    pestDays: 0,
    beeBoosted: false,
  };
}

/** Growth stage 0-4: seed, sprout, growing, flowering, mature. */
export function plotStage(plot) {
  if (!plot.crop) return -1;
  const c = CROPS[plot.crop];
  if (plot.mature) return 4;
  return Math.min(4, Math.floor((plot.progress / c.days) * 5));
}

export function createWorld(seed) {
  const rng = new RNG(seed);

  const state = {
    screen: 'title',   // title | playing | gameover
    seed,
    rng,
    day: 1,
    tank: CONFIG.tankStart,
    coins: CONFIG.startCoins,
    earned: 0,         // coins earned from selling (the win goal counts this)
    energy: CONFIG.energyPerDay,
    compost: 1,
    plots: Array.from({ length: PLOT_COUNT }, newPlot),
    seeds: { ...START_SEEDS },
    harvest: {},       // crop id -> count harvested (unsold)
    grown: {},         // crop id -> times grown (almanac)
    squashed: {},      // pest id -> times removed (almanac)
    weather: [],       // weather kind per day (index day-1)
    tool: 'water',     // plant | water | harvest | pull | compost
    selectedSeed: 'radish',
    paused: false,
    almanacOpen: false,
    won: false,
    over: false,
    banner: null,      // { text, sub, t, life }
    floaters: [],      // { x, y, text, color, t, life }
    rainT: 0,          // seconds of rain animation left
    bees: [],          // bee positions for the animation {x,y,tx,ty,t}
    events: [],
    stats: { planted: 0, watered: 0, harvested: 0, sold: 0, daysPlayed: 0 },
    guidanceT: 10,     // seconds the beginner guidance stays on screen
    message: '',       // one-line feedback ("Not enough water!")
    messageT: 0,
    time: 0,           // seconds since the run started (drives animations)
    mouseX: null,      // canvas-space pointer (the watering can follows it)
    mouseY: null,
  };
  for (const id of CROP_ORDER) { state.grown[id] = 0; state.harvest[id] = 0; }
  for (const id of Object.keys(PESTS)) state.squashed[id] = 0;

  // ---- weather: roll the 30-day forecast once, so the calendar can show
  // the next three days honestly. Day 3 is always rain: the first lesson
  // of the game is that rain refills the tank.
  function rollWeather() {
    const kinds = Object.keys(WEATHER);
    const weights = kinds.map((k) => WEATHER[k].weight);
    const out = [];
    for (let d = 1; d <= CONFIG.totalDays; d++) {
      if (d === 3) { out.push('rain'); continue; }
      let total = 0;
      for (const wgt of weights) total += wgt;
      let roll = rng.float() * total;
      let pick = kinds[0];
      for (let i = 0; i < kinds.length; i++) {
        roll -= weights[i];
        if (roll <= 0) { pick = kinds[i]; break; }
      }
      out.push(pick);
    }
    return out;
  }

  state.weather = rollWeather();

  function emit(type, extra) {
    state.events.push({ type, ...(extra || {}) });
  }

  function say(text) {
    state.message = text;
    state.messageT = 2.5;
  }

  function bedOf(plotIdx) {
    return Math.floor(plotIdx / PLOTS_PER_BED);
  }

  function neighbours(plotIdx) {
    const bed = bedOf(plotIdx);
    const inBed = plotIdx % PLOTS_PER_BED;
    const out = [];
    if (inBed > 0) out.push(plotIdx - 1);
    if (inBed < PLOTS_PER_BED - 1) out.push(plotIdx + 1);
    if (bed > 0) out.push(plotIdx - PLOTS_PER_BED);
    if (bed < BED_COUNT - 1) out.push(plotIdx + PLOTS_PER_BED);
    return out;
  }

  function isBeeBoosted(plotIdx) {
    for (const n of neighbours(plotIdx)) {
      const p = state.plots[n];
      if (p.crop === 'sunflower' && p.mature && !p.dead && !p.goneToSeed) return true;
    }
    return false;
  }

  function refreshBeeBoosts() {
    for (let i = 0; i < PLOT_COUNT; i++) state.plots[i].beeBoosted = isBeeBoosted(i);
  }

  /** Litres every planted crop drinks in one day (heatwave doubles it). */
  function dailyWaterUse() {
    let use = 0;
    for (const p of state.plots) {
      if (p.crop && !p.dead && !p.goneToSeed) use += CROPS[p.crop].water;
    }
    if (state.weather[state.day - 1] === 'heatwave') use *= 2;
    return use;
  }

  /** Days the tank lasts at the usual pace: each planted plot is watered
   *  about once every 3 days at 4L a watering. The crops' biological
   *  demand is paid from soil moisture, not straight from the tank. */
  function daysOfWaterLeft() {
    let planted = 0;
    for (const p of state.plots) if (p.crop && !p.dead && !p.goneToSeed) planted += 1;
    if (planted <= 0) return null;
    return Math.floor(state.tank / ((planted * CONFIG.waterCostPerPlot) / 3));
  }

  function seasonMultiplier(cropId) {
    const season = seasonFor(state.day).name.toLowerCase();
    return CROPS[cropId].bonus[season] || 1;
  }

  function sellValue(cropId, plotIdx) {
    let v = CROPS[cropId].value * seasonMultiplier(cropId);
    if (plotIdx !== null && plotIdx !== undefined && state.plots[plotIdx].beeBoosted) v *= 1 + CONFIG.beeBoost;
    return Math.round(v);
  }

  function startRun(newSeed) {
    const fresh = createWorld(newSeed);
    Object.keys(state).forEach((k) => delete state[k]);
    Object.assign(state, fresh.state);
    state.screen = 'playing';
    state.banner = { text: 'SPRING — DAY 1', sub: 'Click a plot, pick a seed, water it.', t: 0, life: 3 };
    emit('start');
  }

  // ---- verbs (each costs energy unless noted) ------------------------------

  function spendEnergy() {
    if (state.energy <= 0) { say('Out of energy — end the day to rest.'); return false; }
    state.energy -= 1;
    return true;
  }

  function plant(plotIdx, cropId) {
    const p = state.plots[plotIdx];
    if (p.crop) { say('Something already grows here.'); return false; }
    if (p.pest === 'weed') { say('Pull the weed first.'); return false; }
    if ((state.seeds[cropId] || 0) <= 0) { say(`No ${CROPS[cropId].name} seeds — buy some in the shop.`); return false; }
    if (!spendEnergy()) return false;
    state.seeds[cropId] -= 1;
    state.plots[plotIdx] = { ...newPlot(), moisture: p.moisture, fertility: p.fertility, crop: cropId, progress: 0 };
    state.stats.planted += 1;
    refreshBeeBoosts();
    emit('plant', { plot: plotIdx, crop: cropId });
    return true;
  }

  function water(plotIdx) {
    const p = state.plots[plotIdx];
    if (state.tank < CONFIG.waterCostPerPlot) { say('The tank is empty — wait for rain or buy water.'); return false; }
    if (!spendEnergy()) return false;
    state.tank -= CONFIG.waterCostPerPlot;
    p.moisture = CONFIG.waterMoisture;
    if (p.dryDays > 0) p.dryDays = 0;
    state.stats.watered += 1;
    emit('water', { plot: plotIdx });
    return true;
  }

  function harvest(plotIdx) {
    const p = state.plots[plotIdx];
    if (!p.crop || !p.mature || p.dead || p.goneToSeed) { say('Nothing ripe to harvest here.'); return false; }
    if (!spendEnergy()) return false;
    const value = sellValue(p.crop, plotIdx);
    state.harvest[p.crop] = (state.harvest[p.crop] || 0) + 1;
    state.grown[p.crop] += 1;
    state.stats.harvested += 1;
    p.fertility = Math.max(0, p.fertility - CONFIG.harvestFertilityCost);
    const cropId = p.crop;
    state.plots[plotIdx] = { ...newPlot(), moisture: p.moisture, fertility: p.fertility };
    refreshBeeBoosts();
    emit('harvest', { plot: plotIdx, crop: cropId, value });
    return true;
  }

  function pull(plotIdx) {
    const p = state.plots[plotIdx];
    if (p.pest === 'weed') {
      if (!spendEnergy()) return false;
      p.pest = null;
      p.pestDays = 0;
      p.fertility = Math.min(100, p.fertility + CONFIG.weedCompostFertility);
      state.squashed.weed += 1;
      emit('pullweed', { plot: plotIdx });
      return true;
    }
    if (!p.crop) { say('Nothing to pull here.'); return false; }
    if (!p.dead && !p.goneToSeed) { say('That crop is still alive — harvest it when ripe.'); return false; }
    if (!spendEnergy()) return false;
    const wasDead = p.dead;
    state.plots[plotIdx] = { ...newPlot(), moisture: p.moisture, fertility: p.fertility };
    refreshBeeBoosts();
    emit('clear', { plot: plotIdx, dead: wasDead });
    return true;
  }

  function removePest(plotIdx) {
    const p = state.plots[plotIdx];
    if (!p.pest || p.pest === 'weed') return false;
    if (!spendEnergy()) return false;
    state.squashed[p.pest] += 1;
    const pest = p.pest;
    p.pest = null;
    p.pestDays = 0;
    emit('squash', { plot: plotIdx, pest });
    return true;
  }

  function applyCompost(plotIdx) {
    const p = state.plots[plotIdx];
    if (state.compost <= 0) { say('No compost — buy a bag in the shop.'); return false; }
    if (!spendEnergy()) return false;
    state.compost -= 1;
    p.fertility = Math.min(100, p.fertility + CONFIG.compostFertility);
    emit('compost', { plot: plotIdx });
    return true;
  }

  function buySeed(cropId) {
    const c = CROPS[cropId];
    if (state.coins < c.price) { say(`Not enough coins for ${c.name} seeds (${c.price}c).`); return false; }
    state.coins -= c.price;
    state.seeds[cropId] = (state.seeds[cropId] || 0) + 1;
    emit('buy', { what: 'seed', crop: cropId });
    return true;
  }

  function buyWater() {
    if (state.coins < CONFIG.waterBuyCost) { say(`Not enough coins for water (${CONFIG.waterBuyCost}c).`); return false; }
    if (state.tank >= CONFIG.tankCapacity) { say('The tank is already full.'); return false; }
    state.coins -= CONFIG.waterBuyCost;
    state.tank = Math.min(CONFIG.tankCapacity, state.tank + CONFIG.waterBuyLitres);
    emit('buy', { what: 'water' });
    return true;
  }

  function buyCompost() {
    if (state.coins < CONFIG.compostCost) { say(`Not enough coins for compost (${CONFIG.compostCost}c).`); return false; }
    state.coins -= CONFIG.compostCost;
    state.compost += 1;
    emit('buy', { what: 'compost' });
    return true;
  }

  function harvestTotalValue() {
    let total = 0;
    for (const id of CROP_ORDER) total += (state.harvest[id] || 0) * sellValue(id, null);
    return total;
  }

  function sellAll() {
    const total = harvestTotalValue();
    if (total <= 0) { say('Nothing harvested to sell yet.'); return false; }
    state.coins += total;
    state.earned += total;
    state.stats.sold += total;
    for (const id of CROP_ORDER) state.harvest[id] = 0;
    emit('sell', { value: total });
    return true;
  }

  // ---- the day cycle ---------------------------------------------------------

  function endDay() {
    if (state.screen !== 'playing' || state.over) return;
    const weather = state.weather[state.day - 1];
    const heatwave = weather === 'heatwave';
    const rain = weather === 'rain';

    if (rain) {
      state.tank = Math.min(CONFIG.tankCapacity, state.tank + CONFIG.rainRefill);
      state.rainT = 2.5;
      for (const p of state.plots) p.moisture = Math.min(100, p.moisture + 60);
    }

    for (let i = 0; i < PLOT_COUNT; i++) {
      const p = state.plots[i];
      if (p.pest === 'weed') p.moisture = Math.max(0, p.moisture - 30);
      if (!p.crop || p.dead || p.goneToSeed) continue;

      // Drink: moisture pays the crop's daily water (doubled in a heatwave).
      const drink = CROPS[p.crop].water * 4 * (heatwave ? 2 : 1);
      p.moisture = Math.max(0, p.moisture - drink);

      if (p.moisture <= 0) {
        p.dryDays += 1;
        if (p.dryDays >= 2) {
          p.dead = true;
          emit('wither', { plot: i, crop: p.crop });
          continue;
        }
      } else {
        p.dryDays = 0;
        if (!p.mature) {
          const fertilityFactor = 0.5 + p.fertility / 200;
          const beeFactor = p.beeBoosted ? 1 + CONFIG.beeBoost : 1;
          p.progress += fertilityFactor * beeFactor;
          if (p.progress >= CROPS[p.crop].days) {
            p.progress = CROPS[p.crop].days;
            p.mature = true;
            p.matureDays = 0;
            emit('mature', { plot: i, crop: p.crop });
          }
        } else {
          p.matureDays += 1;
          if (p.matureDays > CONFIG.matureRotDays) {
            p.goneToSeed = true;
            emit('toseed', { plot: i, crop: p.crop });
          }
        }
      }

      // Pests age: aphids and snails eat their victim after 2 days.
      if (p.pest === 'aphid' && p.mature) {
        p.pestDays += 1;
        if (p.pestDays >= CONFIG.aphidEatDays) {
          const cropId = p.crop;
          state.plots[i] = { ...newPlot(), moisture: p.moisture, fertility: p.fertility };
          emit('eaten', { plot: i, crop: cropId, pest: 'aphid' });
          continue;
        }
      }
      if (p.pest === 'snail' && plotStage(p) === 1) {
        p.pestDays += 1;
        if (p.pestDays >= CONFIG.snailEatDays) {
          const cropId = p.crop;
          state.plots[i] = { ...newPlot(), moisture: p.moisture, fertility: p.fertility };
          emit('eaten', { plot: i, crop: cropId, pest: 'snail' });
          continue;
        }
      }
    }

    // New pests arrive overnight (seeded, so a run replays the same way).
    for (let i = 0; i < PLOT_COUNT; i++) {
      const p = state.plots[i];
      if (p.pest) continue;
      if (p.crop && p.mature && !p.dead && !p.goneToSeed && rng.chance(0.06)) {
        p.pest = 'aphid'; p.pestDays = 0;
      } else if (p.crop && plotStage(p) === 1 && rng.chance(0.05)) {
        p.pest = 'snail'; p.pestDays = 0;
      } else if (!p.crop && rng.chance(0.08)) {
        p.pest = 'weed'; p.pestDays = 0;
      }
    }
    refreshBeeBoosts();

    state.day += 1;
    state.stats.daysPlayed += 1;
    state.energy = CONFIG.energyPerDay;
    emit('dayend', { day: state.day, weather });

    if (state.day > CONFIG.totalDays) {
      state.over = true;
      state.screen = 'gameover';
      state.won = state.earned >= CONFIG.goalCoins;
      emit('gameover', { won: state.won });
      return;
    }
    const season = seasonFor(state.day);
    const wToday = state.weather[state.day - 1];
    state.banner = {
      text: `${season.name.toUpperCase()} — DAY ${state.day}`,
      sub: wToday === 'rain' ? 'Rain! The tank refills +40L and every plot drinks.'
        : wToday === 'heatwave' ? 'Heatwave! Crops drink double water today.'
        : `${weatherName(wToday)} — a good day for the garden.`,
      t: 0, life: 3,
    };
  }

  // ---- per-frame animation ---------------------------------------------------

  function update(dt) {
    state.time += dt;
    if (state.banner) {
      state.banner.t += dt;
      if (state.banner.t > state.banner.life) state.banner = null;
    }
    if (state.messageT > 0) {
      state.messageT -= dt;
      if (state.messageT <= 0) state.message = '';
    }
    if (state.rainT > 0) state.rainT -= dt;
    if (state.guidanceT > 0 && state.screen === 'playing') state.guidanceT -= dt;
    for (const f of state.floaters) f.t += dt;
    state.floaters = state.floaters.filter((f) => f.t < f.life);
    // Bees drift around mature sunflowers.
    if (state.bees.length < 6) {
      for (let i = 0; i < PLOT_COUNT; i++) {
        const p = state.plots[i];
        if (p.crop === 'sunflower' && p.mature && state.rng.chance(0.02)) {
          state.bees.push({ plot: i, t: 0, life: 2.5, phase: state.rng.float() * 6.28 });
        }
      }
    }
    for (const b of state.bees) b.t += dt;
    state.bees = state.bees.filter((b) => b.t < b.life);
  }

  function takeEvents() {
    const out = state.events;
    state.events = [];
    return out;
  }

  return {
    state,
    startRun,
    plant, water, harvest, pull, removePest, applyCompost,
    buySeed, buyWater, buyCompost, sellAll, endDay,
    dailyWaterUse, daysOfWaterLeft, seasonMultiplier, sellValue,
    harvestTotalValue, seasonFor, update, takeEvents, refreshBeeBoosts,
  };
}
