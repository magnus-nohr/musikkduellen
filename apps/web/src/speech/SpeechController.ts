/**
 * Framework-agnostic glue between a SpeechProvider and the game:
 *  - 'buzz' mode: spots an eligible player's spoken NAME (keyword spotting, not voice identification)
 *  - 'answer' mode: collects the responder's spoken answer and parses it into artist/title
 */
import { basicNormalize, detectName, editDistance, parseUtterance } from '@musikkduellen/shared';
import type { ParsedAnswer, Player } from '@musikkduellen/shared';
import type { SpeechProvider, SpeechResult } from './types';

export type ListenMode = 'off' | 'buzz' | 'answer';

export interface SpeechControllerEvents {
  /** Name spotted while mode='buzz'. */
  onName: (playerId: string, transcript: string) => void;
  /** Live while mode='answer'. */
  onAnswerDraft: (draft: { transcript: string; parsed: ParsedAnswer; isFinal: boolean }) => void;
  /** After a final result + settle time. The controller then goes to mode 'off'. */
  onAnswerFinal: (final: { transcript: string; parsed: ParsedAnswer; confidence: number }) => void;
  /** For UI "jeg hørte: …". */
  onHeard?: (transcript: string, isFinal: boolean) => void;
}

export interface SpeechControllerOptions {
  /** Silence after a final result before the answer is considered complete (default 1200 ms). */
  settleMs?: number;
  /** If only interim results arrive (no final), finish after this long (default settleMs * 2). */
  interimSettleMs?: number;
  /** Window after arming during which in-flight repeats of earlier speech are ignored (default 400 ms). */
  staleMs?: number;
  /** Start the provider automatically when arming (default true). */
  autoStart?: boolean;
  /**
   * Keep capturing after onAnswerFinal until disarmed (default false). Later speech is appended and
   * onAnswerFinal fires again with the whole answer – so a title said a second after the artist is kept.
   */
  keepListening?: boolean;
  /** Extra settle time when the answer so far looks incomplete (only artist or only title heard). Default settleMs * 2. */
  incompleteSettleMs?: number;
  /** An answer never finishes earlier than this after the player got the floor (default 0). */
  minAnswerMs?: number;
  /** Clock (for tests). */
  now?: () => number;
}

/** Remove the player's own name / wake phrases from the start of a transcript ("Magnus! Artisten er …"). */
export function stripLeadingName(transcript: string, player: Player | undefined): string {
  let text = transcript.trim();
  if (!player || !text) return text;
  const phrases = [player.name, ...player.wakePhrases]
    .map(basicNormalize)
    .filter((p) => p.length >= 2)
    .sort((a, b) => b.split(' ').length - a.split(' ').length);
  let changed = true;
  while (changed && text) {
    changed = false;
    const words = text.split(/\s+/);
    for (const phrase of phrases) {
      const n = phrase.split(' ').length;
      if (words.length < n) continue;
      const head = basicNormalize(words.slice(0, n).join(' '));
      const close = head === phrase || (phrase.length >= 5 && editDistance(head, phrase) <= 1);
      if (close) {
        text = words
          .slice(n)
          .join(' ')
          .replace(/^[\s,.;:!?–—-]+/, '')
          .trim();
        changed = true;
        break;
      }
    }
  }
  return text;
}

export class SpeechController {
  private _mode: ListenMode = 'off';
  private token: string | null = null;
  private eligible = new Set<string>();
  private responder: string | null = null;
  private players: Player[] = [];
  private reportedTokens = new Set<string>();
  private finals: string[] = [];
  private finalConfidences: number[] = [];
  private interim = '';
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private armedAt = 0;
  /** Normalised text of what was being heard right before arming (in-flight guard). */
  private preArm = '';
  private lastHeard: { norm: string; at: number; isFinal: boolean } | null = null;
  private unsub: () => void;
  private startedByUs = false;
  private readonly settleMs: number;
  private readonly interimSettleMs: number;
  private readonly staleMs: number;
  private readonly autoStart: boolean;
  private readonly keepListening: boolean;
  private readonly incompleteSettleMs: number;
  private readonly minAnswerMs: number;
  /** How many parts the current answer should contain (2 = artist + title, 1 = one part left / film). */
  private expectParts = 2;
  private readonly now: () => number;

