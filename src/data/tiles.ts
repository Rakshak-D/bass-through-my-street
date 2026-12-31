import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { SIZE_M, type LngLat } from '../sim/geo';
import type { Building } from '../sim/raster';
import { own, stitch, type Piece } from './edges';

const TILEJSON = 'https://tiles.openfreemap.org/planet';
const ZOOM = 14;
/** How far the city is drawn, and how far it stands up in 3D, in metres. */
export const CITY_M = 1000;
export const TALL_M = 520;

export type PlaceKind = 'hospital' | 'school' | 'worship';
export interface QuietPlace { kind: PlaceKind; name: string; at: LngLat }
export type RoadKind = 'lane' | 'main' | 'rail';
export interface Road { kind: RoadKind; width: number; line: LngLat[] }
export interface StreetData {
  center: LngLat;
  /** Inside the simulated square. */
  buildings: Building[];
  /** Around it: drawn, but silent. */
  neighbours: Building[];
  flat: LngLat[][][];
  green: LngLat[][][];
  water: LngLat[][][];
  roads: Road[];
  names: { text: string; line: LngLat[] }[];
  quiet: QuietPlace[];
  /** Shops, halls and offices with a name on the map. */
  known: { name: string; at: LngLat; hall: boolean }[];
  /** Map tiles that would not load, out of how many. Zero means the street is whole. */
  missing: number;
}

const KINDS: Record<string, PlaceKind> = {
  hospital: 'hospital', clinic: 'hospital', school: 'school', college: 'school',
  kindergarten: 'school', university: 'school', place_of_worship: 'worship',
};
const ROADS: Record<string, [RoadKind, number]> = {
  motorway: ['main', 18], trunk: ['main', 17], primary: ['main', 15], secondary: ['main', 13], tertiary: ['main', 10],
  minor: ['lane', 7], service: ['lane', 4], track: ['lane', 3], path: ['lane', 2], rail: ['rail', 3],
};

/** Named things that are not buildings. */
const BESIDE = new Set(['bus', 'railway', 'park', 'parking', 'gate', 'atm', 'playground', 'pitch', 'swimming_pool', 'entrance']);
const n14 = 2 ** ZOOM;
/** Map tiles are stretched without end towards the poles: one street there would take hundreds of them. */
const LAST_LAT = 80;
export const TOO_FAR = 'Streets this close to a pole are not on this map.';
/** East of the date line x runs on past the last column, so a street there stays in one piece. `tileBytes` asks for the real column. */
export function tilesAround([lng, lat]: LngLat, halfMetres = SIZE_M / 2) {
  const dLat = halfMetres / 110_574;
  const dLng = halfMetres / (111_320 * Math.cos((lat * Math.PI) / 180));
  const tx = (l: number) => Math.floor(((l + 180) / 360) * n14);
  const ty = (l: number) => Math.max(0, Math.min(n14 - 1, Math.floor(((1 - Math.asinh(Math.tan((l * Math.PI) / 180)) / Math.PI) / 2) * n14)));
  const out: { x: number; y: number }[] = [];
  for (let x = tx(lng - dLng); x <= tx(lng + dLng); x++)
    for (let y = ty(lat + dLat); y <= ty(lat - dLat); y++) out.push({ x, y });
  return out;
}

/** Longer than this and the map is not coming. Saying so beats a page that waits for ever. */
const PATIENCE = 9000;
/** Nobody else has the tiles that come with the app, so on a slow line it pays to wait for them. */
const OWN_PATIENCE = 30_000;
let template: Promise<string> | null = null;
function tileTemplate() {
  template ??= fetch(TILEJSON, { signal: AbortSignal.timeout(PATIENCE) })
    .then((r) => { if (!r.ok) throw new Error(`Map service answered ${r.status}`); return r.json(); })
    .then((j: { tiles?: string[] }) => { if (!j.tiles?.[0]) throw new Error('The map service gave no tiles.'); return j.tiles[0]; })
    .catch((e) => { template = null; throw e; });
  return template;
}

/** Tiles shipped with the app, so the demo streets never depend on anyone's server. */
let saved: Promise<Set<string>> | null = null;
const savedTiles = () => (saved ??= fetch(`${import.meta.env.BASE_URL}tiles/index.json`, { signal: AbortSignal.timeout(OWN_PATIENCE) })
  .then((r) => { if (!r.ok) throw new Error('No saved list.'); return r.json(); }).then((l: string[]) => new Set(l)).catch(() => { saved = null; return new Set<string>(); }));

