import { N, toCell, type Frame, type LngLat } from './geo';

export interface Building {
  /** Outer ring first, then any courtyards. */
  rings: LngLat[][];
  height: number;
  /** The rest of a building that a map tile's edge cut in two. */
  more?: LngLat[][][];
}
/** Every closed shape a building is made of. Nearly always one. */
export const shapes = (b: Building) => (b.more ? [b.rings, ...b.more] : [b.rings]);
/**
 * A spot under the building's own roof: the average of its corners. In an L, or around a courtyard, that
 * can lie outside or next door, so there it is the middle of the widest part on the same line.
 */
export function middle({ rings }: Building): LngLat {
  const ring = rings[0]!, n = Math.max(1, ring.length - 1);
  let x = 0, y = 0;
  for (let i = 0; i < n; i++) { x += ring[i]![0]; y += ring[i]![1]; }
  x /= n; y /= n;
  const xs = rings.flatMap((r) => r.slice(1).flatMap((b, i) => { const a = r[i]!; return a[1] > y !== b[1] > y ? [a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])] : []; })).sort((a, b) => a - b);
  let wide = 0, best = x;
  for (let k = 0; k + 1 < xs.length; k += 2) {
    const [from, to] = [xs[k]!, xs[k + 1]!];
    if (x > from && x < to) return [x, y];
    if (to - from > wide) { wide = to - from; best = (from + to) / 2; }
  }
  return [best, y];
}

export interface Scene {
  /** 0 = open air, otherwise building index + 1. Row 0 is north. */
  ids: Int32Array;
  heights: Float32Array;
  buildings: Building[];
}

/** Scanline fill, even-odd, sampled at cell centres. */
export function rasterise(frame: Frame, buildings: Building[], n = N): Scene {
  const ids = new Int32Array(n * n);
  const heights = new Float32Array(n * n);
  buildings.forEach((b, index) => shapes(b).forEach((shape) => {
    const rings = shape.map((r) => r.map((p) => toCell(frame, p)));
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of rings[0] ?? []) {
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const from = Math.max(0, Math.ceil(minY - 0.5));
    const to = Math.min(n - 1, Math.floor(maxY - 0.5));
    for (let y = from; y <= to; y++) {
      const cy = y + 0.5;
      const xs: number[] = [];
      for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const a = ring[i]!;
          const c = ring[j]!;
          if (a.y > cy !== c.y > cy) xs.push(a.x + ((cy - a.y) / (c.y - a.y)) * (c.x - a.x));
        }
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const x0 = Math.max(0, Math.ceil(xs[k]! - 0.5));
        const x1 = Math.min(n - 1, Math.floor(xs[k + 1]! - 0.5));
        for (let x = x0; x <= x1; x++) {
          ids[y * n + x] = index + 1;
          heights[y * n + x] = Math.max(heights[y * n + x]!, b.height);
        }
      }
    }
  }));
  return { ids, heights, buildings };
}

/** Open-air cells touching each building: where a window would be. */
export function facades(scene: Scene, n = N): Int32Array[] {
  const lists: number[][] = scene.buildings.map(() => []);
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      const i = y * n + x;
      if (scene.ids[i] !== 0) continue;
      const near = new Set([scene.ids[i - 1], scene.ids[i + 1], scene.ids[i - n], scene.ids[i + n]]);
      for (const id of near) if (id) lists[id - 1]!.push(i);
    }
  }
  return lists.map((l) => Int32Array.from(l));
}

/** Closer to the edge of the square than this the waves are already fading out, in cells. */
const EDGE = 45;
/** Nearest open cell with some elbow room, so a speaker never lands inside a wall. In the middle of a mall or a station that is far away, so then it looks through the whole square. */
export function nearestOpen(scene: Scene, x: number, y: number, room = 2, reach = 60, n = N): { x: number; y: number } | null {
  const far = reach >= n, edge = far ? EDGE : 0;
  const open = (cx: number, cy: number) => {
    for (let dy = -room; dy <= room; dy++)
      for (let dx = -room; dx <= room; dx++) {
        const px = cx + dx;
        const py = cy + dy;
        if (px < edge || py < edge || px >= n - edge || py >= n - edge || scene.ids[py * n + px] !== 0) return false;
      }
    return true;
  };
  const cx = Math.round(x);
  const cy = Math.round(y);
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (let qy = Math.max(0, cy - reach); qy <= Math.min(n - 1, cy + reach); qy++)
    for (let qx = Math.max(0, cx - reach); qx <= Math.min(n - 1, cx + reach); qx++) {
      const d = (qx - cx) ** 2 + (qy - cy) ** 2;
      if (d < bestD && d <= reach * reach && open(qx, qy)) {
        bestD = d;
        best = { x: qx, y: qy };
      }
    }
  return best ?? (far ? null : nearestOpen(scene, x, y, room, n * 2, n));
}
