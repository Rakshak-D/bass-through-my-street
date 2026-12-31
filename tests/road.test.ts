import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEMOS } from '../src/data/places';
import { CITY_M, assemble, tilesAround, type StreetData } from '../src/data/tiles';
import { makeFrame, type LngLat } from '../src/sim/geo';
import { roadName } from '../src/sim/road';

/** A place so many metres east and north of a middle. */
const from = (center: LngLat) => { const { kx, ky } = makeFrame(center); return (x: number, y: number): LngLat => [center[0] + x / kx, center[1] + y / ky]; };
const named = (...names: [string, ...LngLat[]][]) => ({ names: names.map(([text, ...line]) => ({ text, line })) }) as StreetData;

describe('the name of a road', () => {
  // Rua de Cedofeita runs straight past the door, with its corners far away. The other street only has one near.
  const at = from([-8.6176, 41.1545]);
  const porto = named(['Rua de Cedofeita', at(-120, 200), at(100, -180)], ['Rua de Miguel Bombarda', at(-200, 26), at(24, 26), at(90, 40)]);
  it('comes from the road at the door, not from the nearest corner', () => {
    expect(roadName(porto, at(0, 0))).toBe('Rua de Cedofeita');
    expect(roadName(porto, at(-60, 40))).toBe('Rua de Miguel Bombarda');
  });
  it('counts metres, not degrees: far from the equator a degree east is a shorter way', () => {
    const north = from([-0.07, 60]), two = named(['East Road', north(30, -300), north(30, 300)], ['North Road', north(-300, 25), north(300, 25)]);
    expect(roadName(two, north(0, 0))).toBe('North Road');
    expect(roadName(two, north(0, -20))).toBe('East Road');
  });
  it('is left out when no named road is within 60 metres', () => {
    expect(roadName(porto, at(600, 600))).toBeNull();
    expect(roadName(named(['Far Road', at(-300, 61), at(300, 61)]), at(0, 0))).toBeNull();
    expect(roadName(named(['Near Road', at(-300, 59), at(300, 59)]), at(0, 0))).toBe('Near Road');
  });
  it('is right all over the saved streets', () => {
    for (const { center } of DEMOS) {
      const data = assemble(center, tilesAround(center, CITY_M).map(({ x, y }) => ({ x, y, bytes: new Uint8Array(readFileSync(`public/tiles/${x}-${y}.bin`)) })));
      const { kx, ky } = makeFrame(center);
      // Walks every road in steps of two metres, so the check shares no formula with the answer.
      const walked = data.names.flatMap(({ text, line }) => line.slice(1).flatMap((b, i) => { const a = line[i]!, n = Math.ceil(Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * ky) / 2) || 1; return Array.from({ length: n + 1 }, (_, k) => ({ text, x: (a[0] + ((b[0] - a[0]) * k) / n) * kx, y: (a[1] + ((b[1] - a[1]) * k) / n) * ky })); }));
      for (const { rings } of data.buildings.filter((_, i) => i % 9 === 0)) {
        const p = rings[0]![0]!, said = roadName(data, p);
        let near = Infinity, its = Infinity;
        for (const w of walked) { const d = Math.hypot(w.x - p[0] * kx, w.y - p[1] * ky); near = Math.min(near, d); if (w.text === said) its = Math.min(its, d); }
        if (said === null) expect(near).toBeGreaterThan(59);
        else expect(its - near).toBeLessThan(1.1);
      }
    }
  }, 60_000);
});