  constructor(
    private readonly provider: SpeechProvider,
    private readonly events: SpeechControllerEvents,
    opts?: SpeechControllerOptions,
  ) {
    this.settleMs = opts?.settleMs ?? 1200;
    this.interimSettleMs = opts?.interimSettleMs ?? this.settleMs * 2;
    this.staleMs = opts?.staleMs ?? 400;
    this.autoStart = opts?.autoStart ?? true;
    this.keepListening = opts?.keepListening ?? false;
    this.incompleteSettleMs = opts?.incompleteSettleMs ?? this.settleMs * 2;
    this.minAnswerMs = opts?.minAnswerMs ?? 0;
    this.now = opts?.now ?? (() => Date.now());
    this.unsub = provider.onResult((r) => this.handle(r));
  }

  get mode(): ListenMode {
    return this._mode;
  }

  /** The token of the current arm (round/steal window/answer). */
  get currentToken(): string | null {
    return this.token;
  }

  setPlayers(players: Player[]): void {
    this.players = [...players];
  }

  /** Arm name spotting for one round/steal window. Only the first detection per token is reported. */
  armBuzz(token: string, eligible: string[]): void {
    if (this._mode === 'buzz' && this.token === token) {
      // Idempotent re-arm (e.g. a re-render): just refresh the eligible list.
      this.eligible = new Set(eligible);
      return;
    }
    this.clearSettle();
    this.resetAnswer();
    this.beginArm(token);
    this._mode = 'buzz';
    this.eligible = new Set(eligible);
    this.responder = null;
    this.ensureStarted();
  }

  /** Start capturing the answer of `playerId`. A leading repetition of the player's own name is stripped. */
  armAnswer(token: string, playerId: string, expectParts = 2): void {
    this.expectParts = expectParts;
    if (this._mode === 'answer' && this.token === token && this.responder === playerId) return; // idempotent
    this.clearSettle();
    this.resetAnswer();
    this.beginArm(token);
    this._mode = 'answer';
    this.responder = playerId;
    this.eligible = new Set();
    this.ensureStarted();
  }

  disarm(): void {
    this.clearSettle();
    this.resetAnswer();
    this._mode = 'off';
    this.token = null;
    this.responder = null;
    this.eligible = new Set();
  }

  dispose(): void {
    this.disarm();
    this.unsub();
    if (this.startedByUs) {
      try {
        this.provider.stop();
      } catch {
        /* ignore */
      }
    }
  }

  // -------------------------------------------------------------------------

  private beginArm(token: string): void {
    this.token = token;
    this.armedAt = this.now();
    // Anything heard in the last moment may still be "in flight" (interim → final of the same words).
    const lh = this.lastHeard;
    this.preArm = lh && this.armedAt - lh.at < 1500 ? lh.norm : '';
  }

  private ensureStarted(): void {
    if (!this.autoStart) return;
    if (this.provider.status !== 'idle' || !this.provider.isSupported()) return;
    this.startedByUs = true;
    this.provider.start().catch(() => undefined);
  }

  private resetAnswer(): void {
    this.finals = [];
    this.finalConfidences = [];
    this.interim = '';
  }

  private clearSettle(): void {
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = null;
  }

  /** True for a result that only repeats what was already heard before arming. */
  private isStale(norm: string): boolean {
    if (!this.preArm) return false;
    if (this.now() - this.armedAt > this.staleMs) return false;
    return norm === this.preArm || this.preArm.startsWith(norm);
  }

