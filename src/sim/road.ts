import type { StreetData } from '../data/tiles';
import type { LngLat } from './geo';

/** The nearest spot on a proper road: that is where a speaker would be, and where the waves have room to show. */
export function onRoad(data: StreetData, from: LngLat, within = 70): LngLat | null {
  const kx = 111_320 * Math.cos((from[1] * Math.PI) / 180), ky = 110_574;
  let best: LngLat | null = null, bestScore = Infinity;
  for (const { kind, width, line } of data.roads) {
    if (kind === 'rail' || width < 7) continue;
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i]!, line[i + 1]!];
      const ax = (a[0] - from[0]) * kx, ay = (a[1] - from[1]) * ky, dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky;
      const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(ax + dx * t, ay + dy * t);
      // A wider road is worth walking a little further for.
      const score = d - width * 2.5;
      if (d < within && score < bestScore) { bestScore = score; best = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
    }
  }
  return best;
}

export function roadName(data: StreetData, [lng, lat]: LngLat) {
  let best: string | null = null, bestD = Infinity;
  for (const { text, line } of data.names) for (const p of line) {
    const d = (p[0] - lng) ** 2 + (p[1] - lat) ** 2;
    if (d < bestD) { bestD = d; best = text; }
  }
  return best;
}
