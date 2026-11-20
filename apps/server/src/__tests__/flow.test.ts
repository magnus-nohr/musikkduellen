import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PublicRoomState } from '@musikkduellen/shared';
import {
  TRACKS,
  roundOf,
  setupRoom,
  startMatch,
  startServer,
  trackById,
  type Harness,
  type RoomSetup,
  type TestClient,
} from './helpers.js';

let h: Harness;
beforeEach(async () => {
  h = await startServer();
});
afterEach(async () => {
  await h.close();
});

type Who = 'p1' | 'p2';

/** Buzz + answer from the player's own device; waits until the server has judged the attempt. */
async function play(r: RoomSetup, who: Who, roundId: string, answer: { artist?: string; title?: string } | 'pass') {
  const dev: TestClient = r[who];
  expect(await dev.emit('game:buzz', { roundId, playerId: who }), `${who} buzz`).toEqual({ ok: true });
  const before = r.host.last?.match?.round?.attempts.length ?? 0;
  const res =
    answer === 'pass'
      ? await dev.emit('game:pass', { roundId, playerId: who })
      : await dev.emit('game:answer', { roundId, playerId: who, artist: answer.artist ?? '', title: answer.title ?? '', source: 'typed' });
  expect(res, `${who} answer`).toEqual({ ok: true });
  return r.host.waitFor((s) => s.match?.round?.id === roundId && s.match.round.attempts.length > before && s.match.round.responder === null);
}

async function advance(r: RoomSetup, roundId: string): Promise<PublicRoomState> {
  expect(await r.host.emit('host:advance', { roundId })).toEqual({ ok: true });
  return r.host.waitFor((s) => s.match?.round?.id !== roundId || s.match.phase !== 'round');
}

