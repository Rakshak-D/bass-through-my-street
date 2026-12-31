import type { Cell } from './geo';
import { BASS_HZ, SOUND_SPEED } from './level';

/**
 * Two subwoofers working as a team. The one behind plays the same beat upside down and
 * a moment late, so behind the pair the two mostly cancel and in front they add up.
 */
export const SPACING_M = 1.4;
/** How long sound takes from one box to the other. */
export const DELAY_S = SPACING_M / SOUND_SPEED;
/** No two real boxes match perfectly. The one behind is taken to be 1 dB weaker, which limits how well they cancel. */
export const MISMATCH = 10 ** (-1 / 20);
/** Degrees clockwise from north to the direction the pair faces. `null` means both boxes stacked together, playing in every direction. */
export type Heading = number | null;

/** One place that pushes the air: where, how hard and how late. */
export interface Push { x: number; y: number; gain: number; delay: number }

/** Unit step on the grid for a heading. Row 0 is north. */
export const facing = (heading: number) => { const a = (heading * Math.PI) / 180; return { x: Math.sin(a), y: -Math.cos(a) }; };

export function pushes(at: Cell, heading: Heading, cell: number): Push[] {
  if (heading === null) return [{ x: at.x, y: at.y, gain: 1, delay: 0 }];
  const f = facing(heading), half = SPACING_M / 2 / cell;
  return [
    { x: at.x + f.x * half, y: at.y + f.y * half, gain: 0.5, delay: 0 },
    { x: at.x - f.x * half, y: at.y - f.y * half, gain: -0.5 * MISMATCH, delay: DELAY_S },
  ];
}

/**
 * Share of the pressure the pair sends at an angle from straight ahead, in open air, against the
 * same two boxes stacked. Averaged over the octave a kick drum fills, so no single tone decides.
 */
const TONES = [2 ** -0.4, 2 ** -0.2, 1, 2 ** 0.2, 2 ** 0.4].map((k) => k * BASS_HZ);
export function directivity(theta: number): number {
  let sum = 0;
  for (const hz of TONES) {
    // Behind-box phase: its own delay plus the longer way round, and turned upside down.
    const p = ((2 * Math.PI * hz * SPACING_M) / SOUND_SPEED) * (1 + Math.cos(theta));
    sum += (1 + MISMATCH ** 2 - 2 * MISMATCH * Math.cos(p)) / 4;
  }
  return Math.sqrt(sum / TONES.length);
}
/** The same in dB: about 0 ahead, far below zero behind. */
export const directivityDb = (from: Cell, to: Cell, heading: Heading) => {
  if (heading === null) return 0;
  const f = facing(heading), x = to.x - from.x, y = to.y - from.y, d = Math.hypot(x, y);
  return d < 1 ? 0 : 20 * Math.log10(directivity(Math.acos(Math.min(1, Math.max(-1, (f.x * x + f.y * y) / d)))));
};
/** The heading that looks from one place to another, and any angle brought back to 0 to 360. */
export const towards = (from: Cell, to: Cell) => turned((Math.atan2(to.x - from.x, from.y - to.y) * 180) / Math.PI);
export const turned = (heading: number) => ((heading % 360) + 360) % 360;
