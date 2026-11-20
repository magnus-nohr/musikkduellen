import { create } from 'zustand';
import { load, save } from '../lib/storage';

export type AnswerMethod = 'buzzer' | 'voice';

export interface Settings {
  voice: boolean;
  sfx: boolean;
  sfxVolume: number;
  musicVolume: number;
  fanfare: boolean;
  animations: boolean;
  answerMethod: AnswerMethod;
  /** Voice was switched on as default once (the player can still choose Buzzer). */
  voiceDefaultApplied: boolean;
  /** Auto-submit spoken answers after a short countdown (can be cancelled). */
  autoSubmitSpeech: boolean;
  /** Seconds of silence before a spoken answer counts as finished. */
  silenceSeconds: number;
  /** Automatically reveal after the track ended with no answers / advance after reveal. */
  autoAdvance: boolean;
  autoAdvanceSeconds: number;
  randomStart: boolean;
  showProgress: boolean;
  speechLang: string;
  keyP1: string;
  keyP2: string;
}

export const DEFAULT_SETTINGS: Settings = {
  voice: true,
  sfx: true,
  sfxVolume: 0.7,
  musicVolume: 0.9,
  fanfare: true,
  animations: true,
  answerMethod: 'buzzer',
  voiceDefaultApplied: false,
  autoSubmitSpeech: true,
  silenceSeconds: 2.5,
  autoAdvance: true,
  autoAdvanceSeconds: 8,
  randomStart: false,
  showProgress: true,
  speechLang: 'nb-NO',
  keyP1: 'a',
  keyP2: 'l',
};

const KEY = 'md.settings';

interface SettingsStore extends Settings {
  set<K extends keyof Settings>(k: K, v: Settings[K]): void;
}

export const useSettings = create<SettingsStore>((setState, get) => ({
  ...DEFAULT_SETTINGS,
  ...load<Partial<Settings>>(KEY, {}),
  set(k, v) {
    setState({ [k]: v } as Partial<SettingsStore>);
    const { set: _s, ...rest } = get();
    save(KEY, rest);
  },
}));

export interface SetupDraft {
  names: [string, string];
  wake: [string, string];
  mode: 'single' | 'volley';
  targetPoints: number;
  /** How forgiving answer judging is. */
  tolerance: 'strict' | 'normal' | 'lenient' | 'veryLenient';
  /** Music (artist + title) or Movies (the film). */
  quiz: 'music' | 'movies';
  categories: string[];
}

const DRAFT_KEY = 'md.setup';
export const DEFAULT_DRAFT: SetupDraft = { names: ['Magnus', 'Robert'], wake: ['', ''], mode: 'single', targetPoints: 10, tolerance: 'lenient', quiz: 'music', categories: [] };

interface DraftStore extends SetupDraft {
  update(p: Partial<SetupDraft>): void;
}

export const useSetup = create<DraftStore>((setState, get) => ({
  ...DEFAULT_DRAFT,
  ...load<Partial<SetupDraft>>(DRAFT_KEY, {}),
  update(p) {
    setState(p);
    const { update: _u, ...rest } = get();
    save(DRAFT_KEY, rest);
  },
}));
