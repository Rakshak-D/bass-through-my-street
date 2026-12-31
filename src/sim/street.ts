import { CELL, N, inside, makeFrame, metres, toCell, toLngLat, type Cell, type Frame, type LngLat } from './geo';
import { SPEAKER_HEIGHT, SOUND_SPEED, bothRoutes, earHeight, relativeLevel, rooftopLoss, streetLoss } from './level';
import { SLEEP_LIMIT, inRoom, type SpeakerSize, type WindowState } from './loudness';
import { facades, nearestOpen, rasterise, shapes, type Building, type Scene } from './raster';
import { directivityDb, towards, turned, type Heading } from './rig';
import { DT, Unsupported, wallMask, type WaveSolver } from './solver';

/** Long enough for bass to cross the square and rattle around the lanes. */
export const LISTEN_S = 1.5;

/** A source against a wall gives the waves less energy than one in the open: 2.6 dB on average over six real homes (2.2 to 3.3). Only the shortlist uses it. */
const BY_THE_WALL = 1.82;

/** Where people dance: a circle, in cells. */
export interface Floor { x: number; y: number; r: number }
/** Ten metres in front of the speaker, five metres each way: room for about fifty people. */
const AHEAD_M = 10;
export const FLOOR_R = 5 / CELL;
/** Nobody dances closer to the speaker than this, in metres. */
export const FLOOR_LEAST = 4;
/** The ground is remembered in squares this many cells wide. Close to the speaker bass changes fast, and wider ones read some dance floors 1 to 3 dB wrong. */
export const COARSE = 2, WIDE = N / COARSE;

export interface Reading {
  speaker: Cell;
  /** Which way a pair of subwoofers faces, or null for speakers that play in every direction. */
  heading: Heading;
  /** How loud the open ground is, as power against one metre from the speaker. */
  ground?: Float32Array;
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

/** A better way to run the same party. */
export interface Plan {
  reading: Reading;
  /** Where people dance afterwards: the same place, unless the whole party had to move. */
  floor: Floor;
  /** Extra drive the speakers need, in dB, so the dance floor is as loud on average as before. */
  lift: number;
  /** What the dance floor gives up after that, in dB, so nobody new wakes and the chosen home sleeps. */
  down: number;
  /** How far the speakers move, in metres. */
  moved: number;
  /** Did the dancers have to move too? */
  shifted: boolean;
  awake: number;
}
/** What is being asked for: one home by its number, or -1 for the whole street. */
export interface Ask { protect: number; size: SpeakerSize; trim: number; pane: WindowState; floor: Floor;
  /** Extra drive the amplifier is already giving. */ drive?: number;
  /** What the chosen home has to come under, in dB. Left out, it is the line at 60. */ goal?: number }

/** The loudest building after a plan may be at most this much louder than the loudest one before, in dB. They can be two different buildings, so a single one that is already awake may gain more. The card says so. */
export const LOUDER = 3;
/** The quick estimate is a decibel or so off, so the shortlist leaves that much room. The wave runs then hold the loudest building to LOUDER. */
const ROUGH_ROOM = 1;
/** Asking an amplifier for more than this is not a plan. */
const MOST_LIFT = 4;
/** Long enough for the waves to reach every home that could wake, and eight times cheaper than a full run. */
const SCREEN_S = 0.6;

/**
 * How far to turn the bass down once the speaker stands at its new place, so that the chosen home
 * can sleep and no home that was asleep before is awake now. Totals would hide the second part.
 */
export function turnDown(before: ArrayLike<number>, after: ArrayLike<number>, size: SpeakerSize, trim: number, protect: number, window: WindowState, goal = SLEEP_LIMIT): number {
  const still = SLEEP_LIMIT - 0.1;
  let down = protect < 0 ? 0 : inRoom(after[protect]!, size, window) + trim - (goal - 0.1);
  for (let i = 0; i < after.length; i++) {
    const now = inRoom(after[i]!, size, 'open') + trim;
    if (now >= SLEEP_LIMIT && inRoom(before[i]!, size, 'open') + trim < SLEEP_LIMIT) down = Math.max(down, now - still);
  }
  return Math.max(0, down);
}

/** What a setup does to everybody once its dance floor is just as loud on average as before. `rise` is the most that anybody who stays awake gets louder. */
export function judge(before: Reading, was: number, after: Reading, is: number, ask: Ask) {
  const lift = was - is, level = after.level.map((l) => l + lift);
  const down = turnDown(before.level, level, ask.size, ask.trim, ask.protect, ask.pane, ask.goal);
  let awake = 0, top = -Infinity, topWas = -Infinity, rise = 0;
  level.forEach((l, i) => { if (inRoom(l, ask.size, 'open') + ask.trim - down >= SLEEP_LIMIT) { awake++; rise = Math.max(rise, l - down - before.level[i]!); } top = Math.max(top, l); topWas = Math.max(topWas, before.level[i]!); });
  return { lift, down, awake, rise, louder: top - down - topWas, drive: lift + (ask.drive ?? 0) };
}
type Verdict = ReturnType<typeof judge>;
/** From this many dB on, somebody who stays awake counts as worse off. */
export const WORSE = 1;
/** The best of a sorted few. Where others wake as many and cost the party no more, it is the one that is easiest on whoever stays awake. */
export const kindest = <T extends { rise: number; plan: Pick<Plan, 'awake' | 'down'> }>(list: T[]): T | undefined =>
  list.reduce<T | undefined>((a, b) => (!a || (a.rise >= WORSE && b.rise < a.rise && b.plan.awake === a.plan.awake && b.plan.down <= a.plan.down + 0.05) ? b : a), undefined);
/** Is it allowed at all? */
const fair = (v: Verdict, spare = 0) => v.drive <= MOST_LIFT + spare && v.louder <= LOUDER + spare;
/**
 * Lower is better. For one home: how much bass the party gives up, then how many are awake.
 * For the whole street: how many are awake, where each decibel taken from the party counts like 8% of them.
 */
export const price = (v: Pick<Verdict, 'down' | 'awake'>, were: number, protect: number, moved = 0) =>
  protect >= 0 ? v.down + (v.awake / Math.max(1, were)) * 0.5 + moved * 0.01 : v.awake + v.down * 0.08 * were + moved * 0.01;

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

