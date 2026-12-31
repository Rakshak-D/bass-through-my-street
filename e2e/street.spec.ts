import { expect, test, type Page } from '@playwright/test';
import { PbfWriter } from 'pbf';

/** No outside service answers: only what is saved in the app. */
const alone = (page: Page, home = new URL(test.info().project.use.baseURL!).hostname) => page.route((url) => url.hostname !== home && url.protocol.startsWith('http'), (r) => r.abort());
const count = async (page: Page) => Number(await page.locator('#awake').textContent());
const ready = async (page: Page, path = '/') => { await page.goto(path); await expect(page.locator('#start')).toBeEnabled(); };
const party = async (page: Page) => { await page.locator('#start').click(); await expect.poll(() => count(page)).toBeGreaterThan(0); };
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
