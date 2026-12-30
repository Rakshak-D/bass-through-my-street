import { Gazetteer } from './data/gazetteer';

const list = fetch(`${import.meta.env.BASE_URL}places.txt`).then((r) => { if (!r.ok) throw new Error('No place list.'); return r.text(); }).then((t) => new Gazetteer(t));

self.onmessage = async ({ data: { id, text, near } }: MessageEvent) => {
  const found = await list.then((g) => g.find(text, near)).catch(() => []);
  (self as unknown as Worker).postMessage({ id, found });
};
