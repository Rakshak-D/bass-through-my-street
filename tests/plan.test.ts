import { describe, expect, it } from 'vitest';
import { readShared, writeShared, type Shared } from '../src/link';
import { view } from '../src/share';
import { N } from '../src/sim/geo';
import type { Reading } from '../src/sim/street';
import { compass, floorChange, floorSays, louderSays, needs, steps, tradeSays, type Setup } from '../src/steps';

const setup = (x: number, y: number, heading: number | null, lift = 0, bass = 0, fx = x, fy = y + 14): Setup => ({ reading: { speaker: { x, y }, heading, level: new Float32Array(), arrival: new Float32Array() } as Reading, floor: { x: fx, y: fy, r: 7 }, lift, bass });

describe('links', () => {
  const full: Shared = { center: [77.6412, 12.9719], place: 'Indiranagar, Bengaluru', speaker: [77.6413, 12.9718], home: [77.642, 12.972], size: 'dj', bass: -6.5, heading: 157.5, floor: [77.6414, 12.9717], lift: 1.2, neighbour: true, dare: { beat: 41, size: 'dj', bass: -3 } };
  it('carry a whole party there and back', () => expect(readShared(`#${writeShared(full)}`)).toEqual(full));
  it('carry the party before a plan, with and without a dance floor put there by hand', () => {
    const plan: Shared = { ...full, home: undefined, neighbour: false, dare: null, was: { by: { x: -26, y: 9 }, heading: null, lift: 0, bass: -8 } };
    expect(readShared(writeShared(plan))).toEqual(plan);
    const again: Shared = { ...plan, was: { by: { x: 0, y: 0 }, floor: { x: 3.125, y: -14 }, heading: 157.25, lift: 0.561, bass: -8 } };
    expect(readShared(writeShared(again))).toEqual(again);
    // A chat message has to hold it.
    expect(writeShared(plan)).not.toContain('%2C');
    expect(writeShared(plan).length).toBeLessThan(180);
  });
  it('from before today still open', () => {
    expect(readShared('#at=12.97190%2C77.64120&place=Indiranagar%2C+Bengaluru&speaker=12.97174%2C77.64126&size=dj&bass=-3.0&floor=12.97181%2C77.64127&face=2.5&lift=0.6&beat=30&with=dj%2C-3.0')).toEqual({
      center: [77.6412, 12.9719], place: 'Indiranagar, Bengaluru', speaker: [77.64126, 12.97174], home: undefined, size: 'dj', bass: -3, heading: 2.5, floor: [77.64127, 12.97181], lift: 0.6, neighbour: false, dare: { beat: 30, size: 'dj', bass: -3 },
    });
  });
  it('drop a broken or hostile party before the plan', () => {
    const was = (text: string, more = '') => readShared(`at=12.9,77.6${more}&was=${text}`)!.was;
    for (const bad of ['', '1', '1,2', 'x,2,,0,0', '1,,,0,0', '9999,0,,0,0', '1,-1e99,,0,0', '1,2,,0,0,5', '1,2,,0,0,NaN,4', '1,2,,0,0,4,Infinity', '1,2,3,4,5,6,7,8']) expect(was(bad)).toBeUndefined();
    expect(was('1.4,-2,-90,1e9,900')).toEqual({ by: { x: 1, y: -2 }, heading: 270, lift: 8, bass: 0 });
    expect(was('1,2,zz,x,')).toEqual({ by: { x: 1, y: 2 }, heading: null, lift: 0, bass: 0 });
    expect(was('1,2,90,0,0', '&size=party')!.heading).toBeNull();
    // A neighbour gets the sound, not the instructions.
    expect(was('1,2,,0,0', '&home=12.9,77.6&view=neighbour')).toBeUndefined();
  });
  it('never believe a hand-written one', () => {
    expect(readShared('')).toBeNull();
    expect(readShared('at=abc,def')).toBeNull();
    expect(readShared('at=,')).toBeNull();
    const odd = readShared('at=12.9,77.6&speaker=999,1&size=toString&bass=900&face=-90&lift=1e9&floor=1&view=neighbour&beat=-4&place=%20')!;
    expect(odd).toMatchObject({ speaker: undefined, size: undefined, bass: 0, heading: 270, lift: 8, floor: undefined, neighbour: false, dare: null, place: 'My street' });
    expect(readShared('at=12.9,77.6&size=party&face=90')!.heading).toBeNull();
    expect(readShared('at=12.9,77.6&face=NaN&bass=NaN')).toMatchObject({ heading: null, bass: 0 });
  });
});

