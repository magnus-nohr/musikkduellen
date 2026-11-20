import { useEffect, useMemo, useState } from 'react';
import { confusableNames, type Player, type PublicRoomState } from '@musikkduellen/shared';
import { act, call, useRoom, STANDALONE } from '../net/client';
import { allCategories, playableTracks, toTrackKeys, useLibrary } from '../store/library';
import { useSettings, useSetup } from '../store/settings';
import { quizmaster, quizmasterSay, startListeningFromGesture, unlockAudio } from '../audio/runtime';
import { useVoiceAvailable, VoiceTest } from '../components/VoiceTest';
import { voiceUnavailableReason } from '../speech/voiceDiagnostics';
import { checkSpeechSupport } from '../speech/micTest';
import { LibraryManager } from '../components/LibraryManager';
import { MicTest } from '../components/MicTest';
import { ShareRoom } from '../components/ShareRoom';
import { Button, Card, Pill, Segmented, TextInput, Toggle } from '../components/ui';
import { toggleFullscreen } from './GamePage';

function buildPlayers(names: [string, string], wake: [string, string]): Player[] {
  return names.map((n, i) => ({
    id: `p${i + 1}`,
    name: n.trim() || `Spiller ${i + 1}`,
    wakePhrases: wake[i]!.split(',').map((w) => w.trim()).filter(Boolean).slice(0, 5),
  }));
}

