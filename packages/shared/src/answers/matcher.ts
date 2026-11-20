import type { AnswerPart, TrackKey, Verdict } from '../types.js';
import { compact, normalizeArtist, normalizeTitle, tokens } from './normalize.js';
import { editDistance, similarity } from './similarity.js';

export interface MatchDetail {
  verdict: Verdict;
  /** Which accepted form matched best (normalised). */
  matched?: string;
  score: number;
  rule: 'empty' | 'exact' | 'alias' | 'compact' | 'typo' | 'partial' | 'fuzzy' | 'transcript' | 'none';
}

/** Tunables – deliberately conservative. */
export const MATCH_THRESHOLDS = {
  /** Max edit distance accepted as a plain typo, given minimum length. */
  typoMaxDistance: 1,
  typoMinLength: 5,
  /** Two typos allowed only for long strings. */
  typo2MinLength: 10,
  /** Similarity at/above this is "uncertain" (needs human review) rather than wrong. */
  uncertainSimilarity: 0.72,
} as const;

function acceptedForms(key: TrackKey, part: AnswerPart): string[] {
  const norm = part === 'artist' ? normalizeArtist : normalizeTitle;
  const primary = part === 'artist' ? key.artist : key.title;
  const aliases = (part === 'artist' ? key.artistAliases : key.titleAliases) ?? [];
  const forms = [primary, ...aliases].map(norm).filter(Boolean);
  // "Artist A and Artist B" – each main credit alone is NOT auto-accepted, but handled as partial.
  return [...new Set(forms)];
}

/**
 * Judge one part of a guess against the answer key.
 * - correct:   exact after normalisation, alias, space-insensitive, or a single small typo on longer names
 * - uncertain: close but not clearly right (e.g. "Bowie" for "David Bowie", or two typos) – needs a human decision
 * - incorrect: clearly different
 * - empty:     nothing was said for this part
 */
export function judgePart(guessRaw: string, key: TrackKey, part: AnswerPart): MatchDetail {
  const norm = part === 'artist' ? normalizeArtist : normalizeTitle;
  const guess = norm(guessRaw ?? '');
  if (!guess) return { verdict: 'empty', score: 0, rule: 'empty' };
  const forms = acceptedForms(key, part);
  const primary = forms[0];

  let best: MatchDetail = { verdict: 'incorrect', score: 0, rule: 'none' };
  for (const form of forms) {
    if (guess === form) {
      return { verdict: 'correct', matched: form, score: 1, rule: form === primary ? 'exact' : 'alias' };
    }
    if (compact(guess) === compact(form)) {
      return { verdict: 'correct', matched: form, score: 1, rule: 'compact' };
    }
    const dist = editDistance(compact(guess), compact(form));
    const len = compact(form).length;
    const isDigitDiff = /\d/.test(guess + form) && dist > 0; // "U2" vs "U3" must never be a typo
    if (!isDigitDiff) {
      if (
        (dist <= MATCH_THRESHOLDS.typoMaxDistance && len >= MATCH_THRESHOLDS.typoMinLength) ||
        (dist <= 2 && len >= MATCH_THRESHOLDS.typo2MinLength)
      ) {
        return { verdict: 'correct', matched: form, score: similarity(compact(guess), compact(form)), rule: 'typo' };
      }
    }
    const sim = similarity(compact(guess), compact(form));
    // Partial: all guessed tokens appear in the answer (e.g. surname only) and cover a decent share.
    const gt = tokens(guess);
    const ft = tokens(form);
    const coversShare = compact(guess).length / Math.max(1, compact(form).length);
    if (gt.length > 0 && ft.length > 1 && gt.every((t) => ft.includes(t)) && coversShare >= 0.4) {
      if (best.rule !== 'fuzzy' || sim > best.score) best = { verdict: 'uncertain', matched: form, score: Math.max(sim, coversShare), rule: 'partial' };
      continue;
    }
    if (!isDigitDiff && sim >= MATCH_THRESHOLDS.uncertainSimilarity && len >= 4 && sim > best.score) {
      best = { verdict: 'uncertain', matched: form, score: sim, rule: 'fuzzy' };
    }
  }
  return best;
}

/**
 * Transcript fallback: if structured parsing missed a part, but the full spoken sentence
 * contains the accepted form as a whole-token sequence, flag it as uncertain (never auto-correct).
 */
export function transcriptContains(transcript: string, key: TrackKey, part: AnswerPart): boolean {
  if (!transcript) return false;
  const norm = part === 'artist' ? normalizeArtist : normalizeTitle;
  const t = ` ${norm(transcript)} `;
  return acceptedForms(key, part).some((f) => f.length >= 2 && t.includes(` ${f} `));
}

export function judgeGuess(
  guess: { artist: string; title: string; transcript?: string },
  key: TrackKey,
  parts: AnswerPart[],
): Partial<Record<AnswerPart, Verdict>> {
  const out: Partial<Record<AnswerPart, Verdict>> = {};
  for (const part of parts) {
    let v = judgePart(part === 'artist' ? guess.artist : guess.title, key, part).verdict;
    if ((v === 'empty' || v === 'incorrect') && guess.transcript && transcriptContains(guess.transcript, key, part)) {
      v = 'uncertain';
    }
    out[part] = v;
  }
  return out;
}
