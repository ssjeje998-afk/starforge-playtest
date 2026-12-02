/* SUNSPROUT audio.js — procedural WebAudio: gentle BGM loop + crisp SFX.
   No audio files, no network. M toggles, starts on first user gesture. */
(function (root) {
  'use strict';
  var ctx = null, master = null, muted = false, bgmTimer = null, step = 0;
  // C major pentatonic, soft plucks over a slow pad
  var MELODY = [72, 76, 79, 81, 76, 79, 84, 79, 76, 72, 74, 76, 0, 79, 76, 72];
  var BASS = [48, 48, 45, 43, 48, 45, 43, 48];
  function ensure() {
    if (ctx) return true;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
      return true;
    } catch (e) { return false; }
  }
  function tone(freq, dur, type, vol, when, slide) {
    if (!ctx || muted) return;
    var t0 = ctx.currentTime + (when || 0);
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.15, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  function noise(dur, vol, freq) {
    if (!ctx || muted) return;
    var t0 = ctx.currentTime, len = Math.floor(ctx.sampleRate * dur);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = ctx.createBufferSource(); src.buffer = buf;
    var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq || 1200;
    var g = ctx.createGain(); g.gain.value = vol || 0.12;
    src.connect(f); f.connect(g); g.connect(master); src.start(t0);
  }
  function midi(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  var SFX = {
    click: function () { tone(660, 0.06, 'triangle', 0.08); },
    plant: function () { tone(392, 0.12, 'triangle', 0.14); tone(523, 0.14, 'triangle', 0.1, 0.07); },
    water: function () { noise(0.35, 0.14, 900); tone(300, 0.2, 'sine', 0.06, 0, 180); },
    harvest: function () { tone(523, 0.1, 'triangle', 0.16); tone(659, 0.1, 'triangle', 0.16, 0.06); tone(784, 0.18, 'triangle', 0.16, 0.12); },
    coin: function () { tone(988, 0.08, 'square', 0.05); tone(1319, 0.16, 'square', 0.05, 0.07); },
    golden: function () { [880, 1109, 1319, 1760].forEach(function (f, i) { tone(f, 0.22, 'triangle', 0.14, i * 0.08); }); },
    pest: function () { tone(220, 0.25, 'sawtooth', 0.07, 0, 110); },
    rain: function () { noise(0.8, 0.1, 2500); },
    bee: function () { tone(220, 0.3, 'sawtooth', 0.04, 0, 330); },
    feat: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.25, 'triangle', 0.14, i * 0.09); }); },
    wilt: function () { tone(330, 0.4, 'sine', 0.1, 0, 165); },
    win: function () { [523, 659, 784, 1047, 1319].forEach(function (f, i) { tone(f, 0.4, 'triangle', 0.15, i * 0.12); }); }
  };
  function bgmTick() {
    if (!ctx || muted) return;
    var m = MELODY[step % MELODY.length];
    if (m) tone(midi(m), 0.5, 'triangle', 0.05);
    if (step % 2 === 0) tone(midi(BASS[(step / 2 | 0) % BASS.length]), 1.2, 'sine', 0.045);
    step += 1;
  }
  function startBgm() {
    if (!ensure() || bgmTimer) return;
    bgmTimer = setInterval(bgmTick, 420);
  }
  function stopBgm() { if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; } }
  function setMuted(m) { muted = !!m; if (muted) stopBgm(); else startBgm(); }
  function unlock() { if (ensure() && ctx.state === 'suspended') ctx.resume(); startBgm(); }
  var api = { unlock: unlock, setMuted: setMuted, isMuted: function () { return muted; },
    sfx: function (name) { if (ensure() && SFX[name]) SFX[name](); } };
  root.SUNSAUDIO = api;
})(typeof window !== 'undefined' ? window : globalThis);
