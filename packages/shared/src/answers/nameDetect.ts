import type { Player, PlayerId } from '../types.js';
import { basicNormalize } from './normalize.js';
import { editDistance } from './similarity.js';

/**
 * Detect which player *name* was spoken in a transcript.
 * IMPORTANT: This is keyword spotting of the spoken name – NOT voice/biometric identification.
 * Whoever says "Magnus" gives the floor to the player registered as Magnus.
 */

export interface NameHit {
  playerId: PlayerId;
  phrase: string;
  /** Character index of the hit in the normalised transcript (earliest hit wins). */
  position: number;
}

function phrasesFor(player: Player): string[] {
  const list = [player.name, ...player.wakePhrases].map(basicNormalize).filter((p) => p.length >= 2);
  return [...new Set(list)];
}

/** Find the earliest player phrase in the transcript. Allows 1 edit on names ≥ 5 letters (speech errors). */
export function detectName(transcript: string, players: Player[], opts: { fuzzy?: boolean } = {}): NameHit | null {
  const fuzzy = opts.fuzzy ?? true;
  const t = basicNormalize(transcript);
  if (!t) return null;
  const words = t.split(' ');
  let best: NameHit | null = null;

  for (const player of players) {
    for (const phrase of phrasesFor(player)) {
      const pw = phrase.split(' ');
      for (let i = 0; i + pw.length <= words.length; i++) {
        const window = words.slice(i, i + pw.length).join(' ');
        const exact = window === phrase;
        const close = fuzzy && phrase.length >= 5 && editDistance(window, phrase) <= 1;
        if (exact || close) {
          const position = words.slice(0, i).join(' ').length;
          if (!best || position < best.position) best = { playerId: player.id, phrase, position };
          break;
        }
      }
    }
  }
  // Ambiguity guard: if two players' phrases resolve to the same normalised phrase, ignore.
  if (best) {
    const owners = players.filter((p) => phrasesFor(p).includes(best!.phrase));
    if (owners.length > 1) return null;
  }
  return best;
}

/** Returns names that are too similar to be told apart reliably by speech (for setup warnings). */
export function confusableNames(players: Player[]): Array<[PlayerId, PlayerId]> {
  const out: Array<[PlayerId, PlayerId]> = [];
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = basicNormalize(players[i]!.name);
      const b = basicNormalize(players[j]!.name);
      if (!a || !b || a === b || editDistance(a, b) <= 2) out.push([players[i]!.id, players[j]!.id]);
    }
  }
  return out;
}
