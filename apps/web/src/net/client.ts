import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, GameEvent, PublicRoomState, ServerToClientEvents } from '@musikkduellen/shared';
import { create } from 'zustand';
import { rid } from '../lib/id';
import { localCall } from './localRoom';

/** Built as a zero-install single-screen page: the room runs in the browser, no server or phones. */
export const STANDALONE = import.meta.env.VITE_STANDALONE === '1';

export type Session =
  | { kind: 'host'; code: string; hostToken: string }
  | { kind: 'player'; code: string; playerId: string | null; playerToken: string | null }
  | null;

export type Connection = 'connecting' | 'online' | 'offline';

interface RoomStore {
  connection: Connection;
  session: Session;
  state: PublicRoomState | null;
  error: string | null;
  kicked: string | null;
  setError(e: string | null): void;
}

export const useRoom = create<RoomStore>((set) => ({
  connection: 'connecting',
  session: null,
  state: null,
  error: null,
  kicked: null,
  setError: (error) => set({ error }),
}));

type EventListener = (events: GameEvent[], version: number) => void;
const eventListeners = new Set<EventListener>();
export function onGameEvents(fn: EventListener): () => void {
  eventListeners.add(fn);
  return () => eventListeners.delete(fn);
}

let socketInstance: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;

function getSocket(): Socket<ServerToClientEvents, ClientToServerEvents> {
  if (socketInstance) return socketInstance;
  const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({
    autoConnect: false,
    transports: ['websocket', 'polling'],
    reconnectionDelay: 500,
    reconnectionDelayMax: 3000,
  });
  socketInstance = socket;
  wire(socket);
  return socket;
}

function wire(socket: Socket<ServerToClientEvents, ClientToServerEvents>) {
socket.on('connect', () => {
  useRoom.setState({ connection: 'online' });
  void rejoin();
});
socket.on('disconnect', () => useRoom.setState({ connection: 'offline' }));
socket.io.on('reconnect_attempt', () => useRoom.setState({ connection: 'connecting' }));
socket.on('state', (state) => {
  const cur = useRoom.getState().state;
  // Ignore out-of-order snapshots for the same room
  if (cur && cur.code === state.code && state.version < cur.version) return;
  useRoom.setState({ state });
});
socket.on('events', ({ events, version }) => {
  for (const l of eventListeners) l(events, version);
});
socket.on('kicked', ({ reason }) => {
  const s = useRoom.getState().session;
  if (s?.kind === 'player') {
    try {
      localStorage.removeItem(`md.player.${s.code}`);
    } catch {
      /* ignore */
    }
    useRoom.setState({ session: { ...s, playerId: null, playerToken: null }, kicked: reason });
  }
});
}

// Read-only test/debug hook (contains no answer keys – the server never sends them before reveal).
if (typeof window !== 'undefined') {
  (window as unknown as { __musikkduellen?: unknown }).__musikkduellen = { getState: () => useRoom.getState().state };
}

export function connect() {
  if (STANDALONE) {
    useRoom.setState({ connection: 'online' });
    return;
  }
  const socket = getSocket();
  if (!socket.connected) socket.connect();
}

export type AckResult<T = object> = ({ ok: true } & T) | { ok: false; error: string; message: string };

/** Emit with acknowledgement and timeout. Never throws. */
export async function call<T = object>(event: keyof ClientToServerEvents, payload: unknown = {}, timeoutMs = 5000): Promise<AckResult<T>> {
  if (STANDALONE) {
    const { result, state, events } = localCall(event, payload);
    if (state) useRoom.setState({ state });
    if (events.length) {
      const version = state?.version ?? 0;
      // Deliver after the state update, like the server's state → events order.
      queueMicrotask(() => {
        for (const l of eventListeners) l(events, version);
      });
    }
    return result as AckResult<T>;
  }
  const socket = getSocket();
  try {
    const res = await (socket.timeout(timeoutMs) as unknown as { emitWithAck: (e: string, p: unknown) => Promise<AckResult<T>> }).emitWithAck(event, payload);
    return res;
  } catch {
    return { ok: false, error: 'TIMEOUT', message: 'Fikk ikke svar fra serveren. Sjekk nettverket.' };
  }
}

