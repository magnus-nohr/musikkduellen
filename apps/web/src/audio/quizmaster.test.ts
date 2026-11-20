import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Quizmaster, pickNorwegianVoice, splitForSpeech } from './quizmaster';

class FakeUtterance {
  voice: unknown = null;
  lang = '';
  rate = 1;
  pitch = 1;
  volume = 1;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onstart: (() => void) | null = null;
  constructor(public text: string) {}
}

const voices = [
  { voiceURI: 'en', name: 'English', lang: 'en-US', localService: true, default: true },
  { voiceURI: 'nb', name: 'Nora', lang: 'nb-NO', localService: true, default: false },
] as unknown as SpeechSynthesisVoice[];

function fakeSynth() {
  const spoken: FakeUtterance[] = [];
  return {
    spoken,
    paused: false,
    speak: vi.fn((u: FakeUtterance) => spoken.push(u)),
    cancel: vi.fn(),
    resume: vi.fn(),
    getVoices: () => voices,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
}

describe('Quizmaster', () => {
  let synth: ReturnType<typeof fakeSynth>;
  beforeEach(() => {
    vi.useFakeTimers();
    synth = fakeSynth();
    vi.stubGlobal('window', { speechSynthesis: synth });
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('prefers a Norwegian voice and queues utterances', () => {
    const changes: boolean[] = [];
    const q = new Quizmaster({ onSpeakingChange: (s) => changes.push(s) });
    expect(q.isSupported()).toBe(true);
    q.say('Er dere klare?');
    q.say('Da starter vi!');
    expect(synth.spoken).toHaveLength(1);
    expect((synth.spoken[0]!.voice as SpeechSynthesisVoice).lang).toBe('nb-NO');
    expect(q.speaking).toBe(true);
    synth.spoken[0]!.onend!();
    expect(synth.spoken).toHaveLength(2);
    synth.spoken[1]!.onend!();
    expect(q.speaking).toBe(false);
    expect(changes).toEqual([true, false]);
  });

  it('interrupt cancels the queue', () => {
    const q = new Quizmaster();
    q.say('En');
    q.say('To');
    q.say('Tre', { interrupt: true });
    expect(synth.cancel).toHaveBeenCalled();
    expect(synth.spoken.map((u) => u.text)).toEqual(['En', 'Tre']);
  });

  it('watchdog ends speaking if onend never fires', () => {
    const changes: boolean[] = [];
    const q = new Quizmaster({ onSpeakingChange: (s) => changes.push(s) });
    q.say('Hei');
    vi.advanceTimersByTime(3 * 120 + 3001);
    expect(q.speaking).toBe(false);
    expect(changes).toEqual([true, false]);
  });

  it('is a no-op when disabled', () => {
    const q = new Quizmaster();
    q.setEnabled(false);
    q.say('Hei');
    expect(synth.speak).not.toHaveBeenCalled();
  });

  it('helpers', () => {
    expect(pickNorwegianVoice(voices)?.voiceURI).toBe('nb');
    expect(pickNorwegianVoice([voices[0]!])).toBeNull();
    const parts = splitForSpeech('Dette er en setning. '.repeat(20), 60);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(60);
  });
});
