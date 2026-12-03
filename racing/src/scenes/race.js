// scenes/race.js — the race itself: sunset coast circuit, 5 cars, countdown
// lights, nitro pads, slipstream, rubber-band rivals, skid marks, dust,
// nitro flames, speed lines, screen shake, clouds drifting on a slow
// parallax layer, and the results handoff. KartRider-style chase cam
// (zoomed tight on the player kart, big look-ahead) plus graded effects:
// drift boost with a visible meter, nitro zoom-kick + shake, draft wind
// streaks, overtake pops and a GO flash. Keyboard drives the player;
// ?auto=1 lets the AI drive (screenshots / playtest); ?ff=1 fast-forwards.
import { buildTrack, WORLD_W, WORLD_H } from '../track.js';
import { RaceState, TOTAL_LAPS } from '../race.js';
import { aiInput } from '../ai.js';
import { t, cycleLang } from '../i18n.js';
import { RaceHud } from '../hud.js';
import { SoundEngine } from '../audio.js';
import { checkAchievements, saveBest, loadUnlocked } from '../achievements.js';
import { makeProceduralTextures } from '../sprites.js';

const CAR_KEYS = ['car-player', 'car-teal', 'car-violet', 'car-lime', 'car-magenta'];

export class RaceScene extends Phaser.Scene {
  constructor() {
    super('Race');
  }

  preload() {
    this.load.image('track', 'assets/track.png');
    this.load.image('title-bg', 'assets/title-bg.png');
    for (const k of CAR_KEYS) this.load.image(k, `assets/${k}.png`);
  }

