import type { StreetData } from '../data/tiles';
import { makeFrame, type Frame, type LngLat } from './geo';

/** How far it is to the straight piece of road from `a` to `b`, in metres, and how far along that piece (0 to 1) its nearest spot lies. */
function reach(from: LngLat, a: LngLat, b: LngLat, { kx, ky }: Frame) {
  const ax = (a[0] - from[0]) * kx, ay = (a[1] - from[1]) * ky, dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky;
  const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  return { t, d: Math.hypot(ax + dx * t, ay + dy * t) };
}

/** The nearest spot on a proper road: that is where a speaker would be, and where the waves have room to show. */
export function onRoad(data: StreetData, from: LngLat, within = 70): LngLat | null {
  const frame = makeFrame(from);
  let best: LngLat | null = null, bestScore = Infinity;
  for (const { kind, width, line } of data.roads) {
    if (kind === 'rail' || width < 7) continue;
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i]!, line[i + 1]!], { t, d } = reach(from, a, b, frame);
      // A wider road is worth walking a little further for.
      const score = d - width * 2.5;
      if (d < within && score < bestScore) { bestScore = score; best = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
    }
  }
  return best;
}

/** The road a place stands on: the nearest one with a name, measured to the road itself and not to its corners, which can be hundreds of metres apart. Null when none is near enough to be its address. */
export function roadName(data: StreetData, from: LngLat, within = 60) {
  const frame = makeFrame(from);
  let best: string | null = null, bestD = within;
  for (const { text, line } of data.names) for (let i = 0; i + 1 < line.length; i++) {
    const { d } = reach(from, line[i]!, line[i + 1]!, frame);
    if (d < bestD) { bestD = d; best = text; }
  }
  return best;
}
