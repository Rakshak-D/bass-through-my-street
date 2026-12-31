import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEMOS } from '../src/data/places';
import { CITY_M, assemble, tilesAround } from '../src/data/tiles';
import { CELL, N, inside, linkable, makeFrame, metres, toLngLat, type LngLat } from '../src/sim/geo';
import type { Building } from '../src/sim/raster';
import { onRoad } from '../src/sim/road';
import { Street } from '../src/sim/street';

const center: LngLat = [77.6412, 12.9719], frame = makeFrame(center);
/** A closed outline through these cells. */
const ring = (...cells: [number, number][]) => [...cells, cells[0]!].map(([x, y]) => toLngLat(frame, { x, y }));
const house = (...rings: LngLat[][]): Building => ({ rings, height: 9 });
const load = (c: LngLat) => assemble(c, tilesAround(c, CITY_M).map(({ x, y }) => ({ x, y, bytes: new Uint8Array(readFileSync(`public/tiles/${x}-${y}.bin`)) })));

describe('the middle of a home', () => {
  it('lies under its own roof, in an L and around a courtyard too', () => {
    const corner = house(ring([300, 300], [400, 300], [400, 312], [312, 312], [312, 400], [300, 400])), small = house(ring([330, 330], [360, 330], [360, 360], [330, 360]));
    const yard = house(ring([500, 300], [560, 300], [560, 360], [500, 360]), ring([515, 315], [545, 315], [545, 345], [515, 345]));
    const s = new Street(center, [corner, small, yard]);
    s.centres.forEach((p, i) => expect(s.buildingAt(p)).toBe(i));
    // An ordinary house keeps the average of its corners.
    expect(s.centres[1]![0]).toBeCloseTo(toLngLat(frame, { x: 345, y: 345 })[0], 9);
  });
  it('opens that home from a link, on every saved street', () => {
    for (const d of DEMOS) {
      const s = new Street(d.center, load(d.center).buildings), seen = new Set(s.scene.ids);
      // Rounded like the links from before today: half a metre off. A building outside the square cannot be visited.
      const wrong = s.centres.flatMap((p, i) => (seen.has(i + 1) && s.linkedHome([Number(p[0].toFixed(5)), Number(p[1].toFixed(5))]) !== i ? [i] : []));
      // This one lies almost wholly under another building on the map. Links from today on open it as well.
      expect(wrong).toEqual(d.name.startsWith('Karol') ? [321] : []);
      s.centres.forEach((p, i) => { if (seen.has(i + 1)) expect(s.linkedHome(linkable(p))).toBe(i); });
    }
  }, 60_000);
});

describe('a place for the speaker', () => {
  it('is outside, however big the building is', () => {
    for (const wide of [60, 120, 200, 400]) {
      const half = wide / 2 / CELL, s = new Street(center, [house(ring([384 - half, 384 - half], [384 + half, 384 - half], [384 + half, 384 + half], [384 - half, 384 + half]))]);
      const at = s.stand(center)!;
      expect(s.clear(at.x, at.y)).toBe(true);
      expect(inside(at, 45)).toBe(true);
      expect(metres(at, { x: N / 2, y: N / 2 })).toBeLessThan(wide / 2 + 3);
    }
  });
  it('is nowhere when there is no open ground', () => expect(new Street(center, [house(ring([-9, -9], [N + 9, -9], [N + 9, N + 9], [-9, N + 9]))]).stand(center)).toBeNull());
  it('has not moved on the saved streets', () => expect(DEMOS.map(({ center: c }) => { const data = load(c); return new Street(c, data.buildings).stand(onRoad(data, c) ?? c); })).toEqual([{ x: 391, y: 384 }, { x: 389, y: 388 }, { x: 384, y: 386 }, { x: 384, y: 383 }]), 60_000);
});
