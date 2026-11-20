import { describe, expect, it } from 'vitest';
import {
  MAX_FILE_BYTES,
  checkAudioFile,
  decadeCategory,
  fileFingerprint,
  fnv1a,
  genreCategory,
  parseFileName,
  readTrackMetadata,
} from './metadata';

function fakeFile(name: string, size: number, type = '', lastModified = 1700000000000): File {
  // Node 20+ has File; avoid allocating huge buffers by faking size.
  const f = new File([new Uint8Array(Math.min(size, 16))], name, { type, lastModified });
  if (size !== f.size) Object.defineProperty(f, 'size', { value: size });
  return f;
}

describe('parseFileName', () => {
  it('handles "Artist - Title.mp3"', () => {
    expect(parseFileName('David Bowie - Heroes.mp3')).toEqual({ artist: 'David Bowie', title: 'Heroes' });
  });
  it('handles a leading track number', () => {
    expect(parseFileName('01 - A-ha - Take On Me.mp3')).toEqual({ artist: 'A-ha', title: 'Take On Me' });
    expect(parseFileName('07. Heroes.mp3')).toEqual({ title: 'Heroes' });
    expect(parseFileName('03 Kaizers Orchestra - Kontroll på kontinentet.ogg')).toEqual({
      artist: 'Kaizers Orchestra',
      title: 'Kontroll på kontinentet',
    });
  });
  it('keeps numbers that are part of the title', () => {
    expect(parseFileName('Nena - 99 Luftballons.mp3')).toEqual({ artist: 'Nena', title: '99 Luftballons' });
    expect(parseFileName('99 Luftballons.mp3')).toEqual({ title: '99 Luftballons' });
  });
  it('handles underscores, en dashes and remaster noise', () => {
    expect(parseFileName('The_Beatles_-_Let_It_Be.mp3')).toEqual({ artist: 'The Beatles', title: 'Let It Be' });
    expect(parseFileName('Queen – Bohemian Rhapsody (Remastered 2011).flac')).toEqual({
      artist: 'Queen',
      title: 'Bohemian Rhapsody',
    });
    expect(parseFileName('/music/Röyksopp – Eple [Official Video].m4a')).toEqual({ artist: 'Röyksopp', title: 'Eple' });
  });
  it('keeps extra dashes in the title', () => {
    expect(parseFileName('Artist - Title - Live.mp3')).toEqual({ artist: 'Artist', title: 'Title - Live' });
  });
  it('returns empty object for empty names', () => {
    expect(parseFileName('.mp3')).toEqual({});
  });
});

describe('fileFingerprint', () => {
  it('is stable and distinct', () => {
    const a = fileFingerprint({ name: 'a.mp3', size: 10, lastModified: 1 });
    expect(a).toMatch(/^local-[0-9a-f]{8}$/);
    expect(fileFingerprint({ name: 'a.mp3', size: 10, lastModified: 1 })).toBe(a);
    expect(fileFingerprint({ name: 'a.mp3', size: 11, lastModified: 1 })).not.toBe(a);
  });
  it('matches FNV-1a reference value', () => {
    expect(fnv1a('')).toBe('811c9dc5');
    expect(fnv1a('a')).toBe('e40c292c');
    expect(fileFingerprint({ name: 'a', size: 0, lastModified: 0 })).toBe('local-' + fnv1a('a|0|0'));
  });
});

describe('checkAudioFile', () => {
  it('accepts known extensions without MIME and audio MIME', () => {
    expect(checkAudioFile(fakeFile('x.flac', 1000)).ok).toBe(true);
    expect(checkAudioFile(fakeFile('x.bin', 1000, 'audio/mpeg')).ok).toBe(true);
  });
  it('rejects non-audio, empty and too large files with Norwegian reasons', () => {
    const r1 = checkAudioFile(fakeFile('x.pdf', 1000, 'application/pdf'));
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.reason).toContain('lydfil');
    const r2 = checkAudioFile(fakeFile('x.mp3', 0));
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.reason).toContain('tom');
    const r3 = checkAudioFile(fakeFile('x.mp3', MAX_FILE_BYTES + 1));
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.reason).toContain('for stor');
  });
});

describe('categories', () => {
  it('maps decades', () => {
    expect(decadeCategory(1987)).toBe('1980-tallet');
    expect(decadeCategory(2000)).toBe('2000-tallet');
    expect(decadeCategory(1899)).toBeNull();
    expect(decadeCategory(2100)).toBeNull();
    expect(decadeCategory(undefined)).toBeNull();
  });
  it('maps genre as-is (no guessing)', () => {
    expect(genreCategory('  rock ')).toBe('Rock');
    expect(genreCategory('R&B')).toBe('R&B');
    expect(genreCategory('')).toBeNull();
    expect(genreCategory(undefined)).toBeNull();
    expect(genreCategory('(17)')).toBeNull();
  });
});

describe('readTrackMetadata', () => {
  it('falls back to file name for unparseable data', async () => {
    const f = fakeFile('Fjordsynth - Nordlys.mp3', 16, 'audio/mpeg');
    const meta = await readTrackMetadata(f);
    expect(meta.artist).toBe('Fjordsynth');
    expect(meta.title).toBe('Nordlys');
  });
});
