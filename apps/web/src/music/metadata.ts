import { stripFileNameJunk } from '@musikkduellen/shared';
/**
 * Reading metadata from local audio files (ID3/Vorbis/MP4 tags via music-metadata),
 * with a file-name fallback, plus validation helpers for the import flow.
 */

export interface ReadMetadata {
  artist?: string;
  title?: string;
  year?: number;
  genre?: string;
  durationSec?: number;
  album?: string;
}

export const MAX_FILE_BYTES = 300 * 1024 * 1024;

export const AUDIO_EXTENSIONS = ['.mp3', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wav', '.flac', '.webm'] as const;

const EXT_MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg; codecs=opus',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.webm': 'audio/webm',
};

/** `accept` attribute value for <input type="file">. */
export const AUDIO_ACCEPT = ['audio/*', ...AUDIO_EXTENSIONS].join(',');

function extOf(name: string): string {
  const m = /\.[a-z0-9]{1,5}$/i.exec(name ?? '');
  return m ? m[0].toLowerCase() : '';
}

export function mimeForFile(file: { name: string; type?: string }): string {
  if (file.type && file.type.startsWith('audio/')) return file.type;
  return EXT_MIME[extOf(file.name)] ?? file.type ?? '';
}

function tidy(s: string | undefined | null): string | undefined {
  if (s == null) return undefined;
  const t = String(s).replace(/\s+/g, ' ').trim();
  return t ? t : undefined;
}

const NOISE_BRACKET =
  /\s*[([](?:[^)\]]*\b(?:remaster(?:ed)?|official|lyrics?|hq|hd|audio|video|explicit|clean|mono|stereo|bonus track)\b[^)\]]*)[)\]]/gi;

/**
 * Best-effort artist/title from a file name:
 *  "Artist - Title.mp3", "01 - Artist - Title.mp3", "01. Title.mp3",
 *  "Artist_-_Title.mp3", "Artist – Title (Remastered).flac".
 */
export function parseFileName(name: string): { artist?: string; title?: string } {
  let base = (name ?? '').replace(/^.*[\\/]/, '');
  base = base.replace(/\.[a-z0-9]{1,5}$/i, '');
  base = base.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  // Leading track number: "01 - ", "01. ", "1) ", "01 " (only zero-padded when followed by a bare space,
  // so titles like "99 Luftballons" survive).
  base = base.replace(/^\d{1,3}\s*(?:[-.)–—]|\s-)\s*/, '').replace(/^0\d\s+/, '');
  base = base.replace(NOISE_BRACKET, '').trim();
  if (!base) return {};

  const parts = base
    .split(/\s+[-–—]\s+|\s*[–—]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    const [artist, ...rest] = parts;
    return { artist: tidy(artist), title: tidy(stripFileNameJunk(rest.join(' - '))) };
  }
  return { title: tidy(stripFileNameJunk(parts[0] ?? base)) };
}

export async function readTrackMetadata(file: File): Promise<ReadMetadata> {
  const fromName = parseFileName(file.name);
  const out: ReadMetadata = {};
  try {
    const mm = await import('music-metadata');
    const meta = await mm.parseBlob(file, { duration: false, skipCovers: true });
    const c = meta.common;
    out.artist = tidy(c.artist) ?? tidy(c.albumartist) ?? tidy(c.artists?.[0]);
    out.title = tidy(c.title);
    out.album = tidy(c.album);
    if (typeof c.year === 'number' && c.year > 0) out.year = c.year;
    out.genre = tidy(c.genre?.[0]);
    const d = meta.format.duration;
    if (typeof d === 'number' && Number.isFinite(d) && d > 0) out.durationSec = Math.round(d * 10) / 10;
  } catch {
    /* unreadable tags – fall back to file name */
  }
  if (!out.artist && fromName.artist) out.artist = fromName.artist;
  if (!out.title && fromName.title) out.title = fromName.title;
  // Drop undefined keys for cleaner objects.
  for (const k of Object.keys(out) as Array<keyof ReadMetadata>) if (out[k] === undefined) delete out[k];
  return out;
}

/** FNV-1a 32-bit hash as 8 hex digits. */
export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Stable id for a local file: the same file re-selected later yields the same id. */
export function fileFingerprint(file: { name: string; size: number; lastModified: number }): string {
  return 'local-' + fnv1a(`${file.name}|${file.size}|${file.lastModified}`);
}

export function checkAudioFile(file: File): { ok: true; warning?: string } | { ok: false; reason: string } {
  const ext = extOf(file.name);
  const knownExt = (AUDIO_EXTENSIONS as readonly string[]).includes(ext);
  const type = (file.type ?? '').toLowerCase();
  const audioMime = type.startsWith('audio/');
  if (!knownExt && !audioMime) {
    return { ok: false, reason: `«${file.name}» ser ikke ut som en lydfil.` };
  }
  if (!file.size) return { ok: false, reason: `«${file.name}» er tom.` };
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, reason: `«${file.name}» er for stor (maks ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB).` };
  }
  // Browser support check is advisory only: canPlayType() is conservative, so we accept and let
  // playback report a real error later.
  if (typeof Audio !== 'undefined') {
    try {
      const probe = new Audio();
      const candidates = [type, EXT_MIME[ext]].filter((m): m is string => !!m && m.startsWith('audio/'));
      const answers = candidates.map((m) => probe.canPlayType(m));
      if (candidates.length && answers.every((a) => a === '')) {
        return { ok: true, warning: `Nettleseren din kan kanskje ikke spille av «${file.name}».` };
      }
    } catch {
      /* ignore */
    }
  }
  return { ok: true };
}

/** 1987 → '1980-tallet'. Only for 1900–2099. */
export function decadeCategory(year?: number): string | null {
  if (typeof year !== 'number' || !Number.isFinite(year)) return null;
  const y = Math.floor(year);
  if (y < 1900 || y > 2099) return null;
  return `${Math.floor(y / 10) * 10}-tallet`;
}

/** Map an existing tag genre to a category name (trimmed, first letter capitalised). No guessing. */
export function genreCategory(genre?: string): string | null {
  const g = tidy(genre);
  if (!g) return null;
  if (/^\(?\d+\)?$/.test(g)) return null; // unresolved numeric ID3 code
  if (g.length > 40) return null;
  return g.charAt(0).toLocaleUpperCase('nb-NO') + g.slice(1);
}

/**
 * Film name from a soundtrack album tag, e.g. "Titanic (Original Motion Picture Soundtrack)" → "Titanic",
 * "Music From The Motion Picture Top Gun" → "Top Gun". Returns undefined for ordinary albums.
 */
export function filmFromAlbum(album?: string): string | undefined {
  if (!album || !/soundtrack|motion picture|\bo\.?s\.?t\b|original score|music from|songs from|fra filmen|filmmusikk/i.test(album)) return undefined;
  const s = album
    .replace(/\s*[([{][^)\]}]*[)\]}]/g, ' ')
    .replace(/\b(original|motion picture|soundtrack|o\.?s\.?t\.?|score|music from( the)?|songs from( the)?|the movie|fra filmen|filmmusikk)\b/gi, ' ')
    .replace(/^[\s:–—-]+|[\s:–—-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s || undefined;
}
