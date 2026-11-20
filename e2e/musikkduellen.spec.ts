import { test, expect } from '@playwright/test';
import { answer, currentAnswer, openHost, points, roomState, waitForNewRound } from './helpers';

test.describe('Musikkduellen – full spillsekvens', () => {
  test('enkeltspill: deltakere, musikk, buzzer, svar, stjeling, settseier og ny kamp', async ({ page }) => {
    // 1–3: open app, register players, choose mode
    await openHost(page);
    await page.fill('#name-0', 'Magnus');
    await page.fill('#name-1', 'Robert');
    await page.getByRole('radio', { name: /Enkeltspill/ }).click();
    await page.getByTestId('target-points').fill('3');
    // 4: import available music (demo)
    await page.getByTestId('add-demo').click();
    await expect(page.getByTestId('ready-count')).toHaveText('8');
    // 5: start
    await page.getByTestId('start-game').click();
    await expect(page.getByTestId('buzz-p1')).toBeEnabled();
    // 6: a track plays without revealing the answer
    const a1 = await currentAnswer(page);
    await expect(page.locator('body')).not.toContainText(a1.title);
    await expect(page.locator('body')).not.toContainText(a1.artist);
    await expect(page.getByTestId('music-status')).toContainText('Låten spilles');

    // 7–9: Robert buzzes, right artist + wrong title → 1 point, music paused
    await page.getByTestId('buzz-p2').click();
    await expect(page.getByTestId('music-status')).toContainText('Pause');
    await page.fill('#answer-artist', a1.artist.toUpperCase());
    await page.fill('#answer-title', 'helt feil tittel');
    await page.getByTestId('submit-answer').click();
    await expect(page.getByTestId('steal-panel')).toContainText('MAGNUS KAN STJELE 1 POENG');
    expect(await points(page)).toEqual([0, 1]);

    // 10: Magnus steals the title
    await page.getByTestId('steal-buzz').click();
    await expect(page.locator('#answer-artist')).toHaveCount(0); // only the title is open
    await page.fill('#answer-title', a1.title);
    await page.getByTestId('submit-answer').click();
    await expect(page.getByTestId('reveal-panel')).toBeVisible();
    await expect(page.getByTestId('reveal-title')).toHaveText(a1.title);
    expect(await points(page)).toEqual([1, 1]);

    // 11: next track – never the same one
    await page.getByTestId('next-track').click();
    await waitForNewRound(page, a1.roundId);
    const a2 = await currentAnswer(page);
    expect(a2.trackId).not.toBe(a1.trackId);

    // Magnus takes both → 3–1 → wins (≥3 and leads after a completed round)
    await page.keyboard.press('a');
    await expect(page.getByTestId('answer-panel')).toBeVisible();
    await page.fill('#answer-artist', a2.artist);
    await page.fill('#answer-title', a2.title);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('reveal-panel')).toBeVisible();
    expect(await points(page)).toEqual([3, 1]);
    await page.getByTestId('next-track').click();

    // 12–13: winner celebration
    const winner = page.getByTestId('winner');
    await expect(winner).toBeVisible();
    await expect(winner).toContainText('MAGNUS');
    await expect(winner).toContainText('vinner Musikkduellen!');
    await expect(winner).toContainText('3 – 1');

    // New match without reloading the page
    await page.getByTestId('rematch').click();
    await expect(winner).toBeHidden();
    expect(await points(page)).toEqual([0, 0]);
    await expect(page.getByTestId('buzz-p2')).toBeEnabled();
  });

  test('volleyballmodus: settseire telles, poeng nullstilles og kampen avgjøres ved tre sett', async ({ page }) => {
    await openHost(page, { setup: { names: ['Magnus', 'Robert'], wake: ['', ''], mode: 'volley', targetPoints: 2, categories: [] } });
    await page.getByTestId('add-demo').click();
    await page.getByTestId('start-game').click();
    const winners: Array<'p1' | 'p2'> = ['p2', 'p1', 'p2', 'p2'];
    for (let i = 0; i < winners.length; i++) {
      const w = winners[i]!;
      const a = await currentAnswer(page);
      await answer(page, w, a.artist, a.title);
      await page.getByTestId('next-track').click();
      if (i < winners.length - 1) {
        const set = page.getByTestId('set-over');
        await expect(set).toBeVisible();
        await expect(set).toContainText(`${w === 'p1' ? 'MAGNUS' : 'ROBERT'} VINNER SETTET`);
        await page.getByTestId('next-set').click();
        await expect(set).toBeHidden();
        expect(await points(page)).toEqual([0, 0]);
      }
    }
    await expect(page.getByTestId('winner')).toContainText('ROBERT');
    const s = await roomState(page);
    expect(s.match.setsWon).toEqual({ p1: 1, p2: 3 });
    await expect(page.getByTestId('winner')).toContainText('1 – 3');
  });

  test('ingen svar: låt kan avsløres, hoppes over, og poeng kan rettes', async ({ page }) => {
    await openHost(page);
    await page.getByTestId('add-demo').click();
    await page.getByTestId('start-game').click();
    await page.getByTestId('pause').click();
    await expect(page.getByTestId('resume')).toBeVisible();
    await page.getByTestId('resume').click();
    const a = await currentAnswer(page);
    await page.getByTestId('reveal').click();
    await expect(page.getByTestId('reveal-panel')).toContainText(a.title);
    expect(await points(page)).toEqual([0, 0]);
    // Correction: give the artist point to Robert by hand
    await page.getByTestId('fix-points').click();
    await page.getByTestId('correction-panel').getByRole('button', { name: 'Robert' }).first().click();
    await expect.poll(() => points(page)).toEqual([0, 1]);
    await page.getByTestId('fix-points').click();
    await page.getByTestId('next-track').click();
    await waitForNewRound(page, a.roundId);
    const b = await currentAnswer(page);
    await page.getByTestId('skip').click();
    await expect(page.getByTestId('reveal-panel')).toContainText('hoppet over');
    expect(b.trackId).not.toBe(a.trackId);
  });
});

