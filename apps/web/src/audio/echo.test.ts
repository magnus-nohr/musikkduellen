import { describe, expect, it, vi } from 'vitest';

vi.mock('./MusicPlayer', () => ({ MusicPlayer: class { duck() {} } }));
vi.mock('./quizmaster', () => ({ Quizmaster: class { say() {} setEnabled() {} get isEnabled() { return true; } get speaking() { return false; } } }));

describe('quizmaster echo filter', () => {
  it('ignores the quizmaster’s own sentence picked up by the microphone, but never a short name shout', async () => {
    const { quizmasterSay, isQuizmasterEcho } = await import('./runtime');
    quizmasterSay('Magnus kan stjele ett poeng! Både artist og tittel står åpne.');
    expect(isQuizmasterEcho('Magnus kan stjele ett poeng')).toBe(true);
    expect(isQuizmasterEcho('magnus kan stjele et poeng både artist')).toBe(true);
    expect(isQuizmasterEcho('Magnus!')).toBe(false);
    expect(isQuizmasterEcho('Artisten er U2 og låten heter One')).toBe(false);
  });
});
