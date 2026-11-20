/** Common interface for speech-to-text providers (Web Speech API, mocks, future cloud providers). */

export interface SpeechResult {
  transcript: string;
  isFinal: boolean;
  confidence: number;
}

export type SpeechStatus = 'unsupported' | 'idle' | 'starting' | 'listening' | 'restarting' | 'denied' | 'error';

export interface SpeechProvider {
  readonly name: string;
  isSupported(): boolean;
  start(): Promise<void>;
  stop(): void;
  onResult(cb: (r: SpeechResult) => void): () => void;
  onStatus(cb: (s: SpeechStatus, message?: string) => void): () => void;
  readonly status: SpeechStatus;
  setLang(lang: string): void;
  /** True when start() must be called synchronously from a click/key press (platform dictation). */
  readonly requiresGesture?: boolean;
  /** Resolves once the provider knows whether it is supported (some detect asynchronously). */
  ready?(): Promise<boolean>;
}

/** Norwegian, user-facing label for each status. */
export const SPEECH_STATUS_LABEL: Record<SpeechStatus, string> = {
  unsupported: 'Talegjenkjenning støttes ikke i denne nettleseren',
  idle: 'Mikrofonen er av',
  starting: 'Starter mikrofonen …',
  listening: 'Lytter',
  restarting: 'Starter talegjenkjenning på nytt …',
  denied: 'Mikrofontilgang ble avslått',
  error: 'Feil i talegjenkjenningen',
};
