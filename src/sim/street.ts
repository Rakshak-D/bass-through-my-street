import { CELL, N, inside, makeFrame, metres, toCell, toLngLat, type Cell, type Frame, type LngLat } from './geo';
import { SPEAKER_HEIGHT, SOUND_SPEED, earHeight, relativeLevel, rooftopLoss, streetLoss } from './level';
import { SLEEP_LIMIT, inRoom, type SpeakerSize, type WindowState } from './loudness';
import { facades, nearestOpen, rasterise, type Building, type Scene } from './raster';
import { DT, wallMask, type WaveSolver } from './solver';

/** Long enough for bass to cross the square and rattle around the lanes. */
export const LISTEN_S = 1.5;

/** A source against a wall gives the waves less energy than one in the open: 2.2 dB, measured. */
const BY_THE_WALL = 1.66;

export interface Reading {
  speaker: Cell;
  /** dB relative to one metre from the speaker, one per building. */
  level: Float32Array;
  /** Seconds until the bass arrives, one per building. */
  arrival: Float32Array;
  /** A quick guess, not a wave run. */
  rough?: boolean;
  /** How long the wave run took, in milliseconds. */
  took?: number;
}

/** What it takes to stand a street up again without working it out twice. */
export interface Made { ids: Int32Array; heights: Float32Array; windows: Int32Array[]; mask: Uint8Array }

export interface Suggestion {
  reading: Reading;
  /** dB of bass taken away from the protected building. */
  quieter: number;
  moved: number;
  /** How far the bass must come down, in dB, before that home sleeps and nobody who was asleep is up. */
  down: number;
  /** How much louder the loudest home in the street gets, in dB. */
  louder: number;
}

/**
 * How far to turn the bass down once the speaker stands at its new place, so that the chosen home
 * can sleep and no home that was asleep before is awake now. Totals would hide the second part.
 */
export function turnDown(before: ArrayLike<number>, after: ArrayLike<number>, size: SpeakerSize, trim: number, protect: number, window: WindowState): number {
  const still = SLEEP_LIMIT - 0.1;
  let down = protect < 0 ? 0 : inRoom(after[protect]!, size, window) + trim - still;
  for (let i = 0; i < after.length; i++) {
    const now = inRoom(after[i]!, size, 'open') + trim;
    if (now >= SLEEP_LIMIT && inRoom(before[i]!, size, 'open') + trim < SLEEP_LIMIT) down = Math.max(down, now - still);
  }
  return Math.max(0, down);
}

/** The spot that costs the party the least bass, but never one that lands on a single neighbour instead. */
export function choose<T extends Pick<Suggestion, 'quieter' | 'down' | 'louder'>>(options: T[]): T | null {
  return options.filter((o) => o.louder <= 3).sort((a, b) => a.down - b.down || b.quieter - a.quieter)[0] ?? null;
}

export class Street {
  readonly frame: Frame;
  readonly scene: Scene;
  readonly centres: LngLat[];
  private middles: Cell[];
  private windows: Int32Array[];
  readonly mask: Uint8Array;
  private static openAir = 0;

  constructor(center: LngLat, buildings: Building[], made?: Made) {
    this.frame = makeFrame(center);
    this.scene = made ? { ids: made.ids, heights: made.heights, buildings } : rasterise(this.frame, buildings);
    this.windows = made?.windows ?? facades(this.scene);
    this.mask = made?.mask ?? wallMask(this.scene.ids);
    this.centres = buildings.map((b) => {
      const ring = b.rings[0]!;
      const n = Math.max(1, ring.length - 1);
      let x = 0, y = 0;
      for (let i = 0; i < n; i++) { x += ring[i]![0]; y += ring[i]![1]; }
      return [x / n, y / n];
    });
    this.middles = this.centres.map((c) => toCell(this.frame, c));
  }

  get made(): Made {
    return { ids: this.scene.ids, heights: this.scene.heights, windows: this.windows, mask: this.mask };
  }

  /** The closest place a speaker could really stand, or null outside the square. */
  stand(at: LngLat): Cell | null {
    const c = toCell(this.frame, at);
    return inside(c, 40) ? nearestOpen(this.scene, c.x, c.y) : null;
  }

  lngLat(c: Cell) {
    return toLngLat(this.frame, { x: c.x + 0.5, y: c.y + 0.5 });
  }

  outline(i: number) {
    return this.scene.buildings[i]!.rings.map((r) => r.map((q) => toCell(this.frame, q)));
  }

  buildingAt(at: LngLat): number | null {
    const c = toCell(this.frame, at);
    if (!inside(c)) return null;
    const id = this.scene.ids[Math.floor(c.y) * N + Math.floor(c.x)]!;
    return id ? id - 1 : null;
  }

  nearestBuilding(at: LngLat, within = 40): number | null {
    const hit = this.buildingAt(at);
    if (hit !== null) return hit;
    const c = toCell(this.frame, at);
    let best: number | null = null;
    let bestD = within / CELL;
    this.centres.forEach((p, i) => {
      const q = toCell(this.frame, p);
      const d = Math.hypot(q.x - c.x, q.y - c.y);
      if (d < bestD && this.windows[i]!.length) { bestD = d; best = i; }
    });
    return best;
  }

