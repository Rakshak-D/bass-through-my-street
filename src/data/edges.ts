/**
 * Map tiles repeat a strip of their neighbours, so a building near an edge comes twice, and a long one
 * comes in two halves. Here every tile keeps only what lies inside it, and halves that were cut at the
 * same place are joined up again. Each real building then counts once.
 */
export type Point = [number, number];
/** Where a tile's edge cut through a building, in world units. */
interface Cut { side: 'x' | 'y'; at: number; from: number; to: number }
export interface Piece { rings: Point[][]; height: number; cuts: Cut[] }

/** The part of a closed ring inside the tile, by Sutherland and Hodgman's method. */
export function clip(ring: Point[], extent: number): Point[] {
  let pts = ring.slice(0, -1);
  for (const [k, limit, keepBelow] of [[0, 0, false], [0, extent, true], [1, 0, false], [1, extent, true]] as const) {
    const inside = (p: Point) => (keepBelow ? p[k] <= limit : p[k] >= limit), out: Point[] = [];
    pts.forEach((b, i) => {
      const a = pts[(i + pts.length - 1) % pts.length]!;
      if (inside(a) !== inside(b)) {
        const t = (limit - a[k]) / (b[k] - a[k]), other = a[1 - k]! + (b[1 - k]! - a[1 - k]!) * t;
        out.push(k ? [other, limit] : [limit, other]);
      }
      if (inside(b)) out.push(b);
    });
    pts = out;
  }
  let area = 0;
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]!; area += p[0] * q[1] - q[0] * p[1]; });
  return pts.length > 2 && Math.abs(area) > 1 ? [...pts, pts[0]!] : [];
}

/** One tile's own share of a building: nothing when it belongs to the tile next door. */
export function own(rings: Point[][], height: number, extent: number, tx: number, ty: number): Piece | null {
  if (rings[0]!.every(([x, y]) => x > 0 && y > 0 && x < extent && y < extent)) return { rings, height, cuts: [] };
  const [outer, ...holes] = rings.map((r) => clip(r, extent));
  if (!outer?.length) return null;
  const cuts: Cut[] = [];
  for (const k of [0, 1] as const) for (const limit of [0, extent]) {
    // Did the building really go on past this edge?
    if (!rings[0]!.some((p) => (limit ? p[k] > limit : p[k] < 0))) continue;
    const on = outer.filter((p) => p[k] === limit).map((p) => p[1 - k]! + extent * (k ? tx : ty));
    if (on.length > 1) cuts.push({ side: k ? 'y' : 'x', at: limit + extent * (k ? ty : tx), from: Math.min(...on), to: Math.max(...on) });
  }
  return { rings: [outer, ...holes.filter((h) => h.length)], height, cuts };
}

/** Groups the pieces that were cut at the same place. The two tiles round to the same grid, so the cuts agree. */
export function stitch(pieces: Piece[]): number[][] {
  const boss = pieces.map((_, i) => i), find = (i: number): number => (boss[i] === i ? i : (boss[i] = find(boss[i]!)));
  const cuts = new Map<string, { i: number; cut: Cut }[]>();
  pieces.forEach((p, i) => p.cuts.forEach((cut) => {
    const key = `${cut.side}${cut.at}`, known = cuts.get(key) ?? [];
    for (const o of known) if (Math.abs(o.cut.from - cut.from) <= 2 && Math.abs(o.cut.to - cut.to) <= 2 && o.i !== i) boss[find(i)] = find(o.i);
    known.push({ i, cut });
    cuts.set(key, known);
  }));
  const groups = new Map<number, number[]>();
  pieces.forEach((_, i) => { const b = find(i); groups.set(b, [...(groups.get(b) ?? []), i]); });
  return [...groups.values()];
}
