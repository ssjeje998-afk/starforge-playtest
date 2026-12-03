// audio.js — every sound synthesized with WebAudio, no audio files.
// Music / SFX: separate gain buses, persisted (sunsetgp.music / .sfx);
// the old single sunsetgp.muted key migrates once (muted = both off).
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.musicOn = true;
    this.sfxOn = true;
    this.engineOsc = null;
    this.engineGain = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.musicTimer = null;
    this.musicStep = 0;
    this.nextNoteTime = 0;
    try {
      if (localStorage.getItem('sunsetgp.muted') === '1') {
        this.musicOn = false;
        this.sfxOn = false;
      } else {
        if (localStorage.getItem('sunsetgp.music') === '0') this.musicOn = false;
        if (localStorage.getItem('sunsetgp.sfx') === '0') this.sfxOn = false;
      }
      localStorage.removeItem('sunsetgp.muted');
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
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.musicOn ? 1 : 0;
    this.musicGain.connect(this.ctx.destination);
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = this.sfxOn ? 1 : 0;
    this.sfxGain.connect(this.ctx.destination);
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
    this.engineGain.connect(this.sfxGain);
    this.engineOsc.start();
    osc2.start();
    this.engineOsc2 = osc2;
    this.startMusic();
  }

  setMusicOn(m) {
    this.musicOn = m;
    try { localStorage.setItem('sunsetgp.music', m ? '1' : '0'); } catch (e) { /* ignore */ }
    if (this.musicGain) this.musicGain.gain.value = m ? 1 : 0;
    if (m) this.startMusic();
    this._notify();
  }

  setSfxOn(s) {
    this.sfxOn = s;
    try { localStorage.setItem('sunsetgp.sfx', s ? '1' : '0'); } catch (e) { /* ignore */ }
    if (this.sfxGain) this.sfxGain.gain.value = s ? 1 : 0;
    if (!s && this.engineGain) this.engineGain.gain.value = 0;
    this._notify();
  }

  // Tell the HUD (and anything else listening) the switches changed, so
  // button labels follow keyboard toggles even when the HUD is not
  // updating every frame (title screen).
  _notify() {
    try { window.dispatchEvent(new CustomEvent('sunsetgp-audio')); } catch (e) { /* ignore */ }
  }

  // pitchBoost > 1 lifts the engine note while nitro / drift boost is
  // firing, so speed is audible as well as visible.
  setEngine(ratio, throttle, pitchBoost = 1) {
    if (!this.ctx || !this.engineOsc || !this.sfxOn) return;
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
    if (!this.ctx || this.musicTimer || !this.musicOn) return;
    const chords = [
      [220.0, 261.63, 329.63],
      [174.61, 220.0, 261.63],
      [130.81, 196.0, 261.63],
      [196.0, 246.94, 293.66],
    ];
    this.nextNoteTime = this.ctx.currentTime + 0.1;
    this.musicTimer = setInterval(() => {
      // While muted the scheduler stalls; clamp forward so re-enabling
      // does not fire a burst of all the missed notes at once.
      if (this.nextNoteTime < this.ctx.currentTime) this.nextNoteTime = this.ctx.currentTime + 0.05;
      if (!this.musicOn) return;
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
        g.connect(this.musicGain);
        osc.start(this.nextNoteTime);
        osc.stop(this.nextNoteTime + 0.35);
        this.musicStep++;
        this.nextNoteTime += 0.24;
      }
    }, 90);
  }

  blip(freq, dur = 0.12, type = 'sine', vol = 0.16) {
    if (!this.ctx || !this.sfxOn) return;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start();
    osc.stop(this.ctx.currentTime + dur);
  }

  count(final) {
    this.blip(final ? 880 : 440, final ? 0.35 : 0.14, 'square', 0.12);
  }

  pad() {
    this.blip(660, 0.1, 'sine', 0.16);
    setTimeout(() => this.blip(990, 0.12, 'sine', 0.16), 60);
    setTimeout(() => this.blip(1320, 0.16, 'sine', 0.16), 120);
    this.nitro();
  }

  thud() {
    if (!this.ctx || !this.sfxOn) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(45, this.ctx.currentTime + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.25, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.2);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.22);
  }

  nitro() {
    if (!this.ctx || !this.sfxOn) return;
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
    g.connect(this.sfxGain);
    src.start();
  }

  boost() {
    this.nitro();
    this.blip(520, 0.16, 'sawtooth', 0.1);
    setTimeout(() => this.blip(780, 0.2, 'sawtooth', 0.1), 90);
  }

  fanfare() {
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.blip(f, 0.3, 'triangle', 0.18), i * 130));
  }
}
