// SUNSPROUT — sprites.js
// Pixel-art sprite loading. Every file lives under game/sprites/ (local PNGs,
// part of the game, so the game stays offline with zero network requests).
// Images load asynchronously; render.js draws a sprite only once it is fully
// loaded and falls back to the procedural shape otherwise, so a missing or
// slow file can never break the game.

import { CROP_ORDER } from './config.js';

const FILES = {
  can: 'sprites/can.png',
  scarecrow: 'sprites/scarecrow.png',
  sun: 'sprites/sun.png',
  aphid: 'sprites/aphid.png',
  weed: 'sprites/weed.png',
  snail: 'sprites/snail.png',
  bee: 'sprites/bee.png',
};

for (const crop of CROP_ORDER) {
  for (let stage = 0; stage < 5; stage++) {
    FILES[`${crop}-${stage}`] = `sprites/${crop}-${stage}.png`;
  }
}

export const sprites = {};
for (const key of Object.keys(FILES)) sprites[key] = null;

/** True once the image has finished loading successfully. */
export function spriteReady(img) {
  return !!img && img.complete && img.naturalWidth > 0;
}

/** Start loading every sprite. Resolves when all have settled (loaded or
 * failed); never rejects, so the game always starts. */
export function loadSprites() {
  const jobs = Object.entries(FILES).map(([key, src]) => new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { sprites[key] = img; resolve(); };
    img.onerror = () => { sprites[key] = null; resolve(); };
    img.src = src;
  }));
  return Promise.all(jobs);
}
