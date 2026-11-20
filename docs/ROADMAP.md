# Veikart og status

Forklaring: ✅ implementert og automatisk testet · 🟢 implementert, manuelt kontrollert i Chromium · 🟡 implementert, ikke verifisert i ekte miljø · ⬜ planlagt

## Fase 1 – Prosjektoppsett og arkitektur ✅
- ✅ Monorepo, TypeScript, pnpm-skript (`dev`, `build`, `test`, `test:e2e`, `typecheck`, `check`)
- ✅ Datamodeller og protokoll (`packages/shared`)
- ✅ Dokumentasjon, `.env.example`, Dockerfile, CI-arbeidsflyt

## Fase 2 – Spillmotor og grafisk grensesnitt ✅
- ✅ To deltakere, poengregler, steling, ett forsøk per spiller, ingen dobbel tildeling
- ✅ Enkeltspill og volleyballmodus (først til 3 sett, maks 5)
- ✅ Vinnerregel med ledelse etter ferdig låt; settball/kampball
- ✅ Scoreboard, vinnervisning, settvisning, bannere, konfetti
- ✅ Manuell poengkorrigering, vurdering av usikre svar
- 🟢 Fullskjerm, tastatursnarveier, responsiv layout (testet 390 px og 1600 px)

## Fase 3 – Musikkavspilling ✅
- ✅ Import av hele mapper med alle undermapper (knapp og dra-og-slipp), enkeltfiler, ID3/filnavn-metadata, redigering, alias, kategorier
- ✅ Tilfeldig låt uten gjentakelse, kategorifilter (tiår/sjanger kun fra metadata eller brukerens egne)
- ✅ Spill/pause/fortsett/hør mer, låt ferdig uten svar, hopp over, avspillingsfeil
- ✅ Demomusikk (originalt generert)
- ✅ Gjenvalg av filer etter sideoppdatering midt i kamp

## Fase 4 – Talegjenkjenning 🟡
- ✅ Navneutrop → buzz, muntlig svar → artist/tittel, automatisk innsending med «Rett opp» (testet med simulert tale)
- ✅ Normalisering, usikker vs. uklar tolkning, manuell korrigering
- 🟡 Ekte mikrofon og Web Speech API – **ikke testet med ekte stemme** i dette miljøet (ingen lydenhet). Må prøves i Chrome/Edge.
- ✅ Buzzer fungerer alltid som reserve
- ✅ Enkeltskjerm-siden: talestyring via claude.ai-diktering (testet med simulert plattform; 🟡 ikke med ekte stemme)

## Fase 5 – Sanntid, mobilbuzzer og quizmaster ✅/🟡
- ✅ Quizrom, romkoder, QR-kode, mobilbuzzer, synkronisering, gjenoppkobling
- 🟡 Norsk quizmasterstemme (avhenger av at operativsystemet har en norsk stemme), lydeffekter og fanfarer (syntetiske – bør vurderes med øret)

## Fase 6 – Testing og publisering 🟡
- ✅ 64 + 47 + 51 automatiske tester, 7 ende-til-ende-tester i Chromium
- ✅ Sikkerhetsgjennomgang (validering, roller, fasitlekkasje, hastighetsgrenser)
- 🟡 Docker-bilde og publiseringsoppskrift – klar, men **ikke publisert** (krever konto hos en vertstjeneste)
- ⬜ Testing i ekte Chrome/Edge/Firefox/Safari (bare Chromium-motoren er tilgjengelig i utviklingsmiljøet)
- ⬜ Automatisk tilgjengelighetsrevisjon (axe) og skjermlesertest

## Nytt etter prøvespill
- ✅ Lytter videre etter artisten til svaret er sendt (pause før tittel går fint)
- ⬜ Quiztype «Movies» – fjernet igjen etter prøvespill (ingen filmdata i MP3-filene)
- ✅ Flere mapper: legges til etter hverandre, vises med antall og kan fjernes
- ✅ Svar sendes etter 1,5 s stillhet; spillskjermen passer i nettleservinduet
- ✅ «Svært raus» (≈ 50 %) og automatisk fjerning av filnavnstøy i titler
- ✅ «Kvalitetssikre med Claude» (testet med simulert Claude; 🟡 ikke med ekte Claude-svar)

## Kjente begrensninger
- Aktive rom lagres i minnet: serveromstart avslutter pågående kamper.
- Kontinuerlig talegjenkjenning kan stoppe av seg selv i Chrome (appen starter den på nytt), og musikk fra høyttalerne kan forstyrre. Hodetelefoner eller lavere musikkvolum hjelper.
- Firefox har ikke talegjenkjenning; Safari er ustabil. Bruk buzzer der.
- En teknisk kyndig vert kan se fasiten i sine egne filer/nettleserverktøy.
- Ledige spillerplasser kan tas av hvem som helst som kjenner romkoden; verten kan frigjøre dem.

## Neste steg (prioritert)
1. Prøvespill med ekte mikrofon og høyttalere; justere navnegjenkjenning og ekko-håndtering.
2. Publisere på en vertstjeneste med HTTPS.
3. Kamphistorikk og statistikk (PostgreSQL + Drizzle).
4. Flere spillere / lag, tilpassbare poenggrenser per modus, temakvelder.
5. Rettighetsklarert sentralt musikkbibliotek (ny `MusicSource`).
