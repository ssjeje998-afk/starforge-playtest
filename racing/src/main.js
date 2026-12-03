// main.js — SUNSET GP 3D: boot, state machine (title -> countdown -> race ->
// results), keyboard/mouse input, render loop, speed lines, staging hooks
// for verification (?shot=hairpin|draft|results, ?auto=1, ?sim=N).
import { World, SCALE } from './world.js';
import { Hud } from './hud.js';
import { RaceState, TOTAL_LAPS } from './race.js';
import { aiInput } from './ai.js';
import { SoundEngine } from './audio.js';
import { ACHIEVEMENTS, loadUnlocked, checkAchievements, saveBest, formatTime } from './achievements.js';
import { t, getLang, cycleLang, setLang } from './i18n.js';
import { trackPointAt, trackCurvatureAt } from './track.js';
import { speedKmh, driftTier } from './car.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const AUTO = params.get('auto') === '1';
const SIM = Math.max(1, parseInt(params.get('sim') || '1', 10) || 1);
const SHOT = params.get('shot') || '';

const world = new World($('gl'));
const hud = new Hud();
const sound = new SoundEngine();

let scene = 'title'; // title | race | results
let race = null;
let difficulty = 'pro';
let paused = false;
let camMode = 'chase';
let unlocked = loadUnlocked();
let prevNitro = false;
let prevBoost = false;
let lastCount = null;
let fpsEMA = 60;
let tutSeen = false;
try { tutSeen = localStorage.getItem('sunsetgp.tutSeen') === '1'; } catch (e) { /* ignore */ }

const keys = {};
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  sound.ensure();
  if (e.code === 'Enter' || e.code === 'Space') {
    window.__inputAt = performance.now();
    if (scene === 'title') startRace();
    else if (scene === 'results') startRace();
  }
  if (e.code === 'KeyP' && scene === 'race') togglePause();
  if (e.code === 'KeyM') sound.setMuted(!sound.muted);
  if (e.code === 'KeyR' && (scene === 'race' || scene === 'results')) startRace();
  if (e.code === 'KeyC' && scene === 'race') toggleCamera();
  if (e.code === 'KeyL') {
    cycleLang();
    hud.renderTitle();
    hud.setLabels();
  }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

$('startBtn').addEventListener('click', () => { window.__inputAt = performance.now(); sound.ensure(); startRace(); });
$('againBtn').addEventListener('click', () => startRace());
$('titleBtn').addEventListener('click', () => toTitle());
$('resumeBtn').addEventListener('click', () => togglePause());
$('restartBtn').addEventListener('click', () => startRace());
$('langBtn').addEventListener('click', () => { cycleLang(); hud.renderTitle(); hud.setLabels(); });
document.querySelectorAll('#diffRow .diffbtn').forEach((b) => {
  b.addEventListener('click', () => {
    difficulty = b.dataset.diff;
    document.querySelectorAll('#diffRow .diffbtn').forEach((x) => x.classList.toggle('sel', x === b));
  });
});

function toggleCamera() {
  camMode = camMode === 'chase' ? 'hood' : 'chase';
  world.setCamMode(camMode);
  hud.toast(camMode === 'hood' ? 'HOOD CAM' : 'CHASE CAM', '#7df9ff', 900);
}

function togglePause() {
  paused = !paused;
  hud.showPause(paused);
  if (paused) sound.stopEngine();
}

function playerInput() {
  return {
    throttle: (keys.ArrowUp || keys.KeyW) ? 1 : 0,
    brake: (keys.ArrowDown || keys.KeyS) ? 1 : 0,
    steer: ((keys.ArrowLeft || keys.KeyA) ? -1 : 0) + ((keys.ArrowRight || keys.KeyD) ? 1 : 0),
    nitro: !!(keys.Space),
  };
}

