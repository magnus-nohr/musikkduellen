import type { TrackKey } from '../types.js';

export type Rng = () => number;

/** Tracks matching the selected categories (empty selection = all tracks). */
export function filterByCategories<T extends Pick<TrackKey, 'categories'>>(tracks: T[], categories: string[]): T[] {
  if (!categories.length) return tracks;
  const wanted = new Set(categories.map((c) => c.toLowerCase()));
  return tracks.filter((t) => (t.categories ?? []).some((c) => wanted.has(c.toLowerCase())));
}

export interface PickResult {
  trackId: string | null;
  /** True when every track in the pool has been played and repeats had to be allowed. */
  exhausted: boolean;
}

/** Choose a random track that has not been played in this match. Falls back to repeats only when the pool is exhausted. */
export function pickNextTrack(poolIds: string[], playedIds: string[], rng: Rng = Math.random): PickResult {
  if (poolIds.length === 0) return { trackId: null, exhausted: true };
  const played = new Set(playedIds);
  const unplayed = poolIds.filter((id) => !played.has(id));
  if (unplayed.length > 0) {
    return { trackId: unplayed[Math.floor(rng() * unplayed.length)] ?? unplayed[0]!, exhausted: false };
  }
  // Exhausted: avoid repeating the most recently played track when possible.
  const last = playedIds[playedIds.length - 1];
  const candidates = poolIds.length > 1 ? poolIds.filter((id) => id !== last) : poolIds;
  return { trackId: candidates[Math.floor(rng() * candidates.length)] ?? candidates[0]!, exhausted: true };
}
