import { useEffect, useMemo, useRef, useState } from 'react';
import { detectName, parseUtterance, type Player } from '@musikkduellen/shared';
import { checkSpeechSupport, startMicLevel } from '../speech/micTest';
import { getSpeechProvider } from '../audio/runtime';
import { Button, Pill } from './ui';

/** Lets the players test microphone level and speech recognition before the match. */
export function MicTest({ players, lang }: { players: Player[]; lang: string }) {
  const support = useMemo(() => checkSpeechSupport(), []);
  const [level, setLevel] = useState(0);
  const [micErr, setMicErr] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const stopMic = useRef<null | (() => void)>(null);

  useEffect(() => () => stopMic.current?.(), []);

  const toggleMic = async () => {
    if (stopMic.current) {
      stopMic.current();
      stopMic.current = null;
      setLevel(0);
      return;
    }
    try {
      setMicErr(null);
      stopMic.current = await startMicLevel(setLevel);
    } catch (e) {
      setMicErr((e as Error).message);
    }
  };

  useEffect(() => {
    if (!listening) return;
    const p = getSpeechProvider();
    p.setLang(lang);
    const off = p.onResult((r) => setHeard(r.transcript));
    void p.start().catch((e: Error) => setMicErr(e.message));
    return () => {
      off();
      p.stop();
    };
  }, [listening, lang]);

  const name = heard ? detectName(heard, players) : null;
  const parsed = heard ? parseUtterance(heard) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Pill tone={support.secureContext ? 'good' : 'bad'}>{support.secureContext ? 'Sikker tilkobling' : 'Ikke HTTPS'}</Pill>
        <Pill tone={support.recognition ? 'good' : 'bad'}>{support.recognition ? 'Talegjenkjenning støttes' : 'Ingen talegjenkjenning'}</Pill>
        <Pill tone={support.synthesis ? 'good' : 'mute'}>{support.synthesis ? (support.norwegianVoice ? 'Norsk stemme funnet' : 'Talesyntese (uten norsk stemme)') : 'Ingen talesyntese'}</Pill>
      </div>
      {support.advice.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-mute">
          {support.advice.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => void toggleMic()} disabled={!support.mediaDevices}>
          {stopMic.current ? 'Stopp mikrofontest' : '🎙️ Test mikrofonnivå'}
        </Button>
        <div className="h-4 w-48 overflow-hidden rounded-full bg-line" role="meter" aria-label="Mikrofonnivå" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
          <div className="h-full bg-good transition-[width] duration-75" style={{ width: `${Math.min(100, level * 140)}%` }} />
        </div>
      </div>

      {support.recognition && (
        <div className="rounded-2xl bg-bg/60 p-4">
          <Button variant={listening ? 'danger' : 'primary'} onClick={() => setListening(!listening)} data-testid="speech-test">
            {listening ? 'Stopp taletest' : '🗣️ Test talegjenkjenning'}
          </Button>
          <p className="mt-3 text-sm text-mute">
            Si for eksempel «{players[0]?.name}!» eller «Artisten er U2, og låten heter One».
          </p>
          {heard && (
            <div className="mt-3 space-y-1" aria-live="polite">
              <p>
                Hørte: <q className="text-gold">{heard}</q>
              </p>
              <p className="text-sm">
                Navn: {name ? <strong>{players.find((p) => p.id === name.playerId)?.name}</strong> : <span className="text-mute">ikke gjenkjent</span>}
                {parsed && parsed.confidence !== 'none' && (
                  <>
                    {' '}· Artist: <strong>{parsed.artist || '–'}</strong> · Tittel: <strong>{parsed.title || '–'}</strong>
                  </>
                )}
              </p>
            </div>
          )}
        </div>
      )}
      {micErr && (
        <p role="alert" className="text-bad">
          {micErr}
        </p>
      )}
      <p className="text-xs text-mute">
        Personvern: Lyd tas ikke opp eller lagres av Musikkduellen. I Chrome og Edge sendes lyden til nettleserleverandørens talegjenkjenningstjeneste mens mikrofonen er på. Navnet som roper, avgjør hvem som får ordet – appen kjenner ikke igjen stemmer.
      </p>
    </div>
  );
}