function stageRace(r) {
  // Verification staging: drop the field mid-race at a real corner / in a draft.
  const track = r.track;
  if (SHOT === 'hairpin') {
    // Tightest corner on the circuit.
    let bestS = 0, bestC = 0;
    for (let s = 0; s < track.total; s += 40) {
      const c = Math.abs(trackCurvatureAt(track, s));
      if (c > bestC) { bestC = c; bestS = s; }
    }
    const base = bestS - 260;
    // Player mid-pack (P3) so the cover shot chases rivals ahead.
    const offsets = [180, 0, 90, 270, 360];
    r.cars.forEach((car, i) => {
      car.s = ((base - offsets[i]) % track.total + track.total) % track.total;
      car.d = (i % 2 ? 35 : -35);
      car.armed = true;
      car.lap = 0;
      car.lapStart = 0;
      car.v = 260;
    });
  } else if (SHOT === 'mistake') {
    // Hairpin: lead rival just ahead of the player, about to clip the
    // barrier — the race fires that rival's mistake at the green light,
    // so the shot shows the wide car + sparks + toast, i.e. WHY the
    // rival dropped back.
    let bestS = 0, bestC = 0;
    for (let s = 0; s < track.total; s += 40) {
      const c = Math.abs(trackCurvatureAt(track, s));
      if (c > bestC) { bestC = c; bestS = s; }
    }
    const base = bestS - 700;
    // Player 500 px behind the lead rival: at the mistake pace the pass
    // takes ~4 s, so the slow headless capture still lands while the
    // rival is ahead, wide and sparking.
    const offsets = [500, 0, 90, 270, 360];
    r.cars.forEach((car, i) => {
      car.s = ((base - offsets[i]) % track.total + track.total) % track.total;
      car.d = (i % 2 ? 35 : -35);
      car.armed = true;
      car.lap = 0;
      car.lapStart = 0;
      car.v = 260;
    });
    // Lead rival already wide in the runoff (past HALF_WIDTH 95) so the
    // framing is right even before the sim starts moving it.
    const lead = r.cars[1];
    lead.d = (Math.sign(trackCurvatureAt(track, lead.s)) || 1) * 130;
    // Staging pace: the rival holds 0.85x while mistaking (real races
    // use 0.65x), so it stays ahead for the whole slow capture.
    lead.mistakeTarget = 0.85;
    r.stageMistake = lead;
  } else if (SHOT === 'coast') {
    // West straight, heading SOUTH toward the sea: the chase cam looks
    // down the road at the beach, the sea and the islands, with the
    // sunset ahead-left — the cover shot must read "sunset coast".
    const base = 6450;
    const offsets = [180, 0, 90, 270, 360];
    r.cars.forEach((car, i) => {
      car.s = ((base - offsets[i]) % track.total + track.total) % track.total;
      car.d = (i % 2 ? 30 : -30);
      car.armed = true;
      car.lap = 0;
      car.lapStart = 0;
      car.v = 300;
    });
  } else if (SHOT === 'draft') {
    const base = 1200;
    r.cars.forEach((car, i) => {
      car.s = ((base - i * 100) % track.total + track.total) % track.total;
      car.d = 0;
      car.armed = true;
      car.lap = 0;
      car.lapStart = 0;
      car.v = 300;
    });
    // Player last on the grid order but placed directly behind the leader.
    const p = r.player;
    p.s = ((r.cars[1].s - 110) % track.total + track.total) % track.total;
    p.d = r.cars[1].d;
  }
  // Recompute positions/progress after staging.
  for (const car of r.cars) {
    car.progress = car.lap * track.total + car.s;
    const pt = trackPointAt(track, car.s);
    const nx = -Math.sin(pt.angle), ny = Math.cos(pt.angle);
    car.x = pt.x + nx * car.d;
    car.y = pt.y + ny * car.d;
    car.angle = pt.angle;
  }
}

