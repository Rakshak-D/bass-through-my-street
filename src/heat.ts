import { BANDS, SLEEP_LIMIT } from './sim/loudness';

/** From here on it shakes the room. */
export const SHAKE = BANDS[0].from;
/**
 * In-room dB to colour, for the map, the poster and the scale. Lightness only ever rises, so it reads without hue.
 * It jumps where the bands begin, and a jump belongs to the louder side: purple sleeps, pink is awake, and orange up to cream shakes the room.
 */
export const HEAT: [number, string][] = [
  [34, '#46388a'], [48, '#593b9b'], [SLEEP_LIMIT, '#7f3a97'], [SLEEP_LIMIT, '#dc2b69'], [SHAKE, '#f4527a'], [SHAKE, '#ff7d33'], [86, '#ffbe3d'], [100, '#fff0bd'],
];

/** Awake before the plan and asleep now. */
export const SLEPT = '#5ca8db';

export const heat = (db: number) => {
  if (db <= HEAT[0]![0]) return HEAT[0]![1];
  for (let i = 1; i < HEAT.length; i++) {
    const [b, cb] = HEAT[i]!;
    if (db >= b) continue;
    const [a, ca] = HEAT[i - 1]!;
    const t = (db - a) / (b - a);
    const part = (hex: string, k: number) => parseInt(hex.slice(1 + k * 2, 3 + k * 2), 16);
    return `rgb(${[0, 1, 2].map((k) => Math.round(part(ca, k) + (part(cb, k) - part(ca, k)) * t)).join()})`;
  }
  return HEAT.at(-1)![1];
};
