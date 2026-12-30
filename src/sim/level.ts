import { CELL, N } from './geo';

export const SOUND_SPEED = 343;
/** The octave band where a kick drum lives. */
export const BASS_HZ = 63;
const WAVELENGTH = SOUND_SPEED / BASS_HZ;
export const SPEAKER_HEIGHT = 2;

/** A listener on the first floor, or lower if the building is short. */
export const earHeight = (building: number) => Math.min(4.5, Math.max(1.5, building - 1));

/**
 * Bass lost while climbing over the rooftops between two points, in dB.
 * Builds the taut string over every roof on the way and applies the ISO 9613-2
 * screening formula. `skip` is the listener's own building.
 */
export function rooftopLoss(
  heights: Float32Array, ids: Int32Array, from: number, to: number,
  fromHeight: number, toHeight: number, skip = 0, n = N, stride = 1.5,
): number {
  const x0 = from % n, y0 = Math.floor(from / n), x1 = to % n, y1 = Math.floor(to / n);
  const cells = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(cells / stride));
  const total = cells * CELL;
  if (total < 1) return 0;
  const hull: [number, number][] = [[0, fromHeight]];
  const push = (d: number, h: number) => {
    while (hull.length > 1) {
      const [ax, ah] = hull[hull.length - 2]!;
      const [bx, bh] = hull[hull.length - 1]!;
      if ((bh - ah) * (d - ax) <= (h - ah) * (bx - ax)) hull.pop();
      else break;
    }
    hull.push([d, h]);
  };
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const i = Math.round(y0 + (y1 - y0) * t) * n + Math.round(x0 + (x1 - x0) * t);
    if (ids[i] !== 0 && ids[i] !== skip) push(t * total, heights[i]!);
  }
  push(total, toHeight);
  if (hull.length === 2) return 0;
  let path = 0;
  for (let i = 1; i < hull.length; i++)
    path += Math.hypot(hull[i]![0] - hull[i - 1]![0], hull[i]![1] - hull[i - 1]![1]);
  const extra = path - Math.hypot(total, toHeight - fromHeight);
  const gap = hull[hull.length - 2]![0] - hull[1]![0];
  const q = gap > 0.5 ? (5 * WAVELENGTH / gap) ** 2 : Infinity;
  const c3 = Number.isFinite(q) ? (1 + q) / (1 / 3 + q) : 1;
  return Math.min(gap > 0.5 ? 25 : 20, 10 * Math.log10(3 + (20 / WAVELENGTH) * c3 * extra));
}

/** Bass lost weaving through the streets, from the simulated energy against open air. */
export function streetLoss(energy: number, metresAway: number, openAir: number): number {
  if (!(energy > 0)) return 60;
  const loss = 10 * Math.log10(openAir / Math.max(metresAway, 1) / energy);
  return Math.min(60, Math.max(-6, loss));
}

/** Level relative to one metre from the speaker, along one route. */
export const relativeLevel = (metresAway: number, loss: number) => -20 * Math.log10(Math.max(metresAway, 1)) - loss;

/** Two separate routes add up as energy (ISO 9613-2, 7.4). In plain sight they are the same route, so it counts once. */
export const bothRoutes = (street: number, roof: number, inSight: boolean) =>
  inSight ? Math.max(street, roof) : 10 * Math.log10(10 ** (street / 10) + 10 ** (roof / 10));
