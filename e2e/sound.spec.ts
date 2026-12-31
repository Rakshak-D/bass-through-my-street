import { expect, test, type Page } from '@playwright/test';

/** Nobody can listen here, so the sound on its way to the headphones is measured instead. */
const ready = async (page: Page) => {
  await page.route((url) => url.hostname !== new URL(test.info().project.use.baseURL!).hostname && url.protocol.startsWith('http'), (r) => r.abort());
  await page.addInitScript(() => {
    const plug = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode, ...more: number[]) {
      if (to instanceof AudioDestinationNode && this.context instanceof AudioContext) {
        const tap = new AnalyserNode(this.context, { fftSize: 32768 });
        plug.call(this, tap);
        Object.assign(window, { tap });
      }
      return (plug as (...a: unknown[]) => AudioNode).call(this, to, ...more);
    } as typeof plug;
  });
  await page.goto('/');
  await expect(page.locator('#start')).toBeEnabled();
};
/** Loudness of the last `ms` milliseconds at most 680, in dB under full scale. */
const loud = (page: Page, ms = 680) => page.evaluate((ms) => {
  const { tap } = window as unknown as { tap?: AnalyserNode };
  if (!tap || tap.context.state !== 'running') return -200;
  const d = new Float32Array(tap.fftSize);
  tap.getFloatTimeDomainData(d);
  const last = d.slice(-Math.round((ms / 1000) * tap.context.sampleRate));
  return 10 * Math.log10(last.reduce((a, v) => a + v * v, 0) / last.length + 1e-20);
}, ms);
/** The average over a few looks, so one drum beat more or less does not matter. */
const steady = async (page: Page) => { let sum = 0; for (let i = 0; i < 6; i++) { await page.waitForTimeout(500); sum += 10 ** ((await loud(page)) / 10) / 6; } return 10 * Math.log10(sum + 1e-20); };
/** A sound file made here: a steady chord, as loud as `size` says, 0 to 1. */
const song = (size: number, seconds = 6, name = 'song.wav') => {
  const rate = 24_000, n = rate * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  // Squashed flat like a modern song.
  for (let i = 0; i < n; i++) { const t = (i / rate) * Math.PI * 2; b.writeInt16LE(Math.round(32_000 * size * Math.tanh(2 * (Math.sin(t * 60) + 0.6 * Math.sin(t * 220) + 0.4 * Math.sin(t * 1000)))), 44 + i * 2); }
  return { name, mimeType: 'audio/wav', buffer: b };
};
/** Moves the mouse over the street until a home is under it, and returns with the mouse there. */
const hover = async (page: Page) => {
  const { width, height } = page.viewportSize()!;
  for (let y = 0.3; y < 0.75; y += 0.05) for (let x = 0.25; x < 0.8; x += 0.05) {
    await page.mouse.move(width * x, height * y);
    await page.waitForTimeout(60);
    if (await page.evaluate(() => document.querySelector<HTMLElement>('.maplibregl-canvas')!.style.cursor === 'pointer')) return;
  }
  throw new Error('No home under the mouse.');
};
const hide = (page: Page, hidden: boolean) => page.evaluate((hidden) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);

test('Stop is silent in a bedroom too, and so is a page nobody looks at', async ({ page }) => {
  test.slow();
  await ready(page);
  await page.locator('#start').click();
  await expect(page.locator('body')).not.toHaveClass(/opening/, { timeout: 15_000 });
  await expect(page.locator('#awake')).not.toHaveText('');
  await hover(page);
  await expect.poll(() => loud(page)).toBeGreaterThan(-60);
  await page.keyboard.press('Space');
  await expect.poll(() => loud(page), { timeout: 5000 }).toBeLessThan(-80);
  // On again, then hidden, then stopped while hidden.
  await page.keyboard.press('Space');
  await expect.poll(() => loud(page)).toBeGreaterThan(-60);
  await page.keyboard.press('Space');
  await hide(page, true);
  await expect.poll(() => page.evaluate(() => (window as unknown as { tap: AnalyserNode }).tap.context.state)).toBe('suspended');
  await hide(page, false);
  await page.keyboard.press('Space');
  await expect.poll(() => loud(page)).toBeGreaterThan(-60);
});

