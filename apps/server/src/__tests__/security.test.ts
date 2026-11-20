import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PublicRoomState } from '@musikkduellen/shared';
import {
  TRACKS,
  configurePayload,
  createRoom,
  roundOf,
  setupRoom,
  startMatch,
  startServer,
  type Harness,
  type TestClient,
} from './helpers.js';

let h: Harness;
beforeEach(async () => {
  h = await startServer();
});
afterEach(async () => {
  await h.close();
});

const HOST_ACTIONS: [string, unknown][] = [
  ['host:configure', configurePayload()],
  ['host:updateTracks', { tracks: TRACKS }],
  ['host:startMatch', {}],
  ['host:music', { roundId: 'r', music: 'ended' }],
  ['host:endRound', { roundId: 'r', reason: 'revealed' }],
  ['host:review', { roundId: 'r', decisions: {} }],
  ['host:correct', { roundId: 'r', part: 'artist', to: 'p1' }],
  ['host:advance', { roundId: 'r' }],
  ['host:nextSet', {}],
  ['host:rematch', {}],
  ['host:endMatch', {}],
  ['host:releaseSlot', { playerId: 'p2' }],
];

describe('authorization', () => {
  it('players cannot run any host:* action (FORBIDDEN)', async () => {
    const r = await setupRoom(h);
    for (const [event, payload] of HOST_ACTIONS) {
      const res = await r.p1.emit(event, payload);
      expect(res.ok, event).toBe(false);
      expect(res.error, event).toBe('FORBIDDEN');
    }
    // Nothing changed: p2's slot is still claimed.
    expect(r.host.last?.slots.find((s) => s.playerId === 'p2')?.claimed).toBe(true);
  });

  it('viewers cannot run host actions or game actions', async () => {
    const r = await setupRoom(h);
    const v = await h.client();
    await v.emit('room:joinPlayer', { code: r.code });
    for (const [event, payload] of HOST_ACTIONS) {
      expect((await v.emit(event, payload)).error, event).toBe('FORBIDDEN');
    }
    expect((await v.emit('game:buzz', { roundId: 'r', playerId: 'p1' })).error).toBe('FORBIDDEN');
    expect((await v.emit('game:pass', { roundId: 'r', playerId: 'p1' })).error).toBe('FORBIDDEN');
  });

  it('a socket that is not in any room gets NO_ROOM / FORBIDDEN', async () => {
    await createRoom(h);
    const stranger = await h.client();
    expect((await stranger.emit('host:startMatch', {})).error).toBe('NO_ROOM');
    expect((await stranger.emit('game:buzz', { roundId: 'r', playerId: 'p1' })).error).toBe('NO_ROOM');
    expect((await stranger.emit('host:releaseSlot', { playerId: 'p1' })).error).toBe('FORBIDDEN');
  });

  it('a player cannot buzz, answer or pass on behalf of the other player', async () => {
    const r = await setupRoom(h);
    const round = roundOf(await startMatch(r));
    expect((await r.p1.emit('game:buzz', { roundId: round.id, playerId: 'p2' })).error).toBe('FORBIDDEN');
    expect((await r.p1.emit('game:pass', { roundId: round.id, playerId: 'p2' })).error).toBe('FORBIDDEN');
    expect((await r.p2.emit('game:buzz', { roundId: round.id, playerId: 'p2' })).ok).toBe(true);
    expect(
      (await r.p1.emit('game:answer', { roundId: round.id, playerId: 'p2', artist: 'x', title: 'y', source: 'typed' })).error,
    ).toBe('FORBIDDEN');
    // p1 answering for itself is not its turn.
    expect(
      (await r.p1.emit('game:answer', { roundId: round.id, playerId: 'p1', artist: 'x', title: 'y', source: 'typed' })).error,
    ).toBe('NOT_RESPONDER');
    const s = await r.host.waitFor((st) => st.match?.round?.responder === 'p2');
    expect(s.match?.round?.attempts).toEqual([]);
  });

  it('the host may act on behalf of any player (shared main screen)', async () => {
    const r = await setupRoom(h);
    const round = roundOf(await startMatch(r));
    expect(await r.host.emit('game:buzz', { roundId: round.id, playerId: 'p2' })).toEqual({ ok: true });
    expect(await r.host.emit('game:pass', { roundId: round.id, playerId: 'p2' })).toEqual({ ok: true });
  });

  it('wrong host token or code is rejected and grants nothing', async () => {
    const r = await setupRoom(h);
    const evil = await h.client();
    expect((await evil.emit('room:joinHost', { code: r.code, hostToken: 'guess' })).error).toBe('FORBIDDEN');
    expect((await evil.emit('room:joinHost', { code: r.code, hostToken: r.p1Token })).error).toBe('FORBIDDEN');
    expect((await evil.emit('room:joinHost', { code: r.code, hostToken: '' })).error).toBe('FORBIDDEN');
    expect((await evil.emit('room:joinHost', { code: 'ZZZZ', hostToken: r.hostToken })).error).toBe(r.code === 'ZZZZ' ? 'FORBIDDEN' : 'NO_ROOM');
    expect((await evil.emit('room:joinHost', { code: r.code })).error).toBe('INVALID');
    expect((await evil.emit('host:startMatch', {})).error).toBe('NO_ROOM');
    // A player who tries to escalate keeps its player role.
    expect((await r.p1.emit('room:joinHost', { code: r.code, hostToken: 'x' })).error).toBe('FORBIDDEN');
    expect((await r.p1.emit('host:startMatch', {})).error).toBe('FORBIDDEN');
  });
});