  create() {
    makeProceduralTextures(this);
    const data = this.scene.settings.data || {};
    this.difficulty = data.difficulty || 'pro';
    this.params = new URLSearchParams(window.location.search);
    this.autoDrive = this.params.get('auto') === '1' || this.params.get('shot') === 'race' || this.params.get('shot') === 'hairpin' || this.params.get('shot') === 'draft';
    this.fastForward = this.params.get('ff') === '1' || this.params.get('shot') === 'results';
    this.shot = this.params.get('shot') || null;

    this.track = buildTrack();
    this.race = new RaceState(this.track, this.difficulty);
    this.sound = this.registry.get('sound') || new SoundEngine();
    this.registry.set('sound', this.sound);
    this.unlocked = loadUnlocked();
    this.paused = false;
    this.finishTimer = 0;
    this.skidSegments = [];
    this.lastSkid = {};
    this.shakeCooldown = 0;

    // World: the painted circuit.
    this.add.image(WORLD_W / 2, WORLD_H / 2, 'track').setDisplaySize(WORLD_W, WORLD_H);
    this.skidGfx = this.add.graphics();
    // Clouds on a slow parallax layer (scrollFactor 0.35): far, pale, slow.
    this.clouds = [];
    for (let i = 0; i < 10; i++) {
      const c = this.add.image(Phaser.Math.Between(0, WORLD_W), Phaser.Math.Between(0, WORLD_H), 'cloud')
        .setScrollFactor(0.35).setAlpha(0.1).setScale(Phaser.Math.FloatBetween(1, 2));
      this.clouds.push(c);
    }
    // Sun glow is baked into the title art; no extra blob on top.
    // Vignette: darkened corners so the eye stays on the road (gradient
    // strips, opaque at the screen edge, fading to clear inward).
    const vig = this.add.graphics().setScrollFactor(0);
    vig.fillGradientStyle(0x000000, 0x000000, 0x000000, 0x000000, 0.3, 0.3, 0, 0);
    vig.fillRect(0, 0, 1280, 70);
    vig.fillGradientStyle(0x000000, 0x000000, 0x000000, 0x000000, 0, 0, 0.3, 0.3);
    vig.fillRect(0, 650, 1280, 70);
    vig.fillGradientStyle(0x000000, 0x000000, 0x000000, 0x000000, 0.3, 0, 0.3, 0);
    vig.fillRect(0, 0, 70, 720);
    vig.fillGradientStyle(0x000000, 0x000000, 0x000000, 0x000000, 0, 0.3, 0, 0.3);
    vig.fillRect(1210, 0, 70, 720);

    // Cars.
    this.carSprites = this.race.cars.map((car, i) => {
      const spr = this.add.image(car.x || 1400, car.y || 1950, CAR_KEYS[i]).setScale(0.78);
      spr.setDepth(10 + i);
      return spr;
    });
    this.nameLabels = this.race.cars.map((car, i) => {
      if (car.isPlayer) return null;
      const first = car.name.split(' ')[0];
      return this.add.text(0, 0, first, { fontSize: '13px', color: '#ffffff', fontFamily: 'Arial, sans-serif', stroke: '#000000', strokeThickness: 3 }).setOrigin(0.5).setDepth(20);
    });

    // Particles.
    this.dust = this.add.particles(0, 0, 'dot', {
      speed: { min: 10, max: 60 }, scale: { start: 0.9, end: 0 }, alpha: { start: 0.55, end: 0 },
      lifespan: 600, tint: 0xcbb27a, emitting: false,
    }).setDepth(5);
    this.flames = this.add.particles(0, 0, 'flame', {
      speed: { min: 40, max: 120 }, scale: { start: 1.1, end: 0 }, alpha: { start: 0.9, end: 0 },
      lifespan: 320, tint: [0xffdd55, 0xff7711], emitting: false,
    }).setDepth(6);
    this.sparks = this.add.particles(0, 0, 'dot', {
      speed: { min: 80, max: 260 }, scale: { start: 0.7, end: 0 }, alpha: { start: 1, end: 0 },
      lifespan: 350, tint: 0xffe27a, emitting: false,
    }).setDepth(6);
    // Draft wind: fast cyan streaks that rush past while tucked in a
    // slipstream (emitted at the screen edges, like the speed lines).
    this.wind = this.add.particles(0, 0, 'dot', {
      speed: { min: 300, max: 520 }, scale: { start: 0.45, end: 0 }, alpha: { start: 0.7, end: 0 },
      lifespan: 260, tint: 0x9fe8ff, emitting: false,
    }).setDepth(6);

    // Drift meter (world space, above the player kart): fills cyan -> gold
    // as the drift charge builds; full = boost fires. Hidden otherwise.
    this.driftBg = this.add.rectangle(0, 0, 48, 7, 0x111122, 0.85).setDepth(21).setVisible(false);
    this.driftFill = this.add.rectangle(0, 0, 44, 5, 0x00e5ff, 1).setOrigin(0, 0.5).setDepth(22).setVisible(false);

    this.hud = new RaceHud(this, this.race);
    this.hud.showTutorial(1);

    // Split rendering: the follow-cam (zoom 2.1) draws the world; a second
    // camera at zoom 1 draws the screen-space HUD + vignette. This split is
    // required, not cosmetic — a scrollFactor-0 object is still scaled by
    // its camera's zoom, so at 2.1x the HUD was pushed off-screen (top bar
    // above the viewport, tower off the left, minimap off the right) and its
    // text rendered 2.1x oversized.
    const screenSpace = this.children.list.filter((o) => o.scrollFactorX === 0);
    const world = this.children.list.filter((o) => o.scrollFactorX !== 0);
    this.uiCam = this.cameras.add(0, 0, 1280, 720);
    this.uiCam.ignore(world);
    this.cameras.main.ignore(screenSpace);

    this.keys = this.input.keyboard.addKeys('UP,DOWN,LEFT,RIGHT,W,A,S,D,SPACE,P,M,R,L,ENTER');
    this.cameras.main.setBounds(0, 0, WORLD_W, WORLD_H);
    // Follow-cam, KartRider-style: zoomed tight on the player kart (the
    // hero, not a dot), looking far ahead down the road, instead of a
    // zoomed-out map view. The camera is snapped onto the grid at once —
    // no long sweep across the map while the countdown runs.
    this.cameras.main.setZoom(2.1);
    this.cameras.main.startFollow(this.carSprites[0], true, 0.12, 0.12);
    this.cameras.main.centerOn(this.carSprites[0].x, this.carSprites[0].y);

    // Shot staging: put the field where the picture wants it.
    if (this.shot === 'hairpin') this.stageHairpin();
    if (this.shot === 'race') this.stageMidRace();
    if (this.shot === 'draft') this.stageDraft();
    if (this.shot === 'results') this.stageMidRace();

    this.counted = 3;
    // Effect state: nitro rising edge, last shown position, zoom-kick
    // cooldown (overlapping kicks would fight the tween).
    this.prevNitro = false;
    this.prevPos = null;
    this.zoomKickAt = 0;
    // Persistent brain for auto-drive (its telegraph/avoid state must live
    // across frames, so it is an object of its own, synced to the player).
    this.autoBrain = { isPlayer: false, skill: 1.0, lineOffset: 0, seed: 11, avoidSide: 0, avoidTimer: 0, telegraph: 0, s: 0, d: 0, v: 0, progress: 0, lap: 0, nitro: 100 };
    window.__game = { scene: 'race', difficulty: this.difficulty, phase: 'countdown' };
    this.input.on('pointerdown', () => this.sound.ensure());
  }