/** Asks again, twice, when a server is busy or stumbles. Anything else is a real answer. */
async function politely(url: string, patience = PATIENCE): Promise<Uint8Array> {
  for (let go = 0; ; go++) {
    const r = await fetch(url, { signal: AbortSignal.timeout(patience) });
    if (r.ok) return new Uint8Array(await r.arrayBuffer());
    if (go === 2 || !(r.status === 429 || r.status >= 500)) throw new Error(`Map tile answered ${r.status}`);
    const asked = Number(r.headers.get('retry-after'));
    await new Promise((ok) => setTimeout(ok, Math.min(3000, asked > 0 ? asked * 1000 : 400 * 3 ** go)));
  }
}

const cache = new Map<string, Promise<Uint8Array>>();
function tileBytes(column: number, y: number) {
  const x = ((column % n14) + n14) % n14;
  const key = `${x}-${y}`;
  let job = cache.get(key);
  if (!job) {
    const mine = () => politely(`${import.meta.env.BASE_URL}tiles/${key}.bin`, OWN_PATIENCE).then((b) => { if (!readable(b)) throw new Error('A saved tile is broken.'); return b; });
    const theirs = async () => politely((await tileTemplate()).replace('{z}', `${ZOOM}`).replace('{x}', `${x}`).replace('{y}', `${y}`)).then((b) => { if (!readable(b)) throw new Error('That was not a map tile.'); return b; });
    // Saved tiles first. If one is broken the map service has it, and if the service is down it may still be saved.
    job = savedTiles().then((list) => (list.has(key) ? mine().catch(theirs) : theirs().catch((e) => (list.size ? Promise.reject(e) : mine().catch(() => Promise.reject(e))))));
    job.catch(() => cache.delete(key));
    cache.set(key, job);
    if (cache.size > 24) cache.delete(cache.keys().next().value!);
  }
  return job;
}
/** A café's sign-in page also answers "OK". */
function readable(b: Uint8Array) {
  try { return !b.length || Object.keys(new VectorTile(new PbfReader(b)).layers).length > 0; } catch { return false; }
}

/** The map itself would not come. The saved streets still will. */
export class NoMap extends Error {}

export async function loadStreet(center: LngLat): Promise<StreetData> {
  if (Math.abs(center[1]) > LAST_LAT) throw new Error(TOO_FAR);
  const tiles = tilesAround(center, CITY_M), got = await Promise.allSettled(tiles.map(({ x, y }) => tileBytes(x, y)));
  const [here] = tilesAround(center, 0), middle = got[tiles.findIndex((t) => t.x === here!.x && t.y === here!.y)]!;
  // Without the piece you are standing on there is no street to show.
  if (middle.status === 'rejected') throw new NoMap((middle.reason as Error).message);
  return assemble(center, tiles.flatMap(({ x, y }, i) => { const g = got[i]!; return g.status === 'fulfilled' ? [{ x, y, bytes: g.value }] : []; }), got.filter((g) => g.status === 'rejected').length);
}

/** Puts map tiles together into one street, with every building counted once. */
export function assemble(center: LngLat, tiles: { x: number; y: number; bytes: Uint8Array }[], missing = 0): StreetData {
  const out: StreetData = { center, buildings: [], neighbours: [], flat: [], green: [], water: [], roads: [], names: [], quiet: [], known: [], missing };
  const pieces: Piece[] = [], place = near(center);
  for (const { x, y, bytes } of tiles) decode(bytes, x, y, out, pieces);
  for (const group of stitch(pieces)) {
    const parts = group.map((i) => pieces[i]!), all = parts.map((p) => place(p.rings[0]!));
    const far = Math.min(...all.map((a) => a.near)), square = Math.min(...all.map((a) => a.square));
    if (far >= CITY_M) continue;
    const [first, ...more] = parts.map((p) => p.rings), b: Building = { rings: first!, height: Math.max(...parts.map((p) => p.height)), ...(more.length ? { more } : {}) };
    if (square < SIZE_M / 2) out.buildings.push(b);
    else if (far < TALL_M) out.neighbours.push(b);
    else out.flat.push(first!, ...more);
  }
  const once = <T,>(list: T[], key: (t: T) => string) => { const seen = new Set<string>(); return list.filter((t) => { const k = key(t); return !seen.has(k) && seen.add(k); }); };
  out.quiet = once(out.quiet, (q) => `${q.kind}|${q.name || q.at.map((v) => v.toFixed(5)).join()}`);
  out.known = once(out.known, (k) => `${k.name}|${k.at.map((v) => v.toFixed(5)).join()}`);
  return out;
}

