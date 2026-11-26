import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { Server } from 'socket.io';
import { resolve } from 'node:path';
import type { ClientToServerEvents, ServerToClientEvents } from '@musikkduellen/shared';
import { loadConfig, type ServerConfig } from './config.js';
import { RoomManager } from './rooms/RoomManager.js';
import { registerSocketHandlers } from './socket.js';
import { registerDeezerProxy } from './deezer.js';
import type { RoomOptions } from './rooms/Room.js';

export interface BuiltApp {
  app: FastifyInstance;
  io: Server<ClientToServerEvents, ServerToClientEvents>;
  rooms: RoomManager;
  config: ServerConfig;
}

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.dzcdn.net; media-src 'self' blob: data: https://*.dzcdn.net; connect-src 'self' ws: wss:; font-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
};

export async function buildApp(overrides: Partial<ServerConfig> = {}, roomOptions?: RoomOptions): Promise<BuiltApp> {
  const config = { ...loadConfig(), ...overrides };
  const app = Fastify({ logger: config.logLevel === 'silent' ? false : { level: config.logLevel }, trustProxy: true });
  const rooms = new RoomManager({ ttlMs: config.roomTtlMs, maxRooms: config.maxRooms, roomOptions });

  app.addHook('onSend', async (_req, reply) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) reply.header(k, v);
  });

  app.get('/api/health', async () => ({ ok: true, rooms: rooms.size, uptime: Math.round(process.uptime()) }));

  // Simple per-IP limit against room-code enumeration.
  const lookups = new Map<string, number[]>();
  /** Lightweight pre-check for the join page. Exposes no secrets or answers. */
  app.get<{ Params: { code: string } }>('/api/rooms/:code', async (req, reply) => {
    const now = Date.now();
    const list = (lookups.get(req.ip) ?? []).filter((t) => now - t < 60_000);
    list.push(now);
    lookups.set(req.ip, list);
    if (lookups.size > 5000) lookups.clear();
    if (list.length > 60) return reply.code(429).send({ error: 'For mange forespørsler' });
    const room = rooms.get(req.params.code.slice(0, 8));
    if (!room) return reply.code(404).send({ exists: false });
    const s = room.publicState();
    return { exists: true, code: s.code, players: s.players.map((p) => ({ id: p.id, name: p.name })), slots: s.slots };
  });

  registerDeezerProxy(app);

  if (config.staticDir) {
    await app.register(fastifyStatic, { root: resolve(config.staticDir), wildcard: false, maxAge: '1h' });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api') && !req.url.startsWith('/socket.io')) {
        return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
      }
      return reply.code(404).send({ error: 'Not found' });
    });
  }

  const io = new Server<ClientToServerEvents, ServerToClientEvents>(app.server, {
    cors: config.corsOrigin ? { origin: config.corsOrigin } : undefined,
    maxHttpBufferSize: 2e6, // track lists for up to 5000 songs
    pingInterval: 10_000,
    pingTimeout: 8_000,
  });
  registerSocketHandlers(io as never, rooms, app.log, { createRoomsPerIp: config.createRoomsPerIp });

  const timer = setInterval(() => rooms.cleanup(), 10 * 60_000);
  timer.unref();
  app.addHook('onClose', async () => {
    clearInterval(timer);
    io.close();
  });

  return { app, io, rooms, config };
}
