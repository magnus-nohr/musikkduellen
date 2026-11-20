import { expect, type Page } from '@playwright/test';

export const QUIET = { voice: false, sfx: false, autoAdvance: false, animations: false, answerMethod: 'buzzer' };

/** Start a fresh host page with quiet settings (no TTS, no auto-advance timers). */
export async function openHost(page: Page, opts: { settings?: Record<string, unknown>; query?: string; setup?: Record<string, unknown> } = {}) {
  await page.addInitScript(
    ([settings, setup]) => {
      if (!sessionStorage.getItem('e2e-init')) {
        localStorage.clear();
        localStorage.setItem('md.settings', JSON.stringify(settings));
        if (setup) localStorage.setItem('md.setup', JSON.stringify(setup));
        sessionStorage.setItem('e2e-init', '1');
      }
    },
    [{ ...QUIET, ...(opts.settings ?? {}) }, opts.setup ?? null] as const,
  );
  await page.goto(`/${opts.query ?? ''}`);
  await expect(page.getByTestId('room-code')).toHaveText(/^[A-Z0-9]{4}$/);
}

export async function roomState(page: Page) {
  return page.evaluate(() => (window as unknown as { __musikkduellen: { getState: () => any } }).__musikkduellen.getState());
}

/** Look up the answer key for the current track from the host's own library (test only). */
export async function currentAnswer(page: Page): Promise<{ artist: string; title: string; trackId: string; roundId: string }> {
  await page.waitForFunction(() => {
    const s = (window as unknown as { __musikkduellen: { getState: () => any } }).__musikkduellen.getState();
    return s?.match?.phase === 'round' && s.match.round?.status === 'open';
  });
  return page.evaluate(() => {
    const s = (window as unknown as { __musikkduellen: { getState: () => any } }).__musikkduellen.getState();
    const lib = JSON.parse(localStorage.getItem('md.library') ?? '[]') as Array<{ id: string; artist: string; title: string }>;
    const t = lib.find((x) => x.id === s.match.round.trackId)!;
    return { artist: t.artist, title: t.title, trackId: s.match.round.trackId, roundId: s.match.round.id };
  });
}

export async function points(page: Page) {
  return [await page.getByTestId('points-p1').innerText(), await page.getByTestId('points-p2').innerText()].map(Number);
}

/** Buzz on the main screen for a player and type an answer. */
export async function answer(page: Page, player: 'p1' | 'p2', artist: string, title: string) {
  await page.getByTestId(`buzz-${player}`).click();
  const panel = page.getByTestId('answer-panel');
  await expect(panel).toBeVisible();
  if (await page.locator('#answer-artist').count()) await page.fill('#answer-artist', artist);
  if (await page.locator('#answer-title').count()) await page.fill('#answer-title', title);
  await page.getByTestId('submit-answer').click();
  await expect(panel).toBeHidden();
}

export async function waitForNewRound(page: Page, previousRoundId: string) {
  await expect.poll(async () => (await roomState(page))?.match?.round?.id).not.toBe(previousRoundId);
  await expect(page.getByTestId('buzz-p1')).toBeEnabled();
}
