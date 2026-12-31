import { Gazetteer } from './data/gazetteer';

let list: Promise<Gazetteer> | null = null;
/** Fetched once. After a failure, or a minute of nothing, the next search tries again: offline a moment ago does not mean offline now. */
const places = () => (list ??= fetch(`${import.meta.env.BASE_URL}places.txt`, { signal: AbortSignal.timeout(60_000) }).then((r) => { if (!r.ok) throw new Error('No place list.'); return r.text(); }).then((t) => new Gazetteer(t)).catch((e) => { list = null; throw e; }));

self.onmessage = async ({ data: { id, text, near } }: MessageEvent) => {
  const found = await places().then((g) => g.find(text, near)).catch(() => []);
  (self as unknown as Worker).postMessage({ id, found });
};
places().catch(() => undefined);
