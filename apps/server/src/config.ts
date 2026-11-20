import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

function findStaticDir(): string | null {
  const fromEnv = process.env.STATIC_DIR;
  if (fromEnv) return existsSync(fromEnv) ? resolve(fromEnv) : null;
  // dist/index.js → ../../web/dist ; src/config.ts → ../../web/dist
  const candidate = resolve(here, '../../web/dist');
  return existsSync(resolve(candidate, 'index.html')) ? candidate : null;
}

export interface ServerConfig {
  port: number;
  host: string;
  corsOrigin: string[] | false;
  roomTtlMs: number;
  maxRooms: number;
  staticDir: string | null;
  logLevel: string;
  /** Max new rooms per IP address per 10 minutes. */
  createRoomsPerIp: number;
}

export function loadConfig(): ServerConfig {
  const origins = (process.env.CORS_ORIGIN ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return {
    port: Number(process.env.PORT ?? 3001),
    host: process.env.HOST ?? '0.0.0.0',
    corsOrigin: origins.length ? origins : false,
    roomTtlMs: Number(process.env.ROOM_TTL_HOURS ?? 6) * 3600_000,
    maxRooms: Number(process.env.MAX_ROOMS ?? 500),
    staticDir: findStaticDir(),
    logLevel: process.env.LOG_LEVEL ?? 'info',
    createRoomsPerIp: Number(process.env.CREATE_ROOMS_PER_IP ?? 15),
  };
}
