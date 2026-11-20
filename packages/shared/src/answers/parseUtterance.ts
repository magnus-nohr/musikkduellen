/**
 * Parse a spoken (or typed free-text) answer into artist and title.
 * Handles common Norwegian (bokmål) phrasings and some English ones, e.g.
 *   "Artisten er David Bowie, og låten heter Heroes"
 *   "Låten heter Heroes og artisten er David Bowie"
 *   "Heroes av David Bowie" / "Heroes med David Bowie" / "Heroes by David Bowie"
 *   "David Bowie, Heroes" / "David Bowie – Heroes"
 * The result is a best-effort interpretation; the UI always lets the player correct it.
 */

export interface ParsedAnswer {
  artist: string;
  title: string;
  /** How confident the parser is in the split. 'none' = could not split; whole text kept in `unparsed`. */
  confidence: 'high' | 'medium' | 'low' | 'none';
  unparsed: string;
}

const ARTIST_KW = '(?:artist(?:en)?|gruppa|gruppen|bandet|band(?:et)?|the artist(?: is)?|artist is|sanger(?:en)?|det er)';
const TITLE_KW = '(?:l[åa]t(?:en|a)?|sang(?:en|a)?|tittel(?:en)?|titelen|the song(?: is)?|song(?: is)?|title(?: is)?)';
const VERB = '(?:\\s+(?:er|heter|het|is|was|called))?';
const SEP = '(?:\\s*[,.;]?\\s*(?:og|and|mens|,)\\s+|\\s*[,.;]\\s*)';

function clean(s: string | undefined): string {
  return (s ?? '')
    .replace(/^[\s,.;:–—-]+|[\s,.;:!?–—-]+$/g, '')
    .replace(/^(?:er|heter|is|called)\s+/i, '')
    .replace(/\s+(?:tror jeg|tror eg|i think|kanskje)$/i, '')
    .trim();
}

function stripFillers(s: string): string {
  return s
    .replace(/^\s*(?:eh+m*|øh+m*|hm+|ja|jo|ok(?:ei)?|altså|nå|jeg tror|eg trur|jeg tipper|i think|it'?s|det er nok|svaret er)[\s,]+/gi, '')
    .replace(/^\s*(?:eh+m*|øh+m*|hm+)[\s,]+/gi, '')
    .trim();
}

export function parseUtterance(input: string): ParsedAnswer {
  const raw = (input ?? '').replace(/\s+/g, ' ').trim();
  const text = stripFillers(raw);
  if (!text) return { artist: '', title: '', confidence: 'none', unparsed: '' };

  // 1) Both keywords present – artist first
  let m = text.match(new RegExp(`${ARTIST_KW}${VERB}\\s+(.+?)${SEP}(?:${TITLE_KW})${VERB}\\s+(.+)$`, 'i'));
  if (m) return { artist: clean(m[1]), title: clean(m[2]), confidence: 'high', unparsed: '' };

  // 2) Both keywords present – title first
  m = text.match(new RegExp(`${TITLE_KW}${VERB}\\s+(.+?)${SEP}(?:${ARTIST_KW})${VERB}\\s+(.+)$`, 'i'));
  if (m) return { artist: clean(m[2]), title: clean(m[1]), confidence: 'high', unparsed: '' };

  // 3) Only one keyword
  m = text.match(new RegExp(`^${ARTIST_KW}${VERB}\\s+(.+)$`, 'i'));
  if (m) return { artist: clean(m[1]), title: '', confidence: 'high', unparsed: '' };
  m = text.match(new RegExp(`^${TITLE_KW}${VERB}\\s+(.+)$`, 'i'));
  if (m) return { artist: '', title: clean(m[1]), confidence: 'high', unparsed: '' };

  // 4) "<title> av/med/by <artist>"
  m = text.match(/^(.+?)\s+(?:av|med|by|fra)\s+(.+)$/i);
  if (m) return { artist: clean(m[2]), title: clean(m[1]), confidence: 'medium', unparsed: '' };

  // 5) "<artist> - <title>" / "<artist>, <title>"
  m = text.match(/^(.+?)\s*(?:[–—-]|,|:)\s*(.+)$/);
  if (m) return { artist: clean(m[1]), title: clean(m[2]), confidence: 'low', unparsed: '' };

  return { artist: '', title: '', confidence: 'none', unparsed: text };
}
