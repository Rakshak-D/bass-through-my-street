import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readShared, writeShared } from '../src/link';
import { CELL, N, inside, linkable, makeFrame, metres, toCell, toLngLat, type LngLat } from '../src/sim/geo';
import { facades, nearestOpen, rasterise, shapes } from '../src/sim/raster';
import { bothRoutes, relativeLevel, rooftopLoss, streetLoss } from '../src/sim/level';
import { CITY_M, assemble, tilesAround } from '../src/data/tiles';
import { clip, own, stitch } from '../src/data/edges';
import { DEMOS } from '../src/data/places';
import { DELAY_S, SPACING_M, directivity, directivityDb, pushes, towards, turned } from '../src/sim/rig';
import { buildCity } from '../src/city/mesh';
import { parseCoordinates } from '../src/data/places';
import { hearing } from '../src/sim/hearing';
import { onRoad } from '../src/sim/road';
import { COARSE, FLOOR_LEAST, FLOOR_R, Street, judge, kindest, price, turnDown, type Reading } from '../src/sim/street';
import { Way } from '../src/sim/way';
import { SLEEP_LIMIT, STIR_LIMIT, bandOf, inRoom } from '../src/sim/loudness';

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
    expect(relativeLevel(20, 0) - relativeLevel(40, 0)).toBeCloseTo(6.02, 1));
  it('adds two routes as energy, and counts plain sight once', () => {
    expect(bothRoutes(-30, -30, false)).toBeCloseTo(-26.99, 2);
    expect(bothRoutes(-20, -60, false)).toBeCloseTo(-20, 2);
    expect(bothRoutes(-30, -30, true)).toBe(-30);
  });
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
  const load = (c: LngLat, skip = -1) => assemble(c, tilesAround(c, CITY_M).filter((_, i) => i !== skip).map(({ x, y }) => ({ x, y, bytes: new Uint8Array(readFileSync(`public/tiles/${x}-${y}.bin`)) })), skip < 0 ? 0 : 1);
  const data = load(center);
  const far = (p: LngLat) => Math.max(Math.abs(p[0] - center[0]) * 111_320 * Math.cos((center[1] * Math.PI) / 180), Math.abs(p[1] - center[1]) * 110_574);

  it('keeps only homes that reach the square, even when one feature holds a whole tile of them', () => {
    expect(data.buildings.length).toBeGreaterThan(400);
    expect(data.buildings.length).toBeLessThan(1200);
    for (const b of data.buildings) expect(Math.min(...b.rings[0]!.map(far))).toBeLessThan(290);
  });

  it('counts every building once, even where four map tiles meet', () => {
    let joined = 0;
    for (const d of DEMOS) {
      const { buildings } = load(d.center), { ids } = rasterise(makeFrame(d.center), buildings), kx = 111_320 * Math.cos((d.center[1] * Math.PI) / 180);
      const middles = buildings.map((b) => { const r = b.rings[0]!; return [r.reduce((s, p) => s + p[0] * kx, 0) / r.length, r.reduce((s, p) => s + p[1] * 110_574, 0) / r.length] as const; });
      // The same outline twice would put two middles in one place, and hide the first one on the grid.
      let closest = Infinity;
      for (let i = 0; i < middles.length; i++) for (let j = 0; j < i; j++) closest = Math.min(closest, Math.hypot(middles[i]![0] - middles[j]![0], middles[i]![1] - middles[j]![1]));
      expect(closest).toBeGreaterThan(0.5);
      const seen = new Set(ids);
      const hidden = buildings.filter((b, i) => !seen.has(i + 1) && shapes(b)[0]![0]!.every((p) => Math.max(Math.abs(p[0] - d.center[0]) * kx, Math.abs(p[1] - d.center[1]) * 110_574) < 250));
      expect(hidden.length).toBeLessThanOrEqual(buildings.length * 0.02);
      joined += buildings.filter((b) => b.more).length;
    }
    expect(joined).toBeGreaterThan(0);
  });

  it('still lays a street when one map tile is missing, and says so', () => {
    const dadar = DEMOS[1]!.center, part = load(dadar, 1);
    expect(part.missing).toBe(1);
    expect(part.buildings.length).toBeGreaterThan(50);
    expect(part.buildings.length).toBeLessThan(load(dadar).buildings.length);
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

describe('a place in a link', () => {
  const load = (c: LngLat) => assemble(c, tilesAround(c, CITY_M).map(({ x, y }) => ({ x, y, bytes: new Uint8Array(readFileSync(`public/tiles/${x}-${y}.bin`)) })));
  // The saved streets, and one whose middle has more digits than a link carries.
  for (const c of [...DEMOS.map((d) => d.center), linkable([72.84051234567, 19.02249876543])]) it(`finds the same cell, dance floor and bedroom around ${c}`, () => {
    const sender = new Street(c, load(c).buildings);
    let cells = 0;
    for (let y = 45; y < N - 45; y += 7) for (let x = 45 + (y % 5); x < N - 45; x += 11) {
      if (!sender.clear(x, y)) continue;
      cells++;
      const floor = { x: x + 7.123456, y: y - 11.654321 };
      const got = readShared(writeShared({ center: c, place: 'x', speaker: sender.lngLat({ x, y }), floor: toLngLat(sender.frame, floor), bass: 0, heading: null, lift: 0, neighbour: false, dare: null }))!;
      expect(got.center).toEqual(c);
      if (cells % 40 === 1) expect(sender.linked(got.speaker!)).toEqual({ x, y });
      const there = toCell(sender.frame, got.speaker!), f = toCell(sender.frame, got.floor!);
      expect([Math.floor(there.x), Math.floor(there.y)]).toEqual([x, y]);
      expect(metres(f, floor)).toBeLessThan(0.0005);
    }
    expect(cells).toBeGreaterThan(1000);
    sender.centres.forEach((home, i) => expect(sender.linkedHome(readShared(writeShared({ center: c, place: 'x', home, bass: 0, heading: null, lift: 0, neighbour: true, dare: null }))!.home!)).toBe(i));
  });
});

describe('room to dance', () => {
  const load = (c: LngLat) => assemble(c, tilesAround(c, CITY_M).map(({ x, y }) => ({ x, y, bytes: new Uint8Array(readFileSync(`public/tiles/${x}-${y}.bin`)) })));
  const open = (s: Street, f: { x: number; y: number }) => s.scene.ids[at(Math.floor(f.x), Math.floor(f.y))] === 0;
  it('stays where it was on the four saved streets', () => {
    const starts = [[391, 384, 393.481, 398.069], [389, 388, 403.286, 388], [384, 386, 398.286, 386], [384, 383, 398.286, 383]];
    DEMOS.forEach((d, i) => {
      const data = load(d.center), street = new Street(d.center, data.buildings), cell = street.stand(onRoad(data, d.center)!)!, floor = street.floorFor(cell);
      [cell.x, cell.y, floor.x, floor.y].forEach((v, k) => expect(v).toBeCloseTo(starts[i]![k]!, 2));
    });
  });
  it('is never on top of the speaker or inside a building, however narrow the lane', () => {
    // Typed "Karol Bagh": lanes of three to five metres, where the dancers used to stand on the box.
    const lanes: LngLat = [77.1907, 28.6514], data = load(lanes), street = new Street(lanes, data.buildings), start = street.stand(onRoad(data, lanes) ?? lanes)!;
    expect(street.view(start).far).toBe(0);
    expect(metres(start, street.floorFor(start))).toBeCloseTo(10, 5);
    let spots = 0;
    for (const { kind, line } of data.roads) for (const p of kind === 'rail' ? [] : line) {
      const cell = inside(toCell(street.frame, p), 45) ? street.stand(p) : null;
      if (!cell) continue;
      const floor = street.floorFor(cell);
      spots++;
      expect(metres(cell, floor)).toBeGreaterThanOrEqual(FLOOR_LEAST - 1e-6);
      expect(open(street, floor)).toBe(true);
    }
    expect(spots).toBeGreaterThan(300);
  });
  it('is at the far end of a short yard, and outside a tiny one', () => {
    const yard = (half: number) => { const street = new Street(frame.center, [{ rings: [box(340, 340, 430, 430), box(385 - half, 385 - half, 385 + half, 385 + half)], height: 6 }]), speaker = { x: 384, y: 384 }, floor = street.floorFor(speaker); return { far: metres(speaker, floor), open: open(street, floor), inYard: Math.abs(floor.x - 385) < half && Math.abs(floor.y - 385) < half }; };
    const short = yard(9), tiny = yard(3);
    expect(short).toMatchObject({ open: true, inYard: true });
    expect(short.far).toBeGreaterThanOrEqual(FLOOR_LEAST);
    expect(short.far).toBeLessThan(10);
    expect(tiny).toMatchObject({ open: true, inYard: false });
  });
});

describe('how loud it is where people dance', () => {
  const load = (c: LngLat) => assemble(c, tilesAround(c, CITY_M).map(({ x, y }) => ({ x, y, bytes: new Uint8Array(readFileSync(`public/tiles/${x}-${y}.bin`)) })));
  for (const [i, d] of DEMOS.entries()) it(`is the average over every open square in the circle in ${d.name}`, () => {
    const street = new Street(d.center, load(d.center).buildings), speaker = street.stand(d.center)!, { ids } = street.scene;
    // As steep as real bass near the speaker, with ripples as short as a wall can make them (half a wave, 2.7 m).
    const power = (x: number, y: number) => { const m = Math.max(1, metres(speaker, { x, y })); return (1 + 0.6 * Math.cos((2 * Math.PI * m) / 2.7) * Math.cos((2 * Math.PI * x * CELL) / 5.4)) / m ** 2; };
    const energy = new Float32Array(N * N).map((_, k) => power(k % N, Math.floor(k / N)) * Math.max(1, metres(speaker, { x: k % N, y: Math.floor(k / N) })));
    const ground = (street as unknown as { pave(s: typeof speaker, e: Float32Array, open: number): Float32Array }).pave(speaker, energy, 1), reading = { speaker, heading: null, ground } as Reading;
    expect(ground).toHaveLength((N / COARSE) ** 2);
    let spots = 0, off = 0;
    for (let k = 0; spots < 60; k++) {
      const a = k * 2.4, m = 8 + (k % 23) * 0.73, floor = { x: speaker.x + (Math.cos(a) * m) / CELL, y: speaker.y + (Math.sin(a) * m) / CELL, r: FLOOR_R };
      if (!street.clear(floor.x, floor.y, 1)) continue;
      let sum = 0, n = 0;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!ids[at(x, y)] && Math.hypot(x + 0.5 - floor.x, y + 0.5 - floor.y) <= floor.r) { sum += power(x, y); n++; }
      const wrong = Math.abs(street.floorLevel(reading, floor) - 10 * Math.log10(sum / n));
      spots++;
      off += wrong;
      // With squares of 2.8 m, as before, this was up to 1 dB.
      expect(wrong, `spot ${k} on street ${i}`).toBeLessThan(0.35);
    }
    expect(off / spots).toBeLessThan(0.1);
    // Seven seconds of adding up on a busy computer. The time is not what is being checked.
  }, 30_000);
  it('leaves the walls out, and knows a circle with no open ground from silence', () => {
    const street = new Street(frame.center, [{ rings: [box(300, 300, 340, 340)], height: 6 }]), speaker = { x: 320, y: 280 }, ground = new Float32Array((N / COARSE) ** 2).fill(0.01), reading = { speaker, heading: null, ground } as Reading;
    // Half of this circle is wall. The half that is open is as loud as everywhere else.
    expect(street.floorLevel(reading, { x: 320, y: 300, r: FLOOR_R })).toBeCloseTo(-20, 4);
    expect(street.floorLevel(reading, { x: 320, y: 320, r: FLOOR_R })).toBe(-120);
    expect(street.floorLevel(reading, { x: 1, y: N - 1, r: FLOOR_R })).toBeCloseTo(-20, 4);
  });
});

describe('buildings on a tile edge', () => {
  it('joins the two halves and drops the copies', () => {
    // One house across the line x = 100, seen by both tiles, and one that only the left tile owns.
    const left = [own([[[80, 10], [120, 10], [120, 30], [80, 30], [80, 10]]], 6, 100, 0, 0), own([[[60, 50], [99, 50], [99, 60], [60, 60], [60, 50]]], 6, 100, 0, 0)];
    const right = [own([[[-20, 10], [20, 10], [20, 30], [-20, 30], [-20, 10]]], 6, 100, 1, 0), own([[[-40, 50], [-1, 50], [-1, 60], [-40, 60], [-40, 50]]], 6, 100, 1, 0)];
    expect(right[1]).toBeNull();
    const pieces = [...left, ...right].filter((p) => p !== null);
    expect(stitch(pieces).map((g) => g.length).sort()).toEqual([1, 2]);
    expect(clip([[80, 10], [120, 10], [120, 30], [80, 30], [80, 10]], 100).every(([x]) => x <= 100)).toBe(true);
  });
  it('keeps neighbours that only share the line apart', () => {
    const a = own([[[80, 10], [105, 10], [105, 30], [80, 30], [80, 10]]], 6, 100, 0, 0)!, b = own([[[-5, 40], [20, 40], [20, 60], [-5, 60], [-5, 40]]], 6, 100, 1, 0)!;
    expect(stitch([a, b]).length).toBe(2);
  });
});

describe('two speakers as a team', () => {
  const db = (deg: number) => 20 * Math.log10(directivity((deg * Math.PI) / 180));
  it('keeps the front and goes nearly silent behind', () => {
    expect(db(0)).toBeGreaterThan(-1.5);
    expect(db(180)).toBeLessThan(-20);
    expect(db(90)).toBeLessThan(-2);
  });
  it('is the same on both sides and turns with the speakers', () => {
    const at = { x: 300, y: 300 }, spot = (deg: number) => ({ x: 300 + 100 * Math.sin((deg * Math.PI) / 180), y: 300 - 100 * Math.cos((deg * Math.PI) / 180) });
    for (const off of [30, 90, 150]) {
      expect(directivityDb(at, spot(off), 0)).toBeCloseTo(directivityDb(at, spot(-off), 0), 6);
      expect(directivityDb(at, spot(77 + off), 77)).toBeCloseTo(directivityDb(at, spot(off), 0), 6);
    }
    expect(directivityDb(at, spot(12), null)).toBe(0);
  });
  it('puts the second box behind, upside down and late', () => {
    const [front, back] = pushes({ x: 100, y: 100 }, 90, CELL);
    expect(front!.x - back!.x).toBeCloseTo(SPACING_M / CELL, 6);
    expect(front!.y).toBeCloseTo(back!.y, 6);
    expect(back!.gain).toBeLessThan(0);
    expect(back!.delay).toBeCloseTo(DELAY_S, 9);
    expect(DELAY_S * 1000).toBeCloseTo(4.08, 2);
    expect(pushes({ x: 100, y: 100 }, null, CELL)).toHaveLength(1);
  });
  it('reads a compass', () => {
    expect(towards({ x: 0, y: 0 }, { x: 5, y: 0 })).toBeCloseTo(90);
    expect(towards({ x: 0, y: 0 }, { x: 0, y: 5 })).toBeCloseTo(180);
    expect(turned(-45)).toBe(315);
  });
});

describe('a kinder party', () => {
  const reading = (level: number[]): Reading => ({ speaker: { x: 0, y: 0 }, heading: null, level: Float32Array.from(level), arrival: new Float32Array(level.length) });
  const ask = { protect: -1, size: 'dj', trim: 0, pane: 'open', floor: { x: 0, y: 0, r: 7 } } as const;
  it('never wins by playing quieter', () => {
    // Every home 6 dB down, and the dance floor 6 dB down with them: nothing was gained.
    const v = judge(reading([-30, -45, -60]), -17, reading([-36, -51, -66]), -23, ask);
    expect(v.lift).toBeCloseTo(6);
    expect(v.awake).toBe(1);
    expect(v.down).toBeCloseTo(0, 5);
  });
  it('turns down when aiming would wake a home that slept', () => {
    const v = judge(reading([-30, -45]), -17, reading([-50, -38]), -17, ask);
    expect(v.down).toBeGreaterThan(0);
    expect(v.awake).toBe(0);
  });
  it('knows how much louder it gets for whoever stays awake, and allows it', () => {
    // The loudest building gets quieter, so the rule about the loudest one says nothing about the second, which gains 8 dB.
    const v = judge(reading([-10, -28, -60, -30]), -17, reading([-15, -20, -50, -70]), -17, ask);
    expect(v.louder).toBeLessThan(0);
    expect(v.rise).toBeCloseTo(8, 5);
    expect(v.awake).toBe(2);
    expect(judge(reading([-10, -60]), -17, reading([-15, -50]), -17, ask).rise).toBe(0);
  });
  it('picks the plan that is easier on them, but never pays for that with sleep or with the party', () => {
    const plan = (rise: number, awake = 20, down = 0) => ({ rise, plan: { awake, down } }), first = plan(6);
    for (const list of [[first, plan(3)], [first, plan(5, 21), plan(3)], [first, plan(4), plan(3)]]) expect(kindest(list)!.rise).toBe(3);
    for (const other of [plan(3, 21), plan(3, 20, 1), plan(7)]) expect(kindest([first, other])).toBe(first);
    // Nobody is clearly worse off: the cheapest plan stays.
    const fine = plan(0.6);
    expect(kindest([fine, plan(0.1)])).toBe(fine);
    expect(kindest([])).toBeUndefined();
  });
  it('puts the dance floor first for one home, and the street first for everybody', () => {
    expect(price({ down: 0, awake: 30 }, 60, 0)).toBeLessThan(price({ down: 4, awake: 5 }, 60, 0));
    expect(price({ down: 0, awake: 30 }, 60, -1)).toBeLessThan(price({ down: 0, awake: 31 }, 60, -1));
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
  it('can go on for a home that is under the line but still stirs', () => {
    // 55 dB in the room. Against the line at 60 there is nothing left to do, against 48 there is.
    const now = reading([-47, -20]);
    expect(judge(now, -17, now, -17, { ...ask, protect: 0 }).down).toBe(0);
    const v = judge(now, -17, now, -17, { ...ask, protect: 0, goal: STIR_LIMIT });
    expect(v.down).toBeCloseTo(7.1, 5);
    // A better spot pays for a part of it, so the search has something to find.
    expect(judge(now, -17, reading([-52, -20]), -17, { ...ask, protect: 0, goal: STIR_LIMIT }).down).toBeCloseTo(2.1, 5);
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
