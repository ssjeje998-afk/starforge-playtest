// SUNSPROUT — orders.js (optimisation round, 2026-12-02)
// The village order board: every morning the village posts three orders —
// a crop, a quantity, and a premium payout (1.5x the season sale price).
// Fulfil an order straight from the harvest basket and the coins land at
// once. Orders are rolled from a fresh seeded RNG, so a run replays the
// same way and the world's own RNG sequence is never disturbed.

import { CROPS, CROP_ORDER } from './config.js';
import { RNG } from './random.js';
import { seasonFor } from './world.js';

export const ORDER_COUNT = 3;
export const ORDER_PREMIUM = 1.5;

/** Roll the day's orders: three different crops, quantities 2-4. */
export function rollOrdersForDay(day, seed) {
  const rng = new RNG(((seed >>> 0) ^ Math.imul(day + 1, 2654435761)) >>> 0);
  const pool = CROP_ORDER.slice();
  const season = seasonFor(day).name.toLowerCase();
  const picked = [];
  while (picked.length < ORDER_COUNT && pool.length > 0) {
    const at = Math.floor(rng.float() * pool.length);
    picked.push(pool.splice(at, 1)[0]);
  }
  return picked.map((crop) => {
    const qty = rng.int(2, 4);
    const mult = CROPS[crop].bonus[season] || 1;
    const payout = Math.round(qty * CROPS[crop].value * mult * ORDER_PREMIUM);
    return { crop, qty, payout, done: false };
  });
}

/** Attach a fresh board to a world state (called when a run starts). */
export function initOrders(w) {
  w.orders = rollOrdersForDay(w.day, w.seed);
  w.ordersDone = 0;
  w.ordersEarned = 0;
}

/** Post a new board for the day that just began. */
export function refreshOrdersForDay(w) {
  w.orders = rollOrdersForDay(w.day, w.seed);
}

/** True when the harvest basket holds enough of the crop to fill the order. */
export function canFulfilOrder(w, order) {
  if (!order || order.done) return false;
  return (w.harvest[order.crop] || 0) >= order.qty;
}

/** Fill order `index` from the basket. Returns the coins paid, or 0. */
export function fulfilOrder(w, index) {
  const order = (w.orders || [])[index];
  if (!order || !canFulfilOrder(w, order)) return 0;
  w.harvest[order.crop] -= order.qty;
  w.coins += order.payout;
  w.earned += order.payout;
  order.done = true;
  w.ordersDone = (w.ordersDone || 0) + 1;
  w.ordersEarned = (w.ordersEarned || 0) + order.payout;
  return order.payout;
}
