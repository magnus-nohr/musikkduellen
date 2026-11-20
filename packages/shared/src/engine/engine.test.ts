import { describe, expect, it } from 'vitest';
import {
  advance,
  buzz,
  correctAward,
  createMatch,
  eligibleBuzzers,
  endRound,
  passAnswer,
  pointsFromLedger,
  rematch,
  resolveReview,
  setMusic,
  startNextSet,
  startRound,
  submitAnswer,
} from './engine.js';
import { checkMatchWinner, checkSetWinner, configForMode, isSetPoint, maxSets } from './rules.js';
import { pickNextTrack, filterByCategories } from './trackPicker.js';
import type { EngineResult, GameEvent, MatchState, Player, TrackKey } from '../types.js';

const players: Player[] = [
  { id: 'p1', name: 'Magnus', wakePhrases: [] },
  { id: 'p2', name: 'Robert', wakePhrases: [] },
];

const U2: TrackKey = { id: 't-u2', artist: 'U2', title: 'One' };
const BOWIE: TrackKey = { id: 't-bowie', artist: 'David Bowie', title: 'Heroes' };

let n = 0;
const ids = () => `x${n++}`;

function must(r: EngineResult): { state: MatchState; events: GameEvent[] } {
  if (!r.ok) throw new Error(`${r.error}: ${r.message}`);
  return r;
}

function newRound(state: MatchState, key: TrackKey = U2) {
  return must(startRound(state, key.id, `r${n++}`)).state;
}

function answer(state: MatchState, playerId: string, artist: string, title: string, key: TrackKey = U2) {
  const rid = state.round!.id;
  const s1 = must(buzz(state, playerId, rid)).state;
  return must(submitAnswer(s1, playerId, rid, { artist, title, source: 'typed' }, key, ids));
}

function single(target = 10) {
  return createMatch(configForMode('single', target), players, 'm1');
}

/** Play a full round where `p` takes both points. */
function sweep(state: MatchState, p: string): MatchState {
  let s = newRound(state);
  s = answer(s, p, 'U2', 'One').state;
  return must(advance(s, s.round!.id)).state;
}

describe('match creation and players', () => {
  it('starts a new match with two registered players and zero points', () => {
    const s = single();
    expect(s.players.map((p) => p.name)).toEqual(['Magnus', 'Robert']);
    expect(s.points).toEqual({ p1: 0, p2: 0 });
    expect(s.phase).toBe('ready');
    expect(s.config).toEqual({ mode: 'single', targetPoints: 10, setsToWin: 1, tolerance: 'lenient' });
  });

  it('volleyball mode is first to three sets, max five sets', () => {
    expect(configForMode('volley').setsToWin).toBe(3);
    expect(maxSets(3)).toBe(5);
  });

  it('rejects fewer than two players', () => {
    expect(() => createMatch(configForMode('single'), [players[0]!])).toThrow();
  });
});

describe('round flow', () => {
  it('starting a round opens buzzing and plays music', () => {
    const r = must(startRound(single(), U2.id, 'r1'));
    expect(r.state.round?.status).toBe('open');
    expect(r.state.round?.music).toBe('playing');
    expect(r.events.map((e) => e.type)).toContain('roundStarted');
    expect(eligibleBuzzers(r.state)).toEqual(['p1', 'p2']);
  });

  it('buzz gives the floor and pauses music', () => {
    const s = newRound(single());
    const r = must(buzz(s, 'p2', s.round!.id));
    expect(r.state.round?.responder).toBe('p2');
    expect(r.state.round?.status).toBe('answering');
    expect(r.state.round?.music).toBe('paused');
  });

  it('both players buzz nearly simultaneously → first processed wins, second rejected', () => {
    const s = newRound(single());
    const first = must(buzz(s, 'p1', s.round!.id));
    const second = buzz(first.state, 'p2', s.round!.id);
    expect(first.state.round?.responder).toBe('p1');
    expect(second.ok).toBe(false);
  });

  it('rejects stale buzz for an earlier round', () => {
    const s = newRound(single());
    const r = buzz(s, 'p1', 'old-round');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('WRONG_ROUND');
  });

  it('cannot resume music while someone is answering', () => {
    let s = newRound(single());
    s = must(buzz(s, 'p1', s.round!.id)).state;
    expect(setMusic(s, s.round!.id, 'playing').ok).toBe(false);
  });
});

