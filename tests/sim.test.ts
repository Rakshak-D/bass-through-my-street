import { describe, expect, it } from 'vitest';
import { CELL, N, makeFrame, metres, toCell, toLngLat, type LngLat } from '../src/sim/geo';
import { facades, nearestOpen, rasterise } from '../src/sim/raster';
import { relativeLevel, rooftopLoss, streetLoss } from '../src/sim/level';
import { tilesAround } from '../src/data/tiles';
import { parseCoordinates } from '../src/data/places';
import { homeGainDb } from '../src/audio';
import { choose } from '../src/sim/street';
import { bandOf, inRoom } from '../src/sim/loudness';

const frame = makeFrame([77.6412, 12.9719]);
const box = (x0: number, y0: number, x1: number, y1: number): LngLat[] =>
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([x, y]) => toLngLat(frame, { x: x!, y: y! }));
const at = (x: number, y: number) => y * N + x;

describe('street frame', () => {
  it('round-trips between map and grid', () => {
    const c = toCell(frame, toLngLat(frame, { x: 123.4, y: 567.8 }));
    expect(c.x).toBeCloseTo(123.4, 6);
    expect(c.y).toBeCloseTo(567.8, 6);
  });
  it('measures metres', () => expect(metres({ x: 0, y: 0 }, { x: 100, y: 0 })).toBeCloseTo(100 * CELL));
  it('asks for every tile the square touches', () => {
    const t = tilesAround([77.6412, 12.9719]);
    expect(t.length).toBeGreaterThanOrEqual(1);
    expect(t.length).toBeLessThanOrEqual(4);
  });
});

describe('buildings on the grid', () => {
  const scene = rasterise(frame, [
    { rings: [box(100, 100, 120, 130), box(105, 105, 115, 115)], height: 9 },
    { rings: [box(-50, -50, 10, 10)], height: 6 },
  ]);
  it('fills the walls, keeps the courtyard open and clips at the edge', () => {
    expect(scene.ids[at(102, 102)]).toBe(1);
    expect(scene.ids[at(110, 110)]).toBe(0);
    expect(scene.ids[at(130, 110)]).toBe(0);
    expect(scene.ids[at(5, 5)]).toBe(2);
    expect(scene.heights[at(102, 102)]).toBe(9);
  });
  it('finds windows only in open air', () => {
    const f = facades(scene)[0]!;
    expect(f.length).toBeGreaterThan(80);
    expect([...f].every((i) => scene.ids[i] === 0)).toBe(true);
  });
  it('moves a speaker out of a wall', () => {
    const p = nearestOpen(scene, 102, 120)!;
    expect(scene.ids[at(p.x, p.y)]).toBe(0);
  });
});

describe('bass over the rooftops', () => {
  const walled = (height: number) => rasterise(frame, [{ rings: [box(200, 0, 214, 400)], height }]);
  const loss = (h: number) => { const s = walled(h); return rooftopLoss(s.heights, s.ids, at(150, 200), at(300, 200), 2, 4.5); };
  it('loses nothing without a building in the way', () => {
    const s = rasterise(frame, []);
    expect(rooftopLoss(s.heights, s.ids, at(150, 200), at(300, 200), 2, 4.5)).toBe(0);
  });
  it('loses more over taller buildings, within the standard limit', () => {
    expect(loss(6)).toBeGreaterThan(4);
    expect(loss(12)).toBeGreaterThan(loss(6));
    expect(loss(60)).toBeLessThanOrEqual(25);
  });
  it('is the same in both directions', () => {
    const s = walled(10);
    expect(rooftopLoss(s.heights, s.ids, at(150, 200), at(300, 200), 2, 4.5))
      .toBeCloseTo(rooftopLoss(s.heights, s.ids, at(300, 200), at(150, 200), 4.5, 2), 1);
  });
});

describe('level', () => {
  it('drops 6 dB when open-air distance doubles', () =>
    expect(relativeLevel(20, 0, 0) - relativeLevel(40, 0, 0)).toBeCloseTo(6.02, 1));
  it('uses the louder route', () => expect(relativeLevel(10, 30, 8)).toBeCloseTo(-28));
  it('treats silence as a big loss, never NaN', () => expect(streetLoss(0, 50, 1)).toBe(60));
});

describe('typed coordinates', () => {
  it('accepts lat, lng and rejects nonsense', () => {
    expect(parseCoordinates('12.9719, 77.6412')).toEqual([77.6412, 12.9719]);
    expect(parseCoordinates('MG Road')).toBeNull();
    expect(parseCoordinates('95, 200')).toBeNull();
  });
});

describe('plain words', () => {
  it('gets calmer with distance and closed windows', () => {
    expect(bandOf(inRoom(-10, 'wedding', 'open')).key).toBe('shake');
    expect(bandOf(inRoom(-70, 'party', 'closed')).key).toBe('calm');
    expect(inRoom(-30, 'dj', 'closed')).toBeLessThan(inRoom(-30, 'dj', 'open'));
  });
});

describe('kinder spot', () => {
  const o = (quieter: number, awakeAfter: number) => ({ quieter, awakeBefore: 40, awakeAfter });
  it('never trades one home for more kept awake elsewhere', () => {
    expect(choose([o(30, 55), o(9, 38), o(6, 20)])).toEqual(o(9, 38));
    expect(choose([o(30, 55)])).toBeNull();
  });
});

describe('headphone volume', () => {
  it('rises with loudness and always stays below the speaker', () => {
    const v = [30, 45, 60, 75, 90, 120].map(homeGainDb);
    expect(v.every((x, i) => i === 0 || x >= v[i - 1]!)).toBe(true);
    expect(Math.max(...v)).toBeLessThanOrEqual(-9);
  });
});
