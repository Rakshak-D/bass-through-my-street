import type { Laid } from './sim/engine';
import { Engine } from './sim/engine';
import type { Cell, LngLat } from './sim/geo';
import type { SpeakerSize, WindowState } from './sim/loudness';
import type { Building } from './sim/raster';
import { Stopped, Unsupported } from './sim/solver';
import type { Reading, Suggestion } from './sim/street';

interface Job { ok: (v: never) => void; no: (e: Error) => void; tried?: (spot: Cell) => void }

/** The page's side of the engine. Uses a worker where it can, and this thread where it cannot. */
export class Thinker {
  private worker: Worker | null = null;
  private here: Engine | null = null;
  private jobs = new Map<number, Job>();
  private count = 0;
  private ready: Promise<void>;

  constructor() {
    this.ready = new Promise<void>((ok, no) => {
      const settle = () => { try { this.worker?.terminate(); this.worker = null; this.here = new Engine(); ok(); } catch (e) { no(e); } };
      if (typeof OffscreenCanvas === 'undefined') return settle();
      try {
        this.worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
      } catch {
        return settle();
      }
      let answered = false;
      this.worker.onerror = () => { if (!answered) { answered = true; settle(); } };
      this.worker.onmessage = ({ data }) => {
        if ('ready' in data) {
          answered = true;
          return data.ready ? ok() : settle();
        }
        const job = this.jobs.get(data.id);
        if (!job) return;
        if ('tried' in data) return job.tried?.(data.tried);
        this.jobs.delete(data.id);
        if (data.error === undefined) return job.ok(data.value as never);
        job.no(data.kind === 'stopped' ? new Stopped() : data.kind === 'unsupported' ? new Unsupported(data.error) : new Error(data.error));
      };
    });
    this.ready.catch(() => undefined);
  }

  private async ask<T>(ask: 'load' | 'extend' | 'listen' | 'spot' | 'guess', args: unknown[], signal?: AbortSignal, tried?: (spot: Cell) => void): Promise<T> {
    await this.ready;
    if (signal?.aborted) throw new Stopped();
    if (this.here) {
      const stop = () => !!signal?.aborted;
      const extra = ask === 'listen' ? [stop] : ask === 'spot' ? [tried ?? (() => {}), stop] : [];
      return (this.here[ask] as (...a: unknown[]) => unknown).call(this.here, ...args, ...extra) as Promise<T>;
    }
    const id = ++this.count;
    return new Promise<T>((ok, no) => {
      this.jobs.set(id, { ok: ok as (v: never) => void, no, tried });
      signal?.addEventListener('abort', () => { if (this.jobs.has(id)) this.worker!.postMessage({ stop: id }); }, { once: true });
      this.worker!.postMessage({ id, ask, args });
    });
  }

  load(center: LngLat) { return this.ask<Laid>('load', [center]); }
  extend(id: number, added: Building[]) { return this.ask<Laid>('extend', [id, added]); }
  listen(id: number, cell: Cell, signal?: AbortSignal) { return this.ask<Reading>('listen', [id, cell], signal); }
  guess(id: number, cell: Cell) { return this.ask<Reading>('guess', [id, cell]); }
  spot(id: number, now: Reading, protect: number, size: SpeakerSize, trim: number, tries: number, pane: WindowState, tried: (spot: Cell) => void, signal?: AbortSignal) {
    return this.ask<Suggestion | null>('spot', [id, now, protect, size, trim, tries, pane], signal, tried);
  }
}
