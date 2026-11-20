/**
 * Speech provider for the published single-screen page on claude.ai, built on the platform's
 * `dictation` capability: the platform holds the microphone, turns speech into text with
 * Anthropic's speech-to-text and hands the page only words (never sound). It shows its own
 * "Listening" indicator with a Stop button.
 *
 * Constraints from the platform: start() must be called synchronously from a click or key press,
 * one listening session lasts at most 60 minutes, and it is offered in Chromium browsers and the
 * Claude desktop app (not Safari/Firefox/mobile apps).
 */
import type { SpeechProvider, SpeechResult, SpeechStatus } from './types';

type DictationState = 'idle' | 'starting' | 'listening' | 'finishing';
interface DictationNs {
  start(opts?: { language?: string }): Promise<void>;
  stop(): Promise<void>;
  active(): boolean;
  onPartial(h: (e: { text: string }) => void): () => void;
  onFinal(h: (e: { text: string }) => void): () => void;
  onState(h: (e: { state: DictationState; reason?: string }) => void): () => void;
}

interface ClaudeLike {
  use(name: string): Promise<unknown>;
}

/** Norwegian explanation for why listening ended (only reasons that need the viewer to act). */
const END_MESSAGES: Record<string, string> = {
  stopped: 'Mikrofonen er slått av.',
  viewer_stopped: 'Mikrofonen ble stoppet. Trykk «Slå på mikrofonen» for å fortsette.',
  hidden: 'Lyttingen stoppet fordi siden ble skjult. Trykk «Slå på mikrofonen» igjen.',
  time_limit: 'Lyttingen stopper etter 60 minutter. Trykk «Slå på mikrofonen» igjen.',
  not_granted: 'Mikrofonen er ikke tillatt for denne siden. Bruk buzzer, eller tillat diktering i sidens tillatelsesmeny.',
  dismissed: 'Spørsmålet om mikrofon ble lukket. Trykk «Slå på mikrofonen» for å prøve igjen.',
  unavailable: 'Talegjenkjenning er ikke tilgjengelig på dette språket her.',
  rate_limited: 'For mange samtidige dikteringer. Vent litt og prøv igjen.',
  upstream_error: 'Mikrofonen eller taletjenesten feilet. Trykk «Slå på mikrofonen» for å prøve igjen.',
};

/** Languages tried on successive clicks if one is not served: Norwegian first, then the viewer's own, then English. */
const LANGUAGE_ORDER: Array<string | undefined> = ['nb', 'no', undefined, 'en'];

export class DictationProvider implements SpeechProvider {
  readonly name = 'claude-dictation';
  readonly requiresGesture = true;
  private ns: DictationNs | null = null;
  private resolved: Promise<boolean>;
  private resultCbs = new Set<(r: SpeechResult) => void>();
  private statusCbs = new Set<(s: SpeechStatus, m?: string) => void>();
  private _status: SpeechStatus = 'unsupported';
  private langIdx = 0;
  /** Language actually in use (for the UI). */
  activeLanguage: string | undefined;

  constructor() {
    const claude = (typeof window !== 'undefined' ? (window as unknown as { claude?: ClaudeLike }).claude : undefined) ?? null;
    if (!claude?.use) {
      this.resolved = Promise.resolve(false);
      return;
    }
    this.resolved = claude
      .use('dictation')
      .then((ns) => {
        this.ns = (ns as DictationNs | null) ?? null;
        if (!this.ns) return false;
        this.wire(this.ns);
        this.setStatus('idle');
        return true;
      })
      .catch(() => false);
  }

  ready(): Promise<boolean> {
    return this.resolved;
  }

  get status(): SpeechStatus {
    return this._status;
  }

  isSupported(): boolean {
    return !!this.ns;
  }

  setLang(): void {
    /* language is chosen by LANGUAGE_ORDER; the platform serves a fixed set */
  }

  private setStatus(s: SpeechStatus, message?: string) {
    this._status = s;
    for (const cb of this.statusCbs) cb(s, message);
  }

  private emit(r: SpeechResult) {
    for (const cb of this.resultCbs) cb(r);
  }

  private wire(ns: DictationNs) {
    ns.onPartial(({ text }) => {
      if (text.trim()) this.emit({ transcript: text.trim(), isFinal: false, confidence: 0.75 });
    });
    ns.onFinal(({ text }) => {
      if (text.trim()) this.emit({ transcript: text.trim(), isFinal: true, confidence: 0.9 });
    });
    ns.onState(({ state, reason }) => {
      if (state === 'starting') this.setStatus('starting');
      else if (state === 'listening' || state === 'finishing') this.setStatus('listening');
      else this.handleEnd(reason);
    });
  }

  private handleEnd(reason: string | undefined) {
    const r = reason ?? 'stopped';
    if (r === 'not_granted') return this.setStatus('denied', END_MESSAGES.not_granted);
    if (r === 'unavailable') {
      // Try the next language on the next click.
      if (this.langIdx < LANGUAGE_ORDER.length - 1) {
        this.langIdx++;
        return this.setStatus('error', `${END_MESSAGES.unavailable} Trykk «Slå på mikrofonen» for å prøve et annet språk.`);
      }
      return this.setStatus('unsupported', END_MESSAGES.unavailable);
    }
    this.setStatus(r === 'stopped' ? 'idle' : 'error', END_MESSAGES[r] ?? END_MESSAGES.upstream_error);
  }

  /** MUST be called synchronously inside a click/key handler. Never throws; the promise may reject. */
  start(): Promise<void> {
    const ns = this.ns;
    if (!ns) return Promise.reject(new Error('Diktering er ikke tilgjengelig her.'));
    if (ns.active()) return Promise.resolve();
    const language = LANGUAGE_ORDER[this.langIdx];
    this.activeLanguage = language;
    const p = ns.start(language ? { language } : undefined);
    this.setStatus('starting');
    return p.catch((e: { code?: string; message?: string }) => {
      // onState usually reports the end reason too; make sure the status reflects the rejection.
      if (e?.code === 'no_gesture') this.setStatus('idle', 'Trykk «Slå på mikrofonen» for å starte lyttingen.');
      else if (e?.code !== 'stopped') this.handleEnd(e?.code);
      throw e;
    });
  }

  stop(): void {
    void this.ns?.stop().catch(() => undefined);
  }

  onResult(cb: (r: SpeechResult) => void): () => void {
    this.resultCbs.add(cb);
    return () => this.resultCbs.delete(cb);
  }

  onStatus(cb: (s: SpeechStatus, message?: string) => void): () => void {
    this.statusCbs.add(cb);
    return () => this.statusCbs.delete(cb);
  }
}

/** Wraps a provider so results for which `drop(result)` is true never reach listeners (e.g. the quizmaster's own voice). */
export function gateProvider(inner: SpeechProvider, drop: (r: SpeechResult) => boolean): SpeechProvider {
  return {
    get name() {
      return inner.name;
    },
    get status() {
      return inner.status;
    },
    get requiresGesture() {
      return inner.requiresGesture;
    },
    ready: inner.ready?.bind(inner),
    isSupported: () => inner.isSupported(),
    start: () => inner.start(),
    stop: () => inner.stop(),
    setLang: (l) => inner.setLang(l),
    onStatus: (cb) => inner.onStatus(cb),
    onResult: (cb) => inner.onResult((r) => (drop(r) ? undefined : cb(r))),
  };
}