  /** The cell a link means. A link holds the middle of its cell, and `stand` would round that up to the next one. */
  linked(at: LngLat): Cell | null {
    const c = toCell(this.frame, at);
    return inside(c, 40) ? nearestOpen(this.scene, Math.floor(c.x), Math.floor(c.y)) : null;
  }

  /** The home a link means: the one with its middle right there. A few middles lie inside the building next door. */
  linkedHome(at: LngLat): number | null {
    const c = toCell(this.frame, at), i = this.middles.findIndex((m) => metres(m, c) < 0.03);
    return i < 0 ? this.nearestBuilding(at) : i;
  }

  lngLat(c: Cell) {
    return toLngLat(this.frame, { x: c.x + 0.5, y: c.y + 0.5 });
  }

  outline(i: number) {
    return shapes(this.scene.buildings[i]!).flat().map((r) => r.map((q) => toCell(this.frame, q)));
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
    const open = solver.read().energy[(N / 2) * N + N / 2 + cells]! * cells * CELL;
    // A graphics card that gave up answers with nothing. Remembering that would spoil every later answer.
    if (!(open > 0)) throw new Unsupported('The graphics card stopped responding.');
    return (Street.openAir = open);
  }

  async listen(solver: WaveSolver, speaker: Cell, stop?: () => boolean, heading: Heading = null, seconds = LISTEN_S): Promise<Reading> {
    const openAir = await this.calibrate(solver, stop);
    const { energy, arrival } = await this.run(solver, speaker, stop, heading, seconds);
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
      const along = relativeLevel(streetD, street), over = relativeLevel(nearest, roof) + (nearCell < 0 ? 0 : directivityDb(speaker, { x: nearCell % N, y: Math.floor(nearCell / N) }, heading));
      level[i] = bothRoutes(along, over, roof === 0);
      first[i] = Number.isFinite(at) ? at : nearest / SOUND_SPEED;
    });
    return { speaker, heading, level, arrival: first, ground: this.pave(speaker, energy, openAir) };
  }

  /** Loudness of the open ground, small enough to keep, so a dance floor can be moved about without running the waves again. */
  private pave(speaker: Cell, energy: Float32Array, openAir: number) {
    const ground = new Float32Array(WIDE * WIDE), { ids } = this.scene;
    for (let gy = 0; gy < WIDE; gy++) for (let gx = 0; gx < WIDE; gx++) {
      let sum = 0, n = 0;
      for (let y = gy * COARSE; y < (gy + 1) * COARSE; y++) for (let x = gx * COARSE; x < (gx + 1) * COARSE; x++)
        if (!ids[y * N + x]) { sum += energy[y * N + x]! / (openAir * Math.max(1, metres(speaker, { x, y }))); n++; }
      ground[gy * WIDE + gx] = n ? sum / n : -1;
    }
    return ground;
  }

  /** How loud it is where people dance, in dB against one metre from the speaker. */
  floorLevel(r: Reading, floor: Floor): number {
    let sum = 0, n = 0;
    const from = (c: number) => Math.max(0, Math.floor(c - floor.r)), to = (c: number) => Math.min(N - 1, Math.floor(c + floor.r));
    // Every open cell with its middle inside the circle counts once, so the average is over the circle that is drawn.
    for (let y = from(floor.y); y <= to(floor.y); y++) for (let x = from(floor.x); x <= to(floor.x); x++) {
      if (this.scene.ids[y * N + x] || Math.hypot(x + 0.5 - floor.x, y + 0.5 - floor.y) > floor.r) continue;
      // A quick guess has no wave run behind it: distance and direction only.
      sum += r.ground ? r.ground[Math.floor(y / COARSE) * WIDE + Math.floor(x / COARSE)]! : 10 ** ((directivityDb(r.speaker, { x, y }, r.heading) - 20 * Math.log10(Math.max(1, metres(r.speaker, { x, y })))) / 10);
      n++;
    }
    return n ? 10 * Math.log10(Math.max(sum / n, 1e-12)) : -120;
  }

  /**
   * Where people would dance in front of a speaker that stands here: down the longest open stretch of road.
   * A narrow lane has no wide stretch, so there a narrower one will do. In a yard with less than ten metres
   * they dance at its far end, and if even that is on top of the speaker, on the nearest open ground outside.
   */
  floorFor(speaker: Cell): Floor {
    let v = this.view(speaker);
    for (const room of [2, 1]) if (v.far < AHEAD_M) { const slim = this.view(speaker, 78, room); if (slim.far > v.far) v = slim; }
    const d = Math.hypot(v.x - speaker.x, v.y - speaker.y) || 1, ahead = Math.min(AHEAD_M, v.far) / CELL;
    if (v.far < FLOOR_LEAST) for (let m = FLOOR_LEAST + 1; m < 40; m++) for (let a = 0; a < 72; a++) {
      const c = { x: speaker.x + (Math.cos((a / 36) * Math.PI) * m) / CELL, y: speaker.y + (Math.sin((a / 36) * Math.PI) * m) / CELL };
      if (inside(c, 45) && this.clear(c.x, c.y)) return { ...c, r: FLOOR_R };
    }
    return { x: speaker.x + ((v.x - speaker.x) / d) * ahead, y: speaker.y + ((v.y - speaker.y) / d) * ahead, r: FLOOR_R };
  }

  /** A fast guess for slow phones while the speaker is moving, fitted to 12 full wave runs. */
  guess(at: Cell, heading: Heading = null): Reading {
    const { ids, heights, buildings } = this.scene;
    const from = Math.round(at.y) * N + Math.round(at.x);
    const level = new Float32Array(buildings.length);
    const arrival = new Float32Array(buildings.length);
    buildings.forEach((b, i) => {
      const c = this.middles[i]!;
      const d = Math.max(2, metres(at, c) - 14);
      const to = inside(c) ? Math.floor(c.y) * N + Math.floor(c.x) : -1;
      const roof = to < 0 ? 18 : rooftopLoss(heights, ids, from, to, SPEAKER_HEIGHT, earHeight(b.height), i + 1, N, 7);
      level[i] = relativeLevel(d, Math.min(roof, d * 0.09 - 2)) + directivityDb(at, c, heading);
      arrival[i] = d / SOUND_SPEED;
    });
    return { speaker: { x: Math.round(at.x), y: Math.round(at.y) }, heading, level, arrival, rough: true };
  }

  /** Can a speaker roll here? */
  clear(x: number, y: number, room = 2) {
    const cx = Math.round(x), cy = Math.round(y);
    for (let dy = -room; dy <= room; dy++)
      for (let dx = -room; dx <= room; dx++) if (this.scene.ids[(cy + dy) * N + cx + dx] !== 0) return false;
    return true;
  }

  /** The longest open view of the speaker, in metres: how far you can back away down the road. `room` is how many cells stay free on each side. */
  view(from: Cell, most = 78, room = 3): { x: number; y: number; far: number } {
    let best = { x: from.x, y: from.y, far: 0 };
    for (let a = 0; a < 72; a++) {
      const dx = Math.cos((a / 36) * Math.PI), dy = Math.sin((a / 36) * Math.PI);
      let far = 0;
      while (far < most && this.clear(from.x + (dx * (far + 2)) / CELL, from.y + (dy * (far + 2)) / CELL, room)) far += 2;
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
   * The same party, kinder to the street. It tries, in the order that costs the party least: turning
   * the speakers, standing them elsewhere around the same dance floor, and, only for one home that is
   * still awake, moving the whole party up to 45 metres. Every setup is compared with the dance floor
   * just as loud on average as before, so nothing is ever won by playing quieter.
   *
   * The steps never depend on how fast this device is, so everybody gets the same answer.
   */
  async plan(solver: WaveSolver, now: Reading, ask: Ask, onTry: (spot: Cell, heading: Heading, done: number, of: number) => void = () => {}, stop?: () => boolean): Promise<Plan | null> {
    const { protect, size, floor } = ask;
    if (!this.scene.buildings.length || (protect >= 0 && !this.windows[protect]?.length)) return null;
    const aims = size !== 'party', was = this.floorLevel(now, floor), were = this.awake(now, size, ask.trim);
    if (was < -100 || (protect < 0 && !were)) return null;
    // The same short listen for everybody, the present setup included.
    const brief = await this.listen(solver, now.speaker, stop, now.heading, SCREEN_S), briefWas = this.floorLevel(brief, floor);
    type Try = { cell: Cell; heading: Heading; floor: Floor };
    const tried: (Try & { price: number })[] = [];
    let done = 0, of = aims ? 20 : 10;
    const screen = async (list: Try[]) => {
      for (const t of list) {
        if (tried.some((o) => o.cell.x === t.cell.x && o.cell.y === t.cell.y && o.heading === t.heading && o.floor === t.floor)) continue;
        onTry(t.cell, t.heading, ++done, Math.max(of, done));
        const v = judge(brief, briefWas, ...this.pair(await this.listen(solver, t.cell, stop, t.heading, SCREEN_S), t.floor), ask);
        tried.push({ ...t, price: fair(v, ROUGH_ROOM) ? price(v, were, protect, metres(t.cell, now.speaker)) : Infinity });
      }
      return tried.reduce<(typeof tried)[number] | null>((a, b) => (b.price < (a?.price ?? Infinity) ? b : a), null);
    };
    const refine = (t: Try | null) => (t && t.heading !== null ? screen([-22.5, 22.5].map((a) => ({ ...t, heading: turned(t.heading! + a) }))) : Promise.resolve(t && tried.find((o) => o === t)!));
    // 1. Turn them where they stand.
    if (aims) await refine(await screen(Array.from({ length: 8 }, (_, k) => ({ cell: now.speaker, heading: turned(towards(now.speaker, floor) + k * 45), floor }))));
    // 2. Stand somewhere else around the same dancers.
    const room = this.gap(now.speaker), ring: Try[] = [];
    for (const away of [8, 10, 12]) for (let a = 0; a < 24; a++) {
      const cell = { x: Math.round(floor.x + (Math.cos((a * Math.PI) / 12) * away) / CELL), y: Math.round(floor.y + (Math.sin((a * Math.PI) / 12) * away) / CELL) };
      if (!inside(cell, 45) || metres(cell, now.speaker) < 2.5 || !this.roomToStand(cell, room)) continue;
      for (const h of aims ? [0, -45, 45] : [null]) ring.push({ cell, heading: h === null ? null : turned(towards(cell, floor) + h), floor });
    }
    const best = await refine(await screen(this.shortlist(now, ring, ask, 10)));
    // 3. Still awake? Then the whole party may move, if that helps this home.
    if (protect >= 0 && (!best || best.price > 0.75)) { of = done + 11; await refine(await screen(await this.elsewhere(solver, now, ask, room, stop))); }

    // The best few get the full waves, and only those numbers count.
    const finals = tried.filter((t) => t.price < Infinity).sort((a, b) => a.price - b.price).slice(0, 3), full: { plan: Plan; price: number; rise: number }[] = [];
    for (const t of finals) {
      onTry(t.cell, t.heading, of, of);
      const reading = await this.listen(solver, t.cell, stop, t.heading), v = judge(now, was, ...this.pair(reading, t.floor), ask), moved = metres(t.cell, now.speaker);
      if (fair(v)) full.push({ price: price(v, were, protect, moved), rise: v.rise, plan: { reading, floor: t.floor, lift: v.lift, down: v.down, moved, shifted: t.floor !== floor, awake: v.awake } });
    }
    const top = kindest(full.sort((a, b) => a.price - b.price));
    // It has to be worth the trouble: better than leaving everything where it is.
    const stay = judge(now, was, now, was, ask);
    return top && top.price < price(stay, were, protect) - (protect >= 0 ? 1 : Math.max(1, were * 0.03)) ? top.plan : null;
  }

  private pair(reading: Reading, floor: Floor): [Reading, number] { return [reading, this.floorLevel(reading, floor)]; }

  /** A quick guess ranks them by what each would cost everybody, before any wave is run. Spots stay five metres apart. */
  private shortlist<T extends { cell: Cell; heading: Heading; floor: Floor }>(now: Reading, all: T[], ask: Ask, most: number): T[] {
    const rough = this.guess(now.speaker, now.heading), was = this.floorLevel(rough, ask.floor), were = this.awake(rough, ask.size, ask.trim);
    const ranked = all.map((t) => { const v = judge(rough, was, ...this.pair(this.guess(t.cell, t.heading), t.floor), ask); return { t, ok: fair(v, ROUGH_ROOM * 2), price: price(v, were, ask.protect, metres(t.cell, now.speaker)) }; });
    const out: T[] = [];
    for (const { t, ok } of ranked.sort((a, b) => a.price - b.price)) {
      if (ok && out.every((o) => metres(o.cell, t.cell) > 5 || (o.cell === t.cell && out.filter((q) => q.cell === t.cell).length < 2))) out.push(t);
      if (out.length === most) break;
    }
    return out;
  }

  /**
   * Places the whole party could go for one home's sake. One backwards run from that home scores every
   * spot at once, because bass travels the same both ways. It knows loudness and not timing, so it can
   * only shortlist: whether a pair cancels there is for the forward runs to say.
   */
  private async elsewhere(solver: WaveSolver, now: Reading, ask: Ask, room: number, stop?: () => boolean, reach = 45) {
    const { protect, floor, size } = ask, openAir = await this.calibrate(solver, stop), { ids, heights, buildings } = this.scene;
    let near = 0, nearD = Infinity;
    for (const c of this.windows[protect]!) { const d = metres(now.speaker, { x: c % N, y: Math.floor(c / N) }); if (d < nearD) { nearD = d; near = c; } }
    const window = { x: near % N, y: Math.floor(near / N) }, ear = earHeight(buildings[protect]!.height);
    const { energy } = await this.run(solver, window, stop);
    const spots: { cell: Cell; level: number }[] = [], span = Math.floor(reach / CELL);
    for (let dy = -span; dy <= span; dy += 4) for (let dx = -span; dx <= span; dx += 4) {
      const cell = { x: now.speaker.x + dx, y: now.speaker.y + dy }, i = cell.y * N + cell.x;
      if (Math.hypot(dx, dy) > span || !inside(cell, 45) || !this.roomToStand(cell, room)) continue;
      const d = metres(cell, window), roof = rooftopLoss(heights, ids, i, near, SPEAKER_HEIGHT, ear, protect + 1);
      spots.push({ cell, level: bothRoutes(relativeLevel(d, streetLoss(energy[i]! * BY_THE_WALL, d, openAir)), relativeLevel(d, roof), roof === 0) });
    }
    spots.sort((a, b) => a.level - b.level);
    const out: { cell: Cell; heading: Heading; floor: Floor }[] = [];
    for (const { cell } of spots.slice(0, 160)) for (const side of [1, -1]) {
      const f = { x: cell.x + (floor.x - now.speaker.x) * side, y: cell.y + (floor.y - now.speaker.y) * side, r: floor.r };
      if (inside(f, 45) && this.clear(f.x, f.y, 3)) out.push({ cell, heading: size === 'party' ? null : turned(towards(cell, f)), floor: f });
    }
    return this.shortlist(now, out, ask, 8);
  }

  /** Stay about as far from every wall as the speaker is now, or the noise only moves next door. In cells. */
  private gap(from: Cell) {
    let gap = 99;
    for (const w of this.windows) for (const c of w) gap = Math.min(gap, metres(from, { x: c % N, y: Math.floor(c / N) }));
    return Math.max(4, Math.min(14, Math.round((0.7 * gap) / CELL)));
  }

  /** At least six clear metres, so it is a street and not a gap between two houses. */
  private roomToStand({ x, y }: Cell, room: number) {
    for (let dy = -room; dy <= room; dy++)
      for (let dx = -room; dx <= room; dx++) if (this.scene.ids[(y + dy) * N + x + dx]) return false;
    return true;
  }

  private async run(solver: WaveSolver, source: Cell, stop?: () => boolean, heading: Heading = null, seconds = LISTEN_S) {
    solver.setWalls(this.mask);
    solver.reset(source, heading);
    await solver.advanceGently(Math.round(seconds / DT), stop);
    return solver.read();
  }
}
