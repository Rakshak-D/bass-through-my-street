import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMOS } from '../src/data/places';

/** Every address asked for, with how long the page is ready to wait for it. */
let asked: { url: string; wait: number }[] = [];
let tiles: typeof import('../src/data/tiles');
/** The map service hands out this one for every address: a small saved tile, or an empty one. */
const small = readFileSync('public/tiles/11630-7552.bin');
let tile = small;
beforeEach(async () => {
  asked = [];
  tile = small;
  vi.resetModules();
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((wait) => Object.assign(new AbortController().signal, { wait }));
  vi.stubGlobal('fetch', async (url: string, { signal }: { signal: AbortSignal & { wait: number } }) => {
    asked.push({ url, wait: signal.wait });
    if (url.endsWith('index.json')) return new Response(readFileSync('public/tiles/index.json'));
    if (url.endsWith('/planet')) return Response.json({ tiles: ['https://map.test/{z}/{x}/{y}'] });
    return new Response(url.startsWith('https://') ? tile : readFileSync(`public${url}`));
  });
  tiles = await import('../src/data/tiles');
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const columns = () => [...new Set(asked.filter((a) => a.url.startsWith('https://map.test')).map((a) => Number(a.url.split('/')[4])))].sort((a, b) => a - b);

describe('asking for the map', () => {
  it('waits half a minute for its own tiles and nine seconds for the map service', async () => {
    await tiles.loadStreet(DEMOS[0]!.center);
    expect(asked.map((a) => a.url)).toContain('/tiles/index.json');
    expect(new Set(asked.map((a) => a.wait))).toEqual(new Set([30_000]));
    asked = [];
    await tiles.loadStreet([-8.61, 41.15]);
    expect(asked.length).toBeGreaterThan(1);
    expect(new Set(asked.map((a) => a.wait))).toEqual(new Set([9000]));
  });
  it('goes around the date line, and keeps the street there in one piece', async () => {
    for (const lng of [180, 179.999, -179.999]) {
      asked = [];
      vi.resetModules();
      tiles = await import('../src/data/tiles');
      const street = await tiles.loadStreet([lng, -16.8]);
      expect(columns()).toEqual([0, 16383]);
      expect(street.missing).toBe(0);
      expect(street.roads.length).toBeGreaterThan(0);
      for (const n of street.roads) for (const [x] of n.line) expect(Math.abs(x - lng)).toBeLessThan(0.1);
    }
  });
  it('says so near the poles instead of asking for hundreds of tiles', async () => {
    for (const lat of [84.9, -88]) await expect(tiles.loadStreet([77, lat])).rejects.toThrow(tiles.TOO_FAR);
    expect(asked).toEqual([]);
    tile = Buffer.alloc(0);
    await tiles.loadStreet([15.6, 78.22]);
    expect(asked.length).toBeLessThan(60);
  });
});
