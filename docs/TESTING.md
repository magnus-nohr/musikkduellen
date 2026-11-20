# Testing

## Testlag

| Lag | Verktøy | Plassering | Antall |
|---|---|---|---|
| Spillmotor og regler | Vitest | `packages/shared/src/engine/engine.test.ts` | 38 |
| Svarmotor, taletolking, navnegjenkjenning | Vitest | `packages/shared/src/answers/answers.test.ts` | 26 |
| Lyd, tale, metadata, demomusikk, quizmaster | Vitest | `apps/web/src/{audio,music,speech}/*.test.ts` | 51 |
| Server (ekte Socket.IO-klienter) | Vitest | `apps/server/src/__tests__/` | 47 |
| Ende-til-ende | Playwright (Chromium) | `e2e/` | 7 |

## Dekning av kravlisten
Start av ny kamp · registrering av deltakere · tilfeldig låt · ingen gjentakelse · alle fire svarkombinasjoner · stjeling av 1 og 2 poeng · poeng bare én gang · samtidige buzzere · avbrutt avspilling · låt ferdig uten svar · 10 poeng · likhet ved grensen · settseier · kampseier ved tre sett (og fem sett) · ny kamp · gjenoppkobling (spiller og vert) · fasit lekker ikke · roller/tilgang · ugyldige data · dupliserte hendelser · hastighetsgrenser.

## E2E-scenarier
1. Enkeltspill hele veien: navn → modus → demomusikk → start → buzz → delvis riktig → stjeling → neste låt (ingen gjentakelse) → seier → vinnervisning → ny kamp uten sideoppdatering.
2. Volleyball: fire sett, settvisning, nullstilling, settseire, kampseier 3–1.
3. Ingen svar: pause/fortsett, avslør, poengkorrigering, hopp over.
4. Mobilbuzzer i egen nettleserkontekst (telefonvisning).
5. Vert laster siden på nytt midt i kampen → fortsetter.
6. Import av egne WAV-filer, metadata fra filnavn, redigering av manglende metadata, låt spilles til slutt.
7. Simulert tale (`?mockSpeech=1`): «Robert!» gir ordet, setning tolkes og sendes automatisk.

## Mock-leverandører
- `MockSpeechProvider` (`window.__mockSpeech.emit(tekst)`) erstatter mikrofon.
- Demomusikk erstatter ekte musikkfiler.

## Nettlesere
- Kjørt: Chromium 1.63 (samme motor som Chrome og Edge).
- `E2E_BRANDED=1 pnpm test:e2e` kjører også mot installert Chrome/Edge; `E2E_ALL=1` også Firefox/WebKit.