function startRace() {
  sound.ensure();
  race = new RaceState(world.track, difficulty);
  if (SHOT === 'hairpin' || SHOT === 'draft' || SHOT === 'coast' || SHOT === 'mistake') stageRace(race);
  world.clearCars();
  world.addCars(race.cars);
  world.addPads(race.pads);
  world.setCamMode('chase');
  camMode = 'chase';
  world.snapCamera(race.player);
  paused = false;
  prevNitro = false;
  prevBoost = false;
  lastCount = null;
  hud.showRace();
  hud.setLabels();
  hud.setTutorial(null);
  scene = 'race';
  world.setCamMode('chase');
  window.__raceAt = performance.now();
}

function toTitle() {
  scene = 'title';
  race = null;
  world.setCamMode('orbit');
  world.snapOrbit();
  world.clearCars();
  // Park the five sports cars on the grid behind the title panel: the
  // orbit flyover passes the start line, so the title screen previews
  // the cars instead of an empty track. (A staging RaceState only — its
  // cars are placed on the grid by the constructor; it never runs.)
  const grid = new RaceState(world.track, difficulty);
  world.addCars(grid.cars);
  hud.showTitle();
}

function showResults() {
  scene = 'results';
  const fresh = checkAchievements(race, unlocked);
  if (race.results) {
    const improved = saveBest(difficulty, race.results.totalTime, race.results.bestLap);
    if (improved) hud.toast(t('newBest'), '#ffd23e', 2200);
  }
  sound.fanfare();
  sound.stopEngine();
  hud.showResults(race, fresh);
}

// ---- speed lines: 2D overlay canvas, streaks at the screen edges ----
const fx = $('fx');
const fxCtx = fx.getContext('2d');
let streaks = [];
function drawSpeedLines(dt, speedRatio, boosting) {
  const W = fx.width, H = fx.height;
  fxCtx.clearRect(0, 0, W, H);
  if (speedRatio < 0.45) { streaks = []; return; }
  const spawnRate = (boosting ? 26 : 8) * speedRatio;
  if (Math.random() < spawnRate * dt) {
    // Extreme screen edges only: a streak mid-frame reads as a glitch
    // in a still screenshot.
    const edge = Math.random() > 0.5 ? 'left' : 'right';
    streaks.push({
      x: edge === 'left' ? Math.random() * W * 0.06 : W - Math.random() * W * 0.06,
      y: Math.random() * H,
      len: 40 + Math.random() * 90 + speedRatio * 90,
      life: 1,
    });
  }
  fxCtx.strokeStyle = 'rgba(255,255,255,0.75)';
  fxCtx.lineWidth = 2;
  streaks = streaks.filter((s) => s.life > 0);
  for (const s of streaks) {
    s.life -= dt * 4;
    s.y += dt * 900 * speedRatio;
    fxCtx.globalAlpha = Math.max(0, s.life) * 0.7;
    fxCtx.beginPath();
    fxCtx.moveTo(s.x, s.y);
    fxCtx.lineTo(s.x, s.y + s.len);
    fxCtx.stroke();
  }
  fxCtx.globalAlpha = 1;
}

function resizeFx() {
  fx.width = window.innerWidth;
  fx.height = window.innerHeight;
}
window.addEventListener('resize', resizeFx);
resizeFx();

