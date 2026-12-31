import { describe, expect, it } from 'vitest';
import { FEW, TALLY, UNMAPPED, allClear, knowledge } from '../src/tally';

describe('what the page may say about sleep', () => {
  it('knows nothing about a street without buildings, music on or off', () => {
    for (const on of [true, false]) for (const basis of ['waves', 'guess', 'nothing', 'failed'] as const) expect(knowledge(0, on, basis, 0)).toBe('empty');
  });
  it('gives no count before the first waves are in, or after the engine failed', () => {
    for (const awake of [0, 64]) {
      expect(knowledge(300, true, 'nothing', awake)).toBe('wait');
      expect(knowledge(300, true, 'failed', awake)).toBe('lost');
    }
  });
  it('lets a guess count homes, but never clear them all', () => {
    expect(knowledge(300, true, 'guess', 12)).toBe('awake');
    expect(knowledge(300, true, 'guess', 0)).toBe('wait');
  });
  it('says "over the line" after full waves, and "asleep" only with the music off', () => {
    expect(knowledge(300, true, 'waves', 64)).toBe('awake');
    expect(knowledge(300, true, 'waves', 0)).toBe('clear');
    expect(knowledge(300, false, 'waves', 0)).toBe('off');
    const { off, ...rest } = TALLY;
    expect(off).toMatch(/asleep/);
    for (const words of [...Object.values(rest), UNMAPPED, allClear(300, 0), allClear(3, 0)]) expect(words).not.toMatch(/asleep|nobody|enjoy/i);
  });
  it('promises nothing about buildings that are not on the map', () => {
    expect(allClear(FEW, 0)).toContain('estimate');
    expect(allClear(FEW - 1, 0)).toContain('cannot tell about the rest');
    expect(allClear(300, 2)).toContain('cannot tell about the rest');
  });
});
