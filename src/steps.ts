import { metres, type Cell } from './sim/geo';
import { SLEEP_LIMIT, inRoom, type SpeakerSize } from './sim/loudness';
import { DELAY_S, SPACING_M, towards } from './sim/rig';
import { WORSE, type Floor, type Reading } from './sim/street';

/** One way to run the party: where everything stands and how loud it is. */
export interface Setup { reading: Reading; floor: Floor; /** Extra drive for the speakers, in dB. */ lift: number; /** How loud the party is, in dB below full. */ bass: number }

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const compass = (heading: number) => POINTS[Math.round(heading / 45) % 8]!;
const whole = (n: number) => `${Math.round(n)}`;
/** One decimal below ten, or "0 dB" would hide a real change. */
export const decibels = (n: number) => (n < 9.95 ? n.toFixed(1).replace(/\.0$/, '') : whole(n));

/** What changed on the dance floor on average, in dB. One spot on it can still change more. Extra drive only makes up for the new direction and place, so it does not count. */
export const floorChange = (before: Setup, after: Setup) => after.bass - before.bass;
export const floorSays = (change: number) => (Math.abs(change) < 0.1 ? 'Dance floor: same average loudness.' : `Dance floor ${decibels(Math.abs(change))} dB ${change < 0 ? 'quieter' : 'louder'}.`);
/** The same for one bedroom's plan. That one may cost the party something, so it says what the loss is for. */
export const tradeSays = (change: number) => (change > -0.1 ? floorSays(change) : `For this bedroom the party gives up ${decibels(-change)} dB on the dance floor.`);

/** Who stays awake and gets clearly louder. A plan that lets many sleep can do that to a few, and it has to say so. Empty when there is nobody. */
export function louderSays(before: Setup, after: Setup, size: SpeakerSize): string {
  const room = (s: Setup, i: number) => inRoom(s.reading.level[i]!, size, 'open') + s.bass + s.lift;
  const up = [...before.reading.level.keys()].filter((i) => Math.min(room(before, i), room(after, i)) >= SLEEP_LIMIT).map((i) => room(after, i) - room(before, i)).filter((d) => d >= WORSE);
  return up.length ? `${up.length === 1 ? '1 building stays awake and gets' : `${up.length} buildings stay awake and get`} louder, ${up.length === 1 ? 'by' : 'up to'} ${decibels(Math.max(...up))} dB.` : '';
}

/** What the plan asks for and what it leaves alone. The steps say everything else. Only turned down, the party needs no such line. */
export function needs(before: Setup, after: Setup): string {
  const { heading, speaker } = after.reading, moved = metres(before.reading.speaker, speaker) >= 1 || heading !== before.reading.heading;
  return [heading !== null && 'You need two bass speakers.', moved && metres(before.floor, after.floor) < 2 && 'The dance floor stays where it is.'].filter(Boolean).join(' ');
}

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
  // Always measured from full, never from the slider: whoever sets the sound up has not seen the slider.
  const level = (s: Setup) => s.bass + s.lift, total = level(after);
  if (total <= -0.5) out.push(`Set the bass ${decibels(-total)} dB below full volume.`);
  // Not a louder party: the extra only makes up for what this setup loses on the way to the dancers.
  else if (total >= 0.5) out.push(`Set the bass ${decibels(total)} dB above full volume: ${heading === null ? 'less reaches the dancers there' : 'the pair is weaker in front'}.`);
  else if (Math.abs(level(before)) >= 0.5) out.push('Leave the bass at full volume.');
  return out;
}
