// SUNSPROUT — shots.js
// Screenshot staging helper. Exposes window.__shots so a screenshot run can
// put the game into a deterministic, photogenic state. Every scene is built
// by playing the real game verbs (plant / water / endDay) with a fixed seed —
// nothing here draws a fake garden or edits pixels, so the screenshots are
// real renders of the game's own code in a real played state.
//
// `hooks` are the DOM-overlay callbacks main.js provides (show/hide the
// title, game-over and almanac panels); shots.js never touches the DOM
// directly.

import { CROP_ORDER } from './config.js';

/** Play three real days: plant a mixed garden on day 1, water and plant
 *  more on day 2, and land on day 3 — the guaranteed rain day — with
 *  radishes ripe, lettuce sprouting and pumpkins still growing. */
function playThreeDays(api) {
  const w = api.state;
  api.startRun(20261202);
  // Day 1: plant one bed per crop, then water the three thirstiest
  // (pumpkin drinks 80 moisture a day — it dies unwatered).
  const day1 = [
    [0, 'radish'], [1, 'radish'], [4, 'lettuce'], [5, 'lettuce'],
    [8, 'carrot'], [9, 'carrot'], [12, 'tomato'], [16, 'sunflower'],
    [20, 'pumpkin'],
  ];
  for (const [plot, crop] of day1) api.plant(plot, crop);
  for (const plot of [20, 12]) api.water(plot);
  api.endDay();
  // Day 2: water the beds that are running dry, plant the second row.
  for (const plot of [0, 1, 4, 5, 8, 9]) api.water(plot);
  const day2 = [
    [2, 'radish'], [3, 'lettuce'],
  ];
  for (const [plot, crop] of day2) api.plant(plot, crop);
  api.endDay();
  // Day 3 is rain: the tank refills and every plot drinks.
  w.tool = 'water';
  w.mouseX = 300;
  w.mouseY = 200;
  return w;
}

export function installShots(api, hooks) {
  const w = api.state;

  const shots = {
    /** The title screen over a quiet garden. */
    title() {
      hooks.showTitle();
      w.screen = 'title';
      return 'title';
    },

    /** The cover: a real three-day garden — ripe radishes, sprouting
     *  lettuce, growing pumpkins — watering can in hand, inventories and
     *  the season calendar on screen, rain falling on day 3. */
    garden() {
      hooks.hideOverlays();
      playThreeDays(api);
      return 'garden';
    },

    /** The almanac open over the same real garden, with grown counts. */
    almanac() {
      shots.garden();
      hooks.showAlmanac();
      return 'almanac';
    },

    /** A rain-day harvest: the first radishes come in while the tank
     *  refills, a bee works a sunflower. */
    harvest() {
      hooks.hideOverlays();
      playThreeDays(api);
      api.harvest(0);
      api.harvest(1);
      api.sellAll();
      w.tool = 'harvest';
      w.banner = { text: 'RAIN! +40L IN THE TANK', sub: 'Every plot drank — the radishes came in ripe.', t: 0, life: 4 };
      return 'harvest';
    },

    /** Names of every staged scene, for screenshot scripts. */
    list() {
      return ['title', 'garden', 'almanac', 'harvest'];
    },
  };

  window.__shots = shots;
  return shots;
}

export { CROP_ORDER };
