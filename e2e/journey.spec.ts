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
  await expect(card).toContainText('Dance floor: same average loudness.');
  await expect(card).toContainText('You need two bass speakers. The dance floor stays where it is.');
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

test('a plan for the whole street outlives a look into a bedroom', { tag: '@heavy' }, async ({ page }) => {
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

test('an answer for one bedroom takes the place of the plan for the street', { tag: '@heavy' }, async ({ page }) => {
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

/** Another person on another device opens this address. */
const elsewhere = async (page: Page, url: string) => {
  const context = await page.context().browser()!.newContext({ viewport: page.viewportSize() }), other = await context.newPage();
  await alone(other, new URL(url).hostname);
  await ready(other, url);
  return other;
};
/** What the share button puts in the chat, without the words around it. */
const shared = async (page: Page, press: string) => {
  await page.evaluate(() => { navigator.clipboard.writeText = async (t) => { (window as unknown as { sent: string }).sent = t; }; });
  await page.locator(press).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { sent?: string }).sent)).toContain('http');
  return page.evaluate(() => (window as unknown as { sent: string }).sent.match(/http\S+/)![0]);
};

test('a plan link opens the finished plan, and a neighbour hears that plan', { tag: '@heavy' }, async ({ page }) => {
  test.slow();
  await alone(page);
  // The slider is already down, which is what a crew would never guess.
  await ready(page, '/#at=19.0225,72.8405&place=Dadar&size=dj&bass=-8');
  await page.locator('#start').click();
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  await page.locator('#save').click();
  const card = page.locator('#result');
  await expect(card).toBeVisible({ timeout: test.info().timeout * 0.4 });
  const told = await card.innerText(), [before, after] = told.match(/\d+/g)!.map(Number), floor = await page.locator('#party-db').textContent();
  expect(told).toMatch(/Set the bass [\d.]+ dB below full volume\./);
  // Looking at the party before the plan does not change what is sent.
  await card.getByRole('button', { name: 'Before' }).click();
  await expect.poll(() => count(page)).toBe(before);
  const url = await shared(page, '#share-now');
  expect(url.length).toBeLessThan(200);

  const theirs = await elsewhere(page, url), plan = theirs.locator('#result');
  await expect(theirs.locator('.lede')).toHaveText('This is the party plan you were sent.');
  await theirs.getByRole('button', { name: 'See the plan' }).click();
  await expect(plan).toBeVisible();
  expect(await plan.innerText()).toBe(`This is the party plan you were sent.\n\n${told}`);
  await expect.poll(() => count(theirs)).toBe(after);
  await expect(theirs.locator('#party-db')).toHaveText(floor!);
  await plan.getByRole('button', { name: 'Before' }).click();
  await expect.poll(() => count(theirs)).toBe(before);
  await plan.getByRole('button', { name: 'After' }).click();
  await expect.poll(() => count(theirs)).toBe(after);
  const picture = theirs.waitForEvent('download');
  await plan.getByRole('button', { name: 'Save party plan' }).click();
  expect((await picture).suggestedFilename()).toBe('party-plan.png');
  // Passed on, it is still the same link. A reload is still the same plan.
  expect(await shared(theirs, '#share-now')).toBe(url);
  await theirs.reload();
  await theirs.getByRole('button', { name: 'See the plan' }).click();
  await expect(plan).toContainText(told.split('\n').at(-6)!);
  await theirs.context().close();

  // The loudest bedroom, while "Before" is still playing here.
  await page.keyboard.press('v');
  await page.locator('#up-back').click();
  const [street, away] = (await page.locator('#home-where').textContent())!.split(', ');
  const door = await shared(page, '#tell');
  expect(door).toContain('view=neighbour');
  expect(door).not.toContain('was=');
  await page.locator('#home-close').click();
  await card.getByRole('button', { name: 'After' }).click();
  await expect.poll(() => count(page)).toBe(after);
  const neighbour = await elsewhere(page, door);
  await neighbour.locator('#start').click();
  await expect.poll(() => count(neighbour)).toBe(after);
  await expect(neighbour.locator('#party-db')).toHaveText(floor!);
  // The same bedroom, but the speakers stand where the plan puts them.
  await expect(neighbour.locator('#home-where')).toContainText(street!);
  await expect(neighbour.locator('#home-where')).not.toContainText(away!);
  await neighbour.context().close();
});

test('a plan for one bedroom opens in that bedroom', { tag: '@heavy' }, async ({ page }) => {
  test.slow();
  await alone(page);
  await ready(page);
  await page.locator('#start').click();
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  await expect(page.locator('body')).not.toHaveClass(/opening/);
  await page.locator('#home').waitFor({ state: 'attached' });
  await page.keyboard.press('v');
  await page.locator('#up-back').click();
  await page.locator('#kinder').click();
  const answer = page.locator('#answer');
  await expect(answer).toBeVisible({ timeout: test.info().timeout * 0.6 });
  const told = await answer.innerText(), where = await page.locator('#home-where').textContent();
  const theirs = await elsewhere(page, await shared(page, '#share-now'));
  await theirs.locator('#start').click();
  await expect(theirs.locator('#answer')).toBeVisible();
  expect(await theirs.locator('#answer').innerText()).toBe(`This is the party plan you were sent.\n\n${told}`);
  await expect(theirs.locator('#home-where')).toHaveText(where!);
  await theirs.context().close();
});

test('a plan for one bedroom stays in its link when the party moved far, and after a reload', { tag: '@heavy' }, async ({ page }) => {
  await alone(page);
  // The old dance floor is 50 m from where the speakers stand now.
  await ready(page, '/#at=12.9719,77.6412&place=Indiranagar,+Bengaluru&speaker=12.9722513,77.641171&size=dj&bass=-0.824&floor=12.97216545,77.641183743&face=147.5&lift=1.785&home=12.9717468,77.6414993&was=12,56,,0,0&window=shut');
  for (let visit = 0; visit < 2; visit++) {
    await page.getByRole('button', { name: 'See the plan' }).click();
    await expect(page.locator('#answer .big-line')).toContainText(/64\s*38/);
    await expect(page.locator('#answer')).toContainText('Move the speakers 40 m north.');
    await expect(page.locator('#window')).toHaveAttribute('aria-pressed', 'false');
    if (!visit) await page.reload();
  }
  // Written by hand: a dance floor that stayed behind is out of earshot, so the dancers go where the speakers are.
  await page.goto('about:blank');
  await ready(page, '/#at=12.9719,77.6412&place=Indiranagar&speaker=12.9722513,77.641171&size=dj&face=147.5&lift=1.785&was=12,56,,0,0,0,40');
  await page.locator('#start').click();
  await expect.poll(async () => Number(await page.locator('#party-db').textContent())).toBeGreaterThan(80);
});

test('a dare is won by doing something, not by pressing play', async ({ page }) => {
  test.slow();
  await alone(page);
  // From before places had seven decimals. The street has 64 awake, so 70 is beaten as it stands.
  await ready(page, '/#at=12.97190%2C77.64120&place=Indiranagar&size=dj&beat=70&with=dj%2C0.0');
  await page.locator('#start').click();
  const dare = page.locator('#dare');
  await expect(dare).toHaveText('Beat 70');
  await expect.poll(() => count(page)).toBe(64);
  // A hair less bass is not a better party either.
  await page.locator('#fader').press('ArrowDown');
  await page.locator('#fader').press('ArrowUp');
  await expect.poll(() => count(page)).toBe(64);
  await expect(page.locator('#spoken')).toContainText('64 buildings awake');
  await expect(dare).toHaveText('Beat 70');
  await page.locator('#save').click();
  await expect(page.locator('#result')).toBeVisible({ timeout: test.info().timeout * 0.6 });
  await expect(dare).toHaveText('28 is yours');
});

test('a link with nonsense for a plan opens the party in it', async ({ page }) => {
  const faults: string[] = [];
  page.on('pageerror', (e) => faults.push(e.message));
  await alone(page);
  // A place far outside, one inside a building, and a dance floor that got much less than the link claims.
  for (const was of ['700,700,,0,0', '40,0,,0,0', '0,0,,8,0']) {
    await page.goto('about:blank');
    await ready(page, `/#at=12.9719,77.6412&place=Indiranagar&speaker=12.9717386,77.6412613&size=dj&face=2.518&lift=0.614&was=${was}`);
    await page.locator('#start').click();
    await expect.poll(() => count(page)).toBe(30);
    await expect(page.locator('#spoken')).toContainText('30 buildings awake');
    await expect(page.locator('#result')).toBeHidden();
  }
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

test('a location that arrives during the story changes nothing, and says so afterwards', { tag: '@heavy' }, async ({ page }) => {
  test.slow();
  const faults: string[] = [];
  page.on('pageerror', (e) => faults.push(e.message));
  page.on('console', (m) => { if (m.text().startsWith('story:')) faults.push(m.text()); });
  await alone(page);
  // The answer comes when the test says so: Dadar.
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = (ok) => { Object.assign(window, { answer: () => ok({ coords: { latitude: 19.0225, longitude: 72.8405 } } as GeolocationPosition) }); }; });
  await ready(page);
  await page.locator('#locate').click();
  await page.locator('#watch').click();
  await expect(page.locator('.caption')).toContainText('buildings awake', { timeout: 40_000 });
  await page.evaluate(() => (window as unknown as { answer(): void }).answer());
  // Told to the end, about the same street.
  await expect(page.locator('#story')).toBeHidden({ timeout: 80_000 });
  await expect(page.locator('#result .big-line')).toContainText(/64\s*28/);
  await expect.poll(() => count(page)).toBe(28);
  await expect(page.locator('#toast')).toContainText('Try again in a moment');
  expect(page.url()).toContain('at=12.9719');
  expect(faults).toEqual([]);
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
    await expect(page.locator('#place')).toContainText(new RegExp(name));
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
  await expect(page.locator('#place')).toHaveText('My street');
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
  await expect(page.locator('#place')).toContainText(/Dadar/);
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
  await expect(page.locator('#party-db')).toHaveText('–');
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
  await expect(page.locator('#place')).toContainText(/Dadar/);
  await landed(page);
  await expect(page.locator('body')).not.toHaveClass(/opening/);
  expect(faults).toEqual([]);
});

test('the dancers never stand on the speaker, in a narrow lane, from a link or after a drag', async ({ page }) => {
  test.slow();
  await alone(page);
  const loud = async () => Number(await page.locator('#party-db').textContent());
  // About 95 dB ten metres away. On top of the speaker it was 105 to 109.
  for (const link of ['at=28.6514,77.1907&place=Karol+Bagh', 'at=12.9719,77.6412&place=Indiranagar&speaker=12.9718968,77.6412484&floor=12.9718968,77.6412484']) {
    await page.goto('about:blank');
    await ready(page, `/#${link}&size=dj`);
    await page.locator('#start').click();
    await expect(page.locator('#spoken')).toContainText('buildings awake');
    expect(await loud()).toBeGreaterThan(85);
    expect(await loud()).toBeLessThan(100);
  }
  await expect(page.locator('body')).not.toHaveClass(/opening/);
  // The floor is put somewhere by hand, then the speaker is dragged onto it.
  await page.locator('button.floor').press('ArrowDown');
  await expect.poll(() => page.url()).toContain('floor=');
  /** Where the speaker touches the ground, and the middle of the dance floor. */
  const places = async () => { const s = (await page.locator('.speaker').boundingBox())!, f = (await page.locator('button.floor').boundingBox())!; return [s.x + s.width / 2, s.y + s.height - 6, f.x + f.width / 2, f.y + f.height / 2]; };
  // Not while the camera is still on its way.
  let now = '';
  await expect.poll(async () => { const was = now; now = `${await places()}`; await page.waitForTimeout(300); return was === now; }).toBe(true);
  const [x, y, toX, toY] = await places();
  await page.mouse.move(x!, y! - 20);
  await page.mouse.down();
  await page.mouse.move(toX!, toY! - 20, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.url()).not.toContain('floor=');
  await expect(page.locator('#count')).not.toHaveClass(/rough/);
  expect(await loud()).toBeLessThan(100);
});

test('a plan says so when somebody who stays awake gets louder, on the card, in the picture and in the link', async ({ page }) => {
  test.slow();
  await page.addInitScript(() => { const real = CanvasRenderingContext2D.prototype.fillText, w = window as unknown as { written: string[] }; w.written = []; CanvasRenderingContext2D.prototype.fillText = function (this: CanvasRenderingContext2D, text: string, ...at: [number, number]) { w.written.push(text); real.call(this, text, ...at); } as typeof real; });
  await alone(page);
  await ready(page, '/#at=13.9299,75.5681&place=Shivamogga&speaker=13.9288903,75.567248&size=dj');
  await page.locator('#start').click();
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  await page.locator('#save').click();
  const card = page.locator('#result'), louder = /\d+ buildings? stays? awake and gets? louder, (by|up to) [\d.]+ dB\./;
  await expect(card).toBeVisible({ timeout: test.info().timeout * 0.6 });
  await expect(card).toContainText(louder);
  const [words] = (await card.innerText()).match(louder)!, picture = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Save party plan' }).click();
  await picture;
  const written = await page.evaluate(() => (window as unknown as { written: string[] }).written);
  expect(written).toContain(words);
  expect(written.join()).toContain('You need two bass speakers.');
  // The picture is passed on to people who cannot reach this test server.
  expect(written).toContain('bass-through-my-street-mocha.vercel.app');
  expect(written.join()).toContain('Map © OpenStreetMap contributors © OpenMapTiles.');
  expect(written.join()).not.toContain(new URL(page.url()).host);
  const theirs = await elsewhere(page, page.url());
  await theirs.getByRole('button', { name: 'See the plan' }).click();
  await expect(theirs.locator('#result')).toContainText(words!);
  await theirs.context().close();
});

test('the clock gives the 10 pm rule on New Year’s Eve, and goes away while the street changes', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.clock.setFixedTime(new Date('2026-12-31T22:40:00+05:30'));
  await alone(page);
  // The second street is given another country's time, and a slow answer.
  let late = () => {};
  const waiting = new Promise<void>((ok) => { late = ok; });
  await page.route('https://api.open-meteo.com/**', async (r) => {
    const second = r.request().url().includes('latitude=19.0');
    if (second) await waiting;
    await r.fulfill({ json: second ? { utc_offset_seconds: 0, timezone: 'Europe/London' } : { utc_offset_seconds: 19_800, timezone: 'Asia/Kolkata', current: { temperature_2m: 21.4 } } });
  });
  await ready(page);
  await page.locator('#start').click();
  const clock = page.locator('#clock');
  await expect(clock).toContainText('10:40 pm, 21° outdoor speakers off unless the state allows tonight');
  // A phone has no room for both, and the rule is the one that stays.
  await expect(clock.locator('i')).toBeHidden();
  await pick(page, 'Dadar');
  await expect(page.locator('#place')).toContainText(/Dadar/);
  await expect(clock).toBeHidden();
  late();
  await expect(clock).toHaveText('5:10 pm 6 h 50 min to the New Year');
});