describe('scoring', () => {
  it('correct artist and title → 2 points and round complete', () => {
    const r = answer(newRound(single()), 'p2', 'U2', 'One');
    expect(r.state.points).toEqual({ p1: 0, p2: 2 });
    expect(r.state.round?.status).toBe('complete');
    expect(r.state.round?.endReason).toBe('allAwarded');
  });

  it('correct artist, wrong title → 1 point, opponent may steal the title', () => {
    const r = answer(newRound(single()), 'p2', 'U2', 'With or Without You');
    expect(r.state.points.p2).toBe(1);
    expect(r.state.round?.status).toBe('open');
    expect(r.events).toContainEqual({ type: 'stealOpen', playerId: 'p1', parts: ['title'] });
    expect(eligibleBuzzers(r.state)).toEqual(['p1']);
  });

  it('wrong artist, correct title → 1 point for title', () => {
    const r = answer(newRound(single()), 'p1', 'Coldplay', 'One');
    expect(r.state.points.p1).toBe(1);
    expect(r.state.round?.awards).toEqual({ artist: null, title: 'p1', film: null });
  });

  it('both wrong → 0 points, opponent may try for both', () => {
    const r = answer(newRound(single()), 'p1', 'Coldplay', 'Yellow');
    expect(r.state.points).toEqual({ p1: 0, p2: 0 });
    expect(r.events).toContainEqual({ type: 'stealOpen', playerId: 'p2', parts: ['artist', 'title'] });
  });

  it('opponent steals the remaining 1 point', () => {
    let s = answer(newRound(single()), 'p2', 'U2', 'Beautiful Day').state;
    s = answer(s, 'p1', '', 'One').state;
    expect(s.points).toEqual({ p1: 1, p2: 1 });
    expect(s.round?.status).toBe('complete');
  });

  it('opponent steals both points', () => {
    let s = answer(newRound(single()), 'p2', 'Coldplay', 'Yellow').state;
    s = answer(s, 'p1', 'U2', 'One').state;
    expect(s.points).toEqual({ p1: 2, p2: 0 });
    expect(s.round?.endReason).toBe('allAwarded');
  });

  it('a point is never awarded twice in the same round', () => {
    let s = answer(newRound(single()), 'p2', 'U2', 'Wrong').state;
    // p1 also says the (already awarded) artist – must not get it
    s = answer(s, 'p1', 'U2', 'Nope').state;
    expect(s.points).toEqual({ p1: 0, p2: 1 });
    expect(s.round?.awards.artist).toBe('p2');
    expect(s.ledger.filter((e) => e.part === 'artist')).toHaveLength(1);
  });

  it('each player has only one main attempt per track', () => {
    let s = answer(newRound(single()), 'p2', 'Coldplay', 'Yellow').state;
    const again = buzz(s, 'p2', s.round!.id);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error).toBe('ALREADY_ATTEMPTED');
    s = answer(s, 'p1', 'Coldplay', 'Yellow').state;
    expect(s.round?.status).toBe('complete');
    expect(s.round?.endReason).toBe('allAttempted');
  });

  it('only the responder can submit', () => {
    let s = newRound(single());
    s = must(buzz(s, 'p1', s.round!.id)).state;
    const r = submitAnswer(s, 'p2', s.round!.id, { artist: 'U2', title: 'One', source: 'typed' }, U2);
    expect(r.ok).toBe(false);
  });

  it('passing counts as the attempt and opens steal for opponent', () => {
    let s = newRound(single());
    s = must(buzz(s, 'p1', s.round!.id)).state;
    const r = must(passAnswer(s, 'p1', s.round!.id));
    expect(r.state.round?.attempted).toEqual(['p1']);
    expect(r.state.round?.status).toBe('open');
  });

  it('every point is traceable to a track, round and attempt', () => {
    const s = answer(newRound(single()), 'p2', 'U2', 'One').state;
    expect(s.ledger).toHaveLength(2);
    for (const e of s.ledger) {
      expect(e).toMatchObject({ trackId: U2.id, roundNumber: 1, setNumber: 1, playerId: 'p2', kind: 'answer', attemptIndex: 0 });
    }
    expect(pointsFromLedger(s, 'p2')).toBe(s.points.p2);
  });
});

