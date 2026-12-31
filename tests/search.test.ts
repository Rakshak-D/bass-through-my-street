import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Gazetteer, fold, slipsIn } from '../src/data/gazetteer';
import { DEMOS, type Found } from '../src/data/places';
import { merge, rank } from '../src/search';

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
  // About 6 ms a word on a free computer. A busy one, or the runner on GitHub, takes several times as long.
  it('answers quickly enough while typing', () => {
    const words = ['k', 'ko', 'kor', 'kora', 'b', 'ban', 'bandra mumbai', 'xqzwv', 'san'];
    const t = performance.now();
    for (let i = 0; i < 5; i++) for (const w of words) g.find(w, blr);
    expect((performance.now() - t) / 45).toBeLessThan(60);
  });
  it('counts slips of the finger', () => { expect(slipsIn('mumabi', 'mumbai', 1)).toBe(1); expect(slipsIn('delhi', 'delhi cantt', 1)).toBe(0); expect(slipsIn('pune', 'delhi', 1)).toBe(2); });
  it('does not list one place twice', () => expect(merge([{ title: 'Bandra', detail: 'Mumbai', at: [72.86, 19.07] }], [{ title: 'bandra', detail: 'x', at: [72.861, 19.071] }, { title: 'Bandra', detail: 'Assam', at: [88, 26] }])).toHaveLength(2));
});

/** What Enter opens, with the map at `near`, before and after an online answer. */
const opens = (q: string, near: [number, number] = blr, online: Found[] = [], roads: Found[] = []) => rank(q, near, merge(roads, g.find(q, near)), online)[0];
const spot = (title: string, detail: string, lng: number, lat: number): Found => ({ title, detail, at: [lng, lat], kind: 'area' });
const [indiranagar, dadar, karol, shivamogga] = DEMOS.map((d) => d.center) as [number, number][];

describe('search opens what was typed', () => {
  it('opens the saved streets at the spot their numbers were measured, from any of the four', () => {
    for (const near of [indiranagar!, dadar!, karol!, shivamogga!]) for (const [q, at] of [['Indiranagar', indiranagar], ['indiranagar bengaluru', indiranagar], ['Indira nagar', indiranagar], ['Dadar', dadar], ['karol bagh', karol], ['Shivamogga', shivamogga], ['shimoga', shivamogga], ['karol', karol]] as const) expect(opens(q, near)?.at, `${q} from ${near}`).toEqual(at);
  });
  it('is not led away by a longer name on the map or by Photon', () => {
    expect(opens('Indiranagar', indiranagar, [], [{ ...spot('Indiranagar Double Road', 'On this map', 77.636, 12.9698), kind: 'road' }])?.at).toEqual(indiranagar);
    // Mumbai has five places called Indira Nagar.
    expect(opens('Indiranagar', dadar, [spot('Indira Nagar', 'F/N Ward, Maharashtra', 72.8636, 19.0361)])?.at).toEqual(indiranagar);
    // The same Karol Bagh, 2.6 km from the saved street.
    expect(opens('Karol Bagh', karol, [spot('Karol Bagh', 'Delhi', 77.1617, 28.6389)])?.at).toEqual(karol);
  });
  it('gives somebody in Nagpur or Chennai their own', () => {
    expect(opens('Indiranagar', [79.09, 21.15])?.detail).toBe('Nagpur');
    expect(opens('Indira Nagar', [80.25, 13.0])?.detail).toBe('Chennai');
    expect(opens('Indira Nagar', dadar, [spot('Indira Nagar', 'F/N Ward, Maharashtra', 72.8636, 19.0361)])?.detail).toBe('F/N Ward, Maharashtra');
  });
  it('puts the exact name first, wherever it came from', () => {
    expect(opens('HSR Layout', blr, [spot('HSR Layout BDA Complex', 'Bengaluru', 77.6375, 12.9137), spot('HSR Layout', 'Karnataka', 77.6389, 12.9116)])?.title).toBe('HSR Layout');
    expect(opens('koramangla 5th block', blr, [spot('Koramangala 5th Block', 'Karnataka', 77.619, 12.9348)])?.title).toBe('Koramangala 5th Block');
    expect(opens('mumbai', blr, [], [{ ...spot('Mumbai Highway', 'On this map', 77.64, 12.97), kind: 'road' }])?.title).toBe('Mumbai');
  });
  it('lets a big city win over a small namesake next door, and a half-typed word mean the near place', () => {
    expect(opens('Hyderabad', blr, [spot('Hyderabad', 'Biryani shop, Bengaluru', 77.6, 12.97)])?.detail).toBe('Telangana');
    expect(opens('kora')?.title).toBe('Koramangala');
  });
  it('never opens another number or other initials', () => {
    for (const p of g.find('koramangla 5th block', blr)) expect(p.title).not.toMatch(/8th|4th/i);
    for (const p of g.find('HSR Layout', blr)) expect(p.title).not.toMatch(/HBR|HMT/);
  });
  it('still forgives a slip, and says that it guessed', () => {
    for (const [q, want] of [['koramnagala', 'Koramangala'], ['mumabi', 'Mumbai']] as const) expect(opens(q)).toMatchObject({ title: want, guess: true });
    expect(opens('koramangala')).not.toHaveProperty('guess');
    // What Photon really answers: more slips.
    expect(opens('mumabi', blr, [spot('Manabí', 'Ecuador', -80.06, -0.76), spot('Mambaí', 'Goiás', -46.11, -14.5)])?.title).toBe('Mumbai');
    expect(opens('hydrabad', blr, [spot('Hydrabad', 'Karachi, Sindh', 67.128, 24.8306)])?.title).toBe('Hyderabad');
  });
  it('keeps the vowel signs of Indian scripts', () => {
    for (const [a, b] of [['बूंदी', 'बांदा'], ['मसूरी', 'मसूर'], ['ಬೀದರ್', 'ಬಿದರೆ']] as const) expect(fold(a)).not.toBe(fold(b));
    expect(fold('Høje  Täastrup')).toBe('høje taastrup');
  });
  it('knows two places in the same town from one place', () => expect(merge([spot('Main Road', '', 77.2, 28.6)], [spot('Main Road', '', 77.2, 28.623), spot('Main Road', '', 77.2, 28.62)])).toHaveLength(2));
});
