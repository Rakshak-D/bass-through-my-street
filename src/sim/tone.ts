/** The one note the real-life check plays: the middle of the octave a kick drum fills. */
export const TONE_HZ = 63;
/** A reading must stand this far above the street's own rumble, or it says nothing about the speaker. */
export const CLEAR_DB = 10;

/** How strong one note is in a stretch of sound, in dB against an arbitrary zero. Goertzel's method with soft edges. */
export function toneLevel(sound: ArrayLike<number>, rate: number, hz = TONE_HZ): number {
  const n = sound.length, w = (2 * Math.PI * hz) / rate, c = 2 * Math.cos(w);
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    const soft = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)), now = sound[i]! * soft + c * a - b;
    b = a;
    a = now;
  }
  return 10 * Math.log10(Math.max(1e-20, (a * a + b * b - c * a * b) / (n * n / 16)));
}
/** The middle value, so one passing scooter does not decide. */
export const middle = (list: number[]) => { const s = [...list].sort((a, b) => a - b), k = s.length >> 1; return !s.length ? NaN : s.length % 2 ? s[k]! : (s[k - 1]! + s[k]!) / 2; };

/** Phones clean up speech unless told not to, and that would spoil every comparison. True only if all three are really off. */
export const untouched = (s: MediaTrackSettings) => s.echoCancellation === false && s.noiseSuppression === false && s.autoGainControl === false;

/** A place next to the reference place: what the app expected and what the phone heard, both as differences. */
export const compare = (expected: number, expectedThere: number, heard: number, heardThere: number) => {
  const predicted = expected - expectedThere, measured = heard - heardThere;
  return { predicted, measured, off: measured - predicted };
};
