import { useEffect, useRef, useState } from 'react';
import type { PublicRoomState } from '@musikkduellen/shared';
import { eligibleBuzzers } from '@musikkduellen/shared';
import { act, STANDALONE } from '../net/client';
import { getSpeechProvider, quizmasterRecentlySpoke } from '../audio/runtime';
import { SpeechController } from '../speech/SpeechController';
import type { SpeechStatus } from '../speech/types';
import { useSettings } from '../store/settings';
import { useDraft } from '../store/ui';

export interface VoiceStatus {
  enabled: boolean;
  status: SpeechStatus;
  message?: string;
  mode: 'off' | 'buzz' | 'answer';
  heard: string;
}

/**
 * Voice control on the host device (one microphone in the room):
 *  - while music plays: spot a spoken player NAME → buzz for that player
 *    (keyword spotting of the name – not identification of who is speaking)
 *  - while a player has the floor: capture the spoken answer into the draft, which the
 *    player can see and correct before it is submitted.
 */
export function useVoiceControl(state: PublicRoomState | null): VoiceStatus {
  const enabled = useSettings((s) => s.answerMethod === 'voice') && !STANDALONE;
  const lang = useSettings((s) => s.speechLang);
  const [status, setStatus] = useState<SpeechStatus>('idle');
  const [message, setMessage] = useState<string | undefined>();
  const [heard, setHeard] = useState('');
  const [mode, setMode] = useState<'off' | 'buzz' | 'answer'>('off');
  const ctrl = useRef<SpeechController | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  // Create / tear down controller
  useEffect(() => {
    if (!enabled) return;
    const provider = getSpeechProvider();
    if (!provider.isSupported()) {
      setStatus('unsupported');
      return;
    }
    provider.setLang(lang);
    const offStatus = provider.onStatus((s, m) => {
      setStatus(s);
      setMessage(m);
    });
    const c = new SpeechController(provider, {
      onName(playerId) {
        if (quizmasterRecentlySpoke()) return; // our own speaker said the name
        const r = stateRef.current?.match?.round;
        if (!r || r.status !== 'open') return;
        void act('game:buzz', { roundId: r.id, playerId });
      },
      onAnswerDraft({ transcript, parsed }) {
        const d = useDraft.getState().draft;
        if (!d || d.edited) return;
        useDraft.getState().patch({ transcript, artist: parsed.artist || d.artist, title: parsed.title || d.title, parseConfidence: parsed.confidence });
      },
      onAnswerFinal({ transcript, parsed, confidence }) {
        const d = useDraft.getState().draft;
        if (!d || d.edited) return;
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
    });
    ctrl.current = c;
    void provider.start().catch(() => undefined);
    return () => {
      offStatus();
      c.dispose();
      provider.stop();
      ctrl.current = null;
      setMode('off');
    };
  }, [enabled, lang]);

  const match = state?.match ?? null;
  const round = match?.round ?? null;
  const players = match?.players ?? null;
  const armKey = round ? `${round.id}:${round.status}:${round.attempted.length}:${round.responder ?? ''}` : 'none';

  useEffect(() => {
    if (ctrl.current && players) ctrl.current.setPlayers(players);
  }, [players]);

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
      c.armAnswer(`${round.id}:${round.responder}`, round.responder);
      setMode('answer');
    } else {
      c.disarm();
      setMode('off');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [armKey]);

  return { enabled, status, message, mode, heard };
}
