import { useEffect, useState } from 'react';
import { eligibleBuzzers, openParts } from '@musikkduellen/shared';
import { act, joinAsPlayer, useRoom } from '../net/client';
import { Button, TextInput } from '../components/ui';

/**
 * Phone view: pick a player, then use the phone as a big buzzer (and optionally to type answers).
 * Phones never play music – only the host screen does.
 */
export function PhonePage({ code }: { code: string }) {
  const state = useRoom((s) => s.state);
  const session = useRoom((s) => s.session);
  const connection = useRoom((s) => s.connection);
  const kicked = useRoom((s) => s.kicked);
  const [err, setErr] = useState<string | null>(null);
  const [artist, setArtist] = useState('');
  const [title, setTitle] = useState('');
  const [film, setFilm] = useState('');

  useEffect(() => {
    void joinAsPlayer(code).then((r) => {
      if (!r.ok && r.error === 'NO_ROOM') setErr(r.message);
    });
  }, [code]);

  const me = session?.kind === 'player' ? session.playerId : null;
  const match = state?.match ?? null;
  const round = match?.round ?? null;
  const players = match?.players ?? state?.players ?? [];
  const meP = players.find((p) => p.id === me);
  const color = me === 'p2' ? 'var(--color-p2)' : 'var(--color-p1)';
  const responderKey = round ? `${round.id}:${round.responder}` : '';

  useEffect(() => {
    setArtist('');
    setTitle('');
    setFilm('');
  }, [responderKey]);

  if (err) {
    return (
      <Center>
        <h1 className="text-3xl font-black">Fant ikke rommet</h1>
        <p className="text-mute">{err}</p>
        <Button variant="primary" onClick={() => (window.location.href = '/spill')}>Prøv en annen kode</Button>
      </Center>
    );
  }

  if (!state) return <Center><p className="text-xl text-mute">Kobler til rom {code} …</p></Center>;

  if (!me) {
    return (
      <Center>
        <p className="text-sm uppercase tracking-[0.3em] text-mute">Rom {state.code}</p>
        <h1 className="text-3xl font-black">Hvem er du?</h1>
        {kicked && <p className="text-gold">{kicked}</p>}
        <div className="grid w-full max-w-sm gap-4">
          {players.map((p) => {
            const slot = state.slots.find((s) => s.playerId === p.id);
            return (
              <Button
                key={p.id}
                size="xl"
                variant={p.id === 'p2' ? 'p2' : 'p1'}
                disabled={slot?.claimed}
                onClick={async () => {
                  const r = await joinAsPlayer(code, p.id);
                  if (!r.ok) setErr(null);
                }}
                data-testid={`claim-${p.id}`}
              >
                {p.name} {slot?.claimed ? '(tatt)' : ''}
              </Button>
            );
          })}
        </div>
        <p className="max-w-sm text-center text-sm text-mute">Er en plass tatt ved en feil, kan verten frigjøre den fra oppsettsiden.</p>
      </Center>
    );
  }

  const canBuzz = !!match && eligibleBuzzers(match as never).includes(me);
  const myTurn = round?.status === 'answering' && round.responder === me;
  const other = players.find((p) => p.id !== me);
  const parts = round ? openParts(round) : [];

  let status = 'Venter på at quizen starter …';
  if (match?.phase === 'matchOver') status = match.winner === me ? '🏆 Du vant Musikkduellen!' : `${players.find((p) => p.id === match.winner)?.name} vant.`;
  else if (match?.phase === 'setOver') status = match.lastSetWinner === me ? 'Du vant settet! 🎉' : 'Settet er over.';
  else if (round?.status === 'answering') status = myTurn ? 'Du har ordet – svar høyt eller skriv!' : `${other?.name} svarer …`;
  else if (round?.status === 'open') status = canBuzz ? (round.attempted.length ? 'Du kan stjele poeng!' : 'Trykk når du vet svaret!') : 'Du har svart på denne låten.';
  else if (round?.status === 'review' || round?.status === 'complete') status = 'Fasit vises på storskjermen.';

  const buzz = () => {
    if (!round || !canBuzz) return;
    navigator.vibrate?.(80);
    void act('game:buzz', { roundId: round.id, playerId: me });
  };

  return (
    <div className="flex min-h-full flex-col items-center gap-5 p-4 pb-8 text-center" style={{ background: `radial-gradient(120% 60% at 50% 0%, color-mix(in oklab, ${color} 25%, transparent), var(--color-bg) 70%)` }}>
      <header className="flex w-full items-center justify-between text-sm text-mute">
        <span>Rom {state.code}</span>
        <span>{connection === 'online' ? (state.hostConnected ? '● Tilkoblet' : '● Venter på verten') : '○ Kobler til igjen …'}</span>
      </header>
      <h1 className="text-4xl font-black" style={{ color }}>{meP?.name}</h1>
      {match && (
        <p className="tabular text-2xl font-bold">
          {players.map((p) => `${p.name} ${match.points[p.id] ?? 0}`).join('  ·  ')}
          {match.config.mode === 'volley' && <span className="block text-base text-mute">Sett: {players.map((p) => match.setsWon[p.id] ?? 0).join(' – ')}</span>}
        </p>
      )}
      <p className="min-h-[3rem] text-xl font-semibold" role="status" aria-live="polite" data-testid="phone-status">{status}</p>

      {myTurn && round ? (
        <div className="w-full max-w-md space-y-3 text-left">
          {parts.includes('artist') && <TextInput id="ph-artist" label="Artist" value={artist} onChange={setArtist} />}
          {parts.includes('title') && <TextInput id="ph-title" label="Låttittel" value={title} onChange={setTitle} />}
          {parts.includes('film') && <TextInput id="ph-film" label="Film" value={film} onChange={setFilm} />}
          <div className="flex gap-3">
            <Button
              size="lg"
              className="flex-1"
              variant={me === 'p2' ? 'p2' : 'p1'}
              onClick={() => void act('game:answer', { roundId: round.id, playerId: me, artist, title, film: film || undefined, source: 'typed' })}
              data-testid="phone-submit"
            >
              Send svar
            </Button>
            <Button size="lg" variant="subtle" onClick={() => void act('game:pass', { roundId: round.id, playerId: me })}>Stå over</Button>
          </div>
          <p className="text-sm text-mute">Du kan også svare høyt – verten skriver eller mikrofonen fanger det opp.</p>
        </div>
      ) : (
        <button
          type="button"
          onClick={buzz}
          disabled={!canBuzz}
          data-testid="phone-buzz"
          aria-label={`Buzzer for ${meP?.name}`}
          className="aspect-square w-[min(80vw,24rem)] cursor-pointer rounded-full text-5xl font-black text-bg transition active:scale-90 disabled:cursor-not-allowed disabled:opacity-25"
          style={{ background: `radial-gradient(circle at 35% 30%, color-mix(in oklab, ${color} 55%, white), ${color} 55%)`, boxShadow: canBuzz ? `0 0 80px -10px ${color}` : 'none' }}
        >
          BUZZ!
        </button>
      )}
      <Button size="sm" variant="subtle" onClick={() => useRoom.setState({ session: { kind: 'player', code, playerId: null, playerToken: null } })}>
        Bytt spiller
      </Button>
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-full flex-col items-center justify-center gap-5 p-6 text-center">{children}</div>;
}

export function JoinCodePage() {
  const [code, setCode] = useState('');
  const go = () => {
    const c = code.trim().toUpperCase();
    if (c.length >= 4) window.location.href = `/spill/${c}`;
  };
  return (
    <Center>
      <h1 className="text-4xl font-black">Bli med i Musikkduellen</h1>
      <div className="w-full max-w-xs">
        <TextInput id="join-code" label="Romkode" value={code} onChange={(v) => setCode(v.toUpperCase())} maxLength={6} onEnter={go} autoFocus />
      </div>
      <Button variant="primary" size="lg" onClick={go}>Bli med</Button>
    </Center>
  );
}
