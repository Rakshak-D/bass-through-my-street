import { describe, expect, it } from 'vitest';
import { evenOut, loudness } from '../src/audio';

const RATE = 16_000;
/** A steady note, `size` high, after some seconds of silence. */
const note = (size: number, seconds = 10, before = 0) => Float32Array.from({ length: RATE * (before + seconds) }, (_, i) => (i < before * RATE ? 0 : size * Math.sin((2 * Math.PI * 80 * i) / RATE)));
const db = (gain: number) => 20 * Math.log10(gain);

describe('how loud a song is', () => {
  it('measures a full note at 3 dB under full scale, on one side or two', () => {
    expect(loudness([note(1)], RATE)).toBeCloseTo(-3, 1);
    expect(loudness([note(1), note(1)], RATE)).toBeCloseTo(-3, 1);
    expect(loudness([note(0.1)], RATE)).toBeCloseTo(-23, 1);
  });
  it('is not fooled by a long quiet beginning', () => expect(loudness([note(0.5, 10, 30)], RATE)).toBeCloseTo(loudness([note(0.5)], RATE), 1));
  it('brings a loud and a quiet song to one level', () => {
    const after = (size: number) => loudness([note(size)], RATE) + db(evenOut(loudness([note(size)], RATE)));
    expect(after(1)).toBeCloseTo(after(0.15), 1);
    expect(after(1)).toBeCloseTo(-16.5, 1);
  });
  it('does not blow a whisper up without end', () => expect(db(evenOut(-60))).toBeCloseTo(12, 5));
  it('calls silence silence', () => { expect(loudness([note(0)], RATE)).toBeLessThan(-100); expect(loudness([], RATE)).toBeLessThan(-100); });
});
