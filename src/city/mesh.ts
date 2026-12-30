import earcut from 'earcut';
import type { LngLat } from '../sim/geo';
import { shapes, type Building } from '../sim/raster';
import type { StreetData } from '../data/tiles';

/** Everything is built in metres east and north of the street's centre. */
export interface Mesh { vertices: Float32Array; count: number }

class Pile {
  private a: Float32Array;
  private length = 0;
  constructor(private stride: number, room: number) { this.a = new Float32Array(room * stride); }
  /** Named arguments and plain writes: a city is a million numbers, and building lists of them is what takes the time. */
  push(p: number, q: number, r: number, s: number, t: number, u = 0, v = 0, w = 0, x = 0) {
    const l = this.length;
    if (l + 9 > this.a.length) {
      const b = new Float32Array(this.a.length * 2);
      b.set(this.a);
      this.a = b;
    }
    const a = this.a;
    a[l] = p; a[l + 1] = q; a[l + 2] = r; a[l + 3] = s; a[l + 4] = t; a[l + 5] = u; a[l + 6] = v; a[l + 7] = w; a[l + 8] = x;
    this.length = l + this.stride;
  }
  done(): Mesh {
    return { vertices: this.a.slice(0, this.length), count: this.length / this.stride };
  }
}

export const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};

export const HOME_STRIDE = 9;
export const GROUND_STRIDE = 7;
export const ZZZ_STRIDE = 5;
const [WALL, ROOF, TANK] = [0, 1, 2];
export const GROUND = { flat: 0, green: 1, water: 2, lane: 3, main: 4, rail: 5 } as const;

export function buildCity(data: StreetData, homes: Building[]) {
  const [lng0, lat0] = data.center;
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const m = ([lng, lat]: LngLat): [number, number] => [(lng - lng0) * kx, (lat - lat0) * 110_574];
  return { homes: homeMesh(homes, data.neighbours, m), ground: groundMesh(data, m), zzz: sleepers(homes, m) };
}

type ToMetres = (p: LngLat) => [number, number];

/** x y z | normal x, normal y, kind (a wall's kind carries its height in kilometres) | home id (-1 is outside the square), metres along the wall, seed */
function homeMesh(homes: Building[], neighbours: Building[], m: ToMetres): Mesh {
  const out = new Pile(HOME_STRIDE, 1 << 16);
  const add = (b: Building, id: number, seed: number) => shapes(b).forEach((shape, part) => {
    const rings = shape.map((r) => r.slice(0, -1).map(m)).filter((r) => r.length > 2);
    if (!rings.length) return;
    const wall = WALL + Math.min(0.4, b.height / 1000);
    let outer = 0;
    rings.forEach((ring, ri) => {
      let area = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
      if (ri === 0) outer = Math.abs(area) / 2;
      const sign = area > 0 === (ri === 0) ? 1 : -1;
      let u = 0;
      for (let i = 0; i < ring.length; i++) {
        const [ax, ay] = ring[i]!;
        const [bx, by] = ring[(i + 1) % ring.length]!;
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 0.05) continue;
        const nx = ((by - ay) / len) * sign, ny = (-(bx - ax) / len) * sign;
        const v = (x: number, y: number, z: number, at: number) => out.push(x, y, z, nx, ny, wall, id, at, seed);
        v(ax, ay, 0, u); v(bx, by, 0, u + len); v(bx, by, b.height, u + len);
        v(ax, ay, 0, u); v(bx, by, b.height, u + len); v(ax, ay, b.height, u);
        u += len;
      }
    });
    const flat = rings.flat(2);
    const holes: number[] = [];
    let at = rings[0]!.length;
    for (const r of rings.slice(1)) { holes.push(at); at += r.length; }
    for (const i of earcut(flat, holes)) out.push(flat[i * 2]!, flat[i * 2 + 1]!, b.height, 0, 0, ROOF, id, 0, seed);
    // The black water tank on nearly every Indian roof.
    if (id >= 0 && !part && outer > 45 && outer < 900 && hash(seed * 91) < 0.55) {
      const [px, py] = rings[0]![Math.floor(hash(seed * 37) * rings[0]!.length)]!;
      let cx = 0, cy = 0;
      for (const [x, y] of rings[0]!) { cx += x / rings[0]!.length; cy += y / rings[0]!.length; }
      const x = cx + (px - cx) * 0.55, y = cy + (py - cy) * 0.55, top = b.height + 1.9;
      for (let k = 0; k < 7; k++) {
        const p = (k / 7) * Math.PI * 2, q = ((k + 1) / 7) * Math.PI * 2, mid = (p + q) / 2;
        const [x1, y1, x2, y2] = [x + Math.cos(p), y + Math.sin(p), x + Math.cos(q), y + Math.sin(q)];
        const v = (vx: number, vy: number, z: number, nx: number, ny: number) => out.push(vx, vy, z, nx, ny, TANK, id, 0, seed);
        const [nx, ny] = [Math.cos(mid), Math.sin(mid)];
        v(x1, y1, b.height, nx, ny); v(x2, y2, b.height, nx, ny); v(x2, y2, top, nx, ny);
        v(x1, y1, b.height, nx, ny); v(x2, y2, top, nx, ny); v(x1, y1, top, nx, ny);
        v(x, y, top + 0.35, 0, 0); v(x1, y1, top, 0, 0); v(x2, y2, top, 0, 0);
      }
    }
  });
  homes.forEach((b, i) => add(b, i, hash(i)));
  neighbours.forEach((b, i) => add(b, -1, hash(i + 5000)));
  return out.done();
}

