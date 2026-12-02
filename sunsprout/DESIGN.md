# SUNSPROUT — Phaser Rebuild: Design

## 1. Experience formula

**One sentence:** Keep 24 plots watered from a tank that only rain refills for
free — grow crops, fill village orders, reach 600 coins by day 30.

**Fantasy:** You are the village gardener. The sky is big, the tank is small,
and the rain comes when it wants to. Every morning you look at one number —
**days of water left** — and decide what lives and what waits.

**Feel:** A slow, warm morning in a real garden, with a quiet ticking clock.
Plants sway, bees drift, clouds slide by. Harvests pop with sparkles and
floating coin numbers. Rain is a small celebration. A bird on a ripe tomato
is a small emergency. The game never shouts; the tank number does the
shouting for it.

**What makes it a game, not a spreadsheet:** the tank lifeline (a visible
number that falls every day), the 3-day forecast (you can see the rain coming
— or not), pests that demand attention today, and orders that pay 1.5× for
the right crop at the right time. Every day is a small bet.

## 2. Loop and rules

**Core loop (one day):** look at the forecast and the tank number → plant /
water / harvest / compost / shoo (each costs 1 energy, 12 per day) → sell the
basket or fulfil village orders → end the day → overnight: weather, growth,
wilt, pests, bees → repeat.

**The lifeline:** watering a plot costs 5L. The top bar shows
`💧 <tank>L · <N> days left` where N = tank ÷ expected daily use (watering
all dry plots + evaporation). At ≤2 days the number turns red and pulses.
Rain (+40L, waters every plot) is the only free refill; it is guaranteed at
least once every 3 days. Water is always buyable in the shop (20L = 12c), so
there is always a way out — the fairness floor.

**Crops (6, 5 growth stages):** Radish 3d / 4c / 9c (spring), Lettuce 4d / 5c /
12c (spring), Carrot 5d / 6c / 15c (summer), Tomato 6d / 8c / 20c (summer),
Strawberry 7d / 10c / 26c (summer), Pumpkin 8d / 12c / 32c (autumn). In-season
grows 1 day faster, off-season 1 day slower. A watered plot grows 1/day;
water lasts 2 days. Two dry days wilts a crop.

**Seasons:** Spring d1–10, Summer d11–20, Autumn d21–30. Summer evaporation
×1.5, Autumn ×0.75. Weather: sunny / cloudy / rain / heatwave (10L evap).

**Pests (max 1 new/day, max 3 active):** aphid halts growth, slug eats growth,
bird steals a ripe crop in 2 days. Shoo costs 1 energy; the scarecrow halves
pest chance on beds 0–1, and its eyes widen when a bird is near. Spray (shop,
8c) is used automatically by the shoo tool when owned: shoo + 3 days of
protection on that plot.

**Shop:** seeds, water, compost (6c, +1 growth and waters the plot), spray.
**Village orders:** 3/day, crop ×2–4, pay 1.5× the sell price.
**Feats (8):** First Sprout 5c, First Harvest 10c, Pest Patrol 10c, Full Tank
8c, Pumpkin King 15c, Bee Friend 10c, Market Day 15c, Full Basket 15c.
**Surprises:** bees (~40% of mornings, +1 growth to a random growing plot);
golden crops (5% of harvests, sell for 3×).

**Start:** 60 coins, radish ×3, lettuce ×2, carrot ×1, compost ×1, spray ×1.
Difficulties: easy (tank 150, coins 80), normal (120, 60), hard (90, 40,
pest chance +0.1).

## 3. Ending and ramp

**Length:** 30 days, about 12–20 minutes a run. **Win:** 600 coins by the end
of day 30 (coins + basket value). **Lose:** anything less — the settlement
screen shows the shortfall and a big "one more run" button.

**Ramp:** the garden fills up, so daily water demand grows; summer heatwave
evaporation bites hardest in the middle; autumn crops are slow and valuable.
The player starts with 6 seeds and must learn to buy seeds, keep the tank
above the red line, and save crops for orders. A focused policy reaches
673–765 coins across 5 seeds (verified headless) — the goal is challenging
but reachable, and a careless run lands around 160–230.

**Retention hooks:** the tank number (a visible short-term goal every day),
"next ripe" in the sidebar, orders that expire at dawn, the 30-day season
calendar strip with a today marker, feats, golden crops, and the settlement
screen's best-run line.

## 4. Art direction

