# SUNSPROUT — Phaser 4.2.1 Rebuild

A gardening game: keep 24 plots watered from a tank that only rain refills
for free. Grow crops, fill village orders, reach **600 coins by day 30**.

Playtest: https://ssjeje998-afk.github.io/starforge-playtest/sunsprout/
(Test repo only — this is a playtest build, not the submission.)

## Structure

```
index.html        page shell: loads vendor/phaser.min.js, logic.js,
                  i18n.js, audio.js, src/main.js
logic.js          pure deterministic rules (seeded RNG, no DOM):
                  createGame / act / endDay / runSelfTests (26 checks)
i18n.js           9 languages, 124 keys each (EN, zh-CN, zh-TW, JA, KO,
                  ES, FR, DE, PT); browser-locale auto-detect
audio.js          procedural WebAudio BGM + SFX, no audio files
src/main.js       Phaser 4.2.1 scene: procedural garden art, HUD,
                  sidebar, toolbar, modals, particles, tweens, input
vendor/phaser.min.js  Phaser 4.2.1 (vendored library, not our source)
DESIGN.md         six-chapter design doc
README.md         this file
```

## How to run

No build step, no npm install, no network. Serve the folder over HTTP
(Phaser needs a real origin for nothing in particular — plain file URLs also
work, but a server is the reliable path):

```bash
cd phaser
python3 -m http.server 8931
# open http://127.0.0.1:8931/
```

`?seed=42` replays a deterministic run. `?lang=zh-CN` starts in Chinese.

## How to play

- **Click a plot** with the active tool. Tools (toolbar or keys 1–5):
  Plant 🌱, Water 💧, Harvest 🧺, Compost 🌿, Shoo 🐛.
- **E** ends the day (the summary modal owns the keyboard: E / Enter /
  Space / Esc / click dismisses it — it never ends two days).
- **S** shop (seeds, water, compost, spray), **A** almanac,
  **L** cycle language, **M** mute, **P** / **Esc** pause.
- Watch the top bar: **💧 tank L · N days left** is the lifeline. Rain is
  free water — check the 3-day forecast. Village orders pay 1.5×.

## Verification

```bash
node -e "var L=require('./logic.js'); var r=L.runSelfTests(); console.log(r.passed+'/'+r.total)"
python3 verify_sunsprout.py   # headless Chromium: real play + screenshots, 0 console errors
```

- Logic self-tests: 26/26. i18n parity: 124 keys × 9 languages.
- Focused auto-play wins 5/5 seeds (673–765 coins); careless play ~160–230.
- Source total ~121 KB, under the 163,840-byte dossier cap.
  `vendor/phaser.min.js` is listed as vendored, not source.

## Asset rules

All art is procedural (`this.make.graphics` + `generateTexture`) — no
external images, fonts, or sounds; the game makes zero network requests.
Kenney Tiny Town tiles were style reference only and are not in this repo.
Every line of game code was written fresh in this session.
