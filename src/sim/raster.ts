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

/** Nearest open cell with some elbow room, so a speaker never lands inside a wall. */
export function nearestOpen(scene: Scene, x: number, y: number, room = 2, reach = 60, n = N) {
  const open = (cx: number, cy: number) => {
    for (let dy = -room; dy <= room; dy++)
      for (let dx = -room; dx <= room; dx++) {
        const px = cx + dx;
        const py = cy + dy;
        if (px < 0 || py < 0 || px >= n || py >= n || scene.ids[py * n + px] !== 0) return false;
      }
    return true;
  };
  const cx = Math.round(x);
  const cy = Math.round(y);
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) {
      const d = dx * dx + dy * dy;
      if (d < bestD && d <= reach * reach && open(cx + dx, cy + dy)) {
        bestD = d;
        best = { x: cx + dx, y: cy + dy };
      }
    }
  return best;
}
