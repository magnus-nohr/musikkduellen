import { useState } from 'react';
import {
  artistTopTracks,
  chartTracks,
  DEEZER_THEMES,
  deezerAvailable,
  playlistTracks,
  searchArtists,
  searchPlaylists,
  type DeezerArtist,
  type DeezerPlaylist,
  type DeezerTrack,
} from '../music/deezer';
import { collections, useLibrary } from '../store/library';
import { Button, Pill } from './ui';

/**
 * «Kjente låter fra Deezer»: for players without their own music. Adds 30-second previews of
 * well-known songs as named collections. Free and non-commercial; Deezer is credited.
 */
export function DeezerPanel() {
  const tracks = useLibrary((s) => s.tracks);
  const addDeezerTracks = useLibrary((s) => s.addDeezerTracks);
  const removeCollection = useLibrary((s) => s.removeCollection);
  const [kind, setKind] = useState<'playlist' | 'artist'>('playlist');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [playlists, setPlaylists] = useState<DeezerPlaylist[] | null>(null);
  const [artists, setArtists] = useState<DeezerArtist[] | null>(null);
  const cols = collections(tracks);

  if (!deezerAvailable()) {
    return (
      <div className="mt-4 rounded-2xl border border-line bg-bg/40 p-4 text-sm text-mute" data-testid="deezer-unavailable">
        🎧 <strong className="text-ink">Kjente låter uten egne filer?</strong> Bruk nettversjonen på{' '}
        <span className="text-ink">magnus-nohr.github.io/musikkduellen</span> – der kan du hente 30-sekunders lydklipp av kjente låter fra Deezer. Denne claude.ai-siden får ikke kontakte andre nettsteder.
      </div>
    );
  }

  const run = async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    setBusy(true);
    setMessage(null);
    try {
      return await fn();
    } catch (e) {
      setMessage((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const search = async (query: string, as: 'playlist' | 'artist' = kind) => {
    if (!query.trim()) return;
    setText(query);
    setKind(as);
    if (as === 'playlist') {
      setArtists(null);
      const r = await run(() => searchPlaylists(query));
      if (r) {
        setPlaylists(r);
        if (!r.length) setMessage('Fant ingen spillelister. Prøv et annet søkeord.');
      }
    } else {
      setPlaylists(null);
      const r = await run(() => searchArtists(query));
      if (r) {
        setArtists(r);
        if (!r.length) setMessage('Fant ingen artister med det navnet.');
      }
    }
  };

  const add = async (load: () => Promise<DeezerTrack[]>, name: string) => {
    const list = await run(load);
    if (!list) return;
    const n = addDeezerTracks(list, name);
    setMessage(list.length ? `La til ${n} nye låter fra «${name}»${n < list.length ? ` (${list.length - n} fantes fra før)` : ''}.` : 'Ingen av låtene hadde lydklipp.');
  };

  return (
    <div className="mt-4 rounded-2xl border border-accent/40 bg-accent/5 p-4" data-testid="deezer-panel">
      <p className="font-semibold">🎧 Kjente låter fra Deezer</p>
      <p className="text-sm text-mute">
        Har du ikke musikk selv? Hent 30-sekunders lydklipp av kjente låter. Artist og tittel kommer fra Deezer, så fasiten blir riktig. Krever internett. Gratis og ikke-kommersielt – lydklipp fra Deezer.
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="primary" disabled={busy} onClick={() => void add(chartTracks, 'Topplisten nå')} data-testid="deezer-chart">
          🔥 Topplisten nå
        </Button>
        {DEEZER_THEMES.map((t) => (
          <Button key={t} size="sm" disabled={busy} onClick={() => void search(t, 'playlist')}>
            {t}
          </Button>
        ))}
      </div>

      <form
        className="mt-3 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void search(text);
        }}
      >
        <select value={kind} onChange={(e) => setKind(e.target.value as 'playlist' | 'artist')} className="rounded-lg border border-line bg-bg px-3 py-2" aria-label="Søk etter">
          <option value="playlist">Spilleliste</option>
          <option value="artist">Artist</option>
        </select>
        <input
          id="deezer-search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={kind === 'playlist' ? 'f.eks. 80-tallet, norsk pop, julesanger' : 'f.eks. a-ha, Queen, Sissel'}
          className="min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 py-2"
          aria-label="Søk på Deezer"
        />
        <Button size="sm" variant="primary" disabled={busy || !text.trim()} data-testid="deezer-search-btn" onClick={() => void search(text)}>
          Søk
        </Button>
      </form>

      {busy && <p role="status" className="mt-2 text-sm">Henter fra Deezer …</p>}
      {message && <p role="status" className="mt-2 text-sm text-gold" data-testid="deezer-message">{message}</p>}

      {playlists && playlists.length > 0 && (
        <ul className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1" data-testid="deezer-results">
          {playlists.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-xl bg-bg/60 p-2">
              {p.picture && <img src={p.picture} alt="" className="h-12 w-12 rounded-lg" loading="lazy" />}
              <span className="min-w-0 flex-1 truncate">
                {p.title} <span className="text-mute">· {p.nbTracks} låter</span>
              </span>
              <Button size="sm" disabled={busy} onClick={() => void add(() => playlistTracks(p.id, p.nbTracks), p.title)}>
                Legg til
              </Button>
            </li>
          ))}
        </ul>
      )}
      {artists && artists.length > 0 && (
        <ul className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1" data-testid="deezer-results">
          {artists.map((a) => (
            <li key={a.id} className="flex items-center gap-3 rounded-xl bg-bg/60 p-2">
              {a.picture && <img src={a.picture} alt="" className="h-12 w-12 rounded-full" loading="lazy" />}
              <span className="min-w-0 flex-1 truncate">
                {a.name} <span className="text-mute">· {a.nbFan.toLocaleString('nb-NO')} fans</span>
              </span>
              <Button size="sm" disabled={busy} onClick={() => void add(() => artistTopTracks(a.id), a.name)}>
                Legg til topp 30
              </Button>
            </li>
          ))}
        </ul>
      )}

      {cols.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2" data-testid="deezer-collections">
          {cols.map((c) => (
            <span key={c.name} className="inline-flex items-center gap-1 rounded-full bg-line/60 py-1 pl-3 pr-1 text-sm">
              🎧 {c.name} <span className="text-mute">({c.count})</span>
              <button type="button" className="ml-1 cursor-pointer rounded-full px-2 py-0.5 text-mute hover:bg-bad/20 hover:text-bad" aria-label={`Fjern ${c.name}`} onClick={() => removeCollection(c.name)}>
                ✕
              </button>
            </span>
          ))}
          <Pill>Velg samlinger under «Kategori» for å spille bare dem</Pill>
        </div>
      )}
    </div>
  );
}