/**
 * Game action with an idempotency key. On timeout (e.g. brief network loss) it is retried once
 * with the same eventId – the server ignores duplicates, so the action is applied at most once.
 */
export async function act<T = object>(event: keyof ClientToServerEvents, payload: Record<string, unknown> = {}): Promise<AckResult<T>> {
  const eventId = rid('e');
  let res = await call<T>(event, { ...payload, eventId });
  if (!res.ok && res.error === 'TIMEOUT') {
    await new Promise((r) => setTimeout(r, 800));
    res = await call<T>(event, { ...payload, eventId });
  }
  if (!res.ok && res.error !== 'NOT_ALLOWED' && res.error !== 'WRONG_ROUND') {
    useRoom.getState().setError(res.message);
  }
  return res;
}

const HOST_KEY = 'md.host';

/** Become host: resume the previous room (same tab/browser) or create a new one. */
export async function ensureHostRoom(): Promise<boolean> {
  connect();
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(HOST_KEY) ?? 'null') as { code: string; hostToken: string } | null;
    } catch {
      return null;
    }
  })();
  if (saved) {
    const r = await call('room:joinHost', saved, 8000);
    if (r.ok) {
      useRoom.setState({ session: { kind: 'host', ...saved } });
      return true;
    }
  }
  return createHostRoom();
}

export async function createHostRoom(): Promise<boolean> {
  // Clear any previous room's state *before* creating the new one (in standalone mode the
  // new state is set synchronously inside call()).
  useRoom.setState({ state: null });
  const r = await call<{ code: string; hostToken: string }>('room:create', {});
  if (!r.ok) {
    useRoom.setState({ error: r.message });
    return false;
  }
  const session = { kind: 'host' as const, code: r.code, hostToken: r.hostToken };
  try {
    localStorage.setItem(HOST_KEY, JSON.stringify({ code: r.code, hostToken: r.hostToken }));
  } catch {
    /* ignore */
  }
  useRoom.setState({ session });
  return true;
}

/** Join a room from a phone, optionally claiming a player slot. */
export async function joinAsPlayer(code: string, playerId?: string): Promise<AckResult<{ playerId: string | null; playerToken: string | null }>> {
  connect();
  const key = `md.player.${code.toUpperCase()}`;
  let saved: { playerId: string; playerToken: string } | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    saved = null;
  }
  const wantId = playerId ?? saved?.playerId;
  const token = saved && (!playerId || saved.playerId === playerId) ? saved.playerToken : undefined;
  useRoom.setState({ session: { kind: 'player', code: code.toUpperCase(), playerId: wantId ?? null, playerToken: token ?? null }, kicked: null });
  const r = await call<{ playerId: string | null; playerToken: string | null }>('room:joinPlayer', { code, playerId: wantId, playerToken: token });
  if (r.ok) {
    useRoom.setState({ session: { kind: 'player', code: code.toUpperCase(), playerId: r.playerId, playerToken: r.playerToken } });
    if (r.playerId && r.playerToken) {
      try {
        localStorage.setItem(key, JSON.stringify({ playerId: r.playerId, playerToken: r.playerToken }));
      } catch {
        /* ignore */
      }
    }
  } else if (r.error === 'SLOT_TAKEN' || r.error === 'UNKNOWN_PLAYER') {
    useRoom.setState({ session: { kind: 'player', code: code.toUpperCase(), playerId: null, playerToken: null } });
    // stay in the room as viewer so the slot list stays live
    await call('room:joinPlayer', { code });
  }
  return r;
}

async function rejoin() {
  const s = useRoom.getState().session;
  if (!s) return;
  if (s.kind === 'host') {
    const r = await call('room:joinHost', { code: s.code, hostToken: s.hostToken });
    if (!r.ok) useRoom.setState({ error: 'Mistet rommet (serveren kan ha startet på nytt). Lager et nytt rom…' });
    if (!r.ok) await createHostRoom();
  } else {
    await call('room:joinPlayer', { code: s.code, playerId: s.playerId ?? undefined, playerToken: s.playerToken ?? undefined });
  }
}
