import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SPEECH_MESSAGES, WebSpeechProvider, type SpeechRecognitionLike } from './WebSpeechProvider';
import { installMockSpeech } from './MockSpeechProvider';
import { checkSpeechSupport, detectBrowser } from './micTest';

const instances: FakeRec[] = [];
class FakeRec implements SpeechRecognitionLike {
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  lang = '';
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onresult: ((e: any) => void) | null = null;
  started = false;
  constructor() {
    instances.push(this);
  }
  start() {
    this.started = true;
    queueMicrotask(() => this.onstart?.());
  }
  stop() {
    this.onend?.();
  }
  abort() {
    this.onend?.();
  }
  result(transcript: string, isFinal: boolean, confidence = 0.9) {
    const res = Object.assign([{ transcript, confidence }], { isFinal });
    this.onresult?.({ resultIndex: 0, results: [res] });
  }
}

describe('WebSpeechProvider', () => {
  beforeEach(() => {
    instances.length = 0;
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('reports unsupported without a constructor', async () => {
    const p = new WebSpeechProvider(null);
    expect(p.isSupported()).toBe(false);
    expect(p.status).toBe('unsupported');
    await p.start();
    expect(p.status).toBe('unsupported');
  });

  it('configures recognition, emits results and auto-restarts with backoff', async () => {
    const p = new WebSpeechProvider(FakeRec);
    const statuses: string[] = [];
    const results: string[] = [];
    p.onStatus((s) => statuses.push(s));
    p.onResult((r) => results.push(`${r.transcript}|${r.isFinal}`));
    const started = p.start();
    await vi.advanceTimersByTimeAsync(0);
    await started;
    const rec = instances[0]!;
    expect(rec.continuous).toBe(true);
    expect(rec.interimResults).toBe(true);
    expect(rec.maxAlternatives).toBe(3);
    expect(rec.lang).toBe('nb-NO');
    expect(p.status).toBe('listening');
    rec.result('Magnus', false);
    rec.result('Magnus', true);
    expect(results).toEqual(['Magnus|false', 'Magnus|true']);

    // Chrome stops after silence → restart
    rec.onerror?.({ error: 'no-speech' });
    rec.onend?.();
    await vi.advanceTimersByTimeAsync(300);
    expect(instances).toHaveLength(2);

    // Network error → restarting status with Norwegian message
    const msgs: Array<string | undefined> = [];
    p.onStatus((_s, m) => msgs.push(m));
    instances[1]!.onerror?.({ error: 'network' });
    expect(p.status).toBe('restarting');
    expect(msgs).toContain(SPEECH_MESSAGES.network);
    p.stop();
    expect(p.status).toBe('idle');
    expect(statuses[0]).toBe('starting');
  });

  it('does not restart after permission denial', async () => {
    const p = new WebSpeechProvider(FakeRec);
    void p.start();
    await vi.advanceTimersByTimeAsync(0);
    instances[0]!.onerror?.({ error: 'not-allowed' });
    instances[0]!.onend?.();
    await vi.advanceTimersByTimeAsync(5000);
    expect(instances).toHaveLength(1);
    expect(p.status).toBe('denied');
  });

  it('maps audio-capture to a Norwegian error', async () => {
    const p = new WebSpeechProvider(FakeRec);
    const msgs: Array<string | undefined> = [];
    p.onStatus((_s, m) => msgs.push(m));
    void p.start();
    await vi.advanceTimersByTimeAsync(0);
    instances[0]!.onerror?.({ error: 'audio-capture' });
    expect(p.status).toBe('error');
    expect(msgs).toContain('Fant ingen mikrofon');
  });
});

describe('micTest / mock install', () => {
  it('detects browsers from UA', () => {
    expect(detectBrowser('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/130.0 Safari/537.36')).toBe('chrome');
    expect(detectBrowser('Mozilla/5.0 Chrome/130.0 Safari/537.36 Edg/130.0')).toBe('edge');
    expect(detectBrowser('Mozilla/5.0 (X11; Linux) Gecko/20100101 Firefox/132.0')).toBe('firefox');
    expect(detectBrowser('Mozilla/5.0 (Macintosh) AppleWebKit/605 Version/18.0 Safari/605.1.15')).toBe('safari');
  });
  it('checkSpeechSupport works outside a browser', () => {
    const r = checkSpeechSupport();
    expect(r.recognition).toBe(false);
    expect(r.advice.length).toBeGreaterThan(0);
    expect(r.advice.join(' ')).toContain('HTTPS');
  });
  it('installMockSpeech is safe without window', () => {
    const p = installMockSpeech();
    expect(p.name).toBe('mock');
  });
});
