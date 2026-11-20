/**
 * Standalone (single-screen) mode: runs the authoritative room logic inside the browser
 * instead of on the server. Same shared rules, same validation – just no network.
 * Used for the zero-install version published as a web page. Phones are not supported here.
 */
import { Room, Schemas, type GameEvent, type PublicRoomState } from '@musikkduellen/shared';
import type { z } from 'zod';

type Result = { ok: true; [k: string]: unknown } | { ok: false; error: string; message: string };

let room: Room | null = null;

export function localRoom(): Room {
  if (!room) room = new Room('SOLO');
  return room;
}

const bad = (error: string, message: string): Result => ({ ok: false, error, message });

function handler<T extends z.ZodType>(schema: T, fn: (r: Room, d: z.output<T>) => { ok: true; events: GameEvent[] } | { ok: false; error: string; message: string }) {
  return (r: Room, payload: unknown) => {
    const parsed = schema.safeParse(payload ?? {});
    if (!parsed.success) return { result: bad('INVALID', 'Ugyldige data.'), events: [] as GameEvent[] };
    const d = parsed.data as z.output<T> & { eventId?: string };
    if (r.isDuplicate(d?.eventId)) return { result: { ok: true, duplicate: true } as Result, events: [] };
    const res = fn(r, d);
    if (!res.ok) return { result: res as Result, events: [] };
    r.markProcessed(d?.eventId);
    return { result: { ok: true } as Result, events: res.events };
  };
}

const handlers: Record<string, ReturnType<typeof handler>> = {
  'host:configure': handler(Schemas.configure, (r, d) => r.configure(d)),
  'host:updateTracks': handler(Schemas.updateTracks, (r, d) => r.updateTracks(d.tracks)),
  'host:startMatch': handler(Schemas.startMatch, (r) => r.startMatch()),
  'host:music': handler(Schemas.music, (r, d) => r.music(d.roundId, d.music, d.error)),
  'host:endRound': handler(Schemas.endRound, (r, d) => r.endRound(d.roundId, d.reason)),
  'host:review': handler(Schemas.review, (r, d) => r.review(d.roundId, d.decisions)),
  'host:correct': handler(Schemas.correct, (r, d) => r.correct(d.roundId, d.part, d.to)),
  'host:advance': handler(Schemas.advance, (r, d) => r.advance(d.roundId)),
  'host:nextSet': handler(Schemas.startMatch, (r) => r.nextSet()),
  'host:rematch': handler(Schemas.startMatch, (r) => r.rematch()),
  'host:endMatch': handler(Schemas.startMatch, (r) => r.endMatch()),
  'game:buzz': handler(Schemas.buzz, (r, d) => r.buzz(d.playerId, d.roundId)),
  'game:answer': handler(Schemas.answer, (r, d) => r.answer(d.playerId, d.roundId, { artist: d.artist, title: d.title, transcript: d.transcript, source: d.source })),
  'game:pass': handler(Schemas.pass, (r, d) => r.pass(d.playerId, d.roundId)),
};

/** Apply a client event locally. Returns the ack result plus the new public state and events to broadcast. */
export function localCall(event: string, payload: unknown): { result: Result; state: PublicRoomState | null; events: GameEvent[] } {
  const r = localRoom();
  if (event === 'room:create' || event === 'room:joinHost') {
    r.addHostSocket('local');
    return { result: { ok: true, code: r.code, hostToken: r.hostToken }, state: r.publicState(), events: [] };
  }
  const h = handlers[event];
  if (!h) return { result: bad('UNSUPPORTED', 'Ikke tilgjengelig i enkeltskjerm-versjonen.'), state: null, events: [] };
  const { result, events } = h(r, payload);
  return { result, state: result.ok ? r.publicState() : null, events };
}
