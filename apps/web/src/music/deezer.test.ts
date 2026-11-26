import { describe, expect, it } from 'vitest';
import { mapTracks } from './deezer';

describe('Deezer track mapping', () => {
  it('uses the short title and artist name, and drops tracks without a playable preview', () => {
    const out = mapTracks([
      { id: 1, title: 'Take On Me (2015 Remaster)', title_short: 'Take On Me', preview: 'https://x/1.mp3', artist: { name: 'a-ha' }, link: 'https://www.deezer.com/track/1' },
      { id: 2, title: 'No preview', preview: '', artist: { name: 'X' } },
      { id: 3, title: 'Blocked', preview: 'https://x/3.mp3', readable: false, artist: { name: 'Y' } },
      { id: 1, title: 'Duplicate', preview: 'https://x/1.mp3', artist: { name: 'a-ha' } },
      { id: 4, title: 'Hello', preview: 'https://x/4.mp3', artist: { name: 'Adele' } },
    ]);
    expect(out).toEqual([
      { deezerId: 1, artist: 'a-ha', title: 'Take On Me', link: 'https://www.deezer.com/track/1', album: undefined },
      { deezerId: 4, artist: 'Adele', title: 'Hello', link: 'https://www.deezer.com/track/4', album: undefined },
    ]);
  });
});
