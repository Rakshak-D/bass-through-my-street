import { describe, expect, it } from 'vitest';
import { Headstand, headOver, solidMesh, SOLID_STRIDE } from '../src/city/solids';

const run = (h: Headstand, box: { x: number; y: number; lift: number } | null, seconds: number, still = false) => { let t = 0; for (let i = 0; i < Math.round(seconds * 60); i++) t = h.step(box, 1 / 60, still); return t; };

describe('the rear box of a pair', () => {
  it('turns over once, after it has landed, and stays on its head while it moves', () => {
    const h = new Headstand();
    for (let i = 0; i < 60; i++) expect(h.step({ x: i, y: 0, lift: 50 }, 1 / 60, false)).toBe(0);
    expect(run(h, { x: 60, y: 0, lift: 30 }, 1)).toBe(0);
    const half = run(h, { x: 60, y: 0, lift: 0 }, 0.5);
    expect(half).toBeGreaterThan(0.2);
    expect(half).toBeLessThan(0.9);
    expect(run(h, { x: 60, y: 0, lift: 0 }, 0.5)).toBe(1);
    expect(h.step({ x: 70, y: 0, lift: 40 }, 1 / 60, false)).toBe(1);
    // Before, then After: another pair, another turn.
    expect(h.step(null, 1 / 60, false)).toBe(0);
    expect(h.step({ x: 60, y: 0, lift: 0 }, 1 / 60, false)).toBe(0);
  });
  it('is over at once for whoever asked for less motion', () => expect(new Headstand().step({ x: 0, y: 0, lift: 0 }, 1 / 60, true)).toBe(1));
  it('turns about its own middle, never into the road, and ends with the big cone on top', () => {
    const { vertices, parts } = solidMesh(), p = parts[0]!, high = 3, yaw = 0.7;
    for (let k = 0; k <= 10; k++) {
      const o = headOver(k / 10, high, yaw), c = Math.cos(o.roll), s = Math.sin(o.roll);
      let low = Infinity, top = -Infinity, cone = 0, n = 0;
      for (let i = p.from; i < p.from + p.count; i++) {
        const [, y, z, , , , part] = vertices.slice(i * SOLID_STRIDE, (i + 1) * SOLID_STRIDE) as unknown as number[], h = (y! * s + z! * c) * high + o.z;
        low = Math.min(low, h); top = Math.max(top, h);
        if (part === 9) { cone += h; n++; }
      }
      expect(low).toBeGreaterThan(-0.02 * high);
      if (k === 0) { expect(o).toEqual({ roll: 0, x: -0, y: 0, z: 0 }); expect(cone / n).toBeLessThan(high * 0.4); }
      if (k === 10) { expect(top).toBeCloseTo(high, 3); expect(Math.hypot(o.x, o.y)).toBeLessThan(1e-9); expect(cone / n).toBeGreaterThan(high * 0.6); }
    }
  });
});