describe('uncertain answers and review (normal tolerance)', () => {
  const single = () => createMatch(configForMode('single', 10, 'normal'), players, 'm1');
  it('surname-only artist is uncertain → review after round, approval awards point', () => {
    let s = newRound(single(), BOWIE);
    s = answer(s, 'p1', 'Bowie', 'Heroes', BOWIE).state;
    expect(s.points.p1).toBe(1); // title correct immediately
    expect(s.round?.status).toBe('open'); // artist still contestable by p2
    s = must(passAnswer(s, 'p2', s.round!.id)).state;
    expect(s.round?.status).toBe('review');
    const claim = s.round!.claims.artist[0]!;
    s = must(resolveReview(s, s.round!.id, { [claim.id]: true })).state;
    expect(s.points.p1).toBe(2);
    expect(s.round?.status).toBe('complete');
    expect(s.ledger.find((e) => e.part === 'artist')?.kind).toBe('review');
  });

  it('rejected uncertain claim lets the later correct steal win', () => {
    let s = newRound(single(), BOWIE);
    s = answer(s, 'p1', 'Bowie', 'Wrong', BOWIE).state;
    s = answer(s, 'p2', 'David Bowie', 'Heroes', BOWIE).state;
    // p2's artist is provisional behind p1's pending claim
    expect(s.round?.status).toBe('review');
    expect(s.points.p2).toBe(1); // title only so far
    const claim = s.round!.claims.artist.find((c) => c.playerId === 'p1')!;
    s = must(resolveReview(s, s.round!.id, { [claim.id]: false })).state;
    expect(s.points).toEqual({ p1: 0, p2: 2 });
  });

  it('review requires a decision for every pending claim', () => {
    let s = newRound(single(), BOWIE);
    s = answer(s, 'p1', 'Bowie', 'Heroes', BOWIE).state;
    s = must(passAnswer(s, 'p2', s.round!.id)).state;
    expect(resolveReview(s, s.round!.id, {}).ok).toBe(false);
  });
});

describe('lenient tolerance (default)', () => {
  it('surname only and swapped fields score directly', () => {
    let s = newRound(single(), BOWIE);
    s = answer(s, 'p1', 'Heroes', 'Bowie', BOWIE).state;
    expect(s.points.p1).toBe(2);
    expect(s.round?.attempts[0]?.interpreted).toEqual({ artist: 'Bowie', title: 'Heroes' });
  });
});

describe('no answer, interruptions and corrections', () => {
  it('track ends without answer → buzz still possible, host reveals → round complete with 0 points', () => {
    let s = newRound(single());
    s = must(setMusic(s, s.round!.id, 'ended')).state;
    expect(eligibleBuzzers(s)).toEqual(['p1', 'p2']);
    const r = must(endRound(s, s.round!.id, 'revealed'));
    expect(r.state.round?.status).toBe('complete');
    expect(r.state.points).toEqual({ p1: 0, p2: 0 });
    expect(must(advance(r.state, s.round!.id)).state.phase).toBe('ready');
  });

  it('interrupted playback (error) can be skipped', () => {
    let s = newRound(single());
    s = must(setMusic(s, s.round!.id, 'error', 'Filen mangler')).state;
    expect(s.round?.musicError).toBe('Filen mangler');
    s = must(endRound(s, s.round!.id, 'skipped')).state;
    expect(s.round?.endReason).toBe('skipped');
  });

  it('host can correct a wrongly awarded point', () => {
    let s = answer(newRound(single()), 'p1', 'U2', 'One').state;
    s = must(correctAward(s, s.round!.id, 'title', 'p2', ids)).state;
    expect(s.points).toEqual({ p1: 1, p2: 1 });
    s = must(correctAward(s, s.round!.id, 'artist', null, ids)).state;
    expect(s.points).toEqual({ p1: 0, p2: 1 });
    expect(pointsFromLedger(s, 'p1')).toBe(0);
    expect(s.ledger.filter((e) => e.kind === 'correction')).toHaveLength(3);
  });

  it('corrections are not allowed while the round is still running', () => {
    const s = newRound(single());
    expect(correctAward(s, s.round!.id, 'title', 'p2').ok).toBe(false);
  });
});

