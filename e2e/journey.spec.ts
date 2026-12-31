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

test('a plan for the whole street outlives a look into a bedroom', async ({ page }) => {
  test.slow();
  const faults: string[] = [];
  page.on('pageerror', (e) => faults.push(e.message));
  await alone(page);
  await ready(page);
  await page.locator('#start').click();
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  await page.locator('#save').click();
  const card = page.locator('#result'), home = page.locator('#home'), side = (name: string) => card.getByRole('button', { name });
  await expect(card).toBeVisible({ timeout: test.info().timeout * 0.6 });
  const told = await card.innerText(), [before, after] = told.match(/\d+/g)!.map(Number);
  // Up on a roof and back down into its bedroom: the plan waits, and sharing still gives the plan.
  const lookInside = async () => {
    await page.keyboard.press('v');
    await expect(card).toBeHidden();
    await page.locator('#up-back').click();
    await expect(home).toBeVisible();
    await expect(card).toBeHidden();
  };
  await lookInside();
  const picture = page.waitForEvent('download');
  await page.locator('#share-now').click();
  expect((await picture).suggestedFilename()).toBe('party-plan.png');
  await page.locator('#home-close').click();
  await expect(card).toBeVisible();
  expect(await card.innerText()).toBe(told);
  await expect.poll(() => count(page)).toBe(after);
  // The card comes back on the side it was left on, and still works.
  await side('Before').click();
  await expect.poll(() => count(page)).toBe(before);
  await lookInside();
  await page.keyboard.press('Escape');
  await expect(side('Before')).toHaveAttribute('aria-pressed', 'true');
  await side('After').click();
  await expect.poll(() => count(page)).toBe(after);
  // Put away, it stays away until somebody asks again. The answer is the same one, at once.
  await side('Close').click();
  await expect(card).toBeHidden();
  await lookInside();
  await page.locator('#home-close').click();
  await expect(home).toBeHidden();
  await expect(card).toBeHidden();
  await page.locator('#save').click();
  await expect(card).toBeVisible({ timeout: 2000 });
  expect(await card.innerText()).toBe(told);
  // Another loudness is another party.
  await page.locator('#fader').press('ArrowDown');
  await expect(card).toBeHidden();
  await lookInside();
  await page.locator('#home-close').click();
  await expect(home).toBeHidden();
  await expect(card).toBeHidden();
  expect(faults).toEqual([]);
});

test('an answer for one bedroom takes the place of the plan for the street', async ({ page }) => {
  test.slow();
  await alone(page);
  await ready(page);
  await page.locator('#start').click();
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  await page.locator('#save').click();
  const card = page.locator('#result'), answer = page.locator('#answer');
  await expect(card).toBeVisible({ timeout: test.info().timeout * 0.4 });
  await page.keyboard.press('v');
  await page.locator('#up-back').click();
  // Called off halfway, the street keeps its plan.
  await page.locator('#kinder').click();
  await expect(page.locator('#kinder')).toHaveClass(/busy/);
  await page.locator('#home-close').click();
  await expect(card).toBeVisible();
  await page.keyboard.press('v');
  await page.locator('#up-back').click();
  await page.locator('#kinder').click();
  await expect(answer).toBeVisible({ timeout: test.info().timeout * 0.4 });
  await page.locator('#home-close').click();
  await expect(page.locator('#home')).toBeHidden();
  await expect(card).toBeHidden();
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

/** Picks one of the streets saved in the app from the list under the search box. */
const pick = async (page: Page, name: string) => { await page.locator('#q').click(); await page.locator('#results').getByRole('option', { name }).click(); };
/** The plan search refuses to begin while the camera is still down on the road, so once it begins the camera has landed. */
const landed = async (page: Page) => {
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  await page.locator('#save').click();
  await expect(page.locator('#save')).toContainText(/Aiming|Trying spots/);
};

test('streets searched before the start open on the road, and the party there works', async ({ page }) => {
  test.slow();
  const faults: string[] = [];
  page.on('pageerror', (e) => faults.push(e.message));
  await alone(page);
  await ready(page);
  for (const name of ['Karol Bagh', 'Dadar']) {
    await pick(page, name);
    await expect(page.locator('#q')).toHaveAttribute('placeholder', new RegExp(name));
    await expect(page.locator('body')).toHaveClass(/opening/);
  }
  await page.locator('#start').click();
  await landed(page);
  await expect(page.locator('#result')).toBeVisible({ timeout: test.info().timeout * 0.6 });
  expect(faults).toEqual([]);
});

test('"use my location" before the start opens that street', async ({ page, context }) => {
  const faults: string[] = [];
  page.on('pageerror', (e) => faults.push(e.message));
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 13.9299, longitude: 75.5681 });
  await alone(page);
  await ready(page);
  await page.locator('#locate').click();
  await expect(page.locator('#q')).toHaveAttribute('placeholder', 'My street');
  await page.locator('#start').click();
  await landed(page);
  expect(faults).toEqual([]);
});

test('a street searched right after the start opens while the camera is still on the road', async ({ page }) => {
  const faults: string[] = [];
  page.on('pageerror', (e) => faults.push(e.message));
  await alone(page);
  await ready(page);
  await page.locator('#start').click();
  await pick(page, 'Dadar');
  await expect(page.locator('#q')).toHaveAttribute('placeholder', /Dadar/);
  await landed(page);
  expect(faults).toEqual([]);
});

