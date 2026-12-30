import { expect, test, type Page } from '@playwright/test';

/** No outside service answers: only what is saved in the app. */
const alone = (page: Page, home = new URL(test.info().project.use.baseURL!).hostname) => page.route((url) => url.hostname !== home && url.protocol.startsWith('http'), (r) => r.abort());
const count = async (page: Page) => Number(await page.locator('#awake').textContent());
const ready = async (page: Page, path = '/') => { await page.goto(path); await expect(page.locator('#start')).toBeEnabled(); };

test('drop the bass, save their sleep, compare, and share it', async ({ page }) => {
  // Without a graphics card one plan takes minutes, not seconds.
  test.slow();
  const faults: string[] = [];
  page.on('pageerror', (e) => faults.push(e.message));
  await alone(page);
  await ready(page);
  await expect(page.locator('#awake')).toBeHidden();
  await page.locator('#start').click();
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  await page.locator('#save').click();
  const card = page.locator('#result');
  await expect(card).toBeVisible({ timeout: test.info().timeout * 0.6 });
  await expect(card).toContainText('Dance floor unchanged');
  const [before, after] = (await card.innerText()).match(/\d+/g)!.map(Number);
  expect(after!).toBeLessThan(before! * 0.8);
  await expect.poll(() => count(page)).toBe(after);
  await card.getByRole('button', { name: 'Before' }).click();
  await expect.poll(() => count(page)).toBe(before);
  await card.getByRole('button', { name: 'After' }).click();
  await expect.poll(() => count(page)).toBe(after);
  const plan = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Save party plan' }).click();
  expect((await plan).suggestedFilename()).toBe('party-plan.png');
  // Everything is in the link: a fresh visit gets the same party.
  await ready(page, page.url());
  await page.reload();
  await expect(page.locator('#start')).toBeEnabled();
  await page.locator('#start').click();
  await expect.poll(() => count(page)).toBe(after);
  expect(faults).toEqual([]);
});

test('a phone that refuses sound still shows the party, and says so', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.addInitScript(() => { AudioContext.prototype.resume = () => new Promise(() => {}); Object.defineProperty(AudioContext.prototype, 'state', { get: () => 'suspended' }); });
  await alone(page);
  await ready(page);
  await page.locator('#start').click();
  await expect(page.getByRole('button', { name: 'Tap for sound' })).toBeVisible();
  await expect.poll(() => count(page)).toBeGreaterThan(0);
});

test('the story can be skipped, and a broken link still opens a street', async ({ page }) => {
  await alone(page);
  await ready(page, '/#at=99,999&speaker=x&home=;;&face=abc&view=neighbour');
  await page.locator('#watch').click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('#story')).toBeHidden();
  await page.locator('#start').click();
  await expect.poll(() => count(page)).toBeGreaterThan(0);
});