describe('payload validation', () => {
  const long = 'x'.repeat(201);

  it('rejects malformed host:configure payloads with INVALID', async () => {
    const { host } = await createRoom(h);
    const p = (id: string, name = 'N') => ({ id, name, wakePhrases: [] });
    const cases: unknown[] = [
      undefined,
      'configure',
      42,
      {},
      { ...configurePayload(), tracks: undefined },
      { ...configurePayload(), mode: 'battle-royale' },
      { ...configurePayload(), players: [p('p1')] },
      { ...configurePayload(), players: [p('p1'), p('p2'), p('p3')] },
      { ...configurePayload(), players: [p('p1', 'x'.repeat(31)), p('p2')] },
      { ...configurePayload(), players: [p('p1', '   '), p('p2')] },
      { ...configurePayload(), players: [p('p1'), p('p2')], targetPoints: 0 },
      { ...configurePayload(), targetPoints: 1000 },
      { ...configurePayload(), targetPoints: 2.5 },
      { ...configurePayload(), tracks: [{ id: 't1', artist: long, title: 'ok' }] },
      { ...configurePayload(), tracks: [{ id: 't1', artist: 'ok', title: long }] },
      { ...configurePayload(), tracks: [{ id: '', artist: 'a', title: 'b' }] },
      { ...configurePayload(), tracks: [{ id: 'i'.repeat(65), artist: 'a', title: 'b' }] },
      { ...configurePayload(), categories: ['c'.repeat(41)] },
      // Players must be exactly p1 and p2 (rejected by the room, not the schema).
      { ...configurePayload(), players: [p('p1'), p('p3')] },
      { ...configurePayload(), players: [p('p1'), p('p1')] },
    ];
    for (const [i, payload] of cases.entries()) {
      const res = await host.emit('host:configure', payload);
      expect(res.ok, `case ${i}`).toBe(false);
      expect(res.error, `case ${i}`).toBe('INVALID');
    }
  });

  it('rejects malformed game payloads with INVALID', async () => {
    const r = await setupRoom(h);
    const round = roundOf(await startMatch(r));
    const id = round.id;
    const cases: [string, unknown][] = [
      ['game:buzz', {}],
      ['game:buzz', null],
      ['game:buzz', { playerId: 'p1' }],
      ['game:buzz', { roundId: id }],
      ['game:buzz', { roundId: id, playerId: 'player1' }],
      ['game:buzz', { roundId: 'r'.repeat(65), playerId: 'p1' }],
      ['game:buzz', { roundId: id, playerId: 'p1', eventId: 'e'.repeat(65) }],
      ['game:buzz', { roundId: 123, playerId: 'p1' }],
      ['game:answer', { roundId: id, playerId: 'p1', artist: long, title: '' }],
      ['game:answer', { roundId: id, playerId: 'p1', artist: '', title: long }],
      ['game:answer', { roundId: id, playerId: 'p1', artist: 'a', title: 'b', transcript: 't'.repeat(501) }],
      ['game:answer', { roundId: id, playerId: 'p1', artist: 'a', title: 'b', source: 'telepathy' }],
      ['game:answer', { roundId: id, playerId: 'p1', artist: ['a'], title: 'b' }],
      ['host:music', { roundId: id, music: 'loud' }],
      ['host:endRound', { roundId: id, reason: 'bored' }],
      ['host:correct', { roundId: id, part: 'album', to: 'p1' }],
      ['host:review', { roundId: id, decisions: { x: 'yes' } }],
      ['host:updateTracks', { tracks: [{ id: 't1', artist: long, title: 'b' }] }],
    ];
    for (const [event, payload] of cases) {
      const res = await r.host.emit(event, payload);
      expect(res.error, `${event} ${JSON.stringify(payload).slice(0, 80)}`).toBe('INVALID');
    }
    // Round untouched by all the garbage.
    expect(r.host.last?.match?.round?.status).toBe('open');
    expect(r.host.last?.match?.round?.attempts).toEqual([]);
  });

  it('rejects malformed join payloads with INVALID', async () => {
    const { code } = await createRoom(h);
    const c = await h.client();
    expect((await c.emit('room:joinPlayer', null)).error).toBe('INVALID');
    expect((await c.emit('room:joinPlayer', { code: 'ABCDEFGHIJ' })).error).toBe('INVALID');
    expect((await c.emit('room:joinPlayer', { code, playerId: 'p9' })).error).toBe('INVALID');
    expect((await c.emit('room:joinPlayer', { code, playerToken: 't'.repeat(101) })).error).toBe('INVALID');
    expect((await c.emit('room:joinHost', { code, hostToken: 't'.repeat(101) })).error).toBe('INVALID');
  });

  it('a 2 MB+ payload is dropped by the transport without crashing the server', async () => {
    const r = await setupRoom(h);
    const huge = await h.client();
    const tracks = Array.from({ length: 5000 }, (_, i) => ({ id: `t${i}`, artist: 'a'.repeat(200), title: 'b'.repeat(200) }));
    await huge.emit('host:updateTracks', { tracks }, 500).catch(() => undefined);
    const health = await fetch(`${h.url}/api/health`);
    expect(health.status).toBe(200);
    expect((await r.host.emit('host:endMatch', {})).ok).toBe(true);
  });
});

