/** Small solid things: traffic and the speaker. One mesh per kind, drawn once per frame however many there are. */
export const KINDS = ['speaker', 'stack', 'car', 'auto', 'bus', 'scooter'] as const;
export type Kind = (typeof KINDS)[number];
export const SOLID_STRIDE = 7;
/** x y z yaw | width, height, seed, roll | lamps, cone, alpha, kind of light */
export const INSTANCE = 12;

const P = { body: 0, glass: 1, dark: 2, head: 3, tail: 4, blink: 5, wood: 6, front: 7, cone: 8, dust: 9, green: 10, yellow: 11, blue: 12, cabin: 13, skin: 14 } as const;
type Box = [x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, part: number, taper?: [number, number, number]];

/** `taper` pulls the top in: at the back, at the front, and at both sides. */
function box(out: number[], [x0, x1, y0, y1, z0, z1, part, taper = [0, 0, 0]]: Box) {
  const [tb, tf, ts] = taper;
  const c = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0 + tb, y0 + ts, z1], [x1 - tf, y0 + ts, z1], [x1 - tf, y1 - ts, z1], [x0 + tb, y1 - ts, z1]] as const;
  for (const [a, b, d, e] of [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]] as const) {
    const p = c[a]!, q = c[b]!, r = c[d]!, s = c[e]!;
    const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [s[0] - p[0], s[1] - p[1], s[2] - p[2]];
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const k = Math.hypot(...n) || 1;
    for (const w of [p, q, r, p, r, s]) out.push(...w, n[0]! / k, n[1]! / k, n[2]! / k, part);
  }
}
/** A round cone face standing on the front (+x) or back of a box. */
function disc(out: number[], x: number, y: number, z: number, r: number, part: number, dir: number, dent = 0) {
  const n = 18;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
    out.push(x - dent * dir, y, z, dir, 0, 0, part);
    for (const t of [a, b]) out.push(x, y + Math.cos(t) * r, z + Math.sin(t) * r, dir, Math.cos(t) * dent * 3, Math.sin(t) * dent * 3, part);
  }
}
const wheels = (xs: number[], y: number, r: number): Box[] => xs.flatMap((x) => [-1, 1].map((s): Box => [x - r, x + r, s * y - 0.13, s * y + 0.13, 0, r * 2, P.dark, [r * 0.45, r * 0.45, 0]]));
const lamps = (x: number, back: number, y: number, z: number): Box[] => [-1, 1].flatMap((s): Box[] => [
  [x, x + 0.06, s * y - 0.2, s * y + 0.2, z, z + 0.2, P.head], [back - 0.06, back, s * y - 0.2, s * y + 0.2, z + 0.05, z + 0.25, P.tail],
  [x - 0.1, x + 0.05, s * (y + 0.27) - 0.07, s * (y + 0.27) + 0.07, z, z + 0.18, P.blink], [back - 0.05, back + 0.1, s * (y + 0.27) - 0.07, s * (y + 0.27) + 0.07, z, z + 0.18, P.blink],
]);

/** One loudspeaker, `h` tall, standing at `y`, `z`. */
function cabinet(out: number[], y: number, z: number, w: number, h: number) {
  const d = w * 0.42, foot = z ? 0 : 0.08, slab = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, part: number) => {
    box(out, [x0, x1, y0, y1, z0, z1, part]);
    // An underside, which other boxes go without: a speaker that stands on its head shows it.
    box(out, [x0, x1, y0, y1, z0, z0 + 0.004, part]);
  };
  // Four feet to stand on. In the air they are what tells from above that it is upside down.
  if (foot) for (const a of [-1, 1]) for (const b of [-1, 1]) slab(a * d * 0.62 - 0.07, a * d * 0.62 + 0.07, y + b * w * 0.32 - 0.07, y + b * w * 0.32 + 0.07, z, z + foot, P.dark);
  z += foot; h -= foot;
  slab(-d, d, y - w / 2, y + w / 2, z, z + h, P.wood);
  for (const dir of [1, -1]) {
    const x = dir * d;
    box(out, [Math.min(x, x + dir * 0.012), Math.max(x, x + dir * 0.012), y - w * 0.44, y + w * 0.44, z + h * 0.04, z + h * 0.96, P.front]);
    disc(out, x + dir * 0.02, y, z + h * 0.34, w * 0.36, P.cone, dir, w * 0.1);
    disc(out, x + dir * 0.03, y, z + h * 0.34, w * 0.15, P.dust, dir, -w * 0.05);
    disc(out, x + dir * 0.02, y, z + h * 0.77, w * 0.2, P.cone, dir, w * 0.05);
    disc(out, x + dir * 0.03, y, z + h * 0.77, w * 0.08, P.yellow, dir, -w * 0.02);
  }
}

