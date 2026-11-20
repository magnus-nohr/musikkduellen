import { describe, expect, it } from 'vitest';
import { judgeGuess, judgeGuessDetailed, judgePart } from './matcher.js';
import { normalizeArtist, normalizeTitle } from './normalize.js';
import { parseUtterance } from './parseUtterance.js';
import { confusableNames, detectName } from './nameDetect.js';
import type { Player, TrackKey } from '../types.js';

const key = (artist: string, title: string, extra: Partial<TrackKey> = {}): TrackKey => ({ id: 't', artist, title, ...extra });

describe('normalisation', () => {
  it('handles case, punctuation, whitespace and "The"', () => {
    expect(normalizeArtist('  The   Beatles! ')).toBe('beatles');
    expect(normalizeArtist('beatles')).toBe('beatles');
    expect(normalizeTitle("Don't Stop Me Now")).toBe('dont stop me now');
    expect(normalizeTitle('Hey Jude - Remastered 2015')).toBe('hey jude');
    expect(normalizeTitle('Bad Romance (Radio Edit)')).toBe('bad romance');
    expect(normalizeArtist('Simon & Garfunkel')).toBe(normalizeArtist('Simon and Garfunkel'));
    expect(normalizeArtist('Simon og Garfunkel')).toBe(normalizeArtist('Simon & Garfunkel'));
    expect(normalizeArtist('Åge Aleksandersen')).toBe(normalizeArtist('åge aleksandersen'));
  });
});

describe('judgePart', () => {
  it('accepts Beatles for The Beatles', () => {
    expect(judgePart('Beatles', key('The Beatles', 'Help!'), 'artist').verdict).toBe('correct');
  });
  it('accepts punctuation / casing differences in titles', () => {
    expect(judgePart('help', key('The Beatles', 'Help!'), 'title').verdict).toBe('correct');
    expect(judgePart('dont stop me now', key('Queen', "Don't Stop Me Now"), 'title').verdict).toBe('correct');
  });
  it('accepts aliases', () => {
    const k = key('Prince', 'Purple Rain', { artistAliases: ['Prince and the Revolution'] });
    expect(judgePart('Prince & The Revolution', k, 'artist').verdict).toBe('correct');
  });
  it('accepts space-insensitive and single typo on longer names', () => {
    expect(judgePart('AC DC', key('AC/DC', 'Thunderstruck'), 'artist').verdict).toBe('correct');
    expect(judgePart('Metalica', key('Metallica', 'One'), 'artist').verdict).toBe('correct');
  });
  it('does not confuse numbers or short different names', () => {
    expect(judgePart('U3', key('U2', 'One'), 'artist').verdict).toBe('incorrect');
    expect(judgePart('Two', key('U2', 'One'), 'title').verdict).toBe('incorrect');
    expect(judgePart('Abba', key('Aha', 'Take On Me'), 'artist').verdict).toBe('incorrect');
    expect(judgePart('Coldplay', key('U2', 'One'), 'artist').verdict).toBe('incorrect');
    expect(judgePart('Heroes', key('David Bowie', 'Heroin'), 'title').verdict).not.toBe('correct');
  });
  it('surname only: correct when lenient (default), uncertain when normal', () => {
    expect(judgePart('Bowie', key('David Bowie', 'Heroes'), 'artist').verdict).toBe('correct');
    expect(judgePart('Bowie', key('David Bowie', 'Heroes'), 'artist', { tolerance: 'normal' }).verdict).toBe('uncertain');
  });
  it('empty guess is empty', () => {
    expect(judgePart('   ', key('U2', 'One'), 'artist').verdict).toBe('empty');
  });
  it('a-ha with or without hyphen', () => {
    expect(judgePart('aha', key('a-ha', 'Take On Me'), 'artist').verdict).toBe('correct');
    expect(judgePart('A ha', key('a-ha', 'Take On Me'), 'artist').verdict).toBe('correct');
  });
});

