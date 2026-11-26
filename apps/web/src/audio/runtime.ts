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
import { basicNormalize } from '@musikkduellen/shared';
import { DictationProvider } from '../speech/DictationProvider';
import { STANDALONE } from '../net/client';
import { useSettings } from '../store/settings';

/** Plays the user's own files and demo music (CORS-clean, so the visualiser can analyse it). */
export const musicPlayer = new MusicPlayer();
/**
 * Plays 30-second previews streamed from Deezer. Their CDN sends no CORS headers, so this element
 * must not be routed through Web Audio (it would play silence) – the visualiser animates without data.
 */
export const streamPlayer = new MusicPlayer({ cors: false, analyser: false });

let active: MusicPlayer = musicPlayer;
/** The player used for the current track. */
export function activePlayer(): MusicPlayer {
  return active;
}
export function setActivePlayer(p: MusicPlayer) {
  if (p !== active) active.stop();
  active = p;
}

let speakingSince = 0;
let speakingEndedAt = 0;
let speakingNow = false;

export const quizmaster = new Quizmaster({
  onSpeakingChange(speaking) {
    // Only a real end of speech opens the grace window (a cancel while silent must not mute the mic).
    if (speaking) speakingSince = Date.now();
    else if (speakingNow) speakingEndedAt = Date.now();
    speakingNow = speaking;
    musicPlayer.duck(speaking);
    streamPlayer.duck(speaking);
  },
});

// Apply the saved voice setting from the very first moment (not only once the game screen mounts),
// and keep it in sync – a disabled quizmaster must never speak or mute the microphone.
quizmaster.setEnabled(useSettings.getState().voice);
useSettings.subscribe((s) => quizmaster.setEnabled(s.voice));

const recentLines: Array<{ tokens: Set<string>; at: number }> = [];

function tokensOf(text: string): string[] {
  return basicNormalize(text).split(' ').filter((t) => t.length > 1);
}

/** Speak as the quizmaster, remembering the words so the microphone can ignore our own voice. */
export function quizmasterSay(text: string, opts?: { interrupt?: boolean }) {
  recentLines.push({ tokens: new Set(tokensOf(text)), at: Date.now() });
  while (recentLines.length > 8) recentLines.shift();
  quizmaster.say(text, opts);
}

/**
 * True when a transcript is most likely the quizmaster's own voice picked up from the speakers:
 * three or more words, at least 60 % of them from a line spoken in the last 15 seconds.
 */
export function isQuizmasterEcho(transcript: string): boolean {
  const words = tokensOf(transcript);
  // Short shouts («Magnus!») are never treated as echo – the time gate covers those – otherwise a
  // player shouting their name right after «Magnus kan stjele …» would be ignored.
  if (words.length < 3) return false;
  const now = Date.now();
  return recentLines.some((l) => {
    if (now - l.at > 15_000) return false;
    const hits = words.filter((w) => l.tokens.has(w)).length;
    return hits / words.length >= 0.6;
  });
}

/**
 * While (or just after) the quizmaster speaks, drop only what could be its own voice: anything sharing
 * a word with what it said recently. A player shouting «Robert!» during «Neste låt!» is NOT dropped,
 * but «Robert» picked up from «Robert kan stjele!» is.
 */
export function quizmasterEchoRisk(transcript: string): boolean {
  if (!quizmasterRecentlySpoke()) return false;
  const words = tokensOf(transcript).filter((w) => w.length >= 3);
  if (!words.length) return false;
  const now = Date.now();
  return recentLines.some((l) => now - l.at < 15_000 && words.some((w) => l.tokens.has(w)));
}

/**
 * True while the quizmaster speaks (and shortly after). Name-spotting is suppressed then,
 * otherwise «Magnus får prøve seg!» from the speakers would register as Magnus buzzing.
 */
export function quizmasterRecentlySpoke(graceMs = 1500): boolean {
  if (!quizmaster.isEnabled && !speakingNow) return false;
  return speakingNow || Date.now() - speakingEndedAt < graceMs || (speakingSince > 0 && quizmaster.speaking);
}

let provider: SpeechProvider | null = null;
export function getSpeechProvider(): SpeechProvider {
  if (!provider) {
    const useMock = query('mockSpeech') === '1' || (typeof window !== 'undefined' && (window as unknown as { __useMockSpeech?: boolean }).__useMockSpeech);
    // Published single-screen page: the platform's dictation (the frame refuses the raw microphone).
    const inClaude = typeof window !== 'undefined' && !!(window as unknown as { claude?: { use?: unknown } }).claude?.use;
    provider = useMock ? installMockSpeech() : STANDALONE && inClaude ? new DictationProvider() : new WebSpeechProvider();
  }
  return provider;
}

/**
 * Start listening from a click or key press. Platform dictation must be started synchronously
 * inside the gesture, so call this FIRST in the handler, before anything is awaited.
 */
export function startListeningFromGesture(): Promise<void> {
  const p = getSpeechProvider();
  if (!p.isSupported()) return Promise.resolve();
  return p.start().catch(() => undefined);
}

/** Call from a user gesture (e.g. "Start spillet") so audio is allowed to play. */
export function unlockAudio() {
  musicPlayer.unlock();
  streamPlayer.unlock();
  sfx.unlock();
}

export { sfx };
