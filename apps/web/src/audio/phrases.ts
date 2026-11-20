/**
 * Quizmaster personality: banner shouts + spoken lines (Norwegian bokmål) for every game event.
 */
import type { AnswerPart, GameEvent, Verdict } from '@musikkduellen/shared';

export interface PhraseContext {
  names: Record<string, string>;
  setsToWin: number;
  mode: 'single' | 'volley';
  setsWon: Record<string, number>;
}

export interface Line {
  banner: string;
  speech: string;
  tone: 'info' | 'good' | 'bad' | 'big';
}

export function pick<T>(arr: T[], rng: () => number = Math.random): T {
  if (!arr.length) throw new Error('pick() fra tom liste');
  const i = Math.floor(Math.max(0, Math.min(0.999999, rng())) * arr.length);
  return arr[i]!;
}

export const LINES = {
  welcome: [
    'Velkommen til Musikkduellen!',
    'Hei og velkommen! Nå skal vi finne ut hvem som kan mest musikk.',
    'God kveld, og velkommen til Musikkduellen!',
    'Velkommen! Ørene klare, fingrene på knappen!',
  ],
  ready: ['Er dere klare?', 'Klar, ferdig …', 'Spiss ørene!', 'Er alle klare til å duellere?'],
  noAnswer: [
    'Ingen som vet det? Synd!',
    'Stille i salen!',
    'Den var visst vanskelig!',
    'Ingen poeng på denne!',
  ],
  reveal: ['Og fasiten er …', 'La oss se fasiten!', 'Her er svaret!', 'Dette var låten!'],
};

const NEXT_SONG = ['Neste låt!', 'Hør godt etter!', 'Her kommer neste!', 'Ny låt – hvem tar den?', 'Spiss ørene!'];
const FIRST_SONG = ['Da starter vi! Første låt!', 'Her kommer første låt!', 'Første låt – lykke til!'];
const START = ['Er dere klare? Da starter vi!', 'Musikkduellen er i gang!', 'Da kjører vi! Lykke til begge to!'];
const BUZZ = ['{n} har trykket først!', '{n} var raskest!', '{n}, værsågod!', '{n} tar sjansen!'];
const STEAL_BUZZ = ['{n} får prøve seg!', '{n} vil stjele!', 'Værsågod, {n}!'];
const BOTH_RIGHT = ['Helt riktig! Både artist og tittel!', 'Fullt hus! Begge deler riktig!', 'Strålende! Alt riktig!'];
const BOTH_WRONG = ['Dessverre, det var feil!', 'Nei, det stemmer ikke!', 'Æsj, det var ikke riktig!', 'Feil, dessverre!'];
const PASSED = ['{n} står over.', 'Pass fra {n}!', '{n} passer – helt greit!'];
const UNCERTAIN = 'Den må vi se nærmere på!';

function fill(s: string, name: string): string {
  return s.replace(/\{n\}/g, name);
}

function up(s: string): string {
  return s.toLocaleUpperCase('nb-NO');
}

function nameOf(ctx: PhraseContext, id: string | null | undefined): string {
  if (!id) return 'Ingen';
  return ctx.names[id] ?? 'Spilleren';
}

function partWord(part: AnswerPart): string {
  return part === 'artist' ? 'artist' : part === 'film' ? 'film' : 'låt';
}

const FILM_RIGHT = ['Riktig film!', 'Helt riktig, det er filmen!', 'Kinokunnskap på topp!'];
const FILM_WRONG = ['Feil film!', 'Det var ikke den filmen.', 'Nei, annen film!'];

function pointsWord(n: number): string {
  return n === 1 ? 'ett poeng' : n === 2 ? 'to poeng' : `${n} poeng`;
}

function standing(ctx: PhraseContext, leader: string): string | null {
  const ids = Object.keys(ctx.setsWon);
  if (ids.length !== 2) return null;
  const other = ids.find((id) => id !== leader) ?? ids[1]!;
  const a = ctx.setsWon[leader] ?? 0;
  const b = ctx.setsWon[other] ?? 0;
  return `Det står ${a}–${b} i sett.`;
}

