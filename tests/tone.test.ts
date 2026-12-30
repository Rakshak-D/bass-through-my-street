import { describe, expect, it } from 'vitest';
import { CLEAR_DB, TONE_HZ, compare, middle, toneLevel, untouched } from '../src/sim/tone';

const sound = (hz: number, size: number, noise = 0) => { let seed = 5; return Float32Array.from({ length: 32768 }, (_, i) => { seed = (seed * 16807) % 2147483647; return size * Math.sin((2 * Math.PI * hz * i) / 48000) + noise * (seed / 1073741824 - 1); }); };

describe('checking it with a phone', () => {
  it('hears how much louder the same note is', () => expect(toneLevel(sound(TONE_HZ, 0.2), 48000) - toneLevel(sound(TONE_HZ, 0.02), 48000)).toBeCloseTo(20, 1));
  it('does not care how loud everything else is', () => {
    expect(toneLevel(sound(TONE_HZ, 0.1), 48000) - toneLevel(sound(200, 0.1), 48000)).toBeGreaterThan(60);
    expect(Math.abs(toneLevel(sound(TONE_HZ, 0.05, 0.05), 48000) - toneLevel(sound(TONE_HZ, 0.05), 48000))).toBeLessThan(0.5);
  });
  it('can tell the tone from a noisy street', () => expect(toneLevel(sound(TONE_HZ, 0.05, 0.1), 48000) - toneLevel(sound(TONE_HZ, 0, 0.1), 48000)).toBeGreaterThan(CLEAR_DB));
  it('compares differences, never levels', () => expect(compare(-30, -20, -52, -40)).toEqual({ predicted: -10, measured: -12, off: -2 }));
  it('lets one passing scooter go by', () => expect(middle([-40, -41, -12, -40, -39])).toBe(-40));
  it('only trusts a phone that says all its clean-up is off', () => {
    expect(untouched({ echoCancellation: false, noiseSuppression: false, autoGainControl: false })).toBe(true);
    expect(untouched({ echoCancellation: false, noiseSuppression: false })).toBe(false);
    expect(untouched({ echoCancellation: false, noiseSuppression: true, autoGainControl: false })).toBe(false);
  });
});