  // Mid-pack action shot: lap 2, player 3rd, bunched field. The clock is
  // staged so lap times and total time stay consistent (lap 1 already ran).
  stageMidRace() {
    const r = this.race;
    r.phase = 'racing';
    r.countdown = 0;
    // Stage just past the line so the remaining laps are full laps (a
    // mid-lap stage would record a fake 12s "best lap").
    r.time = 21.5;
    const s0 = this.track.total * 0.02;
    r.cars.forEach((car, i) => {
      car.s = (s0 - i * 55 + this.track.total) % this.track.total;
      car.d = [-30, 35, -45, 20, 0][i];
      car.v = 330;
      car.lap = 1;
      // Same arming rule as the constructor: only cars already past the
      // line count the next crossing as a lap; back markers arm on it.
      car.armed = car.s < this.track.total * 0.25;
      car.lapStart = r.time;
      car.lapTimes = [21.5];
      car.progress = car.lap * this.track.total + car.s;
    });
  }

  // Draft shot: player tucked 100 px behind the leader on the same line,
  // so the slipstream is live from the first frame (wind streaks + the
  // DRAFT indicator). The AI then tries to pass, so the window is a few
  // seconds — screenshot fast.
  stageDraft() {
    this.stageMidRace();
    const r = this.race;
    const p = r.player, m = r.cars[1];
    p.s = (m.s - 100 + this.track.total) % this.track.total;
    p.d = m.d;
    p.progress = p.lap * this.track.total + p.s;
  }

  // Hairpin overtake shot: the field bunched into the tight north hairpin.
  stageHairpin() {
    const r = this.race;
    r.phase = 'racing';
    r.countdown = 0;
    r.time = 20.8;
    const s0 = this.track.total * 0.56;
    r.cars.forEach((car, i) => {
      car.s = (s0 - i * 48 + this.track.total) % this.track.total;
      car.d = [-50, 40, -20, 55, 10][i];
      car.v = 210;
      car.lap = 1;
      car.armed = car.s < this.track.total * 0.25;
      car.lapStart = r.time;
      car.lapTimes = [20.8];
      car.progress = car.lap * this.track.total + car.s;
    });
  }

  // Brief zoom punch for big moments (GO, nitro, drift boost, overtake).
  // Cooldown-guarded so overlapping events don't fight the tween.
  zoomKick(to, ms = 140) {
    const now = this.time.now;
    if (now - this.zoomKickAt < 320) return;
    this.zoomKickAt = now;
    const cam = this.cameras.main;
    cam.zoomTo(to, ms);
    this.time.delayedCall(ms + 130, () => cam.zoomTo(2.1, 220));
  }

