// STARFORGE — sprites.js
// Pixel-art sprite loading. Every file lives under game/sprites/ (local PNGs,
// part of the game, so the game stays offline with zero network requests).
// Images load asynchronously; render.js draws a sprite only once it is fully
// loaded and falls back to the procedural shape otherwise, so a missing or
// slow file can never break the game.

const FILES = {
  ship: 'sprites/ship.png',
  flame1: 'sprites/flame1.png',
  flame2: 'sprites/flame2.png',
  red: 'sprites/meteor-red.png',
  blue: 'sprites/meteor-blue.png',
  gold: 'sprites/meteor-gold.png',
  gray: 'sprites/meteor-gray.png',
  green: 'sprites/meteor-green.png',
  purple: 'sprites/meteor-purple.png',
  boss: 'sprites/boss.png',
  shield: 'sprites/powerup-shield.png',
  magnet: 'sprites/powerup-magnet.png',
  slow: 'sprites/powerup-slow.png',
  double: 'sprites/powerup-double.png',
  life: 'sprites/powerup-life.png',
};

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
