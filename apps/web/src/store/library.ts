import { create } from 'zustand';
import type { TrackKey } from '@musikkduellen/shared';
import { DEMO_TRACKS, demoTrackUrl } from '../music/demoTracks';
import { checkAudioFile, decadeCategory, fileFingerprint, genreCategory, readTrackMetadata } from '../music/metadata';
import type { MusicSource, SourceKind } from '../music/sources';
import { relativePath, selectAudioFiles } from '../music/folderImport';
import { MAX_TRACKS } from '@musikkduellen/shared';
import { load, save } from '../lib/storage';
import { deezerAvailable, freshPreview, type DeezerTrack } from '../music/deezer';

export interface LibTrack {
  id: string;
  source: SourceKind;
  artist: string;
  title: string;
  artistAliases: string[];
  titleAliases: string[];
  /** Film the song is from (answer in Movies mode). */
  film?: string;
  filmAliases?: string[];
  categories: string[];
  year?: number;
  genre?: string;
  fileName?: string;
  durationSec?: number;
  /** Deezer source: track id, link to the song on Deezer, and the collection it was added from. */
  deezerId?: number;
  link?: string;
  collection?: string;
  /** Whether a playable file/URL exists on this device right now. */
  available: boolean;
  /** Metadata incomplete → needs the user's attention before playing. */
  needsReview: boolean;
}

interface ImportReport {
  added: number;
  updated: number;
  rejected: Array<{ name: string; reason: string }>;
  /** Non-audio / hidden files skipped during a folder import. */
  skipped: number;
  /** Files left out because the library reached its maximum size. */
  overLimit: number;
}

export interface ImportOptions {
  /** Folder import: silently skip files that are not audio instead of reporting them. */
  folder?: boolean;
}

interface LibraryStore {
  tracks: LibTrack[];
  importing: boolean;
  importProgress: { done: number; total: number } | null;
  lastImport: ImportReport | null;
  addDemo(): void;
  removeDemo(): void;
  importFiles(files: File[], opts?: ImportOptions): Promise<ImportReport>;
  updateTrack(id: string, patch: Partial<Pick<LibTrack, 'artist' | 'title' | 'artistAliases' | 'titleAliases' | 'categories' | 'film' | 'filmAliases'>>): void;
  removeTrack(id: string): void;
  /** Remove every local track imported from a folder (top-level folder name). */
  removeFolder(folder: string): void;
  /** Add songs found on Deezer as a named collection (also usable as a category). */
  addDeezerTracks(tracks: DeezerTrack[], collection: string): number;
  removeCollection(collection: string): void;
  clearLocal(): void;
}

const LIB_KEY = 'md.library';
const files = new Map<string, File>();
const urls = new Map<string, string>();

type Persisted = Omit<LibTrack, 'available'>;

function persist(tracks: LibTrack[]) {
  save(
    LIB_KEY,
    tracks.map(({ available: _a, ...t }) => t),
  );
}

function initial(): LibTrack[] {
  // Movies mode was removed: drop film data saved by earlier versions.
  return load<Persisted[]>(LIB_KEY, []).map(({ film: _f, filmAliases: _fa, ...t }) => ({
    ...t,
    categories: t.categories.filter((c) => c !== 'Film' || t.source !== 'demo'),
    available: t.source === 'demo' || (t.source === 'deezer' && deezerAvailable()),
  }));
}

function needsReview(t: Pick<LibTrack, 'artist' | 'title'>) {
  return !t.artist.trim() || !t.title.trim();
}

