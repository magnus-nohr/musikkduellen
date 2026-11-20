/**
 * Shared integration-test helpers: boots a real server on an ephemeral port and drives it
 * with real socket.io clients.
 */
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import type { GameEvent, PublicRoomState } from '@musikkduellen/shared';
import { buildApp, type BuiltApp } from '../app.js';

export interface Res {
  ok: boolean;
  error?: string;
  message?: string;
  duplicate?: boolean;
  code?: string;
  hostToken?: string;
  playerId?: string | null;
  playerToken?: string | null;
}

export interface TestTrack {
  id: string;
  artist: string;
  title: string;
  categories?: string[];
}

export const TRACKS: TestTrack[] = [
  { id: 't1', artist: 'Quorvex Lindqvist', title: 'Marmalade Avalanche' },
  { id: 't2', artist: 'Ylvana Brightwater', title: 'Copper Lighthouse Waltz' },
  { id: 't3', artist: 'Dagfinn Oscillator', title: 'Neon Pinecone Parade' },
  { id: 't4', artist: 'Halvard Sundstrom', title: 'Velvet Glacier Express' },
];

export function configurePayload(overrides: Record<string, unknown> = {}) {
  return {
    players: [
      { id: 'p1', name: 'Magnus', wakePhrases: [] },
      { id: 'p2', name: 'Ingrid', wakePhrases: [] },
    ],
    mode: 'single',
    targetPoints: 2,
    categories: [],
    tracks: TRACKS,
    ...overrides,
  };
}

/** A recorded message received by a client. */
export interface Received {
  kind: 'state' | 'events' | 'kicked';
  payload: unknown;
  json: string;
}

export class TestClient {
  readonly received: Received[] = [];
  readonly states: PublicRoomState[] = [];
  readonly events: GameEvent[] = [];
  readonly kicks: { reason: string }[] = [];
  private waiters: { pred: (s: PublicRoomState) => boolean; resolve: (s: PublicRoomState) => void }[] = [];

  constructor(readonly socket: Socket) {
    socket.on('state', (s: PublicRoomState) => {
      this.received.push({ kind: 'state', payload: s, json: JSON.stringify(s) });
      this.states.push(s);
      this.waiters = this.waiters.filter((w) => {
        if (w.pred(s)) {
          w.resolve(s);
          return false;
        }
        return true;
      });
    });
    socket.on('events', (p: { version: number; events: GameEvent[] }) => {
      this.received.push({ kind: 'events', payload: p, json: JSON.stringify(p) });
      this.events.push(...p.events);
    });
    socket.on('kicked', (p: { reason: string }) => {
      this.received.push({ kind: 'kicked', payload: p, json: JSON.stringify(p) });
      this.kicks.push(p);
    });
  }

  get last(): PublicRoomState | undefined {
    return this.states[this.states.length - 1];
  }

  /** Emit with an ack and return the server's response object. */
  emit(event: string, payload?: unknown, timeoutMs = 2000): Promise<Res> {
    return this.socket.timeout(timeoutMs).emitWithAck(event, payload) as Promise<Res>;
  }

  /** Resolve with the latest state if it already matches, otherwise with the next matching 'state'. */
  waitFor(pred: (s: PublicRoomState) => boolean, timeoutMs = 2000): Promise<PublicRoomState> {
    const last = this.last;
    if (last && pred(last)) return Promise.resolve(last);
    return this.nextState(pred, timeoutMs);
  }

  /** Resolve with the next (future) 'state' that matches. */
  nextState(pred: (s: PublicRoomState) => boolean = () => true, timeoutMs = 2000): Promise<PublicRoomState> {
    return new Promise((resolve, reject) => {
      const waiter = {
        pred,
        resolve: (s: PublicRoomState) => {
          clearTimeout(timer);
          resolve(s);
        },
      };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== waiter);
        reject(new Error(`Timed out waiting for state. Last: ${JSON.stringify(this.last?.match?.round ?? this.last)}`));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  eventTypes(): string[] {
    return this.events.map((e) => e.type);
  }

  close() {
    this.socket.disconnect();
  }
}

export interface Harness {
  built: BuiltApp;
  port: number;
  url: string;
  client(opts?: { reconnection?: boolean }): Promise<TestClient>;
  close(): Promise<void>;
}

export async function startServer(configOverrides: Partial<import('../config.js').ServerConfig> = { createRoomsPerIp: 10_000 }): Promise<Harness> {
  const built = await buildApp({ port: 0, logLevel: 'silent', staticDir: null, ...configOverrides }, { rng: () => 0 });
  await built.app.listen({ port: 0, host: '127.0.0.1' });
  const port = (built.app.server.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${port}`;
  const clients: TestClient[] = [];
  return {
    built,
    port,
    url,
    async client(opts = {}) {
      const socket = connect(url, {
        transports: ['websocket'],
        forceNew: true,
        reconnection: opts.reconnection ?? false,
        reconnectionDelay: 20,
        reconnectionDelayMax: 50,
      });
      const c = new TestClient(socket);
      clients.push(c);
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', () => resolve());
        socket.once('connect_error', reject);
      });
      return c;
    },
    async close() {
      for (const c of clients) c.close();
      await built.app.close();
    },
  };
}

/** Room with a host and two claimed player devices, configured but not started. */
export interface RoomSetup {
  code: string;
  hostToken: string;
  host: TestClient;
  p1: TestClient;
  p2: TestClient;
  p1Token: string;
  p2Token: string;
}

export async function createRoom(h: Harness): Promise<{ host: TestClient; code: string; hostToken: string }> {
  const host = await h.client();
  const res = await host.emit('room:create', {});
  if (!res.ok || !res.code || !res.hostToken) throw new Error(`room:create failed: ${JSON.stringify(res)}`);
  return { host, code: res.code, hostToken: res.hostToken };
}

export async function setupRoom(h: Harness, config: Record<string, unknown> = {}): Promise<RoomSetup> {
  const { host, code, hostToken } = await createRoom(h);
  const p1 = await h.client();
  const p2 = await h.client();
  const j1 = await p1.emit('room:joinPlayer', { code, playerId: 'p1' });
  const j2 = await p2.emit('room:joinPlayer', { code, playerId: 'p2' });
  if (!j1.ok || !j2.ok) throw new Error(`join failed: ${JSON.stringify([j1, j2])}`);
  const cfg = await host.emit('host:configure', configurePayload(config));
  if (!cfg.ok) throw new Error(`configure failed: ${JSON.stringify(cfg)}`);
  return { code, hostToken, host, p1, p2, p1Token: j1.playerToken!, p2Token: j2.playerToken! };
}

/** Start the match and return the first round's state (as seen by the host). */
export async function startMatch(r: RoomSetup): Promise<PublicRoomState> {
  const res = await r.host.emit('host:startMatch', {});
  if (!res.ok) throw new Error(`startMatch failed: ${JSON.stringify(res)}`);
  return r.host.waitFor((s) => s.match?.phase === 'round' && s.match.round?.status === 'open');
}

export function roundOf(s: PublicRoomState | undefined) {
  const round = s?.match?.round;
  if (!round) throw new Error('No round in state');
  return round;
}

export function trackById(id: string): TestTrack {
  const t = TRACKS.find((x) => x.id === id);
  if (!t) throw new Error(`unknown track ${id}`);
  return t;
}
