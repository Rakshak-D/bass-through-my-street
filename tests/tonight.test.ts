import { afterEach, describe, expect, it, vi } from 'vitest';
import { clockLine, tonight } from '../src/data/tonight';

/** What the clock shows when it is this time on that street. */
const at = (local: string, india = true, ahead = india ? 330 : 0) => clockLine({ ahead, india, warm: null }, Date.parse(`${local}Z`) - ahead * 60_000);

describe('the clock on the street', () => {
  it.each([
    ['2026-12-30T17:59', '5:59 pm', '', false], ['2026-12-30T18:00', '6:00 pm', 'outdoor speakers off at 10 pm', false],
    ['2026-12-30T21:59', '9:59 pm', 'outdoor speakers off at 10 pm', false], ['2026-12-30T22:00', '10:00 pm', 'outdoor speakers off unless the state allows tonight', true],
    ['2026-12-30T23:59', '11:59 pm', 'outdoor speakers off unless the state allows tonight', true], ['2026-12-31T00:00', '12:00 am', 'outdoor speakers off until 6 am', true],
    ['2026-12-31T05:59', '5:59 am', 'outdoor speakers off until 6 am', true], ['2026-12-31T06:00', '6:00 am', '', false], ['2026-12-31T11:59', '11:59 am', '', false],
  ])('gives the rule in India at %s', (when, time, rule, late) => expect(at(when)).toEqual({ time, rule, party: '', late }));

  it.each([
    ['2026-12-31T12:00', '', '12 h to the New Year'], ['2026-12-31T21:50', 'outdoor speakers off at 10 pm', '2 h 10 min to the New Year'],
    ['2026-12-31T22:40', 'outdoor speakers off unless the state allows tonight', '1 h 20 min to the New Year'], ['2026-12-31T23:55', 'outdoor speakers off unless the state allows tonight', '5 min to the New Year'],
    ['2027-01-01T00:10', 'outdoor speakers off until 6 am', 'Happy New Year'], ['2027-01-01T03:00', 'outdoor speakers off until 6 am', 'Happy New Year'], ['2027-01-01T09:00', '', 'Happy New Year'], ['2027-01-01T18:30', 'outdoor speakers off at 10 pm', ''],
  ])('keeps the rule on New Year at %s', (when, rule, party) => expect(at(when)).toMatchObject({ rule, party }));

  it('knows no rule anywhere else, whatever the hour', () => {
    for (const hour of ['00', '03', '09', '18', '21', '22', '23']) expect(at(`2026-12-30T${hour}:30`, false, 60)).toMatchObject({ rule: '', party: '', late: false });
    expect(at('2026-12-31T22:40', false, -480)).toEqual({ time: '10:40 pm', rule: '', party: '1 h 20 min to the New Year', late: false });
  });
});

describe('the clock service', () => {
  afterEach(() => vi.unstubAllGlobals());
  let town = 0;
  /** A new town each time, because an answer is kept. */
  const told = (answer: unknown) => { vi.stubGlobal('fetch', () => Promise.resolve({ ok: true, json: () => Promise.resolve(answer) })); return tonight([++town, 10]); };
  it('knows India by its time zone only', async () => {
    const answer = { utc_offset_seconds: 19_800, current: { temperature_2m: 21.4 } };
    expect(await told({ ...answer, timezone: 'Asia/Kolkata' })).toEqual({ ahead: 330, india: true, warm: 21.4 });
    // The same hour in Sri Lanka, and an answer that names no zone.
    expect(await told({ ...answer, timezone: 'Asia/Colombo' })).toMatchObject({ india: false });
    expect(await told(answer)).toMatchObject({ india: false });
  });
  it('shows nothing rather than nonsense', async () => {
    for (const bad of [null, {}, { utc_offset_seconds: null, timezone: 'Asia/Kolkata' }, { utc_offset_seconds: 'soon', timezone: 'Asia/Kolkata' }]) expect(await told(bad)).toBeNull();
    for (const current of [undefined, {}, { temperature_2m: 'warm' }, { temperature_2m: null }]) expect(await told({ utc_offset_seconds: 0, timezone: 'Europe/London', current })).toEqual({ ahead: 0, india: false, warm: null });
  });
});