export const useLibrary = create<LibraryStore>((set, get) => ({
  tracks: initial(),
  importing: false,
  importProgress: null,
  lastImport: null,

  addDemo() {
    const existing = new Set(get().tracks.map((t) => t.id));
    const demo: LibTrack[] = DEMO_TRACKS.filter((d) => !existing.has(d.id)).map((d) => ({
      id: d.id,
      source: 'demo',
      artist: d.artist,
      title: d.title,
      artistAliases: [],
      titleAliases: [],
      categories: d.categories,
      durationSec: d.durationSec,
      available: true,
      needsReview: false,
    }));
    const tracks = [...get().tracks, ...demo];
    set({ tracks });
    persist(tracks);
  },

  removeDemo() {
    const tracks = get().tracks.filter((t) => t.source !== 'demo');
    set({ tracks });
    persist(tracks);
  },

  async importFiles(input, opts = {}) {
    const report: ImportReport = { added: 0, updated: 0, rejected: [], skipped: 0, overLimit: 0 };
    let list = input;
    if (opts.folder) {
      const sel = selectAudioFiles(input);
      list = sel.audio;
      report.skipped = sel.skipped;
    }
    set({ importing: true, importProgress: { done: 0, total: list.length } });
    const byId = new Map(get().tracks.map((t) => [t.id, t]));
    let done = 0;
    let lastPaint = 0;
    for (const file of list) {
      if (byId.size >= MAX_TRACKS && !byId.has(fileFingerprint(file))) {
        report.overLimit = list.length - done;
        break;
      }
      const check = checkAudioFile(file);
      if (!check.ok) {
        report.rejected.push({ name: relativePath(file), reason: check.reason });
      } else {
        const id = fileFingerprint(file);
        files.set(id, file);
        const old = urls.get(id);
        if (old) {
          URL.revokeObjectURL(old);
          urls.delete(id);
        }
        const prev = byId.get(id);
        if (prev) {
          // Re-selected file: keep the user's edited metadata, just make it playable again.
          byId.set(id, { ...prev, available: true });
          report.updated++;
        } else {
          let meta: Awaited<ReturnType<typeof readTrackMetadata>> = {};
          try {
            meta = await readTrackMetadata(file);
          } catch {
            meta = {};
          }
          const categories = [decadeCategory(meta.year), genreCategory(meta.genre)].filter((c): c is string => !!c);
          const t: LibTrack = {
            id,
            source: 'local',
            artist: meta.artist?.trim() ?? '',
            title: meta.title?.trim() ?? '',
            artistAliases: [],
            titleAliases: [],
            categories,
            year: meta.year,
            genre: meta.genre,
            fileName: relativePath(file),
            durationSec: meta.durationSec,
            available: true,
            needsReview: false,
          };
          t.needsReview = needsReview(t);
          byId.set(id, t);
          report.added++;
        }
      }
      done++;
      // Repaint progress at most ~10 times a second (folders can hold thousands of files).
      const now = Date.now();
      if (now - lastPaint > 100 || done === list.length) {
        lastPaint = now;
        set({ importProgress: { done, total: list.length } });
      }
    }
    const tracks = [...byId.values()];
    set({ tracks, importing: false, importProgress: null, lastImport: report });
    persist(tracks);
    return report;
  },

  updateTrack(id, patch) {
    const tracks = get().tracks.map((t) => {
      if (t.id !== id) return t;
      const next = { ...t, ...patch };
      next.needsReview = needsReview(next);
      return next;
    });
    set({ tracks });
    persist(tracks);
  },

  removeTrack(id) {
    files.delete(id);
    const tracks = get().tracks.filter((t) => t.id !== id);
    set({ tracks });
    persist(tracks);
  },

  addDeezerTracks(list, collection) {
    const name = `${collection.trim().slice(0, 40)} (Deezer)`;
    const byId = new Map(get().tracks.map((t) => [t.id, t]));
    let added = 0;
    for (const d of list) {
      if (byId.size >= MAX_TRACKS) break;
      const id = `deezer-${d.deezerId}`;
      const prev = byId.get(id);
      if (prev) {
        if (!prev.categories.includes(name)) byId.set(id, { ...prev, categories: [...prev.categories, name] });
        continue;
      }
      byId.set(id, {
        id,
        source: 'deezer',
        artist: d.artist,
        title: d.title,
        artistAliases: [],
        titleAliases: [],
        categories: [name],
        deezerId: d.deezerId,
        link: d.link,
        collection: name,
        available: true,
        needsReview: false,
      });
      added++;
    }
    const tracks = [...byId.values()];
    set({ tracks });
    persist(tracks);
    return added;
  },

  removeCollection(collection) {
    const tracks = get()
      .tracks.map((t) => (t.source === 'deezer' && t.categories.includes(collection) ? { ...t, categories: t.categories.filter((c) => c !== collection) } : t))
      .filter((t) => t.source !== 'deezer' || t.categories.length > 0);
    set({ tracks });
    persist(tracks);
  },

  removeFolder(folder) {
    const keep = get().tracks.filter((t) => t.source !== 'local' || folderOf(t) !== folder);
    for (const t of get().tracks) if (!keep.includes(t)) files.delete(t.id);
    set({ tracks: keep });
    persist(keep);
  },

  clearLocal() {
    files.clear();
    for (const u of urls.values()) URL.revokeObjectURL(u);
    urls.clear();
    const tracks = get().tracks.filter((t) => t.source !== 'local');
    set({ tracks });
    persist(tracks);
  },
}));