describe('answer key never leaks before the round is over', () => {
  /** Every artist/title string in the library must be absent unless revealed in that very state. */
  function assertNoLeak(client: TestClient, label: string) {
    const lower = (x: string) => x.toLowerCase();
    let revealedSeen = 0;
    for (const msg of client.received) {
      const json = lower(msg.json);
      let allowed: string[] = [];
      if (msg.kind === 'state') {
        const s = msg.payload as PublicRoomState;
        const round = s.match?.round;
        const revealed = round && (round.status === 'review' || round.status === 'complete');
        if (round && revealed) {
          expect(round.reveal, label).not.toBeNull();
          allowed = [round.reveal!.artist, round.reveal!.title].map(lower);
          revealedSeen++;
        } else if (round) {
          expect(round.reveal, label).toBeNull();
        }
      }
      for (const t of TRACKS) {
        for (const secret of [t.artist, t.title].map(lower)) {
          if (allowed.includes(secret)) continue;
          expect(json.includes(secret), `${label}: "${secret}" leaked in ${msg.kind} ${msg.json.slice(0, 300)}`).toBe(false);
          // Also no partial leak of the distinctive first word.
          const word = secret.split(' ')[0]!;
          expect(json.includes(word), `${label}: "${word}" leaked in ${msg.kind}`).toBe(false);
        }
      }
    }
    return revealedSeen;
  }

  it('state/events JSON for host, players and viewers never contains the key until review/complete', async () => {
    const r = await setupRoom(h);
    const viewer = await h.client();
    await viewer.emit('room:joinPlayer', { code: r.code });
    const s0 = await startMatch(r);
    const round1 = roundOf(s0);
    const key1 = TRACKS.find((t) => t.id === round1.trackId)!;

    // Round 1: wrong guesses, steal attempt, music changes, then reveal.
    await r.host.emit('host:music', { roundId: round1.id, music: 'paused' });
    await r.host.emit('host:music', { roundId: round1.id, music: 'playing' });
    expect((await r.p1.emit('game:buzz', { roundId: round1.id, playerId: 'p1' })).ok).toBe(true);
    expect(
      (await r.p1.emit('game:answer', { roundId: round1.id, playerId: 'p1', artist: 'Abba', title: 'Waterloo', source: 'typed' })).ok,
    ).toBe(true);
    await r.host.waitFor((s) => s.match?.round?.status === 'open' && s.match.round.attempted.includes('p1'));
    expect((await r.p2.emit('game:buzz', { roundId: round1.id, playerId: 'p2' })).ok).toBe(true);
    await r.host.waitFor((s) => s.match?.round?.responder === 'p2');
    // Mid-round snapshots via the HTTP endpoint must not leak either.
    const http = (await (await fetch(`${h.url}/api/rooms/${r.code}`)).text()).toLowerCase();
    expect(http).not.toContain(key1.artist.toLowerCase());
    expect(http).not.toContain(key1.title.toLowerCase());

    expect((await r.p2.emit('game:pass', { roundId: round1.id, playerId: 'p2' })).ok).toBe(true);
    const done = await r.host.waitFor((s) => s.match?.round?.status === 'complete');
    expect(done.match?.round?.reveal).toEqual({ artist: key1.artist, title: key1.title });
    expect(done.match?.round?.endReason).toBe('allAttempted');

    // Round 2: reveal by host.
    await r.host.emit('host:advance', { roundId: round1.id });
    const s2 = await r.host.waitFor((s) => s.match?.round?.id !== round1.id && s.match?.round?.status === 'open');
    const round2 = roundOf(s2);
    expect(round2.reveal).toBeNull();
    expect((await r.host.emit('host:endRound', { roundId: round2.id, reason: 'revealed' })).ok).toBe(true);
    await viewer.waitFor((s) => s.match?.round?.id === round2.id && s.match.round.status === 'complete');
    await r.p1.waitFor((s) => s.match?.round?.id === round2.id && s.match.round.status === 'complete');
    await r.p2.waitFor((s) => s.match?.round?.id === round2.id && s.match.round.status === 'complete');

    for (const [label, c] of [
      ['host', r.host],
      ['p1', r.p1],
      ['p2', r.p2],
      ['viewer', viewer],
    ] as const) {
      expect(assertNoLeak(c, label)).toBeGreaterThan(0);
    }
    // Events never carry the key, even after reveal.
    for (const c of [r.host, r.p1, r.p2, viewer]) {
      for (const msg of c.received.filter((m) => m.kind === 'events')) {
        for (const t of TRACKS) expect(msg.json).not.toContain(t.artist);
      }
    }
  });

  it('aliases are never sent, even after reveal', async () => {
    const { host } = await createRoom(h);
    const tracks = [{ id: 'a1', artist: 'Kjell Pinnsvin', title: 'Grantoppen', artistAliases: ['Hemmelig Alias'], titleAliases: ['Skjult Tittel'] }];
    await host.emit('host:configure', configurePayload({ tracks }));
    await host.emit('host:startMatch', {});
    const s = await host.waitFor((st) => st.match?.round?.status === 'open');
    await host.emit('host:endRound', { roundId: roundOf(s).id, reason: 'revealed' });
    await host.waitFor((st) => st.match?.round?.status === 'complete');
    const all = host.received.map((m) => m.json).join('\n');
    expect(all).toContain('Kjell Pinnsvin');
    expect(all).not.toContain('Hemmelig Alias');
    expect(all).not.toContain('Skjult Tittel');
  });
});