describe('judgeGuess uses the answer key to sort out what was said', () => {
  it('finds artist and title anywhere in the spoken sentence when parsing failed', () => {
    const v = judgeGuess({ artist: '', title: '', transcript: 'jeg tror det er david bowie heroes' }, key('David Bowie', 'Heroes'), ['artist', 'title']);
    expect(v).toEqual({ artist: 'correct', title: 'correct' });
  });
  it('does not match sub-words', () => {
    const v = judgeGuess({ artist: '', title: '', transcript: 'someone like you' }, key('U2', 'One'), ['title']);
    expect(v.title).not.toBe('correct');
  });
  it('order does not matter: artist said last or put in the title field', () => {
    expect(judgeGuess({ artist: 'One', title: 'U2' }, key('U2', 'One'), ['artist', 'title'])).toEqual({ artist: 'correct', title: 'correct' });
    expect(judgeGuess({ artist: '', title: '', transcript: 'Heroes med David Bowie' }, key('David Bowie', 'Heroes'), ['artist', 'title'])).toEqual({
      artist: 'correct',
      title: 'correct',
    });
    const d = judgeGuessDetailed({ artist: 'Bohemian Rhapsody', title: 'Queen' }, key('Queen', 'Bohemian Rhapsody'), ['artist', 'title']);
    expect(d.interpreted).toEqual({ artist: 'Queen', title: 'Bohemian Rhapsody' });
    const spoken = judgeGuessDetailed({ artist: '', title: '', transcript: 'Sommer på Hvaler, Bølgeblikk!' }, key('Bølgeblikk', 'Sommer på Hvaler'), ['artist', 'title']);
    expect(spoken.interpreted).toEqual({ artist: 'Bølgeblikk', title: 'Sommer på Hvaler' });
  });
  it('accepts roughly 70–80 % correct answers (lenient)', () => {
    const k = (a: string, t: string) => key(a, t);
    expect(judgePart('Bohemian Rapsody', k('Queen', 'Bohemian Rhapsody'), 'title').verdict).toBe('correct');
    expect(judgePart('Metalika', k('Metallica', 'One'), 'artist').verdict).toBe('correct');
    expect(judgePart('Rolling Stone', k('The Rolling Stones', 'Angie'), 'artist').verdict).toBe('correct');
    expect(judgePart('Smells like teen spirits', k('Nirvana', 'Smells Like Teen Spirit'), 'title').verdict).toBe('correct');
    expect(judgePart('Sweet child of mine', k("Guns N' Roses", "Sweet Child O' Mine"), 'title').verdict).toBe('correct');
    expect(judgePart('Guns and Roses', k("Guns N' Roses", "Sweet Child O' Mine"), 'artist').verdict).toBe('correct');
    expect(judgePart('Bohemian', k('Queen', 'Bohemian Rhapsody'), 'title').verdict).toBe('correct');
    expect(judgePart('Fleetwood', k('Fleetwood Mac', 'Dreams'), 'artist').verdict).toBe('correct');
  });
  it('understands numbers said as words', () => {
    expect(judgePart('you two', key('U2', 'One'), 'artist').verdict).toBe('correct');
    expect(judgePart('nineteen', key('Paul Hardcastle', '19'), 'title').verdict).not.toBe('correct');
  });
  it('is still not fooled by clearly different answers', () => {
    expect(judgePart('Coldplay', key('U2', 'One'), 'artist').verdict).toBe('incorrect');
    expect(judgePart('Abba', key('Aha', 'Take On Me'), 'artist').verdict).toBe('incorrect');
    expect(judgePart('Two', key('U2', 'One'), 'title').verdict).toBe('incorrect');
    expect(judgePart('U3', key('U2', 'One'), 'artist').verdict).toBe('incorrect');
    expect(judgePart('Yesterday', key('The Beatles', 'Let It Be'), 'title').verdict).toBe('incorrect');
    expect(judgePart('Queen', key('Prince', 'Purple Rain'), 'artist').verdict).toBe('incorrect');
  });
  it('strict tolerance only accepts exact answers and single typos', () => {
    expect(judgePart('Bohemian Rapsody', key('Queen', 'Bohemian Rhapsody'), 'title', { tolerance: 'strict' }).verdict).toBe('correct');
    expect(judgePart('Bohemian Rapsodi', key('Queen', 'Bohemian Rhapsody'), 'title', { tolerance: 'strict' }).verdict).not.toBe('correct');
    expect(judgePart('Bowie', key('David Bowie', 'Heroes'), 'artist', { tolerance: 'strict' }).verdict).not.toBe('correct');
  });
  it('only judges requested parts', () => {
    expect(judgeGuess({ artist: 'U2', title: 'One' }, key('U2', 'One'), ['title'])).toEqual({ title: 'correct' });
  });
});

describe('parseUtterance', () => {
  it('Norwegian: artist first', () => {
    expect(parseUtterance('Artisten er David Bowie, og låten heter Heroes')).toMatchObject({ artist: 'David Bowie', title: 'Heroes', confidence: 'high' });
  });
  it('Norwegian: title first', () => {
    expect(parseUtterance('Låten heter One og artisten er U2')).toMatchObject({ artist: 'U2', title: 'One' });
  });
  it('"<title> av <artist>"', () => {
    expect(parseUtterance('Heroes av David Bowie')).toMatchObject({ artist: 'David Bowie', title: 'Heroes', confidence: 'medium' });
  });
  it('English phrasing', () => {
    expect(parseUtterance('the artist is Queen and the song is Bohemian Rhapsody')).toMatchObject({ artist: 'Queen', title: 'Bohemian Rhapsody' });
  });
  it('single part only', () => {
    expect(parseUtterance('artisten er U2')).toMatchObject({ artist: 'U2', title: '' });
    expect(parseUtterance('sangen heter Yellow')).toMatchObject({ artist: '', title: 'Yellow' });
  });
  it('dash separated', () => {
    expect(parseUtterance('Queen - Bohemian Rhapsody')).toMatchObject({ artist: 'Queen', title: 'Bohemian Rhapsody', confidence: 'low' });
  });
  it('fillers are stripped', () => {
    expect(parseUtterance('eh, artisten er Abba og låta heter Waterloo')).toMatchObject({ artist: 'Abba', title: 'Waterloo' });
  });
  it('unparseable text is kept', () => {
    expect(parseUtterance('ingen anelse')).toMatchObject({ confidence: 'none', unparsed: 'ingen anelse' });
  });
});