  playerInput() {
    const k = this.keys;
    const up = k.UP.isDown || k.W.isDown;
    const down = k.DOWN.isDown || k.S.isDown;
    const left = k.LEFT.isDown || k.A.isDown;
    const right = k.RIGHT.isDown || k.D.isDown;
    return {
      throttle: up ? 1 : 0,
      brake: down ? 1 : 0,
      steer: (left ? -1 : 0) + (right ? 1 : 0),
      nitro: k.SPACE.isDown,
    };
  }

  update(time, delta) {
    const dt = Math.min(0.05, delta / 1000);
    const race = this.race;
    // Keys that work in any phase.
    if (Phaser.Input.Keyboard.JustDown(this.keys.M)) {
      this.sound.ensure();
      this.sound.setMuted(!this.sound.muted);
      this.hud.showToast(this.sound.muted ? '🔇 Muted' : '🔊 Sound on');
    }
    if (Phaser.Input.Keyboard.JustDown(this.keys.L)) {
      cycleLang();
    }
    if (Phaser.Input.Keyboard.JustDown(this.keys.P)) {
      if (race.phase === 'racing') {
        this.paused = !this.paused;
        this.hud.showPause(this.paused);
      }
    }
    if (Phaser.Input.Keyboard.JustDown(this.keys.R)) {
      this.scene.restart({ difficulty: this.difficulty });
      return;
    }
    if (this.paused) return;

    // Countdown beeps.
    if (race.phase === 'countdown') {
      const n = Math.ceil(Math.max(0, race.countdown - 0.2));
      if (n !== this.counted && n >= 0) {
        this.counted = n;
        this.sound.ensure();
        this.sound.count(n === 0);
      }
    }

    const steps = this.fastForward && race.phase === 'racing' ? 12 : 1;
    for (let i = 0; i < steps; i++) {
      let input;
      if (this.autoDrive) {
        const p = race.player;
        Object.assign(this.autoBrain, { s: p.s, d: p.d, v: p.v, progress: p.progress, lap: p.lap, nitro: p.nitro });
        input = aiInput(this.autoBrain, race, dt);
      } else {
        input = this.playerInput();
      }
      race.update(dt, input);
      if (race.phase === 'finished') break;
    }
    // Look-ahead: the camera centres on a point ahead of the car along its
    // heading, so the car sits behind centre and more road is visible in
    // front of it. (Camera centres on target - followOffset, hence the
    // minus sign: offset = -heading * LOOK.)
    const pp = race.player;
    const LOOK = 190;
    this.cameras.main.setFollowOffset(-Math.cos(pp.angle) * LOOK, -Math.sin(pp.angle) * LOOK);
    this.handleEvents();
    // Nitro rising edge: whoosh + small shake + zoom punch (once per press).
    if (pp.nitroActive && !this.prevNitro) {
      this.sound.nitro();
      this.cameras.main.shake(120, 0.004);
      this.zoomKick(2.24);
    }
    this.prevNitro = pp.nitroActive;
    // Overtake pops: position changes during the race get a flash + sting.
    if (race.phase === 'racing') {
      const pos = race.positions().pos.get(pp);
      if (this.prevPos !== null && pos !== this.prevPos) {
        if (pos < this.prevPos) {
          this.cameras.main.flash(110, 255, 215, 106);
          this.hud.showToast(`${t('overtake')}  P${pos}`, 1.4);
          this.sound.blip(660, 0.12, 'sine', 0.16);
          setTimeout(() => this.sound.blip(990, 0.14, 'sine', 0.16), 90);
          this.zoomKick(2.18, 120);
        } else {
          this.hud.showToast(`${t('passed')}  P${pos}`, 1.4);
          this.sound.blip(330, 0.14, 'sine', 0.12);
        }
      }
      this.prevPos = pos;
    }
    this.syncSprites(dt);
    this.hud.update(this.time.now);

    // Engine sound follows speed; nitro / drift boost lifts the pitch.
    const player = race.player;
    const boosting = player.nitroActive || player.driftBoostT > 0;
    this.sound.setEngine(Math.min(1, Math.abs(player.v) / 400), this.playerInput().throttle === 1, boosting ? 1.22 : 1);

    // Results handoff shortly after the player finishes.
    if (race.phase === 'finished') {
      this.finishTimer += dt;
      if (this.finishTimer > 1.4) {
        const fresh = checkAchievements(race, this.unlocked);
        const improved = saveBest(this.difficulty, race.results.totalTime, race.results.bestLap);
        this.sound.fanfare();
        this.scene.start('Results', {
          difficulty: this.difficulty, results: race.results,
          achievements: fresh, improved,
        });
      }
    }

    window.__game = {
      scene: 'race', difficulty: this.difficulty, phase: race.phase,
      lap: player.lap, pos: race.positions().pos.get(player),
      speed: Math.round(Math.abs(player.v) * 0.6),
      gap: race.gapToAhead(player).seconds,
      time: race.time,
      drift: Math.round(player.driftCharge * 100) / 100,
      boost: Math.round(player.driftBoostT * 100) / 100,
      drafting: !!player.drafting,
      nitro: player.nitroActive,
    };
  }

