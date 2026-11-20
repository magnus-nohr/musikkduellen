/**
 * Original, synthesised sound effects (Web Audio only – no sample files, no copyrighted material).
 * Every entry point is defensive: if Web Audio is unavailable (Node/tests, very old browsers)
 * calls are silently ignored.
 */

export type SfxName = 'buzz' | 'correct' | 'wrong' | 'steal' | 'setPoint' | 'setWon' | 'matchWon' | 'start' | 'reveal' | 'tick';

type AudioContextCtor = typeof AudioContext;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let enabled = true;
let volume = 0.7;
let fanfareEnabled = true;
let failed = false;

function getCtx(): AudioContext | null {
  if (ctx) return ctx;
  if (failed) return null;
  try {
    if (typeof window === 'undefined') return null;
    const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) {
      failed = true;
      return null;
    }
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = volume;
    // Gentle limiter so stacked voices never clip.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 6;
    comp.ratio.value = 8;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    master.connect(comp);
    comp.connect(ctx.destination);
    return ctx;
  } catch {
    failed = true;
    ctx = null;
    return null;
  }
}

function getNoise(c: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === c.sampleRate) return noiseBuffer;
  const len = Math.floor(c.sampleRate * 1.0);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  let seed = 12345;
  for (let i = 0; i < len; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    data[i] = (seed / 0x7fffffff) * 2 - 1;
  }
  noiseBuffer = buf;
  return buf;
}

const NOTE: Record<string, number> = {};
{
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  for (let oct = 1; oct <= 7; oct++) {
    names.forEach((n, i) => {
      const midi = (oct + 1) * 12 + i;
      NOTE[`${n}${oct}`] = 440 * Math.pow(2, (midi - 69) / 12);
    });
  }
}
function hz(note: string): number {
  return NOTE[note] ?? 440;
}

interface ToneOpts {
  type?: OscillatorType;
  gain?: number;
  attack?: number;
  release?: number;
  detune?: number;
  /** End frequency for a glide. */
  glideTo?: number;
  filter?: { type?: BiquadFilterType; from: number; peak?: number; to?: number; q?: number };
  vibrato?: { rate: number; depth: number };
}

/** Schedule one oscillator voice with an ADSR-ish envelope. */
function tone(c: AudioContext, out: AudioNode, freq: number, start: number, dur: number, o: ToneOpts = {}): void {
  const osc = c.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(freq, start);
  if (o.glideTo) osc.frequency.exponentialRampToValueAtTime(o.glideTo, start + dur);
  if (o.detune) osc.detune.value = o.detune;
  const g = c.createGain();
  const peak = o.gain ?? 0.3;
  const a = o.attack ?? 0.01;
  const r = o.release ?? Math.min(0.3, dur * 0.5);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(peak, start + a);
  g.gain.setValueAtTime(peak, Math.max(start + a, start + dur - r));
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  let node: AudioNode = osc;
  if (o.filter) {
    const f = c.createBiquadFilter();
    f.type = o.filter.type ?? 'lowpass';
    f.Q.value = o.filter.q ?? 1;
    f.frequency.setValueAtTime(o.filter.from, start);
    if (o.filter.peak) f.frequency.exponentialRampToValueAtTime(o.filter.peak, start + Math.max(a, 0.04) + 0.02);
    if (o.filter.to) f.frequency.exponentialRampToValueAtTime(o.filter.to, start + dur);
    node.connect(f);
    node = f;
  }
  if (o.vibrato) {
    const lfo = c.createOscillator();
    const lg = c.createGain();
    lfo.frequency.value = o.vibrato.rate;
    lg.gain.value = o.vibrato.depth;
    lfo.connect(lg);
    lg.connect(osc.frequency);
    lfo.start(start + 0.15);
    lfo.stop(start + dur + 0.05);
  }
  node.connect(g);
  g.connect(out);
  osc.start(start);
  osc.stop(start + dur + 0.05);
}

/** Filtered noise burst (hats, snares, cymbals). */
function noise(c: AudioContext, out: AudioNode, start: number, dur: number, o: { gain?: number; type?: BiquadFilterType; freq?: number; q?: number } = {}): void {
  const src = c.createBufferSource();
  src.buffer = getNoise(c);
  const f = c.createBiquadFilter();
  f.type = o.type ?? 'highpass';
  f.frequency.value = o.freq ?? 6000;
  f.Q.value = o.q ?? 0.7;
  const g = c.createGain();
  const peak = o.gain ?? 0.2;
  g.gain.setValueAtTime(peak, start);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  src.connect(f);
  f.connect(g);
  g.connect(out);
  src.start(start, Math.random() * 0.5);
  src.stop(start + dur + 0.02);
}

