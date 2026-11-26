# 🎵 Musikkduellen

En nettbasert musikkquiz for to venner – der **appen selv er quizmasteren**. Den velger tilfeldige låter, spiller dem uten å avsløre noe, lar dere melde dere med buzzer eller ved å rope navnet, vurderer svarene, deler ut poeng, gir motstanderen sjansen til å stjele, holder styr på sett og feirer vinneren med fanfare og konfetti.

> Status: **Første spillbare versjon (v0.1)**. Se [docs/ROADMAP.md](docs/ROADMAP.md) for hva som er implementert, testet og planlagt.

## Prøv uten å installere noe

Enkeltskjerm-versjonen kjører helt i nettleseren (ingen server, ingen telefoner, buzzer-modus):
`pnpm build:standalone` lager én fil, `apps/web/dist-standalone/musikkduellen.html`, som kan åpnes direkte eller publiseres som en nettside.

## Kom i gang (lokalt)

Krav: Node.js 20+ og pnpm (`corepack enable` gir pnpm automatisk).

```bash
pnpm install
```

```bash
pnpm dev
```

Åpne **http://localhost:5173**. Trykk «✨ Bruk demomusikk» (eller «🎵 Velg lydfiler»), og deretter «▶ Start spillet».

### Produksjonsmodus lokalt (én prosess, én adresse)

```bash
pnpm build
```

```bash
pnpm start
```

Åpne **http://localhost:3001**. Serveren leverer både webappen og sanntids-API-et.

### Telefoner som buzzere

Telefonene må nå serveren. På samme Wi-Fi: åpne `http://<PC-ens IP-adresse>:3001/spill/<ROMKODE>`, eller skann QR-koden på oppsettsiden. Mikrofon i nettleseren krever HTTPS (eller `localhost`), men buzzer fungerer også over vanlig http.

## Har du ikke musikk selv?

I nettversjonen (GitHub Pages / Render) kan du under «Musikk» hente **kjente låter fra Deezer**: velg et tema (80-tallet, Norske hits, Rock …), søk etter en spilleliste eller artist, eller ta «Topplisten nå». Det spilles 30-sekunders lydklipp, og artist/tittel kommer fra Deezer. Musikkduellen er gratis og ikke-kommersiell, og Deezer krediteres med lenke til låten.

## Slik spiller dere

1. Skriv inn navnene (standard: Magnus og Robert) og velg **Enkeltspill** (først til 10 med ledelse) eller **Volleyball** (først til 3 sett).
2. Velg musikk: demomusikk, eller egne lydfiler fra PC-en (MP3, M4A, OGG, WAV, FLAC …). Kontroller artist og tittel – det er fasiten.
3. Velg svarmetode: **Buzzer** (skjermknapper, tastene **A**/**L**, eller telefon) eller **Rop navnet** (talegjenkjenning i Chrome/Edge, buzzer er alltid reserve).
4. Låten spiller til noen melder seg (eller den er ferdig). Musikken pauses automatisk.
5. Den som har ordet, svarer artist og/eller tittel – muntlig eller skriftlig. 1 poeng for hver riktig del.
6. Motstanderen kan stjele det som gjenstår – og kan velge å høre mer av låten først.
7. Fasiten avsløres, og neste låt starter (automatisk etter noen sekunder, kan slås av).

**Tastatur på hovedskjermen:** `A` buzz spiller 1 · `L` buzz spiller 2 · `Mellomrom` pause/fortsett · `Enter` neste låt · `F` fullskjerm.

### Poengregler

- Riktig artist = 1 poeng, riktig tittel = 1 poeng (maks 2 per låt).
- Hver spiller har ett forsøk per låt. Poeng som allerede er delt ut, kan ikke tas igjen.
- Et sett vinnes av den som har **minst 10 poeng og leder etter en ferdig låt**. Står det likt på/over 10, spilles det videre.
- Svarmotoren tåler store/små bokstaver, tegnsetting, «The», `&`/«og», remaster-tillegg, lydlik stavemåte og tall sagt med ord. Velg strenghet i oppsettet: **Raus** (standard – ca. 70 % riktig godkjennes), **Normal** eller **Streng**. Rekkefølgen spiller ingen rolle: appen finner artist og tittel ved hjelp av fasiten. Tvilstilfeller avgjør dere selv når runden er over, og poeng kan rettes via «Rett poeng».

## Kommandoer

| Kommando | Hva den gjør |
|---|---|
| `pnpm dev` | Utviklingsserver (web på 5173, API på 3001) |
| `pnpm build` | Bygger webapp og server |
| `pnpm start` | Kjører produksjonsbygget på port 3001 |
| `pnpm test` | Alle enhets- og integrasjonstester (Vitest) |
| `pnpm test:e2e` | Ende-til-ende-tester i Chromium (Playwright, krever `pnpm build`) |
| `pnpm typecheck` | TypeScript-kontroll av alle pakker |
| `pnpm check` | Alt over i rekkefølge |

## Del appen gratis

| Måte | Hva vennene får | Krever |
|---|---|---|
| **GitHub Pages** (automatisk ved hver push) | Enkeltskjermversjonen som vanlig nettside, f.eks. `https://<bruker>.github.io/musikkduellen/`. Stemmestyring i Chrome/Edge. Ingen innlogging. | GitHub-konto. Nettsiden legges i grenen `gh-pages` (*Settings → Pages → Deploy from a branch → gh-pages*). |
| **Render** (gratis plan, `render.yaml`) | Den fulle versjonen med **telefonbuzzere uten innlogging** (QR-kode). | Render-konto koblet til GitHub: *New → Blueprint → velg repoet*. |
| **claude.ai-lenken** | Alt, inkludert telefonbuzzere og Claude-kvalitetssikring. | At hver spiller er logget inn på claude.ai og har fått siden delt. |

Bygg GitHub Pages-versjonen lokalt med `node scripts/build-standalone.mjs --pages` (resultat i `apps/web/dist-pages/`).

## Publisering på nett

Appen er én Node-tjeneste med WebSocket-støtte. Se [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for Docker og trinnvis oppskrift (f.eks. Render, Fly.io eller egen server bak HTTPS).

```bash
docker build -t musikkduellen .
```

```bash
docker run -p 3001:3001 musikkduellen
```

## Personvern

- Ingen lydopptak lagres. Mikrofonen brukes bare når «Rop navnet» er valgt, og først etter samtykke i nettleseren.
- **Merk:** Chrome og Edge sender mikrofonlyd til nettleserleverandørens talegjenkjenningstjeneste mens talestyring er på.
- Lokale lydfiler lastes aldri opp; bare artist/tittel (fasiten) sendes til serveren for poengvurdering, og holdes skjult for deltakerne til runden er over.
- Ingen kontoer, ingen informasjonskapsler for sporing. Rom slettes automatisk etter 6 timer uten aktivitet.

## Dokumentasjon

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) – arkitektur og moduler
- [docs/DECISIONS.md](docs/DECISIONS.md) – viktige beslutninger
- [docs/ROADMAP.md](docs/ROADMAP.md) – faser, status og kjente begrensninger
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) – publisering og drift
- [docs/TESTING.md](docs/TESTING.md) – teststrategi og resultater
