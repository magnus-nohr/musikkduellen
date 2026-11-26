import { PhoneLinkCard } from '../components/PhoneLinkCard';
import { SilencePicker } from '../components/SilencePicker';
import { useEffect, useState } from 'react';
import type { PublicRoomState } from '@musikkduellen/shared';
import { eligibleBuzzers } from '@musikkduellen/shared';
import { act, useRoom, STANDALONE } from '../net/client';
import { useHostDirector } from '../hooks/useHostDirector';
import { useVoiceControl, type VoiceStatus } from '../hooks/useVoiceControl';
import { useSettings } from '../store/settings';
import { useLibrary } from '../store/library';
import { useUi } from '../store/ui';
import { musicPlayer, streamPlayer } from '../audio/runtime';
import { PlayerPanel } from '../components/PlayerPanel';
import { Visualizer } from '../components/Visualizer';
import { BannerLayer } from '../components/BannerLayer';
import { AnswerPanel } from '../components/AnswerPanel';
import { OpenPanel, ReviewPanel, RevealPanel } from '../components/RoundPanels';
import { SetOverOverlay, WinnerOverlay } from '../components/Overlays';
import { ShareRoom } from '../components/ShareRoom';
import { Button, Pill } from '../components/ui';
import { VoiceSwitch } from '../components/VoiceTest';

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}

const FULLSCREEN_TIP = /Mac/i.test(typeof navigator !== 'undefined' ? navigator.platform : '')
  ? 'Fullskjerm ble ikke tillatt her. Trykk Ctrl + Cmd + F for å vise nettleseren i fullskjerm.'
  : 'Fullskjerm ble ikke tillatt her. Trykk F11 for å vise nettleseren i fullskjerm.';

/**
 * Fullscreen from a click. Inside some embeddings (e.g. a page shown inside claude.ai) the browser can
 * refuse it, or only the inner frame grows – then tell the player how to get real fullscreen (F11).
 */
export function toggleFullscreen() {
  if (document.fullscreenElement) {
    void document.exitFullscreen().catch(() => undefined);
    return;
  }
  const el = document.documentElement;
  if (!document.fullscreenEnabled || !el.requestFullscreen) {
    useRoom.getState().setError(FULLSCREEN_TIP);
    return;
  }
  el.requestFullscreen().catch(() => useRoom.getState().setError(FULLSCREEN_TIP));
}

function MicBadge({ voice }: { voice: VoiceStatus }) {
  if (!voice.enabled) {
    return (
      <span data-testid="mic-status" className="flex items-center gap-2">
        <Pill>🔘 Buzzer-modus</Pill>
        <VoiceSwitch compact />
      </span>
    );
  }
  const map: Record<string, { text: string; tone: 'good' | 'bad' | 'gold' | 'mute' }> = {
    listening: { text: voice.mode === 'answer' ? '🎙️ Lytter etter svar' : '🎙️ Lytter etter navn', tone: 'good' },
    starting: { text: '🎙️ Starter mikrofon …', tone: 'gold' },
    restarting: { text: '🎙️ Kobler til igjen …', tone: 'gold' },
    denied: { text: '🎙️ Mikrofon avslått – bruk buzzer', tone: 'bad' },
    unsupported: { text: '🎙️ Tale støttes ikke her – bruk buzzer', tone: 'bad' },
    error: { text: `🎙️ ${voice.message ?? 'Feil'} – bruk buzzer`, tone: 'bad' },
    idle: { text: '🎙️ Mikrofon av', tone: 'mute' },
  };
  const m = map[voice.status] ?? map.idle!;
  return (
    <span data-testid="mic-status" className="flex items-center gap-2">
      {voice.needsGesture ? (
        <Button size="sm" variant="primary" onClick={voice.startListening} data-testid="mic-on" title={voice.message}>
          🎙️ Slå på mikrofonen
        </Button>
      ) : (
        <Pill tone={m.tone}>{m.text}</Pill>
      )}
    </span>
  );
}

