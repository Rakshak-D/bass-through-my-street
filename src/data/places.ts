import type { LngLat } from '../sim/geo';
import { loadStreet, type StreetData } from './tiles';

export interface Demo { id: string; name: string; center: LngLat }

export const DEMOS: Demo[] = [
  { id: 'indiranagar', name: 'Indiranagar, Bengaluru', center: [77.6412, 12.9719] },
  { id: 'dadar', name: 'Dadar, Mumbai', center: [72.8428, 19.0178] },
  { id: 'karol-bagh', name: 'Karol Bagh, Delhi', center: [77.1907, 28.6519] },
  { id: 'shivamogga', name: 'Shivamogga', center: [75.5681, 13.9299] },
];

export async function openPlace(center: LngLat, signal?: AbortSignal): Promise<StreetData & { saved: boolean }> {
  const demo = DEMOS.find((d) => Math.hypot(d.center[0] - center[0], d.center[1] - center[1]) < 1e-5);
  if (demo) {
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}places/${demo.id}.json`, signal ? { signal } : {});
      if (r.ok) return { ...((await r.json()) as StreetData), saved: true };
    } catch (e) {
      if (signal?.aborted) throw e;
    }
  }
  return { ...(await loadStreet(center, signal)), saved: false };
}

export interface Found { title: string; detail: string; at: LngLat }

/** "12.97, 77.64" typed straight into the box. */
export function parseCoordinates(text: string): LngLat | null {
  const m = text.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? [lng, lat] : null;
}

export async function findStreet(text: string, near: LngLat, signal: AbortSignal): Promise<Found[]> {
  const typed = parseCoordinates(text);
  if (typed) return [{ title: 'Dropped pin', detail: `${typed[1]}, ${typed[0]}`, at: typed }];
  try {
    return await photon(text, near, signal);
  } catch (e) {
    if (signal.aborted) throw e;
    return nominatim(text, signal);
  }
}

async function photon(text: string, near: LngLat, signal: AbortSignal): Promise<Found[]> {
  const q = new URLSearchParams({ q: text, limit: '5', lang: 'en', lat: `${near[1]}`, lon: `${near[0]}` });
  const r = await fetch(`https://photon.komoot.io/api/?${q}`, { signal });
  if (!r.ok) throw new Error(`Search answered ${r.status}`);
  const j = (await r.json()) as { features: { geometry: { coordinates: LngLat }; properties: Record<string, string> }[] };
  return j.features.map(({ geometry, properties: p }) => ({
    title: p['name'] ?? p['street'] ?? p['city'] ?? 'Unnamed place',
    detail: [...new Set([p['district'], p['city'], p['state'], p['country']].filter(Boolean))].join(', '),
    at: geometry.coordinates,
  }));
}

async function nominatim(text: string, signal: AbortSignal): Promise<Found[]> {
  const q = new URLSearchParams({ q: text, format: 'jsonv2', limit: '5' });
  const r = await fetch(`https://nominatim.openstreetmap.org/search?${q}`, { signal });
  if (!r.ok) throw new Error(`Search answered ${r.status}`);
  const j = (await r.json()) as { name: string; display_name: string; lon: string; lat: string }[];
  return j.map((p) => ({ title: p.name || p.display_name.split(',')[0]!, detail: p.display_name, at: [Number(p.lon), Number(p.lat)] }));
}
