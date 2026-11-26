import { useEffect, useRef } from 'react';
import type { GameEvent, PublicRoomState } from '@musikkduellen/shared';
import { act, onGameEvents } from '../net/client';
import { activePlayer, musicPlayer, quizmaster, quizmasterSay, setActivePlayer, sfx, streamPlayer } from '../audio/runtime';
import { lineForEvent, type PhraseContext } from '../audio/phrases';
import type { SfxName } from '../audio/sfx';
import { resolveTrackUrlAsync } from '../store/library';
import { useSettings } from '../store/settings';
import { useUi } from '../store/ui';

function sfxFor(e: GameEvent): SfxName | null {
  switch (e.type) {
    case 'buzz':
      return 'buzz';
    case 'answerJudged':
      if (e.passed) return null;
      return e.awarded.length > 0 ? 'correct' : Object.values(e.verdicts).includes('uncertain') ? 'tick' : 'wrong';
    case 'awarded':
      return e.via === 'answer' ? null : 'correct';
    case 'stealOpen':
      return 'steal';
    case 'setPoint':
      return 'setPoint';
    case 'setWon':
      return 'setWon';
    case 'matchWon':
      return 'matchWon';
    case 'roundStarted':
      return 'start';
    case 'roundComplete':
      return 'reveal';
    default:
      return null;
  }
}

function contextFrom(state: PublicRoomState): PhraseContext {
  const m = state.match;
  return {
    names: Object.fromEntries((m?.players ?? state.players).map((p) => [p.id, p.name])),
    setsToWin: m?.config.setsToWin ?? 1,
    mode: m?.config.mode ?? state.mode,
    setsWon: m?.setsWon ?? {},
  };
}

/**
 * The host-side "quizmaster brain":
 * - mirrors the server's authoritative music state onto the local audio element
 * - reports track end / playback errors back to the server
 * - turns domain events into banners, sound effects and the quizmaster's voice
 */
export function useHostDirector(state: PublicRoomState | null) {
  const stateRef = useRef(state);
  stateRef.current = state;
  const loadedRound = useRef<string | null>(null);
  const loading = useRef<Promise<void> | null>(null);
  const settings = useSettings();

  // Keep audio settings in sync
  useEffect(() => {
    sfx.setEnabled(settings.sfx);
    sfx.setVolume(settings.sfxVolume);
    sfx.setFanfareEnabled(settings.fanfare);
    quizmaster.setEnabled(settings.voice);
    musicPlayer.setVolume(settings.musicVolume);
    streamPlayer.setVolume(settings.musicVolume);
  }, [settings.sfx, settings.sfxVolume, settings.fanfare, settings.voice, settings.musicVolume]);

  // Domain events → banners, sfx, voice
  useEffect(() => {
    return onGameEvents((events) => {
      const s = stateRef.current;
      if (!s) return;
      const ctx = contextFrom(s);
      const ui = useUi.getState();
      const spoken: string[] = [];
      for (const e of events) {
        const name = sfxFor(e);
        if (name) sfx.play(name);
        const line = lineForEvent(e, ctx);
        if (!line) continue;
        // In voice mode the player answers right after buzzing – don't talk over them (banner + sound only).
        const voiceMode = useSettings.getState().answerMethod === 'voice';
        if (line.banner) ui.pushBanner(line.banner, line.tone);
        if (line.speech) {
          ui.setMessage(line.speech);
          if (!(voiceMode && e.type === 'buzz')) spoken.push(line.speech);
        }
      }
      // Speak as one short queue; interrupt stale lines so the voice never lags behind the game.
      spoken.slice(-2).forEach((t, i) => quizmasterSay(t, { interrupt: i === 0 }));
    });
  }, []);

  // Player callbacks → server (only the player of the current track counts)
  useEffect(() => {
    const offs = [musicPlayer, streamPlayer].flatMap((pl) => [
      pl.onEnded(() => {
        const r = stateRef.current?.match?.round;
        if (r && activePlayer() === pl) void act('host:music', { roundId: r.id, music: 'ended' });
      }),
      pl.onError((message) => {
        const r = stateRef.current?.match?.round;
        if (r && activePlayer() === pl) void act('host:music', { roundId: r.id, music: 'error', error: message });
      }),
    ]);
    return () => offs.forEach((off) => off());
  }, []);

  const round = state?.match?.round ?? null;
  const roundId = round?.id ?? null;
  const trackId = round?.trackId ?? null;
  const music = round?.music ?? null;
  const phase = state?.match?.phase ?? null;

  // Load the track for a new round (never displays any metadata)
  useEffect(() => {
    if (!roundId || !trackId) {
      activePlayer().stop();
      loadedRound.current = null;
      return;
    }
    if (loadedRound.current === roundId) return;
    loadedRound.current = roundId;
    const p = (async () => {
      let src: Awaited<ReturnType<typeof resolveTrackUrlAsync>> = null;
      try {
        src = await resolveTrackUrlAsync(trackId);
      } catch (e) {
        activePlayer().stop();
        void act('host:music', { roundId, music: 'error', error: (e as Error).message || 'Fikk ikke hentet lydklippet.' });
        return;
      }
      if (!src) {
        activePlayer().stop();
        void act('host:music', { roundId, music: 'error', error: 'Lydfilen er ikke tilgjengelig på denne maskinen. Velg filene på nytt eller hopp over.' });
        return;
      }
      const player = src.stream ? streamPlayer : musicPlayer;
      setActivePlayer(player);
      try {
        await player.load(src.url);
        if (useSettings.getState().randomStart && player.duration > 60) {
          player.seek?.(player.duration * (0.15 + Math.random() * 0.35));
        }
      } catch (e) {
        void act('host:music', { roundId, music: 'error', error: (e as Error).message });
      }
    })();
    loading.current = p;
  }, [roundId, trackId]);

  // Mirror authoritative music state
  useEffect(() => {
    if (!roundId) return;
    const apply = async () => {
      await loading.current;
      if (loadedRound.current !== roundId) return;
      const player = activePlayer();
      if (music === 'playing') {
        try {
          await player.play();
        } catch {
          useUi.getState().setMessage('Nettleseren stoppet avspillingen. Trykk «Fortsett låten».');
          void act('host:music', { roundId, music: 'paused' });
        }
      } else if (music === 'paused' || music === 'ended' || music === 'error') {
        player.pause();
      }
    };
    void apply();
  }, [roundId, music]);

  // Stop music when the match ends / goes back to setup
  useEffect(() => {
    if (phase === null || phase === 'matchOver' || phase === 'setOver') activePlayer().pause();
  }, [phase]);
}
