import { screen } from './screen';
import type { Solid } from './city/layer';
import type { Art, Sprite } from './city/sprites';
import type { PlaceKind } from './data/tiles';
import type { LngLat } from './sim/geo';
import type { SpeakerSize } from './sim/loudness';

const SCALE: Record<SpeakerSize, number> = { party: 0.8, dj: 1, wedding: 1.2 };
const ease = (t: number) => 1 - (1 - t) ** 3;
const clamp = (t: number) => Math.min(1, Math.max(0, t));

/** Who is on stage and how they move. Every frame it answers with a list of sprites. */
export class Cast {
  speaker: LngLat | null = null;
  lift = 0;
  lean = 0;
  rolling = false;
  size: SpeakerSize = 'dj';
  /** Bass right now, 0 to 1. */
  bass = 0;
  /** A hand shows how to drag, until somebody does. */
  coach = true;
  still = false;
  /** Which way the pair faces, in degrees from north. Null while the boxes stand together. */
  heading: number | null = null;
  /** The spot being tried, and which way it would face. */
  ghostHeading: number | null = null;
  /** Where people dance, and how far that is across, in metres. */
  floor: { at: LngLat; r: number } | null = null;
  /** Is the music on? */
  party = false;
  ghost: LngLat | null = null;
  nudge: LngLat | null = null;
  bed: { at: LngLat; mood: Art | null } | null = null;
  /** Where the friend who sent the dare put theirs. */
  theirs: LngLat | null = null;
  quiet: { at: LngLat; kind: PlaceKind }[] = [];
  /** The hall the speaker was sent to. */
  hall: LngLat | null = null;
  /** Signs over hospitals and schools. The opening goes without. */
  signs = false;
  private grown = 1;
  private began = { cheer: -9, kick: -9, drop: -9, ghost: -9, bed: -9 };
  private last = 0;
  private roll = 0;
  private act = { up: 0, sx: 1, sy: 1 };
  private yaw: number | null = null;

  play(what: 'cheer' | 'kick' | 'drop' | 'ghost' | 'bed') {
    this.began[what] = performance.now() / 1000;
  }

