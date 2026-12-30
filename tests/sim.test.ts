import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CELL, N, makeFrame, metres, toCell, toLngLat, type LngLat } from '../src/sim/geo';
import { facades, nearestOpen, rasterise } from '../src/sim/raster';
import { relativeLevel, rooftopLoss, streetLoss } from '../src/sim/level';
import { decode, tilesAround, type StreetData } from '../src/data/tiles';
import { buildCity } from '../src/city/mesh';
import { parseCoordinates } from '../src/data/places';
import { hearing } from '../src/sim/hearing';
import { Street, choose, turnDown } from '../src/sim/street';
import { Way } from '../src/sim/way';
import { SLEEP_LIMIT, bandOf, inRoom } from '../src/sim/loudness';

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
  it('uses the louder route when one dwarfs the other', () => expect(relativeLevel(10, 30, 8)).toBeCloseTo(-28));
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

describe('real map tiles', () => {
  const center: LngLat = [77.6412, 12.9719];
  const data: StreetData = { center, buildings: [], neighbours: [], flat: [], green: [], water: [], roads: [], names: [], quiet: [], known: [] };
  for (const { x, y } of tilesAround(center, 1000)) decode(new Uint8Array(readFileSync(`public/tiles/${x}-${y}.bin`)), x, y, data);
  const far = (p: LngLat) => Math.max(Math.abs(p[0] - center[0]) * 111_320 * Math.cos((center[1] * Math.PI) / 180), Math.abs(p[1] - center[1]) * 110_574);

  it('keeps only homes that reach the square, even when one feature holds a whole tile of them', () => {
    expect(data.buildings.length).toBeGreaterThan(400);
    expect(data.buildings.length).toBeLessThan(1200);
    for (const b of data.buildings) expect(Math.min(...b.rings[0]!.map(far))).toBeLessThan(290);
  });

  it('builds a finite mesh for the graphics card', () => {
    const mesh = buildCity(data, data.buildings);
    for (const part of [mesh.homes, mesh.ground, mesh.zzz]) {
      expect(part.count).toBeGreaterThan(100);
      expect(part.vertices.every(Number.isFinite)).toBe(true);
    }
    expect(mesh.zzz.count).toBe(data.buildings.length);
  });

  it('never gets stuck when pushed roughly along a road', () => {
    const street = new Street(center, data.buildings), way = new Way(street, data.roads);
    let clock = 0, rides = 0;
    for (const { kind, line } of data.roads) for (let i = 0; i + 1 < line.length && kind !== 'rail'; i++) {
      const a = toCell(street.frame, line[i]!), b = toCell(street.frame, line[i + 1]!), from = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (metres(a, b) < 25 || Math.min(from.x, from.y, N - from.x, N - from.y) < 190 || !street.clear(from.x, from.y)) continue;
      for (const skew of [-0.5, 0, 0.5]) {
        const heading = Math.atan2(b.y - a.y, b.x - a.x) + skew;
        let at = { ...from };
        for (let k = 0; k < 120; k++) {
          const angle = way.on(at, heading, (clock += 17));
          if (angle === null) continue;
          const next = { x: at.x + Math.cos(angle) * 0.6, y: at.y + Math.sin(angle) * 0.6 };
          if (street.clear(next.x, next.y)) at = next;
        }
        rides++;
        expect(metres(at, from)).toBeGreaterThan(25);
      }
    }
    expect(rides).toBeGreaterThan(10);
  });

  it('guesses close enough to the direction of travel while rolling', () => {
    const street = new Street(center, data.buildings);
    const near = street.guess({ x: 384, y: 384 }), far = street.guess({ x: 80, y: 80 });
    const middle = street.nearestBuilding(center)!;
    expect(near.level[middle]!).toBeGreaterThan(far.level[middle]! + 10);
  });
});

describe('kinder spot', () => {
  const o = (quieter: number, down: number, louder = 0) => ({ quieter, down, louder });
  it('picks the spot that costs the party the least bass', () => {
    expect(choose([o(30, 9), o(9, 2), o(6, 4)])).toEqual(o(9, 2));
    expect(choose([])).toBeNull();
  });
  it('never parks the speaker outside somebody else instead', () => {
    expect(choose([o(20, 0, 14), o(8, 5, 1)])).toEqual(o(8, 5, 1));
    expect(choose([o(20, 0, 14)])).toBeNull();
  });
  it('turns down until the chosen home sleeps and nobody new is awake', () => {
    // Three homes: the one being helped, one that was asleep and is now loud, and one that was awake anyway.
    const before = [-20, -60, -25], after = [-60, -30, -18];
    const down = turnDown(before, after, 'dj', 0, 0, 'open');
    expect(down).toBeGreaterThan(0);
    expect(inRoom(after[1]!, 'dj', 'open') - down).toBeLessThan(SLEEP_LIMIT);
    expect(inRoom(after[0]!, 'dj', 'open') - down).toBeLessThan(SLEEP_LIMIT);
    expect(turnDown(before, [-60, -60, -18], 'dj', 0, 0, 'open')).toBe(0);
  });
});

describe('headphone volume', () => {
  it('makes every home sound like its own place', () => {
    const near = hearing('open', 74, -28, 25), far = hearing('open', 45, -57, 150), shut = hearing('closed', 66, -28, 25);
    // Much quieter, much duller and with more of the street in it.
    expect(near.gainDb - far.gainDb).toBeGreaterThan(20);
    expect(far.duller[2]).toBeGreaterThan(near.duller[2] + 8);
    expect(far.echo).toBeGreaterThan(near.echo * 1.5);
    expect(shut.duller[2]).toBeGreaterThan(near.duller[2] + 8);
    for (const h of [near, far, shut]) expect([...h.duller]).toEqual([...h.duller].sort((a, b) => a - b));
  });
  it('never gets loud enough to hurt', () => {
    expect(hearing('open', 130, 0, 1).gainDb).toBeLessThanOrEqual(-3);
    expect(hearing('open', 130, 0, 1).rattle).toBe(1);
  });
});