test('the search services get what the help says they get', async ({ page }) => {
  await alone(page);
  const asked: string[] = [];
  await page.route('https://photon.komoot.io/**', (r) => { const u = new URL(r.request().url()); asked.push(`photon ${u.searchParams.get('q') ?? 'halls'} ${u.searchParams.get('lat')},${u.searchParams.get('lon')}`); return r.fulfill({ json: { features: [] } }); });
  await page.route('https://nominatim.openstreetmap.org/**', (r) => { const u = new URL(r.request().url()); asked.push(`nominatim ${[...u.searchParams.keys()].join()} ${u.searchParams.get('q')}`); return r.fulfill({ json: [] }); });
  await ready(page);
  const box = page.locator('#q'), list = page.locator('#results');
  // A pause is enough, although the first suggestion is built in. Three letters are not.
  await box.fill('Dad');
  await expect(list.getByRole('option').first()).toBeVisible();
  await page.waitForTimeout(600);
  expect(asked).toEqual([]);
  await box.fill('Dadar');
  await expect.poll(() => asked).toEqual(['photon Dadar 13.0,77.6']);
  // Photon has answered these words, so Enter asks only the other one, and it gets no place.
  await box.fill('Xqzwv Road');
  await expect.poll(() => asked.length).toBe(2);
  await expect(list.getByRole('option')).toHaveCount(0);
  await box.press('Enter');
  await expect(list).toContainText('No street found');
  expect(asked.slice(1)).toEqual(['photon Xqzwv Road 13.0,77.6', 'nominatim q,format,limit Xqzwv Road']);
  await box.fill('');
  await list.getByText('Wedding halls near here').click();
  await expect(list).toContainText('No hall is mapped near here');
  expect(asked.slice(3)).toEqual(['photon halls 12.97,77.64']);
});

