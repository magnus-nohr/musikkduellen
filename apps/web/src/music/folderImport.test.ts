import { describe, expect, it } from 'vitest';
import { isAudioCandidate, selectAudioFiles } from './folderImport';

function file(path: string, type = ''): File {
  const name = path.split('/').pop()!;
  const f = new File([new Uint8Array([1, 2, 3])], name, { type });
  Object.defineProperty(f, 'webkitRelativePath', { value: path });
  return f;
}

describe('folder import', () => {
  it('accepts audio by extension or MIME type', () => {
    expect(isAudioCandidate({ name: 'Låt.MP3' })).toBe(true);
    expect(isAudioCandidate({ name: 'song.flac' })).toBe(true);
    expect(isAudioCandidate({ name: 'unknown', type: 'audio/mpeg' })).toBe(true);
    expect(isAudioCandidate({ name: 'cover.jpg', type: 'image/jpeg' })).toBe(false);
    expect(isAudioCandidate({ name: 'playlist.m3u' })).toBe(false);
    expect(isAudioCandidate({ name: 'playlist.m3u', type: 'audio/x-mpegurl' })).toBe(false);
    expect(isAudioCandidate({ name: 'radio', type: 'audio/x-scpls' })).toBe(false);
  });

  it('skips hidden and macOS system files', () => {
    expect(isAudioCandidate({ name: '._song.mp3' })).toBe(false);
    expect(isAudioCandidate({ name: 'song.mp3', path: 'Musikk/__MACOSX/song.mp3' })).toBe(false);
    expect(isAudioCandidate({ name: 'song.mp3', path: 'Musikk/.Trash/song.mp3' })).toBe(false);
  });

  it('collects audio from the chosen folder and all subfolders, sorted by path', () => {
    const files = [
      file('Musikk/80-tallet/Rock/b.mp3', 'audio/mpeg'),
      file('Musikk/cover.jpg', 'image/jpeg'),
      file('Musikk/a.mp3', 'audio/mpeg'),
      file('Musikk/80-tallet/Rock/Live/c.m4a'),
      file('Musikk/80-tallet/notes.txt', 'text/plain'),
      file('Musikk/80-tallet/._b.mp3'),
      file('Musikk/90-tallet/track 10.mp3'),
      file('Musikk/90-tallet/track 2.mp3'),
    ];
    const { audio, skipped } = selectAudioFiles(files);
    expect(audio.map((f) => (f as File & { webkitRelativePath: string }).webkitRelativePath)).toEqual([
      'Musikk/80-tallet/Rock/b.mp3',
      'Musikk/80-tallet/Rock/Live/c.m4a',
      'Musikk/90-tallet/track 2.mp3',
      'Musikk/90-tallet/track 10.mp3',
      'Musikk/a.mp3',
    ]);
    expect(skipped).toBe(3);
  });
});