  handleEvents() {
    for (const ev of this.race.drainEvents()) {
      if (ev.type === 'go') {
        this.sound.count(true);
        this.hud.showToast(t('go'), 1);
        this.cameras.main.flash(180, 255, 255, 255);
        this.zoomKick(2.24);
      } else if (ev.type === 'driftboost' && ev.car.isPlayer) {
        this.sound.boost();
        const p = ev.car;
        const bx = p.x - Math.cos(p.angle) * 42;
        const by = p.y - Math.sin(p.angle) * 42;
        this.flames.emitParticleAt(bx, by, 14);
        this.sparks.emitParticleAt(bx, by, 10);
        this.cameras.main.shake(120, 0.005);
        this.zoomKick(2.26);
        this.hud.showToast(t('driftBoost'), 1.2);
      } else if (ev.type === 'lap' && ev.car.isPlayer) {
        this.sound.blip(880, 0.15, 'sine', 0.14);
        if (ev.lap === TOTAL_LAPS - 1) this.hud.showToast(t('finalLap'), 2);
      } else if (ev.type === 'pad' && ev.car.isPlayer) {
        this.sound.pad();
      } else if (ev.type === 'contact' && (ev.a.isPlayer || ev.b.isPlayer)) {
        this.sound.thud();
        this.shakeCooldown = 0.25;
        this.cameras.main.shake(140, 0.008);
        const other = ev.a.isPlayer ? ev.b : ev.a;
        this.sparks.emitParticleAt((ev.a.x + ev.b.x) / 2, (ev.a.y + ev.b.y) / 2, 10);
        void other;
      } else if (ev.type === 'finish' && ev.car.isPlayer) {
        this.sound.fanfare();
      }
    }
    if (this.shakeCooldown > 0) this.shakeCooldown -= 0.016;
  }

