/**
 * Turns relative level into plain words. The speaker outputs and the window
 * figures are typical values, not measurements, so the app shows words and
 * differences, never a certified decibel reading.
 */
export const SPEAKERS = {
  party: { label: 'House party', bassAt1m: 100 },
  dj: { label: 'DJ box', bassAt1m: 112 },
  wedding: { label: 'Wedding stack', bassAt1m: 124 },
} as const;
export type SpeakerSize = keyof typeof SPEAKERS;

export const WINDOW_LOSS = { open: 10, closed: 18 } as const;
export type WindowState = keyof typeof WINDOW_LOSS;

export const BANDS = [
  { from: 75, key: 'shake', label: 'Shakes the room', line: 'You feel every kick in your chest.' },
  { from: 60, key: 'awake', label: 'Hard to sleep', line: 'The beat comes through the pillow.' },
  { from: 48, key: 'thump', label: 'Dull thump', line: 'There, if you listen for it.' },
  { from: -Infinity, key: 'calm', label: 'Barely there', line: 'A ceiling fan would hide it.' },
] as const;
export type Band = (typeof BANDS)[number];

export const inRoom = (relative: number, size: SpeakerSize, window: WindowState) =>
  SPEAKERS[size].bassAt1m + relative - WINDOW_LOSS[window];
export const bandOf = (db: number): Band => BANDS.find((b) => db >= b.from)!;
export const SLEEP_LIMIT = 60;
