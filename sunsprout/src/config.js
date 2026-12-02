// SUNSPROUT — config.js
// Every number the garden runs on: crops, seasons, weather, the tank,
// the shop and the win goal. world.js reads this; nothing else hard-codes
// a crop stat, so tuning the game means editing this file only.

export const CONFIG = {
  canvasW: 960,
  canvasH: 640,
  tankCapacity: 150,      // litres the tank tower holds
  tankStart: 100,         // litres at the start of spring
  rainRefill: 40,         // litres a rainy day adds to the tank
  waterBuyLitres: 10,     // litres bought per shop purchase
  waterBuyCost: 5,        // coins per 10L of bought water
  waterCostPerPlot: 4,    // litres the can takes from the tank per plot watered
  waterMoisture: 100,     // moisture a watering sets a plot to
  energyPerDay: 12,       // actions per day
  compostCost: 4,         // coins per bag of compost
  compostFertility: 40,   // fertility a bag of compost restores
  weedCompostFertility: 15, // fertility from composting a pulled weed
  harvestFertilityCost: 25, // fertility a harvest takes from its plot
  goalCoins: 600,         // coins to earn by the end of Autumn (day 30)
  startCoins: 80,
  seasonDays: 10,         // days per season: Spring 1-10, Summer 11-20, Autumn 21-30
  totalDays: 30,
  matureRotDays: 3,       // days a mature crop can wait before it goes to seed
  aphidEatDays: 2,        // days an aphid gets before it eats its crop
  snailEatDays: 2,        // days a snail gets before it eats its sprout
  beeBoost: 0.25,         // growth and value boost a mature sunflower gives neighbours
};

/** The six crops. days = days to mature, water = litres the crop drinks
 *  per day, price = seed cost, value = base sale price, bonus = season
 *  multiplier (season name -> multiplier). */
export const CROPS = {
  radish: {
    name: 'Radish', days: 2, water: 6, price: 2, value: 8,
    bonus: { spring: 1.5 }, color: '#e5484d', dark: '#a32e33',
    leaf: '#3fae5a', desc: 'Fast and thirsty-light. Loves spring.',
  },
  lettuce: {
    name: 'Lettuce', days: 3, water: 8, price: 3, value: 12,
    bonus: {}, color: '#7ed957', dark: '#4c9a3f',
    leaf: '#5cbf3f', desc: 'Steady leafy earner, no fuss.',
  },
  carrot: {
    name: 'Carrot', days: 4, water: 10, price: 4, value: 18,
    bonus: { autumn: 1.5 }, color: '#ff8c2e', dark: '#c85f0e',
    leaf: '#3fae5a', desc: 'Sweetens as autumn comes.',
  },
  tomato: {
    name: 'Tomato', days: 5, water: 14, price: 6, value: 30,
    bonus: { summer: 2 }, color: '#ff3b30', dark: '#b81f18',
    leaf: '#2f9e44', desc: 'Summer star — doubles in the heat.',
  },
  sunflower: {
    name: 'Sunflower', days: 6, water: 12, price: 5, value: 28,
    bonus: {}, color: '#ffd23c', dark: '#d9a400',
    leaf: '#3fae5a', desc: 'Attracts bees: neighbours grow +25% faster and sell +25%.',
  },
  pumpkin: {
    name: 'Pumpkin', days: 7, water: 20, price: 9, value: 55,
    bonus: { autumn: 2 }, color: '#ff7a1a', dark: '#c85a00',
    leaf: '#2f7d32', desc: 'The big autumn prize. Drinks like a horse.',
  },
};

export const CROP_ORDER = ['radish', 'lettuce', 'carrot', 'tomato', 'sunflower', 'pumpkin'];

/** The three pests, each with its counter method (shown in the almanac). */
export const PESTS = {
  aphid: {
    name: 'Aphids', color: '#7a5c2e',
    effect: 'Cluster on mature crops and eat one in 2 days.',
    counter: 'Click the aphids to squash them.',
  },
  weed: {
    name: 'Weeds', color: '#4c9a3f',
    effect: 'Sprout on empty plots and steal 30 moisture a day.',
    counter: 'Pull them with the pull tool — then compost them for +15 fertility.',
  },
  snail: {
    name: 'Snails', color: '#8a7a5c',
    effect: 'Chew on sprouts and eat one in 2 days.',
    counter: 'Click the snail to flick it away.',
  },
};

export const PEST_ORDER = ['aphid', 'weed', 'snail'];

export const SEASONS = [
  { name: 'Spring', days: [1, 10], color: '#7ed957', sky: '#aee7ff' },
  { name: 'Summer', days: [11, 20], color: '#ffd23c', sky: '#8fd8ff' },
  { name: 'Autumn', days: [21, 30], color: '#ff8c2e', sky: '#ffd9a8' },
];

/** Weather kinds and their daily weights for the forecast roll. */
export const WEATHER = {
  sunny: { name: 'Sunny', icon: '☀', color: '#ffb03c', weight: 45 },
  cloudy: { name: 'Cloudy', icon: '☁', color: '#9aa3ad', weight: 25 },
  rain: { name: 'Rain', icon: '☂', color: '#2e9bff', weight: 20 },
  heatwave: { name: 'Heatwave', icon: '♨', color: '#ff4d2e', weight: 10 },
};

/** Starting seed inventory. */
export const START_SEEDS = { radish: 4, lettuce: 3, carrot: 3, tomato: 2, sunflower: 2, pumpkin: 2 };
