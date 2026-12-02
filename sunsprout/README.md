# SUNSPROUT — OpenGame-structure rebuild (playtest copy)

Rebuilt from scratch 2026-12-02 on OpenGame's structure. The previous
SUNSPROUT felt like "a few boxes" — this is a new game: new code, new art,
new layout, same spirit (30 days, water tank as lifeline, 600c goal).

**Play it here:** https://ssjeje998-afk.github.io/starforge-playtest/sunsprout/

## How it plays

Rain is rare — your tank is the garden's lifeline. Grow 6 crops across
30 days and 3 seasons on 24 plots, keep them watered, fill village orders
and reach **600 coins** before Autumn ends. Watch the top bar:
**💧 TANK 120L · 6 DAYS LEFT**.

- 6 crops × 5 growth stages (Radish, Lettuce, Carrot, Tomato, Strawberry, Pumpkin)
- Water tank: watering costs 5L; rain refills +40L free; shop sells 20L
- 3-day weather forecast; heatwaves dry the garden out
- Pests (aphids, slugs, birds) — shoo them or spray; the scarecrow guards the near beds
- Bees help crops grow; 5% of harvests are golden (3× value)
- Village orders pay 1.5×; 8 gardener feats pay coins
- 9 languages (🌐 button or L key); procedural music + sound (M to mute)

## Controls

Click a plot to use the selected tool · 1–5 tools · E end day ·
S shop · A almanac · L language · M sound · P pause · Esc close.

The day-summary modal owns the keyboard: E / Enter / Space / Esc / click
all dismiss it, and no game key acts while it is open.

## Files (OpenGame layout)

- `index.html` — entry · `logic.js` — pure deterministic logic (+ self-tests)
- `render.js` — canvas garden (far/mid/near layers) · `i18n.js` — 9 languages
- `audio.js` — procedural WebAudio · `main.js` — input, panels, modals
- `game.json` — metadata · `tuning.json` — feel parameters
- `DESIGN.md` — design doc · `assets/cover.webp` — cover
- `test-logic.mjs` — headless checks · `shoot.py` — Playwright verification

## Status

Playtest copy only — **not** the submission. The submitted SUNSPROUT lives at
https://github.com/ssjeje998-afk/sunsprout-garden (submission `01a23644`,
2026-12-02 18:20). Do not modify it. Hard deadline Dec 3, 06:00 Beijing.