test('one bedroom gets one verdict, for the window as it is, and more help while somebody still stirs', { tag: '@heavy' }, async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1440, height: 900 });
  await alone(page);
  await ready(page);
  await page.locator('#start').click();
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  await expect(page.locator('body')).not.toHaveClass(/opening/);
  await page.keyboard.press('v');
  await page.locator('#up-back').click();
  const word = page.locator('#home-word'), answer = page.locator('#answer'), verdict = answer.locator('em'), kinder = page.locator('#kinder'), pane = page.locator('#window');
  // Planned with the window shut, and then somebody opens it.
  await pane.click();
  await kinder.click();
  await expect(answer).toBeVisible({ timeout: test.info().timeout * 0.4 });
  await expect(word).toHaveText('Dull thump');
  await expect(verdict).toHaveText('Below the line with the window shut.');
  await pane.click();
  await expect(word).toHaveText('Hard to sleep');
  await expect(verdict).toHaveText('Too loud with the window open.');
  await pane.click();
  await answer.getByRole('button', { name: 'Before' }).click();
  await expect(verdict).toHaveText('Too loud with the window shut.');
  await answer.getByRole('button', { name: 'After' }).click();
  await expect(verdict).toHaveText('Below the line with the window shut.');
  // Another loudness ends that answer. Under the line and still stirring, there is more to ask for.
  await page.locator('#fader').press('ArrowDown');
  await expect(answer).toBeHidden();
  await expect(word).toHaveText('Dull thump');
  await kinder.click();
  await expect(answer).toBeVisible({ timeout: test.info().timeout * 0.4 });
  await expect(word).toHaveText('Barely there');
  await expect(verdict).toHaveText('They should sleep with the window shut.');
  await expect(answer).toContainText(/For this bedroom the party gives up [\d.]+ dB on the dance floor\./);
  await expect(kinder).toBeHidden();
});