describe('concurrency and idempotency', () => {
  it('simultaneous buzzes: exactly one wins, the other is rejected, state is consistent', async () => {
    const r = await setupRoom(h);
    const round = roundOf(await startMatch(r));
    const [a, b] = await Promise.all([
      r.p1.emit('game:buzz', { roundId: round.id, playerId: 'p1' }),
      r.p2.emit('game:buzz', { roundId: round.id, playerId: 'p2' }),
    ]);
    const oks = [a, b].filter((x) => x.ok);
    expect(oks.length).toBe(1);
    const loser = a.ok ? b : a;
    expect(loser.error).toBe('NOT_ALLOWED');
    const winner: Who = a.ok ? 'p1' : 'p2';
    const s = await r.host.waitFor((st) => st.match?.round?.status === 'answering');
    expect(s.match?.round?.responder).toBe(winner);
    expect(s.match?.round?.music).toBe('paused');
    // All devices converge on the same responder.
    for (const c of [r.p1, r.p2]) {
      const cs = await c.waitFor((st) => st.match?.round?.status === 'answering');
      expect(cs.match?.round?.responder).toBe(winner);
    }
    expect(r.host.events.filter((e) => e.type === 'buzz')).toEqual([{ type: 'buzz', playerId: winner, steal: false }]);
  });

  it('many concurrent buzz bursts from host + both players still yield exactly one responder', async () => {
    const r = await setupRoom(h);
    const round = roundOf(await startMatch(r));
    const emits = [];
    for (let i = 0; i < 5; i++) {
      emits.push(r.p1.emit('game:buzz', { roundId: round.id, playerId: 'p1' }));
      emits.push(r.p2.emit('game:buzz', { roundId: round.id, playerId: 'p2' }));
      emits.push(r.host.emit('game:buzz', { roundId: round.id, playerId: i % 2 ? 'p1' : 'p2' }));
    }
    const res = await Promise.all(emits);
    expect(res.filter((x) => x.ok).length).toBe(1);
  });

  it('same eventId sent twice is processed once; second ack is ok + duplicate', async () => {
    const r = await setupRoom(h);
    const round = roundOf(await startMatch(r));
    const t = trackById(round.trackId);
    expect(await r.p1.emit('game:buzz', { roundId: round.id, playerId: 'p1', eventId: 'buzz-1' })).toEqual({ ok: true });
    const answer = { roundId: round.id, playerId: 'p1', artist: t.artist, title: '', source: 'typed', eventId: 'ans-1' };
    expect(await r.p1.emit('game:answer', answer)).toEqual({ ok: true });
    const s1 = await r.host.waitFor((s) => s.match?.points.p1 === 1);
    const v1 = s1.version;

    // Retries (e.g. after a flaky network) of both events.
    expect(await r.p1.emit('game:answer', answer)).toEqual({ ok: true, duplicate: true });
    expect(await r.p1.emit('game:buzz', { roundId: round.id, playerId: 'p1', eventId: 'buzz-1' })).toEqual({ ok: true, duplicate: true });

    // Retry from a reconnected device with the same eventId.
    r.p1.close();
    const again = await h.client();
    await again.emit('room:joinPlayer', { code: r.code, playerToken: r.p1Token });
    expect(await again.emit('game:answer', answer)).toEqual({ ok: true, duplicate: true });

    const s2 = await again.waitFor((s) => s.slots.find((x) => x.playerId === 'p1')?.connected === true);
    expect(s2.match?.points).toEqual({ p1: 1, p2: 0 });
    expect(s2.match?.ledger.length).toBe(1);
    expect(s2.match?.round?.attempts.length).toBe(1);
    expect(s2.match?.round?.status).toBe('open'); // still open for p2's steal
    // Duplicate acks caused no state change of their own: only the reconnect bumps (disconnect + claim).
    expect(s2.version).toBeLessThanOrEqual(v1 + 2);
    expect(r.host.events.filter((e) => e.type === 'awarded').length).toBe(1);
  });

  it('stale roundId after the round advanced → WRONG_ROUND', async () => {
    const r = await setupRoom(h);
    const round1 = roundOf(await startMatch(r));
    await r.host.emit('host:endRound', { roundId: round1.id, reason: 'skipped' });
    const s2 = await advance(r, round1.id);
    const round2 = roundOf(s2);
    expect(round2.id).not.toBe(round1.id);
    const stale = await r.p1.emit('game:buzz', { roundId: round1.id, playerId: 'p1' });
    expect(stale.ok).toBe(false);
    expect(stale.error).toBe('WRONG_ROUND');
    expect((await r.p2.emit('game:answer', { roundId: round1.id, playerId: 'p2', artist: 'a', title: 'b' })).error).toBe('WRONG_ROUND');
    expect((await r.host.emit('host:advance', { roundId: round1.id })).error).toBe('WRONG_ROUND');
    expect((await r.host.emit('host:endRound', { roundId: round1.id, reason: 'revealed' })).error).toBe('WRONG_ROUND');
    expect(r.host.last?.match?.round?.status).toBe('open');
  });

  // BUG (documented): Room.isDuplicate() records the eventId *before* the action runs (socket.ts handle()).
  // A rejected event therefore "burns" its id: a client retry with the same id is acked
  // { ok: true, duplicate: true } although nothing was ever applied, so the client believes e.g. its buzz succeeded.
  it('a rejected event id is not remembered: retrying it is re-evaluated instead of acked as ok duplicate', async () => {
    const r = await setupRoom(h);
    const round = roundOf(await startMatch(r));
    expect(await r.p1.emit('game:buzz', { roundId: round.id, playerId: 'p1' })).toEqual({ ok: true });
    const first = await r.p2.emit('game:buzz', { roundId: round.id, playerId: 'p2', eventId: 'p2-buzz' });
    expect(first.error).toBe('NOT_ALLOWED');
    const retry = await r.p2.emit('game:buzz', { roundId: round.id, playerId: 'p2', eventId: 'p2-buzz' });
    expect(retry.ok).toBe(false); // actually { ok: true, duplicate: true }
  });
});

