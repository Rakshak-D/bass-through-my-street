import { buildCity, type Mesh } from '../city/mesh';
import { loadStreet, type StreetData } from '../data/tiles';
import type { Cell, LngLat } from './geo';
import type { SpeakerSize } from './loudness';
import type { Building } from './raster';
import { Stopped, WaveSolver } from './solver';
import { Street, type Made, type Reading, type Suggestion } from './street';

export interface Laid {
  id: number;
  data: StreetData;
  buildings: Building[];
  made: Made;
  mesh: { homes: Mesh; ground: Mesh; zzz: Mesh };
}
type Stop = () => boolean;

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
  private heard = new Recent<Reading>(60);
  private line: Promise<unknown> = Promise.resolve();
  private count = 0;

  /** The same place asked for twice, such as once ahead of time, is only built once. */
  load(center: LngLat): Promise<Laid> {
    const key = center.map((v) => v.toFixed(6)).join();
    const known = this.laying.get(key);
    if (known) return known;
    const job = loadStreet(center).then((data) => this.lay(data, data.buildings));
    job.catch(() => this.laying.drop(key));
    return this.laying.set(key, job);
  }

  async extend(id: number, added: Building[]): Promise<Laid> {
    const { data } = this.at(id);
    return this.lay(data, [...data.buildings, ...added]);
  }

  private lay(data: StreetData, buildings: Building[]): Laid {
    const street = new Street(data.center, buildings);
    const id = ++this.count;
    this.streets.set(`${id}`, { data, street, buildings });
    // Outlines that are only ever drawn stay here. The page needs just the drawing.
    return { id, data: { ...data, neighbours: [], flat: [], green: [], water: [] }, buildings, made: street.made, mesh: buildCity(data, buildings) };
  }

  private at(id: number) {
    const s = this.streets.get(`${id}`);
    if (!s) throw new Error('That street is no longer laid out.');
    return s;
  }

  /** One wave run at a time: they share a graphics buffer. */
  private queue<T>(job: () => Promise<T>, stop: Stop): Promise<T> {
    const next = this.line.then(() => { if (stop()) throw new Stopped(); return job(); });
    this.line = next.catch(() => undefined);
    return next;
  }

  async listen(id: number, cell: Cell, stop: Stop = () => false): Promise<Reading> {
    const key = `${id}|${cell.x},${cell.y}`;
    return this.heard.get(key) ?? this.queue(async () => this.heard.get(key) ?? this.heard.set(key, await this.at(id).street.listen(this.solver, cell, stop)), stop);
  }

  spot(id: number, now: Reading, protect: number, size: SpeakerSize, trim: number, onTry: (spot: Cell) => void, stop: Stop = () => false): Promise<Suggestion | null> {
    return this.queue(() => this.at(id).street.kinderSpot(this.solver, now, protect, size, onTry, undefined, stop, trim), stop);
  }
}