test('"Save party plan" can always be pressed: nothing covers it and a long card scrolls, on laptops and phones', { tag: '@heavy' }, async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1440, height: 900 });
  await alone(page);
  await ready(page);
  await page.locator('#start').click();
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  await expect(page.locator('body')).not.toHaveClass(/opening/);
  const reachable = async (card: string) => {
    const keep = page.locator(`${card} .keep`);
    // The longest message there is, because it lies on top of everything.
    await page.locator('#toast').evaluate((t) => { t.hidden = false; t.textContent = 'No buildings are mapped here, so I cannot tell who would wake. Add them first. '.repeat(2); });
    for (const [width, height] of [[1440, 900], [1366, 768], [1366, 657], [1366, 633], [1280, 720], [1024, 600], [844, 390], [768, 1024], [390, 844], [360, 640]] as const) {
      await page.setViewportSize({ width, height });
      // What the eye sees at the middle and near the corners, without scrolling first.
      await expect.poll(() => keep.evaluate((b) => { const r = b.getBoundingClientRect(); return [[0.5, 0.5], [0.05, 0.15], [0.95, 0.15], [0.05, 0.85], [0.95, 0.85]].map(([x, y]) => { const e = document.elementFromPoint(r.x + r.width * x!, r.y + r.height * y!); return b.contains(e) ? 'button' : e?.closest('[id]')?.id ?? 'off the screen'; }).join(); }), { message: `${card} at ${width}x${height}`, timeout: 5000 }).toBe('button,button,button,button,button');
      // Whatever is too long scrolls, so the last step can be read above the buttons.
      const spot = await page.evaluate((s) => { const box = document.querySelector(s)!, el = box.closest<HTMLElement>('.home, .result')!; el.scrollTop = el.scrollHeight; const l = box.querySelector('.steps li:last-child')!.getBoundingClientRect(), a = box.querySelector('.acts')!.getBoundingClientRect(), r = el.getBoundingClientRect(), hidden = Math.max(l.bottom - a.top, r.top - l.top, -r.top, r.bottom - innerHeight); el.scrollTop = 0; return hidden; }, card);
      expect(spot, `${card} at ${width}x${height}`).toBeLessThanOrEqual(1);
    }
    // Under a resting mouse it stays as solid as before. Half see-through it looked switched off.
    await keep.hover();
    await expect.poll(() => keep.evaluate((b) => getComputedStyle(b).backgroundColor)).toMatch(/^rgb\(/);
    const picture = page.waitForEvent('download');
    await keep.click();
    expect((await picture).suggestedFilename()).toBe('party-plan.png');
    await page.setViewportSize({ width: 1440, height: 900 });
  };
  await page.locator('#save').click();
  await expect(page.locator('#result')).toBeVisible({ timeout: test.info().timeout * 0.4 });
  await reachable('#result');
  await page.keyboard.press('v');
  await page.locator('#up-back').click();
  await page.locator('#kinder').click();
  await expect(page.locator('#answer')).toBeVisible({ timeout: test.info().timeout * 0.4 });
  await reachable('#answer');
});