test.describe('Flere enheter og sanntid', () => {
  test('mobilbuzzer: telefon velger spiller, buzzer og svarer', async ({ page, browser }) => {
    await openHost(page);
    await page.getByTestId('add-demo').click();
    const code = await page.getByTestId('room-code').innerText();
    const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const phone = await phoneCtx.newPage();
    await phone.goto(`/spill/${code}`);
    await phone.getByTestId('claim-p2').click();
    await expect(phone.getByTestId('phone-status')).toContainText('Venter');
    await expect(page.getByText('Robert: telefon tilkoblet')).toBeVisible();
    await page.getByTestId('start-game').click();
    await expect(phone.getByTestId('phone-buzz')).toBeEnabled();
    const a = await currentAnswer(page);
    await phone.getByTestId('phone-buzz').click();
    await expect(page.getByTestId('answer-panel')).toContainText('ROBERT SVARER');
    await phone.fill('#ph-artist', a.artist);
    await phone.fill('#ph-title', a.title);
    await phone.getByTestId('phone-submit').click();
    await expect.poll(() => points(page)).toEqual([0, 2]);
    // Phone never receives the answer before the round is complete; the host shows the reveal now
    await expect(page.getByTestId('reveal-panel')).toBeVisible();
    await phoneCtx.close();
  });

  test('gjenoppkobling: verten laster siden på nytt midt i kampen og fortsetter', async ({ page }) => {
    await openHost(page);
    await page.getByTestId('add-demo').click();
    await page.getByTestId('start-game').click();
    const a = await currentAnswer(page);
    await answer(page, 'p1', a.artist, 'feil');
    expect(await points(page)).toEqual([1, 0]);
    await page.reload();
    await expect(page.getByTestId('steal-panel')).toBeVisible();
    expect(await points(page)).toEqual([1, 0]);
    expect((await currentAnswer(page)).roundId).toBe(a.roundId);
  });
});

test('import av egne lydfiler: metadata fra filnavn, redigering og avspilling', async ({ page }) => {
  // Create a tiny valid WAV file (1 s of a 440 Hz tone)
  const rate = 8000;
  const n = rate * 2;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), 44 + i * 2);
  // Passed as in-memory files: Playwright drops file *paths* with non-ASCII characters on Linux.
  const f1 = { name: 'Testbandet - Første låt.wav', mimeType: 'audio/wav', buffer: buf };
  const f2 = { name: 'uten_metadata.wav', mimeType: 'audio/wav', buffer: buf };

  await openHost(page);
  await page.getByTestId('file-input').setInputFiles([f1, f2]);
  await expect(page.getByText('2 nye')).toBeVisible();
  await expect(page.getByTestId('ready-count')).toHaveText('1');
  await expect(page.getByText('Mangler artist eller tittel')).toBeVisible();
  // Fill in the missing metadata for the second file
  await page.getByLabel('Artist for uten_metadata.wav').fill('Andrebandet');
  await page.getByLabel('Tittel for uten_metadata.wav').fill('Andre låt');
  await expect(page.getByTestId('ready-count')).toHaveText('2');
  await page.getByTestId('start-game').click();
  await expect(page.getByTestId('music-status')).toContainText('Låten spilles');
  // The short file finishes on its own → "Låten er ferdig", buzzing still allowed
  await expect(page.getByTestId('music-status')).toContainText('Låten er ferdig', { timeout: 10_000 });
  await expect(page.getByTestId('buzz-p1')).toBeEnabled();
});

