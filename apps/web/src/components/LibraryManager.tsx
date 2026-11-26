import { useEffect, useMemo, useRef, useState } from 'react';
import { filesFromDrop } from '../music/folderImport';
import { AiCleanup } from './AiCleanup';
import { DeezerPanel } from './DeezerPanel';
import { folders as folderList, useLibrary, type LibTrack } from '../store/library';
import { Button, Pill } from './ui';

const ACCEPT = 'audio/*,.mp3,.m4a,.aac,.ogg,.oga,.opus,.wav,.flac,.webm';

function splitList(s: string): string[] {
  return s.split(',').map((x) => x.trim()).filter(Boolean);
}

function TrackRow({ t }: { t: LibTrack }) {
  const update = useLibrary((s) => s.updateTrack);
  const remove = useLibrary((s) => s.removeTrack);
  const [open, setOpen] = useState(false);
  return (
    <li className={`rounded-2xl border p-3 ${t.needsReview ? 'border-gold/50 bg-gold/5' : 'border-line bg-bg/40'}`}>
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="block">
          <span className="text-xs text-mute">Artist</span>
          <input value={t.artist} maxLength={200} onChange={(e) => update(t.id, { artist: e.target.value })} className="w-full rounded-lg border border-line bg-bg px-3 py-2 focus:border-accent focus:outline-none" aria-label={`Artist for ${t.fileName ?? t.id}`} />
        </label>
        <label className="block">
          <span className="text-xs text-mute">Tittel</span>
          <input value={t.title} maxLength={200} onChange={(e) => update(t.id, { title: e.target.value })} className="w-full rounded-lg border border-line bg-bg px-3 py-2 focus:border-accent focus:outline-none" aria-label={`Tittel for ${t.fileName ?? t.id}`} />
        </label>
        <div className="flex gap-2">
          <Button size="sm" variant="subtle" onClick={() => setOpen(!open)} aria-expanded={open}>
            Mer
          </Button>
          <Button size="sm" variant="subtle" onClick={() => remove(t.id)} aria-label={`Fjern ${t.title || t.fileName}`}>
            ✕
          </Button>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-mute">
        {t.source === 'demo' ? <Pill tone="accent">Demo</Pill> : <span className="truncate">{t.fileName}</span>}
        {!t.available && <Pill tone="bad">Filen må velges på nytt</Pill>}
        {t.needsReview && <Pill tone="gold">Mangler artist eller tittel</Pill>}
        {t.categories.map((c) => (
          <Pill key={c}>{c}</Pill>
        ))}
      </div>
      {open && (
        <>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <label className="block">
            <span className="text-xs text-mute">Godkjente alternative artistnavn (komma)</span>
            <input defaultValue={t.artistAliases.join(', ')} onBlur={(e) => update(t.id, { artistAliases: splitList(e.target.value) })} className="w-full rounded-lg border border-line bg-bg px-3 py-2" />
          </label>
          <label className="block">
            <span className="text-xs text-mute">Godkjente alternative titler (komma)</span>
            <input defaultValue={t.titleAliases.join(', ')} onBlur={(e) => update(t.id, { titleAliases: splitList(e.target.value) })} className="w-full rounded-lg border border-line bg-bg px-3 py-2" />
          </label>
          <label className="block">
            <span className="text-xs text-mute">Kategorier (komma, f.eks. Rock, Norsk)</span>
            <input defaultValue={t.categories.join(', ')} onBlur={(e) => update(t.id, { categories: splitList(e.target.value) })} className="w-full rounded-lg border border-line bg-bg px-3 py-2" />
          </label>
        </div>
        </>
      )}
    </li>
  );
}