  /** Open-air energy times distance: what a street with no buildings would give. */
  private async calibrate(solver: WaveSolver, stop?: () => boolean) {
    if (Street.openAir) return Street.openAir;
    solver.setWalls(wallMask(new Int32Array(N * N)));
    solver.reset({ x: N / 2, y: N / 2 });
    await solver.advanceGently(Math.round(0.4 / DT), stop);
    const cells = Math.round(50 / CELL);
    Street.openAir = solver.read().energy[(N / 2) * N + N / 2 + cells]! * cells * CELL;
    return Street.openAir;
  }

  async listen(solver: WaveSolver, speaker: Cell, stop?: () => boolean): Promise<Reading> {
    const openAir = await this.calibrate(solver, stop);
    const { energy, arrival } = await this.run(solver, speaker, stop);
    const { ids, heights, buildings } = this.scene;
    const from = speaker.y * N + speaker.x;
    const level = new Float32Array(buildings.length);
    const first = new Float32Array(buildings.length);
    buildings.forEach((b, i) => {
      const cells = this.windows[i]!;
      let nearest = Infinity, nearCell = -1, at = Infinity;
      const loud: number[] = [];
      for (const c of cells) {
        const d = metres(speaker, { x: c % N, y: Math.floor(c / N) });
        if (d < nearest) { nearest = d; nearCell = c; }
        if (arrival[c]! > 0) at = Math.min(at, arrival[c]!);
        loud.push(c);
      }
      if (nearCell < 0) {
        const c = toCell(this.frame, this.centres[i]!);
        nearest = metres(speaker, c);
        nearCell = inside(c) ? Math.floor(c.y) * N + Math.floor(c.x) : -1;
      }
      const roof = nearCell < 0 ? 25 : rooftopLoss(heights, ids, from, nearCell, SPEAKER_HEIGHT, earHeight(b.height), i + 1);
      let street = 60, streetD = nearest;
      if (loud.length) {
        loud.sort((p, q) => energy[q]! - energy[p]!);
        const c = loud[Math.floor(loud.length * 0.25)]!;
        streetD = metres(speaker, { x: c % N, y: Math.floor(c / N) });
        street = streetLoss(energy[c]!, streetD, openAir);
      }
      // Two separate routes add up (ISO 9613-2, 7.4). In plain sight they are the same route, so it counts once.
      const along = relativeLevel(streetD, street, Infinity), over = relativeLevel(nearest, Infinity, roof);
      level[i] = roof > 0 ? 10 * Math.log10(10 ** (along / 10) + 10 ** (over / 10)) : Math.max(along, over);
      first[i] = Number.isFinite(at) ? at : nearest / SOUND_SPEED;
    });
    return { speaker, level, arrival: first };
  }

  /** A fast guess for slow phones while the speaker is moving, fitted to 12 full wave runs. */
  guess(at: Cell): Reading {
    const { ids, heights, buildings } = this.scene;
    const from = Math.round(at.y) * N + Math.round(at.x);
    const level = new Float32Array(buildings.length);
    const arrival = new Float32Array(buildings.length);
    buildings.forEach((b, i) => {
      const c = this.middles[i]!;
      const d = Math.max(2, metres(at, c) - 14);
      const to = inside(c) ? Math.floor(c.y) * N + Math.floor(c.x) : -1;
      const roof = to < 0 ? 18 : rooftopLoss(heights, ids, from, to, SPEAKER_HEIGHT, earHeight(b.height), i + 1, N, 7);
      level[i] = relativeLevel(d, Math.min(roof, d * 0.09 - 2), Infinity);
      arrival[i] = d / SOUND_SPEED;
    });
    return { speaker: { x: Math.round(at.x), y: Math.round(at.y) }, level, arrival, rough: true };
  }

  /** Can a speaker roll here? */
  clear(x: number, y: number, room = 2) {
    const cx = Math.round(x), cy = Math.round(y);
    for (let dy = -room; dy <= room; dy++)
      for (let dx = -room; dx <= room; dx++) if (this.scene.ids[(cy + dy) * N + cx + dx] !== 0) return false;
    return true;
  }

  /** The longest open view of the speaker, in metres: how far you can back away down the road. */
  view(from: Cell, most = 78): { x: number; y: number; far: number } {
    let best = { x: from.x, y: from.y, far: 0 };
    for (let a = 0; a < 72; a++) {
      const dx = Math.cos((a / 36) * Math.PI), dy = Math.sin((a / 36) * Math.PI);
      let far = 0;
      while (far < most && this.clear(from.x + (dx * (far + 2)) / CELL, from.y + (dy * (far + 2)) / CELL, 3)) far += 2;
      if (far > best.far) best = { x: from.x + (dx * far) / CELL, y: from.y + (dy * far) / CELL, far };
    }
    return best;
  }

