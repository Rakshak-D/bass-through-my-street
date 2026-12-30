// Builds public/places.txt, the search index that ships with the app.
// Data: GeoNames (https://www.geonames.org), CC BY 4.0.
// Usage: node scripts/make-places.mjs <folder with IN.txt, cities15000.txt, admin1.txt>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const rows = (f) => readFileSync(join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => l.split('\t'));
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’`]/g, "'").trim();
const states = new Map(rows('admin1.txt').map(([code, name]) => [code, plain(name)]));
const countries = new Intl.DisplayNames(['en'], { type: 'region' });
const kind = (r) => ({ name: plain(r[1]), lat: +r[4], lng: +r[5], code: r[7], country: r[8], state: states.get(`${r[8]}.${r[10]}`) ?? '', pop: +r[14] });
const km = (a, b) => Math.hypot((a.lat - b.lat) * 110.6, (a.lng - b.lng) * 111.3 * Math.cos((a.lat * Math.PI) / 180));

const india = rows('IN.txt').filter((r) => r[6] === 'P' && !['PPLQ', 'PPLH', 'PPLW'].includes(r[7])).map(kind).filter((p) => p.name.length > 2);
const big = india.filter((p) => p.pop >= 250_000 && p.code !== 'PPLX').sort((a, b) => b.pop - a.pop);
const out = [];
for (const p of india) {
  let city = null, best = Infinity, centred = 0;
  if (p.pop < 250_000 || p.code === 'PPLX') for (const c of big) {
    const d = km(p, c), reach = c.pop > 3e6 ? 26 : c.pop > 1e6 ? 17 : 8;
    // Lean towards the bigger city, so Bandra belongs to Mumbai and not to a suburb.
    if (d < reach && d / Math.sqrt(c.pop) < best) { best = d / Math.sqrt(c.pop); city = c; centred = 1 - d / reach; }
  }
  if (city) out.push({ ...p, area: city.name, weight: Math.max(p.code === 'PPLX' ? 60_000 : 9000, Math.min(p.pop, 400_000)) + (city.pop / 400) * (0.5 + 2 * centred) });
  else if (p.pop >= 5000) out.push({ ...p, area: p.state, weight: p.pop });
}
for (const p of rows('cities15000.txt').map(kind)) if (p.country !== 'IN' && p.pop >= 100_000) out.push({ ...p, area: countries.of(p.country) ?? p.state, weight: p.pop / 6 });
out.sort((a, b) => b.weight - a.weight);
const seen = new Map();
const kept = out.filter((p) => {
  const key = p.name.toLowerCase();
  const same = seen.get(key) ?? [];
  if (same.some((q) => km(p, q) < 6)) return false;
  seen.set(key, [...same, p]);
  return true;
});
const text = kept.map((p) => [p.name, p.area === p.name ? p.state : p.area, p.lat.toFixed(4), p.lng.toFixed(4), Math.round(Math.log2(p.weight + 1) * 4)].join('\t')).join('\n');
writeFileSync('public/places.txt', text);
console.log(kept.length, 'places,', Math.round(text.length / 1024), 'KB');
