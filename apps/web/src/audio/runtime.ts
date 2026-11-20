/**
 * Host-device singletons: one music player, one quizmaster voice, one speech provider.
 * Only the host device plays music – phones never start competing playback.
 */
import { MusicPlayer } from './MusicPlayer';
import { Quizmaster } from './quizmaster';
import { sfx } from './sfx';
import type { SpeechProvider } from '../speech/types';
import { WebSpeechProvider } from '../speech/WebSpeechProvider';
import { installMockSpeech } from '../speech/MockSpeechProvider';
import { query } from '../lib/router';

export const musicPlayer = new MusicPlayer();

let speakingSince = 0;
let speakingEndedAt = 0;
let speakingNow = false;

export const quizmaster = new Quizmaster({
  onSpeakingChange(speaking) {
    speakingNow = speaking;
    if (speaking) speakingSince = Date.now();
    else speakingEndedAt = Date.now();
    musicPlayer.duck(speaking);
  },
});

/**
 * True while the quizmaster speaks (and shortly after). Name-spotting is suppressed then,
 * otherwise «Magnus får prøve seg!» from the speakers would register as Magnus buzzing.
 */
export function quizmasterRecentlySpoke(graceMs = 900): boolean {
  return speakingNow || Date.now() - speakingEndedAt < graceMs || (speakingSince > 0 && quizmaster.speaking);
}

let provider: SpeechProvider | null = null;
export function getSpeechProvider(): SpeechProvider {
  if (!provider) {
    const useMock = query('mockSpeech') === '1' || (typeof window !== 'undefined' && (window as unknown as { __useMockSpeech?: boolean }).__useMockSpeech);
    provider = useMock ? installMockSpeech() : new WebSpeechProvider();
  }
  return provider;
}

/** Call from a user gesture (e.g. "Start spillet") so audio is allowed to play. */
export function unlockAudio() {
  musicPlayer.unlock();
  sfx.unlock();
}

export { sfx };
