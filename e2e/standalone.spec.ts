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

  test('talestyring med plattformens diktering: ett klikk, rop navnet, si svaret', async ({ page }) => {
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${readFileSync(FILE, 'utf8')}</body></html>`;
    await page.route('http://standalone.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': CSP }, body: html }));
    // Simulated claude.ai `dictation` capability with the same rules: start() only inside a click.
    await page.addInitScript(() => {
      const partial = new Set<(e: { text: string }) => void>();
      const final = new Set<(e: { text: string }) => void>();
      const state = new Set<(e: { state: string; reason?: string }) => void>();
      let active = false;
      const ns = Object.freeze({
        start: () => {
          if (!navigator.userActivation.isActive) return Promise.reject({ code: 'no_gesture', message: 'click needed' });
          active = true;
          (window as any).__dictationStarts = ((window as any).__dictationStarts ?? 0) + 1;
          state.forEach((h) => h({ state: 'starting' }));
          return new Promise<void>((ok) => setTimeout(() => { state.forEach((h) => h({ state: 'listening' })); ok(); }, 50));
        },
        stop: async () => { active = false; state.forEach((h) => h({ state: 'idle', reason: 'stopped' })); },
        active: () => active,
        onPartial: (h: any) => (partial.add(h), () => partial.delete(h)),
        onFinal: (h: any) => (final.add(h), () => final.delete(h)),
        onState: (h: any) => (state.add(h), () => state.delete(h)),
      });
      (window as any).claude = { use: async (n: string) => (n === 'dictation' ? ns : null) };
      (window as any).__dictation = {
        partial: (text: string) => partial.forEach((h) => h({ text })),
        final: (text: string) => { partial.forEach((h) => h({ text: '' })); final.forEach((h) => h({ text })); },
        viewerStop: () => { active = false; state.forEach((h) => h({ state: 'idle', reason: 'viewer_stopped' })); },
      };
    });
    await page.goto('http://standalone.test/');
    await page.evaluate(() => {
      localStorage.setItem('md.settings', JSON.stringify({ voice: false, sfx: false, autoAdvance: false, answerMethod: 'voice', autoSubmitSpeech: true }));
      localStorage.setItem('md.setup', JSON.stringify({ names: ['Magnus', 'Robert'], wake: ['', ''], mode: 'single', targetPoints: 10, categories: [] }));
    });
    await page.reload();
    await expect(page.getByRole('radio', { name: /Snakk høyt/ })).toContainText('Rop navnet og si svaret');
    await page.getByTestId('add-demo').click();
    await page.getByTestId('start-game').click();
    await expect(page.getByTestId('mic-status')).toContainText('Lytter etter navn');
    expect(await page.evaluate(() => (window as any).__dictationStarts)).toBe(1);

    const a = await page.evaluate(() => {
      const s = (window as any).__musikkduellen.getState();
      return JSON.parse(localStorage.getItem('md.library')!).find((x: any) => x.id === s.match.round.trackId);
    });
    await page.evaluate(() => (window as any).__dictation.partial('Robert'));
    await expect(page.getByTestId('answer-panel')).toContainText('ROBERT SVARER');
    await page.evaluate((t) => {
      (window as any).__dictation.partial('Artisten er');
      (window as any).__dictation.final(`Artisten er ${t.artist}, og låten heter ${t.title}.`);
    }, a);
    await expect(page.locator('#answer-artist')).toHaveValue(a.artist);
    await expect(page.locator('#answer-title')).toHaveValue(a.title);
    await expect(page.getByTestId('reveal-panel')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('points-p2')).toHaveText('2');

    // Next track: name and answer in one breath
    await page.getByTestId('next-track').click();
    await page.waitForFunction((prev) => (window as any).__musikkduellen.getState()?.match?.round?.trackId !== prev, a.id);
    const b = await page.evaluate(() => {
      const s = (window as any).__musikkduellen.getState();
      return JSON.parse(localStorage.getItem('md.library')!).find((x: any) => x.id === s.match.round.trackId);
    });
    await page.evaluate(() => (window as any).__dictation.partial('Magnus artisten er'));
    await expect(page.getByTestId('answer-panel')).toContainText('MAGNUS SVARER');
    await page.evaluate((t) => (window as any).__dictation.final(`Magnus, artisten er ${t.artist} og låten heter ${t.title}`), b);
    await expect(page.getByTestId('reveal-panel')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('points-p1')).toHaveText('2');

    // If the viewer stops listening, one click turns it back on
    await page.evaluate(() => (window as any).__dictation.viewerStop());
    await expect(page.getByTestId('mic-on')).toBeVisible();
    await page.getByTestId('mic-on').click();
    await expect(page.getByTestId('mic-status')).not.toContainText('Slå på');
    expect(await page.evaluate(() => (window as any).__dictationStarts)).toBe(2);
  });
});