test('leaving a far home for the street gets louder in steps an ear can follow', async ({ page }) => {
  test.slow();
  await ready(page);
  // A steady tone, so every change is the app's and not the drummer's.
  await page.locator('#song-file').setInputFiles(song(1));
  await expect(page.locator('body')).not.toHaveClass(/opening/, { timeout: 15_000 });
  await expect(page.locator('#awake')).not.toHaveText('');
  await page.mouse.move(1, 1);
  await expect.poll(() => loud(page, 100)).toBeGreaterThan(-30);
  await page.waitForTimeout(700);
  const street = await loud(page, 100), { width, height } = page.viewportSize()!;
  // Homes far up the street are the quiet ones.
  let far = 0;
  for (let y = 0.2; y < 0.6 && far < 20; y += 0.05) for (let x = 0.3; x < 0.75 && far < 20; x += 0.05) {
    await page.mouse.move(width * x, height * y);
    await page.waitForTimeout(350);
    far = street - (await loud(page, 100));
  }
  expect(far).toBeGreaterThanOrEqual(20);
  // The last 0.68 s, taken half a second after the mouse leaves: a quiet start, and the climb.
  await page.evaluate(() => addEventListener('pointermove', () => setTimeout(() => {
    const { tap } = window as unknown as { tap: AnalyserNode }, d = new Float32Array(tap.fftSize), n = Math.round(tap.context.sampleRate / 20);
    tap.getFloatTimeDomainData(d);
    Object.assign(window, { steps: Array.from({ length: Math.floor(d.length / n) }, (_, i) => 10 * Math.log10(d.slice(i * n, (i + 1) * n).reduce((a, v) => a + v * v, 0) / n + 1e-20)) });
  }, 500), { once: true, capture: true }));
  await page.mouse.move(1, 1);
  const steps = await (await page.waitForFunction(() => (window as unknown as { steps?: number[] }).steps)).jsonValue() as number[];
  expect(street - steps[0]!).toBeGreaterThan(15);
  // In a tenth of a second.
  expect(Math.max(...steps.slice(2).map((v, i) => v - steps[i]!)), steps.map((v) => v.toFixed(0)).join(' ')).toBeLessThan(15);
  await expect.poll(async () => Math.abs(street - (await loud(page, 100)))).toBeLessThan(3);
});

test('your own song is as loud as the beats, however it was recorded', async ({ page }) => {
  test.slow();
  await ready(page);
  await page.locator('#start').click();
  await expect.poll(() => loud(page)).toBeGreaterThan(-40);
  const beat = await steady(page);
  for (const size of [1, 0.1]) {
    await page.locator('#song-file').setInputFiles(song(size, 6, `size-${size}.wav`));
    await expect(page.locator('#own-name')).toHaveText(`size-${size}`);
    const own = await steady(page);
    expect(Math.abs(own - beat), `a song at ${size}`).toBeLessThan(4);
  }
});

test('a silent song says so, and the tune that was on plays on', async ({ page }) => {
  await ready(page);
  await page.locator('#start').click();
  await expect.poll(() => loud(page)).toBeGreaterThan(-40);
  await page.locator('#song-file').setInputFiles(song(0));
  await expect(page.locator('#toast')).toContainText('That song is silent.');
  await expect(page.locator('#own-name')).toHaveText('Add MP3');
  expect(await loud(page)).toBeGreaterThan(-40);
});

test('a song dropped before the first click is loaded, and waits for a tap', async ({ page }) => {
  // The browser of a first visit: no sound before somebody has touched the page.
  await page.addInitScript(() => {
    const wake = AudioContext.prototype.resume, state = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'state')!.get!;
    let touched = false;
    addEventListener('pointerdown', () => { touched = true; }, true);
    AudioContext.prototype.resume = function () { return touched ? wake.call(this) : new Promise(() => {}); };
    Object.defineProperty(AudioContext.prototype, 'state', { get() { return touched ? state.call(this) : 'suspended'; } });
  });
  await ready(page);
  const { name, buffer } = song(0.8);
  await page.evaluate(({ name, data }) => {
    const files = new DataTransfer();
    files.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type: 'audio/wav' }));
    dispatchEvent(new DragEvent('drop', { dataTransfer: files, bubbles: true, cancelable: true }));
  }, { name, data: buffer.toString('base64') });
  await expect(page.locator('#own-name')).toHaveText('song', { timeout: 10_000 });
  const tap = page.getByRole('button', { name: 'Tap for sound' });
  await expect(tap).toBeVisible();
  await tap.click();
  await expect(tap).toBeHidden();
  await expect.poll(() => loud(page)).toBeGreaterThan(-40);
});
