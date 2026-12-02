// STARFORGE — music.js
// Procedural background music: a looping synthwave groove (bass + arpeggio
// + pad + lead melody), synthesized with WebAudio. No audio files, no
// network, no clock reads from the game: the music never touches game state
// or the seeded RNG, so a run stays reproducible.
// The music has its own gain node, separate from the SFX path in audio.js,
// so the music toggle never touches sound effects (and the SFX mute never
// touches the music). The scheduler is a 16th-note step sequencer: 64 steps
// = 4 bars at 100 BPM, chord progression Am — F — C — G.

const BPM = 100;
const STEP_DUR = 60 / BPM / 4; // one 16th note, in seconds
const STEPS = 64; // 4 bars x 16 steps per loop
const LOOKAHEAD = 0.12; // seconds of audio scheduled ahead of time
const TICK_MS = 30;
const MUSIC_LEVEL = 0.5; // master level of the music gain node

// Chord progression: Am — F — C — G, one bar each. Frequencies in Hz.
const CHORDS = [
  { // Am
    bass: 55.00, // A1
    arp: [220.00, 261.63, 329.63, 440.00], // A3 C4 E4 A4
    pad: [220.00, 261.63, 329.63],
  },
  { // F
    bass: 43.65, // F1
    arp: [174.61, 220.00, 261.63, 349.23], // F3 A3 C4 F4
    pad: [174.61, 220.00, 261.63],
  },
  { // C
    bass: 65.41, // C2
    arp: [261.63, 329.63, 392.00, 523.25], // C4 E4 G4 C5
    pad: [261.63, 329.63, 392.00],
  },
  { // G
    bass: 49.00, // G1
    arp: [196.00, 246.94, 293.66, 392.00], // G3 B3 D4 G4
    pad: [196.00, 246.94, 293.66],
  },
];

// Lead melody: one note per 8th note (32 eighths over the 4-bar loop).
// 0 = rest. A-minor synthwave phrase.
const MELODY = [
  440.00, 523.25, 659.25, 523.25, 440.00, 523.25, 659.25, 880.00,
  440.00, 523.25, 698.46, 659.25, 587.33, 523.25, 440.00, 392.00,
  392.00, 523.25, 659.25, 783.99, 659.25, 523.25, 659.25, 587.33,
  493.88, 587.33, 783.99, 587.33, 493.88, 392.00, 440.00, 0,
];

export class MusicSys {
  constructor(audioSys) {
    this.audio = audioSys; // AudioSys (owns the AudioContext)
    this.enabled = true; // user preference (persisted by main.js)
    this.playing = false; // actually sounding right now
    this.gain = null; // GainNode for all music (own path to destination)
    this.timer = null;
    this.step = 0;
    this.nextTime = 0;
    this.tempoMult = 1; // danger speeds the music up (set by main.js each frame)
  }

  /** Danger speeds the music up: 1 = normal, 1.12 = DANGER, 1.28 = CRITICAL. */
  setTempo(mult) {
    this.tempoMult = mult;
  }

  /** Create the music gain node once the AudioContext exists. */
  ensureGain() {
    const ctx = this.audio.ctx;
    if (!ctx || this.gain) return;
    this.gain = ctx.createGain();
    this.gain.gain.value = this.playing ? MUSIC_LEVEL : 0;
    this.gain.connect(ctx.destination);
  }

  /** One music note: oscillator -> short envelope -> music gain. */
  note(freq, dur, type, vol, t0, slideTo = null) {
    const ctx = this.audio.ctx;
    if (!ctx || !this.gain) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.gain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  /** A soft pad chord tone: slow attack, long release. */
  padNote(freq, dur, t0) {
    const ctx = this.audio.ctx;
    if (!ctx || !this.gain) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.028, t0 + 0.5);
    g.gain.setValueAtTime(0.028, t0 + dur - 0.6);
    g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.gain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  /** Schedule one 16th-note step at audio time t. */
  scheduleStep(step, t) {
    const bar = Math.floor(step / 16);
    const inBar = step % 16;
    const chord = CHORDS[bar];
    // Bass: 8th-note pulse, octave lift on the last 8th of the bar.
    if (step % 2 === 0) {
      const f = inBar === 14 ? chord.bass * 2 : chord.bass;
      this.note(f, 0.22, 'sawtooth', 0.085, t);
    }
    // Arpeggio: 16th-note shimmer cycling the chord tones.
    this.note(chord.arp[step % 4], 0.13, 'triangle', 0.038, t);
    // Pad: one soft chord at the top of each bar.
    if (inBar === 0) {
      for (const f of chord.pad) this.padNote(f, 2.3, t);
    }
    // Lead melody: one note per 8th note.
    if (step % 2 === 0) {
      const m = MELODY[Math.floor(step / 2)];
      if (m) this.note(m, 0.28, 'sine', 0.06, t);
    }
  }

  /** The lookahead scheduler tick (called on an interval). */
  tick() {
    const ctx = this.audio.ctx;
    if (!ctx || !this.playing) return;
    if (ctx.state !== 'running') return;
    // If we fell behind (tab was hidden), skip ahead instead of bursting.
    if (this.nextTime < ctx.currentTime - 0.1) {
      this.nextTime = ctx.currentTime + 0.05;
    }
    while (this.nextTime < ctx.currentTime + LOOKAHEAD) {
      this.scheduleStep(this.step, this.nextTime);
      this.nextTime += STEP_DUR / this.tempoMult;
      this.step = (this.step + 1) % STEPS;
    }
  }

  /** Start the loop (from the top). No-op if there is no audio context yet. */
  start() {
    const ctx = this.audio.ctx;
    if (!ctx || this.playing) return;
    this.ensureGain();
    if (ctx.state !== 'running') return;
    this.playing = true;
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.06;
    if (this.gain) this.gain.gain.setTargetAtTime(MUSIC_LEVEL, ctx.currentTime, 0.05);
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  /** Stop the loop now (quick fade so it never clicks). */
  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    const ctx = this.audio.ctx;
    if (ctx && this.gain) this.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
    this.playing = false;
  }

  /** Turn the music on/off. Returns the new enabled state. */
  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) this.start();
    else this.stop();
    return this.enabled;
  }

  /** Called every frame from the game loop: start the music as soon as the
      AudioContext is running (i.e. after the first user gesture), if the
      user has it enabled. */
  maybeStart() {
    if (this.enabled && !this.playing) this.start();
  }
}
