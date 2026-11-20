import { useEffect, useRef, useState } from 'react';
import { cleanupErrorText, getSampler, suggestCleanup, type CleanupSuggestion } from '../music/aiCleanup';
import { useLibrary } from '../store/library';
import { Button, Pill } from './ui';

interface Change extends CleanupSuggestion {
  before: { artist: string; title: string; film?: string };
  accept: boolean;
}

/**
 * «Kvalitetssikre med Claude»: suggests the canonical artist / title / film for messy MP3 tags.
 * Nothing changes until the user ticks the suggestions and presses «Bruk».
 */
export function AiCleanup() {
  const tracks = useLibrary((s) => s.tracks);
  const updateTrack = useLibrary((s) => s.updateTrack);
  const [available, setAvailable] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [changes, setChanges] = useState<Change[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    let alive = true;
    void getSampler().then((s) => alive && setAvailable(!!s));
    return () => {
      alive = false;
    };
  }, []);

  const local = tracks.filter((t) => t.source === 'local');
  if (!available || local.length === 0) return null;

  const run = async () => {
    const ctl = new AbortController();
    abort.current = ctl;
    setRunning(true);
    setMessage(null);
    setChanges(null);
    setProgress({ done: 0, total: local.length });
    try {
      const items = local.map((t) => ({ id: t.id, fileName: t.fileName, artist: t.artist, title: t.title, film: t.film }));
      const out = await suggestCleanup(items, { signal: ctl.signal, onProgress: (done, total) => setProgress({ done, total }) });
      const byId = new Map(local.map((t) => [t.id, t]));
      const diff: Change[] = [];
      for (const s of out) {
        const t = byId.get(s.id);
        if (!t) continue;
        const filmChanged = !!s.film && s.film !== (t.film ?? '');
        if (s.artist !== t.artist || s.title !== t.title || filmChanged) {
          diff.push({ ...s, film: filmChanged ? s.film : (t.film ?? null), before: { artist: t.artist, title: t.title, film: t.film }, accept: s.confidence !== 'low' });
        }
      }
      setChanges(diff);
      setMessage(diff.length ? null : 'Claude fant ingenting å rette. Metadataene ser bra ut!');
    } catch (e) {
      setMessage(cleanupErrorText((e as { code?: string }).code));
    } finally {
      setRunning(false);
      setProgress(null);
      abort.current = null;
    }
  };

  const apply = () => {
    if (!changes) return;
    let n = 0;
    for (const c of changes) {
      if (!c.accept) continue;
      updateTrack(c.id, { artist: c.artist, title: c.title, ...(c.film ? { film: c.film } : {}) });
      n++;
    }
    setChanges(null);
    setMessage(`${n} låter oppdatert.`);
  };

  const accepted = changes?.filter((c) => c.accept).length ?? 0;

  return (
    <div className="mt-4 rounded-2xl border border-accent/40 bg-accent/5 p-4" data-testid="ai-cleanup">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold">✨ Kvalitetssikre med Claude</p>
          <p className="text-sm text-mute">
            Claude foreslår riktig artist, låttittel og film ut fra filnavnene. Du ser alle endringer før noe lagres. Bruker din egen Claude-konto; første gang spør siden om lov.
          </p>
        </div>
        {running ? (
          <Button variant="danger" onClick={() => abort.current?.abort()}>
            Stopp
          </Button>
        ) : (
          <Button variant="primary" onClick={() => void run()} data-testid="ai-cleanup-run">
            Sjekk {local.length} låter
          </Button>
        )}
      </div>
      {progress && (
        <p role="status" className="mt-2 text-sm">
          Claude tenker … {progress.done}/{progress.total} låter sjekket (dette kan ta litt tid)
        </p>
      )}
      {message && (
        <p role="status" className="mt-2 text-sm text-gold">
          {message}
        </p>
      )}
      {changes && changes.length > 0 && (
        <div className="mt-3">
          <p className="mb-2 text-sm">
            {changes.length} forslag. Haket av = blir brukt. Usikre forslag er ikke haket av.
          </p>
          <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {changes.map((c, i) => (
              <li key={c.id} className="flex items-start gap-3 rounded-xl bg-bg/60 p-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-1 h-5 w-5 accent-[var(--color-accent)]"
                  checked={c.accept}
                  aria-label={`Bruk forslaget ${c.artist} – ${c.title}`}
                  onChange={(e) => setChanges(changes.map((x, j) => (j === i ? { ...x, accept: e.target.checked } : x)))}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-mute line-through decoration-mute/50">
                    {c.before.artist || '–'} – {c.before.title || '–'}
                    {c.before.film ? ` (🎬 ${c.before.film})` : ''}
                  </p>
                  <p className="font-semibold">
                    {c.artist} – {c.title}
                    {c.film ? <span className="text-accent"> · 🎬 {c.film}</span> : null}
                  </p>
                </div>
                <Pill tone={c.confidence === 'high' ? 'good' : c.confidence === 'medium' ? 'gold' : 'bad'}>
                  {c.confidence === 'high' ? 'sikker' : c.confidence === 'medium' ? 'ganske sikker' : 'usikker'}
                </Pill>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" onClick={apply} disabled={accepted === 0} data-testid="ai-cleanup-apply">
              Bruk {accepted} endringer
            </Button>
            <Button variant="subtle" onClick={() => setChanges(null)}>
              Avbryt
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