describe('the plan in words', () => {
  it('says what a plan needs and what stays, and nothing when it only turns the bass down', () => {
    const floor = [300, 314] as const, before = setup(300, 300, null);
    expect(needs(before, setup(304, 300, 200, 1, 0, ...floor))).toBe('You need two bass speakers. The dance floor stays where it is.');
    expect(needs(before, setup(356, 300, 200, 1))).toBe('You need two bass speakers.');
    expect(needs(before, setup(310, 300, null, 0, 0, ...floor))).toBe('The dance floor stays where it is.');
    expect(needs(before, setup(300, 300, null, 0, -4))).toBe('');
  });
  it('names every step for a pair', () => {
    const list = steps(setup(300, 300, null), setup(326, 300, 157.5, 1.4, 0, 300, 314), 'dj');
    expect(list).toEqual(['Move the speakers 18 m east.', 'Face both speakers south, one 1.4 m behind the other.', 'On the back one: flip the polarity (Ø button) and add 4.1 ms of delay.', 'Set the bass 1.4 dB above full volume: the pair is weaker in front.']);
  });
  it('only moves and turns down a single speaker', () => {
    const list = steps(setup(300, 300, null), setup(300, 290, null, 0, -4, 300, 314), 'party');
    expect(list).toEqual(['Move the speaker 7 m north.', 'Set the bass 4 dB below full volume.']);
  });
  it('gives the bass as a total from full, wherever the slider stood', () => {
    const last = (before: Setup, after: Setup) => steps(before, after, 'dj').at(-1);
    // Extra drive alone would read "up 0.6 dB" on a slider that is already 8 dB down.
    expect(last(setup(300, 300, null, 0, -8), setup(300, 300, 90, 0.56, -8))).toBe('Set the bass 7.4 dB below full volume.');
    // A small change still needs the total, or nobody would hear about the slider.
    expect(last(setup(300, 300, null, 0, -8), setup(300, 300, 90, -0.46, -8))).toBe('Set the bass 8.5 dB below full volume.');
    // A second plan starts from the extra drive of the first one.
    expect(last(setup(300, 300, 90, 1.5, -3), setup(310, 300, 45, 2, -3))).toBe('Set the bass 1 dB below full volume.');
    expect(last(setup(300, 300, null, 0, -2), setup(300, 300, 90, 1.8, -2))).toBe('Leave the bass at full volume.');
    expect(steps(setup(300, 300, null), setup(300, 300, 90, 0.3), 'dj').join()).not.toMatch(/bass|volume/);
    expect(last(setup(300, 300, null), setup(300, 317, null, 2.1))).toBe('Set the bass 2.1 dB above full volume: less reaches the dancers there.');
  });
  it('says honestly what the dance floor lost', () => {
    expect(floorSays(floorChange(setup(1, 1, null), setup(1, 1, 90, 2.2)))).toBe('Dance floor: same average loudness.');
    expect(floorSays(floorChange(setup(1, 1, null), setup(1, 1, 90, 2.2, -0.6)))).toBe('Dance floor 0.6 dB quieter.');
    expect(tradeSays(-5.5)).toBe('For this bedroom the party gives up 5.5 dB on the dance floor.');
    expect(tradeSays(0)).toBe(floorSays(0));
  });
  it('says who stays awake and gets louder, in the right number', () => {
    // DJ speakers with the window open: -42 is exactly 60 dB in the room.
    const heard = (level: number[], lift = 0, bass = 0): Setup => { const s = setup(1, 1, null, lift, bass); return { ...s, reading: { ...s.reading, level: Float32Array.from(level) } }; };
    const says = (before: number[], after: number[], lift = 0, bass = 0) => louderSays(heard(before), heard(after, lift, bass), 'dj');
    expect(says([-20, -30, -25, -50], [-11.7, -28.8, -27, -43])).toBe('2 buildings stay awake and get louder, up to 8.3 dB.');
    expect(says([-20, -30], [-22, -28])).toBe('1 building stays awake and gets louder, by 2 dB.');
    // Less than 1 dB, asleep before, or asleep afterwards: nobody to tell about.
    expect(says([-20, -50, -41], [-19.1, -43, -60])).toBe('');
    // What counts is the room, so extra drive and a slider that goes down are part of it.
    expect(says([-20], [-20], 1.5)).toBe('1 building stays awake and gets louder, by 1.5 dB.');
    expect(says([-20], [-18], 1, -3)).toBe('');
  });
  it('reads headings', () => expect([0, 44, 91, 350].map(compass)).toEqual(['north', 'north-east', 'east', 'north']));
});

describe('the plan as a picture', () => {
  it('always holds both spots and the dance floor', () => {
    for (const [a, b] of [[setup(60, 60, null), setup(120, 70, 90)], [setup(384, 384, null), setup(390, 380, 0)], [setup(700, 60, null), setup(50, 700, 10)]] as const) {
      const f = view([a, b]);
      for (const p of [a.reading.speaker, b.reading.speaker, a.floor, b.floor]) {
        expect(p.x).toBeGreaterThan(f.x); expect(p.x).toBeLessThan(f.x + f.span);
        expect(p.y).toBeGreaterThan(f.y); expect(p.y).toBeLessThan(f.y + f.span);
      }
      expect(f.x).toBeGreaterThanOrEqual(0); expect(f.x + f.span).toBeLessThanOrEqual(N);
    }
  });
});
