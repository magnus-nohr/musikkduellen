/**
 * Music source adapters. The game engine only knows opaque track ids; a source turns an id
 * into something playable on the host device. New providers (a rights-cleared server library,
 * or an external provider that explicitly permits quiz use) implement the same interface.
 *
 * NOTE on Spotify: Spotify's Developer Terms currently prohibit using the platform for games
 * and trivia/quiz ("name that tune"). Musikkduellen therefore ships NO Spotify adapter.
 * A `MusicSource` implementation could be added only if Spotify grants explicit permission.
 */
export type SourceKind = 'demo' | 'local' | 'server' | 'deezer';

export interface MusicSource {
  readonly kind: SourceKind;
  /** Human-readable Norwegian label for settings UI. */
  readonly label: string;
  /** Returns a URL the HTML audio element can play, or null if the track is not available on this device. */
  resolveUrl(trackId: string): string | null;
}
