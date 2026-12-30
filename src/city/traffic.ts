import type { LngLat } from '../sim/geo';
import type { Road } from '../data/tiles';
import { hash } from './mesh';
import type { Kind } from './solids';

interface Path { x: Float32Array; y: Float32Array; at: Float32Array; long: number; width: number; main: boolean }
interface Ride { path: number; dir: 1 | -1; u: number; speed: number; cruise: number; kind: Kind; seed: number; yaw: number; shift: number; size: number; leaving: boolean; x: number; y: number }
export interface Parked { x: number; y: number; yaw: number; kind: Kind; seed: number }
type Put = (kind: Kind, x: number, y: number, z: number, yaw: number, size: number, seed: number, lamps: number, beam: number) => void;

/** Countries that keep left, as rough boxes: west, south, east, north. */
const LEFT = [[60, 5, 97.4, 36], [-11, 49.8, 1.9, 61], [128, 30, 146, 46], [95, -48, 180, 7], [97.4, 5, 105.7, 20.5], [11, -35, 42, -9], [29, -12, 42, 5], [113.8, 22.1, 114.5, 22.6]];
const FAR = 330;
const turnTo = (from: number, to: number, k: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k;

/** Cars, autos, buses and scooters on the real roads. They turn at real junctions and swerve round the speaker. */
export class Traffic {
  /** Nobody moves for people who asked for stillness. */
  still = false;
  private paths: Path[] = [];
  /** Every road corner, by the two metre square it stands in: that is where a driver can change roads. */
  private corners = new Map<number, { path: number; i: number }[]>();
  private rides: Ride[] = [];
  parked: Parked[] = [];
  private side = 1;
  private dice = 1;

  private roll() { return hash((this.dice = (this.dice + 1) % 9973) + 0.37); }
  private key = (x: number, y: number) => (Math.round(x / 2) + 1024) * 4096 + Math.round(y / 2) + 1024;

  lay(roads: Road[], center: LngLat, place: (p: LngLat) => { x: number; y: number }, open: (x: number, y: number) => boolean, many: number, moved?: { x: number; y: number }) {
    const riding = moved ? this.rides : [], standing = moved ? this.parked : [];
    this.side = LEFT.some(([w, s, e, n]) => center[0] > w! && center[0] < e! && center[1] > s! && center[1] < n!) ? 1 : -1;
    this.paths = [];
    this.corners.clear();
    this.parked = [];
    this.dice = 1;
    for (const { kind, width, line } of roads) {
      if (kind === 'rail' || width < 7) continue;
      const pts = line.map(place).filter((p, i, a) => !i || Math.hypot(p.x - a[i - 1]!.x, p.y - a[i - 1]!.y) > 0.4);
      if (pts.length < 2 || pts.every((p) => Math.hypot(p.x, p.y) > FAR + 80)) continue;
      const at = new Float32Array(pts.length);
      for (let i = 1; i < pts.length; i++) at[i] = at[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
      const path = this.paths.length;
      this.paths.push({ x: Float32Array.from(pts, (p) => p.x), y: Float32Array.from(pts, (p) => p.y), at, long: at[pts.length - 1]!, width, main: kind === 'main' });
      pts.forEach((p, i) => { const k = this.key(p.x, p.y); const here = this.corners.get(k); if (here) here.push({ path, i }); else this.corners.set(k, [{ path, i }]); });
    }
    if (moved) for (const q of standing) {
      const x = q.x - moved.x, y = q.y - moved.y;
      if (Math.hypot(x, y) < 280 && open(x, y)) this.parked.push({ ...q, x, y });
    }
    // Parked along the kerb, never inside a house or across a corner.
    for (let n = 0; n < many * 6 && this.parked.length < many; n++) {
      const p = this.pick();
      if (!p || p.path.main || p.path.long < 30) continue;
      const u = 10 + this.roll() * (p.path.long - 20), s = this.sample(p.path, u), right = this.roll() < 0.5 ? 1 : -1, off = p.path.width / 2 - 0.7;
      const x = s.x - Math.sin(s.yaw) * off * right, y = s.y + Math.cos(s.yaw) * off * right;
      if (Math.hypot(x, y) > 260 || !open(x, y) || this.parked.some((q) => Math.hypot(q.x - x, q.y - y) < 6)) continue;
      const r = this.roll();
      this.parked.push({ x, y, yaw: s.yaw + (right > 0 ? Math.PI : 0), kind: r < 0.62 ? 'car' : r < 0.8 ? 'auto' : 'scooter', seed: this.roll() });
    }
    this.rides = [];
    // Whoever was already driving here drives on, on the same road as before.
    if (moved) for (const r of riding) {
      const x = r.x - moved.x, y = r.y - moved.y, on = Math.hypot(x, y) < FAR ? this.nearest(x, y, r.yaw) : null;
      if (on) this.rides.push({ ...r, ...on, x, y });
    }
    for (let i = this.rides.length; i < many; i++) { const r = this.spawn(); if (r) { r.size = 1; this.rides.push(r); } }
  }

  /** The road under this spot that runs the way the driver is facing. */
  private nearest(x: number, y: number, yaw: number): { path: number; u: number; dir: 1 | -1 } | null {
    let best: { path: number; u: number; dir: 1 | -1 } | null = null, bestD = 9;
    this.paths.forEach((p, path) => {
      for (let i = 0; i + 1 < p.x.length; i++) {
        const dx = p.x[i + 1]! - p.x[i]!, dy = p.y[i + 1]! - p.y[i]!, long = p.at[i + 1]! - p.at[i]! || 1;
        const t = Math.min(1, Math.max(0, ((x - p.x[i]!) * dx + (y - p.y[i]!) * dy) / (long * long)));
        const along = (dx * Math.cos(yaw) + dy * Math.sin(yaw)) / long;
        // Crossing the wrong road is worse than being a few metres off the right one.
        const d = Math.hypot(p.x[i]! + dx * t - x, p.y[i]! + dy * t - y) + (1 - Math.abs(along)) * 8;
        if (d < bestD) { bestD = d; best = { path, u: p.at[i]! + long * t, dir: along < 0 ? -1 : 1 }; }
      }
    });
    return best;
  }

  /** A road, busier ones first. */
  private pick() {
    for (let t = 0; t < 12; t++) {
      const i = Math.floor(this.roll() * this.paths.length), path = this.paths[i];
      if (path && this.roll() < Math.min(1, path.long / 160) * (path.main ? 1 : 0.4)) return { i, path };
    }
    return null;
  }

  private spawn(): Ride | null {
    for (let t = 0; t < 8; t++) {
      const p = this.pick();
      if (!p) return null;
      const u = this.roll() * p.path.long, s = this.sample(p.path, u);
      if (Math.hypot(s.x, s.y) > FAR) continue;
      const dir = this.roll() < 0.5 ? 1 : -1, r = this.roll();
      const kind: Kind = p.path.main ? (r < 0.46 ? 'car' : r < 0.7 ? 'auto' : r < 0.92 ? 'scooter' : 'bus') : r < 0.34 ? 'car' : r < 0.62 ? 'auto' : 'scooter';
      const cruise = (p.path.main ? 8.5 : 5) * (0.85 + this.roll() * 0.4) * (kind === 'bus' ? 0.8 : 1);
      return { path: p.i, dir, u, speed: cruise, cruise, kind, seed: this.roll(), yaw: s.yaw + (dir < 0 ? Math.PI : 0), shift: 0, size: 0, leaving: false, x: s.x, y: s.y };
    }
    return null;
  }

  private spot = { x: 0, y: 0, yaw: 0 };
  private sample(p: Path, u: number) {
    let a = 0, b = p.at.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (p.at[m]! <= u) a = m; else b = m; }
    const t = (u - p.at[a]!) / (p.at[b]! - p.at[a]! || 1), dx = p.x[b]! - p.x[a]!, dy = p.y[b]! - p.y[a]!;
    this.spot.x = p.x[a]! + dx * t;
    this.spot.y = p.y[a]! + dy * t;
    this.spot.yaw = Math.atan2(dy, dx);
    return this.spot;
  }

  /** At the end of a road: take another that starts or passes here. */
  private turn(r: Ride) {
    const p = this.paths[r.path]!, end = r.dir > 0 ? p.x.length - 1 : 0, x = p.x[end]!, y = p.y[end]!;
    const ways: { path: number; u: number; dir: 1 | -1 }[] = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of this.corners.get(this.key(x + i * 2, y + j * 2)) ?? []) {
      if (c.path === r.path) continue;
      const q = this.paths[c.path]!, u = q.at[c.i]!;
      if (q.long - u > 12) ways.push({ path: c.path, u, dir: 1 });
      if (u > 12) ways.push({ path: c.path, u, dir: -1 });
    }
    const way = ways[Math.floor(this.roll() * ways.length)];
    if (!way) return false;
    Object.assign(r, way);
    return true;
  }

  /** Moves everybody on and hands each one over to be drawn. `shake(d)` is how hard the bass hits at a distance. */
  drive(dt: number, clock: number, speaker: { x: number; y: number } | null, shake: (far: number) => number, alarm: number, put: Put) {
    if (this.still) dt = 0;
    for (const r of this.rides) {
      const p = this.paths[r.path]!;
      let want = r.cruise, swerve = 0;
      const fx = Math.cos(r.yaw), fy = Math.sin(r.yaw);
      for (const o of this.rides) {
        if (o === r) continue;
        const dx = o.x - r.x, dy = o.y - r.y, ahead = dx * fx + dy * fy;
        if (ahead > 0 && ahead < 11 && Math.abs(dy * fx - dx * fy) < 1.5 && Math.cos(o.yaw - r.yaw) > 0.3) want = Math.min(want, Math.max(0, (ahead - 5.5) * 1.6));
      }
      let flash = 0;
      if (speaker) {
        const dx = speaker.x - r.x, dy = speaker.y - r.y, ahead = dx * fx + dy * fy, across = dy * fx - dx * fy;
        if (ahead > -5 && ahead < 20 && Math.abs(across) < 4.2) {
          // Somebody has put a loudspeaker in the road. Round it, slowly, flashing.
          swerve = across > 0 ? -3 : 3;
          want = Math.min(want, 3.2);
          flash = Math.sin(clock * 22) > 0 ? 1 : 0;
        }
      }
      r.speed += (want - r.speed) * Math.min(1, dt * (want < r.speed ? 5 : 1.4));
      r.u += r.dir * r.speed * dt;
      if ((r.u <= 0 || r.u >= p.long) && !this.turn(r)) { r.leaving = true; r.u = Math.min(p.long, Math.max(0, r.u)); }
      if (Math.hypot(r.x, r.y) > FAR + 30) r.leaving = true;
      r.size = Math.min(1, Math.max(0, r.size + dt * (r.leaving ? -2.5 : 1.6)));
      if (r.leaving && r.size <= 0) { const next = this.spawn(); if (next) Object.assign(r, next); }
      const now = this.paths[r.path]!, s = this.sample(now, r.u), yaw = s.yaw + (r.dir < 0 ? Math.PI : 0);
      r.shift += (swerve - r.shift) * Math.min(1, dt * 3);
      const off = this.side * now.width * 0.23 + r.shift, k = dt ? Math.min(1, dt * 7) : 1;
      const tx = s.x - Math.sin(yaw) * off, ty = s.y + Math.cos(yaw) * off;
      // Corners are cut the way real drivers cut them.
      const jump = Math.hypot(tx - r.x, ty - r.y) > 14;
      r.x = jump ? tx : r.x + (tx - r.x) * k;
      r.y = jump ? ty : r.y + (ty - r.y) * k;
      r.yaw = jump ? yaw : turnTo(r.yaw, yaw + (swerve ? Math.atan2(swerve - r.shift, 9) : 0), k);
      put(r.kind, r.x, r.y, 0, r.yaw, r.size, r.seed, flash, 1);
    }
    for (const q of this.parked) {
      const far = speaker ? Math.hypot(q.x - speaker.x, q.y - speaker.y) : 999;
      // Close to a wedding stack, every parked car joins in.
      const ringing = far < alarm && Math.sin(clock * 11 + q.seed * 9) > 0 ? 1 : 0;
      put(q.kind, q.x, q.y, shake(far) * 0.5, q.yaw, 1, q.seed, ringing, 0);
    }
  }
}