/** Puts a hand on the wave engine: "hold" keeps full wave runs waiting until "ok", "fail" makes them break down. */
const engine = (page: Page, mode: 'ok' | 'hold' | 'fail') => page.evaluate((m) => { (window as unknown as { engine: (m: string) => void }).engine(m); }, mode);
const steered = (page: Page, first: 'ok' | 'hold' | 'fail') => page.addInitScript((start) => {
  const send = Worker.prototype.postMessage, held: (() => void)[] = [];
  let mode = start as string;
  (window as unknown as { engine: (m: string) => void }).engine = (m) => { mode = m; if (m === 'ok') held.splice(0).forEach((go) => go()); };
  Worker.prototype.postMessage = function (this: Worker, m: { id: number; ask?: string }, ...more: never[]) {
    if (m?.ask !== 'listen' || mode === 'ok') send.call(this, m, ...more);
    else if (mode === 'hold') held.push(() => send.call(this, m, ...more));
    else setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: { id: m.id, error: 'made to fail', kind: 'other' } })), 50);
  } as never;
}, first);

test('Share waits for the new spot, and never sends the old one when the waves fail', { tag: '@heavy' }, async ({ page }) => {
  await steered(page, 'ok');
  await alone(page);
  await ready(page);
  await page.locator('#start').click();
  await expect.poll(() => count(page)).toBe(64);
  await expect(page.locator('body')).not.toHaveClass(/opening/);
  await page.evaluate(() => { navigator.clipboard.writeText = async (t) => { (window as unknown as { sent?: string }).sent = t; }; });
  const sent = () => page.evaluate(() => (window as unknown as { sent?: string }).sent ?? ''), share = page.locator('#share-now');
  const move = async (key: string) => { await page.keyboard.down(key); await expect(page.locator('body')).toHaveClass(/driving/); await page.waitForTimeout(700); await page.keyboard.up(key); await expect(page.locator('body')).not.toHaveClass(/driving/); };
  await engine(page, 'hold');
  await move('ArrowUp');
  await share.click();
  await expect(share).toHaveClass(/busy/);
  await page.waitForTimeout(600);
  expect(await sent()).toBe('');
  await engine(page, 'ok');
  await expect.poll(sent).toContain('http');
  await expect(share).not.toHaveClass(/busy/);
  await expect(page.locator('#count')).not.toHaveClass(/rough/);
  await expect(page.locator('#spoken')).toContainText('buildings awake');
  const now = await count(page);
  expect(now).not.toBe(64);
  expect(await sent()).toContain(`My speaker keeps ${now} buildings awake`);
  expect(await sent()).toContain(`beat=${now}`);
  // The next spot cannot be worked out. The count of the last one is not an answer for it.
  await engine(page, 'fail');
  await page.evaluate(() => { (window as unknown as { sent?: string }).sent = ''; });
  await move('ArrowDown');
  await share.click();
  await expect(page.locator('#toast')).toContainText('The wave engine stumbled');
  await expect(share).not.toHaveClass(/busy/);
  await expect(page.locator('#awake-word')).toHaveText(/^Could not count/);
  expect(await sent()).toBe('');
});