  syncSprites(dt) {
    const race = this.race;
    race.cars.forEach((car, i) => {
      const spr = this.carSprites[i];
      spr.setPosition(car.x, car.y);
      spr.setRotation(car.angle);
      // Nitro flame at the tail (bigger burst for the player).
      if (car.nitroActive) {
        const bx = car.x - Math.cos(car.angle) * 42;
        const by = car.y - Math.sin(car.angle) * 42;
        this.flames.emitParticleAt(bx, by, car.isPlayer ? 4 : 2);
      }
      // Dust when off the asphalt, smoke when drifting hard. The smoke
      // thickens as the drift meter fills; sparks join past 65%.
      if (car.offTrack && Math.abs(car.v) > 80) {
        this.dust.emitParticleAt(car.x, car.y, 1);
      } else if (car.drift > 0.55 && Math.abs(car.v) > 240) {
        const n = car.isPlayer ? 1 + Math.floor(car.driftCharge * 3) : 1;
        this.dust.emitParticleAt(car.x - Math.cos(car.angle) * 30, car.y - Math.sin(car.angle) * 30, n);
        if (car.isPlayer && car.driftCharge > 0.65) {
          this.sparks.emitParticleAt(car.x - Math.cos(car.angle) * 30, car.y - Math.sin(car.angle) * 30, 1);
        }
        this.addSkid(car);
      }
      // Speed lines: streaks at the screen edge at high speed (player only).
      // Spawn inside the camera's visible world rect (viewport / zoom),
      // not raw screen pixels — at the follow-cam zoom the old 1280x720
      // numbers put most streaks off-screen. Nitro / drift boost doubles
      // the rate: the screen edge should feel like it's rushing past.
      if (car.isPlayer && car.v > 330) {
        const fast = car.nitroActive || car.driftBoostT > 0;
        if (Math.random() < (fast ? 0.75 : 0.3)) {
          const cam = this.cameras.main;
          const vw = 1280 / cam.zoom, vh = 720 / cam.zoom;
          const x = cam.scrollX + Math.random() * vw;
          const y = cam.scrollY + (Math.random() < 0.5 ? 16 : vh - 16);
          this.dust.emitParticleAt(x, y, fast ? 2 : 1);
        }
      }
      // Draft wind: cyan streaks rushing past the screen edges while the
      // player sits in a rival's slipstream.
      if (car.isPlayer && car.drafting && car.v > 200 && Math.random() < 0.6) {
        const cam = this.cameras.main;
        const vw = 1280 / cam.zoom, vh = 720 / cam.zoom;
        const side = Math.floor(Math.random() * 4);
        let x, y;
        if (side === 0) { x = cam.scrollX + Math.random() * vw; y = cam.scrollY + 10; }
        else if (side === 1) { x = cam.scrollX + Math.random() * vw; y = cam.scrollY + vh - 10; }
        else if (side === 2) { x = cam.scrollX + 10; y = cam.scrollY + Math.random() * vh; }
        else { x = cam.scrollX + vw - 10; y = cam.scrollY + Math.random() * vh; }
        this.wind.emitParticleAt(x, y, 1);
      }
      const label = this.nameLabels[i];
      // Alternate above/below so bunched rivals' names never stack.
      if (label) label.setPosition(car.x, car.y + (i % 2 === 0 ? -34 : 34));
    });
    // Drift meter floats above the player kart; hidden when empty, full
    // orange while the boost itself is firing.
    const pl = race.player;
    const charging = pl.driftCharge > 0.05 || pl.driftBoostT > 0;
    this.driftBg.setVisible(charging);
    this.driftFill.setVisible(charging);
    if (charging) {
      const mx = pl.x - 22, my = pl.y - 36;
      this.driftBg.setPosition(mx + 22, my);
      this.driftFill.setPosition(mx, my);
      this.driftFill.width = pl.driftBoostT > 0 ? 44 : 44 * pl.driftCharge;
      this.driftFill.setFillStyle(pl.driftBoostT > 0 ? 0xff9d00 : (pl.driftCharge > 0.65 ? 0xffc233 : 0x00e5ff), 1);
    }
    // Clouds drift slowly (parallax layer).
    for (const c of this.clouds) {
      c.x += dt * 6;
      if (c.x > WORLD_W + 200) c.x = -200;
    }
    // Contact shadows: a soft dark ellipse under each car is faked by the
    // sprite's own shadow in the PNG; here we keep the camera glued.
    void dt;
  }

  addSkid(car) {
    const last = this.lastSkid[car.name];
    const rearX = car.x - Math.cos(car.angle) * 30;
    const rearY = car.y - Math.sin(car.angle) * 30;
    if (last) {
      this.skidSegments.push([last[0], last[1], rearX, rearY]);
      if (this.skidSegments.length > 900) this.skidSegments.shift();
      this.skidGfx.clear();
      this.skidGfx.lineStyle(3, 0x1a1a1a, 0.5);
      for (const [x1, y1, x2, y2] of this.skidSegments) this.skidGfx.lineBetween(x1, y1, x2, y2);
    }
    this.lastSkid[car.name] = [rearX, rearY];
  }
}
