/**
 * Scriptable speech provider for unit tests and E2E tests.
 * In the browser, `installMockSpeech()` exposes it as `window.__mockSpeech` so Playwright can call
 * `window.__mockSpeech.emit('Magnus')`.
 */
import type { SpeechProvider, SpeechResult, SpeechStatus } from './types';

export class MockSpeechProvider implements SpeechProvider {
  readonly name = 'mock';
  private _status: SpeechStatus = 'idle';
  private resultCbs = new Set<(r: SpeechResult) => void>();
  private statusCbs = new Set<(s: SpeechStatus, message?: string) => void>();
  lang = 'nb-NO';
  supported = true;
  /** Every start()/stop() call, for assertions. */
  readonly calls: Array<'start' | 'stop'> = [];

  get status(): SpeechStatus {
    return this._status;
  }

  isSupported(): boolean {
    return this.supported;
  }

  async start(): Promise<void> {
    this.calls.push('start');
    if (!this.supported) {
      this.setStatus('unsupported');
      return;
    }
    this.setStatus('listening');
  }

  stop(): void {
    this.calls.push('stop');
    if (this._status !== 'unsupported') this.setStatus('idle');
  }

  setLang(lang: string): void {
    this.lang = lang;
  }

  onResult(cb: (r: SpeechResult) => void): () => void {
    this.resultCbs.add(cb);
    return () => this.resultCbs.delete(cb);
  }

  onStatus(cb: (s: SpeechStatus, message?: string) => void): () => void {
    this.statusCbs.add(cb);
    return () => this.statusCbs.delete(cb);
  }

  /** Simulate a recognition result. */
  emit(transcript: string, isFinal = true, confidence = 0.9): void {
    const r: SpeechResult = { transcript, isFinal, confidence };
    for (const cb of [...this.resultCbs]) cb(r);
  }

  /** Simulate a status change (e.g. 'denied', 'restarting'). */
  setStatus(s: SpeechStatus, message?: string): void {
    this._status = s;
    for (const cb of [...this.statusCbs]) cb(s, message);
  }
}

export function installMockSpeech(): MockSpeechProvider {
  const provider = new MockSpeechProvider();
  if (typeof window !== 'undefined') {
    (window as unknown as { __mockSpeech?: MockSpeechProvider }).__mockSpeech = provider;
  }
  return provider;
}
