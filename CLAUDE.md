# Musikkduellen – prosjektinstruksjoner for Claude Code

Kommuniser med prosjekteieren på **norsk bokmål**. Kode, identifikatorer og kodekommentarer på engelsk. Brukergrensesnitt på norsk.

## Struktur
- `packages/shared` – spillmotor (rene funksjoner), svarmotor, protokoll. **All spillregellogikk hører hjemme her** og skal ha Vitest-tester.
- `apps/server` – Fastify + Socket.IO, autoritativ `Room`. Integrasjonstester i `src/__tests__`.
- `apps/web` – React/Vite/Tailwind. `audio/`, `music/`, `speech/` er rammeverksuavhengige moduler; `hooks/` kobler dem til React.
- `e2e/` – Playwright (Chromium). Krever `pnpm build` først.

## Kommandoer
- `pnpm dev` · `pnpm build` · `pnpm start`
- `pnpm test` (alle Vitest-pakker) · `pnpm test:e2e` · `pnpm typecheck` · `pnpm check` (alt)

## Regler
- Serveren er autoritativ. Klienten sender bare intensjoner med `eventId`.
- Fasit (artist/tittel) skal **aldri** forlate serveren før runden er `review`/`complete` – kun via `Room.publicState()`.
- Ikke endre sentrale spillregler (poeng, vinnerregel, ett forsøk per spiller) uten å informere prosjekteieren og oppdatere `docs/DECISIONS.md`.
- Ingen Spotify-integrasjon som bryter Spotifys utviklervilkår. Nye musikkilder implementerer `MusicSource`.
- Ingen hemmelige nøkler i frontend.
- Skill mellom planlagt / implementert / testet / klar i statusrapporter (`docs/ROADMAP.md`).
- Kjør `pnpm typecheck && pnpm test` etter endringer; `pnpm build && pnpm test:e2e` før en fase merkes ferdig.

## Agentroller
Se `.claude/agents/`. Unngå at flere agenter redigerer de samme filene samtidig – fordel arbeid etter mappe.
