import type { LngLat } from '../sim/geo';

export interface Tonight { /** Minutes ahead of UTC. */ ahead: number; india: boolean; warm: number | null }

const asked = new Map<string, Promise<Tonight | null>>();
const inIndia = (zone: string) => zone === 'Asia/Kolkata' || zone === 'Asia/Calcutta';

/** The clock and weather over this street. Asked once per town, to the nearest tenth of a degree. */
export function tonight([lng, lat]: LngLat): Promise<Tonight | null> {
  const key = `${lat.toFixed(1)}&longitude=${lng.toFixed(1)}`;
  let job = asked.get(key);
  if (!job) {
    job = fetch(`https://api.open-meteo.com/v1/forecast?latitude=${key}&current=temperature_2m&timezone=auto&forecast_days=1`, { signal: AbortSignal.timeout(6000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { utc_offset_seconds: number; timezone: string; current?: { temperature_2m?: number } } | null) => j && { ahead: j.utc_offset_seconds / 60, india: inIndia(j.timezone), warm: j.current?.temperature_2m ?? null })
      .catch(() => { asked.delete(key); return null; });
    asked.set(key, job);
  }
  return job;
}

/** What the clock on that street says, and what it means for a loudspeaker. */
export function clockLine({ ahead, india }: Tonight, now = Date.now()) {
  const there = new Date(now + ahead * 60_000), h = there.getUTCHours(), m = there.getUTCMinutes();
  const time = `${h % 12 || 12}:${`${m}`.padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  const eve = there.getUTCMonth() === 11 && there.getUTCDate() === 31, day = there.getUTCMonth() === 0 && there.getUTCDate() === 1;
  const left = (24 - h) * 60 - m;
  const party = eve && h >= 12 ? `${left >= 60 ? `${Math.floor(left / 60)} h ` : ''}${left % 60} min to midnight` : day && h < 12 ? 'Happy New Year' : '';
  const late = h >= 22 || h < 6;
  const rule = india && late ? 'outdoor speakers need a festive-night pass' : india && h >= 18 ? 'outdoor speakers off at 10 pm' : '';
  return { time, note: party || rule, late: india && late };
}
