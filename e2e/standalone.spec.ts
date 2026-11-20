import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';

const FILE = 'apps/web/dist-standalone/musikkduellen.html';
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src blob: data:; img-src data: blob:; connect-src 'none'";

test.describe('Enkeltskjerm-versjon (uten server)', () => {
  test.skip(!existsSync(FILE), 'Kjør «pnpm build:standalone» først');

  test('første besøk: demomusikk, start og en hel kamp uten nettverk', async ({ page }) => {
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${readFileSync(FILE, 'utf8')}</body></html>`;
    await page.route('http://standalone.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': CSP }, body: html }));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('http://standalone.test/');
    await page.evaluate(() => {
      localStorage.setItem('md.settings', JSON.stringify({ voice: false, sfx: false, autoAdvance: false }));
      localStorage.setItem('md.setup', JSON.stringify({ names: ['Magnus', 'Robert'], wake: ['', ''], mode: 'single', targetPoints: 2, categories: [] }));
    });
    await page.reload();
    await page.getByTestId('add-demo').click();
    await expect(page.getByTestId('start-game')).toBeEnabled();
    await page.getByTestId('start-game').click();
    await expect(page.getByTestId('music-status')).toContainText('Låten spilles');
    const a = await page.evaluate(() => {
      const s = (window as any).__musikkduellen.getState();
      return JSON.parse(localStorage.getItem('md.library')!).find((x: any) => x.id === s.match.round.trackId);
    });
    await page.keyboard.press('l');
    await page.fill('#answer-artist', a.artist);
    await page.fill('#answer-title', a.title);
    await page.keyboard.press('Enter');
    await page.getByTestId('next-track').click();
    await expect(page.getByTestId('winner')).toContainText('ROBERT');
    expect(errors).toEqual([]);
  });
});
