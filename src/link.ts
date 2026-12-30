import type { LngLat } from './sim/geo';
import { SPEAKERS, type SpeakerSize } from './sim/loudness';
import type { Heading } from './sim/rig';

/** Somebody sent a link: wake fewer buildings than they did, with the same speaker just as loud. */
export interface Dare { beat: number; size: SpeakerSize; bass: number }

/** Everything needed to stand the same party up again on somebody else's phone. */
export interface Shared {
  center: LngLat; place: string; speaker?: LngLat; home?: LngLat; size?: SpeakerSize;
  /** The fader, in dB below full. */
  bass: number;
  heading: Heading; floor?: LngLat;
  /** Extra drive that keeps the dance floor level after aiming, in dB. */
  lift: number;
  /** Opens inside the bedroom instead of over the street. */
  neighbour: boolean;
  dare: Dare | null;
}

const at = (p: LngLat) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`;
const size = (k: string | null | undefined) => (k && Object.hasOwn(SPEAKERS, k) ? (k as SpeakerSize) : undefined);
/** A number inside its limits, or what to use when it is missing or nonsense. */
const number = (text: string | null | undefined, low: number, high: number, or: number) => {
  const n = text ? Number(text) : NaN;
  return Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : or;
};

export function writeShared(s: Shared): string {
  const q = new URLSearchParams({ at: at(s.center), place: s.place });
  if (s.speaker) q.set('speaker', at(s.speaker));
  if (s.size) q.set('size', s.size);
  if (s.bass) q.set('bass', s.bass.toFixed(1));
  if (s.floor) q.set('floor', at(s.floor));
  if (s.heading !== null) { q.set('face', s.heading.toFixed(1)); if (s.lift) q.set('lift', s.lift.toFixed(1)); } else if (s.lift) q.set('lift', s.lift.toFixed(1));
  if (s.home) q.set('home', at(s.home));
  if (s.neighbour && s.home) q.set('view', 'neighbour');
  if (s.dare) { q.set('beat', `${s.dare.beat}`); q.set('with', `${s.dare.size},${s.dare.bass.toFixed(1)}`); }
  return q.toString();
}

/** Anybody can write a link by hand, so nothing in one is believed until it has been looked at. */
export function readShared(hash: string): Shared | null {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const point = (k: string): LngLat | undefined => {
    const parts = (q.get(k) ?? '').split(',');
    const [lat, lng] = parts.map((t) => (t.trim() ? Number(t) : NaN));
    return parts.length === 2 && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat!) < 85 && Math.abs(lng!) <= 180 ? [lng!, lat!] : undefined;
  };
  const center = point('at');
  if (!center) return null;
  const mine = size(q.get('size')), bass = number(q.get('bass'), -40, 0, 0), beat = Number(q.get('beat')), [withSize, withBass] = (q.get('with') ?? '').split(',');
  const face = q.get('face'), heading = face && Number.isFinite(Number(face)) && mine !== 'party' ? ((Number(face) % 360) + 360) % 360 : null, home = point('home');
  return {
    center, place: (q.get('place') ?? '').trim().slice(0, 80) || 'My street', speaker: point('speaker'), home, size: mine, bass, heading, floor: point('floor'),
    lift: number(q.get('lift'), -20, 8, 0), neighbour: q.get('view') === 'neighbour' && !!home,
    // Older links say nothing about the dare's own speaker: it is the one in the link.
    dare: q.has('beat') && beat > 0 && beat < 9999 ? { beat: Math.round(beat), size: size(withSize) ?? mine ?? 'dj', bass: number(withBass, -40, 0, bass) } : null,
  };
}
