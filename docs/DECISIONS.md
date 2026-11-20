# Beslutningslogg

| # | Beslutning | Begrunnelse |
|---|---|---|
| D1 | TypeScript-monorepo med pnpm: `packages/shared`, `apps/server`, `apps/web` | Delte typer og spillregler brukes likt på server og klient. Spillmotoren testes uavhengig. |
| D2 | React 19 + Vite 8 + Tailwind CSS 4, **uten** shadcn/ui | Få, store og spesialtilpassede komponenter (scoreboard, buzzere). Egne små UI-primitiver i `components/ui.tsx` ga mindre oppsett enn et komponentbibliotek. Kan legges til senere. |
| D3 | Fastify 5 + Socket.IO 4 på én Node-prosess, som også leverer webappen | Én tjeneste og én adresse er enklest å publisere (WebSocket + statiske filer, ingen CORS). |
| D4 | **Ingen database i v1** – rom lagres i minnet | Kravene for første versjon trenger ikke historikk. PostgreSQL + Drizzle innføres når kamphistorikk/statistikk bygges. Konsekvens: serveromstart nullstiller aktive rom (verten får automatisk et nytt rom). |
| D5 | Serveren er autoritativ og holder fasiten; vertsmaskinen sender fasitlisten ved oppstart | Poeng kan ikke manipuleres fra klienter. Merk: vertsmaskinen kjenner fasiten (den eier filene) – målet er en rettferdig quiz for vanlig bruk, ikke juksesikkerhet mot verten. |
| D6 | Musikk spilles **bare på vertsmaskinen**; telefoner er buzzere | Unngår forsinket dobbeltavspilling i samme rom. Lokale filer synkroniseres ikke til andre maskiner (det påstås heller ikke). |
| D7 | Usikre svar («Bowie» for «David Bowie») avgjøres **etter** runden, med fasit synlig | Å vise fasit midt i runden ville røpe svaret for motstanderen som kan stjele. Usikre krav blokkerer ikke motstanderen: et senere klart riktig svar vinner hvis det usikre avvises. |
| D8 | Settvinner krever ≥ 10 poeng **og** ledelse etter fullført låt | Fra kravspesifikasjonen; implementert i `rules.checkSetWinner` og testet for likhet ved grensen. |
| D9 | Hopp over/avslør beholder poeng som allerede er gitt i runden | Alle poeng er knyttet til et konkret svar; feil rettes eksplisitt med «Rett poeng» (egen loggpost). |
| D10 | Talegjenkjenning: Web Speech API (nb-NO) bak `SpeechProvider`; navnegjenkjenning er **nøkkelord**, ikke stemmeidentifisering | Gratis og uten nøkler. Ærlig begrensning: fungerer best i Chrome/Edge, sender lyd til leverandørens tjeneste, og høyttalerekko kan forstyrre. Buzzer er alltid tilgjengelig. Navnegjenkjenning pauses mens quizmasteren snakker. |
| D11 | Demomusikk genereres prosedyralt i nettleseren (originale WAV-melodier) | Appen kan testes uten import og uten rettighetsproblemer. |
| D12 | **Ingen Spotify-integrasjon** | Spotifys utviklervilkår forbyr spill/quiz («name that tune»). Arkitekturen har et generelt `MusicSource`-grensesnitt som kan få en lovlig adapter dersom tillatelse gis. |
| D13 | Romkoder på 4 tegn uten forvekslbare tegn; vertsnøkkel (18 byte) og spillernøkler lagres i `localStorage` | Lett å skrive av; gjenoppkobling etter nettverksbrudd eller sideoppdatering. Hastighetsbegrensning mot oppslag/opprettelse. |
| D14 | Spor-id for lokale filer = hash av filnavn + størrelse + endringstid | Velges samme filer på nytt (f.eks. etter sideoppdatering), får de samme id – kampen kan fortsette. |
| D15 | Romlogikken (`Room`) ligger i `packages/shared` med injisert kryptografi; en enkeltskjerm-versjon kjører den i nettleseren | Gir en lenke man kan klikke på uten installasjon eller server. Samme regler som serveren. Telefoner og talestyring krever serverversjonen. |
| D16 | Talestyring i den publiserte enkeltskjerm-siden bruker claude.ai-plattformens `dictation` (Anthropics tale-til-tekst) via `DictationProvider` | Sidens ramme nekter direkte mikrofontilgang. Diktering må startes med et klikk (gjøres på «Start spillet»), varer opptil 60 min, og siden får bare tekst. Quizmasterens egen stemme filtreres bort (tidsvindu + ekkofilter på ordlikhet), og quizmasteren tier ved buzz i stemmemodus. |
