/**
 * One quiz room – runtime-agnostic so the same rules run on the Node server and,
 * in single-screen standalone mode, directly in the browser.
 * Platform specifics (secure random tokens, ids, constant-time compare) are injected.
 */
import {
  advance,
  buzz,
  configForMode,
  correctAward,
  createMatch,
  endRound,
  filterByCategories,
  passAnswer,
  pickNextTrack,
  rematch,
  resolveReview,
  setMusic,
  startNextSet,
  startRound,
  submitAnswer,
  type AnswerPart,
  type EngineResult,
  type GameEvent,
  type GameMode,
  type Guess,
  type MatchState,
  type MusicStatus,
  type Player,
  type PlayerId,
  type PublicMatchState,
  type PublicRoomState,
  type TrackKey,
} from '../index.js';

export type ActionResult = { ok: true; events: GameEvent[] } | { ok: false; error: string; message: string };

const ok = (events: GameEvent[] = []): ActionResult => ({ ok: true, events });
const err = (error: string, message: string): ActionResult => ({ ok: false, error, message });

interface Slot {
  token: string | null;
  sockets: Set<string>;
}

export interface RoomCrypto {
  /** Unguessable token for host/player authentication. */
  token(): string;
  /** Short unique id for matches, rounds and ledger entries. */
  id(): string;
  /** Constant-time string comparison. */
  equal(a: string, b: string): boolean;
}

export interface RoomOptions {
  rng?: () => number;
  crypto?: RoomCrypto;
}

type WebCryptoLike = { getRandomValues<T extends Uint8Array | Uint32Array>(a: T): T };
const gcrypto = () => (globalThis as unknown as { crypto: WebCryptoLike }).crypto;

