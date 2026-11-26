import type { FastifyInstance } from 'fastify';

/**
 * Small read-only proxy to Deezer's open API (no key needed). The browser cannot call it directly
 * (no CORS headers), so the full version asks its own server. Only a few paths are allowed,
 * responses are cached briefly, and each IP is rate limited.
 */
const ALLOWED = /^(search|search\/playlist|search\/artist|playlist\/\d{1,15}\/tracks|artist\/\d{1,15}\/top|chart\/0\/tracks|track\/\d{1,15})$/;
const PARAMS = new Set(['q', 'limit', 'index']);
const TTL_MS = 60_000;

export function registerDeezerProxy(app: FastifyInstance, fetchImpl: typeof fetch = (...a) => fetch(...a)) {
  const cache = new Map<string, { at: number; body: unknown }>();
  const hits = new Map<string, number[]>();

  app.get<{ Params: { '*': string }; Querystring: Record<string, string> }>('/api/deezer/*', async (req, reply) => {
    const path = (req.params['*'] ?? '').replace(/^\/+|\/+$/g, '');
    if (!ALLOWED.test(path)) return reply.code(404).send({ error: 'Ukjent Deezer-adresse' });

    const now = Date.now();
    const list = (hits.get(req.ip) ?? []).filter((t) => now - t < 60_000);
    list.push(now);
    hits.set(req.ip, list);
    if (hits.size > 5000) hits.clear();
    if (list.length > 120) return reply.code(429).send({ error: 'For mange forespørsler' });

    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(req.query ?? {})) if (PARAMS.has(k) && typeof v === 'string') qs.set(k, v.slice(0, 100));
    const url = `https://api.deezer.com/${path}${qs.size ? `?${qs}` : ''}`;

    // Previews expire, so single tracks are never served from cache.
    const cacheable = !path.startsWith('track/');
    const hit = cacheable ? cache.get(url) : undefined;
    if (hit && now - hit.at < TTL_MS) return hit.body;

    try {
      const res = await fetchImpl(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) return reply.code(502).send({ error: 'Deezer svarte med feil' });
      const body = await res.json();
      if (cacheable) {
        cache.set(url, { at: now, body });
        if (cache.size > 500) cache.delete(cache.keys().next().value as string);
      }
      return body;
    } catch {
      return reply.code(502).send({ error: 'Fikk ikke kontakt med Deezer' });
    }
  });
}
