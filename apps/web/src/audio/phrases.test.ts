import { describe, expect, it } from 'vitest';
import type { GameEvent } from '@musikkduellen/shared';
import { LINES, lineForEvent, pick, type PhraseContext } from './phrases';

const ctx: PhraseContext = {
  names: { m: 'Magnus', r: 'Robert' },
  setsToWin: 3,
  mode: 'volley',
  setsWon: { m: 1, r: 0 },
};
const rng = () => 0;

const ALL_EVENTS: GameEvent[] = [
  { type: 'matchStarted' },
  { type: 'roundStarted', roundNumber: 1, setNumber: 1 },
  { type: 'roundStarted', roundNumber: 5, setNumber: 1 },
  { type: 'buzz', playerId: 'm', steal: false },
  { type: 'buzz', playerId: 'r', steal: true },
  { type: 'answerJudged', playerId: 'm', verdicts: { artist: 'correct', title: 'correct' }, awarded: ['artist', 'title'], passed: false },
  { type: 'answerJudged', playerId: 'm', verdicts: { artist: 'correct', title: 'incorrect' }, awarded: ['artist'], passed: false },
  { type: 'answerJudged', playerId: 'm', verdicts: { artist: 'incorrect', title: 'correct' }, awarded: ['title'], passed: false },
  { type: 'answerJudged', playerId: 'm', verdicts: { artist: 'incorrect', title: 'incorrect' }, awarded: [], passed: false },
  { type: 'answerJudged', playerId: 'm', verdicts: { artist: 'uncertain', title: 'incorrect' }, awarded: [], passed: false },
  { type: 'answerJudged', playerId: 'm', verdicts: { artist: 'empty', title: 'empty' }, awarded: [], passed: false },
  { type: 'answerJudged', playerId: 'm', verdicts: {}, awarded: [], passed: true },
  { type: 'stealOpen', playerId: 'r', parts: ['title'] },
  { type: 'stealOpen', playerId: 'r', parts: ['artist', 'title'] },
  { type: 'reviewNeeded' },
  { type: 'awarded', playerId: 'm', part: 'artist', via: 'answer' },
  { type: 'awarded', playerId: 'm', part: 'artist', via: 'review' },
  { type: 'awarded', playerId: 'm', part: 'title', via: 'correction' },
  { type: 'roundComplete', reason: 'allAwarded', awards: { artist: 'm', title: 'm', film: null } },
  { type: 'roundComplete', reason: 'revealed', awards: { artist: null, title: null, film: null } },
  { type: 'roundComplete', reason: 'allAttempted', awards: { artist: 'm', title: null, film: null } },
  { type: 'roundComplete', reason: 'skipped', awards: { artist: null, title: null, film: null } },
  { type: 'setPoint', playerId: 'm', matchPoint: false },
  { type: 'setPoint', playerId: 'm', matchPoint: true },
  { type: 'setWon', playerId: 'm', setNumber: 1 },
  { type: 'matchWon', playerId: 'r' },
  { type: 'setStarted', setNumber: 1 },
  { type: 'setStarted', setNumber: 2 },
  { type: 'musicChanged', music: 'paused' },
  { type: 'corrected', part: 'artist', from: 'm', to: 'r' },
  { type: 'corrected', part: 'artist', from: 'm', to: null },
  { type: 'libraryExhausted' },
];

describe('lineForEvent', () => {
  it('handles every event type without throwing', () => {
    const types = new Set<string>();
    for (const e of ALL_EVENTS) {
      types.add(e.type);
      for (const r of [0, 0.5, 0.9999]) {
        const line = lineForEvent(e, ctx, () => r);
        if (line) {
          expect(line.banner.length).toBeGreaterThan(0);
          expect(line.speech.length).toBeGreaterThan(0);
          expect(['info', 'good', 'bad', 'big']).toContain(line.tone);
        }
      }
    }
    expect(types.size).toBe(15);
    expect(lineForEvent({ type: 'musicChanged', music: 'ended' }, ctx)).toBeNull();
  });

  it('produces Norwegian banners for key moments', () => {
    expect(lineForEvent({ type: 'buzz', playerId: 'm', steal: false }, ctx, rng)?.banner).toBe('MAGNUS SVARER!');
    expect(lineForEvent({ type: 'buzz', playerId: 'm', steal: false }, ctx, rng)?.speech).toBe('Magnus har trykket først!');
    expect(lineForEvent({ type: 'buzz', playerId: 'r', steal: true }, ctx, rng)?.speech).toBe('Robert får prøve seg!');
    expect(lineForEvent({ type: 'stealOpen', playerId: 'r', parts: ['title'] }, ctx)?.banner).toBe('ROBERT KAN STJELE 1 POENG!');
    expect(lineForEvent({ type: 'stealOpen', playerId: 'r', parts: ['artist', 'title'] }, ctx)?.banner).toBe('ROBERT KAN STJELE 2 POENG!');
    expect(lineForEvent({ type: 'setPoint', playerId: 'm', matchPoint: false }, ctx)?.banner).toBe('SETTBALL!');
    expect(lineForEvent({ type: 'setPoint', playerId: 'm', matchPoint: true }, ctx)?.banner).toBe('KAMPBALL!');
    const set = lineForEvent({ type: 'setWon', playerId: 'm', setNumber: 1 }, ctx)!;
    expect(set.banner).toBe('MAGNUS VINNER SETTET!');
    expect(set.speech).toContain('Gratulerer, Magnus vant settet!');
    expect(lineForEvent({ type: 'matchWon', playerId: 'r' }, ctx)?.banner).toBe('ROBERT VINNER MUSIKKDUELLEN!');
  });

  it('builds combined answer messages', () => {
    const j = (artist: any, title: any, awarded: any[]) =>
      lineForEvent({ type: 'answerJudged', playerId: 'm', verdicts: { artist, title }, awarded, passed: false }, ctx, rng)!;
    expect(j('correct', 'incorrect', ['artist'])).toMatchObject({ banner: 'RIKTIG ARTIST! +1', speech: 'Riktig artist, men feil tittel!', tone: 'good' });
    expect(j('incorrect', 'correct', ['title'])).toMatchObject({ banner: 'RIKTIG LÅT! +1', speech: 'Riktig tittel, men feil artist!' });
    expect(j('correct', 'correct', ['artist', 'title']).tone).toBe('good');
    expect(j('incorrect', 'incorrect', []).tone).toBe('bad');
    expect(j('uncertain', 'incorrect', []).speech).toBe('Den må vi se nærmere på!');
  });

  it('skips setWon in single mode (matchWon covers it)', () => {
    expect(lineForEvent({ type: 'setWon', playerId: 'm', setNumber: 1 }, { ...ctx, mode: 'single', setsToWin: 1 })).toBeNull();
  });

  it('falls back gracefully for unknown player ids', () => {
    expect(lineForEvent({ type: 'buzz', playerId: 'x', steal: false }, ctx, rng)?.banner).toBe('SPILLEREN SVARER!');
  });
});

describe('pick / LINES', () => {
  it('picks deterministically with rng', () => {
    expect(pick([1, 2, 3], () => 0)).toBe(1);
    expect(pick([1, 2, 3], () => 0.99999)).toBe(3);
    expect(pick([1, 2, 3], () => 1)).toBe(3);
  });
  it('has non-empty pools', () => {
    for (const pool of Object.values(LINES)) expect(pool.length).toBeGreaterThan(1);
  });
});
