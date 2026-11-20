import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'ghost' | 'danger' | 'p1' | 'p2' | 'good' | 'subtle';

const variants: Record<Variant, string> = {
  primary: 'bg-accent text-bg hover:brightness-110 shadow-[0_8px_30px_-8px_var(--color-accent)]',
  ghost: 'bg-panel2 text-ink hover:bg-line border border-line',
  subtle: 'bg-transparent text-mute hover:text-ink hover:bg-panel2',
  danger: 'bg-bad/15 text-bad border border-bad/40 hover:bg-bad/25',
  good: 'bg-good text-bg hover:brightness-110',
  p1: 'bg-p1 text-bg hover:brightness-110 shadow-[0_8px_30px_-8px_var(--color-p1)]',
  p2: 'bg-p2 text-bg hover:brightness-110 shadow-[0_8px_30px_-8px_var(--color-p2)]',
};

export function Button({
  variant = 'ghost',
  size = 'md',
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg' | 'xl'; children: ReactNode }) {
  const sizes = {
    sm: 'min-h-9 px-3 text-sm rounded-lg',
    md: 'min-h-11 px-4 text-base rounded-xl',
    lg: 'min-h-14 px-6 text-lg rounded-2xl',
    xl: 'min-h-20 px-8 text-2xl rounded-3xl',
  } as const;
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-2 font-semibold transition active:scale-[0.97] disabled:opacity-40 disabled:pointer-events-none cursor-pointer select-none ${sizes[size]} ${variants[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Card({ title, children, className = '', right }: { title?: ReactNode; children: ReactNode; className?: string; right?: ReactNode }) {
  return (
    <section className={`rounded-3xl bg-panel border border-line p-5 sm:p-6 ${className}`}>
      {title && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold tracking-tight">{title}</h2>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Toggle({ checked, onChange, label, hint, id }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; id: string }) {
  return (
    <label htmlFor={id} className="flex items-center justify-between gap-4 py-2 cursor-pointer">
      <span>
        <span className="block font-medium">{label}</span>
        {hint && <span className="block text-sm text-mute">{hint}</span>}
      </span>
      <span className="relative inline-flex shrink-0">
        <input id={id} type="checkbox" role="switch" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="h-8 w-14 rounded-full bg-line transition peer-checked:bg-accent peer-focus-visible:outline peer-focus-visible:outline-3 peer-focus-visible:outline-gold" />
        <span className="absolute left-1 top-1 h-6 w-6 rounded-full bg-ink transition peer-checked:translate-x-6" />
      </span>
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string; hint?: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-2" style={{ gridTemplateColumns: options.length > 2 ? 'repeat(auto-fit, minmax(9rem, 1fr))' : `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-2xl border p-3 text-left transition cursor-pointer ${value === o.value ? 'border-accent bg-accent/15' : 'border-line bg-panel2 hover:border-mute'}`}
        >
          <span className="block font-semibold">{o.label}</span>
          {o.hint && <span className="block text-sm text-mute">{o.hint}</span>}
        </button>
      ))}
    </div>
  );
}

export function TextInput({ label, value, onChange, id, placeholder, maxLength = 200, className = '', autoFocus, onEnter }: {
  label: string; value: string; onChange: (v: string) => void; id: string; placeholder?: string; maxLength?: number; className?: string; autoFocus?: boolean; onEnter?: () => void;
}) {
  return (
    <label htmlFor={id} className={`block ${className}`}>
      <span className="mb-1 block text-sm font-medium text-mute">{label}</span>
      <input
        id={id}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
        className="w-full rounded-xl border border-line bg-bg px-4 py-3 text-lg text-ink placeholder:text-mute/60 focus:border-accent focus:outline-none"
      />
    </label>
  );
}

export function Pill({ children, tone = 'mute' }: { children: ReactNode; tone?: 'mute' | 'good' | 'bad' | 'gold' | 'p1' | 'p2' | 'accent' }) {
  const tones = {
    mute: 'bg-line/60 text-mute',
    good: 'bg-good/15 text-good',
    bad: 'bg-bad/15 text-bad',
    gold: 'bg-gold/15 text-gold',
    p1: 'bg-p1/15 text-p1',
    p2: 'bg-p2/15 text-p2',
    accent: 'bg-accent/15 text-accent',
  } as const;
  return <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-medium ${tones[tone]}`}>{children}</span>;
}

export function playerTone(id: string): 'p1' | 'p2' {
  return id === 'p2' ? 'p2' : 'p1';
}
