import { SOUND_SPEED } from './level';

export type Ear = 'street' | 'roof' | 'open' | 'closed';

/** The four octave bands the ear is given. The waves are solved for the first; the rest follow from it. */
export const EAR_HZ = [63, 250, 1000, 4000] as const;
/** Air soaks up treble, in dB per metre (ISO 9613-1, 25 °C, 60 % humidity). */
const AIR = [0.0001, 0.0011, 0.0052, 0.028];
/** What a window takes from each band on top of what it takes from the bass. Glass follows the mass law; a gap barely cares. */
const PANE = { street: [0, 0, 0, 0], roof: [0, 0, 0, 0], open: [0, 1.5, 3, 4], closed: [0, 8, 15, 21] } as const;
const wave = (hz: number) => SOUND_SPEED / hz;

export interface Heard {
  /** How much weaker each band is than the bass, in dB. */
  duller: [number, number, number, number];
  /** Loudness for headphones, in dB. */
  gainDb: number;
  /** Street echo against direct sound, 0 to 1. */
  echo: number;
  /** Loose glass and steel cupboards joining in, 0 to 1. */
  rattle: number;
}

/**
 * What reaches a pair of ears. `level` is the bass against one metre from the speaker, `db` the bass
 * in the room. Bass bends over roofs easily and treble does not, so the detour that cost the bass a
 * little (worked back out of the ISO 9613-2 screening formula) costs the higher bands much more.
 */
export function hearing(ear: Ear, db: number, level: number, metresAway: number): Heard {
  const d = Math.max(1, metresAway);
  const lost = ear === 'street' ? 0 : Math.max(0, -level - 20 * Math.log10(d));
  const detour = Math.max(0, 10 ** (lost / 10) - 3) * (wave(EAR_HZ[0]) / 20);
  const behind = (hz: number) => (detour ? Math.min(38, 10 * Math.log10(3 + (20 / wave(hz)) * detour)) : lost);
  const duller = EAR_HZ.map((hz, i) => (ear === 'street' ? 0 : Math.max(0, behind(hz) - lost) + (AIR[i]! - AIR[0]!) * d + PANE[ear][i]!)) as Heard['duller'];
  // 10 dB less in that room is 10 dB less in your ears, for the whole song. Real aiming takes that from the bass only. The top is held back, but how loud it gets is up to whoever sets the volume.
  const gainDb = ear === 'street' ? -2 + db : Math.max(-70, Math.min(-3, db - 91));
  const echo = ear === 'street' ? 0.04 : Math.min(0.75, 0.08 + d / 320 + lost / 60) * (ear === 'closed' ? 0.6 : 1);
  return { duller, gainDb, echo, rattle: ear === 'street' || ear === 'roof' ? 0 : Math.min(1, Math.max(0, (db - 72) / 16)) };
}
