// Saves the demo streets into public/places so the first screen works even if the map service is down.
// Usage: npm run places
import { createServer } from 'vite';
import { writeFile } from 'node:fs/promises';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { loadStreet } = await vite.ssrLoadModule('/src/data/tiles.ts');
const { DEMOS } = await vite.ssrLoadModule('/src/data/places.ts');
const round = (p) => p.map((v) => +v.toFixed(6));
for (const d of DEMOS) {
  const s = await loadStreet(d.center);
  const out = {
    center: d.center,
    buildings: s.buildings.map((b) => ({ height: b.height, rings: b.rings.map((r) => r.map(round)) })),
    quiet: s.quiet.map((q) => ({ ...q, at: round(q.at) })),
  };
  await writeFile(`public/places/${d.id}.json`, JSON.stringify(out));
  console.log(d.id, out.buildings.length, 'buildings', out.quiet.length, 'quiet places');
}
await vite.close();