describe('rate limiting', () => {
  it('more than 40 events within 5 s from one socket are rejected with RATE_LIMIT', async () => {
    const r = await setupRoom(h);
    const round = roundOf(await startMatch(r));
    const spammer = await h.client();
    await spammer.emit('room:joinPlayer', { code: r.code }); // 1 hit
    const results = await Promise.all(
      Array.from({ length: 45 }, () => spammer.emit('game:buzz', { roundId: round.id, playerId: 'p1' })),
    );
    const limited = results.filter((x) => x.error === 'RATE_LIMIT');
    expect(results.slice(0, 39).some((x) => x.error === 'RATE_LIMIT')).toBe(false);
    expect(limited.length).toBe(45 - 39);
    // Other sockets are not affected.
    expect(await r.p1.emit('game:buzz', { roundId: round.id, playerId: 'p1' })).toEqual({ ok: true });
  });

  it('room:create is rate limited per IP address (default 15 per 10 minutes)', async () => {
    const h2 = await startServer({ createRoomsPerIp: 15 });
    try {
      const c = await h2.client();
      const results = await Promise.all(Array.from({ length: 20 }, () => c.emit('room:create', {})));
      expect(results.filter((x) => x.ok).length).toBe(15);
      expect(results.filter((x) => x.error === 'RATE_LIMIT').length).toBe(5);
      expect(h2.built.rooms.size).toBe(15);
    } finally {
      await h2.close();
    }
  });
});
