import { expect, test, type Page } from '@playwright/test';
import { PbfWriter } from 'pbf';
import { HOMES_FS, HOMES_VS } from '../src/city/shaders';
import { heat } from '../src/heat';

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
  await page.setViewportSize({ width: 900, height: 620 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await alone(page);
  await ready(page);
  await party(page);
  await expect(page.locator('.pins')).not.toHaveClass(/adrift/);
  let x = 0, y = 0;
  await expect.poll(async () => {
    const box = (await page.locator('.speaker').boundingBox())!;
    [x, y] = [box.x + box.width / 2, box.y + box.height - 20];
    return page.evaluate(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('.speaker'), [x, y]);
  }).toBe(true);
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

test('nothing in the dock or on the roof is cut off on a phone, at any size of speaker', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await alone(page);
  await ready(page);
  await party(page);
  /** Which words or buttons leave the screen, lie on each other, or are wider than their button. */
  const cut = async (when: string) => {
    for (const width of [320, 360, 375, 390, 412, 430]) {
      await page.setViewportSize({ width, height: width < 380 ? 667 : 844 });
      expect(await page.evaluate(() => {
        const seen = ['#awake', '#awake-word', '#party-db', '#party > span', '#save', '#play', '#more', '#up-mood', '#up-back'].map((s) => document.querySelector(s)!).filter((e) => e.checkVisibility());
        const at = seen.map((e) => { const words = document.createRange(); words.selectNodeContents(e); const a = e.getBoundingClientRect(), b = words.getBoundingClientRect(); return { e, left: Math.min(a.left, b.left), right: Math.max(a.right, b.right), top: a.top, bottom: a.bottom }; });
        const name = (e: Element) => e.id || e.className || e.parentElement!.id;
        return [seen.length < 2 ? 'nothing there' : [], at.filter((a) => a.left < 8 || a.right > innerWidth - 8 || a.e.scrollWidth > a.e.clientWidth + 1 && a.e.matches('button')).map((a) => name(a.e)), at.flatMap((a, i) => at.slice(i + 1).filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).map((b) => `${name(a.e)} on ${name(b.e)}`))].flat().join();
      }), `${when} at ${width}`).toBe('');
    }
  };
  for (const key of ['1', '2', '3']) {
    await page.keyboard.press(key);
    if (key === '3') await expect.poll(() => count(page)).toBeGreaterThan(99);
    await cut(`size ${key}`);
  }
  await page.locator('#play').click();
  await expect(page.locator('#awake-word')).toHaveText('Everyone is asleep');
  await cut('music off');
  await page.keyboard.press('v');
  await expect(page.locator('#up-back')).toBeVisible();
  await cut('on a roof');
});

test('the page says where you are and what the colours mean, and the key covers no control', async ({ page }) => {
  // The key is on the map only where there is room for it.
  await page.setViewportSize({ width: 900, height: 620 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await alone(page);
  await ready(page);
  const key = page.locator('#key'), blue = key.getByText('can sleep now');
  await expect(page.locator('.lede')).toHaveText('See which buildings your party keeps awake. Then aim the bass away from them.');
  await expect(page.locator('#place')).toHaveText('Indiranagar, Bengaluru');
  await expect(page.locator('#place')).toBeInViewport();
  await expect(key).toBeHidden();
  await party(page);
  await expect(page.locator('#place')).toBeInViewport();
  await expect(key).toContainText('awake, 60 dB and up');
  await expect(key).toContainText('shaking, 75 dB and up');
  await expect(blue).toBeHidden();
  await page.locator('#save').click();
  await expect(page.locator('#result')).toBeVisible();
  await expect(blue).toBeVisible();
  for (const [width, height] of [[1440, 900], [1366, 640], [1024, 600], [900, 620]] as const) {
    await page.setViewportSize({ width, height });
    expect(await key.evaluate((k) => { const a = k.getBoundingClientRect(); return [...document.querySelectorAll('button:not(.quiet, .floor), .fader, .pad, .sign > *, .count, .result')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && e.checkVisibility() && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; }).map((e) => e.id || e.className); }), `${width}x${height}`).toEqual([]);
  }
  await page.keyboard.press('v');
  await expect(key).toBeHidden();
  await page.locator('#up-back').click();
  await expect(page.locator('#home')).toBeVisible();
  await expect(key).toBeHidden();
  // A phone has no room on the map, so the words are under the bar in More.
  await page.locator('#home-close').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(key).toBeHidden();
  await page.locator('#result .close').click();
  await page.locator('#more').click();
  await expect(page.locator('#sheet .key')).toContainText('awake, 60 dB and up');
  await expect(page.locator('#sheet .key')).toBeVisible();
});

test('Skip ends the story at once, even while its street is still loading', async ({ page }) => {
  await alone(page);
  // The story plays in Indiranagar, and the map of it takes its time.
  await page.route(/tiles\/11725-7596\.bin/, async (r) => { await new Promise((ok) => setTimeout(ok, 6000)); await r.continue().catch(() => undefined); });
  await ready(page, '/#at=19.0225,72.8405&place=Dadar&size=dj');
  await page.locator('#watch').click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('#story')).toBeHidden({ timeout: 1500 });
  await expect(page.locator('body')).not.toHaveClass(/story|loading/);
  // Its street comes a moment later, and nobody is taken there any more.
  await page.waitForResponse(/tiles\/11725-7596\.bin/).catch(() => undefined);
  await page.waitForTimeout(1500);
  expect(page.url()).toContain('place=Dadar');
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
  // The camera looks at the speaker, not at the roof of the mall.
  await expect(page.locator('.speaker')).toBeInViewport();
  // In the wall it was -8 dB. Ten metres from two DJ speakers it is about 95.
  await expect.poll(async () => Number(await page.locator('#party-db').textContent())).toBeGreaterThan(85);
});

