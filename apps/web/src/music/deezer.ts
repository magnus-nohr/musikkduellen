/**
 * Deezer as a music source: 30-second previews of well-known songs from Deezer's open API
 * (no key needed). Musikkduellen is free and non-commercial; previews are credited «Lydklipp fra Deezer»
 * with a link to the song on Deezer.
 *
 * How the browser reaches the API:
 *  - full version (Node server, e.g. Render): through the server's /api/deezer proxy
 *  - plain static page (e.g. GitHub Pages): JSONP (Deezer's API sends no CORS headers)
 *  - claude.ai page: not possible (the page may not contact other sites) → feature hidden
 * Preview links expire after a while, so a fresh one is fetched right before each track plays.
 */
import { STANDALONE } from '../net/client';

export interface DeezerTrack {
  deezerId: number;
  artist: string;
  title: string;
  link: string;
  album?: string;
}

export interface DeezerPlaylist {
  id: number;
  title: string;
  nbTracks: number;
  picture?: string;
}

export interface DeezerArtist {
  id: number;
  name: string;
  nbFan: number;
  picture?: string;
}

/** Whether this build/view can reach Deezer at all. */
export function deezerAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  if (!STANDALONE) return true; // server proxy
  const inClaude = !!(window as unknown as { claude?: { use?: unknown } }).claude?.use;
  return !inClaude; // JSONP on an ordinary web page
}

let cbSeq = 0;
function jsonp<T>(url: string, timeoutMs = 12_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const name = `__mdDeezer${Date.now().toString(36)}${cbSeq++}`;
    const script = document.createElement('script');
    const w = window as unknown as Record<string, unknown>;
    const done = () => {
      clearTimeout(timer);
      delete w[name];
      script.remove();
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error('Deezer svarte ikke. Sjekk internettforbindelsen.'));
    }, timeoutMs);
    w[name] = (data: T) => {
      done();
      resolve(data);
    };
    script.onerror = () => {
      done();
      reject(new Error('Fikk ikke kontakt med Deezer.'));
    };
    script.src = `${url}${url.includes('?') ? '&' : '?'}output=jsonp&callback=${name}`;
    document.head.appendChild(script);
  });
}

/** GET a Deezer API path such as "search/playlist?q=80s". */
export async function dz<T = unknown>(pathAndQuery: string): Promise<T> {
  let data: unknown;
  if (!STANDALONE) {
    const res = await fetch(`/api/deezer/${pathAndQuery}`);
    if (!res.ok) throw new Error(res.status === 429 ? 'For mange søk på kort tid. Vent litt.' : 'Fikk ikke kontakt med Deezer.');
    data = await res.json();
  } else {
    data = await jsonp(`https://api.deezer.com/${pathAndQuery}`);
  }
  const err = (data as { error?: { message?: string } })?.error;
  if (err) throw new Error(`Deezer: ${err.message ?? 'ukjent feil'}`);
  return data as T;
}

interface RawTrack {
  id: number;
  title: string;
  title_short?: string;
  readable?: boolean;
  preview?: string;
  link?: string;
  artist?: { name?: string };
  album?: { title?: string };
}

/** Map API tracks to quiz tracks; drop those without a playable preview. */
export function mapTracks(raw: RawTrack[] | undefined): DeezerTrack[] {
  const seen = new Set<number>();
  const out: DeezerTrack[] = [];
  for (const t of raw ?? []) {
    if (!t || typeof t.id !== 'number' || seen.has(t.id)) continue;
    if (t.readable === false || !t.preview) continue;
    const artist = t.artist?.name?.trim();
    const title = (t.title_short || t.title || '').trim();
    if (!artist || !title) continue;
    seen.add(t.id);
    out.push({ deezerId: t.id, artist, title, link: t.link ?? `https://www.deezer.com/track/${t.id}`, album: t.album?.title });
  }
  return out;
}

const q = (s: string) => encodeURIComponent(s.trim());

export async function searchPlaylists(text: string): Promise<DeezerPlaylist[]> {
  const r = await dz<{ data?: Array<{ id: number; title: string; nb_tracks: number; picture_medium?: string }> }>(`search/playlist?q=${q(text)}&limit=12`);
  return (r.data ?? []).filter((p) => p.nb_tracks >= 10).map((p) => ({ id: p.id, title: p.title, nbTracks: p.nb_tracks, picture: p.picture_medium }));
}

export async function searchArtists(text: string): Promise<DeezerArtist[]> {
  const r = await dz<{ data?: Array<{ id: number; name: string; nb_fan: number; picture_medium?: string }> }>(`search/artist?q=${q(text)}&limit=8`);
  return (r.data ?? []).map((a) => ({ id: a.id, name: a.name, nbFan: a.nb_fan, picture: a.picture_medium }));
}

/**
 * Songs from a playlist. Big playlists are often grouped by artist, so up to three pages are read
 * from random places in the list for a varied quiz.
 */
export async function playlistTracks(id: number, nbTracks = 100, rng: () => number = Math.random): Promise<DeezerTrack[]> {
  const PAGE = 100;
  const offsets = new Set<number>([0]);
  if (nbTracks > PAGE) {
    const maxStart = nbTracks - PAGE;
    for (let i = 0; i < 6 && offsets.size < 3; i++) offsets.add(Math.round((rng() * maxStart) / 25) * 25);
  }
  const pages = await Promise.all([...offsets].map((o) => dz<{ data?: RawTrack[] }>(`playlist/${id}/tracks?limit=${PAGE}&index=${o}`)));
  return mapTracks(pages.flatMap((p) => p.data ?? []));
}

export async function artistTopTracks(id: number): Promise<DeezerTrack[]> {
  const r = await dz<{ data?: RawTrack[] }>(`artist/${id}/top?limit=30`);
  return mapTracks(r.data);
}

export async function chartTracks(): Promise<DeezerTrack[]> {
  const r = await dz<{ data?: RawTrack[] }>(`chart/0/tracks?limit=100`);
  return mapTracks(r.data);
}

/** Fresh, playable preview URL for one track (the links expire). */
export async function freshPreview(deezerId: number): Promise<string> {
  const t = await dz<RawTrack>(`track/${deezerId}`);
  if (!t.preview) throw new Error('Denne låten har ikke noe lydklipp hos Deezer.');
  return t.preview;
}

/** Ready-made themes – each is a playlist search; the user picks one of the results. */
export const DEEZER_THEMES = ['80-tallet', '90-tallet', '2000-tallet', 'Norske hits', 'Rock classics', 'Disco', 'Allsang', 'Filmmusikk'];
