import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 4173);
const launch = { args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] };

/**
 * Default: Chromium (same engine as Chrome and Edge).
 * E2E_BRANDED=1 also runs installed Google Chrome / Microsoft Edge channels.
 * E2E_ALL=1 also runs Firefox and WebKit (Safari engine) if their browsers are installed.
 */
const projects = [{ name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: launch } }];
if (process.env.E2E_BRANDED) {
  projects.push({ name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome', launchOptions: launch } } as never);
  projects.push({ name: 'msedge', use: { ...devices['Desktop Edge'], channel: 'msedge', launchOptions: launch } } as never);
}
if (process.env.E2E_ALL) {
  projects.push({ name: 'firefox', use: { ...devices['Desktop Firefox'] } } as never);
  projects.push({ name: 'webkit', use: { ...devices['Desktop Safari'] } } as never);
}

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1440, height: 900 }, trace: 'off' },
  projects,
  webServer: {
    command: `node apps/server/dist/index.js`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    env: { PORT: String(PORT), LOG_LEVEL: 'warn', CREATE_ROOMS_PER_IP: '1000' },
    timeout: 30_000,
  },
});
