import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { roundOf, setupRoom, startMatch, startServer, trackById, type Harness } from './helpers.js';

let h: Harness;
beforeEach(async () => {
  h = await startServer();
});
afterEach(async () => {
  await h.close();
});

const slot = (s: { slots: { playerId: string; claimed: boolean; connected: boolean }[] } | undefined, id: string) =>
  s?.slots.find((x) => x.playerId === id);

describe('reconnection', () => {
  it('player loses the connection, slot shows connected=false, rejoins with token (no playerId) and keeps playing', async () => {
    const r = await setupRoom(h);
    const s0 = await startMatch(r);
    const round = roundOf(s0);

    r.p1.close();
    const s1 = await r.host.waitFor((s) => slot(s, 'p1')?.connected === false);
    expect(slot(s1, 'p1')).toEqual({ playerId: 'p1', claimed: true, connected: false });
    // The match is unaffected.
    expect(s1.match?.round?.id).toBe(round.id);

    const again = await h.client();
    const j = await again.emit('room:joinPlayer', { code: r.code, playerToken: r.p1Token });
    expect(j).toEqual({ ok: true, playerId: 'p1', playerToken: r.p1Token });
    const s2 = await r.host.waitFor((s) => slot(s, 'p1')?.connected === true);
    expect(slot(s2, 'p1')).toEqual({ playerId: 'p1', claimed: true, connected: true });

    // Regained the slot: can buzz as p1.
    expect(await again.emit('game:buzz', { roundId: round.id, playerId: 'p1' })).toEqual({ ok: true });
    const s3 = await r.host.waitFor((s) => s.match?.round?.responder === 'p1');
    expect(s3.match?.round?.status).toBe('answering');
  });

  it('player rejoins with playerId + token after a transport drop (auto-reconnect)', async () => {
    const r = await setupRoom(h);
    await startMatch(r);
    const phone = await h.client({ reconnection: true });
    // Move p2 to a reconnecting-capable device: release & reclaim.
    await r.host.emit('host:releaseSlot', { playerId: 'p2' });
    const j = await phone.emit('room:joinPlayer', { code: r.code, playerId: 'p2' });
    expect(j.ok).toBe(true);
    const token = j.playerToken!;
    phone.socket.on('connect', () => {
      // App-level rejoin on every (re)connect, as the web client does.
      void phone.emit('room:joinPlayer', { code: r.code, playerId: 'p2', playerToken: token });
    });
    await r.host.waitFor((s) => slot(s, 'p2')?.connected === true);

    // Simulate network loss: kill the underlying transport.
    phone.socket.io.engine.close();
    await r.host.waitFor((s) => slot(s, 'p2')?.connected === false);
    const back = await r.host.waitFor((s) => slot(s, 'p2')?.connected === true, 3000);
    expect(slot(back, 'p2')?.claimed).toBe(true);
    const round = roundOf(back);
    expect(await phone.emit('game:buzz', { roundId: round.id, playerId: 'p2' })).toEqual({ ok: true });
  });

  it('a wrong or foreign token does not resume a slot', async () => {
    const r = await setupRoom(h);
    r.p1.close();
    await r.host.waitFor((s) => slot(s, 'p1')?.connected === false);
    const thief = await h.client();
    expect((await thief.emit('room:joinPlayer', { code: r.code, playerId: 'p1', playerToken: 'not-the-token' })).error).toBe('SLOT_TAKEN');
    expect((await thief.emit('room:joinPlayer', { code: r.code, playerId: 'p1', playerToken: r.p2Token })).error).toBe('SLOT_TAKEN');
    expect((await thief.emit('room:joinPlayer', { code: r.code, playerToken: 'forged' })).playerId).toBeNull();
  });

  it('host reconnects with the host token, hostConnected toggles, and the match continues', async () => {
    const r = await setupRoom(h);
    const s0 = await startMatch(r);
    const round = roundOf(s0);
    expect(s0.hostConnected).toBe(true);

    r.host.close();
    const off = await r.p1.waitFor((s) => s.hostConnected === false);
    expect(off.match?.round?.id).toBe(round.id);

    // Players can still act while the host is away.
    expect(await r.p1.emit('game:buzz', { roundId: round.id, playerId: 'p1' })).toEqual({ ok: true });
    const t = trackById(round.trackId);
    expect(await r.p1.emit('game:answer', { roundId: round.id, playerId: 'p1', artist: t.artist, title: 'nope', source: 'typed' })).toEqual({
      ok: true,
    });

    const host2 = await h.client();
    expect(await host2.emit('room:joinHost', { code: r.code, hostToken: r.hostToken })).toEqual({ ok: true });
    const on = await r.p1.waitFor((s) => s.hostConnected === true);
    expect(on.match?.points).toEqual({ p1: 1, p2: 0 });

    // The re-joined host can drive the match.
    expect(await host2.emit('host:endRound', { roundId: round.id, reason: 'revealed' })).toEqual({ ok: true });
    await host2.waitFor((s) => s.match?.round?.status === 'complete');
    expect(await host2.emit('host:advance', { roundId: round.id })).toEqual({ ok: true });
    const next = await host2.waitFor((s) => s.match?.round?.id !== round.id && s.match?.round?.status === 'open');
    expect(next.match?.round?.trackId).not.toBe(round.trackId);
  });

  it('two host devices: hostConnected stays true until the last one leaves', async () => {
    const r = await setupRoom(h);
    const host2 = await h.client();
    expect((await host2.emit('room:joinHost', { code: r.code, hostToken: r.hostToken })).ok).toBe(true);
    r.host.close();
    // Give the server a moment to process the first disconnect.
    await r.p1.nextState(() => true);
    expect(r.p1.last?.hostConnected).toBe(true);
    host2.close();
    await r.p1.waitFor((s) => s.hostConnected === false);
  });
});
