/**
 * Core domain types for Musikkduellen.
 * The engine is player-count agnostic (PlayerId is a string), but v1 UI uses two players.
 */

export type PlayerId = string;

export type GameMode = 'single' | 'volley';

/** What is being guessed: artist + title (music) or the film a soundtrack song is from (movies). */
export type QuizKind = 'music' | 'movies';

export interface MatchConfig {
  mode: GameMode;
  /** Minimum points needed to win a set (default 10). */
  targetPoints: number;
  /** Sets needed to win the match (single = 1, volley = 3). */
  setsToWin: number;
  /** How forgiving answer judging is (default 'lenient'). */
  tolerance?: 'strict' | 'normal' | 'lenient' | 'veryLenient';
  /** Music quiz (artist + title) or Movies (only the film). Default 'music'. */
  quiz?: QuizKind;
}

export interface Player {
  id: PlayerId;
  name: string;
  /** Extra spoken activation phrases, e.g. "Magnus svarer". The name itself is always a phrase. */
  wakePhrases: string[];
}

export type AnswerPart = 'artist' | 'title' | 'film';
/** All parts that exist. A round only uses the parts of its quiz kind (see partsForQuiz). */
export const ANSWER_PARTS: readonly AnswerPart[] = ['artist', 'title', 'film'] as const;

export function partsForQuiz(quiz: QuizKind | undefined): AnswerPart[] {
  return quiz === 'movies' ? ['film'] : ['artist', 'title'];
}

/** Result of judging one part of one guess. */
export type Verdict = 'correct' | 'incorrect' | 'uncertain' | 'empty';

export type AnswerSource = 'typed' | 'speech' | 'host';

/** The protected answer key for a track. Never sent to participants before reveal. */
export interface TrackKey {
  id: string;
  artist: string;
  title: string;
  artistAliases?: string[];
  titleAliases?: string[];
  /** Film the song is from (soundtrack) – the answer in Movies mode. */
  film?: string;
  filmAliases?: string[];
  /** User-defined or reliably derived categories (e.g. "1980-tallet", "Rock"). */
  categories?: string[];
}

export interface Guess {
  artist: string;
  title: string;
  film?: string;
  /** Raw speech transcript, if the answer came from speech recognition. */
  transcript?: string;
  source: AnswerSource;
}

/** One claim on one part by one attempt. Ordered by time. */
export interface PartClaim {
  id: string;
  playerId: PlayerId;
  attemptIndex: number;
  guess: string;
  verdict: 'correct' | 'uncertain';
  /** For uncertain claims: decision made at review (null = not yet decided). */
  approved: boolean | null;
}

export interface Attempt {
  index: number;
  playerId: PlayerId;
  guess: Guess;
  /** Verdict per part that was open when the attempt was made. */
  verdicts: Partial<Record<AnswerPart, Verdict>>;
  /** What the judge understood as artist / title (matched against the key, whichever field or order it came in). */
  interpreted?: Partial<Record<AnswerPart, string>>;
  passed: boolean;
}

export type RoundStatus =
  /** Music may be playing, eligible players may buzz. */
  | 'open'
  /** A player has the floor; music is paused. */
  | 'answering'
  /** Round is over, but uncertain claims must be approved/rejected (answer key is visible). */
  | 'review'
  /** Round finished, answer revealed. Corrections allowed until advance. */
  | 'complete';

export type MusicStatus = 'playing' | 'paused' | 'ended' | 'error';

export type RoundEndReason = 'allAwarded' | 'allAttempted' | 'revealed' | 'skipped';

export interface RoundState {
  id: string;
  /** 1-based round number within the whole match. */
  number: number;
  setNumber: number;
  trackId: string;
  /** Which parts can be won in this round (artist+title, or film). */
  parts: AnswerPart[];
  status: RoundStatus;
  music: MusicStatus;
  musicError?: string;
  responder: PlayerId | null;
  attempted: PlayerId[];
  awards: Record<AnswerPart, PlayerId | null>;
  claims: Record<AnswerPart, PartClaim[]>;
  attempts: Attempt[];
  endReason: RoundEndReason | null;
}

export type ScoreEntryKind = 'answer' | 'review' | 'correction';

/** Every point is traceable to a set, round, track, part and (where relevant) an attempt. */
export interface ScoreEntry {
  id: string;
  setNumber: number;
  roundNumber: number;
  trackId: string;
  playerId: PlayerId;
  part: AnswerPart;
  delta: 1 | -1;
  kind: ScoreEntryKind;
  attemptIndex: number | null;
}

export type MatchPhase =
  /** Waiting for the next round to be started (before first round or between rounds). */
  | 'ready'
  | 'round'
  | 'setOver'
  | 'matchOver';

export interface SetResult {
  setNumber: number;
  winner: PlayerId;
  points: Record<PlayerId, number>;
  rounds: number;
}

export interface MatchState {
  id: string;
  config: MatchConfig;
  players: Player[];
  phase: MatchPhase;
  setNumber: number;
  points: Record<PlayerId, number>;
  setsWon: Record<PlayerId, number>;
  setHistory: SetResult[];
  round: RoundState | null;
  roundsPlayed: number;
  roundsInSet: number;
  playedTrackIds: string[];
  ledger: ScoreEntry[];
  lastSetWinner: PlayerId | null;
  winner: PlayerId | null;
}

/** Domain events emitted by the engine – drive banners, sound effects and quizmaster speech. */
export type GameEvent =
  | { type: 'matchStarted' }
  | { type: 'roundStarted'; roundNumber: number; setNumber: number }
  | { type: 'buzz'; playerId: PlayerId; steal: boolean }
  | { type: 'answerJudged'; playerId: PlayerId; verdicts: Partial<Record<AnswerPart, Verdict>>; awarded: AnswerPart[]; passed: boolean }
  | { type: 'stealOpen'; playerId: PlayerId; parts: AnswerPart[] }
  | { type: 'reviewNeeded' }
  | { type: 'awarded'; playerId: PlayerId; part: AnswerPart; via: ScoreEntryKind }
  | { type: 'roundComplete'; reason: RoundEndReason; awards: Record<AnswerPart, PlayerId | null> }
  | { type: 'setPoint'; playerId: PlayerId; matchPoint: boolean }
  | { type: 'setWon'; playerId: PlayerId; setNumber: number }
  | { type: 'matchWon'; playerId: PlayerId }
  | { type: 'setStarted'; setNumber: number }
  | { type: 'musicChanged'; music: MusicStatus }
  | { type: 'corrected'; part: AnswerPart; from: PlayerId | null; to: PlayerId | null }
  | { type: 'libraryExhausted' };

export type EngineErrorCode =
  | 'WRONG_PHASE'
  | 'WRONG_ROUND'
  | 'NOT_ALLOWED'
  | 'ALREADY_ATTEMPTED'
  | 'NOT_RESPONDER'
  | 'UNKNOWN_PLAYER'
  | 'INVALID';

export type EngineResult =
  | { ok: true; state: MatchState; events: GameEvent[] }
  | { ok: false; error: EngineErrorCode; message: string };
