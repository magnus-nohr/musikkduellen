import type { AnswerPart, TrackKey, Verdict } from '../types.js';
import { basicNormalize, compact, normalizeArtist, normalizeFilm, normalizeTitle, tokens } from './normalize.js';
import { editDistance, similarity } from './similarity.js';

/**
 * How forgiving the answer judge is.
 * - strict:  only exact answers, aliases and single typos on long names
 * - normal:  ~82 % similarity accepted; surname-only etc. needs a human decision
 * - lenient: ~70 % similarity accepted (the project owner's choice for spoken answers)
 * - veryLenient: ~50 % similarity accepted (for messy file-name titles)
 */
export type Tolerance = 'strict' | 'normal' | 'lenient' | 'veryLenient';
export const DEFAULT_TOLERANCE: Tolerance = 'lenient';

interface Levels {
  /** Similarity at/above this is accepted as correct (for names of 6+ letters). */
  accept: number;
  /** Similarity at/above this (but below accept) is "uncertain" → decided by the players. */
  uncertain: number;
  /** A guess whose words are all part of the answer and cover at least this share is correct ("Bowie" → "David Bowie"). */
  partialAccept: number;
  /** ...and at least this share is uncertain. */
  partialUncertain: number;
  /** Treat spellings that sound alike as equal (speech-friendly). */
  phonetic: boolean;
}

export const TOLERANCE_LEVELS: Record<Tolerance, Levels> = {
  strict: { accept: 0.9, uncertain: 0.75, partialAccept: 1.01, partialUncertain: 0.4, phonetic: false },
  normal: { accept: 0.82, uncertain: 0.65, partialAccept: 0.6, partialUncertain: 0.3, phonetic: true },
  lenient: { accept: 0.7, uncertain: 0.55, partialAccept: 0.45, partialUncertain: 0.25, phonetic: true },
  veryLenient: { accept: 0.5, uncertain: 0.4, partialAccept: 0.3, partialUncertain: 0.2, phonetic: true },
};

export interface JudgeOptions {
  tolerance?: Tolerance;
}

export interface MatchDetail {
  verdict: Verdict;
  /** Which accepted form matched best (normalised). */
  matched?: string;
  score: number;
  rule: 'empty' | 'exact' | 'alias' | 'compact' | 'spoken' | 'fuzzy' | 'partial' | 'none';
}

const NUMBER_WORDS: Record<string, string> = {
  zero: '0', null: '0', one: '1', en: '1', ett: '1', two: '2', to: '2', three: '3', tre: '3', four: '4', fire: '4',
  five: '5', fem: '5', six: '6', seks: '6', seven: '7', sju: '7', syv: '7', eight: '8', aatte: '8', nine: '9', ni: '9',
  ten: '10', ti: '10', eleven: '11', elleve: '11', twelve: '12', tolv: '12', twenty: '20', tjue: '20', you: 'u',
};

/** Speech-oriented form: number words → digits ("you two" → "u 2"), so "U2" said aloud still matches. */
function spoken(s: string): string {
  return s
    .split(' ')
    .map((w) => NUMBER_WORDS[w] ?? w)
    .join(' ');
}

/** Rough phonetic key (English/Norwegian): spellings that sound alike compare equal ("metalika" ≈ "metallica"). */
export function phonetic(s: string): string {
  let p = compact(s);
  p = p
    .replace(/ph/g, 'f')
    .replace(/th/g, 't')
    .replace(/ck/g, 'k')
    .replace(/q/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/z/g, 's')
    .replace(/w/g, 'v')
    .replace(/ee|ea|ie/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/y/g, 'i')
    .replace(/(?!^)h/g, '')
    .replace(/(.)\1+/g, '$1');
  return p;
}

export function normalizerFor(part: AnswerPart): (s: string) => string {
  return part === 'artist' ? normalizeArtist : part === 'film' ? normalizeFilm : normalizeTitle;
}

function acceptedForms(key: TrackKey, part: AnswerPart): string[] {
  const norm = normalizerFor(part);
  const primary = part === 'artist' ? key.artist : part === 'film' ? (key.film ?? '') : key.title;
  const aliases = (part === 'artist' ? key.artistAliases : part === 'film' ? key.filmAliases : key.titleAliases) ?? [];
  const forms = [primary, ...aliases].map(norm).filter(Boolean);
  return [...new Set(forms)];
}

const RANK: Record<Verdict, number> = { correct: 3, uncertain: 2, incorrect: 1, empty: 0 };

function better(a: MatchDetail, b: MatchDetail): MatchDetail {
  if (RANK[b.verdict] !== RANK[a.verdict]) return RANK[b.verdict] > RANK[a.verdict] ? b : a;
  return b.score > a.score ? b : a;
}

