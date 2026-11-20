/**
 * Realtime protocol between clients and the authoritative server (Socket.IO).
 * All client→server payloads are validated with these zod schemas on the server.
 */
import { z } from 'zod';
import type { GameEvent, GameMode, MatchState, Player, PlayerId, QuizKind, RoundState } from './types.js';

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 4;

const str = (max: number) => z.string().max(max);
const id = z.string().min(1).max(64);
const eventId = z.string().min(1).max(64).optional();

export const PlayerSchema = z.object({
  id: z.string().regex(/^p[1-8]$/),
  name: z.string().trim().min(1).max(30),
  wakePhrases: z.array(str(40)).max(5).default([]),
});

export const TrackKeySchema = z.object({
  id,
  artist: str(200),
  title: str(200),
  artistAliases: z.array(str(200)).max(10).optional(),
  titleAliases: z.array(str(200)).max(10).optional(),
  film: str(200).optional(),
  filmAliases: z.array(str(200)).max(10).optional(),
  categories: z.array(str(40)).max(20).optional(),
});

export const MAX_TRACKS = 5000;

export const Schemas = {
  create: z.object({}).optional(),
  joinHost: z.object({ code: str(8), hostToken: str(100) }),
  joinPlayer: z.object({ code: str(8), playerId: z.string().regex(/^p[1-8]$/).optional(), playerToken: str(100).optional() }),
  configure: z.object({
    players: z.array(PlayerSchema).min(2).max(2),
    mode: z.enum(['single', 'volley']),
    targetPoints: z.number().int().min(1).max(99).default(10),
    tolerance: z.enum(['strict', 'normal', 'lenient', 'veryLenient']).default('lenient'),
    quiz: z.enum(['music', 'movies']).default('music'),
    categories: z.array(str(40)).max(20).default([]),
    tracks: z.array(TrackKeySchema).max(MAX_TRACKS),
  }),
  updateTracks: z.object({ tracks: z.array(TrackKeySchema).max(MAX_TRACKS) }),
  startMatch: z.object({ eventId }),
  buzz: z.object({ roundId: id, playerId: z.string().max(4), eventId }),
  answer: z.object({
    roundId: id,
    playerId: z.string().max(4),
    artist: str(200).default(''),
    title: str(200).default(''),
    film: str(200).optional(),
    transcript: str(500).optional(),
    source: z.enum(['typed', 'speech', 'host']).default('typed'),
    eventId,
  }),
  pass: z.object({ roundId: id, playerId: z.string().max(4), eventId }),
  music: z.object({ roundId: id, music: z.enum(['playing', 'paused', 'ended', 'error']), error: str(200).optional() }),
  endRound: z.object({ roundId: id, reason: z.enum(['revealed', 'skipped']), eventId }),
  review: z.object({ roundId: id, decisions: z.record(z.string().max(64), z.boolean()), eventId }),
  correct: z.object({ roundId: id, part: z.enum(['artist', 'title']), to: z.string().max(4).nullable(), eventId }),
  advance: z.object({ roundId: id, eventId }),
  simple: z.object({ eventId }).optional(),
} as const;

export type ConfigurePayload = z.input<typeof Schemas.configure>;
export type AnswerPayload = z.input<typeof Schemas.answer>;

export type Ack<T = object> = (res: ({ ok: true } & T) | { ok: false; error: string; message: string }) => void;

export interface SlotInfo {
  playerId: PlayerId;
  /** A phone/device has claimed this player. */
  claimed: boolean;
  connected: boolean;
}

/** Answer revealed to everyone once the round is over. */
export interface Reveal {
  artist: string;
  title: string;
  film?: string;
}

export interface PublicRoundState extends RoundState {
  reveal: Reveal | null;
}

export interface PublicMatchState extends Omit<MatchState, 'round'> {
  round: PublicRoundState | null;
}

/** State broadcast to every device in a room. Never contains answer keys for an unfinished round. */
export interface PublicRoomState {
  code: string;
  version: number;
  hostConnected: boolean;
  slots: SlotInfo[];
  trackCount: number;
  poolCount: number;
  categories: string[];
  match: PublicMatchState | null;
  /** Set when every track in the pool has been played and the picker allowed repeats. */
  libraryExhausted: boolean;
  /** Last server-side problem the host should know about (e.g. empty pool). */
  notice: string | null;
  /** Configured players and settings (used by phones before a match starts). */
  players: Player[];
  mode: GameMode;
  targetPoints: number;
  tolerance: 'strict' | 'normal' | 'lenient' | 'veryLenient';
  quiz: QuizKind;
  /** Tracks usable in Movies mode (they have a film). */
  filmCount: number;
}

export interface ServerToClientEvents {
  state: (state: PublicRoomState) => void;
  events: (payload: { version: number; events: GameEvent[] }) => void;
  kicked: (payload: { reason: string }) => void;
}

export interface ClientToServerEvents {
  'room:create': (payload: unknown, ack: Ack<{ code: string; hostToken: string }>) => void;
  'room:joinHost': (payload: unknown, ack: Ack) => void;
  'room:joinPlayer': (payload: unknown, ack: Ack<{ playerId: PlayerId | null; playerToken: string | null }>) => void;
  'host:configure': (payload: unknown, ack: Ack) => void;
  'host:updateTracks': (payload: unknown, ack: Ack) => void;
  'host:startMatch': (payload: unknown, ack: Ack) => void;
  'host:music': (payload: unknown, ack: Ack) => void;
  'host:endRound': (payload: unknown, ack: Ack) => void;
  'host:review': (payload: unknown, ack: Ack) => void;
  'host:correct': (payload: unknown, ack: Ack) => void;
  'host:advance': (payload: unknown, ack: Ack) => void;
  'host:nextSet': (payload: unknown, ack: Ack) => void;
  'host:rematch': (payload: unknown, ack: Ack) => void;
  'host:endMatch': (payload: unknown, ack: Ack) => void;
  'host:releaseSlot': (payload: unknown, ack: Ack) => void;
  'game:buzz': (payload: unknown, ack: Ack) => void;
  'game:answer': (payload: unknown, ack: Ack) => void;
  'game:pass': (payload: unknown, ack: Ack) => void;
}
