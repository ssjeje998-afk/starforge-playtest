// audio.js — every sound is synthesized with WebAudio: no audio files, no
// network. Engine hum follows speed, a sunset chord loop plays under the
// race, and short blips cover countdown, pads, contact and the finish.
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.musicOn = true;
    this.engineOsc = null;
    this.engineGain = null;
    this.musicTimer = null;
    this.musicStep = 0;
    this.nextNoteTime = 0;
    try {
      this.muted = localStorage.getItem('sunsetgp.muted') === '1';
    } catch (e) { /* ignore */ }
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    // Engine: two detuned saws through a lowpass, gain tied to throttle.
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 55;
    const osc2 = this.ctx.createOscillator();
    osc2.type = 'square';
    osc2.frequency.value = 28;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(filter);
    osc2.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(this.ctx.destination);
    this.engineOsc.start();
    osc2.start();
    this.engineOsc2 = osc2;
    this.startMusic();
  }

  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem('sunsetgp.muted', m ? '1' : '0'); } catch (e) { /* ignore */ }
    if (this.ctx) this.ctx.destination.gain = 0;
    if (this.engineGain) this.engineGain.gain.value = 0;
    if (!m && this.ctx) {
      this.ctx.destination.gain = 1;
      this.startMusic();
    }
  }

  // pitchBoost > 1 lifts the engine note while nitro / drift boost is
  // firing, so speed is audible as well as visible.
  setEngine(ratio, throttle, pitchBoost = 1) {
    if (!this.ctx || !this.engineOsc || this.muted) return;
    const f = (52 + ratio * 165 + (throttle ? 12 : 0)) * pitchBoost;
    this.engineOsc.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(f * 0.5, this.ctx.currentTime, 0.06);
    this.engineGain.gain.setTargetAtTime(throttle ? 0.05 + ratio * 0.05 : 0.02, this.ctx.currentTime, 0.1);
  }

  stopEngine() {
    if (this.engineGain) this.engineGain.gain.value = 0;
  }

  // Am - F - C - G sunset loop, one soft triangle note per 8th.
  startMusic() {
    if (!this.ctx || this.musicTimer || this.muted) return;
    const chords = [
      [220.0, 261.63, 329.63],
      [174.61, 220.0, 261.63],
      [130.81, 196.0, 261.63],
      [196.0, 246.94, 293.66],
    ];
    this.nextNoteTime = this.ctx.currentTime + 0.1;
    this.musicTimer = setInterval(() => {
      if (this.muted || !this.musicOn) return;
      while (this.nextNoteTime < this.ctx.currentTime + 0.25) {
        const bar = Math.floor(this.musicStep / 8) % 4;
        const chord = chords[bar];
        const note = chord[this.musicStep % 3] * (this.musicStep % 8 >= 6 ? 2 : 1);
        const osc = this.ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = note;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0, this.nextNoteTime);
        g.gain.linearRampToValueAtTime(0.045, this.nextNoteTime + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, this.nextNoteTime + 0.32);
        osc.connect(g);
        g.connect(this.ctx.destination);
        osc.start(this.nextNoteTime);
        osc.stop(this.nextNoteTime + 0.35);
        this.musicStep++;
        this.nextNoteTime += 0.24;
      }
    }, 90);
  }

  blip(freq, dur = 0.12, type = 'sine', vol = 0.16) {
    if (!this.ctx || this.muted) return;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + dur);
  }

  count(final) {
    this.blip(final ? 880 : 440, final ? 0.35 : 0.14, 'square', 0.12);
  }

  // Pad pickup: three rising notes + a short whoosh — it has to sound like
  // a reward, not a UI blip (the old two-note blip was the "eating feels
  // weak" complaint in sound form).
  pad() {
    this.blip(660, 0.1, 'sine', 0.16);
    setTimeout(() => this.blip(990, 0.12, 'sine', 0.16), 60);
    setTimeout(() => this.blip(1320, 0.16, 'sine', 0.16), 120);
    this.nitro();
  }

  thud() {
    if (!this.ctx || this.muted) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(45, this.ctx.currentTime + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.25, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.2);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.22);
  }

  nitro() {
    if (!this.ctx || this.muted) return;
    const len = this.ctx.sampleRate * 0.4;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    const g = this.ctx.createGain();
    g.gain.value = 0.12;
    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start();
  }

  // Drift-boost sting: nitro whoosh + two rising notes.
  boost() {
    this.nitro();
    this.blip(520, 0.16, 'sawtooth', 0.1);
    setTimeout(() => this.blip(780, 0.2, 'sawtooth', 0.1), 90);
  }

  fanfare() {
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.blip(f, 0.3, 'triangle', 0.18), i * 130));
  }
}
