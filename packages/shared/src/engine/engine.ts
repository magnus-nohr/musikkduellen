/**
 * Musikkduellen game engine – pure, deterministic state transitions.
 *
 * Every action takes the current MatchState and returns either a new state plus domain
 * events, or an error. The engine has no I/O, no timers and no randomness of its own
 * (ids and track choice are injected), so it can be unit tested in isolation and run
 * authoritatively on the server.
 */
import { judgeGuessDetailed } from '../answers/matcher.js';
import type {
  AnswerPart,
  Attempt,
  EngineErrorCode,
  EngineResult,
  GameEvent,
  Guess,
  MatchConfig,
  MatchState,
  MusicStatus,
  PartClaim,
  Player,
  PlayerId,
  RoundEndReason,
  RoundState,
  ScoreEntry,
  ScoreEntryKind,
  TrackKey,
} from '../types.js';
import { partsForQuiz } from '../types.js';
import { checkMatchWinner, checkSetWinner, isSetPoint } from './rules.js';

export type IdFn = () => string;

let fallbackCounter = 0;
const defaultId: IdFn = () => `id${Date.now().toString(36)}${(fallbackCounter++).toString(36)}`;

function fail(error: EngineErrorCode, message: string): EngineResult {
  return { ok: false, error, message };
}

function ok(state: MatchState, events: GameEvent[] = []): EngineResult {
  return { ok: true, state, events };
}

/** Structured clone that is cheap enough for our small state objects. */
function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function zeroes(players: Player[]): Record<PlayerId, number> {
  return Object.fromEntries(players.map((p) => [p.id, 0]));
}

export function createMatch(config: MatchConfig, players: Player[], id: string = defaultId()): MatchState {
  if (players.length < 2) throw new Error('A match needs at least two players');
  const ids = new Set(players.map((p) => p.id));
  if (ids.size !== players.length) throw new Error('Player ids must be unique');
  return {
    id,
    config: { ...config },
    players: players.map((p) => ({ ...p, wakePhrases: [...p.wakePhrases] })),
    phase: 'ready',
    setNumber: 1,
    points: zeroes(players),
    setsWon: zeroes(players),
    setHistory: [],
    round: null,
    roundsPlayed: 0,
    roundsInSet: 0,
    playedTrackIds: [],
    ledger: [],
    lastSetWinner: null,
    winner: null,
  };
}

/** Start a new round with the given (already chosen) track. */
export function startRound(state: MatchState, trackId: string, roundId: string = defaultId()): EngineResult {
  if (state.phase !== 'ready') return fail('WRONG_PHASE', 'Kan bare starte en ny låt når forrige runde er ferdig.');
  const s = clone(state);
  s.roundsPlayed += 1;
  s.roundsInSet += 1;
  s.playedTrackIds.push(trackId);
  const round: RoundState = {
    id: roundId,
    number: s.roundsPlayed,
    setNumber: s.setNumber,
    trackId,
    parts: partsForQuiz(s.config.quiz),
    status: 'open',
    music: 'playing',
    responder: null,
    attempted: [],
    awards: { artist: null, title: null, film: null },
    claims: { artist: [], title: [], film: [] },
    attempts: [],
    endReason: null,
  };
  s.round = round;
  s.phase = 'round';
  const events: GameEvent[] = [{ type: 'roundStarted', roundNumber: round.number, setNumber: s.setNumber }];
  if (s.roundsPlayed === 1) events.unshift({ type: 'matchStarted' });
  for (const p of s.players) {
    if (isSetPoint(s.points, s.config.targetPoints, p.id, round.parts.length)) {
      events.push({ type: 'setPoint', playerId: p.id, matchPoint: (s.setsWon[p.id] ?? 0) + 1 >= s.config.setsToWin });
    }
  }
  return ok(s, events);
}

function requireRound(state: MatchState, roundId: string): RoundState | EngineResult {
  if (state.phase !== 'round' || !state.round) return fail('WRONG_PHASE', 'Ingen aktiv runde.');
  if (state.round.id !== roundId) return fail('WRONG_ROUND', 'Hendelsen gjelder en tidligere låt.');
  return state.round;
}

function isResult(v: RoundState | EngineResult): v is EngineResult {
  return (v as EngineResult).ok !== undefined;
}

/** Parts of a round (older stored states without `parts` are music rounds). */
export function roundParts(round: RoundState): AnswerPart[] {
  return round.parts ?? ['artist', 'title'];
}

/** Parts that can still be won (not yet definitively awarded). */
export function openParts(round: RoundState): AnswerPart[] {
  return roundParts(round).filter((p) => (round.awards[p] ?? null) === null);
}