  awake(reading: Reading, size: SpeakerSize, trim = 0) {
    let n = 0;
    for (const l of reading.level) if (inRoom(l, size, 'open') + trim >= SLEEP_LIMIT) n++;
    return n;
  }

  /**
   * Finds a kinder place to stand. One backwards run from the protected
   * building scores every spot at once, because bass travels the same both
   * ways. The best few are then run forwards, so the answer never just dumps
   * the noise on somebody else.
   */
  async kinderSpot(solver: WaveSolver, now: Reading, protect: number, size: SpeakerSize, onTry: (spot: Cell) => void = () => {}, reach = 45, stop?: () => boolean, trim = 0, tries = 12, pane: WindowState = 'open'): Promise<Suggestion | null> {
    const cells = this.windows[protect]!;
    if (!cells.length) return null;
    const openAir = await this.calibrate(solver, stop);
    let near = cells[0]!;
    let nearD = Infinity;
    for (const c of cells) {
      const d = metres(now.speaker, { x: c % N, y: Math.floor(c / N) });
      if (d < nearD) { nearD = d; near = c; }
    }
    const window = { x: near % N, y: Math.floor(near / N) };
    const { energy } = await this.run(solver, window, stop);
    const { ids, heights, buildings } = this.scene;
    const ear = earHeight(buildings[protect]!.height);
    const spots: { cell: Cell; level: number }[] = [];
    const span = Math.floor(reach / CELL);
    // Stay about as far from every wall as the speaker is now, or the noise only moves next door.
    let gap = 99;
    for (const w of this.windows) for (const c of w) gap = Math.min(gap, metres(now.speaker, { x: c % N, y: Math.floor(c / N) }));
    const room = Math.max(4, Math.min(14, Math.round((0.7 * gap) / CELL)));
    const loudest = now.level.reduce((a, b) => Math.max(a, b), -Infinity);
    for (let dy = -span; dy <= span; dy += 4) {
      for (let dx = -span; dx <= span; dx += 4) {
        const cell = { x: now.speaker.x + dx, y: now.speaker.y + dy };
        const i = cell.y * N + cell.x;
        if (Math.hypot(dx, dy) > span || !inside(cell, 40) || !this.roomToStand(cell, room)) continue;
        const d = metres(cell, window);
        const roof = rooftopLoss(heights, ids, i, near, SPEAKER_HEIGHT, ear, protect + 1);
        spots.push({ cell, level: relativeLevel(d, streetLoss(energy[i]! * BY_THE_WALL, d, openAir), roof) });
      }
    }
    spots.sort((a, b) => a.level - b.level);
    const spread: { cell: Cell; level: number }[] = [];
    for (const s of spots) {
      if (spread.every((c) => metres(c.cell, s.cell) > 6)) spread.push(s);
      if (spread.length === 70) break;
    }
    // A quick guess ranks them by what each would cost everybody, before any wave is run.
    const rough = this.guess(now.speaker), top = (l: Float32Array) => l.reduce((a, b) => Math.max(a, b), -Infinity);
    const roughTop = top(rough.level);
    const shortlist = spread.map(({ cell, level }) => {
      const g = this.guess(cell);
      const others = turnDown(rough.level, g.level, size, trim, -1, 'open');
      return { cell, over: top(g.level) - roughTop, cost: Math.max(others, inRoom(level, size, pane) + trim - SLEEP_LIMIT) + level * 0.02 };
    }).filter((s) => s.over <= 4).sort((a, b) => a.cost - b.cost).slice(0, tries).map((s) => s.cell);
    // Moving has to be worth it: better than leaving it there and only turning it down.
    const stay = turnDown(now.level, now.level, size, trim, protect, pane);
    const options: Suggestion[] = [];
    const began = performance.now();
    for (const [tried, cell] of shortlist.entries()) {
      // The list is best first, so a slow phone can stop early with a good answer.
      const spent = performance.now() - began;
      if (tried >= 3 && (spent > 5000 || (spent > 2500 && choose(options)))) break;
      onTry(cell);
      const reading = await this.listen(solver, cell, stop);
      const quieter = now.level[protect]! - reading.level[protect]!;
      const down = turnDown(now.level, reading.level, size, trim, protect, pane);
      if (quieter >= 2 && down < stay - 1)
        options.push({ reading, quieter, moved: metres(cell, now.speaker), down, louder: top(reading.level) - loudest });
      // Everybody sleeps without losing any bass: no need to look further.
      if (choose(options)?.down === 0) break;
    }
    return choose(options);
  }

  /** At least six clear metres, so it is a street and not a gap between two houses. */
  private roomToStand({ x, y }: Cell, room: number) {
    for (let dy = -room; dy <= room; dy++)
      for (let dx = -room; dx <= room; dx++) if (this.scene.ids[(y + dy) * N + x + dx]) return false;
    return true;
  }

  private async run(solver: WaveSolver, source: Cell, stop?: () => boolean) {
    solver.setWalls(this.mask);
    solver.reset(source);
    await solver.advanceGently(Math.round(LISTEN_S / DT), stop);
    return solver.read();
  }
}
