import { expect, test, type Page } from '@playwright/test';

/**
 * The real solver on a real (or software) graphics card, away from the app.
 * `levels` runs one kick and returns dB at places given as [metres ahead, metres to the right] of the pair.
 */
const lab = (page: Page) => page.evaluate(async () => {
  const load = (path: string) => import(/* @vite-ignore */ path);
  const S = await load('/src/sim/solver.ts'), N = 768, CELL = 0.7, mid = { x: 384, y: 384 }, solver = new S.WaveSolver();
  const db = (n: number) => 10 * Math.log10(n);
  const run = async (heading: number | null, seconds = 0.45, wall?: (x: number, y: number) => boolean, at = mid) => {
    const ids = new Int32Array(N * N);
    if (wall) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (wall(x, y)) ids[y * N + x] = 1;
    solver.setWalls(S.wallMask(ids));
    solver.reset(at, heading);
    await solver.advanceGently(Math.round(seconds / S.DT));
    return solver.read();
  };
  /** Averaged over a small patch, so one cell does not decide. */
  const at = (energy: Float32Array, heading: number, ahead: number, right: number) => {
    const a = (heading * Math.PI) / 180, x = 384 + (Math.sin(a) * ahead + Math.cos(a) * right) / CELL, y = 384 + (-Math.cos(a) * ahead + Math.sin(a) * right) / CELL;
    let sum = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) sum += energy[(Math.round(y) + j) * N + Math.round(x) + i]!;
    return db(sum / 9);
  };
  Object.assign(window, { lab: { S, N, solver, run, at, db } });
});
declare global { interface Window { lab: any } }

test.beforeEach(async ({ page }) => { await page.goto('/tiles/index.json'); await lab(page); });

test('waves travel at the speed of sound and spread as they should', async ({ page }) => {
  const r = await page.evaluate(async () => { const { run, N, db } = window.lab, { energy, arrival } = await run(null, 0.72), i = (c: number) => 384 * N + 384 + c; return { speed: (200 * 0.7) / (arrival[i(300)] - arrival[i(100)]), doubling: db(energy[i(100)] / energy[i(200)]) }; });
  expect(r.speed).toBeGreaterThan(338);
  expect(r.speed).toBeLessThan(348);
  expect(Math.abs(r.doubling - 3.01)).toBeLessThan(0.2);
});

test('a pair is loud ahead, quiet behind and the same on both sides', async ({ page }) => {
  const r = await page.evaluate(async () => { const { run, at } = window.lab, one = (await run(null)).energy, two = (await run(0)).energy, d = (a: number, b: number) => at(two, 0, a, b) - at(one, 0, a, b); return { front: d(70, 0), behind: d(-70, 0), left: d(0, -70), right: d(0, 70) }; });
  expect(r.front).toBeGreaterThan(-3);
  expect(r.front - r.behind).toBeGreaterThan(15);
  expect(Math.abs(r.left - r.right)).toBeLessThan(0.5);
});

test('turning the pair turns the sound with it', async ({ page }) => {
  const list = await page.evaluate(async () => { const { run, at } = window.lab, out = []; for (const h of [0, 30, 90, 225]) { const { energy } = await run(h); out.push([at(energy, h, 70, 0), at(energy, h, 0, 70), at(energy, h, -70, 0)]); } return out; });
  for (const [front, side, behind] of list) {
    expect(Math.abs(front! - list[0]![0]!)).toBeLessThan(1.5);
    expect(Math.abs(side! - list[0]![1]!)).toBeLessThan(1.5);
    expect(front! - behind!).toBeGreaterThan(15);
  }
});

test('a wall beside the pair helps both ways, a wall behind it changes little ahead', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { run, at } = window.lab, open = (await run(0)).energy;
    const beside = (await run(0, 0.45, (x: number) => x >= 388 && x < 394)).energy, behind = (await run(0, 0.45, (_: number, y: number) => y >= 389 && y < 395)).energy;
    return { openFront: at(open, 0, 70, -6), besideFront: at(beside, 0, 70, -6), besideBack: at(beside, 0, -70, -6), front: at(open, 0, 70, 0), wallFront: at(behind, 0, 70, 0), through: at(behind, 0, -30, 0) };
  });
  // The wall mirrors the pair, and the mirror pair faces the same way: louder ahead, still quiet behind.
  expect(r.besideFront - r.openFront).toBeGreaterThan(2);
  expect(r.besideFront - r.besideBack).toBeGreaterThan(12);
  // With the wall behind, the mirror pair faces away and has little to add.
  expect(Math.abs(r.wallFront - r.front)).toBeLessThan(2);
  expect(r.wallFront - r.through).toBeGreaterThan(15);
});

test('a second beat adds to the first one while it is still travelling', async ({ page }) => {
  const worst = await page.evaluate(async () => {
    const { S, N } = window.lab, solver = new S.WaveSolver(), at = { x: 384, y: 384 }, first = 240, second = 160;
    solver.setWalls(S.wallMask(new Int32Array(N * N)));
    const alone = async (steps: number) => { solver.reset(at); await solver.advanceGently(steps); return solver.pixels('state').slice(); };
    const long = await alone(first + second), short = await alone(second);
    solver.reset(at);
    await solver.advanceGently(first);
    solver.kick(at);
    await solver.advanceGently(second);
    const both = solver.pixels('state');
    let off = 0, top = 0;
    for (let i = 0; i < both.length; i += 4) { off = Math.max(off, Math.abs(both[i] - long[i] - short[i])); top = Math.max(top, Math.abs(both[i])); }
    return off / top;
  });
  expect(worst).toBeLessThan(0.001);
});

test('phones with half as many digits get the same answer to within 1 dB', async ({ page }) => {
  const off = await page.evaluate(async () => {
    const { S, N, run, db } = window.lab, full = (await run(null, 0.6)).energy, real = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) { return name === 'EXT_color_buffer_float' ? null : real.call(this, name); } as typeof real;
    const small = new S.WaveSolver();
    WebGL2RenderingContext.prototype.getExtension = real;
    small.setWalls(S.wallMask(new Int32Array(N * N)));
    small.reset({ x: 384, y: 384 });
    await small.advanceGently(Math.round(0.6 / S.DT));
    const half = small.read().energy;
    return [40, 100, 200, 280].map((c) => db(half[384 * N + 384 + c] / full[384 * N + 384 + c]));
  });
  for (const d of off) expect(Math.abs(d)).toBeLessThan(1);
});
