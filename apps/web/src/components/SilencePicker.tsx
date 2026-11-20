import { SILENCE_CHOICES } from '../hooks/useVoiceControl';
import { useSettings } from '../store/settings';

/** «Betenkningstid»: how long to wait after the last word before a spoken answer is sent. */
export function SilencePicker({ compact = false }: { compact?: boolean }) {
  const value = useSettings((s) => s.silenceSeconds) || 2.5;
  const set = useSettings((s) => s.set);
  return (
    <div className={compact ? 'flex flex-wrap items-center gap-2' : 'py-2'} data-testid="silence-picker">
      <span className={compact ? 'text-sm text-mute' : 'mb-2 block'}>
        {compact ? 'Betenkningstid:' : (
          <>
            <span className="block font-medium">Betenkningstid etter siste ord</span>
            <span className="block text-sm text-mute">Hvor lenge appen venter i stillhet før svaret sendes. Dere har uansett minst 3 sekunder fra dere får ordet. Velg lengre tid hvis dere trenger en pause mellom artist og tittel.</span>
          </>
        )}
      </span>
      <div role="radiogroup" aria-label="Betenkningstid etter siste ord" className="flex flex-wrap gap-2">
        {SILENCE_CHOICES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={value === s}
            onClick={() => set('silenceSeconds', s)}
            className={`cursor-pointer rounded-xl border px-3 py-1.5 text-sm font-semibold transition ${value === s ? 'border-accent bg-accent/20 text-ink' : 'border-line bg-panel2 text-mute hover:border-mute'}`}
          >
            {String(s).replace('.', ',')} s
          </button>
        ))}
      </div>
    </div>
  );
}