test('the dance floor shows no number while the street is still being worked out', { tag: '@heavy' }, async ({ page }) => {
  await steered(page, 'hold');
  await alone(page);
  await ready(page);
  await page.locator('#start').click();
  const loud = page.locator('#party-db'), spoken = page.locator('#spoken');
  await expect(page.locator('#awake-word')).toHaveText('Working it out…');
  await expect(loud).toHaveText('–');
  await expect(spoken).toHaveText('Working it out….');
  await engine(page, 'ok');
  await expect(loud).toHaveText('95');
  await expect(spoken).toHaveText('64 buildings awake. Dance floor about 95 decibels of bass.');
});

test('a plan survives the size that is on already, a real check, and waves that fail when its link opens', { tag: '@heavy' }, async ({ page }) => {
  test.slow();
  await steered(page, 'ok');
  await alone(page);
  await ready(page);
  await page.locator('#start').click();
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  await page.locator('#save').click();
  const card = page.locator('#result'), more = page.locator('#more'), probe = page.locator('#probe');
  await expect(card).toBeVisible({ timeout: test.info().timeout * 0.4 });
  const told = await card.innerText();
  await more.click();
  await page.locator('[data-size=dj]').click();
  await page.keyboard.press('2');
  await expect(card).toBeVisible();
  await page.locator('#real').click();
  await expect(probe).toBeVisible();
  await expect(card).toBeHidden();
  await probe.getByRole('button', { name: 'Close' }).click();
  await expect(probe).toBeHidden();
  expect(await card.innerText()).toBe(told);
  await expect.poll(() => page.url()).toContain('was=');
  const url = page.url();
  // Another size is another party.
  await page.keyboard.press('1');
  await expect(card).toBeHidden();

  // The plan arrives, but the engine does not start. It is still the plan that was sent, and the address keeps it.
  await steered(page, 'fail');
  await page.evaluate(() => history.replaceState(null, ''));
  await page.goto('about:blank');
  await ready(page, url);
  await page.locator('#start').click();
  await expect(page.locator('#awake-word')).toHaveText(/^Could not count/);
  await page.locator('#save').click();
  await expect(page.locator('#save')).not.toHaveClass(/busy/);
  await expect(card).toBeHidden();
  expect(page.url()).toBe(url);
  await engine(page, 'ok');
  await page.locator('#save').click();
  await expect(card).toBeVisible();
  expect(await card.innerText()).toBe(`This is the party plan you were sent.\n\n${told}`);
});

