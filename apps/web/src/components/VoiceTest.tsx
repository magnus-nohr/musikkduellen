import { useEffect, useState } from 'react';
import { detectName, parseUtterance, type Player } from '@musikkduellen/shared';
import { getSpeechProvider, startListeningFromGesture } from '../audio/runtime';
import { useSettings } from '../store/settings';
import { voiceUnavailableReason } from '../speech/voiceDiagnostics';
import type { SpeechStatus } from '../speech/types';
import { Button, Pill } from './ui';

/** 'checking' while the platform answers, then whether voice control can be offered in this view. */
export function useVoiceAvailable(): 'checking' | 'yes' | 'no' {
  const [v, setV] = useState<'checking' | 'yes' | 'no'>('checking');
  useEffect(() => {
    const p = getSpeechProvider();
    let alive = true;
    void (p.ready ? p.ready() : Promise.resolve(p.isSupported())).then((ok) => alive && setV(ok ? 'yes' : 'no'));
    return () => {
      alive = false;
    };
  }, []);
  return v;
}

/**
 * Voice test for the single-screen page (platform dictation): one click starts listening,
 * and the page shows what it heard and how it interprets it.
 */
export function VoiceTest({ players, onLearn }: { players: Player[]; onLearn?: (playerId: string, phrase: string) => void }) {
  const [status, setStatus] = useState<SpeechStatus>(getSpeechProvider().status);
  const [message, setMessage] = useState<string | undefined>();
  const [heard, setHeard] = useState('');

  useEffect(() => {
    const p = getSpeechProvider();
    const offS = p.onStatus((s, m) => {
      setStatus(s);
      setMessage(m);
    });
    const offR = p.onResult((r) => setHeard(r.transcript));
    return () => {
      offS();
      offR();
    };
  }, []);

  const listening = status === 'listening' || status === 'starting';
  const name = heard ? detectName(heard, players) : null;
  const parsed = heard ? parseUtterance(heard) : null;

  return (
    <div className="mt-4 space-y-3 rounded-2xl bg-bg/60 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant={listening ? 'danger' : 'primary'}
          data-testid="voice-test"
          onClick={() => {
            const p = getSpeechProvider();
            if (listening) p.stop();
            else void p.start().catch(() => undefined); // must run synchronously inside the click
          }}
        >
          {listening ? 'Stopp lyttingen' : '🎙️ Test stemmen'}
        </Button>
        {listening && <Pill tone="good">Lytter …</Pill>}
      </div>
      <p className="text-sm text-mute">
        Si for eksempel «{players[1]?.name ?? 'Robert'}!» og deretter «Artisten er U2, og låten heter One».
      </p>
      {heard && (
        <div aria-live="polite" className="space-y-1">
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
      {heard && onLearn && (
        <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="learn-name">
          <span className="text-mute">Var dette et navn som ikke ble gjenkjent? Lær appen det:</span>
          {players.map((p) => (
            <Button key={p.id} size="sm" onClick={() => onLearn(p.id, learnablePhrase(heard))} data-testid={`learn-${p.id}`}>
              «{learnablePhrase(heard)}» = {p.name}
            </Button>
          ))}
        </div>
      )}
      {message && !listening && <p role="status" className="text-sm text-gold">{message}</p>}
    </div>
  );
}

/**
 * Shown where the player answers or in the header when voice control is off:
 * one click switches to voice and starts listening (inside the click, as the platform requires).
 */
export function VoiceSwitch({ compact = false }: { compact?: boolean }) {
  const available = useVoiceAvailable();
  if (available === 'checking') return null;
  if (available === 'no') {
    return compact ? null : <p className="text-sm text-mute" data-testid="voice-unavailable">🎙️ {voiceUnavailableReason()}</p>;
  }
  return (
    <Button
      size={compact ? 'sm' : 'md'}
      variant="primary"
      data-testid="voice-switch"
      onClick={() => {
        void startListeningFromGesture(); // first: must run synchronously inside the click
        useSettings.getState().set('answerMethod', 'voice');
      }}
    >
      🎙️ {compact ? 'Slå på stemmestyring' : 'Svar med stemmen i stedet'}
    </Button>
  );
}

/** The part of what was heard worth remembering as a name: the whole thing if short, else the first two words. */
export function learnablePhrase(heard: string): string {
  const words = heard.replace(/[.,!?]/g, ' ').split(/\s+/).filter(Boolean);
  return words.slice(0, words.length <= 2 ? words.length : 2).join(' ').toLowerCase();
}
