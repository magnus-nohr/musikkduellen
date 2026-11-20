/**
 * Speech recognition via the browser's Web Speech API (SpeechRecognition / webkitSpeechRecognition).
 *
 * PRIVACY: In Chrome (and Edge) the Web Speech API is server based – the microphone audio is sent to
 * Google's (or Microsoft's) speech servers for recognition. The UI shows a privacy notice before the
 * microphone is enabled. Firefox has no SpeechRecognition; Safari's support varies.
 *
 * Chrome stops recognition after silence, network hiccups or ~60 s, so we auto-restart with backoff
 * as long as the provider should be running.
 */
import type { SpeechProvider, SpeechResult, SpeechStatus } from './types';

// Minimal typings (the DOM lib does not ship SpeechRecognition types everywhere).
interface SRAlternative {
  transcript: string;
  confidence: number;
}
interface SRResult {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SRAlternative;
}
interface SRResultList {
  readonly length: number;
  [index: number]: SRResult;
}
interface SREvent {
  resultIndex: number;
  results: SRResultList;
}
interface SRErrorEvent {
  error: string;
  message?: string;
}
export interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((e: SRErrorEvent) => void) | null;
  onresult: ((e: SREvent) => void) | null;
}
export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const BACKOFF_START = 300;
const BACKOFF_MAX = 3000;
const START_TIMEOUT_MS = 5000;

export const SPEECH_MESSAGES = {
  denied: 'Mikrofontilgang ble avslått. Tillat mikrofonen i nettleserens adressefelt, eller bruk buzzer.',
  network: 'Talegjenkjenning mistet nettverksforbindelsen – prøver igjen…',
  noMic: 'Fant ingen mikrofon',
  language: 'Nettleseren støtter ikke talegjenkjenning på norsk.',
  unsupported: 'Talegjenkjenning støttes ikke i denne nettleseren. Bruk buzzer, eller åpne i Chrome/Edge.',
  generic: 'Talegjenkjenningen stoppet uventet – prøver igjen…',
} as const;

export class WebSpeechProvider implements SpeechProvider {
  readonly name = 'webspeech';
  private rec: SpeechRecognitionLike | null = null;
  private lang = 'nb-NO';
  private shouldRun = false;
  private backoff = BACKOFF_START;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private startedAt = 0;
  private _status: SpeechStatus;
  private resultCbs = new Set<(r: SpeechResult) => void>();
  private statusCbs = new Set<(s: SpeechStatus, message?: string) => void>();
  private pendingStart: { resolve: () => void; timer: ReturnType<typeof setTimeout> } | null = null;
  private readonly ctor: SpeechRecognitionCtor | null;

  constructor(ctor?: SpeechRecognitionCtor | null) {
    this.ctor = ctor === undefined ? getSpeechRecognitionCtor() : ctor;
    this._status = this.ctor ? 'idle' : 'unsupported';
  }

  get status(): SpeechStatus {
    return this._status;
  }

  isSupported(): boolean {
    return this.ctor !== null;
  }

  setLang(lang: string): void {
    this.lang = lang || 'nb-NO';
    if (this.rec) this.rec.lang = this.lang;
  }

  onResult(cb: (r: SpeechResult) => void): () => void {
    this.resultCbs.add(cb);
    return () => this.resultCbs.delete(cb);
  }

  onStatus(cb: (s: SpeechStatus, message?: string) => void): () => void {
    this.statusCbs.add(cb);
    return () => this.statusCbs.delete(cb);
  }

