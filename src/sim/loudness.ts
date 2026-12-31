/**
 * Turns relative level into plain words. The speaker outputs and the window
 * figures are typical values, not measurements, so the app shows words and
 * differences, never a certified decibel reading.
 */
export const SPEAKERS = {
  party: { label: 'House party', bassAt1m: 100 },
  dj: { label: 'DJ speakers', bassAt1m: 112 },
  wedding: { label: 'Wedding stack', bassAt1m: 124 },
} as const;
export type SpeakerSize = keyof typeof SPEAKERS;

export const WINDOW_LOSS = { open: 10, closed: 18 } as const;
export type WindowState = keyof typeof WINDOW_LOSS;

export const SLEEP_LIMIT = 60;
/** Between this and the line nobody counts as awake, but a person in bed still stirs. */
export const STIR_LIMIT = 48;
export const BANDS = [
  { from: 75, key: 'shake', label: 'Shakes the room' },
  { from: SLEEP_LIMIT, key: 'awake', label: 'Hard to sleep' },
  { from: STIR_LIMIT, key: 'thump', label: 'Dull thump' },
  { from: -Infinity, key: 'calm', label: 'Barely there' },
] as const;
export type Band = (typeof BANDS)[number];

export const inRoom = (relative: number, size: SpeakerSize, window: WindowState) =>
  SPEAKERS[size].bassAt1m + relative - WINDOW_LOSS[window];
export const bandOf = (db: number): Band => BANDS.find((b) => db >= b.from)!;