// ---- main loop ----
// Wall-clock dt (not the rAF timestamp: headless SwiftShader advances the
// rAF clock far slower than wall time). The race sim runs in fixed 1/30 s
// substeps so race time tracks real time even at low render fps.
let lastT = performance.now();
let simAcc = 0; // persistent substep accumulator: leftover frame time
// carries over, so the sim advances at real time at ANY frame rate.
let dbgFrames = 0;
window.__dbg = { frames: 0 };
function loop() {
  requestAnimationFrame(loop);
  const nowMs = performance.now();
  const rawDt = Math.min(0.5, (nowMs - lastT) / 1000);
  lastT = nowMs;
  const dt = Math.min(0.05, rawDt);
  dbgFrames++;
  window.__dbg.frames = dbgFrames;
  if (dt > 0) fpsEMA += (1 / Math.max(dt, 1e-3) - fpsEMA) * 0.02;

  if (scene === 'race' && race && !paused) {
    // Fixed-substep sim: up to 16 x 1/30 s per frame (x SIM). The
    // accumulator is persistent: the old code rebuilt the budget fresh
    // every frame and threw the leftover away, so at >30 fps a 16.7 ms
    // frame never reached one 1/30 s step and the sim froze — countdown
    // stuck on "3" on real 60 Hz displays, while headless (~1.5 fps)
    // worked fine and hid the bug.
    simAcc += Math.min(0.5, rawDt) * SIM;
    const step = 1 / 30;
    let n = 0;
    while (simAcc >= step && n < 16 * SIM) {
      stepRace(step);
      simAcc -= step;
      n++;
    }
    if (n >= 16 * SIM) simAcc = 0; // drop backlog after a long stall
    const p = race.player;

    // Countdown display.
    if (race.phase === 'countdown') {
      const cn = Math.ceil(race.countdown - 0.2);
      if (cn !== lastCount && cn >= 1) {
        hud.setCountdown(String(cn));
        sound.count(false);
        lastCount = cn;
      }
    } else {
      hud.setCountdown(null);
      lastCount = null;
    }

    // Engine hum follows speed; pitch lifts on boost.
    const input = AUTO ? aiInput(race.player, race, dt) : playerInput();
    const pitchBoost = (p.nitroActive || p.driftBoostT > 0) ? 1.22 : 1;
    sound.setEngine(Math.min(1, Math.max(0, p.v) / 500), input.throttle, pitchBoost);

    // Tutorial bar on the first race only.
    if (!tutSeen && race.phase === 'racing') {
      const rt = race.time;
      if (rt < 5) hud.setTutorial(`1/3 · ${t('tut1')}`);
      else if (rt < 10) hud.setTutorial(`2/3 · ${t('tut2')}`);
      else if (rt < 15) hud.setTutorial(`3/3 · ${t('tut3')}`);
      else {
        hud.setTutorial(null);
        tutSeen = true;
        try { localStorage.setItem('sunsetgp.tutSeen', '1'); } catch (e) { /* ignore */ }
      }
    }

    // Achievements that can unlock mid-race (holeshot).
    checkAchievements(race, unlocked);

    if (race.results && scene === 'race') showResults();
    hud.update(race, dt);
    drawSpeedLines(dt, Math.min(1, Math.max(0, p.v) / 500), p.nitroActive || p.driftBoostT > 0);
  } else {
    // Title / results / pause: no speed lines, and never leave a frozen
    // streak on the overlay canvas.
    drawSpeedLines(dt, 0, false);
  }

  world.update(dt, race, scene === 'race' ? playerInput() : null, rawDt);

  // Debug / verification hook.
  window.__game = {
    scene,
    camMode,
    fps: Math.round(fpsEMA),
    phase: race ? race.phase : null,
    countdown: race ? +race.countdown.toFixed(2) : null,
    raceTime: race ? +race.time.toFixed(1) : null,
    position: race ? race.positions().pos.get(race.player) : null,
    lap: race ? race.player.lap : null,
    totalTime: race && race.results ? race.results.totalTime : null,
    tipKey: race && race.results ? race.results.tipKey || null : null,
    behindGap: race ? race.gapToBehind(race.player).seconds : null,
    mistakes: race ? race.mistakes.length : 0,
    mistakeActive: race ? race.cars.some((c) => c.mistakeT > 0) : false,
    driftTier: race ? driftTier(race.player.driftCharge, race.player.driftBoostT) : 0,
    padDs: race ? race.nextPadDs(race.player) : null,
    padCount: race ? race.pads.length : 0,
    speed: race ? speedKmh(race.player) : 0,
    nitro: race ? Math.round(race.player.nitro) : null,
    paused,
    carPos: race ? [+race.player.x.toFixed(0), +race.player.y.toFixed(0), +race.player.angle.toFixed(2)] : null,
    camPos: [+world.camera.position.x.toFixed(1), +world.camera.position.y.toFixed(1), +world.camera.position.z.toFixed(1)],
  };
}