describe('single mode, full flow over sockets', () => {
  it('artist-only answer, steal for title, automatic next rounds without repeats, tie at target continues, win with lead', async () => {
    const r = await setupRoom(h, { mode: 'single', targetPoints: 2 });
    const s0 = await startMatch(r);
    expect(s0.match?.phase).toBe('round');
    expect(s0.match?.config).toEqual({ mode: 'single', targetPoints: 2, setsToWin: 1, tolerance: 'lenient' });
    const played: string[] = [];

    // Round 1: p1 artist only (1), p2 steals title (1) → 1–1.
    let round = roundOf(s0);
    played.push(round.trackId);
    let t = trackById(round.trackId);
    let s = await play(r, 'p1', round.id, { artist: t.artist, title: 'Feil tittel' });
    expect(s.match?.points).toEqual({ p1: 1, p2: 0 });
    expect(s.match?.round?.status).toBe('open');
    expect(s.match?.round?.awards).toEqual({ artist: 'p1', title: null, film: null });
    expect(r.host.events).toContainEqual({ type: 'stealOpen', playerId: 'p2', parts: ['title'] });
    s = await play(r, 'p2', round.id, { artist: t.artist, title: t.title });
    expect(r.host.events).toContainEqual({ type: 'buzz', playerId: 'p2', steal: true });
    expect(s.match?.round?.status).toBe('complete');
    expect(s.match?.round?.endReason).toBe('allAwarded');
    expect(s.match?.round?.awards).toEqual({ artist: 'p1', title: 'p2', film: null });
    expect(s.match?.points).toEqual({ p1: 1, p2: 1 });
    expect(s.match?.ledger.map((e) => [e.playerId, e.part, e.delta, e.kind])).toEqual([
      ['p1', 'artist', 1, 'answer'],
      ['p2', 'title', 1, 'answer'],
    ]);

    // Round 2 starts automatically on advance with another track; 2–2 tie at target.
    s = await advance(r, round.id);
    expect(s.match?.phase).toBe('round');
    round = roundOf(s);
    expect(round.status).toBe('open');
    expect(round.number).toBe(2);
    expect(played).not.toContain(round.trackId);
    played.push(round.trackId);
    t = trackById(round.trackId);
    await play(r, 'p2', round.id, { artist: t.artist, title: 'nope' });
    s = await play(r, 'p1', round.id, { title: t.title });
    expect(s.match?.points).toEqual({ p1: 2, p2: 2 });
    expect(s.match?.round?.status).toBe('complete');

    // Tie at the target: play continues.
    s = await advance(r, round.id);
    expect(s.match?.phase).toBe('round');
    expect(s.match?.winner).toBeNull();
    expect(r.host.eventTypes()).not.toContain('setWon');
    round = roundOf(s);
    expect(round.number).toBe(3);
    expect(played).not.toContain(round.trackId);
    played.push(round.trackId);
    expect(r.host.events).toContainEqual({ type: 'setPoint', playerId: 'p1', matchPoint: true });

    // Round 3: p1 artist, p2 passes → 3–2, lead → match over.
    t = trackById(round.trackId);
    await play(r, 'p1', round.id, { artist: t.artist });
    s = await play(r, 'p2', round.id, 'pass');
    expect(s.match?.round?.status).toBe('complete');
    expect(s.match?.round?.endReason).toBe('allAttempted');
    expect(s.match?.points).toEqual({ p1: 3, p2: 2 });
    s = await advance(r, round.id);
    expect(s.match?.phase).toBe('matchOver');
    expect(s.match?.winner).toBe('p1');
    expect(s.match?.setsWon).toEqual({ p1: 1, p2: 0 });
    expect(s.match?.setHistory).toEqual([{ setNumber: 1, winner: 'p1', points: { p1: 3, p2: 2 }, rounds: 3 }]);
    expect(new Set(s.match?.playedTrackIds).size).toBe(3);
    for (const c of [r.host, r.p1, r.p2]) {
      await c.waitFor((st) => st.match?.phase === 'matchOver');
      expect(c.events).toContainEqual({ type: 'setWon', playerId: 'p1', setNumber: 1 });
      expect(c.events).toContainEqual({ type: 'matchWon', playerId: 'p1' });
    }
    // Nothing more can be played.
    expect((await r.p1.emit('game:buzz', { roundId: round.id, playerId: 'p1' })).error).toBe('WRONG_PHASE');
    expect((await r.host.emit('host:nextSet', {})).error).toBe('WRONG_PHASE');
  });

  it('cannot advance an unfinished round, cannot reconfigure mid-match, cannot start twice', async () => {
    const r = await setupRoom(h);
    const round = roundOf(await startMatch(r));
    expect((await r.host.emit('host:advance', { roundId: round.id })).error).toBe('NOT_ALLOWED');
    expect((await r.host.emit('host:startMatch', {})).error).toBe('MATCH_RUNNING');
    expect((await r.host.emit('host:configure', { players: r.host.last!.players, mode: 'volley', tracks: TRACKS })).error).toBe(
      'MATCH_RUNNING',
    );
    expect((await r.p1.emit('game:answer', { roundId: round.id, playerId: 'p1', artist: 'a', title: 'b' })).error).toBe('NOT_ALLOWED');
  });

  it('startMatch without tracks → NO_TRACKS; endMatch clears the match', async () => {
    const r = await setupRoom(h, { tracks: [] });
    expect((await r.host.emit('host:startMatch', {})).error).toBe('NO_TRACKS');
    const r2 = await setupRoom(h);
    await startMatch(r2);
    expect(await r2.host.emit('host:endMatch', {})).toEqual({ ok: true });
    const s = await r2.host.waitFor((st) => st.match === null);
    expect(s.match).toBeNull();
  });
});