test('the map credit can be read on the opening screen, in the story and on a roof, and lies on nothing else', { tag: '@heavy' }, async ({ page }) => {
  test.slow();
  await alone(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  const credit = page.locator('.maplibregl-ctrl-attrib');
  /** Both names in full, on top where anybody can press them, and clear of the title and every control. */
  const readable = async (where: string) => {
    for (const [width, height] of [[360, 640], [390, 844], [768, 1024], [1440, 900]] as const) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => credit.evaluate((box) => {
        const b = box.getBoundingClientRect(), names = [...box.querySelectorAll('a')].filter((a) => { const r = a.getBoundingClientRect(); return r.width && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === a; }).map((a) => a.textContent);
        const under = [...document.querySelectorAll('h1, .lede, .place, .clock, #key, .caption, .count, #search, button:not(.quiet, .floor), .fader, .roof, .home, .result')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && e.checkVisibility({ visibilityProperty: true }) && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top; }).map((e) => e.id || e.className || e.tagName);
        return [...names, ...(b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight ? [] : ['off the screen']), ...under].join();
      }), { message: `${where} at ${width}x${height}`, timeout: 8000 }).toBe('OpenStreetMap,OpenMapTiles');
    }
  };
  await readable('opening');
  await page.locator('#watch').click();
  await expect(page.locator('.caption')).toContainText('One street wants to dance');
  await readable('story');
  await expect(page.locator('body')).toHaveClass(/has-home/, { timeout: test.info().timeout * 0.3 });
  await readable('story, in a bedroom');
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('#story')).toBeHidden();
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  await page.keyboard.press('v');
  await expect(page.locator('#up-back')).toBeVisible();
  await readable('roof');
});