/** Players allowed to buzz right now. */
export function eligibleBuzzers(state: MatchState): PlayerId[] {
  const r = state.round;
  if (state.phase !== 'round' || !r || r.status !== 'open') return [];
  return state.players.map((p) => p.id).filter((id) => !r.attempted.includes(id));
}

/**
 * A player claims the floor. The first valid buzz wins; the server processes events in
 * arrival order, so near-simultaneous buzzes are resolved consistently.
 */
export function buzz(state: MatchState, playerId: PlayerId, roundId: string): EngineResult {
  const r0 = requireRound(state, roundId);
  if (isResult(r0)) return r0;
  if (!state.players.some((p) => p.id === playerId)) return fail('UNKNOWN_PLAYER', 'Ukjent spiller.');
  if (r0.status !== 'open') return fail('NOT_ALLOWED', 'Noen har allerede ordet.');
  if (r0.attempted.includes(playerId)) return fail('ALREADY_ATTEMPTED', 'Du har allerede svart på denne låten.');
  const s = clone(state);
  const r = s.round!;
  const steal = r.attempted.length > 0;
  r.status = 'answering';
  r.responder = playerId;
  const events: GameEvent[] = [{ type: 'buzz', playerId, steal }];
  if (r.music === 'playing') {
    r.music = 'paused';
    events.push({ type: 'musicChanged', music: 'paused' });
  }
  return ok(s, events);
}

function addEntry(
  s: MatchState,
  r: RoundState,
  playerId: PlayerId,
  part: AnswerPart,
  delta: 1 | -1,
  kind: ScoreEntryKind,
  attemptIndex: number | null,
  idFn: IdFn,
) {
  const entry: ScoreEntry = {
    id: idFn(),
    setNumber: s.setNumber,
    roundNumber: r.number,
    trackId: r.trackId,
    playerId,
    part,
    delta,
    kind,
    attemptIndex,
  };
  s.ledger.push(entry);
  s.points[playerId] = (s.points[playerId] ?? 0) + delta;
}

/**
 * Submit an answer for the player who has the floor. Only parts that are still open are judged.
 * - correct  → point awarded immediately (unless an earlier uncertain claim on that part is pending)
 * - uncertain→ recorded as a pending claim, decided at review once the round is over
 * - incorrect/empty → nothing
 */
export function submitAnswer(
  state: MatchState,
  playerId: PlayerId,
  roundId: string,
  guess: Guess,
  key: TrackKey,
  idFn: IdFn = defaultId,
): EngineResult {
  const r0 = requireRound(state, roundId);
  if (isResult(r0)) return r0;
  if (r0.status !== 'answering') return fail('NOT_ALLOWED', 'Ingen har ordet nå.');
  if (r0.responder !== playerId) return fail('NOT_RESPONDER', 'Det er ikke din tur til å svare.');
  if (key.id !== r0.trackId) return fail('INVALID', 'Fasiten tilhører en annen låt.');
  const s = clone(state);
  const r = s.round!;
  const parts = openParts(r);
  const { verdicts, interpreted } = judgeGuessDetailed(guess, key, parts, { tolerance: s.config.tolerance });
  const attempt: Attempt = {
    index: r.attempts.length,
    playerId,
    guess: {
      artist: guess.artist.slice(0, 200),
      title: guess.title.slice(0, 200),
      film: guess.film?.slice(0, 200),
      transcript: guess.transcript?.slice(0, 500),
      source: guess.source,
    },
    verdicts,
    interpreted,
    passed: false,
  };
  r.attempts.push(attempt);

  const events: GameEvent[] = [];
  const awarded: AnswerPart[] = [];
  for (const part of parts) {
    const v = verdicts[part];
    if (v !== 'correct' && v !== 'uncertain') continue;
    const claim: PartClaim = {
      id: idFn(),
      playerId,
      attemptIndex: attempt.index,
      guess: interpreted[part] || attempt.guess[part] || (attempt.guess.transcript ?? ''),
      verdict: v,
      approved: v === 'correct' ? true : null,
    };
    r.claims[part] ??= [];
    const pendingBefore = r.claims[part].some((c) => c.verdict === 'uncertain' && c.approved === null);
    r.claims[part].push(claim);
    if (v === 'correct' && !pendingBefore) {
      r.awards[part] = playerId;
      addEntry(s, r, playerId, part, 1, 'answer', attempt.index, idFn);
      awarded.push(part);
    }
  }
  events.push({ type: 'answerJudged', playerId, verdicts, awarded, passed: false });
  for (const part of awarded) events.push({ type: 'awarded', playerId, part, via: 'answer' });
  return finishAttempt(s, playerId, events, idFn);
}

