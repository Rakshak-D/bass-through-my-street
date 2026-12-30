import { Gazetteer } from './data/gazetteer';

const fetchList = () => fetch(`${import.meta.env.BASE_URL}places.txt`).then((r) => { if (!r.ok) throw new Error('No place list.'); return r.text(); }).then((t) => new Gazetteer(t));
let list = fetchList();

self.onmessage = async ({ data: { id, text, near } }: MessageEvent) => {
  // Offline a moment ago does not mean offline now.
  const found = await list.catch(() => (list = fetchList())).then((g) => g.find(text, near)).catch(() => []);
  (self as unknown as Worker).postMessage({ id, found });
};
list.catch(() => undefined);
