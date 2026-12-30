import type { LngLat } from '../sim/geo';

export interface Demo { name: string; center: LngLat }

export const DEMOS: Demo[] = [
  { name: 'Indiranagar, Bengaluru', center: [77.6412, 12.9719] },
  { name: 'Dadar, Mumbai', center: [72.8405, 19.0225] },
  { name: 'Karol Bagh, Delhi', center: [77.188, 28.644] },
  { name: 'Shivamogga', center: [75.5681, 13.9299] },
];

export interface Found { title: string; detail: string; at: LngLat; kind?: 'city' | 'area' | 'road' | 'past' | 'more' | 'hall' | 'home' }

/** "12.97, 77.64" typed straight into the box. */
export function parseCoordinates(text: string): LngLat | null {
  const m = text.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? [lng, lat] : null;
}

/** Search services get the town, not the doorstep: one decimal is about 11 km, two about 1 km. */
const about = ([lng, lat]: LngLat, digits: number) => [['lat', lat.toFixed(digits)], ['lon', lng.toFixed(digits)]];

/** Where a party with a wedding stack really happens. */
const HALLS = ['events_venue', 'community_centre', 'nightclub', 'conference_centre'];
/** Maps spell some names out in full. */
const LONG: [RegExp, string][] = [[/\bmg road\b/i, 'Mahatma Gandhi Road'], [/\bjp nagar\b/i, 'J P Nagar'], [/\bcp\b/i, 'Connaught Place']];

interface Answer { features: { geometry: { coordinates: LngLat }; properties: Record<string, string> }[] }
const read = (j: Answer): Found[] => j.features.filter(({ properties: p }) => p['osm_value'] !== 'bus_stop').map(({ geometry, properties: p }) => ({
    title: p['name'] ?? p['street'] ?? p['city'] ?? 'Unnamed place',
    detail: [...new Set([p['district'], p['city'], p['state'], p['country']].filter(Boolean))].join(', '),
    at: geometry.coordinates,
    kind: HALLS.includes(p['osm_value'] ?? '') ? 'hall' as const : p['osm_key'] === 'highway' ? 'road' as const : 'area' as const,
  }));
async function photon(path: string, q: string[][], signal: AbortSignal) {
  const r = await fetch(`https://photon.komoot.io/${path}?${new URLSearchParams(q)}`, { signal });
  if (!r.ok) throw new Error(`Search answered ${r.status}`);
  return read((await r.json()) as Answer);
}

export function askPhoton(text: string, near: LngLat, signal: AbortSignal): Promise<Found[]> {
  const full = LONG.reduce((t, [short, long]) => t.replace(short, long), text);
  return photon('api/', [['q', full], ['limit', '8'], ['lang', 'en'], ...about(near, 1)], signal);
}

/** Wedding and party halls around a street, nearest first. */
export async function askHalls(near: LngLat, signal: AbortSignal): Promise<Found[]> {
  const found = await photon('reverse', [...about(near, 2), ['radius', '4'], ['limit', '10'], ['lang', 'en'], ['osm_tag', 'amenity:events_venue']], signal);
  const wed = (f: Found) => Number(/kaly|mandap|mantap|wedding|party|banquet|marriage|function|convention|sabha/i.test(f.title));
  return found.sort((a, b) => wed(b) - wed(a)).map((f) => ({ ...f, kind: 'hall' as const }));
}

export async function askNominatim(text: string, signal: AbortSignal): Promise<Found[]> {
  const q = new URLSearchParams({ q: text, format: 'jsonv2', limit: '5' });
  const r = await fetch(`https://nominatim.openstreetmap.org/search?${q}`, { signal });
  if (!r.ok) throw new Error(`Search answered ${r.status}`);
  const j = (await r.json()) as { name: string; display_name: string; lon: string; lat: string }[];
  return j.map((p) => ({ title: p.name || p.display_name.split(',')[0]!, detail: p.display_name, at: [Number(p.lon), Number(p.lat)], kind: 'road' as const }));
}
