/**
 * Thin wrapper around a single HTMLAudioElement used for the quiz music.
 * - created lazily (so the module can be imported in Node/tests)
 * - optional Web Audio analyser for visualisers
 * - smooth "ducking" while the quizmaster speaks
 */

type Unsub = () => void;

const LOAD_TIMEOUT_MS = 15_000;
const DUCK_LEVEL = 0.2;
const DUCK_RAMP_MS = 250;
const DUCK_STEP_MS = 25;

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function mediaErrorMessage(el: HTMLAudioElement | null): string {
  const code = el?.error?.code;
  switch (code) {
    case 1:
      return 'Avspillingen ble avbrutt.';
    case 2:
      return 'Nettverksfeil under lasting av musikken.';
    case 3:
      return 'Lydfilen kunne ikke dekodes – filen kan være skadet.';
    case 4:
      return 'Nettleseren støtter ikke dette lydformatet.';
    default:
      return 'Kunne ikke spille av lydfilen.';
  }
}

export interface MusicPlayerOptions {
  /** Request the media with CORS (needed for the analyser). Streams from other sites without CORS headers need false. */
  cors?: boolean;
  /** Allow routing through Web Audio for the visualiser (default true). Must be false for non-CORS media. */
  analyser?: boolean;
}

export class MusicPlayer {
  constructor(private readonly opts: MusicPlayerOptions = {}) {}

  private el: HTMLAudioElement | null = null;
  private volume = 1;
  /** Current duck multiplier (1 = no duck, DUCK_LEVEL = ducked). */
  private duckFactor = 1;
  private duckTarget = 1;
  private duckTimer: ReturnType<typeof setInterval> | null = null;

  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sourceCreated = false;

  private endedCbs = new Set<() => void>();
  private errorCbs = new Set<(message: string) => void>();
  private timeCbs = new Set<(t: number, d: number) => void>();

  /** Increments on every load(); used to ignore stale load results. */
  private loadSeq = 0;
  /** Seq of the load() currently waiting for canplay (0 = none); its errors reject the promise instead. */
  private pendingLoad = 0;

  private ensureEl(): HTMLAudioElement {
    if (this.el) return this.el;
    if (typeof Audio === 'undefined') throw new Error('Lydavspilling er ikke tilgjengelig i dette miljøet.');
    const el = new Audio();
    el.preload = 'auto';
    if (this.opts.cors !== false) el.crossOrigin = 'anonymous';
    el.addEventListener('ended', () => this.endedCbs.forEach((cb) => safe(cb)));
    el.addEventListener('error', () => {
      // Only report errors once a source is set (clearing src triggers spurious errors).
      if (!el.getAttribute('src') || this.pendingLoad) return;
      const msg = mediaErrorMessage(el);
      this.errorCbs.forEach((cb) => safe(() => cb(msg)));
    });
    el.addEventListener('timeupdate', () => {
      const d = Number.isFinite(el.duration) ? el.duration : 0;
      this.timeCbs.forEach((cb) => safe(() => cb(el.currentTime, d)));
    });
    this.el = el;
    this.applyVolume();
    return el;
  }

  load(url: string): Promise<void> {
    let el: HTMLAudioElement;
    try {
      el = this.ensureEl();
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }
    const seq = ++this.loadSeq;
    this.pendingLoad = seq;
    el.pause();
    return new Promise<void>((resolve, reject) => {
      let done = false;
      const cleanup = () => {
        done = true;
        if (this.pendingLoad === seq) this.pendingLoad = 0;
        clearTimeout(timer);
        el.removeEventListener('canplay', onCanPlay);
        el.removeEventListener('error', onError);
      };
      const onCanPlay = () => {
        if (done) return;
        cleanup();
        resolve();
      };
      const onError = () => {
        if (done) return;
        cleanup();
        reject(new Error(mediaErrorMessage(el)));
      };
      const timer = setTimeout(() => {
        if (done) return;
        cleanup();
        reject(new Error('Tidsavbrudd: musikken brukte for lang tid på å laste (15 sekunder).'));
      }, LOAD_TIMEOUT_MS);
      el.addEventListener('canplay', onCanPlay);
      el.addEventListener('error', onError);
      el.src = url;
      try {
        el.load();
      } catch {
        /* jsdom etc. */
      }
    });
  }

