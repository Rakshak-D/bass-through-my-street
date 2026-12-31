import { buildCity, type Mesh } from '../city/mesh';
import { loadStreet, type StreetData } from '../data/tiles';
import { linkable, type Cell, type LngLat } from './geo';
import type { Building } from './raster';
import type { Heading } from './rig';
import { Stopped, WaveSolver } from './solver';
import { Street, type Ask, type Made, type Plan, type Reading } from './street';

/** The street is no longer kept here. Laying it out again brings it back. */
export const GONE = 'That street is no longer laid out.';

export interface Laid {
  id: number;
  data: StreetData;
  buildings: Building[];
  made: Made;
  mesh: { homes: Mesh; ground: Mesh; zzz: Mesh };
}
type Stop = () => boolean;

/** How many readings to keep. Each holds 0.6 MB of ground, so a device with little memory, or one that does not say, keeps 14 MB of them instead of 35. */
const KEPT = ((navigator as { deviceMemory?: number }).deviceMemory ?? 0) > 4 ? 60 : 24;

/** Keeps the last few answers. Asking again for a recent one costs nothing. */
export class Recent<V> {
  private kept = new Map<string, V>();
  constructor(private most: number) {}
  get(key: string) {
    const v = this.kept.get(key);
    if (v !== undefined) { this.kept.delete(key); this.kept.set(key, v); }
    return v;
  }
  set(key: string, v: V) {
    this.kept.delete(key);
    this.kept.set(key, v);
    if (this.kept.size > this.most) this.kept.delete(this.kept.keys().next().value!);
    return v;
  }
  drop(key: string) { this.kept.delete(key); }
}

/** All the heavy thinking. It runs in a worker, so the street never freezes while it works. */
export class Engine {
  private solver = new WaveSolver();
  private streets = new Recent<{ data: StreetData; street: Street; buildings: Building[] }>(5);
  private laying = new Recent<Promise<Laid>>(4);
  private heard = new Recent<Reading>(KEPT);
  private line: Promise<unknown> = Promise.resolve();
  private count = 0;
  private playing = 0;

  /** The same place asked for twice, such as once ahead of time, is only built once. */
  async load(where: LngLat): Promise<Laid> {
    const center = linkable(where);
    const key = center.map((v) => v.toFixed(6)).join();
    const known = this.laying.get(key);
    if (known) {
      const laid = await known;
      // The drawing may outlive the street behind it when many places were looked at in between.
      if (this.streets.get(`${laid.id}`)) return laid;
    }
    const job = loadStreet(center).then((data) => this.lay(data, data.buildings));
    // A street with a hole in it is shown, but not remembered: the next look may find it whole.
    job.then((laid) => { if (laid.data.missing) this.laying.drop(key); }, () => this.laying.drop(key));
    return this.laying.set(key, job);
  }

  /** Stands buildings drawn by hand in a street. Always give all of them: each call starts from the map, not from the last call. */
  async extend(id: number, added: Building[]): Promise<Laid> {
    const { data } = this.at(id);
    return this.lay(data, [...data.buildings, ...added]);
  }

  /**
   * Lays out a street the page already shows, after this engine lost it. The page counts its buildings by number,
   * so it gets exactly the ones it had, even if the map answers with more or fewer this time.
   */
  async again(center: LngLat, mapped: Building[], added: Building[]): Promise<Laid> {
    const bare: StreetData = { center, buildings: mapped, neighbours: [], flat: [], green: [], water: [], roads: [], names: [], quiet: [], known: [], missing: 0 };
    // The map only fills in the scenery. Without it the street still works.
    const data = await loadStreet(center).then((d) => ({ ...d, buildings: mapped }), () => bare);
    return this.lay(data, [...mapped, ...added]);
  }

  private lay(data: StreetData, buildings: Building[]): Laid {
    const street = new Street(data.center, buildings);
    const id = ++this.count;
    // Looking ahead must never push out the street that is playing.
    this.streets.get(`${this.playing}`);
    this.streets.set(`${id}`, { data, street, buildings });
    // Outlines that are only ever drawn stay here. The page needs just the drawing.
    return { id, data: { ...data, neighbours: [], flat: [], green: [], water: [] }, buildings, made: street.made, mesh: buildCity(data, buildings) };
  }

  private at(id: number) {
    const s = this.streets.get(`${id}`);
    if (!s) throw new Error(GONE);
    return s;
  }

  /** One wave run at a time: they share a graphics buffer. */
  private queue<T>(job: () => Promise<T>, stop: Stop): Promise<T> {
    const next = this.line.then(async () => {
      if (stop()) throw new Stopped();
      try {
        return await job();
      } catch (e) {
        // Phones take the graphics chip away from pages now and then. Start again once with a fresh one.
        if (!this.solver.lost) throw e;
        this.solver = new WaveSolver();
        return job();
      }
    });
    this.line = next.catch(() => undefined);
    return next;
  }

  async listen(id: number, cell: Cell, heading: Heading = null, stop: Stop = () => false): Promise<Reading> {
    this.playing = id;
    const key = `${id}|${cell.x},${cell.y}|${heading}`;
    return this.heard.get(key) ?? this.queue(async () => {
      const known = this.heard.get(key);
      if (known) return known;
      const began = performance.now(), reading = await this.at(id).street.listen(this.solver, cell, stop, heading);
      return this.heard.set(key, { ...reading, took: performance.now() - began });
    }, stop);
  }

  /** A quick estimate, for devices that cannot run the waves while the speaker rolls. */
  guess(id: number, at: Cell, heading: Heading = null): Reading { return this.at(id).street.guess(at, heading); }

  plan(id: number, now: Reading, ask: Ask, onTry: (spot: Cell, heading: Heading, done: number, of: number) => void, stop: Stop = () => false): Promise<Plan | null> {
    return this.queue(() => this.at(id).street.plan(this.solver, now, ask, onTry, stop), stop);
  }
}
