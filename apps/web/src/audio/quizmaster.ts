/**
 * The digital quizmaster voice, built on the browser's speechSynthesis.
 * If speech synthesis is missing or disabled, every call is a no-op – the UI always shows the text too.
 */

const NORWEGIAN_LANGS = ['nb-no', 'no-no', 'nn-no'];
const MAX_CHUNK = 180;

function synth(): SpeechSynthesis | null {
  if (typeof window === 'undefined') return null;
  return window.speechSynthesis ?? null;
}

export function isNorwegianVoice(v: { lang: string }): boolean {
  const l = (v.lang ?? '').toLowerCase().replace('_', '-');
  return NORWEGIAN_LANGS.includes(l) || l.startsWith('nb') || l.startsWith('no') || l.startsWith('nn');
}

/** Best Norwegian voice: prefer bokmål, then local voices, then anything Norwegian. */
export function pickNorwegianVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const nor = voices.filter(isNorwegianVoice);
  if (!nor.length) return null;
  const score = (v: SpeechSynthesisVoice) => {
    const l = v.lang.toLowerCase().replace('_', '-');
    let s = 0;
    if (l === 'nb-no') s += 4;
    else if (l === 'no-no' || l.startsWith('nb') || l.startsWith('no')) s += 3;
    if (/google|natural|neural|online/i.test(v.name)) s += 2;
    if (v.localService) s += 1;
    return s;
  };
  return [...nor].sort((a, b) => score(b) - score(a))[0] ?? null;
}

/** Split long text into sentence-ish chunks (Chrome stalls on long utterances). */
export function splitForSpeech(text: string, max = MAX_CHUNK): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= max) return [clean];
  const sentences = clean.match(/[^.!?…]+[.!?…]*\s*/g) ?? [clean];
  const out: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if ((cur + s).length > max && cur) {
      out.push(cur.trim());
      cur = '';
    }
    if (s.length > max) {
      // Hard split on commas/spaces.
      const words = s.split(' ');
      for (const w of words) {
        if ((cur + ' ' + w).length > max && cur) {
          out.push(cur.trim());
          cur = '';
        }
        cur += (cur ? ' ' : '') + w;
      }
    } else {
      cur += s;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export class Quizmaster {
  private enabled = true;
  private voiceURI: string | null = null;
  private voices: SpeechSynthesisVoice[] = [];
  private queue: string[] = [];
  private current: SpeechSynthesisUtterance | null = null;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private resumeTimer: ReturnType<typeof setInterval> | null = null;
  private _speaking = false;
  private readonly onSpeakingChange?: (speaking: boolean) => void;
  private voicesListener: (() => void) | null = null;
  private rate = 1.05;
  private pitch = 1.0;

  constructor(opts?: { onSpeakingChange?: (speaking: boolean) => void }) {
    this.onSpeakingChange = opts?.onSpeakingChange;
    const s = synth();
    if (s) {
      this.refreshVoices();
      // Chrome loads voices asynchronously.
      this.voicesListener = () => this.refreshVoices();
      try {
        s.addEventListener?.('voiceschanged', this.voicesListener);
      } catch {
        /* old Safari */
      }
    }
  }

  isSupported(): boolean {
    return synth() !== null && typeof SpeechSynthesisUtterance !== 'undefined';
  }

  setEnabled(b: boolean): void {
    this.enabled = b;
    if (!b) this.cancel();
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  setRate(rate: number): void {
    this.rate = Math.min(2, Math.max(0.5, rate));
  }

  setPitch(pitch: number): void {
    this.pitch = Math.min(2, Math.max(0, pitch));
  }

  get speaking(): boolean {
    return this._speaking;
  }

  listVoices(): SpeechSynthesisVoice[] {
    this.refreshVoices();
    return [...this.voices];
  }

  /** Voices that sound Norwegian (for a settings dropdown). */
  listNorwegianVoices(): SpeechSynthesisVoice[] {
    return this.listVoices().filter(isNorwegianVoice);
  }

  hasNorwegianVoice(): boolean {
    return this.listNorwegianVoices().length > 0;
  }

  setVoice(voiceURI: string | null): void {
    this.voiceURI = voiceURI;
  }

  say(text: string, opts?: { interrupt?: boolean }): void {
    if (!this.enabled || !this.isSupported()) return;
    const parts = splitForSpeech(text);
    if (!parts.length) return;
    if (opts?.interrupt) this.cancel();
    this.queue.push(...parts);
    if (!this.current) this.next();
  }

  cancel(): void {
    this.queue = [];
    const cur = this.current;
    this.current = null;
    this.clearTimers();
    const s = synth();
    if (s) {
      try {
        s.cancel();
      } catch {
        /* ignore */
      }
    }
    if (cur) cur.onend = cur.onerror = null;
    this.setSpeaking(false);
  }

  dispose(): void {
    this.cancel();
    const s = synth();
    if (s && this.voicesListener) {
      try {
        s.removeEventListener?.('voiceschanged', this.voicesListener);
      } catch {
        /* ignore */
      }
    }
  }

  private refreshVoices(): void {
    const s = synth();
    if (!s) return;
    try {
      const v = s.getVoices();
      if (v && v.length) this.voices = v;
    } catch {
      /* ignore */
    }
  }

  private chooseVoice(): SpeechSynthesisVoice | null {
    this.refreshVoices();
    if (this.voiceURI) {
      const chosen = this.voices.find((v) => v.voiceURI === this.voiceURI);
      if (chosen) return chosen;
    }
    return pickNorwegianVoice(this.voices);
  }

  private next(): void {
    const s = synth();
    const text = this.queue.shift();
    if (!s || text === undefined) {
      this.current = null;
      this.setSpeaking(false);
      return;
    }
    let u: SpeechSynthesisUtterance;
    try {
      u = new SpeechSynthesisUtterance(text);
    } catch {
      this.current = null;
      this.queue = [];
      this.setSpeaking(false);
      return;
    }
    const voice = this.chooseVoice();
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    } else {
      u.lang = 'nb-NO';
    }
    u.rate = this.rate;
    u.pitch = this.pitch;
    u.volume = 1;

    const finish = () => {
      if (this.current !== u) return;
      this.clearTimers();
      this.current = null;
      if (this.queue.length) this.next();
      else this.setSpeaking(false);
    };
    u.onend = finish;
    u.onerror = finish;
    u.onstart = () => this.setSpeaking(true);

    this.current = u;
    this.setSpeaking(true);
    // Watchdog: some engines never fire onend.
    this.watchdog = setTimeout(() => {
      if (this.current !== u) return;
      try {
        s.cancel();
      } catch {
        /* ignore */
      }
      finish();
    }, text.length * 120 + 3000);
    // Chrome pauses long-running synthesis after ~15 s; periodic resume() keeps it alive.
    this.resumeTimer = setInterval(() => {
      try {
        if (s.paused) s.resume();
      } catch {
        /* ignore */
      }
    }, 5000);
    try {
      // Chrome sometimes gets stuck in paused state after tab switches.
      if (s.paused) s.resume();
      s.speak(u);
    } catch {
      finish();
    }
  }

  private clearTimers(): void {
    if (this.watchdog) clearTimeout(this.watchdog);
    if (this.resumeTimer) clearInterval(this.resumeTimer);
    this.watchdog = null;
    this.resumeTimer = null;
  }

  private setSpeaking(b: boolean): void {
    if (this._speaking === b) return;
    this._speaking = b;
    try {
      this.onSpeakingChange?.(b);
    } catch (e) {
      console.error(e);
    }
  }
}
