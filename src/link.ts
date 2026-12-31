import { N, type Cell, type LngLat } from './sim/geo';
import { SPEAKERS, type SpeakerSize } from './sim/loudness';
import type { Heading } from './sim/rig';

/** Somebody sent a link: wake fewer buildings than they did, with the same speaker just as loud. */
export interface Dare { beat: number; size: SpeakerSize; bass: number }

/**
 * The party before a plan. Places are counted in cells: the speaker from where the plan puts it, the dance
 * floor from that first speaker. No dance floor means the usual one in front of it.
 */
export interface Was { by: Cell; floor?: Cell; heading: Heading; lift: number; bass: number }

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
  /** Only in the link of a finished plan. The rest of the link is then the party after it. */
  was?: Was;
  /** The plan was made for a bedroom with its window shut. */
  shut?: boolean;
  dare: Dare | null;
}

/** People paste links into chats, so no digit goes along that changes nothing. */
const short = (n: number, digits = 3) => `${Number(n.toFixed(digits))}`;
/** Seven decimals are a centimetre: enough to find the same cell again. */
const at = (p: LngLat, digits = 7) => `${short(p[1], digits)},${short(p[0], digits)}`;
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
  if (s.bass) q.set('bass', short(s.bass));
  // A dance floor may lie between two cells, and which squares it covers can hang on a hair.
  if (s.floor) q.set('floor', at(s.floor, 9));
  if (s.heading !== null) q.set('face', short(s.heading));
  if (s.lift) q.set('lift', short(s.lift));
  if (s.home) q.set('home', at(s.home));
  if (s.neighbour && s.home) q.set('view', 'neighbour');
  if (s.dare) { q.set('beat', `${s.dare.beat}`); q.set('with', `${s.dare.size},${short(s.dare.bass)}`); }
  if (s.was) { const { by, floor, heading, lift, bass } = s.was; q.set('was', [by.x, by.y, heading === null ? '' : short(heading), short(lift), short(bass), ...(floor ? [short(floor.x), short(floor.y)] : [])].join()); }
  if (s.was && s.home && s.shut) q.set('window', 'shut');
  // A comma is fine in an address as it is, and two letters shorter.
  return q.toString().replaceAll('%2C', ',');
}

/** Anybody can write a link by hand, so nothing in one is believed until it has been looked at. */
export function readShared(hash: string): Shared | null {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const point = (k: string): LngLat | undefined => {
    const parts = (q.get(k) ?? '').split(',');
    const [lat, lng] = parts.map((t) => (t.trim() ? Number(t) : NaN));
    return parts.length === 2 && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat!) < 85 && Math.abs(lng!) <= 180 ? [lng!, lat!] : undefined;
  };
  const angle = (text: string | null | undefined): Heading => (text && Number.isFinite(Number(text)) && mine !== 'party' ? ((Number(text) % 360) + 360) % 360 : null);
  const center = point('at');
  if (!center) return null;
  const mine = size(q.get('size')), bass = number(q.get('bass'), -40, 0, 0), beat = Number(q.get('beat')), [withSize, withBass] = (q.get('with') ?? '').split(',');
  const heading = angle(q.get('face')), home = point('home'), neighbour = q.get('view') === 'neighbour' && !!home;
  const before = (): Was | undefined => {
    const parts = (q.get('was') ?? '').split(','), [x, y, , , , fx, fy] = parts.map((t) => (t.trim() ? Number(t) : NaN)), near = (n?: number) => Math.abs(n!) < N;
    if (![5, 7].includes(parts.length) || !near(x) || !near(y) || (parts.length === 7 && !(near(fx) && near(fy)))) return undefined;
    return { by: { x: Math.round(x!), y: Math.round(y!) }, ...(parts.length === 7 && { floor: { x: fx!, y: fy! } }), heading: angle(parts[2]), lift: number(parts[3], -20, 8, 0), bass: number(parts[4], -40, 0, 0) };
  };
  return {
    center, place: (q.get('place') ?? '').trim().slice(0, 80) || 'My street', speaker: point('speaker'), home, size: mine, bass, heading, floor: point('floor'),
    lift: number(q.get('lift'), -20, 8, 0), neighbour,
    // Older links say nothing about the dare's own speaker: it is the one in the link.
    dare: q.has('beat') && beat > 0 && beat < 9999 ? { beat: Math.round(beat), size: size(withSize) ?? mine ?? 'dj', bass: number(withBass, -40, 0, bass) } : null,
    // A neighbour hears the party. The plan behind it is for whoever sets it up.
    was: neighbour ? undefined : before(), shut: q.get('window') === 'shut' || undefined,
  };
}