describe('volleyball mode', () => {
  it('set win → setOver; nextSet resets points but keeps setsWon; 3 sets → matchOver; rematch resets everything', async () => {
    const r = await setupRoom(h, { mode: 'volley', targetPoints: 2, tracks: [...TRACKS, { id: 't5', artist: 'Extra Artist', title: 'Extra Song' }] });
    let s = await startMatch(r);
    expect(s.match?.config.setsToWin).toBe(3);

    for (let set = 1; set <= 3; set++) {
      const round = roundOf(s);
      expect(round.setNumber).toBe(set);
      const t = trackById(round.trackId);
      // Host acts for p1 from the main screen.
      expect(await r.host.emit('game:buzz', { roundId: round.id, playerId: 'p1' })).toEqual({ ok: true });
      expect(await r.host.emit('game:answer', { roundId: round.id, playerId: 'p1', artist: t.artist, title: t.title, source: 'host' })).toEqual({
        ok: true,
      });
      await r.host.waitFor((st) => st.match?.round?.id === round.id && st.match.round.status === 'complete');
      s = await advance(r, round.id);
      expect(r.host.events).toContainEqual({ type: 'setWon', playerId: 'p1', setNumber: set });
      expect(s.match?.setsWon).toEqual({ p1: set, p2: 0 });
      if (set < 3) {
        expect(s.match?.phase).toBe('setOver');
        expect(s.match?.lastSetWinner).toBe('p1');
        // Players cannot start the next set.
        expect((await r.p1.emit('host:nextSet', {})).error).toBe('FORBIDDEN');
        expect(await r.host.emit('host:nextSet', {})).toEqual({ ok: true });
        s = await r.host.waitFor((st) => st.match?.setNumber === set + 1 && st.match.phase === 'round');
        expect(s.match?.points).toEqual({ p1: 0, p2: 0 });
        expect(s.match?.setsWon).toEqual({ p1: set, p2: 0 });
        expect(s.match?.roundsInSet).toBe(1);
        expect(r.host.events).toContainEqual({ type: 'setStarted', setNumber: set + 1 });
      }
    }
    expect(s.match?.phase).toBe('matchOver');
    expect(s.match?.winner).toBe('p1');
    expect(s.match?.setHistory.length).toBe(3);
    expect(r.host.events).toContainEqual({ type: 'matchWon', playerId: 'p1' });
    const oldMatchId = s.match?.id;

    expect(await r.host.emit('host:rematch', {})).toEqual({ ok: true });
    s = await r.host.waitFor((st) => !!st.match && st.match.id !== oldMatchId);
    expect(s.match?.phase).toBe('round');
    expect(s.match?.setNumber).toBe(1);
    expect(s.match?.points).toEqual({ p1: 0, p2: 0 });
    expect(s.match?.setsWon).toEqual({ p1: 0, p2: 0 });
    expect(s.match?.setHistory).toEqual([]);
    expect(s.match?.ledger).toEqual([]);
    expect(s.match?.winner).toBeNull();
    expect(s.match?.roundsPlayed).toBe(1);
    expect(s.match?.playedTrackIds.length).toBe(1);
    expect(s.libraryExhausted).toBe(false);
    expect(s.match?.round?.status).toBe('open');
  });
});