export function LibraryManager() {
  const { tracks, importing, importProgress, lastImport, importFiles, addDemo, removeDemo, clearLocal, removeFolder } = useLibrary();
  const folders = folderList(tracks);
  const hasLocal = tracks.some((t) => t.source === 'local');
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  // `webkitdirectory` (supported by Chrome, Edge, Firefox and Safari) is not in React's typings.
  useEffect(() => {
    folderInput.current?.setAttribute('webkitdirectory', '');
    folderInput.current?.setAttribute('directory', '');
  }, []);
  const [filter, setFilter] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const hasDemo = tracks.some((t) => t.source === 'demo');
  const missing = tracks.filter((t) => !t.available).length;
  const review = tracks.filter((t) => t.needsReview).length;
  const ready = tracks.filter((t) => t.available && !t.needsReview).length;

  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = f ? tracks.filter((t) => `${t.artist} ${t.title} ${t.fileName ?? ''} ${t.categories.join(' ')}`.toLowerCase().includes(f)) : tracks;
    // Tracks needing attention first
    return [...list].sort((a, b) => Number(b.needsReview) - Number(a.needsReview));
  }, [tracks, filter]);
  const shown = showAll ? visible : visible.slice(0, 30);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Pill tone={ready > 0 ? 'good' : 'bad'}>
          <span data-testid="ready-count">{ready}</span> låter klare
        </Pill>
        {review > 0 && <Pill tone="gold">{review} mangler artist/tittel</Pill>}
        {missing > 0 && <Pill tone="bad">{missing} filer må velges på nytt</Pill>}
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const dt = e.dataTransfer;
          void filesFromDrop(dt).then((files) => importFiles(files, { folder: true }));
        }}
        className={`flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed p-6 text-center transition ${dragOver ? 'border-accent bg-accent/10' : 'border-line'}`}
      >
        <p className="font-semibold">{hasLocal ? 'Legg til flere mapper – de kommer i tillegg til de du har' : 'Velg en mappe med musikk – alle undermapper tas med'}</p>
        <p className="text-sm text-mute">
          Velg én mappe om gangen, eller dra flere mapper hit samtidig. MP3, M4A, OGG, WAV, FLAC m.m. Andre filer (bilder, spillelister) hoppes over. Filene blir på denne maskinen – de lastes ikke opp. Artist og tittel leses fra ID3-tagger eller filnavnet.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="primary" onClick={() => folderInput.current?.click()} disabled={importing} data-testid="import-folder">
            📁 {hasLocal ? 'Legg til en mappe til' : 'Velg mappe'}
          </Button>
          <Button onClick={() => input.current?.click()} disabled={importing} data-testid="import-files">
            🎵 Velg enkeltfiler
          </Button>
          {hasDemo ? (
            <Button onClick={removeDemo}>Fjern demomusikk</Button>
          ) : (
            <Button onClick={addDemo} data-testid="add-demo">
              ✨ Bruk demomusikk
            </Button>
          )}
          {tracks.some((t) => t.source === 'local') && (
            <Button variant="subtle" onClick={clearLocal}>
              Tøm egne låter
            </Button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPT}
          className="sr-only"
          data-testid="file-input"
          onChange={(e) => {
            const f = [...(e.target.files ?? [])];
            e.target.value = '';
            if (f.length) void importFiles(f);
          }}
        />
        <input
          ref={folderInput}
          type="file"
          multiple
          className="sr-only"
          data-testid="folder-input"
          aria-label="Velg mappe med musikk"
          onChange={(e) => {
            const f = [...(e.target.files ?? [])];
            e.target.value = '';
            if (f.length) void importFiles(f, { folder: true });
          }}
        />
        {folders.length > 0 && (
          <div className="flex w-full flex-wrap justify-center gap-2" aria-label="Mapper i biblioteket" data-testid="folder-list">
            {folders.map((f) => (
              <span key={f.name || '_files'} className="inline-flex items-center gap-1 rounded-full bg-line/60 py-1 pl-3 pr-1 text-sm">
                {f.name ? `📁 ${f.name}` : '🎵 Enkeltfiler'} <span className="text-mute">({f.count})</span>
                <button
                  type="button"
                  className="ml-1 cursor-pointer rounded-full px-2 py-0.5 text-mute hover:bg-bad/20 hover:text-bad"
                  aria-label={`Fjern ${f.name || 'enkeltfilene'} fra biblioteket`}
                  onClick={() => removeFolder(f.name)}
                >
                  ✕
                </button>
              </span>
            ))}
          </div>
        )}
        {importProgress && (
          <p role="status" className="text-sm">
            Leser metadata … {importProgress.done}/{importProgress.total}
          </p>
        )}
        {lastImport && !importing && (
          <p role="status" className="text-sm text-mute">
            {lastImport.added} nye låter, {lastImport.updated} gjenfunnet
            {lastImport.skipped > 0 && `, ${lastImport.skipped} andre filer hoppet over`}
            {lastImport.overLimit > 0 && `. Biblioteket er fullt – ${lastImport.overLimit} låter ble ikke tatt med`}
            {lastImport.rejected.length > 0 && `, ${lastImport.rejected.length} avvist (${lastImport.rejected.slice(0, 3).map((r) => `${r.name}: ${r.reason}`).join('; ')})`}
          </p>
        )}
      </div>

      <DeezerPanel />

      <AiCleanup />

      {tracks.length > 0 && (
        <div className="mt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-mute">Kontroller at artist og tittel stemmer – dette er fasiten. (Vises aldri under spillet.)</p>
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Søk i samlingen" aria-label="Søk i samlingen" className="rounded-lg border border-line bg-bg px-3 py-2 text-sm" />
          </div>
          <ul className="max-h-[28rem] space-y-2 overflow-y-auto pr-1">
            {shown.map((t) => (
              <TrackRow key={t.id} t={t} />
            ))}
          </ul>
          {visible.length > shown.length && (
            <Button size="sm" variant="subtle" className="mt-2" onClick={() => setShowAll(true)}>
              Vis alle {visible.length}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