describe('set and match rules', () => {
  it('checkSetWinner requires target AND strict lead', () => {
    expect(checkSetWinner({ p1: 9, p2: 3 }, 10)).toBeNull();
    expect(checkSetWinner({ p1: 10, p2: 3 }, 10)).toBe('p1');
    expect(checkSetWinner({ p1: 10, p2: 10 }, 10)).toBeNull();
    expect(checkSetWinner({ p1: 11, p2: 12 }, 10)).toBe('p2');
  });

  it('single match is won on reaching 10 points with a lead', () => {
    let s = single();
    for (let i = 0; i < 4; i++) s = sweep(s, 'p1');
    expect(s.points.p1).toBe(8);
    expect(s.phase).toBe('ready');
    let r = newRound(s);
    r = answer(r, 'p1', 'U2', 'One').state;
    const adv = must(advance(r, r.round!.id));
    expect(adv.state.phase).toBe('matchOver');
    expect(adv.state.winner).toBe('p1');
    expect(adv.events.map((e) => e.type)).toEqual(['setWon', 'matchWon']);
  });

  it('tie at the target continues until someone leads after a completed round', () => {
    let s = single();
    for (let i = 0; i < 4; i++) s = sweep(s, 'p1');
    for (let i = 0; i < 4; i++) s = sweep(s, 'p2');
    // 8–8. Round: p1 gets artist, p2 steals title → 9–9
    let r = newRound(s);
    r = answer(r, 'p1', 'U2', 'x').state;
    r = answer(r, 'p2', '', 'One').state;
    s = must(advance(r, r.round!.id)).state;
    expect(s.points).toEqual({ p1: 9, p2: 9 });
    // Round: both get one → 10–10 → no winner
    r = newRound(s);
    r = answer(r, 'p2', 'U2', 'x').state;
    r = answer(r, 'p1', '', 'One').state;
    s = must(advance(r, r.round!.id)).state;
    expect(s.points).toEqual({ p1: 10, p2: 10 });
    expect(s.phase).toBe('ready');
    // Next round p2 takes one point → 10–11 → p2 wins
    r = newRound(s);
    r = answer(r, 'p2', 'U2', 'x').state;
    r = must(passAnswer(r, 'p1', r.round!.id)).state;
    const adv = must(advance(r, r.round!.id));
    expect(adv.state.points).toEqual({ p1: 10, p2: 11 });
    expect(adv.state.winner).toBe('p2');
  });

  it('set point is announced when a player can win in this round', () => {
    expect(isSetPoint({ p1: 8, p2: 2 }, 10, 'p1')).toBe(true);
    expect(isSetPoint({ p1: 7, p2: 2 }, 10, 'p1')).toBe(false);
    expect(isSetPoint({ p1: 8, p2: 10 }, 10, 'p1')).toBe(false);
    let s = single();
    for (let i = 0; i < 4; i++) s = sweep(s, 'p1');
    const r = must(startRound(s, 't2', 'rr'));
    expect(r.events).toContainEqual({ type: 'setPoint', playerId: 'p1', matchPoint: true });
  });

  it('volleyball: set win keeps sets, resets points; three sets wins the match', () => {
    let s = createMatch(configForMode('volley'), players, 'mv');
    const playSet = (winner: string) => {
      for (let i = 0; i < 5; i++) s = sweep(s, winner);
    };
    playSet('p1');
    expect(s.phase).toBe('setOver');
    expect(s.setsWon).toEqual({ p1: 1, p2: 0 });
    expect(s.lastSetWinner).toBe('p1');
    s = must(startNextSet(s)).state;
    expect(s.points).toEqual({ p1: 0, p2: 0 });
    expect(s.setNumber).toBe(2);
    playSet('p2');
    s = must(startNextSet(s)).state;
    playSet('p1');
    expect(s.setsWon).toEqual({ p1: 2, p2: 1 });
    s = must(startNextSet(s)).state;
    playSet('p1');
    expect(s.phase).toBe('matchOver');
    expect(s.winner).toBe('p1');
    expect(s.setHistory).toHaveLength(4);
    expect(checkMatchWinner(s.setsWon, 3)).toBe('p1');
  });

  it('volleyball goes to max five sets at 2–2', () => {
    let s = createMatch(configForMode('volley'), players, 'mv5');
    const order = ['p1', 'p2', 'p1', 'p2', 'p2'];
    order.forEach((w, i) => {
      for (let k = 0; k < 5; k++) s = sweep(s, w);
      if (i < order.length - 1) s = must(startNextSet(s)).state;
    });
    expect(s.setNumber).toBe(5);
    expect(s.winner).toBe('p2');
  });

  it('rematch starts a fresh match with same players and mode', () => {
    let s = single();
    s = sweep(s, 'p1');
    const fresh = rematch(s, 'm2');
    expect(fresh.points).toEqual({ p1: 0, p2: 0 });
    expect(fresh.players).toEqual(s.players);
    expect(fresh.config).toEqual(s.config);
    expect(fresh.playedTrackIds).toEqual([]);
  });

  it('cannot start a new round while a round is unfinished', () => {
    const s = newRound(single());
    expect(startRound(s, 'other').ok).toBe(false);
  });
});