/** Sine "kick"/timpani: pitch drop with fast decay. */
function drum(c: AudioContext, out: AudioNode, start: number, o: { from?: number; to?: number; dur?: number; gain?: number } = {}): void {
  const osc = c.createOscillator();
  const g = c.createGain();
  const dur = o.dur ?? 0.35;
  osc.frequency.setValueAtTime(o.from ?? 160, start);
  osc.frequency.exponentialRampToValueAtTime(o.to ?? 45, start + dur * 0.6);
  g.gain.setValueAtTime(o.gain ?? 0.7, start);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(g);
  g.connect(out);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

/** Brass-ish stab: three detuned saws through an opening lowpass with gentle vibrato. */
function brass(c: AudioContext, out: AudioNode, freq: number, start: number, dur: number, gain = 0.12): void {
  for (const det of [-7, 0, 7]) {
    tone(c, out, freq, start, dur, {
      type: 'sawtooth',
      gain: gain / 1.6,
      attack: 0.04,
      release: Math.min(0.25, dur * 0.4),
      detune: det,
      filter: { from: 350, peak: 2600, to: 1100, q: 1.2 },
      vibrato: dur > 0.4 ? { rate: 5.5, depth: freq * 0.006 } : undefined,
    });
  }
}

function chord(c: AudioContext, out: AudioNode, notes: string[], start: number, dur: number, gain = 0.1): void {
  for (const n of notes) brass(c, out, hz(n), start, dur, gain);
}

function bell(c: AudioContext, out: AudioNode, freq: number, start: number, dur = 1.2, gain = 0.18): void {
  tone(c, out, freq, start, dur, { type: 'sine', gain, attack: 0.005, release: dur * 0.9 });
  tone(c, out, freq * 2.76, start, dur * 0.5, { type: 'sine', gain: gain * 0.25, attack: 0.003, release: dur * 0.45 });
  tone(c, out, freq * 5.4, start, dur * 0.25, { type: 'sine', gain: gain * 0.1, attack: 0.002, release: dur * 0.2 });
}

// ---------------------------------------------------------------------------
// The effects
// ---------------------------------------------------------------------------

type Synth = (c: AudioContext, out: AudioNode, t: number) => void;

const chime: Synth = (c, out, t) => {
  bell(c, out, hz('E5'), t, 1.0);
  bell(c, out, hz('G5'), t + 0.12, 1.0);
  bell(c, out, hz('C6'), t + 0.24, 1.4);
};

const SYNTHS: Record<SfxName, Synth> = {
  buzz: (c, out, t) => {
    // Classic game-show buzzer: two dissonant squares, slightly filtered.
    tone(c, out, 110, t, 0.45, { type: 'square', gain: 0.18, attack: 0.005, release: 0.05, filter: { from: 1800 } });
    tone(c, out, 116.5, t, 0.45, { type: 'sawtooth', gain: 0.14, attack: 0.005, release: 0.05, filter: { from: 1500 } });
  },
  correct: (c, out, t) => {
    tone(c, out, hz('C5'), t, 0.12, { type: 'triangle', gain: 0.28 });
    tone(c, out, hz('E5'), t + 0.09, 0.12, { type: 'triangle', gain: 0.28 });
    tone(c, out, hz('G5'), t + 0.18, 0.14, { type: 'triangle', gain: 0.28 });
    bell(c, out, hz('C6'), t + 0.27, 0.7, 0.2);
  },
  wrong: (c, out, t) => {
    tone(c, out, hz('D#3'), t, 0.28, { type: 'sawtooth', gain: 0.18, filter: { from: 900 } });
    tone(c, out, hz('A2'), t + 0.26, 0.5, { type: 'sawtooth', gain: 0.18, glideTo: hz('G2'), filter: { from: 800, to: 300 } });
  },
  steal: (c, out, t) => {
    tone(c, out, 300, t, 0.25, { type: 'square', gain: 0.1, glideTo: 1200, filter: { from: 2500 } });
    [0, 1, 2].forEach((i) => tone(c, out, hz(['A5', 'C6', 'E6'][i]!), t + 0.26 + i * 0.08, 0.1, { type: 'square', gain: 0.09, filter: { from: 4000 } }));
  },
  setPoint: (c, out, t) => {
    // Tense pulse: repeated low note + rising tremolo.
    for (let i = 0; i < 4; i++) drum(c, out, t + i * 0.22, { from: 110, to: 55, dur: 0.2, gain: 0.5 });
    tone(c, out, hz('E4'), t, 0.9, { type: 'sawtooth', gain: 0.07, glideTo: hz('B4'), filter: { from: 600, to: 2200 }, vibrato: { rate: 9, depth: 8 } });
    bell(c, out, hz('B5'), t + 0.9, 0.6, 0.15);
  },
  setWon: (c, out, t) => {
    // Short original fanfare (~2.5 s): pickup triplet → held major chord → plagal close.
    brass(c, out, hz('G4'), t, 0.14, 0.14);
    brass(c, out, hz('G4'), t + 0.16, 0.14, 0.14);
    brass(c, out, hz('A4'), t + 0.32, 0.14, 0.14);
    chord(c, out, ['C4', 'E4', 'G4', 'C5'], t + 0.5, 0.75, 0.09);
    chord(c, out, ['F4', 'A4', 'C5'], t + 1.25, 0.35, 0.09);
    chord(c, out, ['C4', 'E4', 'G4', 'C5', 'E5'], t + 1.6, 0.9, 0.09);
    drum(c, out, t + 0.5, { from: 130, to: 60, dur: 0.5, gain: 0.5 });
    drum(c, out, t + 1.6, { from: 130, to: 60, dur: 0.6, gain: 0.55 });
    noise(c, out, t + 1.6, 0.9, { gain: 0.06, freq: 7000 });
  },
  matchWon: (c, out, t) => {
    // Bigger triumphant fanfare (~5 s) with timpani and cymbal hits.
    const roll = (at: number, n: number) => {
      for (let i = 0; i < n; i++) drum(c, out, at + i * 0.06, { from: 95, to: 70, dur: 0.12, gain: 0.18 + (i / n) * 0.3 });
    };
    roll(t, 10);
    const line: Array<[string, number, number]> = [
      ['C5', 0.65, 0.16],
      ['C5', 0.83, 0.16],
      ['D5', 1.01, 0.16],
      ['E5', 1.19, 0.5],
      ['G5', 1.72, 0.35],
      ['E5', 2.1, 0.2],
      ['F5', 2.33, 0.2],
      ['G5', 2.56, 0.5],
    ];
    for (const [n, at, d] of line) brass(c, out, hz(n), t + at, d, 0.13);
    chord(c, out, ['C3', 'G3', 'C4', 'E4'], t + 1.19, 0.5, 0.06);
    chord(c, out, ['F3', 'C4', 'F4', 'A4'], t + 2.1, 0.43, 0.06);
    chord(c, out, ['G3', 'D4', 'G4', 'B4'], t + 2.56, 0.5, 0.06);
    // Final big chord with shimmer.
    chord(c, out, ['C3', 'C4', 'E4', 'G4', 'C5', 'E5', 'G5'], t + 3.1, 1.85, 0.075);
    [0.65, 1.19, 2.1, 2.56].forEach((at) => drum(c, out, t + at, { from: 150, to: 55, dur: 0.45, gain: 0.55 }));
    roll(t + 2.85, 4);
    drum(c, out, t + 3.1, { from: 160, to: 45, dur: 1.0, gain: 0.8 });
    noise(c, out, t + 3.1, 1.8, { gain: 0.12, freq: 5000 });
    noise(c, out, t + 1.19, 0.6, { gain: 0.06, freq: 7000 });
    ['C6', 'E6', 'G6', 'C7'].forEach((n, i) => bell(c, out, hz(n), t + 3.3 + i * 0.12, 1.4, 0.07));
  },
  start: (c, out, t) => {
    tone(c, out, 220, t, 0.5, { type: 'sawtooth', gain: 0.08, glideTo: 880, filter: { from: 400, to: 4000 } });
    noise(c, out, t, 0.5, { gain: 0.04, type: 'bandpass', freq: 2000, q: 2 });
    chord(c, out, ['D4', 'F#4', 'A4', 'D5'], t + 0.5, 0.6, 0.08);
    drum(c, out, t + 0.5, { gain: 0.6 });
  },
  reveal: (c, out, t) => {
    ['G4', 'B4', 'D5', 'G5', 'B5'].forEach((n, i) => bell(c, out, hz(n), t + i * 0.07, 0.9, 0.12));
    noise(c, out, t, 0.8, { gain: 0.03, freq: 9000 });
  },
  tick: (c, out, t) => {
    tone(c, out, 1800, t, 0.03, { type: 'square', gain: 0.08, attack: 0.001, release: 0.02, filter: { from: 4000 } });
  },
};

export const sfx = {
  play(name: SfxName): void {
    if (!enabled) return;
    try {
      const c = getCtx();
      if (!c || !master) return;
      if (c.state === 'suspended') c.resume().catch(() => undefined);
      const t = c.currentTime + 0.02;
      const isFanfare = name === 'setWon' || name === 'matchWon';
      const synth = isFanfare && !fanfareEnabled ? chime : SYNTHS[name];
      synth?.(c, master, t);
    } catch {
      /* never throw from sound effects */
    }
  },
  setEnabled(b: boolean): void {
    enabled = b;
  },
  setVolume(v: number): void {
    volume = Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0.7));
    try {
      if (ctx && master) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.02);
    } catch {
      /* ignore */
    }
  },
  setFanfareEnabled(b: boolean): void {
    fanfareEnabled = b;
  },
  /** Call from a user gesture to create/resume the AudioContext. */
  unlock(): void {
    try {
      const c = getCtx();
      if (c && c.state === 'suspended') c.resume().catch(() => undefined);
    } catch {
      /* ignore */
    }
  },
  get enabled(): boolean {
    return enabled;
  },
};

/** Approximate duration of each effect in seconds (for UI timing). */
export const SFX_DURATION: Record<SfxName, number> = {
  buzz: 0.5,
  correct: 1.0,
  wrong: 0.8,
  steal: 0.6,
  setPoint: 1.5,
  setWon: 2.5,
  matchWon: 5.0,
  start: 1.1,
  reveal: 1.2,
  tick: 0.05,
};
