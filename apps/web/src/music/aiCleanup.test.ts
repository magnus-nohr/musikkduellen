import { describe, expect, it } from 'vitest';
import { buildPrompt, sanitize } from './aiCleanup';

const asked = [
  { id: 'a', fileName: '07 - toto - africa (official video) 320kbps.mp3', artist: 'toto', title: 'africa (official video) 320kbps' },
  { id: 'b', fileName: 'celine.mp3', artist: '', title: 'my heart will go on' },
];

describe('AI metadata cleanup', () => {
  it('prompt contains every item and asks for JSON only', () => {
    const p = buildPrompt(asked);
    expect(p).toContain('"id":"a"');
    expect(p).toContain('"id":"b"');
    expect(p).toMatch(/ONLY a JSON array/);
  });

  it('keeps only well-formed suggestions for ids that were asked about', () => {
    const out = sanitize(
      [
        { id: 'a', artist: 'Toto', title: 'Africa', confidence: 'high' },
        { id: 'b', artist: 'Céline Dion', title: 'My Heart Will Go On', confidence: 'high' },
        { id: 'zzz', artist: 'X', title: 'Y', confidence: 'high' },
        { id: 'a', artist: '', title: 'no artist' },
        'garbage',
      ],
      asked,
    );
    expect(out).toEqual([
      { id: 'a', artist: 'Toto', title: 'Africa', confidence: 'high' },
      { id: 'b', artist: 'Céline Dion', title: 'My Heart Will Go On', confidence: 'high' },
    ]);
    expect(sanitize({ not: 'an array' }, asked)).toEqual([]);
  });

  it('unknown confidence becomes low', () => {
    expect(sanitize([{ id: 'a', artist: 'Toto', title: 'Africa', confidence: 'sure!' }], asked)[0]?.confidence).toBe('low');
  });
});