test('talestyring (simulert tale): navneutrop gir ordet, muntlig svar tolkes og sendes', async ({ page }) => {
  await openHost(page, { query: '?mockSpeech=1', settings: { answerMethod: 'voice', autoSubmitSpeech: true } });
  await page.getByTestId('add-demo').click();
  await page.getByTestId('start-game').click();
  await expect(page.getByTestId('mic-status')).toContainText('Lytter etter navn');
  const a = await currentAnswer(page);
  await page.evaluate(() => (window as any).__mockSpeech.emit('Robert!', true, 0.9));
  await expect(page.getByTestId('answer-panel')).toContainText('ROBERT SVARER');
  await expect(page.getByTestId('mic-status')).toContainText('Lytter etter svar');
  await page.evaluate((t) => (window as any).__mockSpeech.emit(`Artisten er ${t.artist}, og låten heter ${t.title}`, true, 0.92), a);
  await expect(page.locator('#answer-artist')).toHaveValue(a.artist);
  await expect(page.locator('#answer-title')).toHaveValue(a.title);
  // auto-submit after the countdown
  await expect(page.getByTestId('reveal-panel')).toBeVisible({ timeout: 10_000 });
  expect(await points(page)).toEqual([0, 2]);
});

test('import av hel mappe: alle lydfiler i mappen og alle undermapper tas med, andre filer hoppes over', async ({ page }) => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const rate = 8000;
  const n = rate;
  const wav = (freq: number) => {
    const buf = Buffer.alloc(44 + n * 2);
    buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
    buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 8000), 44 + i * 2);
    return buf;
  };
  const root = join(mkdtempSync(join(tmpdir(), 'md-folder-')), 'Musikk');
  mkdirSync(join(root, 'Rock', 'Live'), { recursive: true });
  mkdirSync(join(root, 'Pop'), { recursive: true });
  writeFileSync(join(root, 'Toppband - Rotlaat.wav'), wav(330));
  writeFileSync(join(root, 'Rock', 'Rockerne - Hard sang.wav'), wav(440));
  writeFileSync(join(root, 'Rock', 'Live', 'Rockerne - Live sang.wav'), wav(550));
  writeFileSync(join(root, 'Pop', 'Popgruppa - Sommer.wav'), wav(660));
  writeFileSync(join(root, 'cover.jpg'), Buffer.from([0xff, 0xd8, 0xff]));
  writeFileSync(join(root, 'Pop', 'liste.m3u'), '#EXTM3U');
  writeFileSync(join(root, 'Rock', '._Rockerne - Hard sang.wav'), 'macos');

  await openHost(page);
  await page.getByTestId('folder-input').setInputFiles(root);
  await expect(page.getByText('4 nye låter, 0 gjenfunnet, 3 andre filer hoppet over')).toBeVisible();
  await expect(page.getByTestId('ready-count')).toHaveText('4');
  await expect(page.getByText('Musikk/Rock/Live/Rockerne - Live sang.wav')).toBeVisible();
  await expect(page.getByLabel('Artist for Musikk/Pop/Popgruppa - Sommer.wav')).toHaveValue('Popgruppa');

  // Selecting the same folder again finds the same songs (no duplicates)
  await page.getByTestId('folder-input').setInputFiles(root);
  await expect(page.getByText('0 nye låter, 4 gjenfunnet, 3 andre filer hoppet over')).toBeVisible();
  await expect(page.getByTestId('ready-count')).toHaveText('4');

  await page.getByTestId('start-game').click();
  await expect(page.getByTestId('music-status')).toContainText('Låten spilles');
});

test('flere mapper: hver mappe legges til, vises i listen og kan fjernes', async ({ page }) => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const wav = Buffer.alloc(44 + 1600);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + 1600, 4); wav.write('WAVE', 8); wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(1600, 40);
  const base = mkdtempSync(join(tmpdir(), 'md-multi-'));
  const rock = join(base, 'Rock');
  const pop = join(base, 'Pop');
  mkdirSync(join(rock, 'Live'), { recursive: true });
  mkdirSync(pop, { recursive: true });
  writeFileSync(join(rock, 'Band A - Sang 1.wav'), wav);
  writeFileSync(join(rock, 'Live', 'Band A - Sang 2.wav'), wav);
  writeFileSync(join(pop, 'Band B - Sang 3.wav'), wav);

  await openHost(page);
  await page.getByTestId('folder-input').setInputFiles(rock);
  await expect(page.getByTestId('ready-count')).toHaveText('2');
  await expect(page.getByTestId('import-folder')).toContainText('Legg til en mappe til');
  await page.getByTestId('folder-input').setInputFiles(pop);
  await expect(page.getByTestId('ready-count')).toHaveText('3');
  const list = page.getByTestId('folder-list');
  await expect(list).toContainText('Rock');
  await expect(list).toContainText('(2)');
  await expect(list).toContainText('Pop');
  await page.getByRole('button', { name: 'Fjern Rock fra biblioteket' }).click();
  await expect(page.getByTestId('ready-count')).toHaveText('1');
  await expect(list).not.toContainText('Rock');
});