// One fixed sim step: advance the race, handle its events (sounds, shakes,
// toasts, flashes). Split out of loop() so low-fps frames can substep.
function stepRace(simDt) {
  const input = AUTO ? aiInput(race.player, race, simDt) : playerInput();
  race.update(simDt, input);
  const p = race.player;

  for (const ev of race.drainEvents()) {
    if (ev.type === 'go') {
      hud.setCountdown(t('go'));
      hud.flashGo();
      world.kickFov(9);
      world.shake(0.25, 0.15);
      sound.count(true);
      setTimeout(() => hud.setCountdown(null), 650);
    } else if (ev.type === 'driftboost' && ev.car.isPlayer) {
      // Drift-boost trigger, same juice treatment as a pad pickup: the
      // moment you earn the boost has to read on every channel at once.
      world.shake(0.4, 0.14);
      world.kickFov(10);
      world.flashCar(ev.car);
      hud.popup(t('driftBoost'), '#ffd23e');
      sound.boost();
    } else if (ev.type === 'lap' && ev.car.isPlayer) {
      if (ev.lap === TOTAL_LAPS - 1) hud.toast(t('finalLap'), '#ffd23e');
      else if (ev.lap < TOTAL_LAPS) hud.toast(`LAP ${ev.lap + 1}/${TOTAL_LAPS}`, '#ffffff');
      sound.blip(880, 0.18, 'triangle', 0.16);
    } else if (ev.type === 'pad' && ev.car.isPlayer) {
      // Pad pickup: floating "+25 NITRO" popup, FOV kick, paint flash,
      // nitro-bar flash, small shake, chime + whoosh — all in the frame
      // the meter refills, so the pickup feels earned.
      sound.pad();
      hud.popup('+25 NITRO', '#00fff0');
      hud.flashNitro();
      world.kickFov(5);
      world.flashCar(ev.car);
      world.shake(0.15, 0.12);
    } else if (ev.type === 'mistake') {
      // A rival clipped the barrier: name them, flash their paint, burst
      // sparks at the car, low thud — the player must SEE why the rival
      // dropped back. (Continuous sparks while the car rides the runoff
      // come from world.update, which watches mistakeT.)
      hud.toast(t('mistake', { name: ev.car.name.split(' ')[0] }), '#ff9a5c', 1800);
      world.flashCar(ev.car);
      world.burstSparks(ev.car);
      sound.thud();
      if (race.carAheadOf(race.player, 300, 200) === ev.car) world.shake(0.2, 0.12);
    } else if (ev.type === 'contact' && (ev.a.isPlayer || ev.b.isPlayer)) {
      world.shake(0.3, 0.12);
      sound.thud();
    } else if (ev.type === 'finish' && ev.car.isPlayer) {
      sound.fanfare();
    }
  }

  // Nitro rising edge: whoosh + kick.
  if (p.nitroActive && !prevNitro) {
    sound.nitro();
    world.kickFov(6);
    world.shake(0.2, 0.12);
  }
  prevNitro = p.nitroActive;
}

// ---- staged results (verification): run the real sim headlessly ----
function stageResults() {
  race = new RaceState(world.track, difficulty);
  let guard = 0;
  while (!race.player.finished && guard < 30000) {
    race.update(1 / 30, aiInput(race.player, race, 1 / 30));
    guard++;
  }
  world.clearCars();
  world.addCars(race.cars);
  world.addPads(race.pads);
  world.setCamMode('chase');
  world.snapCamera(race.player);
  hud.showRace();
  hud.setLabels();
  showResults();
}

// ---- boot ----
toTitle(); // parks the five sports cars on the grid behind the title panel
hud.setLabels();
if (SHOT === 'results' || params.get('ff') === '1') {
  stageResults();
} else if (SHOT === 'hairpin' || SHOT === 'draft' || SHOT === 'coast' || SHOT === 'mistake') {
  startRace();
}
requestAnimationFrame(loop);

export { world, hud };
