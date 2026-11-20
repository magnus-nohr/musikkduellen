import { create } from 'zustand';
import type { Line } from '../audio/phrases';

export interface Banner {
  id: number;
  text: string;
  tone: Line['tone'];
}

interface UiStore {
  banners: Banner[];
  message: string;
  /** Freeze auto-advance timers (host pressed "Vent"). */
  hold: boolean;
  pushBanner(text: string, tone: Line['tone']): void;
  dropBanner(id: number): void;
  setMessage(m: string): void;
  setHold(h: boolean): void;
}

let n = 0;
export const useUi = create<UiStore>((set, get) => ({
  banners: [],
  message: '',
  hold: false,
  pushBanner(text, tone) {
    const id = ++n;
    set({ banners: [...get().banners.slice(-2), { id, text, tone }] });
    setTimeout(() => get().dropBanner(id), tone === 'big' ? 3200 : 2400);
  },
  dropBanner(id) {
    set({ banners: get().banners.filter((b) => b.id !== id) });
  },
  setMessage(message) {
    set({ message });
  },
  setHold(hold) {
    set({ hold });
  },
}));

/** Live answer draft (typed or from speech) for the player who has the floor. */
export interface AnswerDraft {
  token: string;
  playerId: string;
  artist: string;
  title: string;
  film: string;
  transcript: string;
  /** User typed in the fields → never overwrite with speech. */
  edited: boolean;
  /** Speech produced a final interpretation at this time (ms) – drives the auto-submit countdown. */
  finalAt: number | null;
  confidence: number;
  parseConfidence: 'high' | 'medium' | 'low' | 'none';
}

interface DraftStore {
  draft: AnswerDraft | null;
  reset(token: string, playerId: string): void;
  patch(p: Partial<AnswerDraft>): void;
  clear(): void;
}

export const useDraft = create<DraftStore>((set, get) => ({
  draft: null,
  reset(token, playerId) {
    set({ draft: { token, playerId, artist: '', title: '', film: '', transcript: '', edited: false, finalAt: null, confidence: 0, parseConfidence: 'none' } });
  },
  patch(p) {
    const d = get().draft;
    if (d) set({ draft: { ...d, ...p } });
  },
  clear() {
    set({ draft: null });
  },
}));
