import { useLibrary } from '../store/library';
import { useState } from 'react';
import type { AnswerPart, PartClaim, PublicMatchState } from '@musikkduellen/shared';
import { eligibleBuzzers, openParts, roundParts } from '@musikkduellen/shared';
import { act } from '../net/client';
import { useSettings } from '../store/settings';
import { useUi } from '../store/ui';
import { useCountdown } from '../hooks/useCountdown';
import { Button, Pill } from './ui';

const partLabel: Record<AnswerPart, string> = { artist: 'Artist', title: 'Tittel', film: 'Film' };

function nameOf(match: PublicMatchState, id: string | null) {
  return match.players.find((p) => p.id === id)?.name ?? 'Ingen';
}

/** Music is playing / paused / ended and nobody has the floor. */
export function OpenPanel({ match, voiceMode }: { match: PublicMatchState; voiceMode: boolean }) {
  const round = match.round!;
  const autoAdvance = useSettings((s) => s.autoAdvance);
  const secs = useSettings((s) => s.autoAdvanceSeconds);
  const hold = useUi((s) => s.hold);
  const isSteal = round.attempted.length > 0;
  const stealer = isSteal ? eligibleBuzzers(match as never)[0] : null;
  const remaining = openParts(round);
  const ended = round.music === 'ended';
  const revealKey = ended ? `reveal:${round.id}:${round.attempted.length}` : null;
  const left = useCountdown(revealKey, Math.max(8, secs + 4), autoAdvance && !hold && ended, () => void act('host:endRound', { roundId: round.id, reason: 'revealed' }));

  const setMusic = (music: 'playing' | 'paused') => void act('host:music', { roundId: round.id, music });

  return (
    <div className="flex w-full max-w-2xl flex-col items-center gap-[clamp(0.5rem,2vh,1.25rem)] text-center">
      {isSteal && stealer ? (
        <div className="animate-pop" data-testid="steal-panel">
          <h2 className="text-3xl font-black sm:text-5xl" style={{ color: stealer === 'p2' ? 'var(--color-p2)' : 'var(--color-p1)' }}>
            {nameOf(match, stealer).toUpperCase()} KAN STJELE {remaining.length} {remaining.length === 1 ? 'POENG' : 'POENG'}!
          </h2>
          <p className="mt-2 text-lg text-mute">
            Gjenstår: {remaining.map((p) => partLabel[p].toLowerCase()).join(' og ')}. {voiceMode ? 'Rop navnet ditt eller trykk buzzeren' : 'Trykk buzzeren'} – eller hør mer av låten først.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <Button variant={stealer === 'p2' ? 'p2' : 'p1'} size="lg" onClick={() => void act('game:buzz', { roundId: round.id, playerId: stealer })} data-testid="steal-buzz">
              {nameOf(match, stealer)} svarer
            </Button>
            {round.music === 'playing' ? (
              <Button size="lg" onClick={() => setMusic('paused')}>⏸ Pause</Button>
            ) : (
              <Button size="lg" onClick={() => setMusic('playing')} data-testid="hear-more">▶ Hør mer av låten</Button>
            )}
            <Button variant="subtle" size="lg" onClick={() => void act('game:pass', { roundId: round.id, playerId: stealer })} data-testid="steal-pass">
              Stå over
            </Button>
          </div>
        </div>
      ) : (
        <div>
          <h2 className="text-3xl font-black sm:text-[clamp(1.75rem,5.5vh,3rem)]">{ended ? 'Låten er ferdig' : round.music === 'paused' ? 'Pause' : 'Hvem kan låten?'}</h2>
          <p className="mt-2 text-lg text-mute">
            {ended
              ? 'Ingen har svart ennå. Dere kan fortsatt buzze!'
              : voiceMode
                ? 'Rop navnet ditt eller trykk buzzeren for å svare.'
                : 'Trykk buzzeren for å svare.'}
          </p>
        </div>
      )}

      {round.music === 'error' && (
        <div role="alert" className="rounded-2xl border border-bad/50 bg-bad/10 p-4 text-bad">
          Kunne ikke spille låten: {round.musicError}
        </div>
      )}

      {!isSteal && (
        <div className="flex flex-wrap justify-center gap-3">
          {round.music === 'playing' ? (
            <Button size="lg" onClick={() => setMusic('paused')} data-testid="pause">⏸ Pause</Button>
          ) : round.music !== 'error' ? (
            <Button size="lg" variant="primary" onClick={() => setMusic('playing')} data-testid="resume">
              ▶ {ended ? 'Spill av på nytt' : 'Fortsett låten'}
            </Button>
          ) : null}
          <Button size="lg" onClick={() => void act('host:endRound', { roundId: round.id, reason: 'revealed' })} data-testid="reveal">
            {left !== null ? `Avslører om ${left} …` : 'Avslør svaret'}
          </Button>
          <Button size="lg" variant="subtle" onClick={() => void act('host:endRound', { roundId: round.id, reason: 'skipped' })} data-testid="skip">
            Hopp over låten
          </Button>
        </div>
      )}
      {left !== null && (
        <Button variant="subtle" size="sm" onClick={() => useUi.getState().setHold(true)}>
          Vent litt
        </Button>
      )}
    </div>
  );
}