/** The player with the floor gives up (counts as their attempt). */
export function passAnswer(state: MatchState, playerId: PlayerId, roundId: string, idFn: IdFn = defaultId): EngineResult {
  const r0 = requireRound(state, roundId);
  if (isResult(r0)) return r0;
  const s = clone(state);
  const r = s.round!;
  if (r.status === 'answering') {
    if (r.responder !== playerId) return fail('NOT_RESPONDER', 'Det er ikke din tur til å svare.');
  } else if (r.status === 'open') {
    // A player may also decline their chance to steal without buzzing.
    if (r.attempted.includes(playerId)) return fail('ALREADY_ATTEMPTED', 'Du har allerede svart.');
    if (!s.players.some((p) => p.id === playerId)) return fail('UNKNOWN_PLAYER', 'Ukjent spiller.');
  } else {
    return fail('NOT_ALLOWED', 'Kan ikke stå over nå.');
  }
  r.attempts.push({
    index: r.attempts.length,
    playerId,
    guess: { artist: '', title: '', source: 'host' },
    verdicts: {},
    passed: true,
  });
  const events: GameEvent[] = [{ type: 'answerJudged', playerId, verdicts: {}, awarded: [], passed: true }];
  return finishAttempt(s, playerId, events, idFn);
}

function hasPendingClaims(r: RoundState): boolean {
  return roundParts(r).some((p) => (r.claims[p] ?? []).some((c) => c.verdict === 'uncertain' && c.approved === null));
}

function finishAttempt(s: MatchState, playerId: PlayerId, events: GameEvent[], idFn: IdFn): EngineResult {
  const r = s.round!;
  if (!r.attempted.includes(playerId)) r.attempted.push(playerId);
  r.responder = null;
  const allAwarded = openParts(r).length === 0;
  const remaining = s.players.map((p) => p.id).filter((id) => !r.attempted.includes(id));
  if (allAwarded) return completeRound(s, 'allAwarded', events, idFn);
  if (remaining.length === 0) return completeRound(s, 'allAttempted', events, idFn);
  r.status = 'open';
  for (const id of remaining) events.push({ type: 'stealOpen', playerId: id, parts: openParts(r) });
  return ok(s, events);
}

function completeRound(s: MatchState, reason: RoundEndReason, events: GameEvent[], idFn: IdFn): EngineResult {
  const r = s.round!;
  r.responder = null;
  r.endReason = reason;
  if (r.music === 'playing') {
    r.music = 'paused';
    events.push({ type: 'musicChanged', music: 'paused' });
  }
  if (hasPendingClaims(r)) {
    r.status = 'review';
    events.push({ type: 'reviewNeeded' });
    return ok(s, events);
  }
  // Settle any provisional "correct" claims that were waiting behind (now resolved) uncertain ones.
  settleClaims(s, r, events, idFn);
  r.status = 'complete';
  events.push({ type: 'roundComplete', reason, awards: { ...r.awards } });
  return ok(s, events);
}

/** Award each still-unawarded part to the first claim that is correct or approved. */
function settleClaims(s: MatchState, r: RoundState, events: GameEvent[], idFn: IdFn) {
  for (const part of roundParts(r)) {
    if ((r.awards[part] ?? null) !== null) continue;
    const winner = (r.claims[part] ?? []).find((c) => c.approved === true);
    if (winner) {
      r.awards[part] = winner.playerId;
      const kind: ScoreEntryKind = winner.verdict === 'uncertain' ? 'review' : 'answer';
      addEntry(s, r, winner.playerId, part, 1, kind, winner.attemptIndex, idFn);
      events.push({ type: 'awarded', playerId: winner.playerId, part, via: kind });
    }
  }
}

/**
 * Host decides on uncertain claims after the round (the answer key is visible at this point,
 * so the decision is fair and does not leak anything to a player who could still steal).
 */
export function resolveReview(
  state: MatchState,
  roundId: string,
  decisions: Record<string, boolean>,
  idFn: IdFn = defaultId,
): EngineResult {
  const r0 = requireRound(state, roundId);
  if (isResult(r0)) return r0;
  if (r0.status !== 'review') return fail('NOT_ALLOWED', 'Ingen svar venter på vurdering.');
  const s = clone(state);
  const r = s.round!;
  for (const part of roundParts(r)) {
    for (const c of r.claims[part] ?? []) {
      if (c.verdict === 'uncertain' && c.approved === null) {
        const d = decisions[c.id];
        if (typeof d !== 'boolean') return fail('INVALID', 'Alle usikre svar må godkjennes eller avvises.');
        c.approved = d;
      }
    }
  }
  const events: GameEvent[] = [];
  settleClaims(s, r, events, idFn);
  r.status = 'complete';
  events.push({ type: 'roundComplete', reason: r.endReason ?? 'revealed', awards: { ...r.awards } });
  return ok(s, events);
}

