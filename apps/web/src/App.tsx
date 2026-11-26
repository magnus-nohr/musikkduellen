import { useEffect, useRef, useState } from 'react';
import { call, connect, act, ensureHostRoom, useRoom, STANDALONE } from './net/client';
import { useHash } from './lib/router';
import { usePath } from './lib/router';
import { SetupPage } from './pages/SetupPage';
import { GamePage } from './pages/GamePage';
import { JoinCodePage, PhonePage } from './pages/PhonePage';
import { toTrackKeys, useLibrary } from './store/library';
import { RoomPhonePage } from './pages/RoomPhonePage';
import { phoneCodeFromHash } from './net/phoneLink';
import { usePhoneHost } from './hooks/usePhoneHost';

function ErrorToast() {
  const error = useRoom((s) => s.error);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => useRoom.getState().setError(null), 4500);
    return () => clearTimeout(t);
  }, [error]);
  if (!error) return null;
  return (
    <div role="alert" className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-2xl border border-bad/40 bg-panel px-5 py-3 text-bad shadow-2xl">
      {error}
    </div>
  );
}

/** The host device: setup screen, or the main game screen while a match exists. */
function HostShell() {
  const state = useRoom((s) => s.state);
  const tracks = useLibrary((s) => s.tracks);
  const [ready, setReady] = useState(false);
  // eslint-disable-next-line react-hooks/rules-of-hooks -- STANDALONE is a build-time constant
  if (STANDALONE) usePhoneHost();

  useEffect(() => {
    void ensureHostRoom().then(() => setReady(true));
  }, []);

  // Keep the server's answer keys in sync while a match runs (e.g. after re-selecting files or editing metadata).
  const sig = useRef('');
  const inMatch = !!state?.match;
  useEffect(() => {
    if (!inMatch) {
      sig.current = '';
      return;
    }
    const keys = toTrackKeys(tracks);
    const s = JSON.stringify(keys);
    if (s === sig.current) return;
    const first = sig.current === '';
    sig.current = s;
    if (first) return; // configure already sent these
    const t = setTimeout(() => void call('host:updateTracks', { tracks: keys }), 400);
    return () => clearTimeout(t);
  }, [tracks, inMatch]);

  if (!ready && !state) return <div className="flex h-full items-center justify-center text-mute">Starter Musikkduellen …</div>;
  if (state?.match) return <GamePage state={state} onSetup={() => void act('host:endMatch')} />;
  return <SetupPage state={state} />;
}

export function App() {
  const path = usePath();
  const hash = useHash();
  const phoneCode = STANDALONE ? phoneCodeFromHash(hash) : null;
  useEffect(() => connect(), []);
  const m = STANDALONE ? null : path.match(/^\/spill\/([A-Za-z0-9]{4,8})\/?$/);
  return (
    <>
      {phoneCode !== null ? <RoomPhonePage code={phoneCode} /> : m ? <PhonePage code={m[1]!.toUpperCase()} /> : !STANDALONE && path.startsWith('/spill') ? <JoinCodePage /> : <HostShell />}
      <ErrorToast />
    </>
  );
}