export function GamePage({ state, onSetup }: { state: PublicRoomState; onSetup: () => void }) {
  useHostDirector(state);
  const voice = useVoiceControl(state);
  const settings = useSettings();
  const message = useUi((s) => s.message);
  const connection = useRoom((s) => s.connection);
  // Only warn when the track that should play now is missing here (older saved tracks that were not
  // re-selected don't matter – they are simply not used).
  const currentTrackId = state.match?.round?.trackId;
  const missingTracks = useLibrary((s) => {
    const t = s.tracks.find((x) => x.id === currentTrackId);
    return !!t && t.source === 'local' && !t.available;
  });
  const [menu, setMenu] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const match = state.match!;
  const round = match.round;
  const eligible = eligibleBuzzers(match as never);

  // Reset "hold" for each new round
  useEffect(() => {
    useUi.getState().setHold(false);
  }, [round?.id]);

  useEffect(() => {
    if (!settings.showProgress) return;
    const a = musicPlayer.onTime((t) => setElapsed(Math.floor(t)));
    const b = streamPlayer.onTime((t) => setElapsed(Math.floor(t)));
    return () => {
      a();
      b();
    };
  }, [settings.showProgress]);

  const buzzFor = (playerId: string) => {
    if (round && eligible.includes(playerId)) void act('game:buzz', { roundId: round.id, playerId });
  };

  // Keyboard shortcuts on the main screen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const r = useRoom.getState().state?.match?.round;
      if (k === settings.keyP1) buzzFor('p1');
      else if (k === settings.keyP2) buzzFor('p2');
      else if (k === 'f') toggleFullscreen();
      else if (k === ' ' && r && r.status !== 'answering') {
        e.preventDefault();
        void act('host:music', { roundId: r.id, music: r.music === 'playing' ? 'paused' : 'playing' });
      } else if (k === 'enter' && r?.status === 'complete') {
        void act('host:advance', { roundId: r.id });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.keyP1, settings.keyP2, round?.id, eligible.join(',')]);

  const statusOf = (id: string) => {
    if (!round) return 'waiting' as const;
    if (round.responder === id) return 'answering' as const;
    if (round.status === 'open' && round.attempted.length > 0 && !round.attempted.includes(id)) return 'canSteal' as const;
    if (round.attempted.includes(id)) return 'done' as const;
    return 'idle' as const;
  };

  const center = () => {
    if (!round || match.phase === 'ready') {
      return (
        <div className="flex flex-col items-center gap-4">
          <p className="text-2xl text-mute">Gjør klar neste låt …</p>
          {state.notice && (
            <Button variant="primary" onClick={() => (round ? void act('host:advance', { roundId: round.id }) : void act('host:nextSet'))}>
              Prøv igjen
            </Button>
          )}
        </div>
      );
    }
    switch (round.status) {
      case 'answering':
        return <AnswerPanel match={match} voice={voice} />;
      case 'review':
        return <ReviewPanel match={match} />;
      case 'complete':
        return <RevealPanel match={match} />;
      default:
        return <OpenPanel match={match} voiceMode={voice.enabled} />;
    }
  };

  const [p1, p2] = match.players;
  const slot = (id: string) => state.slots.find((s) => s.playerId === id);
  const playing = round?.music === 'playing';

  return (
    <div className={`relative flex min-h-full flex-col lg:h-dvh lg:min-h-0 lg:overflow-hidden ${settings.animations ? '' : 'no-anim'}`}>
      {settings.animations && (
        <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
          <div className="absolute -left-40 -top-40 h-[32rem] w-[32rem] animate-float rounded-full bg-p1/10 blur-3xl" />
          <div className="absolute -bottom-40 -right-40 h-[32rem] w-[32rem] animate-float rounded-full bg-p2/10 blur-3xl [animation-delay:-3s]" />
        </div>
      )}

      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="text-xl font-black tracking-tight">
            Musikk<span className="text-accent">duellen</span>
          </span>
          <Pill tone="accent">
            {match.config.mode === 'volley' ? `Sett ${match.setNumber}` : 'Enkeltspill'} · Låt {match.roundsPlayed}
          </Pill>
          <Pill>Først til {match.config.targetPoints}</Pill>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {connection !== 'online' && <Pill tone="bad">⚠ Frakoblet – kobler til igjen …</Pill>}
          <MicBadge voice={voice} />
          {!STANDALONE && <span className="tabular hidden text-lg font-black tracking-widest text-gold sm:inline" title="Romkode">{state.code}</span>}
          <Button size="sm" onClick={toggleFullscreen} aria-label="Fullskjerm (F)">⛶ Fullskjerm</Button>
          <Button size="sm" onClick={() => setMenu(!menu)} aria-expanded={menu} data-testid="menu">☰ Meny</Button>
        </div>
      </header>

      {menu && (
        <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-line bg-panel p-4 sm:mx-6">
          {STANDALONE ? <PhoneLinkCard compact /> : <ShareRoom code={state.code} compact />}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => settings.set('voice', !settings.voice)}>{settings.voice ? '🔊 Stemme på' : '🔇 Stemme av'}</Button>
            <Button size="sm" onClick={() => settings.set('sfx', !settings.sfx)}>{settings.sfx ? '🔔 Lydeffekter på' : '🔕 Lydeffekter av'}</Button>
            <Button size="sm" onClick={() => settings.set('autoAdvance', !settings.autoAdvance)}>{settings.autoAdvance ? '⏩ Auto-videre på' : '⏸ Auto-videre av'}</Button>
            <Button size="sm" variant="danger" onClick={onSetup} data-testid="end-match">Avslutt kampen</Button>
          </div>
          <div className="w-full">
            <SilencePicker compact />
          </div>
        </div>
      )}

      {missingTracks && (
        <div role="alert" className="mx-4 mb-3 flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-bad/40 bg-bad/10 p-3 text-center text-bad sm:mx-6">
          <span>Lydfilene finnes ikke lenger i denne fanen (f.eks. etter at siden ble lastet på nytt). Velg de samme filene igjen – kampen fortsetter der dere slapp.</span>
          <label className="cursor-pointer rounded-xl bg-bad/20 px-4 py-2 font-semibold text-ink">
            🎵 Velg filene på nytt
            <input type="file" multiple accept="audio/*" className="sr-only" onChange={(e) => {
              const f = [...(e.target.files ?? [])];
              e.target.value = '';
              if (f.length) void useLibrary.getState().importFiles(f);
            }} />
          </label>
        </div>
      )}
      {state.notice && (
        <div role="alert" className="mx-4 mb-3 rounded-2xl border border-gold/40 bg-gold/10 p-3 text-center text-gold sm:mx-6">
          {state.notice}
        </div>
      )}

      <main className="grid flex-1 grid-cols-2 gap-4 px-4 pb-4 sm:px-6 lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-[clamp(0.75rem,2vh,1.5rem)] lg:pb-3">
        <div className="col-span-1 lg:order-1 lg:min-h-0">
          {p1 && (
            <PlayerPanel player={p1} side="left" points={match.points[p1.id] ?? 0} target={match.config.targetPoints} setsWon={match.setsWon[p1.id] ?? 0} setsToWin={match.config.setsToWin} mode={match.config.mode} status={statusOf(p1.id)} allPoints={match.points} connected={slot(p1.id)?.connected} keyHint={settings.keyP1} onBuzz={() => buzzFor(p1.id)} canBuzz={eligible.includes(p1.id)} />
          )}
        </div>
        <div className="col-span-1 lg:order-3 lg:min-h-0">
          {p2 && (
            <PlayerPanel player={p2} side="right" points={match.points[p2.id] ?? 0} target={match.config.targetPoints} setsWon={match.setsWon[p2.id] ?? 0} setsToWin={match.config.setsToWin} mode={match.config.mode} status={statusOf(p2.id)} allPoints={match.points} connected={slot(p2.id)?.connected} keyHint={settings.keyP2} onBuzz={() => buzzFor(p2.id)} canBuzz={eligible.includes(p2.id)} />
          )}
        </div>
        <section className="col-span-2 flex flex-col items-center justify-center gap-5 rounded-[2rem] border border-line bg-panel/60 p-5 lg:order-2 lg:col-span-1 lg:min-h-0 lg:gap-[clamp(0.4rem,1.6vh,1.25rem)] lg:overflow-y-auto lg:p-[clamp(0.75rem,2vh,1.25rem)]" aria-label="Quizmaster">
          <div className="h-24 w-full max-w-xl shrink-0 sm:h-[clamp(2.5rem,12vh,9rem)]">
            <Visualizer active={playing} animations={settings.animations} />
          </div>
          <div className="flex items-center gap-3 text-mute" data-testid="music-status">
            <span className={`h-3 w-3 rounded-full ${playing ? 'animate-pulse bg-good' : round?.music === 'error' ? 'bg-bad' : 'bg-mute'}`} aria-hidden="true" />
            <span>
              {playing ? 'Låten spilles' : round?.music === 'ended' ? 'Låten er ferdig' : round?.music === 'error' ? 'Avspillingsfeil' : 'Pause'}
              {round?.trackId.startsWith('deezer-') ? ' · lydklipp fra Deezer' : ''}
              {settings.showProgress && round && round.music !== 'error' ? ` · ${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}` : ''}
            </span>
          </div>
          <p role="status" aria-live="polite" className="min-h-[2rem] text-center text-xl font-semibold text-ink sm:text-2xl" data-testid="quizmaster-line">
            {message}
          </p>
          {center()}
        </section>
      </main>

      <footer className="px-6 pb-2 text-center text-xs text-mute [@media(max-height:820px)]:hidden">
        Taster: <kbd>{settings.keyP1.toUpperCase()}</kbd> buzz {p1?.name} · <kbd>{settings.keyP2.toUpperCase()}</kbd> buzz {p2?.name} · <kbd>Mellomrom</kbd> pause/fortsett · <kbd>Enter</kbd> neste låt · <kbd>F</kbd> fullskjerm
      </footer>

      <BannerLayer />
      {match.phase === 'setOver' && <SetOverOverlay match={match} />}
      {match.phase === 'matchOver' && <WinnerOverlay match={match} onSetup={onSetup} />}
    </div>
  );
}