  async play(): Promise<void> {
    const el = this.ensureEl();
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        /* ignore */
      }
    }
    try {
      await el.play();
    } catch (e) {
      const name = (e as { name?: string })?.name;
      if (name === 'NotAllowedError') {
        throw new Error('Nettleseren blokkerte avspilling. Trykk på skjermen og prøv igjen.');
      }
      if (name === 'AbortError') return; // interrupted by a new load / pause
      throw new Error(mediaErrorMessage(el));
    }
  }

  pause(): void {
    this.el?.pause();
  }

  stop(): void {
    if (!this.el) return;
    this.el.pause();
    try {
      this.el.currentTime = 0;
    } catch {
      /* not seekable yet */
    }
  }

  /** Jump to `t` seconds (clamped to the track length when known). */
  seek(t: number): void {
    if (!this.el || !Number.isFinite(t)) return;
    const d = this.duration;
    const target = Math.max(0, d > 0 ? Math.min(t, Math.max(0, d - 0.5)) : t);
    try {
      this.el.currentTime = target;
    } catch {
      /* not seekable yet */
    }
  }

  get isPlaying(): boolean {
    const el = this.el;
    return !!el && !el.paused && !el.ended;
  }

  get currentTime(): number {
    return this.el?.currentTime ?? 0;
  }

  get duration(): number {
    const d = this.el?.duration ?? 0;
    return Number.isFinite(d) ? d : 0;
  }

  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, Number.isFinite(v) ? v : 1));
    this.applyVolume();
  }

  getVolume(): number {
    return this.volume;
  }

  /** Smoothly lower (on=true) or restore (on=false) the music volume. */
  duck(on: boolean): void {
    this.duckTarget = on ? DUCK_LEVEL : 1;
    if (this.duckTimer) return;
    const step = ((1 - DUCK_LEVEL) * DUCK_STEP_MS) / DUCK_RAMP_MS;
    this.duckTimer = setInterval(() => {
      const diff = this.duckTarget - this.duckFactor;
      if (Math.abs(diff) <= step) {
        this.duckFactor = this.duckTarget;
        this.applyVolume();
        if (this.duckTimer) clearInterval(this.duckTimer);
        this.duckTimer = null;
        return;
      }
      this.duckFactor += Math.sign(diff) * step;
      this.applyVolume();
    }, DUCK_STEP_MS);
  }

  get ducked(): boolean {
    return this.duckTarget < 1;
  }

  private applyVolume(): void {
    if (!this.el) return;
    const v = Math.min(1, Math.max(0, this.volume * this.duckFactor));
    try {
      this.el.volume = v;
    } catch {
      /* iOS ignores volume */
    }
  }

  onEnded(cb: () => void): Unsub {
    this.endedCbs.add(cb);
    return () => this.endedCbs.delete(cb);
  }

  onError(cb: (message: string) => void): Unsub {
    this.errorCbs.add(cb);
    return () => this.errorCbs.delete(cb);
  }

  onTime(cb: (t: number, d: number) => void): Unsub {
    this.timeCbs.add(cb);
    return () => this.timeCbs.delete(cb);
  }

  /**
   * Lazily routes the element through Web Audio: element → analyser → destination.
   * A MediaElementSource can only be created once per element, so this is cached.
   */
  getAnalyser(): AnalyserNode | null {
    if (this.opts.analyser === false) return null;
    if (this.analyser) return this.analyser;
    if (this.sourceCreated) return null;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    try {
      const el = this.ensureEl();
      const ctx = this.ctx ?? new Ctor();
      this.ctx = ctx;
      this.sourceCreated = true;
      const src = ctx.createMediaElementSource(el);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;
      src.connect(analyser);
      analyser.connect(ctx.destination);
      this.analyser = analyser;
      if (ctx.state === 'suspended') ctx.resume().catch(() => undefined);
      return analyser;
    } catch {
      return null;
    }
  }

  /** Call from a user gesture (click/tap) to satisfy autoplay policies. */
  unlock(): void {
    try {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => undefined);
    } catch {
      /* ignore */
    }
  }

  /** Release resources (mainly for tests / hot reload). */
  dispose(): void {
    if (this.duckTimer) clearInterval(this.duckTimer);
    this.duckTimer = null;
    if (this.el) {
      this.el.pause();
      this.el.removeAttribute('src');
      try {
        this.el.load();
      } catch {
        /* ignore */
      }
    }
    this.endedCbs.clear();
    this.errorCbs.clear();
    this.timeCbs.clear();
    this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.analyser = null;
  }
}

function safe(fn: () => void): void {
  try {
    fn();
  } catch (e) {
    console.error(e);
  }
}