/** x y | kind | metres along, metres across | width, seed */
function groundMesh(data: StreetData, m: ToMetres): Mesh {
  const out = new Pile(GROUND_STRIDE, 1 << 15);
  const fill = (shapes: LngLat[][][], kind: number) => {
    for (const shape of shapes) {
      const rings = shape.map((r) => r.slice(0, -1).map(m));
      const flat = rings.flat(2);
      const holes: number[] = [];
      let at = rings[0]!.length;
      for (const r of rings.slice(1)) { holes.push(at); at += r.length; }
      for (const i of earcut(flat, holes)) out.push(flat[i * 2]!, flat[i * 2 + 1]!, kind, 0, 0, 0, 0);
    }
  };
  fill(data.green, GROUND.green);
  fill(data.water, GROUND.water);
  fill(data.flat, GROUND.flat);
  for (const kind of ['lane', 'main', 'rail'] as const) {
    data.roads.forEach((road, ri) => {
      if (road.kind !== kind) return;
      const pts = road.line.map(m).filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1]![0], p[1] - a[i - 1]![1]) > 0.2);
      if (pts.length < 2) return;
      const half = road.width / 2;
      const side = pts.map((p, i) => {
        const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!;
        const d1 = unit(p, i ? a : b, i ? 1 : -1), d2 = unit(p, i < pts.length - 1 ? b : a, i < pts.length - 1 ? -1 : 1);
        const tx = d1[0] + d2[0], ty = d1[1] + d2[1];
        const len = Math.hypot(tx, ty) || 1;
        const nx = -ty / len, ny = tx / len;
        const stretch = Math.min(1.8, 1 / Math.max(0.3, Math.abs(nx * -d1[1] + ny * d1[0])));
        return [nx * half * stretch, ny * half * stretch] as const;
      });
      let u = hash(ri) * 200;
      const seed = hash(ri + 900);
      const v = (i: number, s: number, at: number) => out.push(pts[i]![0] + side[i]![0] * s, pts[i]![1] + side[i]![1] * s, GROUND[kind], at, s * half, road.width, seed);
      // Rounded ends hide the seams where roads meet.
      for (const [i, at] of [[0, u], [pts.length - 1, u]] as const) {
        for (let k = 0; k < 8; k++) {
          const [p, q] = [(k / 8) * Math.PI * 2, ((k + 1) / 8) * Math.PI * 2];
          out.push(pts[i]![0], pts[i]![1], GROUND[kind], at, 0, -road.width, seed);
          for (const r of [p, q]) out.push(pts[i]![0] + Math.cos(r) * half, pts[i]![1] + Math.sin(r) * half, GROUND[kind], at, half, -road.width, seed);
        }
      }
      for (let i = 0; i + 1 < pts.length; i++) {
        const w = u + Math.hypot(pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1]);
        v(i, -1, u); v(i, 1, u); v(i + 1, 1, w);
        v(i, -1, u); v(i + 1, 1, w); v(i + 1, -1, w);
        u = w;
      }
    });
  }
  return out.done();
}

/** Unit direction of travel through a point, `sign` 1 when `q` lies behind it. */
function unit(p: readonly number[], q: readonly number[], sign: number): [number, number] {
  const dx = (p[0]! - q[0]!) * sign, dy = (p[1]! - q[1]!) * sign;
  const len = Math.hypot(dx, dy) || 1;
  return [dx / len, dy / len];
}

/** x y top | home id, seed. The shader decides who is snoring and who is up. */
function sleepers(homes: Building[], m: ToMetres): Mesh {
  const out = new Pile(ZZZ_STRIDE, 1 << 11);
  homes.forEach((b, i) => {
    const ring = b.rings[0]!;
    let x = 0, y = 0;
    for (let k = 1; k < ring.length; k++) { const p = m(ring[k]!); x += p[0] / (ring.length - 1); y += p[1] / (ring.length - 1); }
    out.push(x, y, b.height, i, hash(i + 77));
  });
  return out.done();
}

export interface Sign { text: string; x: number; y: number; angle: number }

/** One name per street, on its straightest long stretch near the middle. */
export function streetSigns(data: StreetData, limit = 26): Sign[] {
  const [lng0, lat0] = data.center;
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const best = new Map<string, Sign & { score: number }>();
  for (const { text, line } of data.names) {
    const pts = line.map(([lng, lat]) => [(lng - lng0) * kx, (lat - lat0) * 110_574] as const);
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i]!, pts[i + 1]!];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < text.length * 3.6) continue;
      const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
      const score = Math.min(len, 150) - Math.abs(Math.hypot(x, y) - 90) * 0.8;
      if (Math.hypot(x, y) < 480 && score > (best.get(text)?.score ?? -Infinity)) best.set(text, { text, x, y, angle: Math.atan2(b[1] - a[1], b[0] - a[0]), score });
    }
  }
  const placed: Sign[] = [];
  for (const s of [...best.values()].sort((a, b) => b.score - a.score)) {
    if (placed.length >= limit) break;
    if (placed.every((p) => Math.hypot(p.x - s.x, p.y - s.y) > 34)) placed.push(s);
  }
  return placed;
}
