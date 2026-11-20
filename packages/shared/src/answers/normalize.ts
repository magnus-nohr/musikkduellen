/**
 * Deterministic, rule-based normalisation of artist names and titles.
 * Designed to be tolerant of casing, punctuation, whitespace, "The"-prefixes,
 * featuring credits and remaster/version suffixes – without being so loose that
 * different songs or artists collapse into each other.
 */

const LEADING_ARTICLES = ['the ', 'de ', 'den ', 'det '];

/** Lowercase, strip diacritics (but keep æ/ø/å semantics via mapping), unify symbols, remove punctuation. */
export function basicNormalize(input: string): string {
  let s = (input ?? '').toLowerCase().trim();
  // Unify common symbols before stripping punctuation
  s = s
    .replace(/&/g, ' and ')
    .replace(/\+/g, ' and ')
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”«»]/g, '"');
  // Norwegian/Nordic letters: map to stable ascii-ish forms so "Aa"/"Å" and speech output agree.
  s = s.replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'aa').replace(/ä/g, 'ae').replace(/ö/g, 'o');
  // Remove remaining diacritics
  s = s.normalize('NFKD').replace(/[̀-ͯ]/g, '');
  // Apostrophes vanish ("don't" -> "dont"), other punctuation becomes space
  s = s.replace(/'/g, '');
  s = s.replace(/[^a-z0-9\s]/g, ' ');
  // Norwegian "og" and English "and" are treated alike
  s = s.replace(/\bog\b/g, 'and');
  return s.replace(/\s+/g, ' ').trim();
}

function stripLeadingArticle(s: string): string {
  for (const a of LEADING_ARTICLES) {
    if (s.startsWith(a) && s.length > a.length + 1) return s.slice(a.length);
  }
  return s;
}

/** Remove "(feat. X)", "[Remastered 2011]", " - Radio Edit", etc. */
export function stripTitleNoise(raw: string): string {
  let s = raw ?? '';
  s = s.replace(/\s*[([{][^)\]}]*[)\]}]\s*/g, ' ');
  s = s.replace(/\s+[-–—]\s+.*(remaster|version|edit|mix|live|mono|stereo|demo|single|radio|bonus|acoustic|instrumental).*$/i, '');
  s = s.replace(/\s+(feat\.?|ft\.?|featuring)\s+.*$/i, '');
  return s.trim();
}

/**
 * Junk that MP3 file names and tags often carry but that is not part of the song title:
 * "Official Video", "Lyrics", "HD", "320kbps", "Remastered 2011", site names, track numbers …
 */
const TRAILING_JUNK =
  /(\s*[-–—|:]?\s*(official|offisiell|music|musikk|lyric|lyrics|video|audio|visualizer|hd|hq|4k|1080p|720p|full|album|single|radio|edit|version|versjon|remaster(ed)?|remastered\s+\d{4}|\d{4}\s+remaster(ed)?|mono|stereo|explicit|clean|original|mix|extended|\d{2,3}\s?kbps|mp3|flac|www\.\S+|\S+\.(com|net|org|no|ru)))+\s*$/i;

export function stripFileNameJunk(raw: string): string {
  let s = (raw ?? '').replace(/_/g, ' ');
  s = s.replace(/^\s*\d{1,3}\s*[-.)]\s*/, ''); // leading track number "01 - " / "07. "
  let prev = '';
  while (prev !== s) {
    prev = s;
    s = s.replace(TRAILING_JUNK, '').trim();
  }
  return s || (raw ?? '').trim();
}

export function stripArtistNoise(raw: string): string {
  let s = raw ?? '';
  s = s.replace(/\s*[([{][^)\]}]*[)\]}]\s*/g, ' ');
  s = s.replace(/\s+(feat\.?|ft\.?|featuring|with)\s+.*$/i, '');
  return s.trim();
}

export function normalizeArtist(raw: string): string {
  return stripLeadingArticle(basicNormalize(stripArtistNoise(raw)));
}

export function normalizeTitle(raw: string): string {
  return stripLeadingArticle(basicNormalize(stripFileNameJunk(stripTitleNoise(raw))));
}

/** Film names: also drop soundtrack labels like "(Original Motion Picture Soundtrack)" or "- OST". */
export function normalizeFilm(raw: string): string {
  const s = (raw ?? '')
    .replace(/\s*[([{][^)\]}]*(soundtrack|motion picture|ost|score|filmmusikk|fra filmen|from the)[^)\]}]*[)\]}]/gi, ' ')
    .replace(/\s*[-–—:]\s*(original\s+)?(motion picture\s+)?(soundtrack|ost|score)\s*$/i, ' ')
    .replace(/\b(original\s+)?(motion picture\s+)?soundtrack\b/gi, ' ');
  return normalizeTitle(s);
}

/** Space-insensitive form, e.g. "u 2" -> "u2", "ac dc" -> "acdc". */
export function compact(s: string): string {
  return s.replace(/\s+/g, '');
}

export function tokens(s: string): string[] {
  return s.split(' ').filter(Boolean);
}
