import { describe, expect, it } from 'vitest';
import { BANDS, bandOf } from '../src/sim/loudness';
import { FEW, TALLY, UNMAPPED, allClear, buildings, knowledge, roomSays, underSays } from '../src/tally';

describe('what the page may say about sleep', () => {
  it('has one building, but no or many buildings', () => { expect([0, 1, 2].map(buildings)).toEqual(['0 buildings', '1 building', '2 buildings']); });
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

describe('the verdict on one bedroom', () => {
  it('never argues with the drawing beside it, and names the window', () => {
    for (let db = 20; db < 100; db += 0.5) for (const open of [true, false]) {
      const word = bandOf(db).label, says = roomSays(db, open, true);
      expect(says).toContain(open ? 'window open.' : 'window shut.');
      expect(/sleep/.test(says)).toBe(word === 'Barely there');
      expect(/Too loud/.test(says)).toBe(['Hard to sleep', 'Shakes the room'].includes(word));
    }
    expect(roomSays(59.9, false, true)).toBe('Below the line with the window shut.');
    expect(BANDS.map((b) => b.from)).toEqual([75, 60, 48, -Infinity]);
  });
  it('praises the party only where the bass is barely there', () => {
    for (let db = 20; db < 60; db += 0.5) expect(/planned it well/.test(underSays(db))).toBe(bandOf(db).label === 'Barely there');
    expect(underSays(52)).toMatch(/dull thump still comes in/);
  });
  it('says so when there is nothing to hear', () => expect(roomSays(20, true, false)).toBe('The music is off.'));
});
