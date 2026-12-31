import { bandOf } from './sim/loudness';

/** Where the numbers on screen come from: full waves, a quick guess, nothing yet, or an engine that gave up. */
export type Basis = 'waves' | 'guess' | 'nothing' | 'failed';
export type Known = 'empty' | 'off' | 'lost' | 'wait' | 'clear' | 'awake';

/**
 * What may be said about a whole street. People are only called asleep with the music off:
 * the line at 60 dB is an estimate, and a building that is not on the map cannot be counted.
 */
export function knowledge(mapped: number, on: boolean, basis: Basis, awake: number): Known {
  if (!mapped) return 'empty';
  if (!on) return 'off';
  if (basis === 'failed') return 'lost';
  // A guess may count homes, but it is not enough to clear them all.
  if (basis === 'nothing' || (basis === 'guess' && !awake)) return 'wait';
  return awake ? 'awake' : 'clear';
}

/** The dock's words where there is no count. Short lines, because a phone gives them half its width. */
export const TALLY: Record<Exclude<Known, 'awake'>, string> = {
  empty: 'No buildings<br>mapped here', off: 'Everyone is asleep', lost: 'Could not count.<br>Move the speaker.',
  wait: 'Working it out…', clear: 'No building<br>over the line',
};
export const UNMAPPED = 'No buildings are mapped here, so I cannot tell who would wake. Add them first.';
/** Fewer buildings than this and the map is surely missing some. */
export const FEW = 25;
export const buildings = (n: number) => `${n} ${n === 1 ? 'building' : 'buildings'}`;
/** The answer to "Save their sleep" when there is nobody to save. */
export const allClear = (mapped: number, missing: number) => (mapped < FEW || missing
  ? 'No building on this map is over the line, but the map has gaps. I cannot tell about the rest.'
  : 'No building is over the 60 dB line. That line is an estimate, so some people may still wake.');

/**
 * The verdict on one bedroom, for the music that plays now and the window as it is now. It stands beside
 * the drawing of the room, so both must say the same. Only a room where bass is barely there may promise sleep.
 */
export function roomSays(db: number, open: boolean, on: boolean): string {
  if (!on) return 'The music is off.';
  const how = { calm: 'They should sleep', thump: 'Below the line', awake: 'Too loud', shake: 'Too loud' }[bandOf(db).key];
  return `${how} with the window ${open ? 'open' : 'shut'}.`;
}

/** What a neighbour is told about a party that keeps their bedroom under the line. Under it is not yet good: only a room where bass is barely there earns the praise. */
export const underSays = (db: number) => (bandOf(db).key === 'calm'
  ? 'The bass barely reaches your bedroom. They planned it well.'
  : 'Your bedroom is under the 60 dB line, but a dull thump still comes in. “Save their sleep” looks for a quieter plan.');
