# Publisering og drift

Musikkduellen er **én Node-tjeneste** som leverer webappen og sanntids-API-et (WebSocket) på samme adresse. Den trenger ingen database og ingen hemmelige nøkler i v1.

## Krav til vertstjenesten
- Støtte for langvarige WebSocket-forbindelser.
- HTTPS (nødvendig for mikrofon i nettleseren). De fleste plattformer gir dette automatisk.
- **Én instans** (rom ligger i minnet). Skal du skalere horisontalt, trengs en delt adapter (f.eks. Redis) – ikke implementert.

## Alternativ A: Docker (hvilken som helst server)

```bash
docker build -t musikkduellen .
```

```bash
docker run -d --name musikkduellen -p 3001:3001 --restart unless-stopped musikkduellen
```

Sett en omvendt proxy med HTTPS foran (Caddy, nginx, Traefik). Eksempel med Caddy:

```
quiz.example.no {
  reverse_proxy localhost:3001
}
```

## Alternativ B: Render / Railway / Fly.io
1. Koble GitHub-repoet til tjenesten og velg «Docker»-bygg (Dockerfile i roten).
2. Port: `3001` (eller sett `PORT` som tjenesten oppgir).
3. Helsesjekk: `GET /api/health`.
4. Velg én instans og en plan som ikke «sovner» midt i en kamp.

## Uten Docker

```bash
pnpm install --frozen-lockfile && pnpm build
```

```bash
PORT=3001 node apps/server/dist/index.js
```

## Miljøvariabler
Se `.env.example`. Viktigst: `PORT`, `ROOM_TTL_HOURS`, `MAX_ROOMS`, `CREATE_ROOMS_PER_IP`, `CORS_ORIGIN` (bare hvis webappen leveres fra et annet domene).

## Drift
- Logger: JSON til stdout (Fastify/pino). Svar og fasit logges ikke.
- Helsesjekk: `/api/health` → `{ ok, rooms, uptime }`.
- Oppdatering: bygg og start på nytt. Aktive kamper avbrytes (verten får nytt rom automatisk).
- Sikkerhetshoder settes av serveren (CSP, `X-Frame-Options`, `Permissions-Policy: microphone=(self)` m.fl.).