describe('detectName (spoken name, not voice identity)', () => {
  const players: Player[] = [
    { id: 'p1', name: 'Magnus', wakePhrases: ['Magnus svarer'] },
    { id: 'p2', name: 'Robert', wakePhrases: [] },
  ];
  it('detects a shouted name', () => {
    expect(detectName('Robert!', players)?.playerId).toBe('p2');
    expect(detectName('magnus', players)?.playerId).toBe('p1');
  });
  it('earliest name wins when both are said', () => {
    expect(detectName('Robert nei Magnus', players)?.playerId).toBe('p2');
  });
  it('tolerates a one-letter recognition error on longer names', () => {
    expect(detectName('Magnes', players)?.playerId).toBe('p1');
  });
  it('ignores unrelated speech', () => {
    expect(detectName('for en fin låt', players)).toBeNull();
  });
  it('supports wake phrases', () => {
    expect(detectName('magnus svarer', players)?.playerId).toBe('p1');
  });
  it('warns about confusable names', () => {
    expect(confusableNames([{ id: 'p1', name: 'Jon', wakePhrases: [] }, { id: 'p2', name: 'Jan', wakePhrases: [] }])).toHaveLength(1);
    expect(confusableNames(players)).toHaveLength(0);
  });
});

describe('file-name junk in titles', () => {
  it('ignores typical MP3 file-name noise in the answer key', () => {
    expect(normalizeTitle('Africa (Official Video) [HD] 320kbps')).toBe('africa');
    expect(normalizeTitle('07. Take On Me - Official Music Video')).toBe('take on me');
    expect(normalizeTitle('Wonderwall - Remastered')).toBe('wonderwall');
    expect(normalizeTitle('Hotel California Lyrics www.mp3site.com')).toBe('hotel california');
    expect(judgePart('Take on me', key('a-ha', '07. Take On Me - Official Music Video HD'), 'title').verdict).toBe('correct');
  });
  it('keeps real words that only look like junk inside the title', () => {
    expect(normalizeTitle('Video Killed the Radio Star')).toBe('video killed the radio star');
    expect(normalizeTitle('Live and Let Die')).toBe('live and let die');
  });
});

describe('very lenient (≈50 %)', () => {
  it('accepts half-right titles that lenient rejects', () => {
    const k = key('Toto', 'Hold the Line');
    expect(judgePart('Hold the light', k, 'title', { tolerance: 'veryLenient' }).verdict).toBe('correct');
    expect(judgePart('Coldplay', key('U2', 'One'), 'artist', { tolerance: 'veryLenient' }).verdict).toBe('incorrect');
    expect(judgePart('Abba', key('Aha', 'x'), 'artist', { tolerance: 'veryLenient' }).verdict).toBe('incorrect');
  });
});

describe('forgiving name spotting (speech recognition mangles names)', () => {
  const players: Player[] = [
    { id: 'p1', name: 'Magnus', wakePhrases: [] },
    { id: 'p2', name: 'Robert', wakePhrases: [] },
  ];
  const who = (t: string) => detectName(t, players)?.playerId ?? null;
  it('accepts typical misrecognitions', () => {
    for (const t of ['Roberts', 'Robbert', 'Rober', 'robot', 'Roberto', 'Robært', 'rob ert', 'Robert!', 'eh Robert']) expect(who(t), t).toBe('p2');
    for (const t of ['Magnes', 'Mangus', 'Magnum', 'Magnussen', 'Magnu', 'Magnus.', 'Magnis']) expect(who(t), t).toBe('p1');
  });
  it('still ignores unrelated words', () => {
    for (const t of ['for en fin låt', 'jeg vet ikke', 'magi', 'rett', 'bare spill', 'bra', 'mange']) expect(who(t), t).toBeNull();
  });
  it('learned phrases (what the recogniser actually hears) work as names', () => {
    const ps: Player[] = [{ id: 'p1', name: 'Magnus', wakePhrases: ['mangfold'] }, players[1]!];
    expect(detectName('mangfold', ps)?.playerId).toBe('p1');
  });
});
