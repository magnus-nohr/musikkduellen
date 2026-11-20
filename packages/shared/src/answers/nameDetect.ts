import type { Player, PlayerId } from '../types.js';
import { basicNormalize } from './normalize.js';
import { editDistance } from './similarity.js';
import { phonetic } from './matcher.js';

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

/**
 * How well one spoken word (or two run-together words) matches a name. Speech recognition often
 * mangles names ("Roberts", "Robbert", "Rober", "Magnes", "Mangus"), so this is deliberately forgiving.
 * Returns a score (higher = closer) or 0 for no match.
 */
export function nameScore(heard: string, name: string): number {
  if (!heard || !name) return 0;
  if (heard === name) return 100;
  const h = heard.replace(/\s+/g, '');
  const n = name.replace(/\s+/g, '');
  if (h === n) return 95; // "rob ert" → "robert"
  if (n.length < 3) return 0; // very short names must be exact
  if (phonetic(h) === phonetic(n)) return 90; // sounds the same
  const d = editDistance(h, n);
  if (n.length >= 4 && d <= 1) return 80;
  if (n.length >= 6 && d <= 2) return 60;
  // Same beginning, a few letters more or less ("roberts", "roberto", "magnussen", "rober").
  const stem = n.slice(0, Math.min(n.length - 1, 5));
  if (n.length >= 5 && h.startsWith(stem) && h.length <= n.length + 3) return 55;
  if (n.length >= 5 && n.startsWith(h) && h.length >= n.length - 1) return 55;
  return 0;
}

/**
 * Find the earliest player phrase in the transcript (forgiving matching unless fuzzy=false).
 * When two players match the same spot, the closer match wins; a tie means "unclear" (no hit).
 */
export function detectName(transcript: string, players: Player[], opts: { fuzzy?: boolean } = {}): NameHit | null {
  const fuzzy = opts.fuzzy ?? true;
  const t = basicNormalize(transcript);
  if (!t) return null;
  const words = t.split(' ');
  type Cand = NameHit & { score: number };
  const cands: Cand[] = [];

  for (const player of players) {
    for (const phrase of phrasesFor(player)) {
      const pw = phrase.split(' ');
      // Also try one word more (two words run together / split apart by the recogniser).
      for (const len of new Set([pw.length, pw.length + 1, Math.max(1, pw.length - 1)])) {
        for (let i = 0; i + len <= words.length; i++) {
          const window = words.slice(i, i + len).join(' ');
          const score = window === phrase ? 100 : fuzzy ? nameScore(window, phrase) : 0;
          if (score > 0) {
            cands.push({ playerId: player.id, phrase, position: words.slice(0, i).join(' ').length, score });
            break;
          }
        }
      }
    }
  }
  if (!cands.length) return null;
  // Earliest position first; at the same position the best score.
  cands.sort((a, b) => a.position - b.position || b.score - a.score);
  const first = cands[0]!;
  const rival = cands.find((c) => c.position === first.position && c.playerId !== first.playerId);
  if (rival && rival.score === first.score) return null; // can't tell the two names apart here
  // Ambiguity guard: if two players' phrases resolve to the same normalised phrase, ignore.
  const owners = players.filter((p) => phrasesFor(p).includes(first.phrase));
  if (owners.length > 1) return null;
  return { playerId: first.playerId, phrase: first.phrase, position: first.position };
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
