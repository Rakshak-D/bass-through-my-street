import { expect, test, type Page } from '@playwright/test';
import { PbfWriter } from 'pbf';

/** No outside service answers: only what is saved in the app. */
const alone = (page: Page, home = new URL(test.info().project.use.baseURL!).hostname) => page.route((url) => url.hostname !== home && url.protocol.startsWith('http'), (r) => r.abort());
const count = async (page: Page) => Number(await page.locator('#awake').textContent());
const ready = async (page: Page, path = '/') => { await page.goto(path); await expect(page.locator('#start')).toBeEnabled(); };
const party = async (page: Page) => { await page.locator('#start').click(); await expect.poll(() => count(page)).toBeGreaterThan(0); };
for (const [how, lose] of [
  ['the browser takes the pointer away', (el: Element) => { for (let id = 0; id < 9; id++) if (el.hasPointerCapture(id)) el.releasePointerCapture(id); }],
  ['the button comes up unseen', (el: Element) => { el.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, buttons: 0, clientX: 400, clientY: 300, bubbles: true })); }],
] as const) test(`the speaker is let go when ${how}`, async ({ page }) => {
  // Without the camera's flight the speaker stays under the mouse.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await alone(page);
  await ready(page);
  await party(page);
  await expect(page.locator('.pins')).not.toHaveClass(/adrift/);
  const box = (await page.locator('.speaker').boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height - 20;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y, { steps: 5 });
  await expect(page.locator('body')).toHaveClass(/driving/);
  await page.locator('.speaker').evaluate(lose);
  await expect(page.locator('body')).not.toHaveClass(/driving/, { timeout: 5000 });
  // The new spot gets its own full count, and the mouse button that is still down moves nothing any more.
  await expect.poll(() => page.url()).toContain('speaker=');
  await page.mouse.move(x + 120, y, { steps: 3 });
  await expect(page.locator('body')).not.toHaveClass(/driving/);
  await page.mouse.up();
  await page.locator('#save').click();
  await expect(page.locator('#save')).toContainText(/Aiming|Trying spots/);
});

test('Skip ends the story at once, even while its street is still loading', async ({ page }) => {
  await alone(page);
  // The story plays in Indiranagar, and the map of it takes its time.
  await page.route(/tiles\/11725-7596\.bin/, async (r) => { await new Promise((ok) => setTimeout(ok, 6000)); await r.continue().catch(() => undefined); });
  await ready(page, '/#at=19.0225,72.8405&place=Dadar&size=dj');
  await page.locator('#watch').click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('#story')).toBeHidden({ timeout: 1500 });
  await expect(page.locator('body')).not.toHaveClass(/story/);
  await page.locator('#start').click();
  await expect.poll(() => count(page)).toBeGreaterThan(0);
});

/** A map tile with one square building in it, written the way the map service does. */
const tileWith = (x: number, y: number, half: number) => {
  const zig = (n: number) => (n << 1) ^ (n >> 31), pbf = new PbfWriter();
  pbf.writeMessage(3, (_, p) => {
    p.writeVarintField(15, 2);
    p.writeStringField(1, 'building');
    p.writeMessage(2, (_, f) => { f.writePackedVarint(2, [0, 0]); f.writeVarintField(3, 3); f.writePackedVarint(4, [9, zig(x - half), zig(y - half), 26, zig(half * 2), 0, 0, zig(half * 2), zig(-half * 2), 0, 15]); }, null);
    p.writeStringField(3, 'render_height');
    p.writeMessage(4, (_, v) => v.writeVarintField(4, 12), null);
    p.writeVarintField(5, 4096);
  }, null);
  return Buffer.from(pbf.finish());
};

test('a street opened in the middle of a mall stands the speaker outside, not in the wall', async ({ page }) => {
  await alone(page);
  // The middle of tile 11652/7717, and 200 metres of building around it. No road anywhere.
  const n = 2 ** 14, lng = (11652.5 / n) * 360 - 180, lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * 7717.5) / n))) * 180) / Math.PI, metres = (40_075_016 * Math.cos((lat * Math.PI) / 180)) / n;
  await page.route('https://tiles.openfreemap.org/**', (r) => (r.request().url().endsWith('/planet') ? r.fulfill({ json: { tiles: ['https://tiles.openfreemap.org/t/{z}/{x}/{y}.pbf'] } }) : r.fulfill({ body: r.request().url().includes('/11652/7717') ? tileWith(2048, 2048, Math.round((100 / metres) * 4096)) : '' })));
  await ready(page, `/#at=${lat.toFixed(5)},${lng.toFixed(5)}&place=Mall&size=dj`);
  await party(page);
  expect(await count(page)).toBe(1);
  // In the wall it was -8 dB. Ten metres from two DJ speakers it is about 95.
  await expect.poll(async () => Number(await page.locator('#party-db').textContent())).toBeGreaterThan(85);
});