describe('rounds ending without a winner', () => {
  it('track ends without answer: music ended → endRound revealed → complete with 0 points and reveal', async () => {
    const r = await setupRoom(h);
    const round = roundOf(await startMatch(r));
    expect(await r.host.emit('host:music', { roundId: round.id, music: 'ended' })).toEqual({ ok: true });
    let s = await r.p1.waitFor((st) => st.match?.round?.music === 'ended');
    expect(s.match?.round?.status).toBe('open');
    expect(r.p1.events).toContainEqual({ type: 'musicChanged', music: 'ended' });
    expect(await r.host.emit('host:endRound', { roundId: round.id, reason: 'revealed' })).toEqual({ ok: true });
    s = await r.p1.waitFor((st) => st.match?.round?.status === 'complete');
    const t = trackById(round.trackId);
    expect(s.match?.round?.endReason).toBe('revealed');
    expect(s.match?.round?.reveal).toEqual({ artist: t.artist, title: t.title });
    expect(s.match?.points).toEqual({ p1: 0, p2: 0 });
    expect(s.match?.ledger).toEqual([]);
    expect(r.p1.events).toContainEqual({ type: 'roundComplete', reason: 'revealed', awards: { artist: null, title: null, film: null } });
    expect((await r.host.emit('host:endRound', { roundId: round.id, reason: 'revealed' })).error).toBe('NOT_ALLOWED');
  });

  it('music error is reported with a message; music cannot resume while someone answers', async () => {
    const r = await setupRoom(h);
    const round = roundOf(await startMatch(r));
    await r.p1.emit('game:buzz', { roundId: round.id, playerId: 'p1' });
    expect((await r.host.emit('host:music', { roundId: round.id, music: 'playing' })).error).toBe('NOT_ALLOWED');
    expect(await r.host.emit('host:music', { roundId: round.id, music: 'error', error: 'Kunne ikke spille av' })).toEqual({ ok: true });
    const s = await r.host.waitFor((st) => st.match?.round?.music === 'error');
    expect(s.match?.round?.musicError).toBe('Kunne ikke spille av');
  });

  it('skip ends the round as skipped, and library exhaustion is announced once all tracks are played', async () => {
    const two = TRACKS.slice(0, 2);
    const r = await setupRoom(h, { tracks: two });
    let s = await startMatch(r);
    const seen: string[] = [];
    for (let i = 0; i < 2; i++) {
      const round = roundOf(s);
      seen.push(round.trackId);
      expect(s.libraryExhausted).toBe(false);
      expect(await r.host.emit('host:endRound', { roundId: round.id, reason: 'skipped' })).toEqual({ ok: true });
      const done = await r.host.waitFor((st) => st.match?.round?.id === round.id && st.match.round.status === 'complete');
      expect(done.match?.round?.endReason).toBe('skipped');
      expect(done.match?.points).toEqual({ p1: 0, p2: 0 });
      s = await advance(r, round.id);
    }
    expect(new Set(seen)).toEqual(new Set(two.map((t) => t.id)));
    expect(r.host.eventTypes()).toContain('libraryExhausted');
    expect(r.host.eventTypes().filter((x) => x === 'libraryExhausted').length).toBe(1);
    expect(s.libraryExhausted).toBe(true);
    // Repeat avoids the most recently played track.
    expect(roundOf(s).trackId).not.toBe(seen[1]);
    expect(s.match?.phase).toBe('round');
  });
});

