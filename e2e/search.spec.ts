import { expect, test, type Page } from '@playwright/test';

/** No outside service answers, except where a test says what it would. */
const alone = (page: Page, home = new URL(test.info().project.use.baseURL!).hostname) => page.route((url) => url.hostname !== home && url.protocol.startsWith('http'), (r) => r.abort());
const ready = async (page: Page, path = '/') => { await page.goto(path); await expect(page.locator('#start')).toBeEnabled(); };
const suburb = (name: string, lng: number, lat: number) => ({ geometry: { coordinates: [lng, lat] }, properties: { name, state: 'Karnataka', osm_key: 'place', osm_value: 'suburb' } });
/** Photon, slow by `wait` ms, with an answer for every text. */
const photon = async (page: Page, answers: Record<string, ReturnType<typeof suburb>[]>, wait = 0) => {
  const asked: string[] = [];
  await page.route('https://photon.komoot.io/**', async (r) => {
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    asked.push(q);
    if (wait) await new Promise((ok) => setTimeout(ok, wait));
    await r.fulfill({ json: { features: answers[q] ?? [] } }).catch(() => undefined);
  });
  return asked;
};

test('typing the name of a saved street opens that street, with its own number of buildings awake', async ({ page }) => {
  test.slow();
  await alone(page);
  await ready(page);
  const box = page.locator('#q');
  await page.locator('#start').click();
  await expect(page.locator('#awake')).toHaveText('64');
  for (const [name, awake] of [['Dadar', 48], ['Karol Bagh', 45], ['Indiranagar', 64], ['shimoga', 21], ['Indiranagar', 64]] as const) {
    await box.fill(name);
    await box.press('Enter');
    await expect(page.locator('#place')).toContainText(new RegExp(name === 'shimoga' ? 'Shivamogga' : name));
    await expect(page.locator('#awake')).toHaveText(`${awake}`);
  }
});

test('Enter waits for the real name instead of opening a guess', async ({ page }) => {
  await alone(page);
  const asked = await photon(page, { 'HSR Layout': [suburb('HSR Layout BDA Complex', 77.6375, 12.9137), suburb('HSR Layout', 77.6389, 12.9116)] }, 700);
  await ready(page);
  const box = page.locator('#q'), wanted = page.waitForRequest(/tiles\.openfreemap\.org/);
  await box.fill('HSR Layout');
  await box.press('Enter');
  // The list may already show a guess, but nothing opens until the online answer is there.
  await expect(box).toHaveValue('');
  await wanted;
  expect(asked).toEqual(['HSR Layout']);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('streets-visited')!)[0])).toMatchObject({ title: 'HSR Layout', at: [77.6389, 12.9116] });
});

test('a slip of the finger still opens the place when nobody online answers', async ({ page }) => {
  await alone(page);
  await photon(page, {}, 20_000);
  await ready(page);
  const box = page.locator('#q');
  for (const [typed, title] of [['koramnagala', 'Koramangala'], ['mumabi', 'Mumbai']] as const) {
    await box.fill(typed);
    await box.press('Enter');
    await expect(box).toHaveValue('', { timeout: 6000 });
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('streets-visited')!)[0].title)).toBe(title);
  }
});

test('Enter or the magnifier on an empty box goes nowhere, and a row chosen with the arrows still opens', async ({ page }) => {
  await alone(page);
  await ready(page);
  const box = page.locator('#q');
  await box.click();
  await expect(page.locator('#results').getByRole('option').first()).toBeVisible();
  await box.press('Enter');
  await page.locator('#search button[type=submit]').click();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => localStorage.getItem('streets-visited'))).toBeNull();
  await expect(page.locator('#results')).toBeVisible();
  await box.press('ArrowDown');
  await box.press('ArrowDown');
  await box.press('Enter');
  await expect(page.locator('#place')).toContainText(/Dadar/);
});

test('two Hindi names that differ only in their vowel signs are two searches', async ({ page }) => {
  await alone(page);
  const asked = await photon(page, { 'बूंदी': [suburb('Bundi', 75.64, 25.44)], 'बांदा': [suburb('Banda', 80.34, 25.48)] });
  await ready(page);
  const box = page.locator('#q'), list = page.locator('#results');
  await box.fill('बूंदी');
  await expect(list.getByRole('option', { name: 'Bundi' })).toBeVisible();
  await box.fill('बांदा');
  await expect(list.getByRole('option', { name: 'Banda' })).toBeVisible();
  expect(asked).toEqual(['बूंदी', 'बांदा']);
});

test('a place list that does not come holds nothing up, and joins in when it lands', async ({ page, context }) => {
  await alone(page);
  await photon(page, { 'church street': [suburb('Church Street', 77.605, 12.975)] });
  let land = () => {};
  const landed = new Promise<void>((ok) => { land = ok; });
  // Asked for by a worker, so the page itself does not see it.
  await context.route('**/places.txt', async (r) => { await landed; await r.continue(); });
  await ready(page);
  const box = page.locator('#q'), rows = page.locator('#results').getByRole('option');
  await box.fill('church street');
  await expect(rows.filter({ hasText: 'Church Street' })).toBeVisible({ timeout: 6000 });
  // The roads on the map need nobody, and nobody waits a second time.
  await box.fill('100 feet');
  await expect(rows.first()).toContainText('100 Feet', { timeout: 1200, ignoreCase: true });
  await box.fill('koramangala');
  await expect(page.locator('#results')).toContainText('Search every street');
  await expect(rows).toHaveCount(0);
  land();
  await expect(rows.first()).toContainText('Koramangala');
});

test('Enter opens the online answer when the place list has not come yet, but never something else altogether', async ({ page, context }) => {
  await alone(page);
  await photon(page, { 'HSR Layout': [suburb('HSR Layout', 77.6389, 12.9116)], 'Xqzwv Road': [suburb('Quarry Road', 77.6, 12.9)] }, 300);
  await context.route('**/places.txt', () => undefined);
  await ready(page);
  const box = page.locator('#q'), rows = page.locator('#results').getByRole('option');
  await box.fill('Xqzwv Road');
  await box.press('Enter');
  await expect(rows).toHaveText([/Quarry Road/]);
  await expect(box).toHaveValue('Xqzwv Road');
  await box.fill('HSR Layout');
  await box.press('Enter');
  await expect(box).toHaveValue('');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('streets-visited')!)[0].title)).toBe('HSR Layout');
});
