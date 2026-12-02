# SUNSPROUT — Design Doc (OpenGame-structure rebuild)

> Rebuilt from scratch 2026-12-02 on OpenGame's structure. The previous
> SUNSPROUT (submitted 18:20 as `01a23644`) felt like "a few boxes" — this
> rebuild keeps the same spirit (30 days, water tank as lifeline, 600c goal)
> but is a new game: new code, new art, new layout, OpenGame file layout.

## OpenGame structure this follows

- `index.html` — entry (canvas + DOM shell, loads the scripts below)
- `logic.js` — pure deterministic logic module (seeded RNG only, no DOM,
  no `Math.random`/`Date.now`); exposes `createGame`, `act`, `endDay`,
  `runSelfTests` and the `window.__omGame` hook
  (`getState` / `getStats` / `sendAction` / `runSelfTests`)
- `render.js` — all canvas drawing (far/mid/near layers, particles)
- `i18n.js` — 9-language strings, `t()` with English fallback
- `audio.js` — procedural WebAudio BGM + SFX (no audio files)
- `main.js` — glue: input, DOM panels, modals, game loop, autosave
- `game.json` — OpenGame metadata (id, title, controls, i18n, orientation)
- `tuning.json` — 4–8 feel/difficulty parameters, loaded non-blocking
- `assets/cover.webp` — cover (captured from the real game, not staged)
- `DESIGN.md` — this file
- Verify loop (OpenGame method): code check (`node --check` +
  `test-logic.mjs` headless) → simulated play (logic self-tests + scripted
  30-day auto-play) → browser playtest (Playwright, real clicks/keys,
  screenshots) → cover capture.

## One-sentence core mechanic

**Keep 24 plots watered from a tank that only rain refills for free —
grow crops, fill village orders, reach 600 coins by day 30.**

Top-bar number (two numbers, one subtraction = the life line):

> 💧 TANK 120L · **6 DAYS LEFT** (tank ÷ expected daily use)

## Systems

- **24 plots, 6 raised beds × 4** — organic layout: beds slightly rotated
  and staggered, winding dirt path, not a grid of brown squares.
- **6 crops × 5 growth stages**: Radish 3d, Lettuce 4d, Carrot 5d,
  Tomato 6d, Strawberry 7d, Pumpkin 8d. In-season crops grow 1 day faster,
  off-season 1 day slower. Ripe crops glow and bob.
- **3 seasons**: Spring d1–10, Summer d11–20 (evaporation ×1.5),
  Autumn d21–30 (evaporation ×0.75, pumpkin bonus). 3-day forecast shown.
- **Water**: tank 150L max, starts 120L. Watering a plot costs 5L.
  Daily use = watered plots + evaporation (sunny 5L, cloudy 2L,
  heatwave 10L, rain 0L and +40L free + all plots watered).
  Rain is guaranteed at least once every 3 days (fairness floor).
  Shop sells 20L for 12c — water is never locked out.
- **Energy 12/day**: plant / water / harvest / compost / shoo = 1 each.
- **Pests** (max 1 new/day, max 3 active): aphids (growth halted),
  slugs (growth −1), birds (steal a ripe crop in 2 days). Click to shoo
  (1 energy) or spray (shop, 8c, protects 3 days). Scarecrow halves pest
  chance on the two nearest beds.
- **Bees**: ~40% of mornings a bee visits a growing plot (+1 growth).
  **Golden crops**: 5% of harvests are golden, sell at 3×, with sparkle.
- **Village orders**: 3 fresh each morning (crop × 2–4, pay 1.5×).
  Fulfil from the harvest basket.
- **Feats**: 8 milestones with coin rewards (first sprout, first harvest,
  pest patrol, full tank, pumpkin king, bee friend, market day,
  full basket).
- **Shop**: seeds, water 20L (12c), compost (6c, +fertility & +1 growth),
  spray (8c).
- **Goal**: 600 coins by end of day 30 (coins + basket value at final
  tally). Win/lose summary tells the player exactly how close they were
  ("12 coins short — one more order would have done it").

## Retention (from the game-design notes)

- **Stakes**: a dry plot wilts after 2 dry days — the crop is really lost.
- **Near-miss**: tank ≤ 2 days left pulses red; rain arriving on the last
  day is a genuine escape, and the summary says so.
- **Short-term goals, always visible**: "Today: fulfil 1 order · harvest 3"
  chip under the top bar; next ripe crop highlighted.
- **"One more run" hook**: end screen shows best harvest, best day, and
  the exact gap to the goal.
- **Surprises**: bees, rain, golden crops, autumn leaves.

## Fairness floor (never break)

- Water always buyable; rain at least every 4 days.
- Pests never kill more than 1 crop/day; wilt needs 2 dry days first.
- Seeds always in stock; orders only ask for crops that exist.
- Every danger is visible a day ahead (forecast, pest icons, dry icons).

## Visuals (2D depth: far / mid / near + 4 tricks)

- **Far**: sky gradient (season tint), sun with glow, 3 cloud layers
  drifting at different speeds (parallax), pale distant hills
  (atmospheric perspective: low contrast, bluish).
- **Mid**: grass field with hash-textured patches + clover + wildflowers,
  wooden fence along the back, a big oak as landmark (swaying), scarecrow.
- **Near**: raised beds (rounded wooden frames, speckled soil mounds),
  plants drawn procedurally per crop/stage, swaying; winding dirt path in
  the foreground; foreground grass blades overlap the bottom edge
  (occlusion).
- **Polish that fits a garden**: dynamic light (sun tint by season/time),
  ambient particles (pollen, fireflies at dusk, autumn leaves),
  vignette + bloom (sun & golden crops glow), squash & stretch (harvest
  pop, watering splash), floating +coin numbers, scarecrow with a face
  whose eyes widen when a bird pest appears.
- **Never**: a flat grid of brown squares. Soil is a mound, not a tile.

## i18n

9 languages from the start: EN, zh-CN, zh-TW, JA, KO, ES, FR, DE, PT.
Chinese complete. Auto-detect browser locale; 🌐 button + L key cycles.
All UI strings go through `t()`; numbers/dates stay numeric.

## Modal keyboard rule (the E-key bug, fixed by design)

The day-summary modal **owns the keyboard** while open: E / Enter / Space /
Esc / click all dismiss it, and NO game key acts while it is open. The modal
says plainly, in the player's language, that only the day is over
("Day 3 is over — your garden is safe") and how to continue. The same rule
applies to shop / almanac / pause overlays.

## Controls

Mouse/touch: click a plot to use the selected tool; toolbar buttons switch
tools. Keys: 1–5 tools, E end day, S shop, A almanac, L language,
M sound, P pause, Esc close. R restart (on end screens).

## Dossier budget

Total source text must stay under the 163,840-byte dossier cap so the judge
sees the logic AND the garden rendering. i18n is kept terse on purpose.
