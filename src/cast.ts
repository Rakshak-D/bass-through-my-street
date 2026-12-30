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
  ghost: LngLat | null = null;
  nudge: LngLat | null = null;
  bed: { at: LngLat; mood: Art } | null = null;
  quiet: { at: LngLat; kind: PlaceKind }[] = [];
  /** Signs over hospitals and schools. The opening goes without. */
  signs = true;
  private grown = 1;
  private began = { kick: -9, drop: -9, ghost: -9, bed: -9 };
  private last = 0;
  private roll = 0;

  play(what: 'kick' | 'drop' | 'ghost' | 'bed') {
    this.began[what] = performance.now() / 1000;
  }

  sprites(place: (p: LngLat) => { x: number; y: number }): Sprite[] {
    const now = performance.now() / 1000;
    const dt = Math.min(0.05, now - this.last);
    this.last = now;
    const since = (k: keyof typeof this.began) => (this.still ? 9 : now - this.began[k]);
    const out: Sprite[] = (this.signs ? this.quiet : []).map((q) => ({ art: q.kind, ...place(q.at), z: 3 }));

    if (this.ghost) out.push({ art: 'box', ...place(this.ghost), ay: -1, alpha: 0.62, dy: 24 * (1 - ease(clamp(since('ghost') / 0.22))), scale: 0.85 });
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
      const s = this.grown, turn = this.lean;
      const twin = this.size === 'wedding';
      out.push({ art: 'shade', ...p, scale: s * (twin ? 1.7 : 1) * (1 - Math.min(0.6, up / 300)), alpha: 1 - Math.min(0.7, up / 260), dy: 2 });
      for (const side of twin ? [-20, 21] : [0]) {
        const shared = { ...p, scale: s, turn, dx: side * s * sx, dy: up };
        out.push({ art: 'box', ...shared, ay: -1, sx, sy });
        // The cone sits 25 px up and 3 px left of the foot, and leans with the box.
        const [cx, cy] = [-3 * s * sx, 25 * s * sy], cone = 1 + this.bass * 0.3;
        out.push({ art: 'cone', ...shared, dx: shared.dx + cx * Math.cos(turn) + cy * Math.sin(turn), dy: up + cy * Math.cos(turn) - cx * Math.sin(turn), sx: cone, sy: cone });
      }
      if (this.coach) {
        const t = this.still ? 0.7 : (now % 2.4) / 2.4;
        const go = ease(clamp((t - 0.22) / 0.4));
        out.push({ art: 'hand', ...p, ax: -0.1, ay: 0.7, dx: 6 + go * 56, dy: 26 + go * 14, scale: t > 0.14 && t < 0.7 ? 0.88 : 1, alpha: Math.min(1, (1 - t) * 8) });
      }
    }
    if (this.bed) {
      const t = ease(clamp(since('bed') / 0.4));
      const shiver = this.bed.mood === 'shake' && !this.still ? Math.sin(now * 38) * this.bass * 4 : 0;
      out.push({ art: this.bed.mood, ...place(this.bed.at), ay: -0.9, z: 4, scale: 0.4 + t * 0.55 + this.bass * 0.04, dx: shiver });
    }
    return out;
  }
}
