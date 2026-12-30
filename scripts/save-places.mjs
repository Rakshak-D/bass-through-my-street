// Saves the map tiles for the demo streets, so the first screen works even if the map service is down.
// Usage: npm run places
import { createServer } from 'vite';
import { mkdir, rm, writeFile } from 'node:fs/promises';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { tilesAround, CITY_M } = await vite.ssrLoadModule('/src/data/tiles.ts');
const { DEMOS } = await vite.ssrLoadModule('/src/data/places.ts');
await vite.close();

const { tiles } = await (await fetch('https://tiles.openfreemap.org/planet')).json();
const wanted = new Set(DEMOS.flatMap((d) => tilesAround(d.center, CITY_M).map(({ x, y }) => `${x}-${y}`)));
await rm('public/tiles', { recursive: true, force: true });
await mkdir('public/tiles', { recursive: true });
for (const key of wanted) {
  const [x, y] = key.split('-');
  const r = await fetch(tiles[0].replace('{z}', '14').replace('{x}', x).replace('{y}', y));
  if (!r.ok) throw new Error(`${key} answered ${r.status}`);
  const bytes = Buffer.from(await r.arrayBuffer());
  await writeFile(`public/tiles/${key}.bin`, bytes);
  console.log(key, Math.round(bytes.length / 1024), 'KB');
}
await writeFile('public/tiles/index.json', JSON.stringify([...wanted]));
