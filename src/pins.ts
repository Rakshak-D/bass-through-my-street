import type { Map as StreetMap } from 'maplibre-gl';
import type { LngLat } from './sim/geo';

const placed = new Set<Pin>();
let layer: HTMLElement | null = null;
let timer = 0;
let carrying = false;
const settle = () => {
  clearTimeout(timer);
  timer = window.setTimeout(() => { placed.forEach((p) => p.place()); layer?.classList.remove('adrift'); }, 90);
};

/**
 * Invisible handles for fingers, keyboards and screen readers. The pictures are
 * drawn by the city itself, so these only catch up once the map holds still:
 * moving page elements every frame is what made phones stutter.
 */
export function pinsOn(map: StreetMap) {
  layer = document.createElement('div');
  layer.className = 'pins';
  map.getCanvasContainer().append(layer);
  // Until they catch up the handles are in the wrong place, so nothing may land on them.
  map.on('movestart', () => { if (!carrying) layer!.classList.add('adrift'); });
  map.on('move', settle);
  map.on('moveend', settle);
  map.on('resize', settle);
}

export class Pin {
  private at: LngLat = [0, 0];
  constructor(private map: StreetMap, readonly el: HTMLElement, private foot = false) {
    el.classList.add('pin');
  }

  put(at: LngLat) {
    this.at = at;
    if (!placed.has(this)) {
      placed.add(this);
      layer!.append(this.el);
      this.place();
    } else settle();
    return this;
  }

  place() {
    const p = this.map.project(this.at);
    this.el.style.transform = `translate(${p.x.toFixed()}px, ${p.y.toFixed()}px) translate(-50%, ${this.foot ? '-100%' : '-50%'})`;
  }

  remove() {
    placed.delete(this);
    this.el.remove();
  }

  /** Lets a finger or mouse carry the pin along the ground. */
  drag(on: { start(): void; move(at: LngLat): void; end(at: LngLat): void; tap(x: number, y: number): void }) {
    let grip: { dx: number; dy: number; x: number; y: number; moving: boolean } | null = null;
    // The map listens for these older events. A held pin must not pan it as well.
    for (const type of ['mousedown', 'touchstart'] as const) this.el.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    // The same tap must not also open the home behind the speaker.
    this.el.addEventListener('click', (e) => e.stopPropagation());
    this.el.addEventListener('pointerdown', (e) => {
      const p = this.map.project(this.at);
      grip = { dx: e.clientX - p.x, dy: e.clientY - p.y, x: e.clientX, y: e.clientY, moving: false };
      this.el.setPointerCapture(e.pointerId);
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!grip) return;
      // The button came up where nobody was told, such as outside the window.
      if (!e.buttons) return done(e);
      if (!grip.moving) {
        if (Math.hypot(e.clientX - grip.x, e.clientY - grip.y) < 4) return;
        grip.moving = carrying = true;
        on.start();
      }
      const p = this.map.unproject([e.clientX - grip.dx, e.clientY - grip.dy]);
      this.at = [p.lng, p.lat];
      on.move(this.at);
    });
    const done = (e: PointerEvent) => {
      if (!grip) return;
      const moved = grip.moving;
      grip = null;
      carrying = false;
      this.place();
      if (moved) on.end(this.at);
      else if (e.type === 'pointerup') on.tap(e.clientX, e.clientY);
    };
    // Losing hold of the pointer without a word ends it too, or the pin would stay in the hand for ever.
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) this.el.addEventListener(type, done);
  }
}
