// SUNSPROUT — audio.js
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

  /** Planting: a soft plip, low to high. */
  plantSound() {
    this.tone(300, 0.08, 'sine', 0.12, 520);
  }

  /** Watering: a splashy falling glissando. */
  waterSound() {
    this.tone(700, 0.28, 'sine', 0.1, 240);
    this.tone(900, 0.2, 'sine', 0.06, 320, 0.05);
  }

  /** Harvest: a bright two-note chime, higher for a bigger payout. */
  harvestSound(value = 10) {
    const lift = Math.min(value, 55) * 6;
    this.tone(660 + lift, 0.1, 'triangle', 0.12);
    this.tone(990 + lift, 0.16, 'triangle', 0.1, null, 0.08);
  }

  /** Squashing a pest: a dull squish. */
  squishSound() {
    this.tone(220, 0.12, 'square', 0.12, 70);
  }

  /** Selling: coins clinking. */
  sellSound() {
    this.tone(1200, 0.07, 'sine', 0.1);
    this.tone(1500, 0.07, 'sine', 0.1, null, 0.07);
    this.tone(1800, 0.1, 'sine', 0.09, null, 0.14);
  }

  /** A crop ripening overnight: a gentle rising note. */
  matureSound() {
    this.tone(520, 0.14, 'sine', 0.08, 780);
  }

  /** A crop withering: a sad falling note. */
  witherSound() {
    this.tone(330, 0.3, 'sawtooth', 0.08, 110);
  }

  /** Day end: a short evening jingle. */
  dayEndSound() {
    const notes = [523, 659, 784];
    notes.forEach((n, i) => this.tone(n, 0.14, 'triangle', 0.1, null, i * 0.09));
  }

  /** Winning the season: a full little fanfare. */
  winSound() {
    const notes = [523, 659, 784, 1047, 1319];
    notes.forEach((n, i) => this.tone(n, 0.2, 'triangle', 0.12, null, i * 0.12));
  }

  gameOverSound() {
    const notes = [392, 330, 262, 196];
    notes.forEach((n, i) => this.tone(n, 0.3, 'triangle', 0.12, null, i * 0.18));
  }

  clickSound() {
    this.tone(700, 0.06, 'sine', 0.08);
  }
}
