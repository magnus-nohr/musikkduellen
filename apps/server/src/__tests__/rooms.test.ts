import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROOM_CODE_ALPHABET } from '@musikkduellen/shared';
import { createRoom, setupRoom, startServer, type Harness } from './helpers.js';

let h: Harness;
beforeEach(async () => {
  h = await startServer();
});
afterEach(async () => {
  await h.close();
});

describe('HTTP API', () => {
  it('GET /api/health responds ok with security headers', async () => {
    const res = await fetch(`${h.url}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; rooms: number };
    expect(body.ok).toBe(true);
    expect(body.rooms).toBe(0);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  });

  it('GET /api/rooms/:code returns players and slots but no tokens or answers', async () => {
    const r = await setupRoom(h);
    const res = await fetch(`${h.url}/api/rooms/${r.code.toLowerCase()}`);
    expect(res.status).toBe(200);
    const text = await res.text();
    const body = JSON.parse(text) as { exists: boolean; code: string; players: { id: string; name: string }[]; slots: unknown[] };
    expect(body.exists).toBe(true);
    expect(body.code).toBe(r.code);
    expect(body.players).toEqual([
      { id: 'p1', name: 'Magnus' },
      { id: 'p2', name: 'Ingrid' },
    ]);
    expect(body.slots).toEqual([
      { playerId: 'p1', claimed: true, connected: true },
      { playerId: 'p2', claimed: true, connected: true },
    ]);
    expect(text).not.toContain(r.hostToken);
    expect(text).not.toContain(r.p1Token);
    expect(text).not.toContain(r.p2Token);
    expect(text).not.toContain('Quorvex');
    expect(text).not.toContain('Marmalade');
    expect(text).not.toMatch(/token/i);
  });

  it('GET /api/rooms/:code for an unknown room is 404', async () => {
    const res = await fetch(`${h.url}/api/rooms/ZZZZ`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ exists: false });
  });
});

describe('room creation', () => {
  it('returns a 4-char code from the alphabet and a secret host token; creator is host', async () => {
    const { host, code, hostToken } = await createRoom(h);
    expect(code).toMatch(new RegExp(`^[${ROOM_CODE_ALPHABET}]{4}$`));
    expect(typeof hostToken).toBe('string');
    expect(hostToken.length).toBeGreaterThanOrEqual(20);
    const s = await host.waitFor((st) => st.code === code);
    expect(s.hostConnected).toBe(true);
    expect(JSON.stringify(s)).not.toContain(hostToken);
    // The creator can run host actions.
    const cfg = await host.emit('host:configure', {
      players: [
        { id: 'p1', name: 'A', wakePhrases: [] },
        { id: 'p2', name: 'B', wakePhrases: [] },
      ],
      mode: 'single',
      targetPoints: 3,
      categories: [],
      tracks: [],
    });
    expect(cfg).toEqual({ ok: true });
    const health = (await (await fetch(`${h.url}/api/health`)).json()) as { rooms: number };
    expect(health.rooms).toBe(1);
  });

  it('two rooms get different codes and tokens', async () => {
    const a = await createRoom(h);
    const b = await createRoom(h);
    expect(a.code).not.toBe(b.code);
    expect(a.hostToken).not.toBe(b.hostToken);
  });
});

describe('player slots', () => {
  it('a player claims a slot and gets a token; the slot shows as claimed and connected', async () => {
    const { host, code } = await createRoom(h);
    const p1 = await h.client();
    const res = await p1.emit('room:joinPlayer', { code, playerId: 'p1' });
    expect(res.ok).toBe(true);
    expect(res.playerId).toBe('p1');
    expect(typeof res.playerToken).toBe('string');
    expect(res.playerToken!.length).toBeGreaterThanOrEqual(20);
    const s = await host.waitFor((st) => st.slots.some((x) => x.playerId === 'p1' && x.claimed));
    expect(s.slots.find((x) => x.playerId === 'p1')).toEqual({ playerId: 'p1', claimed: true, connected: true });
    expect(s.slots.find((x) => x.playerId === 'p2')).toEqual({ playerId: 'p2', claimed: false, connected: false });
    expect(JSON.stringify(s)).not.toContain(res.playerToken!);
  });

  it('room codes are case-insensitive for joining', async () => {
    const { code } = await createRoom(h);
    const p = await h.client();
    const res = await p.emit('room:joinPlayer', { code: ` ${code.toLowerCase()} `, playerId: 'p2' });
    expect(res.ok).toBe(true);
  });

  it('joining without playerId makes a viewer that still receives state', async () => {
    const { code } = await createRoom(h);
    const v = await h.client();
    const res = await v.emit('room:joinPlayer', { code });
    expect(res).toEqual({ ok: true, playerId: null, playerToken: null });
    const s = await v.waitFor((st) => st.code === code);
    expect(s.hostConnected).toBe(true);
  });

  it('a second device cannot claim a taken slot (SLOT_TAKEN), with or without a wrong token', async () => {
    const r = await setupRoom(h);
    const intruder = await h.client();
    const a = await intruder.emit('room:joinPlayer', { code: r.code, playerId: 'p1' });
    expect(a.ok).toBe(false);
    expect(a.error).toBe('SLOT_TAKEN');
    const b = await intruder.emit('room:joinPlayer', { code: r.code, playerId: 'p1', playerToken: r.p2Token });
    expect(b.error).toBe('SLOT_TAKEN');
    // The intruder is only a viewer: it cannot act as p1.
    const buzz = await intruder.emit('game:buzz', { roundId: 'x', playerId: 'p1' });
    expect(buzz.error).toBe('FORBIDDEN');
  });

  it('unknown room code → NO_ROOM; non-existent slot p3 → UNKNOWN_PLAYER', async () => {
    const { code } = await createRoom(h);
    const p = await h.client();
    const missing = await p.emit('room:joinPlayer', { code: code === 'ZZZZ' ? 'YYYY' : 'ZZZZ', playerId: 'p1' });
    expect(missing.error).toBe('NO_ROOM');
    const p3 = await p.emit('room:joinPlayer', { code, playerId: 'p3' });
    expect(p3.error).toBe('UNKNOWN_PLAYER');
  });

  it('host:releaseSlot frees the slot, kicks the old socket and invalidates its token', async () => {
    const r = await setupRoom(h);
    const kicked = new Promise<{ reason: string }>((resolve) => r.p1.socket.once('kicked', resolve));
    const rel = await r.host.emit('host:releaseSlot', { playerId: 'p1' });
    expect(rel).toEqual({ ok: true });
    const k = await kicked;
    expect(typeof k.reason).toBe('string');
    const s = await r.host.waitFor((st) => st.slots.find((x) => x.playerId === 'p1')?.claimed === false);
    expect(s.slots.find((x) => x.playerId === 'p1')).toEqual({ playerId: 'p1', claimed: false, connected: false });

    // Old socket is demoted to viewer.
    const buzz = await r.p1.emit('game:buzz', { roundId: 'x', playerId: 'p1' });
    expect(buzz.error).toBe('FORBIDDEN');
    // Old token no longer resolves to the slot.
    const viaToken = await r.p1.emit('room:joinPlayer', { code: r.code, playerToken: r.p1Token });
    expect(viaToken.playerId).toBeNull();

    // A new device can now claim p1 and receives a fresh token.
    const fresh = await h.client();
    const j = await fresh.emit('room:joinPlayer', { code: r.code, playerId: 'p1' });
    expect(j.ok).toBe(true);
    expect(j.playerToken).not.toBe(r.p1Token);
  });

  it('host:releaseSlot validates the player id', async () => {
    const r = await setupRoom(h);
    expect((await r.host.emit('host:releaseSlot', { playerId: 'p7' })).error).toBe('INVALID');
    expect((await r.host.emit('host:releaseSlot', null)).error).toBe('INVALID');
  });
});