/** Fallback for environments without injected crypto (browser standalone mode). */
export const webCrypto: RoomCrypto = {
  token() {
    const a = new Uint8Array(18);
    gcrypto().getRandomValues(a);
    return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
  },
  id() {
    const a = new Uint32Array(2);
    gcrypto().getRandomValues(a);
    return Array.from(a, (n) => n.toString(36)).join('').slice(0, 12);
  },
  equal(a, b) {
    if (a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
  },
};

/**
 * One quiz room. Holds the authoritative match state and the protected answer keys.
 * All mutations go through methods that delegate the rules to the shared engine.
 */
export class Room {
  readonly code: string;
  readonly hostToken: string;
  readonly createdAt = Date.now();
  lastActivity = Date.now();
  version = 0;

  private tracks = new Map<string, TrackKey>();
  private categories: string[] = [];
  private players: Player[] = [
    { id: 'p1', name: 'Spiller 1', wakePhrases: [] },
    { id: 'p2', name: 'Spiller 2', wakePhrases: [] },
  ];
  private mode: GameMode = 'single';
  private targetPoints = 10;
  private tolerance: 'strict' | 'normal' | 'lenient' | 'veryLenient' = 'lenient';
  private quiz: 'music' | 'movies' = 'music';
  match: MatchState | null = null;
  private slots = new Map<PlayerId, Slot>();
  readonly hostSockets = new Set<string>();
  private seen = new Set<string>();
  private seenOrder: string[] = [];
  private libraryExhausted = false;
  private notice: string | null = null;
  private rng: () => number;
  private crypto: RoomCrypto;

  constructor(code: string, opts: RoomOptions = {}) {
    this.code = code;
    this.crypto = opts.crypto ?? webCrypto;
    this.hostToken = this.crypto.token();
    this.rng = opts.rng ?? Math.random;
    for (const p of this.players) this.slots.set(p.id, { token: null, sockets: new Set() });
  }

  touch() {
    this.lastActivity = Date.now();
  }

  get connectedCount(): number {
    let n = this.hostSockets.size;
    for (const s of this.slots.values()) n += s.sockets.size;
    return n;
  }

  /** Idempotency: true if this client event id was already successfully applied. */
  isDuplicate(eventId: string | undefined): boolean {
    return !!eventId && this.seen.has(eventId);
  }

  /** Record an event id only after the action succeeded, so a rejected event can be retried. */
  markProcessed(eventId: string | undefined) {
    if (!eventId || this.seen.has(eventId)) return;
    this.seen.add(eventId);
    this.seenOrder.push(eventId);
    if (this.seenOrder.length > 1000) this.seen.delete(this.seenOrder.shift()!);
  }

  // ---------- Slots / devices ----------

  claimSlot(playerId: PlayerId, token: string | undefined, socketId: string): { ok: true; token: string } | { ok: false; error: string; message: string } {
    const slot = this.slots.get(playerId);
    if (!slot) return { ok: false, error: 'UNKNOWN_PLAYER', message: 'Ukjent spiller.' };
    if (slot.token && !(token && this.crypto.equal(slot.token, token))) {
      return { ok: false, error: 'SLOT_TAKEN', message: 'En annen enhet er allerede koblet til som denne spilleren. Verten kan frigjøre plassen.' };
    }
    if (!slot.token) slot.token = this.crypto.token();
    slot.sockets.add(socketId);
    this.bump();
    return { ok: true, token: slot.token };
  }

  /** Resolve which slot a token belongs to (for reconnects without playerId). */
  slotForToken(token: string): PlayerId | null {
    for (const [id, s] of this.slots) if (s.token && this.crypto.equal(s.token, token)) return id;
    return null;
  }

  releaseSlot(playerId: PlayerId): string[] {
    const slot = this.slots.get(playerId);
    if (!slot) return [];
    const sockets = [...slot.sockets];
    slot.token = null;
    slot.sockets.clear();
    this.bump();
    return sockets;
  }

  removeSocket(socketId: string) {
    let changed = this.hostSockets.delete(socketId);
    for (const s of this.slots.values()) changed = s.sockets.delete(socketId) || changed;
    if (changed) this.bump();
  }

  addHostSocket(socketId: string) {
    this.hostSockets.add(socketId);
    this.bump();
  }

  private bump() {
    this.version += 1;
    this.touch();
  }

  // ---------- Setup ----------

  configure(input: {
    players: Player[];
    mode: GameMode;
    targetPoints: number;
    tolerance?: 'strict' | 'normal' | 'lenient' | 'veryLenient';
    quiz?: 'music' | 'movies';
    categories: string[];
    tracks: TrackKey[];
  }): ActionResult {
    if (this.match && this.match.phase !== 'matchOver') {
      return err('MATCH_RUNNING', 'En kamp pågår. Avslutt kampen før du endrer oppsettet.');
    }
    const ids = input.players.map((p) => p.id);
    if (new Set(ids).size !== ids.length || !ids.includes('p1') || !ids.includes('p2')) {
      return err('INVALID', 'Spillerne må være p1 og p2.');
    }
    this.players = input.players.map((p) => ({ id: p.id, name: p.name.trim(), wakePhrases: p.wakePhrases.filter(Boolean) }));
    this.mode = input.mode;
    this.targetPoints = input.targetPoints;
    this.tolerance = input.tolerance ?? 'lenient';
    this.quiz = input.quiz ?? 'music';
    this.categories = input.categories;
    this.setTracks(input.tracks);
    this.match = null;
    this.bump();
    return ok();
  }

  setTracks(tracks: TrackKey[]) {
    this.tracks = new Map(tracks.map((t) => [t.id, t]));
    this.libraryExhausted = false;
    this.bump();
  }

  updateTracks(tracks: TrackKey[]): ActionResult {
    this.setTracks(tracks);
    if (this.match?.round && !this.tracks.has(this.match.round.trackId)) {
      this.notice = 'Låten som spilles nå finnes ikke lenger i samlingen. Hopp over låten.';
    } else {
      this.notice = null;
    }
    return ok();
  }

  private poolIds(): string[] {
    // Movies mode only uses tracks that are known to be from a film.
    const tracks = [...this.tracks.values()].filter((t) => this.quiz !== 'movies' || !!t.film?.trim());
    return filterByCategories(tracks, this.categories).map((t) => t.id);
  }

  // ---------- Match flow ----------

  startMatch(): ActionResult {
    if (this.match && this.match.phase !== 'matchOver') return err('MATCH_RUNNING', 'En kamp pågår allerede.');
    if (this.poolIds().length === 0) {
      return err('NO_TRACKS', this.quiz === 'movies' ? 'Ingen låter har en film registrert. Legg inn film på låtene (eller bruk «Kvalitetssikre med Claude»).' : 'Ingen låter er tilgjengelige for valgt kategori.');
    }
    this.match = createMatch(configForMode(this.mode, this.targetPoints, this.tolerance, this.quiz), this.players, this.crypto.id());
    this.libraryExhausted = false;
    return this.startNextRound();
  }

  private startNextRound(prefix: GameEvent[] = []): ActionResult {
    if (!this.match) return err('NO_MATCH', 'Ingen kamp.');
    const pick = pickNextTrack(this.poolIds(), this.match.playedTrackIds, this.rng);
    if (!pick.trackId) {
      this.notice = 'Ingen låter er tilgjengelige. Importer musikk eller velg en annen kategori.';
      this.bump();
      return err('NO_TRACKS', this.notice);
    }
    const events = [...prefix];
    if (pick.exhausted && !this.libraryExhausted) {
      this.libraryExhausted = true;
      events.push({ type: 'libraryExhausted' });
    }
    this.notice = null;
    const r = this.apply(startRound(this.match, pick.trackId, this.crypto.id()));
    return r.ok ? ok([...events, ...r.events]) : r;
  }

  private apply(result: EngineResult): ActionResult {
    if (!result.ok) return err(result.error, result.message);
    this.match = result.state;
    this.bump();
    return ok(result.events);
  }

  private needMatch(): MatchState | ActionResult {
    return this.match ?? err('NO_MATCH', 'Ingen kamp er startet.');
  }

  buzz(playerId: PlayerId, roundId: string): ActionResult {
    const m = this.needMatch();
    if ('ok' in m) return m;
    return this.apply(buzz(m, playerId, roundId));
  }

  answer(playerId: PlayerId, roundId: string, guess: Guess): ActionResult {
    const m = this.needMatch();
    if ('ok' in m) return m;
    const key = m.round ? this.tracks.get(m.round.trackId) : undefined;
    if (!key) return err('NO_KEY', 'Fasiten for denne låten mangler. Hopp over låten.');
    return this.apply(submitAnswer(m, playerId, roundId, guess, key, () => this.crypto.id()));
  }

  pass(playerId: PlayerId, roundId: string): ActionResult {
    const m = this.needMatch();
    if ('ok' in m) return m;
    return this.apply(passAnswer(m, playerId, roundId, () => this.crypto.id()));
  }

  music(roundId: string, music: MusicStatus, error?: string): ActionResult {
    const m = this.needMatch();
    if ('ok' in m) return m;
    return this.apply(setMusic(m, roundId, music, error));
  }

  endRound(roundId: string, reason: 'revealed' | 'skipped'): ActionResult {
    const m = this.needMatch();
    if ('ok' in m) return m;
    return this.apply(endRound(m, roundId, reason, () => this.crypto.id()));
  }

  review(roundId: string, decisions: Record<string, boolean>): ActionResult {
    const m = this.needMatch();
    if ('ok' in m) return m;
    return this.apply(resolveReview(m, roundId, decisions, () => this.crypto.id()));
  }

  correct(roundId: string, part: AnswerPart, to: PlayerId | null): ActionResult {
    const m = this.needMatch();
    if ('ok' in m) return m;
    return this.apply(correctAward(m, roundId, part, to, () => this.crypto.id()));
  }

  /** After a completed round: apply win rules and, if nobody has won, start the next track right away. */
  advance(roundId: string): ActionResult {
    const m = this.needMatch();
    if ('ok' in m) return m;
    // Recovery: a previous advance reached 'ready' but no track could be started (empty pool).
    if (m.phase === 'ready') return this.startNextRound();
    const r = this.apply(advance(m, roundId));
    if (!r.ok) return r;
    if (this.match?.phase === 'ready') return this.startOrNotice(r.events);
    return r;
  }

  nextSet(): ActionResult {
    const m = this.needMatch();
    if ('ok' in m) return m;
    if (m.phase === 'ready') return this.startNextRound();
    const r = this.apply(startNextSet(m));
    if (!r.ok) return r;
    return this.startOrNotice(r.events);
  }

  /**
   * Start the next round; if that is impossible (no tracks), keep the already-applied
   * transition and report success so every client gets the state with the notice.
   * The host can then import music and press "Neste låt" again.
   */
  private startOrNotice(prefix: GameEvent[]): ActionResult {
    const r = this.startNextRound(prefix);
    return r.ok ? r : ok(prefix);
  }

  rematch(): ActionResult {
    const m = this.needMatch();
    if ('ok' in m) return m;
    this.match = rematch(m, this.crypto.id());
    this.libraryExhausted = false;
    return this.startNextRound();
  }

  endMatch(): ActionResult {
    this.match = null;
    this.notice = null;
    this.bump();
    return ok();
  }

  // ---------- Projection ----------

  /**
   * The only view of the room that leaves the server. The answer key is included
   * exclusively for a round that is in review or complete.
   */
  publicState(): PublicRoomState {
    let match: PublicMatchState | null = null;
    if (this.match) {
      const { round, ...rest } = this.match;
      let publicRound: PublicMatchState['round'] = null;
      if (round) {
        const key = this.tracks.get(round.trackId);
        const revealed = round.status === 'review' || round.status === 'complete';
        publicRound = { ...round, reveal: revealed && key ? { artist: key.artist, title: key.title, ...(key.film ? { film: key.film } : {}) } : null };
      }
      match = { ...rest, round: publicRound };
    }
    return {
      code: this.code,
      version: this.version,
      hostConnected: this.hostSockets.size > 0,
      slots: [...this.slots.entries()].map(([playerId, s]) => ({ playerId, claimed: !!s.token, connected: s.sockets.size > 0 })),
      trackCount: this.tracks.size,
      poolCount: this.poolIds().length,
      categories: this.categories,
      match,
      libraryExhausted: this.libraryExhausted,
      notice: this.notice,
      players: this.players,
      mode: this.mode,
      targetPoints: this.targetPoints,
      tolerance: this.tolerance,
      quiz: this.quiz,
      filmCount: [...this.tracks.values()].filter((t) => !!t.film?.trim()).length,
    };
  }
}