function judgedLine(
  e: Extract<GameEvent, { type: 'answerJudged' }>,
  ctx: PhraseContext,
  rng: () => number,
): Line {
  const name = nameOf(ctx, e.playerId);
  if (e.passed) return { banner: `${up(name)} PASSER`, speech: fill(pick(PASSED, rng), name), tone: 'info' };

  const v = e.verdicts;
  const got = new Set<AnswerPart>(e.awarded);
  if ('film' in v) {
    if (got.has('film')) return { banner: 'RIKTIG FILM! +1', speech: pick(FILM_RIGHT, rng), tone: 'good' };
    if (v.film === 'uncertain') return { banner: 'NESTEN …', speech: UNCERTAIN, tone: 'info' };
    return { banner: 'FEIL FILM', speech: pick(FILM_WRONG, rng), tone: 'bad' };
  }
  const artistOk = got.has('artist');
  const titleOk = got.has('title');
  const uncertain = (Object.entries(v) as Array<[AnswerPart, Verdict]>)
    .filter(([p, verdict]) => verdict === 'uncertain' && !got.has(p))
    .map(([p]) => p);

  if (artistOk && titleOk) return { banner: 'RIKTIG ARTIST OG LÅT! +2', speech: pick(BOTH_RIGHT, rng), tone: 'good' };

  if (uncertain.length) {
    if (artistOk) return { banner: 'RIKTIG ARTIST! +1', speech: `Riktig artist! Tittelen må vi se nærmere på.`, tone: 'good' };
    if (titleOk) return { banner: 'RIKTIG LÅT! +1', speech: `Riktig tittel! Artisten må vi se nærmere på.`, tone: 'good' };
    return { banner: 'HMM …', speech: UNCERTAIN, tone: 'info' };
  }

  if (artistOk) {
    const speech =
      v.title === 'incorrect'
        ? 'Riktig artist, men feil tittel!'
        : v.title === 'empty'
          ? 'Riktig artist! Men hva heter låten?'
          : 'Riktig artist!';
    return { banner: 'RIKTIG ARTIST! +1', speech, tone: 'good' };
  }
  if (titleOk) {
    const speech =
      v.artist === 'incorrect'
        ? 'Riktig tittel, men feil artist!'
        : v.artist === 'empty'
          ? 'Riktig tittel! Men hvem er artisten?'
          : 'Riktig tittel!';
    return { banner: 'RIKTIG LÅT! +1', speech, tone: 'good' };
  }
  const allEmpty = Object.values(v).length > 0 && Object.values(v).every((x) => x === 'empty');
  if (allEmpty) return { banner: 'INGEN SVAR', speech: `${name} sa ingenting vi kunne bruke!`, tone: 'bad' };
  return { banner: 'FEIL!', speech: pick(BOTH_WRONG, rng), tone: 'bad' };
}

