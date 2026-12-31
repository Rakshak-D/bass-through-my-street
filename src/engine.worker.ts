import { NoMap } from './data/tiles';
import { Engine, type Laid } from './sim/engine';
import { Stopped, Unsupported } from './sim/solver';

const post = (message: unknown, move: Transferable[] = []) => (self as unknown as Worker).postMessage(message, move);
const stopped = new Set<number>();
let engine: Engine | null = null;
try {
  engine = new Engine();
  post({ ready: true });
} catch (e) {
  post({ ready: false, why: (e as Error).message });
}

/** Hands over copies, so the page never spends a frame copying megabytes. */
function packed(laid: Laid): [Laid, Transferable[]] {
  const made = { ...laid.made, ids: laid.made.ids.slice(), heights: laid.made.heights.slice(), mask: laid.made.mask.slice() };
  const mesh = Object.fromEntries(Object.entries(laid.mesh).map(([k, m]) => [k, { ...m, vertices: m.vertices.slice() }])) as Laid['mesh'];
  return [{ ...laid, made, mesh }, [made.ids.buffer, made.heights.buffer, made.mask.buffer, ...Object.values(mesh).map((m) => m.vertices.buffer)] as Transferable[]];
}

self.onmessage = async ({ data }: MessageEvent) => {
  const { id, stop, ask, args } = data as { id: number; stop?: number; ask: 'load' | 'extend' | 'again' | 'listen' | 'plan' | 'guess'; args: never[] };
  if (stop !== undefined) return void stopped.add(stop);
  const halt = () => stopped.has(id);
  try {
    if (!engine) throw new Unsupported('No graphics here.');
    if (ask === 'load' || ask === 'extend' || ask === 'again') {
      const [laid, move] = packed(await (engine[ask] as (...a: never[]) => Promise<Laid>)(...args));
      post({ id, value: laid }, move);
    } else if (ask === 'guess') post({ id, value: engine.guess(...(args as unknown as Parameters<Engine['guess']>)) });
    else if (ask === 'listen') post({ id, value: await (engine.listen as (...a: unknown[]) => Promise<unknown>).call(engine, ...args, halt) });
    else post({ id, value: await (engine.plan as (...a: unknown[]) => Promise<unknown>).call(engine, ...args, (...tried: unknown[]) => post({ id, tried }), halt) });
  } catch (e) {
    post({ id, error: (e as Error).message, kind: e instanceof Stopped ? 'stopped' : e instanceof Unsupported ? 'unsupported' : e instanceof NoMap ? 'nomap' : 'other' });
  } finally {
    stopped.delete(id);
  }
};
