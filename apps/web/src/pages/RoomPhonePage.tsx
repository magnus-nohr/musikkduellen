import { useEffect, useRef, useState } from 'react';
import { getRoom, isHost, isPhone, type HostPresence, type PhonePresence, type RoomNs, type RoomPeer } from '../net/phoneLink';
import { load, save } from '../lib/storage';
import { Button, TextInput } from '../components/ui';

/**
 * Phone page of the published claude.ai version («…#telefon-CODE»): choose a player, then a big buzzer.
 * Talks to the PC through the page's realtime room; the PC decides who gets the floor.
 */
export function RoomPhonePage({ code: wanted }: { code: string }) {
  const [room, setRoom] = useState<RoomNs | null | undefined>(undefined);
  const [peers, setPeers] = useState<readonly RoomPeer[]>([]);
  const [player, setPlayer] = useState<string | null>(load<string | null>('md.phone.player', null));
  const [artist, setArtist] = useState('');
  const [title, setTitle] = useState('');
  const counters = useRef({ buzz: 0, answer: 0 });

  useEffect(() => {
    let off: (() => void) | null = null;
    void getRoom().then((r) => {
      setRoom(r);
      if (r) off = r.onPeers(({ peers: ps }) => setPeers(ps));
    });
    return () => off?.();
  }, []);

  // The PC this phone belongs to: the one with the code from the QR link, else the most recent PC.
  const hosts = peers.filter((p) => isHost(p, wanted || undefined) && !p.sameTab).sort((a, b) => b.updatedAt - a.updatedAt);
  const host = hosts[0];
  const hp = host?.presence as HostPresence | undefined;
  const code = hp?.code ?? wanted;
  const snap = hp?.snap;

  useEffect(() => {
    if (!room || !code) return;
    void room.presence({ md: 'phone', code, player, buzz: counters.current.buzz, buzzRound: null, answer: null } satisfies PhonePresence).catch(() => undefined);
  }, [room, code, player]);

  const roundKey = `${snap?.roundId}:${snap?.responder}`;
  useEffect(() => {
    setArtist('');
    setTitle('');
  }, [roundKey]);

  if (room === undefined) return <Center><p className="text-xl text-mute">Kobler til …</p></Center>;
  if (room === null) {
    return (
      <Center>
        <h1 className="text-3xl font-black">Kan ikke koble til</h1>
        <p className="max-w-sm text-mute">
          Telefonen må være logget inn på claude.ai, og Musikkduellen-siden må være delt med deg (be verten dele den via Del-menyen). Åpne lenken i nettleseren på telefonen.
        </p>
      </Center>
    );
  }
  if (!snap) {
    return (
      <Center>
        <h1 className="text-3xl font-black">Venter på PC-en …</h1>
        <p className="max-w-sm text-mute">Åpne Musikkduellen på PC-en {wanted ? `(kode ${wanted})` : ''}. Telefonen kobler seg til automatisk.</p>
      </Center>
    );
  }

  const takenBy = (pid: string) => peers.some((p) => !p.sameTab && isPhone(p, code) && (p.presence as Partial<PhonePresence>).player === pid);

  if (!player || !snap.names[player]) {
    return (
      <Center>
        <h1 className="text-3xl font-black">Hvem er du?</h1>
        <div className="grid w-full max-w-sm gap-4">
          {Object.entries(snap.names).map(([pid, name]) => (
            <Button
              key={pid}
              size="xl"
              variant={pid === 'p2' ? 'p2' : 'p1'}
              data-testid={`phone-claim-${pid}`}
              onClick={() => {
                setPlayer(pid);
                save('md.phone.player', pid);
              }}
            >
              {name} {takenBy(pid) ? '(har telefon)' : ''}
            </Button>
          ))}
        </div>
      </Center>
    );
  }

  const me = player;
  const color = me === 'p2' ? 'var(--color-p2)' : 'var(--color-p1)';
  const canBuzz = snap.status === 'open' && snap.eligible.includes(me);
  const myTurn = snap.status === 'answering' && snap.responder === me;
  const other = Object.entries(snap.names).find(([pid]) => pid !== me)?.[1] ?? '';

  let status = 'Venter på at quizen starter …';
  if (snap.phase === 'matchOver') status = snap.winner === me ? '🏆 Du vant Musikkduellen!' : `${snap.names[snap.winner ?? ''] ?? ''} vant.`;
  else if (snap.phase === 'setOver') status = snap.lastSetWinner === me ? 'Du vant settet! 🎉' : 'Settet er over.';
  else if (snap.status === 'answering') status = myTurn ? 'Du har ordet – si svaret høyt!' : `${other} svarer …`;
  else if (snap.status === 'open') status = canBuzz ? 'Trykk når du kan låten!' : 'Du har svart på denne låten.';
  else if (snap.status === 'review' || snap.status === 'complete') status = 'Fasit vises på storskjermen.';

  const buzz = () => {
    if (!canBuzz || !snap.roundId) return;
    navigator.vibrate?.(80);
    counters.current.buzz += 1;
    void room.presence({ buzz: counters.current.buzz, buzzRound: snap.roundId }).catch(() => undefined);
  };
  const sendAnswer = () => {
    if (!snap.roundId) return;
    counters.current.answer += 1;
    void room.presence({ answer: { n: counters.current.answer, roundId: snap.roundId, artist, title } }).catch(() => undefined);
  };

  return (
    <div className="flex min-h-full flex-col items-center gap-5 p-4 pb-8 text-center" style={{ background: `radial-gradient(120% 60% at 50% 0%, color-mix(in oklab, ${color} 25%, transparent), var(--color-bg) 70%)` }}>
      <header className="flex w-full items-center justify-between text-sm text-mute">
        <span>Kode {code}</span>
        <span>● Koblet til PC-en</span>
      </header>
      <h1 className="text-4xl font-black" style={{ color }}>{snap.names[me]}</h1>
      <p className="tabular text-2xl font-bold">
        {Object.entries(snap.names).map(([pid, n]) => `${n} ${snap.points[pid] ?? 0}`).join('  ·  ')}
        {snap.mode === 'volley' && <span className="block text-base text-mute">Sett: {Object.keys(snap.names).map((pid) => snap.setsWon[pid] ?? 0).join(' – ')}</span>}
      </p>
      <p className="min-h-[3rem] text-xl font-semibold" role="status" aria-live="polite" data-testid="phone-status">{status}</p>

      {myTurn ? (
        <div className="w-full max-w-md space-y-3 text-left">
          <p className="text-center text-mute">Si svaret høyt mot PC-en – eller skriv det her:</p>
          {snap.parts.includes('artist') && <TextInput id="rp-artist" label="Artist" value={artist} onChange={setArtist} />}
          {snap.parts.includes('title') && <TextInput id="rp-title" label="Låttittel" value={title} onChange={setTitle} />}
          <Button size="lg" className="w-full" variant={me === 'p2' ? 'p2' : 'p1'} onClick={sendAnswer} data-testid="room-phone-submit">
            Send skriftlig svar
          </Button>
        </div>
      ) : (
        <button
          type="button"
          onClick={buzz}
          disabled={!canBuzz}
          data-testid="room-phone-buzz"
          aria-label={`Buzzer for ${snap.names[me]}`}
          className="aspect-square w-[min(80vw,24rem)] cursor-pointer rounded-full text-5xl font-black text-bg transition active:scale-90 disabled:cursor-not-allowed disabled:opacity-25"
          style={{ background: `radial-gradient(circle at 35% 30%, color-mix(in oklab, ${color} 55%, white), ${color} 55%)`, boxShadow: canBuzz ? `0 0 80px -10px ${color}` : 'none' }}
        >
          BUZZ!
        </button>
      )}
      <Button size="sm" variant="subtle" onClick={() => { setPlayer(null); save('md.phone.player', null); }}>
        Bytt spiller
      </Button>
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-full flex-col items-center justify-center gap-5 p-6 text-center">{children}</div>;
}
