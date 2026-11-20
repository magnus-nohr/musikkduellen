# Arkitektur

## Oversikt

```
┌────────────────── Vertsmaskin (TV/PC) ──────────────────┐        ┌──────── Telefon ────────┐
│ React-app (apps/web)                                     │        │ /spill/KODE             │
│  ├─ Oppsett: spillere, modus, bibliotek, mikrofon        │        │  stor buzzer + svarfelt │
│  ├─ Spillskjerm: scoreboard, visualisering, paneler      │        │  (spiller aldri musikk) │
│  ├─ Musikkmotor: MusicSource-adaptere → MusicPlayer      │        └───────────┬─────────────┘
│  ├─ Quizmaster: TTS + lydeffekter + bannere              │                    │
│  └─ Talestyring: SpeechProvider → SpeechController       │                    │
└──────────────────────────────┬───────────────────────────┘                    │
                               │ Socket.IO (WebSocket)                           │
                     ┌─────────▼────────────────────────────────────────────────▼──┐
                     │ Node-server (apps/server) – Fastify + Socket.IO              │
                     │  RoomManager → Room (autoritativ tilstand + fasit)           │
                     │  zod-validering · roller · hastighetsbegrensning · dedup     │
                     └─────────┬────────────────────────────────────────────────────┘
                               │ rene funksjoner
                     ┌─────────▼─────────────────────┐
                     │ packages/shared               │
                     │  engine/   spillregler        │
                     │  answers/  svarmotor, tale-   │
                     │            tolking, navn      │
                     │  protocol  hendelseskontrakt  │
                     └───────────────────────────────┘
```

## Moduler

| Mappe | Ansvar |
|---|---|
| `packages/shared/src/engine` | **Spillmotoren.** Rene, deterministiske funksjoner: `createMatch`, `startRound`, `buzz`, `submitAnswer`, `passAnswer`, `resolveReview`, `endRound`, `setMusic`, `correctAward`, `advance`, `startNextSet`, `rematch`. Ingen I/O, timere eller tilfeldighet (id-er og låtvalg injiseres). `rules.ts` har vinnerreglene som egne funksjoner. `trackPicker.ts` velger låter uten gjentakelse. |
| `packages/shared/src/answers` | **Svarmotoren.** Normalisering, `judgePart` (correct/incorrect/uncertain/empty), `parseUtterance` (norske og engelske setninger → artist/tittel), `detectName` (nøkkelordsgjenkjenning av uttalt navn). |
| `packages/shared/src/protocol.ts` | Socket.IO-kontrakt og zod-skjemaer for alle klienthendelser. |
| `apps/server` | Autoritativ server. `Room` eier `MatchState` og fasit, og projiserer en `PublicRoomState` uten fasit før runden er over. `socket.ts` håndterer roller (vert/spiller/tilskuer), validering, idempotens og hastighetsgrenser. |
| `apps/web/src/music` | Musikkilder: `MusicSource`-grensesnitt, demomusikk (originalt generert i nettleseren), metadata (ID3 via `music-metadata`, ellers filnavn). |
| `apps/web/src/audio` | `MusicPlayer` (HTMLAudioElement + Web Audio-analysator, «ducking»), `sfx` (syntetiske, originale effekter og fanfarer), `Quizmaster` (talesyntese), `phrases` (quizmasterreplikker). |
| `apps/web/src/speech` | `SpeechProvider`-grensesnitt, `WebSpeechProvider` (Web Speech API, nb-NO), `MockSpeechProvider` (tester), `SpeechController` (navn → buzz, tale → svarutkast), mikrofontest. |
| `apps/web/src/hooks` | `useHostDirector` (speiler servertilstand til lyd, hendelser → banner/lyd/stemme), `useVoiceControl`, `useCountdown`. |

## Dataflyt for én runde

1. Vert trykker Start → `host:configure` (spillere, modus, fasitliste) → `host:startMatch`.
2. Serveren velger låt (`pickNextTrack`) og starter runden; tilstanden sendes til alle. Bare et ugjennomsiktig `trackId` er synlig.
3. Vertsmaskinen slår opp `trackId` i sitt lokale bibliotek og spiller filen. Ingen metadata vises.
4. Buzz (`game:buzz`) fra skjerm, tastatur, telefon eller navnegjenkjenning → serveren behandler hendelser i ankomstrekkefølge: første gyldige vinner, musikken settes på pause.
5. Svar (`game:answer`) vurderes **på serveren** mot fasiten. Riktig → poeng straks. Usikkert → «krav» som avgjøres når runden er over.
6. Motstanderen kan stjele gjenstående deler. Når begge har forsøkt, eller begge poeng er delt ut, avsluttes runden; fasiten tas med i tilstanden (`round.reveal`).
7. `host:advance` anvender vinnerreglene → ny låt, settslutt eller kampslutt.

## Prinsipper

- **Serveren er autoritativ** for poeng, runder og kampstatus. Klienter sender bare intensjoner.
- **Fasiten lekker ikke**: `Room.publicState()` er eneste vei ut, og tar med fasit bare i `review`/`complete`. Integrasjonstestene søker etter fasittekst i all trafikk.
- **Idempotens**: alle spillhandlinger har `eventId`; vellykkede id-er huskes, slik at nye forsøk etter nettverksbrudd ikke gir dobbel effekt.
- **Utskiftbare leverandører**: `MusicSource` og `SpeechProvider` er grensesnitt. Spillmotoren kjenner ikke til lyd eller tale.
- **Ingen hemmeligheter i frontend.** Versjon 1 bruker ingen betalte tjenester.

## Utvidelsespunkter

- Flere spillere: motoren bruker `PlayerId = string` og `checkSetWinner` håndterer N spillere; protokollen og UI er begrenset til to i v1.
- Ny musikkilde: implementer `MusicSource` (f.eks. rettighetsklarert serverbibliotek).
- Bedre talegjenkjenning: implementer `SpeechProvider` (f.eks. en server-side tjeneste) – `SpeechController` gjenbrukes.
- KI-vurdering av tvilstilfeller: kan kobles inn ved `uncertain`-verdikter, men skal aldri finne opp fasit eller godkjenne alene.
