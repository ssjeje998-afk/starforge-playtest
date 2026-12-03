// sprites.js — procedural textures made at boot (particles, glow, clouds)
// plus a drawn-from-code fallback car, used only if a PNG asset fails to
// load. The real car art is the PIL-drawn PNGs under game/assets/.
export function makeProceduralTextures(scene) {
  const g = scene.make.graphics({ x: 0, y: 0, add: false });

  // Soft round particle dot.
  g.clear();
  g.fillStyle(0xffffff, 1);
  g.fillCircle(16, 16, 14);
  g.fillStyle(0xffffff, 0.6);
  g.fillCircle(16, 16, 8);
  g.generateTexture('dot', 32, 32);

  // Nitro flame: teardrop of warm colour.
  g.clear();
  g.fillStyle(0xffdd55, 1);
  g.fillCircle(16, 20, 10);
  g.fillStyle(0xff7711, 1);
  g.fillCircle(16, 22, 6);
  g.generateTexture('flame', 32, 32);

  // Cloud puff: three overlapping soft circles.
  g.clear();
  g.fillStyle(0xffffff, 0.85);
  g.fillCircle(40, 36, 22);
  g.fillCircle(66, 28, 26);
  g.fillCircle(92, 38, 20);
  g.generateTexture('cloud', 128, 64);

  // Fallback car (code-drawn): used only if a PNG is missing.
  const colors = { 'car-player': 0xff7a1a, 'car-teal': 0x18b8a6, 'car-violet': 0x8b5cf6, 'car-lime': 0x84cc16, 'car-magenta': 0xec4899 };
  for (const [key, color] of Object.entries(colors)) {
    if (scene.textures.exists(key)) continue;
    g.clear();
    g.fillStyle(0x111111, 1);
    g.fillRect(10, 2, 14, 8);
    g.fillRect(10, 38, 14, 8);
    g.fillRect(62, 0, 14, 8);
    g.fillRect(62, 40, 14, 8);
    g.fillStyle(color, 1);
    g.fillRoundedRect(26, 12, 40, 24, 8);
    g.fillTriangle(66, 16, 88, 24, 66, 32);
    g.fillStyle(0xffffff, 1);
    g.fillRect(26, 22, 40, 4);
    g.fillStyle(0x141c28, 1);
    g.fillEllipse(38, 16, 14, 16);
    g.fillStyle(0x000000, 1);
    g.fillRect(10, 4, 8, 40);
    g.generateTexture(key, 96, 48);
  }
  g.destroy();
}
