import { describe, expect, it } from 'vitest';
import { heat } from '../src/heat';
import { BANDS, SLEEP_LIMIT, bandOf } from '../src/sim/loudness';

const rgb = (c: string) => (c.startsWith('#') ? [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)) : c.match(/\d+/g)!.map(Number));
/** Where a colour lies on the wheel, in degrees: orange and yellow are 10 to 60, pink and red 330 to 350, purple 250 to 300. */
const hue = (db: number) => { const [r, g, b] = rgb(heat(db)) as [number, number, number], top = Math.max(r, g, b), d = top - Math.min(r, g, b); return ((top === r ? ((g - b) / d) : top === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60 + 360) % 360; };
const light = (db: number) => rgb(heat(db)).reduce((s, v, k) => s + (v / 255) ** 2.2 * [0.2126, 0.7152, 0.0722][k]!, 0);

describe('the colour of a building', () => {
  it('tells its band: purple below the line, pink from 60 dB, orange and up only from 75 dB', () => {
    for (let db = 20; db < 110; db += 0.05) {
      const h = hue(db), key = bandOf(db).key;
      if (key === 'calm' || key === 'thump') expect(h > 245 && h < 290, `${db} dB`).toBe(true);
      else if (key === 'awake') expect(h > 335 && h < 352, `${db} dB`).toBe(true);
      else expect(h > 15 && h < 60, `${db} dB`).toBe(true);
    }
    for (const { from } of BANDS) if (from >= SLEEP_LIMIT) expect(heat(from)).not.toBe(heat(from - 0.01));
  });
  it('only ever gets lighter', () => { for (let db = 34; db < 105; db += 0.25) expect(light(db + 0.25)).toBeGreaterThanOrEqual(light(db) - 0.002); });
});
