import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { SIZE_M, type LngLat } from '../sim/geo';
import type { Building } from '../sim/raster';

const TILEJSON = 'https://tiles.openfreemap.org/planet';
const ZOOM = 14;

export type PlaceKind = 'hospital' | 'school' | 'worship';
export interface QuietPlace { kind: PlaceKind; name: string; at: LngLat }
export interface StreetData { center: LngLat; buildings: Building[]; quiet: QuietPlace[] }

const KINDS: Record<string, PlaceKind> = {
  hospital: 'hospital', clinic: 'hospital', school: 'school', college: 'school',
  kindergarten: 'school', university: 'school', place_of_worship: 'worship',
};

export function tilesAround([lng, lat]: LngLat, halfMetres = SIZE_M / 2) {
  const dLat = halfMetres / 110_574;
  const dLng = halfMetres / (111_320 * Math.cos((lat * Math.PI) / 180));
  const n = 2 ** ZOOM;
  const tx = (l: number) => Math.floor(((l + 180) / 360) * n);
  const ty = (l: number) => {
    const r = (l * Math.PI) / 180;
    return Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n);
  };
  const out: { x: number; y: number }[] = [];
  for (let x = tx(lng - dLng); x <= tx(lng + dLng); x++)
    for (let y = ty(lat + dLat); y <= ty(lat - dLat); y++) out.push({ x, y });
  return out;
}

let template: Promise<string> | null = null;
function tileTemplate() {
  template ??= fetch(TILEJSON)
    .then((r) => { if (!r.ok) throw new Error(`Map service answered ${r.status}`); return r.json(); })
    .then((j: { tiles: string[] }) => j.tiles[0]!)
    .catch((e) => { template = null; throw e; });
  return template;
}

export async function loadStreet(center: LngLat, signal?: AbortSignal): Promise<StreetData> {
  const url = await tileTemplate();
  const parts = await Promise.all(tilesAround(center).map(async ({ x, y }) => {
    const r = await fetch(url.replace('{z}', `${ZOOM}`).replace('{x}', `${x}`).replace('{y}', `${y}`), signal ? { signal } : {});
    if (!r.ok) throw new Error(`Map tile answered ${r.status}`);
    return decode(new Uint8Array(await r.arrayBuffer()), x, y, center);
  }));
  const seen = new Set<string>();
  return {
    center,
    buildings: parts.flatMap((p) => p.buildings),
    quiet: parts.flatMap((p) => p.quiet).filter((q) => {
      const key = `${q.kind}|${q.name}`;
      return !seen.has(key) && seen.add(key);
    }),
  };
}

export function decode(bytes: Uint8Array, x: number, y: number, center: LngLat): Omit<StreetData, 'center'> {
  const tile = new VectorTile(new PbfReader(bytes));
  const reachLat = (SIZE_M / 2 + 30) / 110_574;
  const reachLng = (SIZE_M / 2 + 30) / (111_320 * Math.cos((center[1] * Math.PI) / 180));
  const near = ([lng, lat]: LngLat) => Math.abs(lng - center[0]) < reachLng && Math.abs(lat - center[1]) < reachLat;
  const buildings: Building[] = [];
  const quiet: QuietPlace[] = [];
  const layer = tile.layers['building'];
  for (let i = 0; layer && i < layer.length; i++) {
    const f = layer.feature(i);
    const g = f.toGeoJSON(x, y, ZOOM).geometry;
    const polygons = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    const height = Math.min(200, Math.max(3, Number(f.properties['render_height']) || 6));
    for (const rings of polygons as LngLat[][][]) if (rings[0]?.some(near)) buildings.push({ rings, height });
  }
  const pois = tile.layers['poi'];
  for (let i = 0; pois && i < pois.length; i++) {
    const f = pois.feature(i);
    const kind = KINDS[String(f.properties['subclass'])] ?? KINDS[String(f.properties['class'])];
    const g = f.toGeoJSON(x, y, ZOOM).geometry;
    if (!kind || g.type !== 'Point') continue;
    const at = g.coordinates as LngLat;
    if (near(at)) quiet.push({ kind, at, name: String(f.properties['name:en'] ?? f.properties['name'] ?? '') });
  }
  return { buildings, quiet };
}
