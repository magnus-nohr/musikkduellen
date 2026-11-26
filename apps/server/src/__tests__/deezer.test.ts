import { afterEach, describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { registerDeezerProxy } from '../deezer.js';

function setup() {
  const calls: string[] = [];
  const app = Fastify();
  registerDeezerProxy(app, (async (url: string) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ data: [{ id: 1, title: 'x' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch);
  return { app, calls };
}

describe('Deezer proxy', () => {
  let app: ReturnType<typeof Fastify> | null = null;
  afterEach(async () => {
    await app?.close();
    app = null;
  });

  it('forwards allowed paths with allowed query parameters only', async () => {
    const s = setup();
    app = s.app;
    const r = await app.inject({ url: '/api/deezer/search/playlist?q=80s&limit=5&evil=1' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ data: [{ id: 1, title: 'x' }] });
    expect(s.calls).toEqual(['https://api.deezer.com/search/playlist?q=80s&limit=5']);
  });

  it('refuses other paths', async () => {
    const s = setup();
    app = s.app;
    for (const p of ['user/me', 'playlist/abc/tracks', 'oauth/access_token', '../../etc', 'track/1/../user']) {
      expect((await app.inject({ url: `/api/deezer/${p}` })).statusCode, p).toBe(404);
    }
    expect(s.calls).toEqual([]);
  });

  it('caches searches but always fetches single tracks fresh (preview links expire)', async () => {
    const s = setup();
    app = s.app;
    await app.inject({ url: '/api/deezer/chart/0/tracks?limit=10' });
    await app.inject({ url: '/api/deezer/chart/0/tracks?limit=10' });
    await app.inject({ url: '/api/deezer/track/42' });
    await app.inject({ url: '/api/deezer/track/42' });
    expect(s.calls.filter((c) => c.includes('chart'))).toHaveLength(1);
    expect(s.calls.filter((c) => c.includes('track/42'))).toHaveLength(2);
  });

  it('rate limits one client', async () => {
    const s = setup();
    app = s.app;
    let limited = 0;
    for (let i = 0; i < 125; i++) if ((await app.inject({ url: `/api/deezer/track/${i}` })).statusCode === 429) limited++;
    expect(limited).toBe(5);
  });
});
