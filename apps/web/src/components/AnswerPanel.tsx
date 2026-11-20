import { useEffect, useRef } from 'react';
import type { PublicMatchState } from '@musikkduellen/shared';
import { openParts } from '@musikkduellen/shared';
import { act } from '../net/client';
import { useSettings } from '../store/settings';
import { useDraft } from '../store/ui';
import { Button, TextInput } from './ui';
import type { VoiceStatus } from '../hooks/useVoiceControl';
import { VoiceSwitch } from './VoiceTest';
import { voiceUnavailableReason } from '../speech/voiceDiagnostics';

/**
 * Shown on the main screen while a player has the floor. The player answers by voice
 * (in supported browsers) or by typing – and can always see and correct what the system heard.
 */
export function AnswerPanel({ match, voice }: { match: PublicMatchState; voice: VoiceStatus }) {
  const round = match.round!;
  const responder = match.players.find((p) => p.id === round.responder)!;
  const parts = openParts(round);
  const draft = useDraft((s) => s.draft);
  const autoSubmit = useSettings((s) => s.autoSubmitSpeech);
  const token = `${round.id}:${responder.id}`;
  const color = responder.id === 'p2' ? 'var(--color-p2)' : 'var(--color-p1)';

  useEffect(() => {
    if (useDraft.getState().draft?.token !== token) useDraft.getState().reset(token, responder.id);
  }, [token, responder.id]);

  const submit = () => {
    const d = useDraft.getState().draft?.token === token ? useDraft.getState().draft : null;
    void act('game:answer', {
      roundId: round.id,
      playerId: responder.id,
      artist: parts.includes('artist') ? (d?.artist ?? '').trim() : '',
      title: parts.includes('title') ? (d?.title ?? '').trim() : '',
      film: parts.includes('film') ? (d?.film ?? '').trim() : undefined,
      transcript: d?.transcript || undefined,
      source: d?.transcript && !d.edited ? 'speech' : 'typed',
    });
  };

  // The answer key sorts out artist vs title on the server, so an unsplit sentence is fine to send.
  // Only near-silence / very low recognition confidence waits for the player.
  const unclear = !!draft?.finalAt && (!draft.transcript.trim() || draft.confidence < 0.3);
  // Spoken answers are sent as soon as the speaker has been silent for 1.5 s (no extra countdown).
  // Only a draft that belongs to THIS turn may be sent (the previous round's draft lingers for one render).
  const autoKey = draft?.token === token && draft.finalAt && !draft.edited && !unclear && autoSubmit ? `${token}:${draft.finalAt}` : null;
  const sentFor = useRef<string | null>(null);
  useEffect(() => {
    if (autoKey && sentFor.current !== autoKey) {
      sentFor.current = autoKey;
      submit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoKey]);

  const edit = (field: 'artist' | 'title' | 'film') => (v: string) => useDraft.getState().patch({ [field]: v, edited: true });

  return (
    <div className="w-full max-w-2xl animate-pop rounded-[2rem] border-2 bg-panel/95 p-6 shadow-2xl backdrop-blur sm:p-[clamp(1rem,3vh,2rem)]" style={{ borderColor: color }} data-testid="answer-panel">
      <p className="text-center text-sm font-bold uppercase tracking-[0.3em] text-mute">Svarrett</p>
      <h2 className="mb-1 text-center text-4xl font-black sm:text-[clamp(1.75rem,5vh,3rem)]" style={{ color }}>
        {responder.name.toUpperCase()} SVARER!
      </h2>
      <p className="mb-3 text-center text-mute">
        {parts.includes('film')
          ? 'Hvilken film er låten fra?'
          : parts.length === 2
            ? 'Artist og låttittel – ett poeng for hver.'
            : parts[0] === 'artist'
              ? 'Bare artisten gjenstår.'
              : 'Bare låttittelen gjenstår.'}
      </p>

      {voice.enabled && (
        <div className="mb-4 rounded-2xl bg-bg/70 p-4 text-center" aria-live="polite">
          <p className="font-semibold">
            {voice.mode === 'answer' && voice.status === 'listening' ? (parts.includes('film') ? '🎙️ Lytter … si navnet på filmen' : '🎙️ Lytter … si for eksempel «Artisten er …, og låten heter …»') : '🎙️ Mikrofonen er ikke aktiv – skriv svaret'}
          </p>
          {voice.status === 'unsupported' && <p className="mt-1 text-sm text-mute">{voiceUnavailableReason()}</p>}
          {voice.message && voice.status !== 'listening' && voice.status !== 'unsupported' && <p className="mt-1 text-sm text-gold">{voice.message}</p>}
          {voice.needsGesture && (
            <Button size="sm" variant="primary" className="mt-2" onClick={voice.startListening}>
              🎙️ Slå på mikrofonen
            </Button>
          )}
          {draft?.transcript && (
            <p className="mt-2 text-lg">
              Jeg hørte: <q className="italic text-gold">{draft.transcript}</q>
            </p>
          )}
          {unclear && <p className="mt-2 text-bad">Uklar talegjenkjenning – si svaret en gang til, eller rett feltene og trykk «Send svar».</p>}
          {draft?.transcript && draft.parseConfidence === 'none' && !unclear && (
            <p className="mt-1 text-sm text-mute">Det spiller ingen rolle hvilken rekkefølge du sa det i – appen finner artist og tittel selv.</p>
          )}
        </div>
      )}

      {!voice.enabled && (
        <div className="mb-4 flex justify-center">
          <VoiceSwitch />
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {parts.includes('artist') && (
          <TextInput id="answer-artist" label="Artist / gruppe" value={draft?.artist ?? ''} onChange={edit('artist')} onEnter={submit} autoFocus={!voice.enabled} placeholder="f.eks. U2" />
        )}
        {parts.includes('film') && (
          <TextInput id="answer-film" className="sm:col-span-2" label="Film" value={draft?.film ?? ''} onChange={edit('film')} onEnter={submit} autoFocus={!voice.enabled} placeholder="f.eks. Titanic" />
        )}
        {parts.includes('title') && (
          <TextInput id="answer-title" label="Låttittel" value={draft?.title ?? ''} onChange={edit('title')} onEnter={submit} autoFocus={!voice.enabled && !parts.includes('artist')} placeholder="f.eks. One" />
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
        <Button variant={responder.id === 'p2' ? 'p2' : 'p1'} size="lg" onClick={submit} data-testid="submit-answer">
          Send svar
        </Button>
        <Button variant="subtle" size="lg" onClick={() => void act('game:pass', { roundId: round.id, playerId: responder.id })} data-testid="pass-answer">
          Stå over
        </Button>
      </div>
    </div>
  );
}
