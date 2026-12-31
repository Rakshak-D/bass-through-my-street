import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Stands in for the real worker, so it can be told to crash. */
class FakeWorker {
  static all: FakeWorker[] = [];
  static silent = false;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { preventDefault(): void }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  sent: { id: number; ask?: string; args: unknown[]; stop?: number }[] = [];
  dead = false;
  constructor() { FakeWorker.all.push(this); if (!FakeWorker.silent) queueMicrotask(() => this.say({ ready: true })); }
  postMessage(m: never) { this.sent.push(m); const { id, ask } = m as { id: number; ask?: string }; if (['load', 'extend', 'again'].includes(ask!)) queueMicrotask(() => this.say({ id, value: laid(70 + this.sent.length) })); }
  terminate() { this.dead = true; }
  say(data: unknown) { this.onmessage?.({ data }); }
  crash() { this.onerror?.({ preventDefault() {} }); }
}
const engine = vi.hoisted(() => ({ made: 0 }));
vi.mock('../src/sim/engine', () => ({ GONE: 'gone', Engine: class { constructor() { engine.made++; } load() { return Promise.resolve({ id: 1, data: { center: [77, 12], buildings: [] } }); } again() { return this.load(); } listen() { return Promise.resolve('from the page itself'); } } }));
const home = (k: number) => ({ rings: [[[77, k]]], height: 6 }) as never;
const laid = (id: number) => ({ id, data: { center: [77, 12], buildings: [home(id)] } });
const settle = () => new Promise((r) => setTimeout(r, 5));

describe('the engine in its worker', () => {
  beforeEach(() => { FakeWorker.all = []; FakeWorker.silent = false; engine.made = 0; vi.stubGlobal('Worker', FakeWorker); vi.stubGlobal('OffscreenCanvas', class {}); });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  const make = async () => { const { Thinker } = await import('../src/thinker'); return new Thinker(); };

  it('tells everybody waiting when the worker crashes, then starts another and lays the street again', async () => {
    const t = await make(), { id } = await t.load([77, 12]), waiting = t.listen(id, { x: 1, y: 1 });
    waiting.catch(() => undefined);
    await settle();
    FakeWorker.all[0]!.crash();
    await expect(waiting).rejects.toThrow('crashed');
    expect(FakeWorker.all[0]!.dead).toBe(true);
    expect(FakeWorker.all).toHaveLength(2);
    void t.listen(id, { x: 1, y: 1 }).catch(() => undefined);
    await settle();
    expect(FakeWorker.all[1]!.sent.map((m) => m.ask)).toEqual(['again', 'listen']);
    // The same buildings in the same order, not whatever the map answers this time.
    expect(FakeWorker.all[1]!.sent[0]!.args).toEqual([[77, 12], [home(71)], []]);
  });
  it('tells a map that will not come from any other trouble', async () => {
    const { NoMap } = await import('../src/data/tiles'), t = await make(), { id } = await t.load([77, 12]);
    for (const [kind, map] of [['nomap', true], ['other', false]] as const) {
      const job = t.listen(id, { x: 1, y: 1 }).catch((e) => e);
      await settle();
      const w = FakeWorker.all[0]!;
      w.say({ id: w.sent.at(-1)!.id, error: 'Map tile answered 503', kind });
      expect((await job) instanceof NoMap).toBe(map);
    }
  });
  it('keeps the street on screen however many others are looked at', async () => {
    const t = await make(), { id } = await t.load([77, 12]);
    const ask = async () => { const job = t.listen(id, { x: 1, y: 1 }); await settle(); const w = FakeWorker.all[0]!; w.say({ id: w.sent.at(-1)!.id, value: 'heard' }); return job; };
    await expect(ask()).resolves.toBe('heard');
    for (let i = 0; i < 60; i++) await t.load([77, 12 + i / 100]);
    await expect(ask()).resolves.toBe('heard');
  });
  it('lays drawn buildings out again after a crash, without the street they were drawn on', async () => {
    const t = await make(), { id } = await t.load([77, 12]), drawn = await t.extend(id, [home(5)]);
    await settle();
    FakeWorker.all[0]!.crash();
    void t.listen(drawn.id, { x: 1, y: 1 }).catch(() => undefined);
    await settle();
    expect(FakeWorker.all[1]!.sent[0]).toMatchObject({ ask: 'again', args: [[77, 12], [home(72)], [home(5)]] });
  });
  it('moves the work to the page after repeated crashes', async () => {
    const t = await make(), { id } = await t.load([77, 12]);
    for (const k of [0, 1]) { await settle(); FakeWorker.all[k]!.crash(); }
    await expect(t.listen(id, { x: 1, y: 1 })).resolves.toBe('from the page itself');
    expect(engine.made).toBe(1);
  });
  it('does not wait for ever for a worker that never answers', async () => {
    vi.useFakeTimers();
    FakeWorker.silent = true;
    const t = await make(), laid = t.load([77, 12]);
    await vi.advanceTimersByTimeAsync(12_100);
    await expect(laid).resolves.toMatchObject({ id: expect.any(Number) });
    expect(engine.made).toBe(1);
  });
  it('lets go of the abort listener when a job is done', async () => {
    const t = await make(), { id } = await t.load([77, 12]), stop = new AbortController(), gone = vi.spyOn(stop.signal, 'removeEventListener');
    const job = t.listen(id, { x: 1, y: 1 }, null, stop.signal);
    await settle();
    const w = FakeWorker.all[0]!, sent = w.sent.at(-1)!;
    w.say({ id: sent.id, value: 'done' });
    await expect(job).resolves.toBe('done');
    expect(gone).toHaveBeenCalledOnce();
    stop.abort();
    expect(w.sent.some((m) => m.stop)).toBe(false);
  });
});