  start(): Promise<void> {
    if (!this.ctor) {
      this.setStatus('unsupported', SPEECH_MESSAGES.unsupported);
      return Promise.resolve();
    }
    if (this.shouldRun && this.rec) return Promise.resolve();
    this.shouldRun = true;
    this.backoff = BACKOFF_START;
    this.setStatus('starting');
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => this.settleStart(), START_TIMEOUT_MS);
      this.pendingStart = { resolve, timer };
      this.spawn();
    });
  }

  stop(): void {
    this.shouldRun = false;
    this.clearRestart();
    const rec = this.rec;
    this.rec = null;
    if (rec) {
      this.detach(rec);
      try {
        rec.abort();
      } catch {
        /* ignore */
      }
    }
    this.settleStart();
    if (this._status !== 'unsupported' && this._status !== 'denied') this.setStatus('idle');
  }

  private settleStart(): void {
    if (!this.pendingStart) return;
    clearTimeout(this.pendingStart.timer);
    const { resolve } = this.pendingStart;
    this.pendingStart = null;
    resolve();
  }

  private spawn(): void {
    if (!this.ctor || !this.shouldRun) return;
    let rec: SpeechRecognitionLike;
    try {
      rec = new this.ctor();
    } catch {
      this.shouldRun = false;
      this.setStatus('error', SPEECH_MESSAGES.unsupported);
      this.settleStart();
      return;
    }
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.lang = this.lang;

    rec.onstart = () => {
      if (this.rec !== rec) return;
      this.startedAt = Date.now();
      this.setStatus('listening');
      this.settleStart();
    };
    rec.onresult = (e) => {
      if (this.rec !== rec) return;
      this.backoff = BACKOFF_START;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const alt = r?.[0];
        if (!r || !alt) continue;
        const transcript = (alt.transcript ?? '').trim();
        if (!transcript) continue;
        const confidence = typeof alt.confidence === 'number' && Number.isFinite(alt.confidence) ? alt.confidence : 0;
        this.emit({ transcript, isFinal: r.isFinal, confidence });
      }
    };
    rec.onerror = (e) => {
      if (this.rec !== rec) return;
      this.handleError(e?.error ?? 'unknown');
    };
    rec.onend = () => {
      if (this.rec !== rec) return;
      this.detach(rec);
      this.rec = null;
      if (!this.shouldRun) {
        this.settleStart();
        if (this._status === 'listening' || this._status === 'starting' || this._status === 'restarting') this.setStatus('idle');
        return;
      }
      this.scheduleRestart();
    };

    this.rec = rec;
    try {
      rec.start();
    } catch {
      // InvalidStateError if already started – retry later.
      this.detach(rec);
      this.rec = null;
      this.scheduleRestart();
    }
  }

  private handleError(code: string): void {
    switch (code) {
      case 'not-allowed':
      case 'service-not-allowed':
        this.shouldRun = false;
        this.clearRestart();
        this.setStatus('denied', SPEECH_MESSAGES.denied);
        this.settleStart();
        break;
      case 'no-speech':
      case 'aborted':
        // Silent: onend follows and we restart quietly.
        break;
      case 'network':
        this.setStatus('restarting', SPEECH_MESSAGES.network);
        break;
      case 'audio-capture':
        this.shouldRun = false;
        this.clearRestart();
        this.setStatus('error', SPEECH_MESSAGES.noMic);
        this.settleStart();
        break;
      case 'language-not-supported':
        this.shouldRun = false;
        this.clearRestart();
        this.setStatus('error', SPEECH_MESSAGES.language);
        this.settleStart();
        break;
      default:
        this.setStatus('restarting', SPEECH_MESSAGES.generic);
    }
  }

  private scheduleRestart(): void {
    this.clearRestart();
    // If the session ran for a while, the stop was "normal" (silence/timeout) – restart fast.
    if (this.startedAt && Date.now() - this.startedAt > 5000) this.backoff = BACKOFF_START;
    const delay = this.backoff;
    this.backoff = Math.min(BACKOFF_MAX, this.backoff * 2);
    if (this._status !== 'restarting' && delay > BACKOFF_START * 2) this.setStatus('restarting');
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.shouldRun) this.spawn();
    }, delay);
  }

  private clearRestart(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
  }

  private detach(rec: SpeechRecognitionLike): void {
    rec.onstart = rec.onend = rec.onresult = null;
    rec.onerror = null;
  }

  private emit(r: SpeechResult): void {
    for (const cb of this.resultCbs) {
      try {
        cb(r);
      } catch (e) {
        console.error(e);
      }
    }
  }

  private setStatus(s: SpeechStatus, message?: string): void {
    if (s === this._status && !message) return;
    this._status = s;
    for (const cb of this.statusCbs) {
      try {
        cb(s, message);
      } catch (e) {
        console.error(e);
      }
    }
  }
}
