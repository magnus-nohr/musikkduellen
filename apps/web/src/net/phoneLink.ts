/**
 * Phones as buzzers in the published single-screen page (claude.ai), using the platform's `room`
 * capability: everyone who has the page open is a peer, and each peer publishes a small presence object.
 *
 *  - The PC (host) publishes { md: 'host', code, snap } – a compact snapshot of the game for the phones.
 *  - A phone publishes { md: 'phone', code, player, buzz, buzzRound, answer } – counters that grow with
 *    every press, so the host can see a NEW press even if presence updates are coalesced.
 *  - The PC turns new presses into the normal game actions; the game rules (first buzz wins,
 *    eligibility) are still decided in one place, on the PC.
 *
 * Presence is display data from other people's pages – never trusted beyond "this phone pressed".
 */
import { create } from 'zustand';

export interface RoomPeer {
  peer: string;
  isMe: boolean;
  sameTab: boolean;
  kind: 'viewer' | 'agent';
  presence: Readonly<Record<string, unknown>>;
  updatedAt: number;
}

export interface RoomNs {
  presence(patch: Record<string, unknown>): Promise<void>;
  peers(): readonly RoomPeer[];
  onPeers(h: (c: { peers: readonly RoomPeer[] }) => void, onError?: (e: { code: string }) => void): () => void;
  connected(): boolean;
  onConnection(h: (c: boolean) => void): () => void;
}

let roomPromise: Promise<RoomNs | null> | null = null;

export function getRoom(): Promise<RoomNs | null> {
  if (!roomPromise) {
    const claude = typeof window !== 'undefined' ? (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude : undefined;
    roomPromise = claude?.use ? claude.use('room').then((r) => (r as RoomNs | null) ?? null).catch(() => null) : Promise.resolve(null);
  }
  return roomPromise;
}

/** What the phones need to know about the game (kept small: presence is limited to 4 KiB). */
export interface PhoneSnapshot {
  phase: string | null;
  roundId: string | null;
  status: string | null;
  eligible: string[];
  responder: string | null;
  parts: string[];
  names: Record<string, string>;
  points: Record<string, number>;
  setsWon: Record<string, number>;
  mode: string;
  winner: string | null;
  lastSetWinner: string | null;
}

export interface HostPresence {
  md: 'host';
  code: string;
  snap: PhoneSnapshot;
}

export interface PhonePresence {
  md: 'phone';
  code: string;
  player: string | null;
  buzz: number;
  buzzRound: string | null;
  answer: { n: number; roundId: string; artist: string; title: string } | null;
}

export function isHost(p: RoomPeer, code?: string): boolean {
  const pr = p.presence as Partial<HostPresence>;
  return pr.md === 'host' && typeof pr.code === 'string' && (!code || pr.code === code) && !!pr.snap;
}

export function isPhone(p: RoomPeer, code: string): boolean {
  const pr = p.presence as Partial<PhonePresence>;
  return pr.md === 'phone' && pr.code === code;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newPhoneCode(): string {
  return Array.from({ length: 4 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join('');
}

/** Phones connected to this PC (for the setup screen and game menu). */
interface PhonesStore {
  available: boolean;
  code: string | null;
  phones: Array<{ peer: string; player: string | null }>;
}
export const usePhones = create<PhonesStore>(() => ({ available: false, code: null, phones: [] }));

/** Where the phone page lives: the published page's own link plus «#telefon-CODE». */
export const PUBLIC_URL: string = (import.meta.env.VITE_PUBLIC_URL as string | undefined) ?? '';

export function phoneLink(code: string): string {
  const base = PUBLIC_URL || (typeof window !== 'undefined' ? window.location.href.split('#')[0]! : '');
  return `${base}#telefon-${code.toLowerCase()}`;
}

/** «#telefon-k7qx» → «K7QX»; «#telefon» → '' (pick the only PC in the room); otherwise null. */
export function phoneCodeFromHash(hash: string): string | null {
  const m = /^#telefon(?:-([a-z0-9]{4}))?$/i.exec(hash.trim());
  if (!m) return null;
  return (m[1] ?? '').toUpperCase();
}