/** Compare one normalised guess with one accepted form. */
function compareForm(guess: string, form: string, isPrimary: boolean, lv: Levels): MatchDetail {
  if (guess === form) return { verdict: 'correct', matched: form, score: 1, rule: isPrimary ? 'exact' : 'alias' };
  const g = compact(guess);
  const f = compact(form);
  if (g === f) return { verdict: 'correct', matched: form, score: 1, rule: 'compact' };
  if (compact(spoken(guess)) === compact(spoken(form))) return { verdict: 'correct', matched: form, score: 1, rule: 'spoken' };

  // Numbers must match exactly: "U2" is never "U3", "1999" never "1998".
  const digitsG = g.replace(/\D/g, '');
  const digitsF = f.replace(/\D/g, '');
  const digitClash = (digitsG || digitsF) && digitsG !== digitsF;

  let best: MatchDetail = { verdict: 'incorrect', score: 0, rule: 'none' };
  if (!digitClash) {
    const sim = lv.phonetic ? Math.max(similarity(g, f), similarity(phonetic(guess), phonetic(form))) : similarity(g, f);
    const dist = editDistance(g, f);
    let verdict: Verdict = 'incorrect';
    if (f.length <= 3) {
      // Very short answers ("U2", "One", "Aha") must be exact – one letter changes everything.
      verdict = lv.phonetic && phonetic(guess) === phonetic(form) ? 'correct' : 'incorrect';
    } else if (f.length <= 5) {
      if (dist <= 1 && lv.accept < 0.9) verdict = 'correct';
      else if (dist <= 1 || sim >= lv.uncertain) verdict = 'uncertain';
    } else if (sim >= lv.accept || (dist <= 1 && f.length >= 5)) {
      verdict = 'correct';
    } else if (sim >= lv.uncertain) {
      verdict = 'uncertain';
    }
    best = { verdict, matched: form, score: sim, rule: verdict === 'incorrect' ? 'none' : 'fuzzy' };
  }

  // Partial: every guessed word is in the answer ("Bowie" → "David Bowie", "Bohemian" → "Bohemian Rhapsody").
  const gt = tokens(guess);
  const ft = tokens(form);
  if (gt.length > 0 && ft.length > 1 && gt.every((t) => ft.includes(t))) {
    const share = g.length / Math.max(1, f.length);
    const verdict: Verdict = share >= lv.partialAccept ? 'correct' : share >= lv.partialUncertain ? 'uncertain' : 'incorrect';
    best = better(best, { verdict, matched: form, score: share, rule: 'partial' });
  }
  return best;
}

/**
 * Judge one part of a guess against the answer key.
 * - correct:   exact, alias, space/number-insensitive, or close enough for the tolerance level
 * - uncertain: close but not clearly right – the players decide after the round
 * - incorrect: clearly different
 * - empty:     nothing was said for this part
 */
export function judgePart(guessRaw: string, key: TrackKey, part: AnswerPart, opts: JudgeOptions = {}): MatchDetail {
  const lv = TOLERANCE_LEVELS[opts.tolerance ?? DEFAULT_TOLERANCE];
  const norm = normalizerFor(part);
  const guess = norm(guessRaw ?? '');
  if (!guess) return { verdict: 'empty', score: 0, rule: 'empty' };
  const forms = acceptedForms(key, part);
  let best: MatchDetail = { verdict: 'incorrect', score: 0, rule: 'none' };
  forms.forEach((form, i) => {
    best = better(best, compareForm(guess, form, i === 0, lv));
  });
  return best;
}

/** Word windows of a spoken sentence, used to find the artist/title wherever they were said. */
function windows(text: string, maxLen: number): string[] {
  // Keep the original words (casing, æ/ø/å) so the interpretation shown to players reads naturally;
  // judging normalises each window anyway.
  const words = text
    .split(/\s+/)
    .map((w) => (w === '&' || w === '+' ? w : w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')))
    .filter((w) => basicNormalize(w));
  const out: string[] = [];
  for (let n = 1; n <= Math.min(maxLen, words.length); n++) {
    for (let i = 0; i + n <= words.length; i++) out.push(words.slice(i, i + n).join(' '));
  }
  return out;
}

/**
 * Transcript fallback kept for compatibility: true if the sentence contains an accepted form word for word.
 */
export function transcriptContains(transcript: string, key: TrackKey, part: AnswerPart): boolean {
  if (!transcript) return false;
  const norm = normalizerFor(part);
  const t = ` ${norm(transcript)} `;
  return acceptedForms(key, part).some((f) => f.length >= 2 && t.includes(` ${f} `));
}

export interface GuessJudgement {
  verdicts: Partial<Record<AnswerPart, Verdict>>;
  /** What the judge understood as artist / title (the words that matched), regardless of which field they were in. */
  interpreted: Partial<Record<AnswerPart, string>>;
}

/**
 * Judge a whole guess using the answer key to sort out what was said:
 * the artist may be typed/said in the title field (or the other way round), or only exist
 * somewhere in the spoken sentence – the best match for each part wins.
 */
export function judgeGuessDetailed(
  guess: { artist: string; title: string; film?: string; transcript?: string },
  key: TrackKey,
  parts: AnswerPart[],
  opts: JudgeOptions = {},
): GuessJudgement {
  const verdicts: Partial<Record<AnswerPart, Verdict>> = {};
  const interpreted: Partial<Record<AnswerPart, string>> = {};
  const fields = [guess.artist ?? '', guess.title ?? '', guess.film ?? ''].map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    // The field meant for this part is tried first, then the other field (swapped order).
    const own = (guess[part] ?? '').trim();
    const candidates = [own, ...fields.filter((f) => f !== own)].filter(Boolean);
    if (guess.transcript) {
      const maxWords = Math.max(...acceptedForms(key, part).map((f) => f.split(' ').length), 1) + 1;
      candidates.push(...windows(guess.transcript, maxWords));
    }
    let best: MatchDetail = { verdict: candidates.length ? 'incorrect' : 'empty', score: 0, rule: 'none' };
    let bestText = '';
    for (const c of candidates) {
      const d = judgePart(c, key, part, opts);
      const b = better(best, d);
      if (b !== best) {
        best = b;
        bestText = c;
      }
    }
    verdicts[part] = best.verdict;
    if (best.verdict === 'correct' || best.verdict === 'uncertain') interpreted[part] = bestText;
    else if (own) interpreted[part] = own;
  }
  return { verdicts, interpreted };
}

export function judgeGuess(
  guess: { artist: string; title: string; film?: string; transcript?: string },
  key: TrackKey,
  parts: AnswerPart[],
  opts: JudgeOptions = {},
): Partial<Record<AnswerPart, Verdict>> {
  return judgeGuessDetailed(guess, key, parts, opts).verdicts;
}
