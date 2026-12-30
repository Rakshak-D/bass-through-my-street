import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Gazetteer, slipsIn } from '../src/data/gazetteer';
import { merge } from '../src/search';

const g = new Gazetteer(readFileSync('public/places.txt', 'utf8'));
const blr: [number, number] = [77.64, 12.97];
const top = (q: string) => { const p = g.find(q, blr)[0]; return p && `${p.title}, ${p.detail}`; };

describe('search while typing', () => {
  it.each([
    ['kora', 'Koramangala, Bengaluru'], ['koramangala beng', 'Koramangala, Bengaluru'], ['mumb', 'Mumbai, Maharashtra'], ['bandra mum', 'Bandra'],
    ['bangalore', 'Bengaluru, Karnataka'], ['bomb', 'Mumbai, Maharashtra'], ['shimo', 'Shivamogga, Karnataka'], ['jaya nagar', 'Jayanagar, Bengaluru'],
    ['koramnagala', 'Koramangala'], ['hydrabad', 'Hyderabad, Telangana'], ['mumabi', 'Mumbai, Maharashtra'], ['lond', 'London, United Kingdom'],
  ])('%s finds %s', (q, want) => expect(top(q)).toContain(want));
  it('never throws on odd input', () => { for (const q of ['', ' ', '((', '\\', '🎵', 'ಬೆಂಗಳೂರು', 'zzzzqqq', '\t\n']) expect(Array.isArray(g.find(q, blr))).toBe(true); });
  it('answers within one frame', () => {
    const words = ['k', 'ko', 'kor', 'kora', 'b', 'ban', 'bandra mumbai', 'xqzwv', 'san'];
    const t = performance.now();
    for (let i = 0; i < 5; i++) for (const w of words) g.find(w, blr);
    expect((performance.now() - t) / 45).toBeLessThan(16);
  });
  it('counts slips of the finger', () => { expect(slipsIn('mumabi', 'mumbai', 1)).toBe(1); expect(slipsIn('delhi', 'delhi cantt', 1)).toBe(0); expect(slipsIn('pune', 'delhi', 1)).toBe(2); });
  it('does not list one place twice', () => expect(merge([{ title: 'Bandra', detail: 'Mumbai', at: [72.86, 19.07] }], [{ title: 'bandra', detail: 'x', at: [72.861, 19.071] }, { title: 'Bandra', detail: 'Assam', at: [88, 26] }])).toHaveLength(2));
});
