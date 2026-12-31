import type { LngLat } from '../sim/geo';

export interface Tonight { /** Minutes ahead of UTC. */ ahead: number; /** Only when the clock service names an Indian time zone. A box on the map would catch the neighbours too. */ india: boolean; warm: number | null }

const asked = new Map<string, Promise<Tonight | null>>();
const inIndia = (zone: string) => zone === 'Asia/Kolkata' || zone === 'Asia/Calcutta';

/** The clock and weather over this street. Asked once per town, to the nearest tenth of a degree. */
export function tonight([lng, lat]: LngLat): Promise<Tonight | null> {
  const key = `${lat.toFixed(1)}&longitude=${lng.toFixed(1)}`;
  let job = asked.get(key);
  if (!job) {
    job = fetch(`https://api.open-meteo.com/v1/forecast?latitude=${key}&current=temperature_2m&timezone=auto&forecast_days=1`, { signal: AbortSignal.timeout(6000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { utc_offset_seconds: number; timezone: string; current?: { temperature_2m?: number } } | null) => (j && Number.isFinite(j.utc_offset_seconds) ? { ahead: j.utc_offset_seconds / 60, india: inIndia(j.timezone), warm: Number.isFinite(j.current?.temperature_2m) ? j.current!.temperature_2m! : null } : null))
      .catch(() => { asked.delete(key); return null; });
    asked.set(key, job);
  }
  return job;
}

/**
 * What the clock on that street says, and what it means for a loudspeaker there. The rule is India's Noise
 * Pollution Rules, 2000, rule 5: nothing outdoors from 10 pm to 6 am. Only the state can allow a festive night,
 * and only until midnight. It is never left out for the New Year, so a small screen can drop `party` and keep `rule`.
 */
export function clockLine({ ahead, india }: Tonight, now = Date.now()) {
  const there = new Date(now + ahead * 60_000), h = there.getUTCHours(), m = there.getUTCMinutes();
  const time = `${h % 12 || 12}:${`${m}`.padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  const eve = there.getUTCMonth() === 11 && there.getUTCDate() === 31, day = there.getUTCMonth() === 0 && there.getUTCDate() === 1;
  const left = (24 - h) * 60 - m;
  const party = eve && h >= 12 ? `${[left >= 60 && `${Math.floor(left / 60)} h`, left % 60 && `${left % 60} min`].filter(Boolean).join(' ')} to the New Year` : day && h < 12 ? 'Happy New Year' : '';
  const rule = !india ? '' : h < 6 ? 'outdoor speakers off until 6 am' : h >= 22 ? 'outdoor speakers off unless the state allows tonight' : h >= 18 ? 'outdoor speakers off at 10 pm' : '';
  return { time, rule, party, late: india && (h >= 22 || h < 6) };
}
