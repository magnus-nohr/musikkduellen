import type { Player } from '@musikkduellen/shared';
import { isSetPoint } from '@musikkduellen/shared';

interface Props {
  player: Player;
  side: 'left' | 'right';
  points: number;
  target: number;
  setsWon: number;
  setsToWin: number;
  mode: 'single' | 'volley';
  status: 'idle' | 'answering' | 'canSteal' | 'done' | 'waiting';
  allPoints: Record<string, number>;
  connected?: boolean;
  keyHint?: string;
  onBuzz?: () => void;
  canBuzz: boolean;
}

export function PlayerPanel({ player, side, points, target, setsWon, setsToWin, mode, status, allPoints, connected, keyHint, onBuzz, canBuzz }: Props) {
  const tone = player.id === 'p2' ? 'p2' : 'p1';
  const color = tone === 'p1' ? 'var(--color-p1)' : 'var(--color-p2)';
  const pct = Math.min(100, (points / target) * 100);
  const setPoint = isSetPoint(allPoints, target, player.id);
  const statusText = {
    idle: canBuzz ? 'Klar' : 'Venter',
    answering: 'SVARER NÅ',
    canSteal: 'KAN STJELE!',
    done: 'Har svart',
    waiting: 'Venter',
  }[status];

  return (
    <section
      aria-label={`${player.name}: ${points} poeng${mode === 'volley' ? `, ${setsWon} sett` : ''}`}
      className={`relative flex h-full flex-col items-center justify-between gap-4 rounded-[2rem] border-2 p-5 transition-all duration-500 sm:p-8 lg:gap-[clamp(0.25rem,1.5vh,1rem)] lg:p-[clamp(0.75rem,3vh,2rem)] ${
        status === 'answering' ? 'scale-[1.02] animate-glow' : ''
      }`}
      style={{
        borderColor: status === 'answering' || status === 'canSteal' ? color : 'var(--color-line)',
        background: `radial-gradient(120% 80% at ${side === 'left' ? '0% 0%' : '100% 0%'}, color-mix(in oklab, ${color} 22%, transparent), var(--color-panel) 65%)`,
        ['--glow' as string]: `color-mix(in oklab, ${color} 45%, transparent)`,
      }}
    >
      <div className="w-full text-center">
        <h2 className="truncate text-3xl font-black tracking-tight sm:text-5xl" style={{ color }}>
          {player.name}
        </h2>
        <p className={`mt-2 text-sm font-bold uppercase tracking-[0.25em] sm:text-base ${status === 'answering' || status === 'canSteal' ? 'text-ink' : 'text-mute'}`}>{statusText}</p>
        {connected !== undefined && (
          <p className="mt-1 text-xs text-mute">{connected ? '📱 Telefon tilkoblet' : ''}</p>
        )}
      </div>

      <div className="tabular text-[min(26vw,12rem)] font-black leading-none sm:text-[min(16vw,14rem,24vh)]" data-testid={`points-${player.id}`} aria-live="polite">
        {points}
      </div>

      <div className="w-full">
        <div className="mb-1 flex justify-between text-sm text-mute">
          <span>{setPoint ? <strong className="text-gold">SETTBALL</strong> : 'Mot seier'}</span>
          <span className="tabular">
            {points}/{target}
          </span>
        </div>
        <div className="h-4 w-full overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={target} aria-valuenow={points} aria-label={`Fremdrift mot ${target} poeng`}>
          <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${pct}%`, background: color }} />
        </div>
        {mode === 'volley' && (
          <div className="mt-4 flex items-center justify-center gap-2" aria-label={`${setsWon} av ${setsToWin} sett vunnet`} data-testid={`sets-${player.id}`}>
            {Array.from({ length: setsToWin }, (_, i) => (
              <span key={i} className="h-5 w-5 rounded-full border-2 transition" style={{ borderColor: color, background: i < setsWon ? color : 'transparent' }} />
            ))}
            <span className="ml-2 text-sm text-mute">sett</span>
          </div>
        )}
      </div>

      {onBuzz && (
        <button
          type="button"
          onClick={onBuzz}
          disabled={!canBuzz}
          data-testid={`buzz-${player.id}`}
          aria-label={`Buzzer for ${player.name}${keyHint ? ` (tast ${keyHint.toUpperCase()})` : ''}`}
          className="mt-2 flex h-24 w-full cursor-pointer items-center justify-center gap-3 rounded-3xl text-2xl font-black text-bg transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-25 sm:h-[clamp(3rem,11vh,7rem)] sm:text-3xl"
          style={{ background: color, boxShadow: canBuzz ? `0 12px 40px -10px ${color}` : 'none' }}
        >
          BUZZ!
          {keyHint && <kbd className="rounded-lg bg-bg/20 px-2 py-0.5 text-base font-bold">{keyHint.toUpperCase()}</kbd>}
        </button>
      )}
    </section>
  );
}