A real garden, not a grid of boxes. Sky gradient (season-tinted), sun with a
pulsing bloom, three layers of drifting clouds (parallax), pale distant hills
(atmospheric perspective), a wooden fence, a landmark oak, a scarecrow with a
face, textured grass with speckles and wildflowers, raised wooden beds with
speckled furrowed soil (wet soil is visibly darker), a winding dirt path, and
foreground grass blades that occlude the beds' feet. Ambient pollen drifts;
rain falls when it rains; bees wander.

Plants are drawn per crop and stage (sprout → leaves → buds → fruit), sway
with a slow sine tween, and ripe crops glow and bob. Harvest bursts into
star particles and a floating "+1 crop" number; watering sprays droplets;
coins sparkle gold. The scarecrow's eyes widen near a bird pest. Ripe plots
are visible at a glance from across the room.

**All art is procedural:** `this.make.graphics()` + `generateTexture` — no
external images, no network, no fonts beyond system-ui. Kenney Tiny Town
tiles were used as style reference only; every sprite here is drawn in code.

## 5. Input and presentation

**Pointer:** click a plot with the active tool. The tool icon (watering can,
sprout, basket, leaf, net) follows the cursor over the garden; the hovered
plot gets a white ring.

**Tools (toolbar, keys 1–5):** Plant (seed picker row appears above the
toolbar), Water, Harvest, Compost, Shoo. **E** ends the day. **S** shop,
**A** almanac, **L** cycles 9 languages, **M** mutes, **P** / **Esc** pauses.

**The End Day modal owns the keyboard:** while it is open, no game key acts.
E / Enter / Space / Esc / click all dismiss it, and it says plainly in the
player's language that only the day is over ("Your garden is safe — only the
day is over, not the game"). The summary lists weather, ripened, wilted,
pests, bee, and tank before → after.

**HUD (top bar):** day + season, coins, tank + days left (the lifeline),
energy, goal progress bar (coins / 600), language and sound buttons.
**Sidebar:** today's chip (weather + ripe count + next ripe crop), 3-day
forecast + 30-day season calendar, village orders with fulfil buttons,
feats, seeds / items / basket with sell-all.

**i18n:** 9 languages from the start — EN, zh-CN, zh-TW, JA, KO, ES, FR, DE,
PT. Chinese complete. Auto-detect from the browser locale; 🌐 button + L key
to cycle. Every string (including feat names) is translated.

**Audio:** procedural WebAudio — a soft pentatonic pluck loop with a bass
pad, plus crisp SFX (plant, water, harvest, coin, golden, pest, rain, bee,
feat, wilt, win). No audio files. M toggles; starts on the first gesture.

**Persistence:** autosave to localStorage (`sunsprout-save-v2`), best run to
`sunsprout-best-v2`, language to `sunsprout-lang-v2`. Continue button on the
title screen when a save exists. `?seed=` replays a deterministic run.

## 6. Verification

- **Headless logic:** `node -e "require('./logic.js').runSelfTests()"` —
  26 checks (plant/water/harvest, ripening, wilt, rain guarantee, sell,
  orders, determinism, end-of-game).
- **i18n parity:** all 9 languages carry the same 124 keys; interpolation
  variables match English in every language.
- **Browser:** `python3 verify_sunsprout.py` — local HTTP server + headless
  Chromium (Playwright, cached build 1248): title → start → real plant and
  water clicks (energy 12→11, tank 120→115) → E opens the summary → a second
  E dismisses it without ending another day → L cycles to zh-CN → shop and
  almanac open → scripted days reach the game-over screen → play again
  resets. Requires **0 console errors, 0 page errors, 0 failed requests,
  0 off-origin requests**. Screenshots: title, gameplay, modal, zh-CN,
  game over.
- **Balance:** focused auto-play wins 5/5 seeds (673–765 coins); a careless
  policy lands ~160–230. The 600 goal is reachable, not free.
- **Dossier:** source total ~121 KB (logic 20 KB + i18n 39 KB + audio 4 KB +
  main 57 KB + index 1 KB), under the 163,840-byte cap. `vendor/phaser.min.js`
  is a `*.min.js` under `vendor/`, so the dossier lists it as vendored and
  never shows it as source (per the kit's RULES.txt); verified by building
  the dossier with the kit's `main.ts` and inspecting it.
- **Authorship:** every game file was written fresh in this session with
  `muse.write` (no `cp` from outside the repo); `vendor/phaser.min.js` is
  excluded from the authorship count as a `*.min.js` (per competition.yaml).
