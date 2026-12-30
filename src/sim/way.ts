import { toCell, type Cell, type LngLat } from './geo';
import type { Street } from './street';

/** The patch searched for a way out: this many steps across, each this many cells. */
const SIDE = 35, PACE = 3;
/** How far off its line a speaker still counts as being on a road, in cells. */
const ON_ROAD = 13;

/** Knows how to get about on foot: it keeps to the road, and finds its way round the houses. */
export class Way {
  /** Every straight piece of road: where it starts, its direction and its length, in cells. */
  private roads: { x: number; y: number; dx: number; dy: number; long: number }[] = [];
  private cost = new Float32Array(SIDE * SIDE);
  private from = new Int16Array(SIDE * SIDE);
  private last = { t: -1e9, angle: null as number | null, heading: 0 };

  constructor(private street: Street, roads: { kind: string; line: LngLat[] }[]) {
    for (const { kind, line } of roads) {
      if (kind === 'rail') continue;
      const p = line.map((q) => toCell(street.frame, q));
      for (let i = 0; i + 1 < p.length; i++) {
        const dx = p[i + 1]!.x - p[i]!.x, dy = p[i + 1]!.y - p[i]!.y, long = Math.hypot(dx, dy);
        if (long > 0.5) this.roads.push({ x: p[i]!.x, y: p[i]!.y, dx: dx / long, dy: dy / long, long });
      }
    }
  }

  /** The angle to move at to get on towards `heading`, or null when there is nowhere to go. */
  on(at: Cell, heading: number, now: number): number | null {
    const road = this.along(at, heading);
    if (road !== null && this.free(at, Math.cos(road) * 4, Math.sin(road) * 4)) return road;
    if (this.free(at, Math.cos(heading) * 14, Math.sin(heading) * 14)) return heading;
    // Searching is dear, so an answer lasts a moment as long as it still works.
    const { t, angle, heading: then } = this.last;
    if (now - t < 110 && Math.abs(then - heading) < 0.1 && (angle === null || this.free(at, Math.cos(angle) * 3, Math.sin(angle) * 3))) return angle;
    this.last = { t: now, angle: this.round(at, heading), heading };
    return this.last.angle;
  }

  /** Keeps to the road that runs closest to where you are pushing, drifting back towards its middle. */
  private along(at: Cell, heading: number): number | null {
    const hx = Math.cos(heading), hy = Math.sin(heading);
    let best: number | null = null, most = 0.6;
    for (const r of this.roads) {
      const u = (at.x - r.x) * r.dx + (at.y - r.y) * r.dy;
      if (u < -ON_ROAD || u > r.long + ON_ROAD) continue;
      const off = (at.y - r.y) * r.dx - (at.x - r.x) * r.dy;
      if (Math.abs(off) > ON_ROAD) continue;
      const way = r.dx * hx + r.dy * hy < 0 ? -1 : 1, fit = (r.dx * hx + r.dy * hy) * way;
      // About to run out of this piece: the next one knows better.
      if ((way > 0 ? r.long - u : u) < 1.5) continue;
      const score = fit - Math.abs(off) * 0.012 - (u < 0 || u > r.long ? 0.1 : 0);
      if (score <= most) continue;
      most = score;
      const pull = -Math.max(-0.5, Math.min(0.5, off / 9));
      best = Math.atan2(r.dy * way + r.dx * pull, r.dx * way - r.dy * pull);
    }
    return best;
  }

  private free(at: Cell, dx: number, dy: number) {
    const steps = Math.ceil(Math.hypot(dx, dy) / 1.5);
    for (let i = 1; i <= steps; i++) if (!this.street.clear(at.x + (dx * i) / steps, at.y + (dy * i) / steps)) return false;
    return true;
  }

  /** Walks every open spot within 35 metres and picks the one that gains the most for the least walking. */
  private round(at: Cell, heading: number): number | null {
    const hx = Math.cos(heading), hy = Math.sin(heading), { cost, from } = this;
    const half = SIDE >> 1, start = half * SIDE + half, queue = [start];
    cost.fill(Infinity);
    cost[start] = 0;
    let best = start, most = 1.2;
    for (let q = 0; q < queue.length; q++) {
      const n = queue[q]!, x = n % SIDE, y = (n / SIDE) | 0, so = cost[n]!;
      const gain = (x - half) * hx + (y - half) * hy - so * 0.45;
      if (gain > most) { most = gain; best = n; }
      for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
        const u = x + i, v = y + j, m = v * SIDE + u, next = so + (i && j ? 1.414 : 1);
        if ((!i && !j) || u < 0 || v < 0 || u >= SIDE || v >= SIDE || next >= cost[m]! - 1e-3) continue;
        if (cost[m] === Infinity && !this.street.clear(at.x + (u - half) * PACE, at.y + (v - half) * PACE)) { cost[m] = -1; continue; }
        cost[m] = next;
        from[m] = n;
        queue.push(m);
      }
    }
    if (best === start) return null;
    const way: number[] = [];
    for (let n = best; n !== start; n = from[n]!) way.push(n);
    // Head for the furthest part of that way that can be reached in a straight line.
    for (const n of way.slice(-8)) {
      const dx = ((n % SIDE) - half) * PACE, dy = (((n / SIDE) | 0) - half) * PACE;
      if (n === way.at(-1) || this.free(at, dx, dy)) return Math.atan2(dy, dx);
    }
    return null;
  }
}