/** How far a line is from the middle: as the crow flies, and as a square measures it. */
function near([lng0, lat0]: LngLat) {
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  return (line: LngLat[]) => {
    let w = Infinity, e = -Infinity, s = Infinity, n = -Infinity;
    for (const [lng, lat] of line) { w = Math.min(w, lng); e = Math.max(e, lng); s = Math.min(s, lat); n = Math.max(n, lat); }
    const dx = Math.max((w - lng0) * kx, (lng0 - e) * kx, 0), dy = Math.max((s - lat0) * 110_574, (lat0 - n) * 110_574, 0);
    return { near: Math.hypot(dx, dy), square: Math.max(dx, dy) };
  };
}

function decode(bytes: Uint8Array, tx: number, ty: number, out: StreetData, pieces: Piece[]) {
  const tile = new VectorTile(new PbfReader(bytes));
  const [lng0, lat0] = out.center;
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  /** Reads one layer, converting only the features that reach the drawn city. */
  const each = (name: string, use: (f: VectorTileFeature, rings: LngLat[][], near: number, shape: { x: number; y: number }[][], toMap: (x: number, y: number) => LngLat) => void) => {
    const layer = tile.layers[name];
    for (let i = 0; layer && i < layer.length; i++) {
      const f = layer.feature(i);
      const size = f.extent * n14;
      const toMap = (x: number, y: number): LngLat => [
        ((x + f.extent * tx) / size) * 360 - 180,
        (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + f.extent * ty)) / size))) * 180) / Math.PI,
      ];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const shape = f.loadGeometry();
      for (const ring of shape) for (const p of ring) {
        if (p.x < x0) x0 = p.x;
        if (p.x > x1) x1 = p.x;
        if (p.y < y0) y0 = p.y;
        if (p.y > y1) y1 = p.y;
      }
      const a = toMap(x0, y1), b = toMap(x1, y0);
      const dx = Math.max((a[0] - lng0) * kx, (lng0 - b[0]) * kx, 0);
      const dy = Math.max((a[1] - lat0) * 110_574, (lat0 - b[1]) * 110_574, 0);
      const near = Math.hypot(dx, dy);
      if (near < CITY_M) use(f, shape.map((r) => r.map((p) => toMap(p.x, p.y))), near, shape, toMap);
    }
  };
  // One feature can hold every building in the tile, so each outline is placed on its own.
  const reach = near(out.center), close = (line: LngLat[]) => reach(line).near < CITY_M;
  each('building', (f, _, __, shape, toMap) => {
    const height = Math.min(200, Math.max(3, Number(f.properties['render_height']) || 6));
    for (const rings of split(shape.map((r) => r.map((p): [number, number] => [p.x, p.y])))) {
      const piece = own(rings, height, f.extent, tx, ty);
      if (piece) pieces.push({ ...piece, rings: piece.rings.map((r) => r.map(([x, y]) => toMap(x, y))) });
    }
  });
  const nearby = (rings: LngLat[][]) => split(rings).filter((shape) => close(shape[0]!));
  each('landcover', (f, rings) => { if (['grass', 'wood'].includes(String(f.properties['class']))) out.green.push(...nearby(rings)); });
  each('park', (f, rings) => { if (f.type === 3) out.green.push(...nearby(rings)); });
  each('water', (_, rings) => out.water.push(...nearby(rings)));
  each('transportation', (f, lines) => {
    const road = ROADS[String(f.properties['class'])];
    if (road && f.type === 2) for (const line of lines) if (line.length > 1 && close(line)) out.roads.push({ kind: road[0], width: road[1], line });
  });
  each('transportation_name', (f, lines) => {
    const text = String(f.properties['name:en'] ?? f.properties['name'] ?? '');
    if (text && f.type === 2) for (const line of lines) if (close(line)) out.names.push({ text, line });
  });
  each('poi', (f, points, near) => {
    const kind = KINDS[String(f.properties['subclass'])] ?? KINDS[String(f.properties['class'])];
    const at = points[0]?.[0], name = String(f.properties['name:en'] ?? f.properties['name'] ?? '');
    if (name && at && near < SIZE_M / 2 && !BESIDE.has(String(f.properties['class']))) out.known.push({ name, at, hall: ['community_centre', 'events_venue', 'nightclub'].includes(String(f.properties['subclass'])) });
    if (kind && at && near < SIZE_M / 2) out.quiet.push({ kind, at, name });
  });
}

/** Tile polygons list outer rings and holes together; winding tells them apart. */
function split(rings: LngLat[][]): LngLat[][][] {
  const out: LngLat[][][] = [];
  let outer = 0;
  for (const ring of rings) {
    let area = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += (ring[j]![0] - ring[i]![0]) * (ring[j]![1] + ring[i]![1]);
    if (!area) continue;
    outer ||= Math.sign(area);
    if (Math.sign(area) === outer) out.push([ring]);
    else out.at(-1)!.push(ring);
  }
  return out;
}
