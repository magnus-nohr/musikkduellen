import { timingSafeEqual } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  Schemas,
  type Ack,
  type ClientToServerEvents,
  type GameEvent,
  type PlayerId,
  type ServerToClientEvents,
} from '@musikkduellen/shared';
import type { z } from 'zod';
import type { ActionResult, Room } from './rooms/Room.js';
import type { RoomManager } from './rooms/RoomManager.js';

interface SocketData {
  roomCode?: string;
  role?: 'host' | 'player' | 'viewer';
  playerId?: PlayerId;
  /** Simple sliding-window rate limit. */
  hits: number[];
}

type IO = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type S = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const CREATE_WINDOW_MS = 10 * 60_000;

/** Per-IP limit on room creation (protects maxRooms against a single abusive client). */
function makeCreateLimiter(max: number) {
  const log = new Map<string, number[]>();
  return (ip: string): boolean => {
    const now = Date.now();
    const list = (log.get(ip) ?? []).filter((t) => now - t < CREATE_WINDOW_MS);
    list.push(now);
    log.set(ip, list);
    if (log.size > 5000) log.clear();
    return list.length > max;
  };
}

const RATE_WINDOW_MS = 5000;
const RATE_MAX = 40;

function rateLimited(socket: S): boolean {
  const now = Date.now();
  socket.data.hits = (socket.data.hits ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  socket.data.hits.push(now);
  return socket.data.hits.length > RATE_MAX;
}

function bad(ack: Ack | undefined, error: string, message: string) {
  if (typeof ack === 'function') ack({ ok: false, error, message });
}

export function broadcast(io: IO, room: Room, events: GameEvent[] = []) {
  io.to(room.code).emit('state', room.publicState());
  if (events.length) io.to(room.code).emit('events', { version: room.version, events });
}

export function registerSocketHandlers(
  io: IO,
  rooms: RoomManager,
  log: { info: (o: object, m?: string) => void; warn: (o: object, m?: string) => void },
  opts: { createRoomsPerIp?: number } = {},
) {
  const createLimited = makeCreateLimiter(opts.createRoomsPerIp ?? 15);
  io.on('connection', (socket: S) => {
    socket.data.hits = [];

    const currentRoom = (): Room | undefined => (socket.data.roomCode ? rooms.get(socket.data.roomCode) : undefined);

    /**
     * Wrap a handler: validates payload with zod, applies rate limiting, room membership,
     * role checks and event-id de-duplication, then broadcasts the resulting state.
     */
    function handle<T extends z.ZodType>(
      event: keyof ClientToServerEvents,
      schema: T,
      opts: { role: 'host' | 'participant'; dedupe?: boolean },
      fn: (room: Room, data: z.output<T>) => ActionResult,
    ) {
      socket.on(event, ((payload: unknown, ack?: Ack) => {
        if (rateLimited(socket)) return bad(ack, 'RATE_LIMIT', 'For mange hendelser. Vent litt.');
        const parsed = schema.safeParse(payload ?? {});
        if (!parsed.success) return bad(ack, 'INVALID', 'Ugyldige data.');
        const room = currentRoom();
        if (!room) return bad(ack, 'NO_ROOM', 'Du er ikke koblet til et rom.');
        if (opts.role === 'host' && socket.data.role !== 'host') return bad(ack, 'FORBIDDEN', 'Bare verten kan gjøre dette.');
        if (opts.role === 'participant' && socket.data.role !== 'host' && socket.data.role !== 'player') {
          return bad(ack, 'FORBIDDEN', 'Velg en spiller først.');
        }
        const data = parsed.data as z.output<T> & { eventId?: string; playerId?: string };
        if (opts.role === 'participant' && socket.data.role === 'player' && data.playerId !== socket.data.playerId) {
          return bad(ack, 'FORBIDDEN', 'Du kan bare handle på vegne av deg selv.');
        }
        if (opts.dedupe !== false && room.isDuplicate(data?.eventId)) {
          if (typeof ack === 'function') ack({ ok: true, duplicate: true } as never);
          return;
        }
        room.touch();
        const result = fn(room, data);
        if (!result.ok) return bad(ack, result.error, result.message);
        room.markProcessed(data?.eventId);
        if (typeof ack === 'function') ack({ ok: true });
        broadcast(io, room, result.events);
      }) as never);
    }

    socket.on('room:create', (_payload, ack) => {
      if (rateLimited(socket)) return bad(ack, 'RATE_LIMIT', 'For mange forespørsler.');
      const ip = (socket.handshake.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() || socket.handshake.address;
      if (createLimited(ip)) return bad(ack, 'RATE_LIMIT', 'For mange nye rom fra denne adressen. Vent noen minutter.');
      try {
        leaveCurrent();
        const room = rooms.create();
        bindHost(room);
        log.info({ room: room.code }, 'room created');
        ack({ ok: true, code: room.code, hostToken: room.hostToken });
        broadcast(io, room);
      } catch (e) {
        bad(ack, 'CREATE_FAILED', (e as Error).message);
      }
    });

    socket.on('room:joinHost', (payload, ack) => {
      if (rateLimited(socket)) return bad(ack, 'RATE_LIMIT', 'For mange forespørsler.');
      const parsed = Schemas.joinHost.safeParse(payload);
      if (!parsed.success) return bad(ack, 'INVALID', 'Ugyldige data.');
      const room = rooms.get(parsed.data.code);
      if (!room) return bad(ack, 'NO_ROOM', 'Rommet finnes ikke lenger.');
      if (!safeEqual(room.hostToken, parsed.data.hostToken)) return bad(ack, 'FORBIDDEN', 'Feil vertsnøkkel.');
      leaveCurrent();
      bindHost(room);
      ack({ ok: true });
      broadcast(io, room);
    });

    socket.on('room:joinPlayer', (payload, ack) => {
      if (rateLimited(socket)) return bad(ack, 'RATE_LIMIT', 'For mange forespørsler.');
      const parsed = Schemas.joinPlayer.safeParse(payload);
      if (!parsed.success) return bad(ack, 'INVALID', 'Ugyldige data.');
      const room = rooms.get(parsed.data.code);
      if (!room) return bad(ack, 'NO_ROOM', 'Fant ikke rommet. Sjekk koden.');
      leaveCurrent();
      const playerId = parsed.data.playerId ?? (parsed.data.playerToken ? room.slotForToken(parsed.data.playerToken) : null);
      socket.join(room.code);
      socket.data.roomCode = room.code;
      if (!playerId) {
        socket.data.role = 'viewer';
        ack({ ok: true, playerId: null, playerToken: null });
        socket.emit('state', room.publicState());
        return;
      }
      const claim = room.claimSlot(playerId, parsed.data.playerToken, socket.id);
      if (!claim.ok) {
        socket.data.role = 'viewer';
        return bad(ack, claim.error, claim.message);
      }
      socket.data.role = 'player';
      socket.data.playerId = playerId;
      ack({ ok: true, playerId, playerToken: claim.token });
      broadcast(io, room);
    });

    function bindHost(room: Room) {
      socket.join(room.code);
      socket.data.roomCode = room.code;
      socket.data.role = 'host';
      room.addHostSocket(socket.id);
    }

    function leaveCurrent() {
      const room = currentRoom();
      if (!room) return;
      socket.leave(room.code);
      room.removeSocket(socket.id);
      socket.data.roomCode = undefined;
      socket.data.role = undefined;
      socket.data.playerId = undefined;
      broadcast(io, room);
    }

    // ----- Host actions -----
    handle('host:configure', Schemas.configure, { role: 'host', dedupe: false }, (room, d) => room.configure(d));
    handle('host:updateTracks', Schemas.updateTracks, { role: 'host', dedupe: false }, (room, d) => room.updateTracks(d.tracks));
    handle('host:startMatch', Schemas.startMatch, { role: 'host' }, (room) => room.startMatch());
    handle('host:music', Schemas.music, { role: 'host', dedupe: false }, (room, d) => room.music(d.roundId, d.music, d.error));
    handle('host:endRound', Schemas.endRound, { role: 'host' }, (room, d) => room.endRound(d.roundId, d.reason));
    handle('host:review', Schemas.review, { role: 'host' }, (room, d) => room.review(d.roundId, d.decisions));
    handle('host:correct', Schemas.correct, { role: 'host' }, (room, d) => room.correct(d.roundId, d.part, d.to));
    handle('host:advance', Schemas.advance, { role: 'host' }, (room, d) => room.advance(d.roundId));
    handle('host:nextSet', Schemas.startMatch, { role: 'host' }, (room) => room.nextSet());
    handle('host:rematch', Schemas.startMatch, { role: 'host' }, (room) => room.rematch());
    handle('host:endMatch', Schemas.startMatch, { role: 'host' }, (room) => room.endMatch());
    socket.on('host:releaseSlot', (payload, ack) => {
      if (rateLimited(socket)) return bad(ack, 'RATE_LIMIT', 'For mange hendelser. Vent litt.');
      const room = currentRoom();
      if (!room || socket.data.role !== 'host') return bad(ack, 'FORBIDDEN', 'Bare verten kan gjøre dette.');
      const p = (payload as { playerId?: string })?.playerId;
      if (p !== 'p1' && p !== 'p2') return bad(ack, 'INVALID', 'Ugyldig spiller.');
      for (const sid of room.releaseSlot(p)) {
        const other = io.sockets.sockets.get(sid);
        if (other) {
          other.emit('kicked', { reason: 'Verten har frigjort plassen din.' });
          other.data.role = 'viewer';
          other.data.playerId = undefined;
        }
      }
      ack({ ok: true });
      broadcast(io, room);
    });

    // ----- Participant actions (host may act on behalf of any player: shared main screen) -----
    handle('game:buzz', Schemas.buzz, { role: 'participant' }, (room, d) => room.buzz(d.playerId, d.roundId));
    handle('game:answer', Schemas.answer, { role: 'participant' }, (room, d) =>
      room.answer(d.playerId, d.roundId, { artist: d.artist, title: d.title, transcript: d.transcript, source: d.source }),
    );
    handle('game:pass', Schemas.pass, { role: 'participant' }, (room, d) => room.pass(d.playerId, d.roundId));

    socket.on('disconnect', () => {
      const room = currentRoom();
      if (!room) return;
      room.removeSocket(socket.id);
      broadcast(io, room);
    });
  });
}
