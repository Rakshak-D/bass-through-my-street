import { metres, type Cell } from './sim/geo';
import type { SpeakerSize } from './sim/loudness';
import { DELAY_S, SPACING_M, towards } from './sim/rig';
import type { Floor, Reading } from './sim/street';

/** One way to run the party: where everything stands and how loud it is. */
export interface Setup { reading: Reading; floor: Floor; /** Extra drive for the speakers, in dB. */ lift: number; /** How loud the party is, in dB below full. */ bass: number }

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const compass = (heading: number) => POINTS[Math.round(heading / 45) % 8]!;
const whole = (n: number) => `${Math.round(n)}`;
/** One decimal below ten, or "0 dB" would hide a real change. */
export const decibels = (n: number) => (n < 9.95 ? n.toFixed(1).replace(/\.0$/, '') : whole(n));

/** What changed on the dance floor, in dB. Extra drive only makes up for the new direction and place, so it does not count. */
export const floorChange = (before: Setup, after: Setup) => after.bass - before.bass;
export const floorSays = (change: number) => (Math.abs(change) < 0.1 ? 'Dance floor unchanged.' : `Dance floor ${decibels(Math.abs(change))} dB ${change < 0 ? 'quieter' : 'louder'}.`);

/** What to do, in words a cousin with a hired sound system can follow. */
export function steps(before: Setup, after: Setup, size: SpeakerSize): string[] {
  const out: string[] = [], [a, b]: [Cell, Cell] = [before.reading.speaker, after.reading.speaker], moved = metres(a, b), { heading } = after.reading;
  const many = size === 'party' ? 'speaker' : 'speakers';
  if (moved >= 1) out.push(`Move the ${many} ${whole(moved)} m ${compass(towards(a, b))}.`);
  if (metres(before.floor, after.floor) >= 2) out.push('Move the dance floor with them.');
  if (heading !== null && heading !== before.reading.heading) {
    out.push(`Face both speakers ${compass(heading)}, one ${SPACING_M} m behind the other.`);
    out.push(`On the back one: flip the polarity (Ø button) and add ${(DELAY_S * 1000).toFixed(1)} ms of delay.`);
  }
  const volume = after.bass + after.lift - before.bass - before.lift;
  if (Math.abs(volume) >= 0.5) out.push(`Turn the volume ${volume < 0 ? 'down' : 'up'} ${decibels(Math.abs(volume))} dB.`);
  return out;
}