/** The map service answers, but nobody has mapped a single building there. */
const bareMap = async (page: Page) => {
  await page.route('https://tiles.openfreemap.org/**', (r) => (r.request().url().endsWith('/planet') ? r.fulfill({ json: { tiles: ['https://tiles.openfreemap.org/t/{z}/{x}/{y}.pbf'] } }) : r.fulfill({ body: '' })));
};
/** Nothing in the dock may call anybody asleep, and its words stay on the screen. */
const noSleepers = async (page: Page, words: RegExp) => {
  await expect(page.locator('#awake-word')).toHaveText(words);
  await expect(page.locator('#count .face')).toBeHidden();
  await expect(page.locator('#awake')).toBeHidden();
  await expect(page.locator('#fader .nap')).toBeHidden();
  const word = (await page.locator('#awake-word').boundingBox())!, party = (await page.locator('#party').boundingBox())!;
  expect(word.x).toBeGreaterThanOrEqual(0);
  expect(word.x + word.width).toBeLessThanOrEqual(party.x);
  expect(party.x + party.width).toBeLessThanOrEqual(page.viewportSize()!.width);
};

test('a street without mapped buildings never says that anybody sleeps', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await alone(page);
  await bareMap(page);
  await ready(page, '/#at=10.00000,76.00000&place=Bare');
  await page.locator('#start').click();
  await noSleepers(page, /^No buildings\s*mapped here$/);
  await expect(page.locator('#spoken')).toContainText('No buildings mapped here');
  const toast = page.locator('#toast'), sorry = 'No buildings are mapped here, so I cannot tell who would wake. Add them first.';
  await page.locator('#more').click();
  await page.locator('#climb').click();
  await expect(toast).toContainText(sorry);
  await page.locator('#share-now').click();
  await expect(toast).toContainText(sorry);
  await page.locator('#save').click();
  await expect(toast).toContainText(sorry);
  await toast.getByRole('button', { name: 'Add a building' }).click();
  await expect(page.locator('#drawing')).toBeVisible();
  await expect(toast).toBeHidden();
});

test('an engine that fails gives no count and no sleepers, and Save tries again', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage, w = window as unknown as { broken: boolean };
    w.broken = true;
    Worker.prototype.postMessage = function (this: Worker, m: { id: number; ask?: string }, ...more: never[]) {
      if (w.broken && m?.ask === 'listen') setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: { id: m.id, error: 'made to fail', kind: 'other' } })), 50);
      else send.call(this, m, ...more);
    } as never;
  });
  await alone(page);
  await ready(page);
  await page.locator('#start').click();
  await noSleepers(page, /^Could not count\.\s*Move the speaker\.$/);
  await page.locator('#save').click();
  await expect(page.locator('#toast')).toContainText('The wave engine stumbled');
  await noSleepers(page, /^Could not count/);
  await page.evaluate(() => { (window as unknown as { broken: boolean }).broken = false; });
  await page.locator('#save').click();
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  await expect(page.locator('#awake')).toBeVisible();
});

test('no building over the line is not the same as everyone asleep', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await alone(page);
  await ready(page);
  await page.locator('#start').click();
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  await page.locator('#fader').press('End');
  await expect(page.locator('#awake-word')).toHaveText(/^No building\s*over the line$/);
  await expect(page.locator('#count .face')).toBeVisible();
  await page.locator('#save').click();
  await expect(page.locator('#toast')).toContainText('No building is over the 60 dB line. That line is an estimate');
  await page.locator('#play').click();
  await expect(page.locator('#awake-word')).toHaveText('Everyone is asleep');
});

for (const [when, delay] of [['right after the start', 0], ['before the first waves are in', 1500]] as const) test(`a street that fails to load ${when} leaves the old one working`, async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript((ms) => {
    const send = Worker.prototype.postMessage;
    if (ms) Worker.prototype.postMessage = function (this: Worker, m: { ask?: string }, ...more: never[]) { if (m?.ask === 'listen') setTimeout(() => send.call(this, m, ...more), ms); else send.call(this, m, ...more); } as never;
  }, delay);
  await alone(page);
  await ready(page);
  await page.locator('#start').click();
  await page.locator('#q').fill('10, 76');
  await page.locator('#q').press('Enter');
  await expect(page.locator('#toast')).toHaveText('The map is not answering. Try Indiranagar, Dadar, Karol Bagh or Shivamogga.');
  // The camera comes down by itself, and the count is there without another press.
  await expect(page.locator('body')).not.toHaveClass(/opening|loading/);
  await expect(page.locator('#awake')).toBeVisible();
  await landed(page);
});

test('a street that takes longer than the camera still opens', async ({ page }) => {
  const faults: string[] = [];
  page.on('pageerror', (e) => faults.push(e.message));
  await alone(page);
  await page.route(/tiles\/11506-7309\.bin/, async (r) => { await new Promise((ok) => setTimeout(ok, 3200)); await r.continue(); });
  await ready(page);
  await page.locator('#start').click();
  await pick(page, 'Dadar');
  await expect(page.locator('#q')).toHaveAttribute('placeholder', /Dadar/);
  await landed(page);
  await expect(page.locator('body')).not.toHaveClass(/opening/);
  expect(faults).toEqual([]);
});