  private handle(r: SpeechResult): void {
    const transcript = (r.transcript ?? '').trim();
    if (!transcript) return;
    const norm = basicNormalize(transcript);
    const stale = this.isStale(norm);
    this.lastHeard = { norm, at: this.now(), isFinal: r.isFinal };
    if (this._mode === 'off') return;
    // In answer mode an in-flight phrase («Robert, U2 …») is welcome: the leading name is stripped instead.
    if (stale && this._mode !== 'answer') return;

    try {
      this.events.onHeard?.(transcript, r.isFinal);
    } catch (e) {
      console.error(e);
    }

    if (this._mode === 'buzz') this.handleBuzz(transcript);
    else if (this._mode === 'answer') this.handleAnswer(transcript, r);
  }

  private handleBuzz(transcript: string): void {
    const token = this.token;
    if (token === null || this.reportedTokens.has(token)) return;
    const candidates = this.players.filter((p) => this.eligible.has(p.id));
    if (!candidates.length) return;
    const hit = detectName(transcript, candidates);
    if (!hit) return;
    // An ineligible player whose name was said EXACTLY at the same spot must not hand the floor to an
    // eligible player with a similar name via fuzzy matching ("Roberta" ≠ "Robert").
    for (const p of this.players) {
      if (this.eligible.has(p.id)) continue;
      const own = detectName(transcript, [p], { fuzzy: false });
      if (own && own.position === hit.position) return;
    }
    this.reportedTokens.add(token);
    if (this.reportedTokens.size > 500) {
      // Bound memory in very long sessions.
      const first = this.reportedTokens.values().next().value;
      if (first !== undefined && first !== token) this.reportedTokens.delete(first);
    }
    this.events.onName(hit.playerId, transcript);
  }

  private handleAnswer(transcript: string, r: SpeechResult): void {
    const player = this.players.find((p) => p.id === this.responder);
    const text = stripLeadingName(transcript, this.finals.length ? undefined : player);
    this.clearSettle();
    if (r.isFinal) {
      this.interim = '';
      if (text) {
        this.finals.push(text);
        this.finalConfidences.push(r.confidence);
      }
    } else {
      this.interim = text;
    }
    const draftText = this.composeDraft();
    if (draftText) {
      this.events.onAnswerDraft({ transcript: draftText, parsed: parseUtterance(draftText), isFinal: r.isFinal });
    }
    if (!draftText) return;
    const token = this.token;
    let wait = r.isFinal ? this.settleMs : this.interimSettleMs;
    if (this.expectParts >= 2) {
      // Only one part heard so far (e.g. the artist, then a pause before the title): wait longer.
      const p = parseUtterance(draftText);
      const words = draftText.split(' ').filter(Boolean).length;
      const incomplete = p.confidence === 'none' ? words < 3 : !p.artist || !p.title;
      if (incomplete) wait = Math.max(wait, this.incompleteSettleMs);
    }
    // Owner's rule: the answer window is at least `minAnswerMs` from the moment the player got the floor.
    wait = Math.max(wait, this.minAnswerMs - (this.now() - this.armedAt));
    this.settleTimer = setTimeout(() => {
      this.settleTimer = null;
      if (this._mode !== 'answer' || this.token !== token) return;
      this.finish();
    }, wait);
  }

  private composeDraft(): string {
    return [...this.finals, this.interim].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }

  private finish(): void {
    const transcript = this.composeDraft();
    const confs = this.finalConfidences.filter((c) => c > 0);
    const confidence = confs.length ? Math.min(...confs) : this.finals.length ? 0 : 0.3;
    if (this.keepListening) {
      // Stay armed: anything said next is appended and reported again with the full answer.
      if (transcript) this.events.onAnswerFinal({ transcript, parsed: parseUtterance(transcript), confidence });
      return;
    }
    this.resetAnswer();
    this._mode = 'off';
    this.token = null;
    this.responder = null;
    if (!transcript) return;
    this.events.onAnswerFinal({ transcript, parsed: parseUtterance(transcript), confidence });
  }
}