test('a building has the colour of its loudness at every moment of a kick, and nobody under the line looks awake', async ({ page }) => {
  await alone(page);
  await page.goto('/icon.svg');
  const levels = [30, 45, 52, 59, 59.9, 60, 60.5, 66, 70, 74.9, 75, 80, 95], after = [0.001, 0.02, 0.1, 0.5, 1.5, 3];
  // The real shader of the buildings, asked for one corner of one roof per loudness and moment.
  const seen = await page.evaluate(({ vs, fs, levels, after }) => {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2')!, p = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) { const x = gl.createShader(type)!; gl.shaderSource(x, source); gl.compileShader(x); gl.attachShader(p, x); }
    gl.transformFeedbackVaryings(p, ['vColour', 'vHome'], gl.INTERLEAVED_ATTRIBS);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)!);
    gl.useProgram(p);
    const n = levels.length * after.length, homes = new Float32Array(256 * 2 * 4), corner = new Float32Array(n * 9);
    levels.forEach((db, i) => after.forEach((t, j) => { const k = i * after.length + j; homes.set([db, db, 1e6, 10 - t], k * 4); corner.set([0, 0, 10, 0, 0, 1, k, 0, 0.5], k * 9); }));
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 256, 2, 0, gl.RGBA, gl.FLOAT, homes);
    for (const [name, v] of [['uTime', 10], ['uMix', 1], ['uAdd', 0], ['uStill', 0], ['uPick', -1], ['uHover', -1], ['uRise', 1]] as const) gl.uniform1f(gl.getUniformLocation(p, name), v);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, corner, gl.STATIC_DRAW);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 36, i * 12); }
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, gl.createBuffer());
    gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, n * 28, gl.STATIC_READ);
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, n);
    gl.endTransformFeedback();
    const out = new Float32Array(n * 7);
    gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, out);
    return levels.map((_, i) => after.map((_, j) => [...out.slice((i * after.length + j) * 7, (i * after.length + j) * 7 + 4)]));
  }, { vs: HOMES_VS, fs: HOMES_FS, levels, after });
  const rgb = (c: string) => (c.startsWith('#') ? [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)) : c.match(/\d+/g)!.map(Number)).map((v) => v / 255);
  levels.forEach((db, i) => seen[i]!.forEach(([r, g, b, lights], j) => {
    const want = rgb(heat(db)), got = [r!, g!, b!], k = Math.hypot(...got) / Math.hypot(...want), at = `${db} dB, ${after[j]} s after the kick`;
    // Brighter or darker, but the same colour as on the poster.
    got.forEach((v, c) => expect(Math.abs(v / k - want[c]!), at).toBeLessThan(0.01));
    if (db < 60) expect(lights, at).toBe(0);
    else if (after[j]! > 0.03) expect(lights, at).toBeGreaterThan(0.5);
  }));
  // The beat can still be seen.
  expect(seen[7]![0]![0]! / seen[7]![5]![0]!).toBeGreaterThan(1.3);
});
