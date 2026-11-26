import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';


/** Simulated claude.ai `dictation` capability with the platform's rules: start() only inside a click. */
async function installDictationMock(page: import('@playwright/test').Page) {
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
    (window as any).claude = { use: async (n: string) => (n === 'dictation' ? ns : n === 'sample' ? ((window as any).__sampleMock ?? null) : null) };
    (window as any).__dictation = {
      partial: (text: string) => partial.forEach((h) => h({ text })),
      final: (text: string) => { partial.forEach((h) => h({ text: '' })); final.forEach((h) => h({ text })); },
      viewerStop: () => { active = false; state.forEach((h) => h({ state: 'idle', reason: 'viewer_stopped' })); },
    };
  });
}

const FILE = 'apps/web/dist-standalone/musikkduellen.html';
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src blob: data:; img-src data: blob:; connect-src 'none'";

test.describe('Enkeltskjerm-versjon (uten server)', () => {
  test.skip(!existsSync(FILE), 'Kjør «pnpm build:standalone» først');

  test('første besøk: demomusikk, start og en hel kamp uten nettverk', async ({ page }) => {
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${readFileSync(FILE, 'utf8')}</body></html>`;
    await page.route('http://standalone.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': CSP }, body: html }));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('md.settings', JSON.stringify({ voice: false, sfx: false, autoAdvance: false }));
      localStorage.setItem('md.setup', JSON.stringify({ names: ['Magnus', 'Robert'], wake: ['', ''], mode: 'single', targetPoints: 2, categories: [] }));
    });
    await page.goto('http://standalone.test/');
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
    await installDictationMock(page);
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('md.settings', JSON.stringify({ voice: false, sfx: false, autoAdvance: false, answerMethod: 'voice', autoSubmitSpeech: true }));
      localStorage.setItem('md.setup', JSON.stringify({ names: ['Magnus', 'Robert'], wake: ['', ''], mode: 'single', targetPoints: 10, categories: [] }));
    });
    await page.goto('http://standalone.test/');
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

  test('stemmen kan slås på midt i spillet, og appen forklarer når den ikke er tilgjengelig', async ({ page }) => {
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${readFileSync(FILE, 'utf8')}</body></html>`;
    await page.route('http://standalone.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': CSP }, body: html }));
    await installDictationMock(page);
    // A returning player whose saved choice is still «Buzzer»
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('md.settings', JSON.stringify({ voice: false, sfx: false, autoAdvance: false, answerMethod: 'buzzer', voiceDefaultApplied: true }));
    });
    await page.goto('http://standalone.test/');
    await page.getByTestId('add-demo').click();
    await page.getByTestId('start-game').click();
    await expect(page.getByTestId('voice-switch')).toBeVisible(); // in the header
    const a = await page.evaluate(() => {
      const s = (window as any).__musikkduellen.getState();
      return JSON.parse(localStorage.getItem('md.library')!).find((x: any) => x.id === s.match.round.trackId);
    });
    await page.getByTestId('buzz-p1').click();
    await page.getByTestId('answer-panel').getByTestId('voice-switch').click();
    await expect(page.getByTestId('answer-panel')).toContainText('Lytter');
    await page.evaluate((t) => (window as any).__dictation.final(`Låten heter ${t.title} og artisten er ${t.artist}`), a);
    await expect(page.getByTestId('reveal-panel')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('points-p1')).toHaveText('2');
  });

  test('uten mikrofontjeneste: tydelig forklaring i stedet for stemmeknapp', async ({ page }) => {
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${readFileSync(FILE, 'utf8')}</body></html>`;
    await page.route('http://standalone.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': CSP }, body: html }));
    await page.addInitScript(() => {
      localStorage.setItem('md.settings', JSON.stringify({ voice: false, sfx: false, autoAdvance: false }));
      // A browser without any speech recognition (like Firefox)
      delete (window as any).webkitSpeechRecognition;
      delete (window as any).SpeechRecognition;
    });
    await page.goto('http://standalone.test/');
    await page.getByTestId('add-demo').click();
    await page.getByTestId('start-game').click();
    await page.getByTestId('buzz-p2').click();
    await expect(page.getByTestId('voice-unavailable')).toContainText('Chrome eller Edge');
  });

  test('raus vurdering med stemme: omvendt rekkefølge uten nøkkelord og nesten riktig tittel godkjennes', async ({ page }) => {
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${readFileSync(FILE, 'utf8')}</body></html>`;
    await page.route('http://standalone.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': CSP }, body: html }));
    await installDictationMock(page);
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('md.settings', JSON.stringify({ voice: false, sfx: false, autoAdvance: false, answerMethod: 'voice', autoSubmitSpeech: true, voiceDefaultApplied: true }));
    });
    await page.goto('http://standalone.test/');
    await page.getByTestId('add-demo').click();
    await page.getByTestId('start-game').click();
    await expect(page.getByTestId('mic-status')).toContainText('Lytter etter navn');
    const current = () =>
      page.evaluate(() => {
        const s = (window as any).__musikkduellen.getState();
        return JSON.parse(localStorage.getItem('md.library')!).find((x: any) => x.id === s.match.round.trackId);
      });

    // Title first, then artist, no «artisten er / låten heter»
    const a = await current();
    await page.evaluate(() => (window as any).__dictation.partial('Robert'));
    await expect(page.getByTestId('answer-panel')).toBeVisible();
    await page.evaluate((t) => (window as any).__dictation.final(`${t.title} ${t.artist}`), a);
    await expect(page.getByTestId('reveal-panel')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('points-p2')).toHaveText('2');
    await expect(page.getByTestId('interpretations')).toContainText(`artist «${a.artist}» ✓`);

    // Nearly right: one letter missing from the title, artist said last with «av»
    await page.getByTestId('next-track').click();
    await page.waitForFunction((prev) => (window as any).__musikkduellen.getState()?.match?.round?.trackId !== prev, a.id);
    const b = await current();
    const nearly = b.title.length > 6 ? b.title.slice(0, -1) : b.title;
    await page.evaluate(() => (window as any).__dictation.partial('Magnus'));
    await expect(page.getByTestId('answer-panel')).toBeVisible();
    await page.evaluate(([t, n]) => (window as any).__dictation.final(`${n} av ${t.artist}`), [b, nearly] as const);
    await expect(page.getByTestId('reveal-panel')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('points-p1')).toHaveText('2');
  });

  test('pause mellom artist og tittel innenfor betenkningstiden: begge deler kommer med', async ({ page }) => {
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${readFileSync(FILE, 'utf8')}</body></html>`;
    await page.route('http://standalone.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': CSP }, body: html }));
    await installDictationMock(page);
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('md.settings', JSON.stringify({ voice: false, sfx: false, autoAdvance: false, answerMethod: 'voice', autoSubmitSpeech: true, voiceDefaultApplied: true }));
    });
    await page.goto('http://standalone.test/');
    await page.getByTestId('add-demo').click();
    await page.getByTestId('start-game').click();
    await expect(page.getByTestId('mic-status')).toContainText('Lytter etter navn');
    const a = await page.evaluate(() => {
      const s = (window as any).__musikkduellen.getState();
      return JSON.parse(localStorage.getItem('md.library')!).find((x: any) => x.id === s.match.round.trackId);
    });
    await page.evaluate(() => (window as any).__dictation.partial('Robert'));
    await expect(page.getByTestId('answer-panel')).toBeVisible();
    await page.evaluate((t) => (window as any).__dictation.final(`artisten er ${t.artist}`), a);
    await page.waitForTimeout(2000); // a pause before the title (< 2.5 s default betenkningstid)
    await expect(page.getByTestId('answer-panel')).toBeVisible(); // still listening, not submitted
    await page.evaluate((t) => (window as any).__dictation.final(`og låten heter ${t.title}`), a);
    const t0 = Date.now();
    await expect(page.getByTestId('reveal-panel')).toBeVisible({ timeout: 12_000 });
    expect(Date.now() - t0).toBeLessThan(4000); // sent ~2.5 s (default betenkningstid) after the last word
    await expect(page.getByTestId('points-p2')).toHaveText('2');
  });

  test('kvalitetssikring med Claude: forslag vises, og bare godkjente endringer lagres', async ({ page }) => {
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${readFileSync(FILE, 'utf8')}</body></html>`;
    await page.route('http://standalone.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': CSP }, body: html }));
    await installDictationMock(page);
    await page.addInitScript(() => {
      (window as any).__sampleMock = {
        json: async (prompt: string) => {
          const rows = JSON.parse(prompt.slice(prompt.indexOf('[')));
          return rows.map((r: any) =>
            r.file.includes('africa')
              ? { id: r.id, artist: 'Toto', title: 'Africa', confidence: 'high' }
              : r.file.includes('heart')
                ? { id: r.id, artist: 'Céline Dion', title: 'My Heart Will Go On', confidence: 'high' }
                : { id: r.id, artist: 'Ukjent', title: 'Gjetning', confidence: 'low' },
          );
        },
      };
    });
    await page.goto('http://standalone.test/');
    const wav = Buffer.alloc(44 + 1600);
    wav.write('RIFF', 0); wav.writeUInt32LE(36 + 1600, 4); wav.write('WAVE', 8); wav.write('fmt ', 12);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(1600, 40);
    await page.getByTestId('file-input').setInputFiles([
      { name: '07 - toto - africa (official video) 320kbps.mp3'.replace('.mp3', '.wav'), mimeType: 'audio/wav', buffer: wav },
      { name: 'celine dion - my heart will go on - titanic OST.wav', mimeType: 'audio/wav', buffer: wav },
      { name: 'mystery track.wav', mimeType: 'audio/wav', buffer: wav },
    ]);
    await page.getByTestId('ai-cleanup-run').click();
    await expect(page.getByTestId('ai-cleanup')).toContainText('3 forslag');
    await expect(page.getByTestId('ai-cleanup-apply')).toContainText('Bruk 2 endringer'); // the low-confidence guess is not ticked
    await page.getByTestId('ai-cleanup-apply').click();
    const lib = await page.evaluate(() => JSON.parse(localStorage.getItem('md.library')!));
    const byFile = (f: string) => lib.find((t: any) => t.fileName.includes(f));
    expect(byFile('africa')).toMatchObject({ artist: 'Toto', title: 'Africa' });
    expect(byFile('heart')).toMatchObject({ artist: 'Céline Dion', title: 'My Heart Will Go On' });
    expect(byFile('heart').film).toBeUndefined();
    expect(byFile('mystery').artist).not.toBe('Ukjent');
  });

  test('ingen falsk «lydfilene finnes ikke»-melding når gamle låter ikke er valgt på nytt', async ({ page }) => {
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${readFileSync(FILE, 'utf8')}</body></html>`;
    await page.route('http://standalone.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': CSP }, body: html }));
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('md.settings', JSON.stringify({ voice: false, sfx: false, autoAdvance: false, voiceDefaultApplied: true }));
      // A track from an earlier session whose file has not been selected again in this tab
      localStorage.setItem('md.library', JSON.stringify([{ id: 'local-old', source: 'local', artist: 'Gammel', title: 'Låt', artistAliases: [], titleAliases: [], categories: [], fileName: 'Gamle/låt.mp3', needsReview: false }]));
    });
    await page.goto('http://standalone.test/');
    await page.getByTestId('add-demo').click();
    await page.getByTestId('start-game').click();
    await expect(page.getByTestId('music-status')).toContainText('Låten spilles');
    await expect(page.getByText('Lydfilene finnes ikke lenger')).toHaveCount(0);
    // Betenkningstid can be changed during the match from the menu
    await page.getByTestId('menu').click();
    await page.getByTestId('silence-picker').getByRole('radio', { name: '3,5 s' }).click();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('md.settings')!).silenceSeconds)).toBe(3.5);
  });

  test('navn gjenkjennes selv om talegjenkjenningen skriver dem litt feil, og et feilhørt navn kan læres', async ({ page }) => {
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${readFileSync(FILE, 'utf8')}</body></html>`;
    await page.route('http://standalone.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': CSP }, body: html }));
    await installDictationMock(page);
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('md.settings', JSON.stringify({ voice: false, sfx: false, autoAdvance: false, answerMethod: 'voice', voiceDefaultApplied: true }));
      localStorage.setItem('md.setup', JSON.stringify({ names: ['Magnus', 'Robert'], wake: ['', ''], mode: 'single', targetPoints: 10, categories: [] }));
    });
    await page.goto('http://standalone.test/');
    // Learn: the recogniser hears «mangfold» when Magnus shouts
    await page.getByTestId('voice-test').click();
    await page.evaluate(() => (window as any).__dictation.final('mangfold'));
    await page.getByTestId('learn-p1').click();
    await expect(page.locator('#wake-0')).toHaveValue('mangfold');
    await page.getByTestId('voice-test').click(); // stop the test

    await page.getByTestId('add-demo').click();
    await page.getByTestId('start-game').click();
    await expect(page.getByTestId('mic-status')).toContainText('Lytter etter navn');
    await page.evaluate(() => (window as any).__dictation.partial('Roberts'));
    await expect(page.getByTestId('answer-panel')).toContainText('ROBERT SVARER');
    await page.getByTestId('pass-answer').click();
    await expect(page.getByTestId('steal-panel')).toBeVisible();
    await page.evaluate(() => (window as any).__dictation.partial('mangfold'));
    await expect(page.getByTestId('answer-panel')).toContainText('MAGNUS SVARER');
  });

  test('telefon som buzzer via sanntidskanalen: QR-kode, velg spiller, buzz, skriv svar', async ({ browser }) => {
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${readFileSync(FILE, 'utf8')}</body></html>`;
    const ctx = await browser.newContext();
    await ctx.route('http://standalone.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': CSP }, body: html }));
    // Simulated claude.ai `room` capability: peers in the same browser talk over a BroadcastChannel.
    await ctx.addInitScript(() => {
      const me = Math.random().toString(36).slice(2);
      const ch = new BroadcastChannel('md-room-mock');
      const others = new Map<string, { presence: Record<string, unknown>; updatedAt: number }>();
      let mine: Record<string, unknown> = {};
      const handlers = new Set<(c: { peers: unknown[] }) => void>();
      const peers = () => [
        { peer: me, isMe: true, sameTab: true, kind: 'viewer', guest: false, by: null, presence: mine, updatedAt: Date.now() },
        ...[...others].map(([peer, v]) => ({ peer, isMe: false, sameTab: false, kind: 'viewer', guest: false, by: null, presence: v.presence, updatedAt: v.updatedAt })),
      ];
      const notify = () => setTimeout(() => handlers.forEach((h) => h({ peers: peers() })), 0);
      ch.onmessage = (e) => {
        const m = e.data as { peer: string; presence?: Record<string, unknown>; hello?: boolean };
        if (m.hello) ch.postMessage({ peer: me, presence: mine });
        if (m.presence) others.set(m.peer, { presence: m.presence, updatedAt: Date.now() });
        notify();
      };
      ch.postMessage({ peer: me, hello: true });
      const room = {
        presence: async (patch: Record<string, unknown>) => {
          mine = { ...mine, ...patch };
          ch.postMessage({ peer: me, presence: mine });
          notify();
        },
        peers,
        onPeers: (h: (c: { peers: unknown[] }) => void) => (handlers.add(h), notify(), () => handlers.delete(h)),
        connected: () => true,
        onConnection: (h: (c: boolean) => void) => (h(true), () => undefined),
      };
      const prev = (window as any).claude?.use;
      (window as any).claude = { use: async (n: string) => (n === 'room' ? room : prev ? prev(n) : null) };
      if (!sessionStorage.getItem('seeded')) {
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem('md.settings', JSON.stringify({ voice: false, sfx: false, autoAdvance: false, answerMethod: 'buzzer', voiceDefaultApplied: true }));
      }
    });
    const pc = await ctx.newPage();
    await pc.goto('http://standalone.test/');
    await expect(pc.getByTestId('phone-link')).toBeVisible();
    const code = (await pc.getByTestId('phone-code').innerText()).trim();
    await expect(pc.getByTestId('phone-link')).toContainText(`#telefon-${code.toLowerCase()}`);
    await pc.getByTestId('add-demo').click();

    const phone = await ctx.newPage();
    await phone.setViewportSize({ width: 390, height: 844 });
    await phone.goto(`http://standalone.test/#telefon-${code.toLowerCase()}`);
    await phone.getByTestId('phone-claim-p2').click();
    await expect(pc.getByTestId('phone-list')).toContainText('Spiller 2');

    await pc.getByTestId('start-game').click();
    await expect(phone.getByTestId('room-phone-buzz')).toBeEnabled();
    const a = await pc.evaluate(() => {
      const s = (window as any).__musikkduellen.getState();
      return JSON.parse(localStorage.getItem('md.library')!).find((x: any) => x.id === s.match.round.trackId);
    });
    await phone.getByTestId('room-phone-buzz').click();
    await expect(pc.getByTestId('answer-panel')).toContainText('ROBERT SVARER');
    await expect(phone.getByTestId('phone-status')).toContainText('Du har ordet');
    await phone.fill('#rp-artist', a.artist);
    await phone.fill('#rp-title', a.title);
    await phone.getByTestId('room-phone-submit').click();
    await expect(pc.getByTestId('reveal-panel')).toBeVisible();
    await expect(pc.getByTestId('points-p2')).toHaveText('2');
    await expect(phone.getByTestId('phone-status')).toContainText('Fasit');
    await ctx.close();
  });

  test('kjente låter fra Deezer (vanlig nettside, f.eks. GitHub Pages): tema, legg til, spill og kreditering', async ({ page }) => {
    // Served WITHOUT the claude.ai CSP, like GitHub Pages.
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${readFileSync(FILE, 'utf8')}</body></html>`;
    await page.route('http://standalone.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
    const wav = Buffer.alloc(44 + 16000);
    wav.write('RIFF', 0); wav.writeUInt32LE(36 + 16000, 4); wav.write('WAVE', 8); wav.write('fmt ', 12);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(16000, 40);
    for (let i = 0; i < 8000; i++) wav.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / 8000) * 6000), 44 + i * 2);
    const songs = [
      { id: 101, title: 'Take On Me', title_short: 'Take On Me', artist: { name: 'a-ha' } },
      { id: 102, title: 'Africa', title_short: 'Africa', artist: { name: 'Toto' } },
      { id: 103, title: 'Hello', title_short: 'Hello', artist: { name: 'Lionel Richie' } },
      { id: 104, title: 'No preview', artist: { name: 'Nobody' }, preview: '' },
    ].map((t) => ({ preview: `https://cdnt-preview.dzcdn.net/api/${t.id}.mp3?hdnea=x`, link: `https://www.deezer.com/track/${t.id}`, readable: true, ...t }));
    const apiCalls: string[] = [];
    await page.route('https://api.deezer.com/**', (r) => {
      const u = new URL(r.request().url());
      apiCalls.push(u.pathname);
      const cb = u.searchParams.get('callback')!;
      let body: unknown = { data: [] };
      if (u.pathname === '/search/playlist') body = { data: [{ id: 555, title: '80s Hits', nb_tracks: 40 }] };
      else if (u.pathname === '/playlist/555/tracks') body = { data: songs };
      else if (u.pathname.startsWith('/track/')) {
        const id = Number(u.pathname.split('/')[2]);
        body = songs.find((t) => t.id === id) ?? { error: { message: 'not found' } };
      }
      return r.fulfill({ status: 200, contentType: 'application/javascript', body: `${cb}(${JSON.stringify(body)})` });
    });
    await page.route('https://cdnt-preview.dzcdn.net/**', (r) => r.fulfill({ status: 200, contentType: 'audio/wav', body: wav }));
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('md.settings', JSON.stringify({ voice: false, sfx: false, autoAdvance: false, answerMethod: 'buzzer', voiceDefaultApplied: true }));
    });
    await page.goto('http://standalone.test/');
    await page.getByTestId('deezer-panel').getByRole('button', { name: '80-tallet' }).click();
    await page.getByTestId('deezer-results').getByRole('button', { name: 'Legg til' }).click();
    await expect(page.getByTestId('deezer-message')).toContainText('La til 3 nye låter');
    await expect(page.getByTestId('deezer-collections')).toContainText('80s Hits (Deezer) (3)');
    await expect(page.getByTestId('ready-count')).toHaveText('3');
    await page.getByTestId('start-game').click();
    await expect(page.getByTestId('music-status')).toContainText('Låten spilles');
    await expect(page.getByTestId('music-status')).toContainText('lydklipp fra Deezer');
    expect(apiCalls.some((p) => p.startsWith('/track/'))).toBe(true); // fresh preview fetched before playing
    const t = await page.evaluate(() => (window as any).__musikkduellen.getState().match.round.trackId);
    const song = songs.find((s) => `deezer-${s.id}` === t)!;
    await page.getByTestId('buzz-p1').click();
    await page.fill('#answer-artist', song.artist.name);
    await page.fill('#answer-title', song.title_short!);
    await page.getByTestId('submit-answer').click();
    await expect(page.getByTestId('points-p1')).toHaveText('2');
    await expect(page.getByTestId('deezer-credit')).toHaveAttribute('href', song.link);
  });

  test('claude.ai-siden forklarer at Deezer finnes i nettversjonen', async ({ page }) => {
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${readFileSync(FILE, 'utf8')}</body></html>`;
    await page.route('http://standalone.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': CSP }, body: html }));
    await installDictationMock(page);
    await page.goto('http://standalone.test/');
    await expect(page.getByTestId('deezer-unavailable')).toContainText('magnus-nohr.github.io/musikkduellen');
  });
});