describe('review and corrections', () => {
  const bowie = [{ id: 'b1', artist: 'David Bowie', title: 'Heroes' }, ...TRACKS];

  it('uncertain answer goes to review; host:review awards the point; host:correct reassigns it', async () => {
    const r = await setupRoom(h, { tracks: bowie, tolerance: 'normal' });
    const round = roundOf(await startMatch(r));
    expect(round.trackId).toBe('b1');
    let s = await play(r, 'p1', round.id, { artist: 'Bowie', title: 'Space Oddity' });
    expect(s.match?.points).toEqual({ p1: 0, p2: 0 });
    expect(s.match?.round?.status).toBe('open');
    expect(s.match?.round?.reveal).toBeNull();
    const claims = s.match!.round!.claims.artist;
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ playerId: 'p1', verdict: 'uncertain', approved: null, guess: 'Bowie' });

    // Host cannot review before the round has ended.
    expect((await r.host.emit('host:review', { roundId: round.id, decisions: { [claims[0]!.id]: true } })).error).toBe('NOT_ALLOWED');

    expect(await r.host.emit('host:endRound', { roundId: round.id, reason: 'revealed' })).toEqual({ ok: true });
    s = await r.p2.waitFor((st) => st.match?.round?.status === 'review');
    expect(s.match?.round?.reveal).toEqual({ artist: 'David Bowie', title: 'Heroes' });
    expect(r.p2.eventTypes()).toContain('reviewNeeded');
    expect((await r.host.emit('host:advance', { roundId: round.id })).error).toBe('NOT_ALLOWED');
    // Decisions must cover every pending claim.
    expect((await r.host.emit('host:review', { roundId: round.id, decisions: {} })).error).toBe('INVALID');
    // Players cannot review.
    expect((await r.p1.emit('host:review', { roundId: round.id, decisions: { [claims[0]!.id]: true } })).error).toBe('FORBIDDEN');

    expect(await r.host.emit('host:review', { roundId: round.id, decisions: { [claims[0]!.id]: true } })).toEqual({ ok: true });
    s = await r.host.waitFor((st) => st.match?.round?.status === 'complete');
    expect(s.match?.points).toEqual({ p1: 1, p2: 0 });
    expect(s.match?.round?.awards).toEqual({ artist: 'p1', title: null, film: null });
    expect(s.match?.ledger.at(-1)).toMatchObject({ playerId: 'p1', part: 'artist', delta: 1, kind: 'review' });
    expect(r.host.events).toContainEqual({ type: 'awarded', playerId: 'p1', part: 'artist', via: 'review' });

    // Correction: the artist point actually belonged to p2.
    expect(await r.host.emit('host:correct', { roundId: round.id, part: 'artist', to: 'p2' })).toEqual({ ok: true });
    s = await r.host.waitFor((st) => st.match?.points.p2 === 1);
    expect(s.match?.points).toEqual({ p1: 0, p2: 1 });
    expect(s.match?.round?.awards.artist).toBe('p2');
    expect(r.host.events).toContainEqual({ type: 'corrected', part: 'artist', from: 'p1', to: 'p2' });
    // Give a missed title point to p1, then remove it again.
    await r.host.emit('host:correct', { roundId: round.id, part: 'title', to: 'p1' });
    await r.host.emit('host:correct', { roundId: round.id, part: 'title', to: null });
    s = await r.host.waitFor((st) => st.match?.round?.awards.title === null && st.match.ledger.length === 5);
    expect(s.match?.points).toEqual({ p1: 0, p2: 1 });
    const sum = (p: string) => s.match!.ledger.filter((e) => e.playerId === p).reduce((a, e) => a + e.delta, 0);
    expect(sum('p1')).toBe(0);
    expect(sum('p2')).toBe(1);
    expect((await r.host.emit('host:correct', { roundId: round.id, part: 'title', to: 'p7' })).error).toBe('UNKNOWN_PLAYER');
  });

  it('a rejected uncertain claim lets a later correct steal win the part', async () => {
    const r = await setupRoom(h, { tracks: bowie, tolerance: 'normal' });
    const round = roundOf(await startMatch(r));
    await play(r, 'p1', round.id, { artist: 'Bowie' });
    // p2 steals with the exact artist: held back behind p1's pending claim, then the round ends (all attempted).
    let s = await play(r, 'p2', round.id, { artist: 'David Bowie', title: 'Heroes' });
    expect(s.match?.round?.awards).toEqual({ artist: null, title: 'p2', film: null });
    expect(s.match?.round?.status).toBe('review');
    const pending = s.match!.round!.claims.artist.find((c) => c.approved === null)!;
    expect(await r.host.emit('host:review', { roundId: round.id, decisions: { [pending.id]: false } })).toEqual({ ok: true });
    s = await r.host.waitFor((st) => st.match?.round?.status === 'complete');
    expect(s.match?.round?.awards).toEqual({ artist: 'p2', title: 'p2', film: null });
    expect(s.match?.points).toEqual({ p1: 0, p2: 2 });
  });
});