export function SetupPage({ state }: { state: PublicRoomState | null }) {
  const setup = useSetup();
  const settings = useSettings();
  const tracks = useLibrary((s) => s.tracks);
  const [starting, setStarting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [showMic, setShowMic] = useState(false);
  const support = useMemo(() => checkSpeechSupport(), []);
  const players = buildPlayers(setup.names, setup.wake);
  const confusable = confusableNames(players).length > 0;
  const playable = playableTracks(tracks);
  const categories = allCategories(tracks);
  const selectedCats = setup.categories.filter((c) => categories.some((x) => x.name === c));
  const quiz = setup.quiz ?? 'music';
  const base = quiz === 'movies' ? playable.filter((t) => !!t.film?.trim()) : playable;
  const pool = selectedCats.length ? base.filter((t) => t.categories.some((c) => selectedCats.includes(c))) : base;
  const missingLocal = tracks.filter((t) => t.source === 'local' && !t.available).length;

  const voiceAvailable = useVoiceAvailable();
  // The owner asked for voice answers: switch it on once by default where it works (Buzzer can still be chosen).
  useEffect(() => {
    if (STANDALONE && voiceAvailable === 'yes' && !settings.voiceDefaultApplied) {
      settings.set('answerMethod', 'voice');
      settings.set('voiceDefaultApplied', true);
    }
  }, [voiceAvailable, settings]);
  const voiceOn = settings.answerMethod === 'voice' && (STANDALONE ? voiceAvailable === 'yes' : support.recognition);

  const start = async () => {
    // Must be first: platform dictation only starts synchronously inside the click.
    if (voiceOn) void startListeningFromGesture();
    setErr(null);
    unlockAudio();
    if (settings.voice) quizmasterSay('Er dere klare? Da starter vi!', { interrupt: true });
    setStarting(true);
    const cfg = await call('host:configure', {
      players,
      mode: setup.mode,
      targetPoints: setup.targetPoints,
      tolerance: setup.tolerance ?? 'lenient',
      quiz,
      categories: selectedCats,
      tracks: toTrackKeys(tracks),
    });
    if (!cfg.ok) {
      setStarting(false);
      setErr(cfg.message);
      return;
    }
    const r = await act('host:startMatch');
    setStarting(false);
    if (!r.ok) setErr(r.message);
  };

  const canStart = pool.length > 0 && !!state && !starting;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:py-10">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-5xl font-black tracking-tight sm:text-6xl">
            Musikk<span className="bg-gradient-to-r from-p1 via-accent to-p2 bg-clip-text text-transparent">duellen</span>
          </h1>
          <p className="mt-2 text-lg text-mute">Den digitale quizmasteren – nå kan alle være med og konkurrere.</p>
        </div>
        <Button onClick={toggleFullscreen}>⛶ Fullskjerm</Button>
      </header>

      {useRoom((s) => s.connection) !== 'online' && (
        <p role="alert" className="mb-4 rounded-2xl border border-gold/40 bg-gold/10 p-3 text-gold">
          Kobler til serveren …
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
        <div className="space-y-6">
          <Card title="1 · Deltakere">
            <div className="grid gap-4 sm:grid-cols-2">
              {[0, 1].map((i) => (
                <div key={i} className={`rounded-2xl border-2 p-4 ${i === 0 ? 'border-p1/40' : 'border-p2/40'}`}>
                  <TextInput
                    id={`name-${i}`}
                    label={`Spiller ${i + 1}`}
                    maxLength={30}
                    value={setup.names[i]!}
                    onChange={(v) => {
                      const names = [...setup.names] as [string, string];
                      names[i] = v;
                      setup.update({ names });
                    }}
                  />
                  <TextInput
                    id={`wake-${i}`}
                    className="mt-3"
                    label="Ekstra aktiveringsfraser (valgfritt, komma)"
                    placeholder={`f.eks. ${setup.names[i] || 'Navn'} svarer`}
                    maxLength={120}
                    value={setup.wake[i]!}
                    onChange={(v) => {
                      const wake = [...setup.wake] as [string, string];
                      wake[i] = v;
                      setup.update({ wake });
                    }}
                  />
                </div>
              ))}
            </div>
            {confusable && settings.answerMethod === 'voice' && (
              <p className="mt-3 text-sm text-gold">Navnene ligner mye på hverandre. Talegjenkjenningen kan blande dem – vurder ekstra aktiveringsfraser.</p>
            )}
          </Card>

          <Card title="2 · Quiztype og spillmodus">
            <Segmented
              label="Quiztype"
              value={quiz}
              onChange={(q) => setup.update(q === 'movies' && setup.targetPoints === 10 ? { quiz: q, targetPoints: 5 } : q === 'music' && setup.targetPoints === 5 ? { quiz: q, targetPoints: 10 } : { quiz: q })}
              options={[
                { value: 'music', label: '🎵 Musikk', hint: 'Gjett artist og låttittel (1 + 1 poeng)' },
                { value: 'movies', label: '🎬 Movies', hint: `Gjett filmen låten er fra (1 poeng) · ${playable.filter((t) => !!t.film?.trim()).length} filmlåter` },
              ]}
            />
            {quiz === 'movies' && (
              <p className="mt-2 text-sm text-mute">
                Det spilles bare låter som har en film registrert. Svaret er filmens navn – artist og låttittel gir ikke poeng. Legg inn film under «Mer» på hver låt, eller bruk «Kvalitetssikre med Claude» i musikkbiblioteket.
              </p>
            )}
            <div className="mt-4" />
            <Segmented
              label="Spillmodus"
              value={setup.mode}
              onChange={(mode) => setup.update({ mode })}
              options={[
                { value: 'single', label: 'Enkeltspill', hint: `Førstemann til ${setup.targetPoints} poeng med ledelse` },
                { value: 'volley', label: 'Volleyball', hint: `Først til 3 sett à ${setup.targetPoints} poeng` },
              ]}
            />
            <label className="mt-4 flex items-center justify-between gap-3">
              <span>
                <span className="block font-medium">Poenggrense per sett</span>
                <span className="text-sm text-mute">Standard 10. Man må lede etter en ferdig låt for å vinne.</span>
              </span>
              <input
                type="number"
                min={2}
                max={50}
                value={setup.targetPoints}
                onChange={(e) => setup.update({ targetPoints: Math.max(2, Math.min(50, Number(e.target.value) || 10)) })}
                className="w-20 rounded-xl border border-line bg-bg px-3 py-2 text-center text-lg"
                aria-label="Poenggrense"
                data-testid="target-points"
              />
            </label>
            <div className="mt-5">
              <p className="mb-2 font-medium">Hvor strengt skal svarene vurderes?</p>
              <Segmented
                label="Hvor strengt skal svarene vurderes"
                value={setup.tolerance ?? 'lenient'}
                onChange={(tolerance) => setup.update({ tolerance })}
                options={[
                  { value: 'lenient', label: 'Raus', hint: 'Ca. 70 % riktig godkjennes (anbefalt med stemme)' },
                  { value: 'normal', label: 'Normal', hint: 'Små feil godkjennes, tvilstilfeller avgjør dere' },
                  { value: 'strict', label: 'Streng', hint: 'Bare riktig stavet (én skrivefeil tillatt)' },
                  { value: 'veryLenient', label: 'Svært raus', hint: 'Ca. 50 % riktig godkjennes' },
                ]}
              />
              <p className="mt-2 text-sm text-mute">Rekkefølgen spiller ingen rolle: appen finner selv ut hva som er artist og hva som er tittel.</p>
            </div>
          </Card>

          <Card title="3 · Musikk">
            <LibraryManager />
          </Card>

          {categories.length > 0 && (
            <Card title="4 · Kategori">
              <p className="mb-3 text-sm text-mute">Ingen valgt = alle låter. Kategorier kommer fra ID3-data (tiår, sjanger) eller det du selv har skrevet inn.</p>
              <div className="flex flex-wrap gap-2">
                {categories.map((c) => {
                  const on = selectedCats.includes(c.name);
                  return (
                    <button
                      key={c.name}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setup.update({ categories: on ? selectedCats.filter((x) => x !== c.name) : [...selectedCats, c.name] })}
                      className={`cursor-pointer rounded-full border px-4 py-2 transition ${on ? 'border-accent bg-accent/20' : 'border-line bg-panel2 hover:border-mute'}`}
                    >
                      {c.name} <span className="text-mute">({c.count})</span>
                    </button>
                  );
                })}
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card title="Start quizen" className="border-accent/40 lg:sticky lg:top-6">
            <div className="mb-4 flex flex-wrap gap-2">
              <Pill tone={pool.length ? 'good' : 'bad'}>{pool.length} låter i spill</Pill>
              <Pill>{quiz === 'movies' ? '🎬 Movies' : '🎵 Musikk'}</Pill>
              <Pill>{setup.mode === 'volley' ? 'Volleyball (3 sett)' : 'Enkeltspill'}</Pill>
              <Pill>{voiceOn ? 'Stemme + buzzer' : 'Buzzer'}</Pill>
            </div>
            {pool.length === 0 && (
              <p className="mb-3 text-sm text-gold">
                {quiz === 'movies' ? 'Ingen låter har film registrert ennå. Legg inn film på låtene, eller bruk demomusikk.' : 'Legg til musikk først – for eksempel «Bruk demomusikk».'}
              </p>
            )}
            {missingLocal > 0 && <p className="mb-3 text-sm text-gold">{missingLocal} låter må velges på nytt fra PC-en før de kan spilles.</p>}
            {err && (
              <p role="alert" className="mb-3 text-bad">
                {err}
              </p>
            )}
            <Button variant="primary" size="xl" className="w-full" disabled={!canStart} onClick={() => void start()} data-testid="start-game">
              {starting ? 'Starter …' : '▶ Start spillet'}
            </Button>
            {STANDALONE && (
              <p className="mt-4 text-sm text-mute">
                Dette er enkeltskjerm-versjonen: alt kjører i nettleseren på denne skjermen. Telefoner som buzzere krever den fulle versjonen med server.
              </p>
            )}
            {state && !STANDALONE && (
              <div className="mt-6 border-t border-line pt-5">
                <p className="mb-3 font-semibold">Telefoner som buzzere (valgfritt)</p>
                <ShareRoom code={state.code} />
                <div className="mt-3 flex flex-wrap gap-2">
                  {state.slots.map((s) => {
                    const p = players.find((x) => x.id === s.playerId);
                    return (
                      <span key={s.playerId} className="flex items-center gap-2">
                        <Pill tone={s.connected ? 'good' : 'mute'}>
                          {p?.name}: {s.connected ? 'telefon tilkoblet' : s.claimed ? 'frakoblet' : 'ingen telefon'}
                        </Pill>
                        {s.claimed && (
                          <Button size="sm" variant="subtle" onClick={() => void call('host:releaseSlot', { playerId: s.playerId })}>
                            Frigjør
                          </Button>
                        )}
                      </span>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-mute">Musikken spilles bare på denne skjermen. Telefonene brukes som buzzer og til å skrive svar.</p>
              </div>
            )}
          </Card>

          {STANDALONE && (
            <Card title="Svarmetode">
              <Segmented
                label="Svarmetode"
                value={settings.answerMethod}
                onChange={(v) => settings.set('answerMethod', v)}
                options={[
                  { value: 'buzzer', label: 'Buzzer', hint: 'Skjermknapper eller tastatur, svar skrives' },
                  {
                    value: 'voice',
                    label: 'Snakk høyt',
                    hint: voiceAvailable === 'yes' ? 'Rop navnet og si svaret' : voiceAvailable === 'checking' ? 'Sjekker mikrofon …' : 'Ikke tilgjengelig her',
                  },
                ]}
              />
              {settings.answerMethod === 'voice' && voiceAvailable === 'yes' && (
                <div className="mt-3 space-y-2 text-sm">
                  <ol className="list-decimal space-y-1 pl-5 text-mute">
                    <li>Når låten spiller: rop navnet ditt («{players[0]?.name}!» eller «{players[1]?.name}!»).</li>
                    <li>Si svaret høyt: «Artisten er …, og låten heter …» (eller «Låt av artist»).</li>
                    <li>Svaret fylles ut på skjermen og sendes automatisk etter 3 sekunder. Trykk «Rett opp» hvis det ble feil.</li>
                  </ol>
                  <Toggle id="auto-speech-sa" checked={settings.autoSubmitSpeech} onChange={(v) => settings.set('autoSubmitSpeech', v)} label="Send muntlige svar automatisk" hint="Etter 3 sekunder – kan avbrytes og rettes" />
                  <p className="text-mute">
                    Første gang spør nettleseren om lov til å bruke mikrofonen. Lyden gjøres om til tekst av Anthropics taletjeneste; siden får bare ordene, aldri lyden. Buzzerne virker alltid i tillegg.
                  </p>
                  <VoiceTest players={players} />
                </div>
              )}
              {settings.answerMethod === 'voice' && voiceAvailable === 'no' && (
                <p className="mt-3 text-sm text-gold" data-testid="voice-unavailable">
                  {voiceUnavailableReason()} Buzzer brukes i stedet.
                </p>
              )}
            </Card>
          )}

          {!STANDALONE && <Card title="Svarmetode og mikrofon">
            <Segmented
              label="Svarmetode"
              value={settings.answerMethod}
              onChange={(v) => settings.set('answerMethod', v)}
              options={[
                { value: 'buzzer', label: 'Buzzer', hint: 'Knapper, tastatur eller telefon' },
                { value: 'voice', label: 'Rop navnet', hint: support.recognition ? 'Tale + buzzer som reserve' : 'Støttes ikke i denne nettleseren' },
              ]}
            />
            {settings.answerMethod === 'voice' && (
              <div className="mt-3 space-y-1">
                <Toggle id="auto-speech" checked={settings.autoSubmitSpeech} onChange={(v) => settings.set('autoSubmitSpeech', v)} label="Send muntlige svar automatisk" hint="Etter 3 sekunder – kan avbrytes og rettes" />
                <label className="flex items-center justify-between gap-3 py-2">
                  <span className="font-medium">Språk for talegjenkjenning</span>
                  <select value={settings.speechLang} onChange={(e) => settings.set('speechLang', e.target.value)} className="rounded-lg border border-line bg-bg px-3 py-2">
                    <option value="nb-NO">Norsk bokmål</option>
                    <option value="nn-NO">Norsk nynorsk</option>
                    <option value="en-US">Engelsk</option>
                  </select>
                </label>
              </div>
            )}
            <Button className="mt-3" onClick={() => setShowMic(!showMic)} aria-expanded={showMic} data-testid="toggle-mic-test">
              {showMic ? 'Skjul mikrofontest' : '🎙️ Test mikrofon og tale'}
            </Button>
            {showMic && (
              <div className="mt-4">
                <MicTest players={players} lang={settings.speechLang} />
              </div>
            )}
          </Card>}

          <Card title="Lyd, stemme og visning">
            <Toggle id="voice" checked={settings.voice} onChange={(v) => settings.set('voice', v)} label="Quizmasterstemme" hint={quizmaster.isSupported() ? 'Norsk tekst-til-tale i nettleseren' : 'Ikke støttet – meldinger vises som tekst'} />
            <Toggle id="sfx" checked={settings.sfx} onChange={(v) => settings.set('sfx', v)} label="Lydeffekter" />
            <Toggle id="fanfare" checked={settings.fanfare} onChange={(v) => settings.set('fanfare', v)} label="Fanfare ved seier" />
            <Toggle id="anim" checked={settings.animations} onChange={(v) => settings.set('animations', v)} label="Animasjoner og konfetti" />
            <Toggle id="auto" checked={settings.autoAdvance} onChange={(v) => settings.set('autoAdvance', v)} label="Automatisk videre" hint="Avslør og gå til neste låt av seg selv" />
            <Toggle id="random-start" checked={settings.randomStart} onChange={(v) => settings.set('randomStart', v)} label="Start låtene et tilfeldig sted" hint="Ellers fra begynnelsen" />
            <Toggle id="progress" checked={settings.showProgress} onChange={(v) => settings.set('showProgress', v)} label="Vis spilletid" />
            <label className="mt-2 block">
              <span className="text-sm text-mute">Lydeffektvolum</span>
              <input type="range" min={0} max={1} step={0.05} value={settings.sfxVolume} onChange={(e) => settings.set('sfxVolume', Number(e.target.value))} className="w-full accent-[var(--color-accent)]" aria-label="Lydeffektvolum" />
            </label>
            <label className="mt-2 block">
              <span className="text-sm text-mute">Musikkvolum</span>
              <input type="range" min={0} max={1} step={0.05} value={settings.musicVolume} onChange={(e) => settings.set('musicVolume', Number(e.target.value))} className="w-full accent-[var(--color-accent)]" aria-label="Musikkvolum" />
            </label>
            <div className="mt-3 grid grid-cols-2 gap-3">
              {(['keyP1', 'keyP2'] as const).map((k, i) => (
                <label key={k} className="block">
                  <span className="text-sm text-mute">Buzzertast {players[i]?.name}</span>
                  <input
                    value={settings[k].toUpperCase()}
                    maxLength={1}
                    onChange={(e) => {
                      const v = e.target.value.toLowerCase();
                      if (/^[a-z0-9]$/.test(v)) settings.set(k, v);
                    }}
                    className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-center text-lg font-bold"
                  />
                </label>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
