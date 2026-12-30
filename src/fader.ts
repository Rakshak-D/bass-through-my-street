import { face } from './faces';

/** How far down the bass can go, in dB. */
export const LOWEST = -40;
const H = 200, W = 44;

/**
 * The bass fader off a DJ desk. Its track is a picture of the crowd: the wider
 * it is at some height, the more people that much bass keeps awake. The
 * sleeper on the track sits at the loudest setting that lets them sleep.
 */
export class Fader {
  value = 0;
  private limit: number | null = null;
  private track: SVGPathElement;
  private knob: HTMLElement;
  private sleeper: HTMLElement;

  /** Goes up with every new move, so a slide gives way to a hand or to a newer slide. */
  private move = 0;

  /** Slides there by itself, slowly enough to watch. */
  async glide(db: number, ms = 1100) {
    const from = this.value, t0 = performance.now(), mine = ++this.move;
    this.el.classList.add('auto');
    await new Promise<void>((done) => {
      const step = (now: number) => {
        if (mine !== this.move) return done();
        const t = ms > 0 ? Math.min(1, Math.max(0, (now - t0) / ms)) : 1;
        this.value = from + (db - from) * (1 - (1 - t) ** 3);
        this.place();
        this.turned(this.value, false);
        if (t < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
    if (mine === this.move) this.el.classList.remove('auto');
  }

  constructor(private el: HTMLElement, private turned: (db: number, byHand: boolean) => void) {
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="crowd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb31f"/><stop offset=".3" stop-color="#ff5a4d"/><stop offset=".6" stop-color="#d92864"/><stop offset="1" stop-color="#6a3fa3"/></linearGradient></defs><path class="slot" d="M${W / 2} 0V${H}"/><path class="crowd" fill="url(#crowd)"/></svg><span class="nap">${face('calm')}</span><span class="cap"></span>`;
    this.track = el.querySelector('.crowd')!;
    this.knob = el.querySelector('.cap')!;
    this.sleeper = el.querySelector('.nap')!;
    const at = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      this.set(((e.clientY - r.top) / r.height) * LOWEST, true);
    };
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('held'); at(e); });
    el.addEventListener('pointermove', (e) => { if (el.hasPointerCapture(e.pointerId)) at(e); });
    for (const t of ['pointerup', 'pointercancel'] as const) el.addEventListener(t, () => el.classList.remove('held'));
    el.addEventListener('keydown', (e) => {
      const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 6, PageDown: -6, Home: 99, End: -99 }[e.key];
      if (!by) return;
      e.preventDefault();
      e.stopPropagation();
      this.set(this.value + by);
    });
    this.place();
  }

  set(db: number, magnet = false) {
    let v = Math.max(LOWEST, Math.min(0, db));
    this.move++;
    this.el.classList.remove('auto');
    // The fader clicks into place where the last sleeper drops off.
    if (magnet && this.limit !== null && Math.abs(v - this.limit) < 1.6) v = this.limit;
    if (v === this.value) return;
    if (v === this.limit) navigator.vibrate?.(12);
    this.value = v;
    this.place();
    this.turned(v, true);
  }

  /** `loud`: dB in every room at full bass. `limit`: what counts as asleep. */
  crowd(loud: ArrayLike<number>, limit: number, one: number | null = null) {
    const sorted = Float32Array.from(loud).sort();
    const above = (db: number) => {
      let lo = 0, hi = sorted.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m]! + db >= limit) hi = m; else lo = m + 1; }
      return sorted.length - lo;
    };
    const most = Math.max(12, above(0));
    const side: string[] = [], back: string[] = [];
    for (let s = 0; s <= 40; s++) {
      const n = above((s / 40) * LOWEST), w = n ? 3 + Math.sqrt(n / most) * (W / 2 - 3) : 0, y = (s / 40) * H;
      side.push(`${(W / 2 + w).toFixed(1)} ${y}`);
      back.unshift(`${(W / 2 - w).toFixed(1)} ${y}`);
    }
    this.track.setAttribute('d', `M${side.join('L')}L${back.join('L')}Z`);
    const top = one ?? sorted[sorted.length - 1] ?? -99;
    // A hair under the limit, so the last of them really is asleep.
    const sleeps = limit - top - 0.1;
    this.limit = sleeps < 0 && sleeps > LOWEST ? sleeps : null;
    this.sleeper.hidden = this.limit === null;
    if (this.limit !== null) this.sleeper.style.top = `${(this.limit / LOWEST) * 100}%`;
  }

  private place() {
    this.knob.style.top = `${(this.value / LOWEST) * 100}%`;
    this.el.setAttribute('aria-valuenow', `${Math.round(this.value) || 0}`);
    this.el.setAttribute('aria-valuetext', this.value > -0.5 ? 'Full bass' : `${Math.round(-this.value)} ${Math.round(-this.value) === 1 ? 'decibel' : 'decibels'} less bass`);
  }
}