/** Host ends the round now: "Avslør svaret" (nobody knows) or "Hopp over" (something went wrong). */
export function endRound(state: MatchState, roundId: string, reason: 'revealed' | 'skipped', idFn: IdFn = defaultId): EngineResult {
  const r0 = requireRound(state, roundId);
  if (isResult(r0)) return r0;
  if (r0.status === 'complete' || r0.status === 'review') return fail('NOT_ALLOWED', 'Runden er allerede avsluttet.');
  const s = clone(state);
  return completeRound(s, reason, [], idFn);
}

/** Music transport state, reported by the host device that plays the audio. */
export function setMusic(state: MatchState, roundId: string, music: MusicStatus, error?: string): EngineResult {
  const r0 = requireRound(state, roundId);
  if (isResult(r0)) return r0;
  if (music === 'playing' && r0.status === 'answering') return fail('NOT_ALLOWED', 'Musikken står på pause mens noen svarer.');
  if (r0.music === music) return ok(state, []);
  const s = clone(state);
  s.round!.music = music;
  if (music === 'error') s.round!.musicError = error?.slice(0, 200) ?? 'Ukjent feil';
  else delete s.round!.musicError;
  return ok(s, [{ type: 'musicChanged', music }]);
}

/**
 * Manual correction of a wrongly awarded (or missed) point for a completed round.
 * Reassigns the part to another player or to nobody, recorded as correction entries in the ledger.
 */
export function correctAward(
  state: MatchState,
  roundId: string,
  part: AnswerPart,
  to: PlayerId | null,
  idFn: IdFn = defaultId,
): EngineResult {
  const r0 = requireRound(state, roundId);
  if (isResult(r0)) return r0;
  if (r0.status !== 'complete') return fail('NOT_ALLOWED', 'Poeng kan rettes når runden er avsluttet.');
  if (!roundParts(r0).includes(part)) return fail('INVALID', 'Denne delen finnes ikke i denne runden.');
  if (to !== null && !state.players.some((p) => p.id === to)) return fail('UNKNOWN_PLAYER', 'Ukjent spiller.');
  const from = r0.awards[part] ?? null;
  if (from === to) return ok(state, []);
  const s = clone(state);
  const r = s.round!;
  if (from) addEntry(s, r, from, part, -1, 'correction', null, idFn);
  if (to) addEntry(s, r, to, part, 1, 'correction', null, idFn);
  r.awards[part] = to;
  const events: GameEvent[] = [{ type: 'corrected', part, from, to }];
  if (to) events.push({ type: 'awarded', playerId: to, part, via: 'correction' });
  return ok(s, events);
}

/**
 * Move on after a completed round. Applies the set/match winner rules:
 * → 'setOver' / 'matchOver' when someone has won, otherwise 'ready' for the next track.
 */
export function advance(state: MatchState, roundId: string): EngineResult {
  const r0 = requireRound(state, roundId);
  if (isResult(r0)) return r0;
  if (r0.status !== 'complete') return fail('NOT_ALLOWED', 'Runden er ikke ferdig ennå.');
  const s = clone(state);
  const events: GameEvent[] = [];
  const setWinner = checkSetWinner(s.points, s.config.targetPoints);
  if (!setWinner) {
    s.phase = 'ready';
    return ok(s, events);
  }
  s.setsWon[setWinner] = (s.setsWon[setWinner] ?? 0) + 1;
  s.setHistory.push({ setNumber: s.setNumber, winner: setWinner, points: { ...s.points }, rounds: s.roundsInSet });
  s.lastSetWinner = setWinner;
  events.push({ type: 'setWon', playerId: setWinner, setNumber: s.setNumber });
  const matchWinner = checkMatchWinner(s.setsWon, s.config.setsToWin);
  if (matchWinner) {
    s.winner = matchWinner;
    s.phase = 'matchOver';
    events.push({ type: 'matchWon', playerId: matchWinner });
  } else {
    s.phase = 'setOver';
  }
  return ok(s, events);
}

/** Start the next set in volleyball mode: points reset, sets won are kept. */
export function startNextSet(state: MatchState): EngineResult {
  if (state.phase !== 'setOver') return fail('WRONG_PHASE', 'Settet er ikke ferdig.');
  const s = clone(state);
  s.setNumber += 1;
  s.points = zeroes(s.players);
  s.roundsInSet = 0;
  s.round = null;
  s.phase = 'ready';
  return ok(s, [{ type: 'setStarted', setNumber: s.setNumber }]);
}

/** New match with the same players and settings. */
export function rematch(state: MatchState, id: string = defaultId()): MatchState {
  return createMatch(state.config, state.players, id);
}

/** Current score for a player recomputed from the ledger (for audits/tests). */
export function pointsFromLedger(state: MatchState, playerId: PlayerId, setNumber = state.setNumber): number {
  return state.ledger.filter((e) => e.playerId === playerId && e.setNumber === setNumber).reduce((a, e) => a + e.delta, 0);
}
