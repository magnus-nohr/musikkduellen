/**
 * «Kvalitetssikre med Claude»: asks Claude (through the claude.ai page's `sample` capability, on the
 * viewer's own account) for the canonical artist, title and – for soundtrack songs – the film, based on
 * messy MP3 file names and tags. Results are SUGGESTIONS: nothing changes until the user accepts them.
 * Only available in the published single-screen page; elsewhere `getSampler()` resolves null.
 */

export interface CleanupItem {
  id: string;
  fileName?: string;
  artist: string;
  title: string;
  album?: string;
  film?: string;
}

export interface CleanupSuggestion {
  id: string;
  artist: string;
  title: string;
  film: string | null;
  confidence: 'high' | 'medium' | 'low';
}

interface SampleFn {
  json<T>(input: string, opts?: { modelTier?: string; signal?: AbortSignal; cache?: boolean }): Promise<T>;
}

let samplerPromise: Promise<SampleFn | null> | null = null;

export function getSampler(): Promise<SampleFn | null> {
  if (!samplerPromise) {
    const claude = typeof window !== 'undefined' ? (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude : undefined;
    samplerPromise = claude?.use ? claude.use('sample').then((s) => (s as SampleFn | null) ?? null).catch(() => null) : Promise.resolve(null);
  }
  return samplerPromise;
}

export const BATCH_SIZE = 30;

export function buildPrompt(items: CleanupItem[]): string {
  const rows = items.map((t) => ({ id: t.id, file: t.fileName ?? '', artist: t.artist, title: t.title, album: t.album ?? '', film: t.film ?? '' }));
  return `You are cleaning up the metadata of a personal MP3 library used for a music quiz.
For each item you get the file name and the current artist/title tags. They are often polluted with track numbers,
"Official Video", bitrates, website names, remaster notes, featured artists, or have artist and title swapped.

Using your knowledge of real released recordings (as listed in MusicBrainz/Discogs), return the canonical artist and song title.
Rules:
- Keep the official spelling and language of the release (Norwegian titles stay Norwegian).
- Remove junk. Drop "feat." credits from the artist unless they are the main credit.
- If you do not recognise the song, keep the current values with only obvious junk removed, and set confidence "low". Never invent a song.
- "film": the commonly known name of the film ONLY if this recording is well known from that film's soundtrack; otherwise null.
- Reply with ONLY a JSON array with one object per item, in the same order:
  {"id": string, "artist": string, "title": string, "film": string | null, "confidence": "high" | "medium" | "low"}

Items:
${JSON.stringify(rows)}`;
}

/** Keep only well-formed suggestions for ids we asked about. */
export function sanitize(raw: unknown, asked: CleanupItem[]): CleanupSuggestion[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set(asked.map((a) => a.id));
  const out: CleanupSuggestion[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    if (typeof o.id !== 'string' || !ids.has(o.id)) continue;
    const artist = typeof o.artist === 'string' ? o.artist.trim().slice(0, 200) : '';
    const title = typeof o.title === 'string' ? o.title.trim().slice(0, 200) : '';
    if (!artist || !title) continue;
    const film = typeof o.film === 'string' && o.film.trim() ? o.film.trim().slice(0, 200) : null;
    const confidence = o.confidence === 'high' || o.confidence === 'medium' ? o.confidence : 'low';
    out.push({ id: o.id, artist, title, film, confidence });
  }
  return out;
}

export async function suggestCleanup(
  items: CleanupItem[],
  opts: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {},
): Promise<CleanupSuggestion[]> {
  const sample = await getSampler();
  if (!sample) throw Object.assign(new Error('Claude er ikke tilgjengelig her.'), { code: 'unavailable' });
  const out: CleanupSuggestion[] = [];
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    if (opts.signal?.aborted) break;
    const batch = items.slice(i, i + BATCH_SIZE);
    const raw = await sample.json<unknown>(buildPrompt(batch), { modelTier: 'default', signal: opts.signal });
    out.push(...sanitize(raw, batch));
    opts.onProgress?.(Math.min(i + BATCH_SIZE, items.length), items.length);
  }
  return out;
}

/** Norwegian text for a failed call. */
export function cleanupErrorText(code: string | undefined): string {
  switch (code) {
    case 'not_granted':
      return 'Du sa nei til å bruke Claude her. Det kan endres i sidens tillatelsesmeny.';
    case 'rate_limited':
      return 'Claude er opptatt eller du har nådd en bruksgrense. Prøv igjen litt senere.';
    case 'cancelled':
      return 'Stoppet.';
    case 'invalid_json':
      return 'Svaret fra Claude kunne ikke leses. Prøv igjen, gjerne med færre låter.';
    default:
      return 'Noe gikk galt i kontakten med Claude. Prøv igjen.';
  }
}