/** Uncertain interpretations are decided after the round, when the answer key is visible to everyone. */
export function ReviewPanel({ match }: { match: PublicMatchState }) {
  const round = match.round!;
  const pending: Array<{ part: AnswerPart; claim: PartClaim }> = roundParts(round).flatMap((part) =>
    (round.claims[part] ?? []).filter((c) => c.verdict === 'uncertain' && c.approved === null).map((claim) => ({ part, claim })),
  );
  const [decisions, setDecisions] = useState<Record<string, boolean>>({});
  const all = pending.every((p) => typeof decisions[p.claim.id] === 'boolean');

  return (
    <div className="w-full max-w-2xl animate-pop rounded-[2rem] border-2 border-gold/60 bg-panel p-6 sm:p-8" data-testid="review-panel">
      <h2 className="text-center text-3xl font-black text-gold">Den må vi se nærmere på!</h2>
      <p className="mt-1 text-center text-mute">Svaret var nesten riktig. Dere bestemmer – fasiten vises nå som runden er over.</p>
      <p className="my-4 text-center text-2xl font-bold">
        {round.reveal?.film && roundParts(round).includes('film') ? `${round.reveal.film} · ` : ''}
        {round.reveal?.artist} – {round.reveal?.title}
      </p>
      <ul className="space-y-3">
        {pending.map(({ part, claim }) => (
          <li key={claim.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-bg/60 p-4">
            <span>
              <strong>{nameOf(match, claim.playerId)}</strong> svarte <q className="text-gold">{claim.guess}</q> som {partLabel[part].toLowerCase()}
            </span>
            <span className="flex gap-2">
              <Button size="sm" variant={decisions[claim.id] === true ? 'good' : 'ghost'} onClick={() => setDecisions({ ...decisions, [claim.id]: true })} aria-pressed={decisions[claim.id] === true}>
                Godkjenn
              </Button>
              <Button size="sm" variant={decisions[claim.id] === false ? 'danger' : 'ghost'} onClick={() => setDecisions({ ...decisions, [claim.id]: false })} aria-pressed={decisions[claim.id] === false}>
                Avvis
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-6 flex justify-center">
        <Button variant="primary" size="lg" disabled={!all} onClick={() => void act('host:review', { roundId: round.id, decisions })} data-testid="confirm-review">
          Bekreft vurdering
        </Button>
      </div>
    </div>
  );
}

/** Round complete: reveal the answer, show who scored, allow corrections, then continue. */
export function RevealPanel({ match }: { match: PublicMatchState }) {
  const round = match.round!;
  const autoAdvance = useSettings((s) => s.autoAdvance);
  const secs = useSettings((s) => s.autoAdvanceSeconds);
  const hold = useUi((s) => s.hold);
  const [fixing, setFixing] = useState(false);
  const deezerLink = useLibrary((s) => s.tracks.find((t) => t.id === round.trackId && t.source === 'deezer')?.link);
  const next = () => {
    useUi.getState().setHold(false);
    void act('host:advance', { roundId: round.id });
  };
  const left = useCountdown(`adv:${round.id}`, secs, autoAdvance && !hold && !fixing, next);

  return (
    <div className="flex w-full max-w-3xl animate-pop flex-col items-center gap-[clamp(0.4rem,1.8vh,1.25rem)] text-center" data-testid="reveal-panel">
      <p className="text-sm font-bold uppercase tracking-[0.3em] text-mute">{round.endReason === 'skipped' ? 'Låten ble hoppet over' : 'Fasit'}</p>
      {roundParts(round).includes('film') ? (
        <div>
          <p className="text-4xl font-black leading-tight sm:text-6xl" data-testid="reveal-film">
            🎬 {round.reveal?.film ?? '—'}
          </p>
          <p className="mt-2 text-xl font-semibold text-accent sm:text-2xl">
            <span data-testid="reveal-title">{round.reveal?.title ?? ''}</span> – <span data-testid="reveal-artist">{round.reveal?.artist ?? ''}</span>
          </p>
        </div>
      ) : (
        <div>
          <p className="text-4xl font-black leading-tight sm:text-[clamp(1.75rem,7vh,3.75rem)]" data-testid="reveal-title">
            {round.reveal?.title ?? '—'}
          </p>
          <p className="mt-1 text-2xl font-semibold text-accent sm:text-[clamp(1.25rem,3.5vh,1.875rem)]" data-testid="reveal-artist">
            {round.reveal?.artist ?? ''}
          </p>
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-3">
        {roundParts(round).map((part) => {
          const who = round.awards[part] ?? null;
          return (
            <Pill key={part} tone={who ? (who === 'p2' ? 'p2' : 'p1') : 'mute'}>
              {partLabel[part]}: {who ? `${nameOf(match, who)} +1` : 'ingen poeng'}
            </Pill>
          );
        })}
      </div>

      {deezerLink && (
        <a href={deezerLink} target="_blank" rel="noopener noreferrer" className="text-sm text-accent underline" data-testid="deezer-credit">
          Lydklipp fra Deezer – hør hele låten der
        </a>
      )}

      {round.attempts.some((a) => !a.passed) && (
        <ul className="space-y-1 text-sm text-mute" data-testid="interpretations">
          {round.attempts
            .filter((a) => !a.passed)
            .map((a) => (
              <li key={a.index}>
                {nameOf(match, a.playerId)}:{' '}
                {roundParts(round)
                  .filter((part) => a.verdicts[part] !== undefined)
                  .map((part) => {
                    const v = a.verdicts[part];
                    const said = a.interpreted?.[part] || a.guess[part];
                    const mark = v === 'correct' ? '✓' : v === 'uncertain' ? '?' : '✗';
                    return `${partLabel[part].toLowerCase()} «${said || '—'}» ${mark}`;
                  })
                  .join(' · ')}
              </li>
            ))}
        </ul>
      )}

      {fixing && (
        <div className="w-full rounded-2xl border border-line bg-panel p-4" data-testid="correction-panel">
          <p className="mb-3 font-semibold">Rett poeng for denne låten</p>
          {roundParts(round).map((part) => (
            <div key={part} className="mb-2 flex flex-wrap items-center justify-center gap-2">
              <span className="w-16 text-left text-mute">{partLabel[part]}</span>
              {[...match.players.map((p) => ({ id: p.id as string | null, name: p.name })), { id: null, name: 'Ingen' }].map((opt) => (
                <Button
                  key={String(opt.id)}
                  size="sm"
                  variant={(round.awards[part] ?? null) === opt.id ? 'primary' : 'ghost'}
                  aria-pressed={(round.awards[part] ?? null) === opt.id}
                  onClick={() => void act('host:correct', { roundId: round.id, part, to: opt.id })}
                >
                  {opt.name}
                </Button>
              ))}
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap justify-center gap-3">
        <Button variant="primary" size="lg" onClick={next} data-testid="next-track">
          {left !== null ? `Neste låt om ${left} …` : 'Neste låt'}
        </Button>
        {round.music === 'playing' ? (
          <Button size="lg" onClick={() => void act('host:music', { roundId: round.id, music: 'paused' })}>⏸ Pause</Button>
        ) : (
          round.music !== 'error' && (
            <Button size="lg" onClick={() => void act('host:music', { roundId: round.id, music: 'playing' })}>▶ Hør resten</Button>
          )
        )}
        <Button size="lg" variant="subtle" onClick={() => setFixing(!fixing)} data-testid="fix-points">
          {fixing ? 'Ferdig' : 'Rett poeng'}
        </Button>
        {left !== null && (
          <Button size="lg" variant="subtle" onClick={() => useUi.getState().setHold(true)}>
            Vent
          </Button>
        )}
      </div>
    </div>
  );
}