describe('library emptied mid-match', () => {
  it('updateTracks removing the current track sets a notice; skip still works', async () => {
    const r = await setupRoom(h);
    const round = roundOf(await startMatch(r));
    expect(await r.host.emit('host:updateTracks', { tracks: TRACKS.filter((t) => t.id !== round.trackId) })).toEqual({ ok: true });
    const s = await r.host.waitFor((st) => st.notice !== null);
    expect(s.trackCount).toBe(TRACKS.length - 1);
    // Answering is impossible without a key …
    await r.p1.emit('game:buzz', { roundId: round.id, playerId: 'p1' });
    expect((await r.p1.emit('game:answer', { roundId: round.id, playerId: 'p1', artist: 'a', title: 'b' })).error).toBe('NO_KEY');
    // … but the host can skip and continue.
    expect(await r.host.emit('host:endRound', { roundId: round.id, reason: 'skipped' })).toEqual({ ok: true });
    const next = await advance(r, round.id);
    expect(next.match?.phase).toBe('round');
    expect(next.notice).toBeNull();
  });

  // BUG (documented): Room.advance() commits the engine's advance (phase → 'ready') via this.apply()
  // before startNextRound() fails with NO_TRACKS. The failure is not broadcast and no action can leave
  // phase 'ready' afterwards (advance/nextSet → WRONG_PHASE, startMatch → MATCH_RUNNING), so the match
  // is stuck until the host throws the score away with endMatch/rematch.
  it('host can resume the match after the library was emptied and refilled', async () => {
    const r = await setupRoom(h, { targetPoints: 10 });
    const round = roundOf(await startMatch(r));
    const t = trackById(round.trackId);
    await play(r, 'p1', round.id, { artist: t.artist, title: t.title });
    expect(await r.host.emit('host:updateTracks', { tracks: [] })).toEqual({ ok: true });
    // The transition is kept and broadcast together with a notice for the host.
    expect(await r.host.emit('host:advance', { roundId: round.id })).toEqual({ ok: true });
    const stuck = await r.host.waitFor((st) => st.match?.phase === 'ready' && !!st.notice);
    expect(stuck.notice).toMatch(/Ingen låter/);
    expect(await r.host.emit('host:updateTracks', { tracks: TRACKS })).toEqual({ ok: true });
    // Retrying the advance starts the next round with the score kept.
    expect(await r.host.emit('host:advance', { roundId: round.id })).toEqual({ ok: true });
    const s = await r.host.waitFor((st) => st.match?.phase === 'round' && st.match.round?.id !== round.id);
    expect(s.match?.points).toEqual({ p1: 2, p2: 0 });
  });
});