const BUILD: Record<Kind, (out: number[]) => void> = {
  // The speakers are one unit tall and sized on screen, or nobody would find them from above.
  speaker: (o) => cabinet(o, 0, 0, 0.66, 1),
  stack: (o) => { for (const y of [-0.34, 0.34]) for (const z of [0, 0.59]) cabinet(o, y, z, 0.62, 0.57); },
  car: (o) => ([
    [-2.05, 2.05, -0.86, 0.86, 0.3, 0.86, P.body, [0.06, 0.14, 0.05]], [-1.5, 1.0, -0.8, 0.8, 0.86, 1.4, P.glass, [0.4, 0.62, 0.14]], [-1.1, 0.38, -0.66, 0.66, 1.4, 1.46, P.body],
    ...wheels([-1.28, 1.28], 0.8, 0.31), ...lamps(2.0, -2.03, 0.52, 0.54),
  ] as Box[]).forEach((b) => box(o, b)),
  auto: (o) => ([
    [-1.3, 0.95, -0.64, 0.64, 0.32, 0.86, P.green, [0, 0.1, 0.02]], [0.85, 1.35, -0.3, 0.3, 0.34, 0.95, P.green, [0, 0.3, 0.06]], [-1.22, 0.86, -0.6, 0.6, 0.86, 1.34, P.cabin, [0, 0.34, 0]],
    [-1.34, 0.66, -0.66, 0.66, 1.34, 1.74, P.yellow, [0.16, 0.2, 0.14]], ...wheels([-0.86], 0.6, 0.24), [0.95, 1.4, -0.07, 0.07, 0, 0.46, P.dark, [0.1, 0.1, 0]],
    [1.3, 1.37, -0.13, 0.13, 0.62, 0.86, P.head], [-1.36, -1.3, -0.55, -0.35, 0.6, 0.76, P.tail], [-1.36, -1.3, 0.35, 0.55, 0.6, 0.76, P.tail],
  ] as Box[]).forEach((b) => box(o, b)),
  bus: (o) => ([
    [-4.8, 4.8, -1.22, 1.22, 0.42, 1.35, P.blue], [-4.76, 4.76, -1.2, 1.2, 1.35, 2.25, P.cabin], [-4.8, 4.8, -1.22, 1.22, 2.25, 2.8, P.blue, [0.15, 0.15, 0.15]],
    ...wheels([-2.9, 3.1], 1.12, 0.46), ...lamps(4.8, -4.8, 0.8, 0.62),
  ] as Box[]).forEach((b) => box(o, b)),
  scooter: (o) => ([
    [-0.85, 0.8, -0.16, 0.16, 0.26, 0.66, P.body, [0.1, 0.3, 0.04]], [0.5, 0.72, -0.14, 0.14, 0.5, 1.0, P.body], [-0.95, -0.45, -0.06, 0.06, 0, 0.5, P.dark, [0.1, 0.1, 0]], [0.5, 1.0, -0.06, 0.06, 0, 0.5, P.dark, [0.1, 0.1, 0]],
    [-0.4, 0.1, -0.24, 0.24, 0.66, 1.3, P.skin, [0.05, 0.12, 0.03]], [-0.3, 0.06, -0.16, 0.16, 1.32, 1.66, P.yellow, [0.05, 0.05, 0.04]], [0.7, 0.76, -0.1, 0.1, 0.78, 0.96, P.head], [-0.9, -0.84, -0.09, 0.09, 0.55, 0.66, P.tail],
  ] as Box[]).forEach((b) => box(o, b)),
};

/** Every kind in one buffer, with where each begins. */
export function solidMesh() {
  const out: number[] = [];
  const parts = KINDS.map((k) => { const from = out.length / SOLID_STRIDE; BUILD[k](out); return { from, count: out.length / SOLID_STRIDE - from }; });
  return { vertices: new Float32Array(out), parts };
}

/** How long the rear box takes to turn over, and how long it stands still first, in seconds. */
const TURN_S = 0.55, REST_S = 0.2;
/** The rear box of a pair plays upside down, so it stands on its head. It turns over once, as soon as it has landed. */
export class Headstand {
  private turn = 0;
  private rest = 0;
  private x = NaN;
  private y = NaN;
  /** How far it has turned, 0 to 1. Without a box it is back on its feet for the next pair. */
  step(box: { x: number; y: number; lift: number } | null, dt: number, still: boolean): number {
    if (!box) { this.x = NaN; return (this.turn = this.rest = 0); }
    this.rest = box.lift < 1 && Math.hypot(box.x - this.x, box.y - this.y) < 0.05 ? this.rest + dt : 0;
    [this.x, this.y] = [box.x, box.y];
    if (still) this.turn = 1;
    else if (this.turn || this.rest > REST_S) this.turn = Math.min(1, this.turn + dt / TURN_S);
    return this.turn * this.turn * (3 - 2 * this.turn);
  }
}
/** Rolls a box this tall about its own middle and not about its foot. Halfway over it is up in the air, so no corner goes through the road. */
export function headOver(turn: number, high: number, yaw: number) {
  const roll = turn * Math.PI, side = (Math.sin(roll) * high) / 2;
  return { roll, x: -Math.sin(yaw) * side, y: Math.cos(yaw) * side, z: ((1 - Math.cos(roll)) * high) / 2 + side * 0.5 };
}
