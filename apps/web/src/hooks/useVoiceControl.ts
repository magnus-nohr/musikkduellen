import { useEffect, useRef, useState } from 'react';
import type { PublicRoomState } from '@musikkduellen/shared';
import { eligibleBuzzers, openParts } from '@musikkduellen/shared';
import { act } from '../net/client';
import { getSpeechProvider, isQuizmasterEcho, quizmasterEchoRisk } from '../audio/runtime';
import { gateProvider } from '../speech/DictationProvider';
import { SpeechController } from '../speech/SpeechController';
import type { SpeechStatus } from '../speech/types';
import { useSettings } from '../store/settings';
import { useDraft } from '../store/ui';

/** «Filmen er Titanic» / «det er fra Titanic» → «Titanic» (the judge also searches the whole sentence). */
export function filmFromSpeech(t: string): string {
  return t
    .replace(/^\s*(eh+m*|øh+m*|hm+|ja|jo|ok(ei)?)[\s,]+/i, '')
    .replace(/^(det er |det var |jeg tror |tror )?(fra |filmen |the movie |movie )?(er |heter |is )?(fra )?(filmen )?/i, '')
    .replace(/[.!?]+$/, '')
    .trim();
}

/** Choices for «Betenkningstid»: seconds of silence before a spoken answer is sent (default 2.5 s). */
export const SILENCE_CHOICES = [1.5, 2.5, 3.5, 5] as const;

/** A spoken answer is never cut off earlier than 3 s after the player got the floor (owner's rule). */
export const MIN_ANSWER_MS = 3000;

export interface VoiceStatus {
  enabled: boolean;
  status: SpeechStatus;
  message?: string;
  mode: 'off' | 'buzz' | 'answer';
  heard: string;
  /** Listening is off and must be (re)started by a click ("Slå på mikrofonen"). */
  needsGesture: boolean;
  /** Start listening – call directly from a click handler. */
  startListening: () => void;
}

/**
 * Voice control on the host device (one microphone in the room):
 *  - while music plays: spot a spoken player NAME → buzz for that player
 *    (keyword spotting of the name – not identification of who is speaking)
 *  - while a player has the floor: capture the spoken answer into the draft, which the
 *    player can see and correct before it is submitted.
 */
export function useVoiceControl(state: PublicRoomState | null): VoiceStatus {
  const enabled = useSettings((s) => s.answerMethod === 'voice');
  const lang = useSettings((s) => s.speechLang);
  const silenceMs = Math.round((useSettings((s) => s.silenceSeconds) || 2.5) * 1000);
  const [status, setStatus] = useState<SpeechStatus>('idle');
  const [message, setMessage] = useState<string | undefined>();
  const [heard, setHeard] = useState('');
  const [mode, setMode] = useState<'off' | 'buzz' | 'answer'>('off');
  const [readyTick, setReadyTick] = useState(0);
  const ctrl = useRef<SpeechController | null>(null);
  const filmRound = () => !!stateRef.current?.match?.round?.parts?.includes('film');
  const stateRef = useRef(state);
  stateRef.current = state;

  // Create / tear down controller
  useEffect(() => {
    if (!enabled) return;
    const raw = getSpeechProvider();
    // Drop everything heard while the quizmaster speaks, so its own voice never becomes a buzz or an answer.
    const provider = gateProvider(raw, (r) => quizmasterEchoRisk(r.transcript) || isQuizmasterEcho(r.transcript));
    let cancelled = false;
    let cleanup: (() => void) | null = null;
    void (async () => {
      const supported = raw.ready ? await raw.ready() : raw.isSupported();
      if (cancelled) return;
      if (!supported) {
        setStatus('unsupported');
        return;
      }
      raw.setLang(lang);
      setStatus(raw.status);
      const offStatus = provider.onStatus((s, m) => {
        setStatus(s);
        setMessage(m);
      });
      const c = new SpeechController(
        provider,
        {
          onName(playerId) {
            const r = stateRef.current?.match?.round;
            if (!r || r.status !== 'open') return;
            void act('game:buzz', { roundId: r.id, playerId });
          },
          onAnswerDraft({ transcript, parsed }) {
            const d = useDraft.getState().draft;
            if (!d || d.edited) return;
            if (filmRound()) {
              useDraft.getState().patch({ transcript, film: filmFromSpeech(transcript), parseConfidence: 'high', finalAt: null });
              return;
            }
            // New words arrived: stop any auto-submit countdown until the answer settles again.
            useDraft.getState().patch({ transcript, artist: parsed.artist || d.artist, title: parsed.title || d.title, parseConfidence: parsed.confidence, finalAt: null });
          },
          onAnswerFinal({ transcript, parsed, confidence }) {
            const d = useDraft.getState().draft;
            if (!d || d.edited) return;
            if (filmRound()) {
              useDraft.getState().patch({ transcript, film: filmFromSpeech(transcript), finalAt: Date.now(), confidence, parseConfidence: 'high' });
              return;
            }
            const unparsed = parsed.confidence === 'none';
            useDraft.getState().patch({
              transcript,
              artist: unparsed ? d.artist : parsed.artist || d.artist,
              title: unparsed ? d.title : parsed.title || d.title,
              finalAt: Date.now(),
              confidence,
              parseConfidence: parsed.confidence,
            });
          },
          onHeard(t) {
            setHeard(t);
          },
        },
        // Platform dictation delivers settled phrases a bit later than the Web Speech API: wait longer.
        // Keep listening until the answer is actually sent, so a pause between artist and title is fine.
        // Silence before the answer counts as finished; one extra second when only one part was heard so far.
        { autoStart: !raw.requiresGesture, settleMs: silenceMs, incompleteSettleMs: silenceMs + 1000, minAnswerMs: MIN_ANSWER_MS, keepListening: true },
      );
      ctrl.current = c;
      setReadyTick((n) => n + 1);
      if (!raw.requiresGesture) void raw.start().catch(() => undefined);
      cleanup = () => {
        offStatus();
        c.dispose();
        raw.stop();
      };
    })();
    return () => {
      cancelled = true;
      cleanup?.();
      ctrl.current = null;
      setMode('off');
    };
  }, [enabled, lang, silenceMs]);

  const match = state?.match ?? null;
  const round = match?.round ?? null;
  const players = match?.players ?? null;
  const armKey = round ? `${round.id}:${round.status}:${round.attempted.length}:${round.responder ?? ''}` : 'none';

  useEffect(() => {
    if (ctrl.current && players) ctrl.current.setPlayers(players);
  }, [players, readyTick]);

  // Arm according to the authoritative round state
  useEffect(() => {
    const c = ctrl.current;
    if (!c || !match || !round) {
      c?.disarm();
      setMode('off');
      return;
    }
    if (round.status === 'open') {
      c.armBuzz(`${round.id}:${round.attempted.length}`, eligibleBuzzers(match as never));
      setMode('buzz');
    } else if (round.status === 'answering' && round.responder) {
      c.armAnswer(`${round.id}:${round.responder}`, round.responder, openParts(round).length);
      setMode('answer');
    } else {
      c.disarm();
      setMode('off');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [armKey, readyTick]);

  const raw = enabled ? getSpeechProvider() : null;
  const needsGesture = !!raw?.requiresGesture && status !== 'unsupported' && status !== 'listening' && status !== 'starting' && status !== 'denied';
  const startListening = () => {
    if (raw) void raw.start().catch(() => undefined); // synchronous call inside the click
  };
  return { enabled, status, message, mode, heard, needsGesture, startListening };
}