export function lineForEvent(event: GameEvent, ctx: PhraseContext, rng: () => number = Math.random): Line | null {
  switch (event.type) {
    case 'matchStarted':
      return { banner: 'MUSIKKDUELLEN STARTER!', speech: pick(START, rng), tone: 'big' };

    case 'roundStarted':
      return {
        banner: `LÅT ${event.roundNumber}`,
        speech: event.roundNumber <= 1 ? pick(FIRST_SONG, rng) : pick(NEXT_SONG, rng),
        tone: 'info',
      };

    case 'buzz': {
      const name = nameOf(ctx, event.playerId);
      return event.steal
        ? { banner: `${up(name)} STJELER!`, speech: fill(pick(STEAL_BUZZ, rng), name), tone: 'info' }
        : { banner: `${up(name)} SVARER!`, speech: fill(pick(BUZZ, rng), name), tone: 'info' };
    }

    case 'answerJudged':
      return judgedLine(event, ctx, rng);

    case 'stealOpen': {
      const name = nameOf(ctx, event.playerId);
      const n = event.parts.length;
      const what =
        n >= 2
          ? 'Både artist og tittel står åpne.'
          : event.parts[0] === 'artist'
            ? 'Hvem er artisten?'
            : event.parts[0] === 'film'
              ? 'Hvilken film er det?'
              : 'Hva heter låten?';
      return {
        banner: `${up(name)} KAN STJELE ${n} POENG!`,
        speech: `${name} kan stjele ${pointsWord(n)}! ${what}`,
        tone: 'big',
      };
    }

    case 'reviewNeeded':
      return { banner: 'VURDERING', speech: UNCERTAIN, tone: 'info' };

    case 'awarded': {
      if (event.via === 'answer') return null; // covered by answerJudged
      const name = nameOf(ctx, event.playerId);
      if (event.via === 'review') {
        return {
          banner: `GODKJENT! +1 ${up(partWord(event.part))} TIL ${up(name)}`,
          speech: `Godkjent! ${name} får poenget for ${event.part === 'artist' ? 'artisten' : event.part === 'film' ? 'filmen' : 'tittelen'}.`,
          tone: 'good',
        };
      }
      return { banner: `RETTING: +1 TIL ${up(name)}`, speech: `Poenget går til ${name}.`, tone: 'info' };
    }

    case 'roundComplete': {
      if (event.reason === 'skipped') return { banner: 'HOPPET OVER', speech: 'Vi hopper over denne!', tone: 'info' };
      if (event.reason === 'allAwarded') return null; // the judged answer already announced it
      const nobody = !event.awards.artist && !event.awards.title && !event.awards.film;
      return {
        banner: 'FASIT',
        speech: nobody ? `${pick(LINES.noAnswer, rng)} ${pick(LINES.reveal, rng)}` : pick(LINES.reveal, rng),
        tone: nobody ? 'bad' : 'info',
      };
    }

    case 'setPoint': {
      const name = nameOf(ctx, event.playerId);
      const match = event.matchPoint || ctx.setsToWin <= 1;
      return match
        ? { banner: 'KAMPBALL!', speech: `Kampball! ${name} kan vinne hele duellen!`, tone: 'big' }
        : { banner: 'SETTBALL!', speech: `Settball til ${name}!`, tone: 'big' };
    }

    case 'setWon': {
      if (ctx.mode === 'single') return null; // matchWon follows immediately
      const name = nameOf(ctx, event.playerId);
      const st = standing(ctx, event.playerId);
      return {
        banner: `${up(name)} VINNER SETTET!`,
        speech: `Gratulerer, ${name} vant settet!${st ? ` ${st}` : ''}`,
        tone: 'big',
      };
    }

    case 'matchWon': {
      const name = nameOf(ctx, event.playerId);
      return {
        banner: `${up(name)} VINNER MUSIKKDUELLEN!`,
        speech: pick(
          [
            `Gratulerer, ${name}! Du er Musikkduellens mester!`,
            `Og vinneren er … ${name}! Gratulerer!`,
            `${name} vinner Musikkduellen! For en kamp!`,
          ],
          rng,
        ),
        tone: 'big',
      };
    }

    case 'setStarted':
      if (event.setNumber <= 1) return null; // matchStarted covers the first set
      return {
        banner: `SETT ${event.setNumber}`,
        speech: `Sett nummer ${event.setNumber}! Poengene nullstilles – nå starter vi på nytt.`,
        tone: 'info',
      };

    case 'musicChanged':
      return null;

    case 'corrected': {
      const to = event.to ? nameOf(ctx, event.to) : null;
      return {
        banner: 'POENG RETTET',
        speech: to ? `Rettelse: poenget går til ${to}.` : 'Rettelse: poenget er fjernet.',
        tone: 'info',
      };
    }

    case 'libraryExhausted':
      return {
        banner: 'TOM FOR LÅTER!',
        speech: 'Vi er tomme for låter! Legg til mer musikk for å spille videre.',
        tone: 'info',
      };

    default: {
      const _exhaustive: never = event;
      void _exhaustive;
      return null;
    }
  }
}
