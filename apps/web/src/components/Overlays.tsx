import type { PublicMatchState } from '@musikkduellen/shared';
import { act } from '../net/client';
import { useSettings } from '../store/settings';
import { useCountdown } from '../hooks/useCountdown';
import { Confetti } from './Confetti';
import { Button } from './ui';

function colorOf(id: string | null) {
  return id === 'p2' ? 'var(--color-p2)' : 'var(--color-p1)';
}

export function SetOverOverlay({ match }: { match: PublicMatchState }) {
  const animations = useSettings((s) => s.animations);
  const winner = match.players.find((p) => p.id === match.lastSetWinner)!;
  const last = match.setHistory[match.setHistory.length - 1];
  const left = useCountdown(`set:${match.setNumber}`, 15, true, () => void act('host:nextSet'));
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-bg/85 p-4 backdrop-blur-md" role="dialog" aria-modal="true" aria-labelledby="set-title" data-testid="set-over">
      <Confetti big={false} enabled={animations} />
      <div className="w-full max-w-3xl animate-pop text-center">
        <p className="text-lg font-bold uppercase tracking-[0.3em] text-mute">Sett {match.setNumber}</p>
        <h2 id="set-title" className="my-3 text-5xl font-black sm:text-7xl" style={{ color: colorOf(winner.id) }}>
          {winner.name.toUpperCase()} VINNER SETTET!
        </h2>
        {last && (
          <p className="tabular text-3xl font-bold">
            {match.players.map((p) => last.points[p.id]).join(' – ')}
          </p>
        )}
        <div className="mt-8 flex items-center justify-center gap-8">
          {match.players.map((p) => (
            <div key={p.id} className="text-center">
              <p className="text-xl font-bold" style={{ color: colorOf(p.id) }}>{p.name}</p>
              <p className="tabular text-7xl font-black">{match.setsWon[p.id]}</p>
              <p className="text-mute">sett</p>
            </div>
          ))}
        </div>
        <p className="mt-4 text-mute">Førstemann til {match.config.setsToWin} sett vinner kampen.</p>
        <Button variant="primary" size="xl" className="mt-8" onClick={() => void act('host:nextSet')} data-testid="next-set">
          {left !== null && left > 0 ? `Neste sett om ${left} …` : 'Neste sett'}
        </Button>
      </div>
    </div>
  );
}

export function WinnerOverlay({ match, onSetup }: { match: PublicMatchState; onSetup: () => void }) {
  const animations = useSettings((s) => s.animations);
  const winner = match.players.find((p) => p.id === match.winner)!;
  const volley = match.config.mode === 'volley';
  const finalPoints = match.setHistory[match.setHistory.length - 1]?.points ?? match.points;
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center overflow-y-auto bg-bg/90 p-4 backdrop-blur-lg" role="dialog" aria-modal="true" aria-labelledby="winner-title" data-testid="winner">
      <Confetti big enabled={animations} />
      <div className="pointer-events-none absolute inset-0 -z-10 opacity-60" aria-hidden="true">
        <div className="absolute left-1/4 top-1/4 h-96 w-96 animate-float rounded-full blur-3xl" style={{ background: colorOf(winner.id) }} />
        <div className="absolute bottom-1/4 right-1/4 h-80 w-80 animate-float rounded-full bg-gold blur-3xl [animation-delay:-3s]" />
      </div>
      <div className="w-full max-w-4xl animate-pop py-8 text-center">
        <p className="text-6xl sm:text-8xl" aria-hidden="true">🏆</p>
        <h2 id="winner-title" className="mt-4 text-5xl font-black leading-none sm:text-8xl" style={{ color: colorOf(winner.id) }}>
          {winner.name.toUpperCase()}
        </h2>
        <p className="mt-3 text-2xl font-black uppercase tracking-wide text-gold sm:text-4xl">vinner Musikkduellen!</p>

        <div className="mx-auto mt-10 grid max-w-2xl grid-cols-2 gap-4 sm:grid-cols-3">
          <Stat label={volley ? 'Sett' : 'Sluttresultat'} value={volley ? match.players.map((p) => match.setsWon[p.id]).join(' – ') : match.players.map((p) => finalPoints[p.id]).join(' – ')} />
          {volley && <Stat label="Siste sett" value={match.players.map((p) => finalPoints[p.id]).join(' – ')} />}
          <Stat label="Låter spilt" value={String(match.roundsPlayed)} />
        </div>

        {volley && match.setHistory.length > 0 && (
          <ol className="mx-auto mt-6 flex max-w-2xl flex-wrap justify-center gap-2">
            {match.setHistory.map((s) => (
              <li key={s.setNumber} className="rounded-xl bg-panel px-3 py-2 text-sm">
                Sett {s.setNumber}: <span className="tabular font-bold">{match.players.map((p) => s.points[p.id]).join('–')}</span>{' '}
                <span style={{ color: colorOf(s.winner) }}>({match.players.find((p) => p.id === s.winner)?.name})</span>
              </li>
            ))}
          </ol>
        )}

        <div className="mt-10 flex flex-wrap justify-center gap-4">
          <Button variant="primary" size="xl" onClick={() => void act('host:rematch')} data-testid="rematch">
            Ny kamp – samme spillere
          </Button>
          <Button size="xl" onClick={onSetup} data-testid="to-setup">
            Til oppsett
          </Button>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-panel p-4">
      <p className="text-sm uppercase tracking-widest text-mute">{label}</p>
      <p className="tabular mt-1 text-3xl font-black">{value}</p>
    </div>
  );
}