  sprites(place: (p: LngLat) => { x: number; y: number }): Sprite[] {
    const now = performance.now() / 1000;
    const dt = Math.min(0.05, now - this.last);
    this.last = now;
    const since = (k: keyof typeof this.began) => (this.still ? 9 : now - this.began[k]);
    const out: Sprite[] = (this.signs ? this.quiet : []).map((q) => ({ art: q.kind, ...place(q.at), z: 3, scale: 0.8, alpha: 0.88 }));

    if (this.floor && this.signs) {
      const p = place(this.floor.at);
      // Seven friends, each a little out of step.
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4 + 0.5, far = this.floor.r * (0.25 + 0.6 * ((i * 0.37) % 1)), hop = this.still || !this.party ? 0 : Math.abs(Math.sin(now * (7.2 + (i % 3) * 0.35) + i)) * (3 + this.bass * 8);
        out.push({ art: (['dance1', 'dance2', 'dance3'] as const)[i % 3]!, x: p.x + Math.cos(a) * far, y: p.y + Math.sin(a) * far, ay: -1, dx: Math.cos(a) * 13, dy: Math.sin(a) * 7 + hop, scale: 0.62, sx: this.party && !this.still && Math.sin(now * 3.6 + i * 1.7) > 0 ? -1 : 1, alpha: 1 });
      }
      out.sort((a, b) => Number(a.art.startsWith('dance')) - Number(b.art.startsWith('dance')) || b.y - a.y);
    }
    if (this.hall) out.push({ art: 'hall', ...place(this.hall), z: 12 });
    if (this.nudge) {
      const p = place(this.nudge), t = this.still ? 0.5 : (now % 1.5) / 1.5;
      out.push({ art: 'ring', ...p, z: 5, scale: 0.35 + t * 0.95, alpha: 1 - t }, { art: 'hand', ...p, z: 5, ax: -0.1, ay: 0.7, dx: 4, dy: -4 * Math.sin(t * Math.PI * 2) });
    }
    if (this.speaker) {
      const p = place(this.speaker);
      this.grown += (SCALE[this.size] - this.grown) * (this.still ? 1 : 1 - Math.exp(-dt * 12));
      let up = this.lift, sx = 1 + this.bass * 0.05, sy = 1 + this.bass * 0.12;
      const k = since('kick') / 0.5, d = since('drop') / 0.62;
      if (k < 1) {
        up += Math.max(0, Math.sin((k / 0.55) * Math.PI)) * 9 * Number(k < 0.55);
        const land = k < 0.55 ? 0 : Math.sin(((k - 0.55) / 0.45) * Math.PI);
        sx += land * 0.1; sy -= land * 0.12;
      }
      if (d < 0.5) up += 200 * (1 - (d / 0.5) ** 2);
      else if (d < 1.6) {
        const wobble = Math.exp(-(d - 0.5) * 5) * Math.cos((d - 0.5) * 14);
        sx += wobble * 0.26; sy -= wobble * 0.32;
      }
      if (this.rolling && !this.still) up += Math.abs(Math.sin((this.roll += dt * 13))) * 6;
      this.act = { up, sx, sy };
      const cheer = since('cheer');
      if (cheer < 2.2) for (let i = 0; i < 44; i++) {
        // Paper from a party popper: a quick burst, then it flutters down.
        const a = i * 2.4, v = 130 + ((i * 37) % 150), slow = 1 - Math.exp(-cheer * 2.6);
        out.push({ art: (['bit', 'bit2', 'bit3'] as const)[i % 3]!, ...p, dx: Math.cos(a) * v * slow, dy: 60 + (60 + Math.abs(Math.sin(a)) * v * 1.2) * slow - 70 * cheer * cheer, turn: cheer * (4 + (i % 5)), sx: Math.cos(cheer * (7 + (i % 4)) + i), alpha: clamp((2.2 - cheer) * 2) });
      }
      if (this.coach) {
        const t = this.still ? 0.7 : (now % 2.4) / 2.4;
        const go = ease(clamp((t - 0.22) / 0.4));
        out.push({ art: 'hand', ...p, ax: -0.1, ay: 0.7, dx: 6 + go * 56, dy: 26 + go * 14, scale: t > 0.14 && t < 0.7 ? 0.88 : 1, alpha: Math.min(1, (1 - t) * 8) });
      }
    }
    if (this.bed?.mood) {
      const t = ease(clamp(since('bed') / 0.4));
      const shiver = this.bed.mood === 'shake' && !this.still ? Math.sin(now * 38) * this.bass * 4 : 0;
      const p = place(this.bed.at), box = this.speaker && place(this.speaker);
      // Next door to the speaker their face would hide it, so it floats higher.
      out.push({ art: this.bed.mood, ...p, ay: -0.9, z: 4, scale: 0.4 + t * 0.55 + this.bass * 0.04, dx: shiver, dy: box && Math.hypot(p.x - box.x, p.y - box.y) < 45 ? 52 : 0 });
    }
    return out;
  }

  /** The speaker and the spots being tried, as solid things. It keeps one shoulder turned towards the camera. */
  solids(place: (p: LngLat) => { x: number; y: number }, bearing: number): Solid[] {
    const out: Solid[] = [], compass = (h: number) => Math.PI / 2 - (h * Math.PI) / 180, want = this.heading !== null ? compass(this.heading) : -Math.PI / 2 - (bearing * Math.PI) / 180 + 0.5;
    this.yaw = this.yaw === null || this.still ? want : this.yaw + Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * 0.12;
    const stack = this.size === 'wedding', { up, sx, sy } = this.act;
    const body = { kind: stack ? ('stack' as const) : ('speaker' as const), tall: (stack ? 54 : 56) * this.grown * (screen.w < 860 ? 0.82 : 1), least: stack ? 5 : 2.6 * this.grown, yaw: this.yaw };
    if (this.speaker) {
      const me = { ...body, ...place(this.speaker), lift: up, wide: sx, high: sy, roll: this.lean, cone: this.bass, alpha: 1 };
      // Aimed, they stand one behind the other. The one behind pushes while the one in front pulls.
      if (this.heading === null) out.push(me);
      else out.push({ ...me, shift: 0.4, high: sy * 0.86, wide: sx * 0.86 }, { ...me, shift: -0.4, high: sy * 0.86, wide: sx * 0.86, cone: 1 - this.bass });
    }
    if (this.theirs && this.speaker) {
      const p = place(this.theirs), q = place(this.speaker);
      if (Math.hypot(p.x - q.x, p.y - q.y) > 7) out.push({ ...body, ...p, lift: 0, wide: 0.85, high: 0.85, roll: 0, cone: 0, alpha: 0.35 });
    }
    if (this.ghost) {
      const t = this.still ? 1 : ease(clamp((performance.now() / 1000 - this.began.ghost) / 0.22));
      const me = { ...body, ...place(this.ghost), lift: 24 * (1 - t), wide: 0.8, high: 0.8, roll: 0, cone: 0, alpha: 0.6 };
      if (this.ghostHeading === null) out.push(me);
      else out.push({ ...me, yaw: compass(this.ghostHeading), shift: 0.4 }, { ...me, yaw: compass(this.ghostHeading), shift: -0.4 });
    }
    return out;
  }
}