describe('track picker', () => {
  it('never repeats a track within a match while unplayed tracks remain', () => {
    const pool = ['a', 'b', 'c', 'd', 'e'];
    const played: string[] = [];
    for (let i = 0; i < pool.length; i++) {
      const r = pickNextTrack(pool, played);
      expect(r.exhausted).toBe(false);
      expect(played).not.toContain(r.trackId);
      played.push(r.trackId!);
    }
    expect(new Set(played).size).toBe(5);
    const after = pickNextTrack(pool, played);
    expect(after.exhausted).toBe(true);
    expect(after.trackId).not.toBe(played[4]);
  });

  it('is random (uses injected rng)', () => {
    expect(pickNextTrack(['a', 'b', 'c'], [], () => 0).trackId).toBe('a');
    expect(pickNextTrack(['a', 'b', 'c'], [], () => 0.99).trackId).toBe('c');
  });

  it('returns null for an empty pool', () => {
    expect(pickNextTrack([], []).trackId).toBeNull();
  });

  it('filters by categories (case-insensitive), empty = all', () => {
    const tracks = [
      { id: '1', categories: ['Rock', '1980-tallet'] },
      { id: '2', categories: ['Pop'] },
      { id: '3' },
    ];
    expect(filterByCategories(tracks, []).length).toBe(3);
    expect(filterByCategories(tracks, ['rock']).map((t) => t.id)).toEqual(['1']);
    expect(filterByCategories(tracks, ['Pop', '1980-tallet']).map((t) => t.id)).toEqual(['1', '2']);
  });
});

describe('Movies mode (only the film)', () => {
  const TITANIC: TrackKey = { id: 't-titanic', artist: 'Celine Dion', title: 'My Heart Will Go On', film: 'Titanic' };
  const movies = () => createMatch(configForMode('single', 3, 'lenient', 'movies'), players, 'mm');

  it('a round has only the film part; correct film gives 1 point and ends the round', () => {
    let s = must(startRound(movies(), TITANIC.id, 'r1')).state;
    expect(s.round?.parts).toEqual(['film']);
    s = must(buzz(s, 'p1', 'r1')).state;
    const r = must(submitAnswer(s, 'p1', 'r1', { artist: '', title: '', film: 'Titanic', source: 'speech' }, TITANIC));
    expect(r.state.points).toEqual({ p1: 1, p2: 0 });
    expect(r.state.round?.status).toBe('complete');
  });

  it('the song title or artist is not the answer; the opponent can steal the film', () => {
    let s = must(startRound(movies(), TITANIC.id, 'r1')).state;
    s = must(buzz(s, 'p1', 'r1')).state;
    s = must(submitAnswer(s, 'p1', 'r1', { artist: 'Celine Dion', title: 'My Heart Will Go On', source: 'typed' }, TITANIC)).state;
    expect(s.points.p1).toBe(0);
    expect(s.round?.status).toBe('open');
    s = must(buzz(s, 'p2', 'r1')).state;
    // spoken sentence: the film is found anywhere in it
    s = must(submitAnswer(s, 'p2', 'r1', { artist: '', title: '', transcript: 'det er fra filmen Titanic', source: 'speech' }, TITANIC)).state;
    expect(s.points.p2).toBe(1);
  });

  it('set point is announced one point from the target (max 1 point per round)', () => {
    let s = movies();
    s.points = { p1: 2, p2: 0 };
    const r = must(startRound(s, TITANIC.id, 'r1'));
    expect(r.events).toContainEqual({ type: 'setPoint', playerId: 'p1', matchPoint: true });
    s = { ...movies(), points: { p1: 1, p2: 0 } };
    expect(must(startRound(s, TITANIC.id, 'r2')).events.some((e) => e.type === 'setPoint')).toBe(false);
  });

  it('film names ignore soundtrack labels', () => {
    let s = must(startRound(movies(), 'x', 'r1')).state;
    const key: TrackKey = { id: 'x', artist: 'a', title: 't', film: 'Top Gun (Original Motion Picture Soundtrack)' };
    s = must(buzz(s, 'p2', 'r1')).state;
    expect(must(submitAnswer(s, 'p2', 'r1', { artist: '', title: '', film: 'Top Gun', source: 'typed' }, key)).state.points.p2).toBe(1);
  });
});
