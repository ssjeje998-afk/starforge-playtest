// STARFORGE — random.js
// Seeded RNG so the game is reproducible: the same seed always produces the
// same spawn sequence. Gameplay code must use this, never Math.random().

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class RNG {
  constructor(seed) {
    this.next = mulberry32(seed);
  }

  /** Float in [0, 1). */
  float() {
    return this.next();
  }

  /** Float in [min, max). */
  range(min, max) {
    return min + this.next() * (max - min);
  }

  /** Integer in [min, max] inclusive. */
  int(min, max) {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** Pick one element of an array. */
  pick(array) {
    return array[Math.floor(this.next() * array.length)];
  }

  /** Pick a key from a weighted table: [{ key, weight }, ...]. */
  weighted(entries) {
    let total = 0;
    for (const e of entries) total += e.weight;
    let roll = this.next() * total;
    for (const e of entries) {
      roll -= e.weight;
      if (roll <= 0) return e.key;
    }
    return entries[entries.length - 1].key;
  }

  /** True with probability p (0..1). */
  chance(p) {
    return this.next() < p;
  }
}

/** A fresh seed from the wall clock — used only at game start, never during play. */
export function freshSeed() {
  return (Date.now() ^ 0x9e3779b9) >>> 0;
}
