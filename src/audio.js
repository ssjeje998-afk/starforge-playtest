// STARFORGE — audio.js
// Procedural WebAudio sound effects. No audio files, no network: every sound
// is a short synthesised blip. AudioContext is created lazily on the first
// user gesture (browsers block audio before interaction).

export class AudioSys {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  /** Call from any user gesture (click / keypress) to unlock audio. */
  unlock() {
    if (!this.ctx) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      } catch (e) {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  /** One short tone. `type` is an oscillator type, `slideTo` an optional end frequency. */
  tone(freq, dur, type = 'sine', vol = 0.12, slideTo = null, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  /** A little two-note chime, pitch rising with the combo multiplier. */
  catchSound(kind, multiplier = 1) {
    const base = { red: 520, blue: 660, gold: 880, green: 740, purple: 440 }[kind] || 520;
    const lift = Math.min(multiplier - 1, 7) * 30;
    this.tone(base + lift, 0.09, 'sine', 0.12);
    this.tone((base + lift) * 1.5, 0.12, 'sine', 0.09, null, 0.06);
  }

  hitSound() {
    this.tone(160, 0.25, 'sawtooth', 0.16, 60);
    this.tone(90, 0.3, 'square', 0.1, 45, 0.03);
  }

  /** A harsh life-lost crash: a low sawtooth plunge + a square thud +
      a high crack — nothing like the soft point chimes, so a lost life
      can never be mistaken for losing points. */
  lifeLostSound() {
    this.tone(320, 0.5, 'sawtooth', 0.22, 50);
    this.tone(140, 0.4, 'square', 0.14, 40, 0.02);
    this.tone(880, 0.18, 'triangle', 0.1, 220, 0);
  }

  /** Two low thumps — the heartbeat at CRITICAL danger. */
  heartbeatSound() {
    this.tone(58, 0.12, 'sine', 0.25, 40);
    this.tone(52, 0.1, 'sine', 0.2, 38, 0.16);
  }

  /** A short two-tone alarm when the danger level rises to CRITICAL. */
  dangerSound() {
    this.tone(660, 0.12, 'square', 0.07, 880);
    this.tone(880, 0.12, 'square', 0.07, 660, 0.14);
  }

  ventSound() {
    this.tone(900, 0.35, 'sine', 0.1, 220);
  }

  powerSound() {
    this.tone(440, 0.1, 'triangle', 0.12);
    this.tone(660, 0.1, 'triangle', 0.12, null, 0.08);
    this.tone(880, 0.16, 'triangle', 0.12, null, 0.16);
  }

  waveClearSound() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((n, i) => this.tone(n, 0.16, 'triangle', 0.12, null, i * 0.09));
  }

  flareSound() {
    this.tone(220, 0.4, 'sawtooth', 0.1, 440);
    this.tone(220, 0.4, 'sawtooth', 0.08, 440, 0.15);
  }

  meltdownSound() {
    this.tone(300, 0.5, 'sawtooth', 0.18, 50);
  }

  gameOverSound() {
    const notes = [392, 330, 262, 196];
    notes.forEach((n, i) => this.tone(n, 0.3, 'triangle', 0.12, null, i * 0.18));
  }

  /** A dull thunk when a volatile core dents the Warden's armor. */
  bossHitSound() {
    this.tone(220, 0.18, 'square', 0.14, 90);
    this.tone(440, 0.1, 'triangle', 0.08, null, 0.05);
  }

  /** A quick high tick for a graze — slag brushing past the ship. */
  grazeSound() {
    this.tone(1200, 0.05, 'sine', 0.07, 1600);
  }

  clickSound() {
    this.tone(700, 0.06, 'sine', 0.08);
  }
}