/** Tracks that can actually be played on this device and have complete metadata. */
export function playableTracks(tracks: LibTrack[]): LibTrack[] {
  return tracks.filter((t) => t.available && !t.needsReview);
}

/** Answer keys for the server (the server is authoritative for judging). */
export function toTrackKeys(tracks: LibTrack[]): TrackKey[] {
  return playableTracks(tracks).map((t) => ({
    id: t.id,
    artist: t.artist,
    title: t.title,
    artistAliases: t.artistAliases.filter(Boolean),
    titleAliases: t.titleAliases.filter(Boolean),
    categories: t.categories,
  }));
}

/** Top-level folder a local track came from ('' for files picked one by one). */
export function folderOf(t: Pick<LibTrack, 'fileName'>): string {
  const p = t.fileName ?? '';
  const i = p.indexOf('/');
  return i > 0 ? p.slice(0, i) : '';
}

/** Imported folders with track counts, for the library overview. */
export function folders(tracks: LibTrack[]): Array<{ name: string; count: number }> {
  const m = new Map<string, number>();
  for (const t of tracks) if (t.source === 'local') m.set(folderOf(t), (m.get(folderOf(t)) ?? 0) + 1);
  return [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name, 'nb'));
}

export function allCategories(tracks: LibTrack[]): Array<{ name: string; count: number }> {
  const counts = new Map<string, number>();
  for (const t of playableTracks(tracks)) for (const c of t.categories) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name, 'nb'));
}

export const demoSource: MusicSource = {
  kind: 'demo',
  label: 'Demomusikk (originalt generert)',
  resolveUrl: (id) => (DEMO_TRACKS.some((d) => d.id === id) ? demoTrackUrl(id) : null),
};

export const localSource: MusicSource = {
  kind: 'local',
  label: 'Egen musikksamling (filer på denne maskinen)',
  resolveUrl(id) {
    const cached = urls.get(id);
    if (cached) return cached;
    const f = files.get(id);
    if (!f) return null;
    const u = URL.createObjectURL(f);
    urls.set(id, u);
    return u;
  },
};

/** Deezer collections in the library with song counts. */
export function collections(tracks: LibTrack[]): Array<{ name: string; count: number }> {
  const m = new Map<string, number>();
  for (const t of tracks) if (t.source === 'deezer') for (const c of t.categories) if (c.endsWith('(Deezer)')) m.set(c, (m.get(c) ?? 0) + 1);
  return [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name, 'nb'));
}

/** Playable URL for a track; Deezer previews are fetched fresh because their links expire. */
export async function resolveTrackUrlAsync(id: string): Promise<{ url: string; stream: boolean } | null> {
  if (id.startsWith('deezer-')) {
    const n = Number(id.slice('deezer-'.length));
    if (!Number.isFinite(n) || !deezerAvailable()) return null;
    return { url: await freshPreview(n), stream: true };
  }
  const url = resolveTrackUrl(id);
  return url ? { url, stream: false } : null;
}

export function resolveTrackUrl(id: string): string | null {
  return demoSource.resolveUrl(id) ?? localSource.resolveUrl(id);
}
