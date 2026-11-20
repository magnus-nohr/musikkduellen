/**
 * Folder import: pick (or drop) a whole folder and collect every audio file in it and in
 * all of its subfolders. Non-audio files (cover art, playlists, text files) and hidden
 * system files (e.g. macOS "._song.mp3" or ".DS_Store") are skipped.
 */
import { AUDIO_EXTENSIONS } from './metadata';

/** Relative paths for files that came from a dropped folder (File has no writable path). */
const droppedPaths = new WeakMap<File, string>();

/** "Mappe/Undermappe/låt.mp3" when known, otherwise just the file name. */
export function relativePath(file: File): string {
  return droppedPaths.get(file) || (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
}

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i).toLowerCase() : '';
}

/** Playlists and cue sheets carry audio-ish MIME types (e.g. audio/x-mpegurl) but are not audio. */
const NOT_AUDIO_EXT = ['.m3u', '.m3u8', '.pls', '.cue', '.xspf', '.wpl', '.asx', '.log', '.nfo'];

/** True for files that look like playable audio and are not hidden/system files. */
export function isAudioCandidate(file: { name: string; type?: string; path?: string }): boolean {
  const path = file.path ?? file.name;
  if (path.split('/').some((seg) => seg.startsWith('.') || seg === '__MACOSX')) return false;
  const ext = extOf(file.name);
  if (NOT_AUDIO_EXT.includes(ext)) return false;
  if ((AUDIO_EXTENSIONS as readonly string[]).includes(ext)) return true;
  const type = (file.type ?? '').toLowerCase();
  return type.startsWith('audio/') && !/mpegurl|scpls|x-cue/.test(type);
}

/** Keep only audio files, sorted by folder path so the library lists them in folder order. */
export function selectAudioFiles(files: File[]): { audio: File[]; skipped: number } {
  const audio = files
    .filter((f) => isAudioCandidate({ name: f.name, type: f.type, path: relativePath(f) }))
    .sort((a, b) => relativePath(a).localeCompare(relativePath(b), 'nb', { numeric: true }));
  return { audio, skipped: files.length - audio.length };
}

// Minimal typings for the (widely supported) File and Directory Entries API.
interface FsEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
}
interface FsFileEntry extends FsEntry {
  file(ok: (f: File) => void, err: (e: unknown) => void): void;
}
interface FsDirEntry extends FsEntry {
  createReader(): { readEntries(ok: (entries: FsEntry[]) => void, err: (e: unknown) => void): void };
}

async function readAllEntries(dir: FsDirEntry): Promise<FsEntry[]> {
  const reader = dir.createReader();
  const out: FsEntry[] = [];
  // readEntries returns batches (Chrome: 100 at a time) until an empty batch.
  for (;;) {
    const batch = await new Promise<FsEntry[]>((ok, err) => reader.readEntries(ok, err));
    if (!batch.length) return out;
    out.push(...batch);
  }
}

async function walk(entry: FsEntry, files: File[], depth: number): Promise<void> {
  if (depth > 32) return; // guard against pathological nesting / symlink loops
  if (entry.isFile) {
    try {
      const f = await new Promise<File>((ok, err) => (entry as FsFileEntry).file(ok, err));
      droppedPaths.set(f, entry.fullPath.replace(/^\//, ''));
      files.push(f);
    } catch {
      /* unreadable file – skip */
    }
  } else if (entry.isDirectory) {
    for (const child of await readAllEntries(entry as FsDirEntry)) await walk(child, files, depth + 1);
  }
}

/** Collect files from a drag-and-drop, descending into dropped folders and all subfolders. */
export async function filesFromDrop(dt: DataTransfer): Promise<File[]> {
  const items = [...(dt.items ?? [])].filter((i) => i.kind === 'file');
  const entries = items
    .map((i) => (i.webkitGetAsEntry?.() ?? null) as unknown as FsEntry | null)
    .filter((e): e is FsEntry => e !== null);
  if (!entries.length) return [...(dt.files ?? [])];
  const files: File[] = [];
  for (const e of entries) await walk(e, files, 0);
  return files;
}
