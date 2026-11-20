/**
 * Demo mode: 8 ORIGINAL, procedurally generated tunes so the app can be tested without any files.
 * Rendering is pure JS (no Web Audio) and deterministic, so it also runs in Node for tests.
 * All artist/title names are fictional.
 */
import type { TrackKey } from '@musikkduellen/shared';

export interface DemoTrackMeta {
  id: string;
  artist: string;
  title: string;
  categories: string[];
  durationSec: number;
}

export const DEMO_SAMPLE_RATE = 22050;
const SR = DEMO_SAMPLE_RATE;

type Wave = 'sine' | 'square' | 'saw' | 'triangle' | 'pulse';

interface TrackSpec {
  id: string;
  artist: string;
  title: string;
  categories: string[];
  bpm: number;
  /** MIDI note of the tonic. */
  root: number;
  scale: number[];
  /** Scale degree of each bar's chord (0-based), cycled. */
  progression: number[];
  /** Steps per bar (16 = 4/4 in sixteenths, 12 = 3/4). */
  steps: number;
  lead: { wave: Wave; octave: number; amp: number; cutoff: number; density: number; arp?: boolean; vibrato?: number };
  bass: { wave: Wave; pattern: string; amp: number; cutoff: number };
  pad: { wave: Wave; amp: number } | null;
  drums: { kick: string; snare: string; hat: string; swing?: number };
  targetSec: number;
  /** Soft clipping drive on the lead ("distortion"), 1 = clean. */
  drive?: number;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const MIXOLYDIAN = [0, 2, 4, 5, 7, 9, 10];
const HARM_MINOR = [0, 2, 3, 5, 7, 8, 11];

const SPECS: TrackSpec[] = [
  {
    id: 'demo-1',
    artist: 'Fjordsynth',
    title: 'Nordlys over Nesodden',
    categories: ['Demo', 'Elektronisk'],
    bpm: 120,
    root: 57, // A3
    scale: MINOR,
    progression: [0, 5, 2, 6],
    steps: 16,
    lead: { wave: 'saw', octave: 1, amp: 0.22, cutoff: 0.18, density: 0.55, vibrato: 0.004 },
    bass: { wave: 'saw', pattern: 'x.x.x.x.x.x.x.x.', amp: 0.3, cutoff: 0.06 },
    pad: { wave: 'triangle', amp: 0.06 },
    drums: { kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.' },
    targetSec: 48,
  },
  {
    id: 'demo-2',
    artist: 'Kaptein Brunost',
    title: 'Vaffelhjerte',
    categories: ['Demo', 'Pop'],
    bpm: 104,
    root: 55, // G3
    scale: MAJOR,
    progression: [0, 4, 5, 3],
    steps: 16,
    lead: { wave: 'square', octave: 1, amp: 0.13, cutoff: 0.25, density: 0.6 },
    bass: { wave: 'sine', pattern: 'x.....x.x...o...', amp: 0.45, cutoff: 1 },
    pad: { wave: 'sine', amp: 0.07 },
    drums: { kick: 'x.....x.x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
    targetSec: 46,
  },
  {
    id: 'demo-3',
    artist: 'Trollskogen Trio',
    title: 'Grus i skoen',
    categories: ['Demo', 'Rock'],
    bpm: 148,
    root: 52, // E3
    scale: MIXOLYDIAN,
    progression: [0, 6, 3, 0],
    steps: 16,
    lead: { wave: 'saw', octave: 1, amp: 0.2, cutoff: 0.3, density: 0.7 },
    bass: { wave: 'square', pattern: 'xxxxxxxxxxxxxxxx', amp: 0.18, cutoff: 0.05 },
    pad: null,
    drums: { kick: 'x.....x.x.....x.', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
    targetSec: 44,
    drive: 3,
  },
  {
    id: 'demo-4',
    artist: 'Bølgeblikk',
    title: 'Sommer på Hvaler',
    categories: ['Demo', 'Pop'],
    bpm: 92,
    root: 62, // D4
    scale: MAJOR,
    progression: [0, 3, 5, 4],
    steps: 16,
    lead: { wave: 'triangle', octave: 0, amp: 0.3, cutoff: 1, density: 0.45, vibrato: 0.006 },
    bass: { wave: 'triangle', pattern: 'x.......x..x....', amp: 0.45, cutoff: 1 },
    pad: { wave: 'sine', amp: 0.08 },
    drums: { kick: 'x.......x.......', snare: '....x.......x...', hat: '..x...x...x...xx', swing: 0.15 },
    targetSec: 50,
  },
  {
    id: 'demo-5',
    artist: 'Datamaskinen Dagny',
    title: '8-bit Bunad',
    categories: ['Demo', 'Elektronisk'],
    bpm: 156,
    root: 60, // C4
    scale: MAJOR,
    progression: [0, 5, 3, 4],
    steps: 16,
    lead: { wave: 'pulse', octave: 0, amp: 0.12, cutoff: 1, density: 0.75, arp: true },
    bass: { wave: 'triangle', pattern: 'x.x.o.x.x.x.o.x.', amp: 0.45, cutoff: 1 },
    pad: null,
    drums: { kick: 'x.......x.x.....', snare: '....x.......x..x', hat: 'xxxxxxxxxxxxxxxx' },
    targetSec: 42,
  },
  {
    id: 'demo-6',
    artist: 'Nattbussen',
    title: 'Siste avgang fra Grønland',
    categories: ['Demo', 'Elektronisk'],
    bpm: 82,
    root: 53, // F3
    scale: DORIAN,
    progression: [0, 3, 0, 4],
    steps: 16,
    lead: { wave: 'sine', octave: 1, amp: 0.3, cutoff: 1, density: 0.35, vibrato: 0.008 },
    bass: { wave: 'sine', pattern: 'x......x..x.....', amp: 0.55, cutoff: 1 },
    pad: { wave: 'saw', amp: 0.035 },
    drums: { kick: 'x.........x.....', snare: '....x.......x...', hat: 'x.xxx.x.x.xxx.x.', swing: 0.3 },
    targetSec: 52,
  },
  {
    id: 'demo-7',
    artist: 'Høstløv & Hagle',
    title: 'Regn i Bergen',
    categories: ['Demo', 'Rock'],
    bpm: 128,
    root: 59, // B3
    scale: HARM_MINOR,
    progression: [0, 5, 3, 4],
    steps: 16,
    lead: { wave: 'square', octave: 1, amp: 0.15, cutoff: 0.2, density: 0.6 },
    bass: { wave: 'saw', pattern: 'x.x.x.xxx.x.x.xx', amp: 0.25, cutoff: 0.05 },
    pad: { wave: 'saw', amp: 0.03 },
    drums: { kick: 'x...x...x...x.x.', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
    targetSec: 46,
    drive: 2,
  },
  {
    id: 'demo-8',
    artist: 'Gamle Olas Orkester',
    title: 'Vals i vaskekjelleren',
    categories: ['Demo', 'Folk'],
    bpm: 132,
    root: 57, // A3
    scale: MAJOR,
    progression: [0, 0, 4, 4, 3, 0, 4, 0],
    steps: 12,
    lead: { wave: 'triangle', octave: 1, amp: 0.28, cutoff: 1, density: 0.6, vibrato: 0.01 },
    bass: { wave: 'triangle', pattern: 'x...........', amp: 0.5, cutoff: 1 },
    pad: { wave: 'square', amp: 0.035 },
    drums: { kick: 'x...........', snare: '....x...x...', hat: '' },
    targetSec: 50,
  },
];

function barsFor(spec: TrackSpec): number {
  const beatsPerBar = spec.steps / 4;
  const barSec = (beatsPerBar * 60) / spec.bpm;
  return Math.max(8, Math.round(spec.targetSec / barSec / 4) * 4);
}

function lengthSec(spec: TrackSpec): number {
  const beatsPerBar = spec.steps / 4;
  return (barsFor(spec) * beatsPerBar * 60) / spec.bpm + TAIL_SEC;
}

const TAIL_SEC = 1.0;

export const DEMO_TRACKS: DemoTrackMeta[] = SPECS.map((s) => ({
  id: s.id,
  artist: s.artist,
  title: s.title,
  categories: [...s.categories],
  durationSec: Math.round(lengthSec(s)),
}));

export function isDemoTrackId(id: string): boolean {
  return SPECS.some((s) => s.id === id);
}

export function getDemoTrack(id: string): DemoTrackMeta | undefined {
  return DEMO_TRACKS.find((t) => t.id === id);
}

/** Answer keys for the demo tracks (for use with the shared engine/matcher). */
export function demoTrackKeys(): TrackKey[] {
  return DEMO_TRACKS.map((t) => ({ id: t.id, artist: t.artist, title: t.title, categories: [...t.categories] }));
}

// ---------------------------------------------------------------------------
// Synthesis
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStr(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function midiHz(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

/** MIDI note for a scale degree (may be negative or > 6; wraps octaves). */
function degreeMidi(spec: TrackSpec, degree: number): number {
  const n = spec.scale.length;
  const oct = Math.floor(degree / n);
  const idx = ((degree % n) + n) % n;
  return spec.root + oct * 12 + spec.scale[idx]!;
}

interface VoiceOpts {
  wave: Wave;
  amp: number;
  attack: number;
  release: number;
  /** One-pole lowpass coefficient (0..1, 1 = open). */
  cutoff?: number;
  vibrato?: number;
  drive?: number;
  /** Exponential decay rate per second (0 = sustain). */
  decay?: number;
}

const TWO_PI = Math.PI * 2;
const SINE_SIZE = 4096;
const SINE = new Float32Array(SINE_SIZE + 1);
for (let i = 0; i <= SINE_SIZE; i++) SINE[i] = Math.sin((TWO_PI * i) / SINE_SIZE);
/** Fast sine of a phase in [0, 1). */
function sin01(phase: number): number {
  return SINE[(phase * SINE_SIZE) | 0]!;
}

function addNote(buf: Float32Array, start: number, len: number, freq: number, o: VoiceOpts): void {
  const a = Math.max(1, Math.floor(o.attack * SR));
  const r = Math.max(1, Math.floor(o.release * SR));
  const total = len + r;
  const inc = freq / SR;
  const cutoff = o.cutoff ?? 1;
  const decayK = o.decay ? Math.exp(-o.decay / SR) : 1;
  const vibInc = 5.5 / SR;
  let phase = 0;
  let vib = 0;
  let lp = 0;
  let dec = 1;
  const end = Math.min(buf.length, start + total);
  for (let i = Math.max(0, start); i < end; i++) {
    const k = i - start;
    let env = k < a ? k / a : 1;
    if (k >= len) env *= 1 - (k - len) / r;
    env *= dec;
    dec *= decayK;
    let x: number;
    switch (o.wave) {
      case 'sine':
        x = sin01(phase);
        break;
      case 'square':
        x = phase < 0.5 ? 1 : -1;
        break;
      case 'pulse':
        x = phase < 0.25 ? 1 : -1;
        break;
      case 'saw':
        x = 2 * phase - 1;
        break;
      default:
        x = phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase;
    }
    if (cutoff < 1) {
      lp += cutoff * (x - lp);
      x = lp;
    }
    if (o.drive && o.drive > 1) x = Math.tanh(x * o.drive) / Math.tanh(o.drive);
    buf[i]! += x * env * o.amp;
    let f = inc;
    if (o.vibrato) {
      vib += vibInc;
      if (vib >= 1) vib -= 1;
      f *= 1 + o.vibrato * sin01(vib) * Math.min(1, k / (SR * 0.2));
    }
    phase += f;
    if (phase >= 1) phase -= 1;
  }
}

function addKick(buf: Float32Array, start: number, amp: number): void {
  const len = Math.floor(0.3 * SR);
  let phase = 0;
  let pitchEnv = 1;
  let ampEnv = amp;
  const pitchK = Math.exp(-28 / SR);
  const ampK = Math.exp(-11 / SR);
  const end = Math.min(buf.length, start + len);
  for (let i = start; i < end; i++) {
    phase += (48 + 110 * pitchEnv) / SR;
    if (phase >= 1) phase -= 1;
    buf[i]! += sin01(phase) * ampEnv;
    pitchEnv *= pitchK;
    ampEnv *= ampK;
  }
}

function addNoiseHit(buf: Float32Array, start: number, dur: number, amp: number, rng: () => number, highpass: boolean, toneHz = 0): void {
  const len = Math.floor(dur * SR);
  const end = Math.min(buf.length, start + len);
  let prev = 0;
  let lp = 0;
  let env = amp;
  const envK = Math.exp(-5 / dur / SR);
  let tonePhase = 0;
  let toneEnv = 0.5;
  const toneK = Math.exp(-30 / SR);
  for (let i = start; i < end; i++) {
    const n = rng() * 2 - 1;
    let x: number;
    if (highpass) {
      x = n - prev; // crude first-difference highpass
      prev = n;
    } else {
      lp += 0.5 * (n - lp);
      x = lp;
    }
    if (toneHz) {
      tonePhase += toneHz / SR;
      if (tonePhase >= 1) tonePhase -= 1;
      x = x * 0.7 + sin01(tonePhase) * toneEnv;
      toneEnv *= toneK;
    }
    buf[i]! += x * env;
    env *= envK;
  }
}

interface MelodyNote {
  step: number;
  len: number;
  degree: number;
}

/** Generate a 2-bar phrase on an 8th-note grid with a random walk over the scale. */
function makePhrase(spec: TrackSpec, rng: () => number, chordDegs: number[], startDeg: number): MelodyNote[] {
  const notes: MelodyNote[] = [];
  const grid = 2; // eighths
  const stepsTotal = spec.steps * 2;
  let deg = startDeg;
  for (let s = 0; s < stepsTotal; s += grid) {
    const strong = s % spec.steps === 0;
    const onset = strong || rng() < spec.lead.density;
    if (!onset) continue;
    const bar = Math.floor(s / spec.steps);
    const chord = chordDegs[bar % chordDegs.length]!;
    if (strong) {
      // Land on a chord tone near the current position.
      const tones = [chord, chord + 2, chord + 4, chord + 7, chord + 9].filter((d) => d >= 0 && d <= 11);
      deg = tones.reduce((best, d) => (Math.abs(d - deg) < Math.abs(best - deg) ? d : best), tones[0] ?? chord);
    } else {
      const r = rng();
      const move = r < 0.35 ? 1 : r < 0.7 ? -1 : r < 0.8 ? 2 : r < 0.9 ? -2 : 0;
      deg = Math.max(0, Math.min(11, deg + move));
    }
    notes.push({ step: s, len: grid, degree: deg });
  }
  // Extend notes to fill gaps (legato-ish).
  for (let i = 0; i < notes.length; i++) {
    const next = notes[i + 1]?.step ?? stepsTotal;
    notes[i]!.len = Math.min(next - notes[i]!.step, 6);
  }
  return notes;
}

function renderSpec(spec: TrackSpec): Float32Array {
  const rng = mulberry32(hashStr(spec.id));
  const noiseRng = mulberry32(hashStr(spec.id + ':noise'));
  const bars = barsFor(spec);
  const stepSec = 60 / spec.bpm / 4;
  const stepSamples = stepSec * SR;
  const totalSamples = Math.ceil(lengthSec(spec) * SR);
  const buf = new Float32Array(totalSamples);
  const at = (bar: number, step: number, swing = 0) => {
    const s = bar * spec.steps + step;
    const sw = step % 2 === 1 ? swing * stepSamples : 0;
    return Math.floor(s * stepSamples + sw);
  };
  const prog = spec.progression;
  const chordOf = (bar: number) => prog[bar % prog.length]!;

  // Melody phrases: A, B, and a variant of A.
  const phraseA = makePhrase(spec, rng, [chordOf(0), chordOf(1)], 4);
  const phraseA2 = phraseA.slice(0, Math.ceil(phraseA.length / 2)).concat(
    makePhrase(spec, rng, [chordOf(2), chordOf(3)], 4).filter((n) => n.step >= spec.steps),
  );
  const phraseB = makePhrase(spec, rng, [chordOf(2), chordOf(3)], 7);

  const introBars = 2;
  const leadBase = 12 * spec.lead.octave; // octave offset in semitones

  for (let bar = 0; bar < bars; bar++) {
    const chord = chordOf(bar);
    const last = bar === bars - 1;
    const barStart = at(bar, 0);
    const barLen = Math.floor(spec.steps * stepSamples);

    // Pad chord
    if (spec.pad && bar >= 1) {
      for (const d of [chord, chord + 2, chord + 4]) {
        addNote(buf, barStart, barLen, midiHz(degreeMidi(spec, d)), {
          wave: spec.pad.wave,
          amp: spec.pad.amp,
          attack: 0.15,
          release: 0.25,
          cutoff: spec.pad.wave === 'sine' ? 1 : 0.08,
        });
      }
    }

    // Bass
    const bassRoot = degreeMidi(spec, chord) - 24;
    const pat = last ? 'x' + '.'.repeat(spec.steps - 1) : spec.bass.pattern;
    for (let s = 0; s < spec.steps; s++) {
      const ch = pat[s];
      if (ch !== 'x' && ch !== 'o') continue;
      let next = s + 1;
      while (next < spec.steps && pat[next] === '.') next++;
      const lenSteps = last ? spec.steps : Math.min(next - s, 4);
      addNote(buf, at(bar, s), Math.floor(lenSteps * stepSamples * 0.9), midiHz(bassRoot + (ch === 'o' ? 12 : 0)), {
        wave: spec.bass.wave,
        amp: spec.bass.amp,
        attack: 0.005,
        release: 0.04,
        cutoff: spec.bass.cutoff,
        decay: spec.bass.wave === 'sine' || spec.bass.wave === 'triangle' ? 1.5 : 3,
      });
    }

    // Drums
    const d = spec.drums;
    const sw = d.swing ?? 0;
    for (let s = 0; s < spec.steps; s++) {
      if (last && s > 0) break;
      if (d.kick[s] === 'x') addKick(buf, at(bar, s), 0.8);
      if (d.snare[s] === 'x' && bar >= 1) addNoiseHit(buf, at(bar, s, sw), 0.16, 0.35, noiseRng, false, 190);
      if (d.hat[s] === 'x') addNoiseHit(buf, at(bar, s, sw), 0.045, 0.12, noiseRng, true);
    }
    if (last || bar === introBars || (bar > introBars && (bar - introBars) % 8 === 0)) {
      addNoiseHit(buf, barStart, 1.2, 0.18, noiseRng, true); // crash
    }

    // Lead melody
    if (bar < introBars) continue;
    if (last) {
      addNote(buf, barStart, barLen, midiHz(degreeMidi(spec, 7) + leadBase), {
        wave: spec.lead.wave,
        amp: spec.lead.amp,
        attack: 0.01,
        release: 0.6,
        cutoff: spec.lead.cutoff,
        vibrato: spec.lead.vibrato,
        drive: spec.drive,
      });
      continue;
    }
    const rel = bar - introBars;
    const group = Math.floor(rel / 2) % 4; // A, A2, B, A
    const phrase = group === 2 ? phraseB : group === 1 ? phraseA2 : phraseA;
    const half = rel % 2;
    const chorus = Math.floor(rel / 8) % 2 === 1; // every other 8-bar block an octave-ish higher
    const lift = chorus ? 2 : 0;
    for (const n of phrase) {
      if (Math.floor(n.step / spec.steps) !== half) continue;
      const step = n.step % spec.steps;
      const midi = degreeMidi(spec, n.degree + lift) + leadBase;
      const lenSamp = Math.floor(n.len * stepSamples * 0.92);
      const opts: VoiceOpts = {
        wave: spec.lead.wave,
        amp: spec.lead.amp,
        attack: 0.008,
        release: 0.05,
        cutoff: spec.lead.cutoff,
        vibrato: spec.lead.vibrato,
        drive: spec.drive,
        decay: spec.lead.wave === 'triangle' || spec.lead.wave === 'sine' ? 1.2 : 0.6,
      };
      if (spec.lead.arp) {
        // Chiptune arpeggio: cycle root/third/fifth of the melody note on 32nd notes.
        const sub = Math.max(1, Math.floor(stepSamples / 2));
        const offs = [0, 4, 7];
        for (let k = 0, p = 0; p < lenSamp; k++, p += sub) {
          addNote(buf, at(bar, step) + p, Math.min(sub, lenSamp - p), midiHz(midi + offs[k % 3]!), { ...opts, release: 0.005, decay: 0 });
        }
      } else {
        addNote(buf, at(bar, step), lenSamp, midiHz(midi), opts);
      }
    }
  }

  // Short fade-in / fade-out and normalisation.
  const fadeIn = Math.floor(0.01 * SR);
  for (let i = 0; i < fadeIn && i < buf.length; i++) buf[i]! *= i / fadeIn;
  const fadeOut = Math.floor(0.4 * SR);
  for (let i = 0; i < fadeOut; i++) {
    const j = buf.length - 1 - i;
    if (j < 0) break;
    buf[j]! *= i / fadeOut;
  }
  let peak = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = Math.abs(buf[i]!);
    if (v > peak) peak = v;
  }
  const gain = peak > 0 ? 0.89 / peak : 1;
  for (let i = 0; i < buf.length; i++) buf[i]! *= gain;
  return buf;
}

/** Encode mono float samples (-1..1) as 16-bit PCM WAV. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array<ArrayBuffer> {
  const dataBytes = samples.length * 2;
  const ab = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(ab);
  const str = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true); // fmt chunk size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true); // byte rate
  v.setUint16(32, 2, true); // block align
  v.setUint16(34, 16, true); // bits per sample
  str(36, 'data');
  v.setUint32(40, dataBytes, true);
  let off = 44;
  for (let i = 0; i < samples.length; i++, off += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    v.setInt16(off, Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), true);
  }
  return new Uint8Array(ab);
}

/** Render a demo track as a WAV file (deterministic). Throws for unknown ids. */
export function renderDemoTrackWav(id: string): Uint8Array<ArrayBuffer> {
  const spec = SPECS.find((s) => s.id === id);
  if (!spec) throw new Error(`Ukjent demolåt: ${id}`);
  return encodeWav(renderSpec(spec), SR);
}

const urlCache = new Map<string, string>();

/** Object URL (audio/wav) for a demo track; rendered once and cached. Browser only. */
export function demoTrackUrl(id: string): string {
  const cached = urlCache.get(id);
  if (cached) return cached;
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof Blob === 'undefined') {
    throw new Error('Demomusikk krever en nettleser.');
  }
  const bytes = renderDemoTrackWav(id);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  urlCache.set(id, url);
  return url;
}

/** Free all cached object URLs (e.g. when leaving demo mode). */
export function revokeDemoTrackUrls(): void {
  for (const url of urlCache.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* ignore */
    }
  }
  urlCache.clear();
}
