import { NoMap } from './data/tiles';
import type { Laid } from './sim/engine';
import { Engine, GONE } from './sim/engine';
import type { Cell, LngLat } from './sim/geo';
import type { Heading } from './sim/rig';
import type { Building } from './sim/raster';
import { Stopped, Unsupported } from './sim/solver';
import type { Ask, Plan, Reading } from './sim/street';

type Tried = (spot: Cell, heading: Heading, done: number, of: number) => void;
interface Job { ok: (v: never) => void; no: (e: Error) => void; tried?: Tried }
type Task = 'load' | 'extend' | 'again' | 'listen' | 'plan' | 'guess';

/** A worker that has said nothing by now is not going to. */
const PATIENCE = 12_000;
/** After this many crashes the work moves to the page itself. */
const MOST_CRASHES = 2;
/** Streets remembered at once: the one in use and a few looked at in passing. */
const MOST_STREETS = 12;

/** What it takes to lay the same street out again, building for building. */
interface Known { center: LngLat; mapped: Building[]; added: Building[]; engine: number; life: number }

/** The page's side of the engine. Uses a worker where it can, and this thread where it cannot. */
export class Thinker {
  private worker: Worker | null = null;
  private here: Engine | null = null;
  private jobs = new Map<number, Job>();
  private count = 0;
  private crashes = 0;
  private ready!: Promise<void>;
  /**
   * The page's own numbers for streets. A fresh engine knows none of the old ones, so this
   * remembers what stood in each and lays it out again when somebody asks for it.
   */
  private streets = new Map<number, Known>();
  private life = 0;
  /** The street somebody last asked about. Looking ahead must never push it out. */
  private playing = 0;

  constructor() { this.start(); }

  private start() {
    this.life++;
    this.ready = new Promise<void>((ok, no) => {
      const myself = () => { try { this.drop(); this.here = new Engine(); ok(); } catch (e) { no(e); } };
      if (typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined' || this.crashes >= MOST_CRASHES) return myself();
      let worker: Worker;
      try { worker = this.worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' }); } catch { return myself(); }
      let answered = false;
      const late = setTimeout(() => { if (!answered) { answered = true; myself(); } }, PATIENCE);
      const broken = (why: string) => {
        if (worker !== this.worker) return;
        clearTimeout(late);
        // Never even started: do the work here. Died later: tell everybody who is waiting, then begin again.
        if (!answered) { answered = true; return myself(); }
        this.crashes++;
        this.drop();
        const waiting = [...this.jobs.values()];
        this.jobs.clear();
        this.start();
        for (const job of waiting) job.no(new Error(why));
      };
      worker.onerror = (e) => { e.preventDefault?.(); broken('The wave engine crashed.'); };
      worker.onmessageerror = () => broken('The wave engine sent something unreadable.');
      worker.onmessage = ({ data }) => {
        if (worker !== this.worker) return;
        if ('ready' in data) {
          if (answered) return;
          answered = true;
          clearTimeout(late);
          return data.ready ? ok() : myself();
        }
        const job = this.jobs.get(data.id);
        if (!job) return;
        if ('tried' in data) return job.tried?.(...(data.tried as Parameters<Tried>));
        this.jobs.delete(data.id);
        if (data.error === undefined) return job.ok(data.value as never);
        job.no(data.kind === 'stopped' ? new Stopped() : data.kind === 'unsupported' ? new Unsupported(data.error) : data.kind === 'nomap' ? new NoMap(data.error) : new Error(data.error));
      };
    });
    this.ready.catch(() => undefined);
  }

  private drop() {
    const old = this.worker;
    this.worker = null;
    old?.terminate();
  }

  private async ask<T>(ask: Task, args: unknown[], signal?: AbortSignal, tried?: Tried): Promise<T> {
    await this.ready;
    if (signal?.aborted) throw new Stopped();
    if (this.here) {
      const stop = () => !!signal?.aborted;
      const extra = ask === 'listen' ? [stop] : ask === 'plan' ? [tried ?? (() => {}), stop] : [];
      return (this.here[ask] as (...a: unknown[]) => unknown).call(this.here, ...args, ...extra) as Promise<T>;
    }
    const id = ++this.count, worker = this.worker!;
    const stop = () => { if (this.jobs.has(id)) worker.postMessage({ stop: id }); };
    try {
      return await new Promise<T>((ok, no) => {
        this.jobs.set(id, { ok: ok as (v: never) => void, no, tried });
        signal?.addEventListener('abort', stop, { once: true });
        worker.postMessage({ id, ask, args });
      });
    } finally {
      this.jobs.delete(id);
      signal?.removeEventListener('abort', stop);
    }
  }

  /** Lays a street out and gives it a number of the page's own. */
  private keep(laid: Laid, added: Building[] = []): Laid {
    const id = ++this.count;
    this.streets.set(id, { center: laid.data.center, mapped: laid.data.buildings, added, engine: laid.id, life: this.life });
    if (this.streets.size > MOST_STREETS) for (const old of this.streets.keys()) if (old !== this.playing) { this.streets.delete(old); break; }
    return { ...laid, id };
  }

  private async again(s: Known): Promise<Laid> {
    const { life } = this, laid = await this.ask<Laid>('again', [s.center, s.mapped, s.added]);
    s.engine = laid.id;
    s.life = life;
    return laid;
  }

  /** Asks about a street, laying it out again first if the engine has lost it. */
  private async about<T>(id: number, job: (engine: number) => Promise<T>): Promise<T> {
    const s = this.streets.get(id);
    if (!s) throw new Error(GONE);
    this.playing = id;
    await this.ready.catch(() => undefined);
    if (s.life !== this.life) await this.again(s);
    try { return await job(s.engine); } catch (e) {
      if ((e as Error).message !== GONE) throw e;
      await this.again(s);
      return job(s.engine);
    }
  }

  async load(center: LngLat) { return this.keep(await this.ask<Laid>('load', [center])); }
  /** `added` is every building drawn by hand so far, not only the newest. */
  async extend(id: number, added: Building[]) { return this.keep(await this.about(id, (e) => this.ask<Laid>('extend', [e, added])), added); }
  /** The drawing of a street that is on screen, made afresh with the very same buildings. */
  async redraw(id: number): Promise<Laid> {
    const s = this.streets.get(id);
    if (!s) throw new Error(GONE);
    return { ...(await this.again(s)), id };
  }
  listen(id: number, cell: Cell, heading: Heading = null, signal?: AbortSignal) { return this.about(id, (e) => this.ask<Reading>('listen', [e, cell, heading], signal)); }
  guess(id: number, cell: Cell, heading: Heading = null) { return this.about(id, (e) => this.ask<Reading>('guess', [e, cell, heading])); }
  plan(id: number, now: Reading, ask: Ask, tried: Tried, signal?: AbortSignal) { return this.about(id, (e) => this.ask<Plan | null>('plan', [e, now, ask], signal, tried)); }
}
