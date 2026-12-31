import { LngLat as Spot, type Map as StreetMap } from 'maplibre-gl';
import type { CityLayer } from './city/layer';
import { setClosest } from './map';

export type Point = { x: number; y: number; z: number };
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
const mix = (a: Point, b: Point, k: number): Point => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k });

/** Leaves the bird's eye view and stands on somebody's roof, looking at the speaker. */
export class Lookout {
  up = false;
  private back: null | { center: [number, number]; zoom: number; pitch: number; bearing: number } = null;
  private eye: Point = { x: 0, y: 0, z: 0 };
  private target: Point = { x: 0, y: 0, z: 0 };
  private turn = { yaw: 0, tilt: 0 };
  private flight = 0;
  private limits: [number, number];

  constructor(private map: StreetMap, private city: CityLayer, private still: boolean) {
    this.limits = [map.getMaxZoom(), map.getMaxPitch()];
    let grip: { x: number; y: number; yaw: number; tilt: number } | null = null;
    const el = map.getCanvasContainer();
    el.addEventListener('pointerdown', (e) => { if (this.up) grip = { x: e.clientX, y: e.clientY, ...this.turn }; });
    addEventListener('pointermove', (e) => {
      if (!grip || !this.up) return;
      this.turn = { yaw: grip.yaw - (e.clientX - grip.x) * 0.0032, tilt: Math.max(-0.7, Math.min(0.35, grip.tilt + (e.clientY - grip.y) * 0.0026)) };
      this.aim(this.eye, this.target);
    });
    for (const t of ['pointerup', 'pointercancel'] as const) addEventListener(t, () => { grip = null; });
  }

  /** Is the camera anywhere but in its usual place above the street? */
  get away() { return this.back !== null; }

  /** Drops whatever flight is on and gives the map back at once, for a street that is about to change. */
  cancel() {
    if (!this.back) return;
    this.flight++;
    this.up = false;
    this.land(this.back);
  }

  private land(back: NonNullable<Lookout['back']>) {
    const { map } = this;
    this.back = null;
    this.city.relief = 0;
    // Down to the ground first: tied to it while still in the air, the map has to work out the whole view again.
    map.jumpTo({ ...back, elevation: 0, roll: 0 });
    map.setCenterClampedToGround(true);
    map.setMaxPitch(this.limits[1]);
    setClosest(map, this.limits[0]);
    this.hands(true);
  }

  private hands(free: boolean) {
    for (const h of ['dragPan', 'dragRotate', 'scrollZoom', 'touchZoomRotate', 'touchPitch', 'doubleClickZoom'] as const) this.map[h][free ? 'enable' : 'disable']();
  }

  private aim(eye: Point, target: Point) {
    const { map, city } = this;
    const dx = target.x - eye.x, dy = target.y - eye.y, flat = Math.hypot(dx, dy) || 1;
    const c = Math.cos(this.turn.yaw), s = Math.sin(this.turn.yaw);
    const to = { x: eye.x + dx * c + dy * s, y: eye.y + dy * c - dx * s, z: target.z + Math.tan(this.turn.tilt) * flat };
    map.jumpTo(map.calculateCameraOptionsFromTo(Spot.convert(city.lngLat(eye)), eye.z, Spot.convert(city.lngLat(to)), to.z));
  }

  private fly(from: [Point, Point], to: [Point, Point], ms: number) {
    const mine = ++this.flight, began = performance.now();
    return new Promise<boolean>((done) => {
      const frame = (now: number) => {
        if (mine !== this.flight) return done(false);
        const t = this.still || ms <= 0 ? 1 : Math.min(1, (now - began) / ms), k = ease(t);
        this.aim(mix(from[0], to[0], k), mix(from[1], to[1], Math.min(1, k * 1.15)));
        this.city.relief = this.up ? k : 1 - k;
        if (t < 1) requestAnimationFrame(frame);
        else done(true);
      };
      requestAnimationFrame(frame);
    });
  }

  /** Starts up here instead, with `back` as the view to come down to. */
  perch(eye: Point, target: Point, back: NonNullable<Lookout['back']>) {
    this.back = back;
    this.free();
    this.eye = eye;
    this.target = target;
    this.city.relief = 1;
    this.aim(eye, target);
  }

  private free() {
    const { map } = this;
    map.stop();
    this.up = true;
    this.hands(false);
    setClosest(map, 25);
    map.setMaxPitch(100);
    map.setCenterClampedToGround(false);
    this.turn = { yaw: 0, tilt: 0 };
  }

  async climb(eye: Point, target: Point) {
    const { map } = this;
    if (this.up) return;
    const pose = this.city.pose();
    if (!pose) return;
    const c = map.getCenter();
    // Going up again while still on the way down keeps the first way back.
    this.back ??= { center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
    this.free();
    this.eye = eye;
    this.target = target;
    await this.fly([pose.eye, pose.target], [eye, target], 1700);
  }

  async down(ms = 1100) {
    if (!this.up || !this.back) return;
    const pose = this.city.pose(), back = this.back;
    this.up = false;
    this.turn = { yaw: 0, tilt: 0 };
    // Climb to where the bird was, then hand the camera back exactly as it was found.
    const home = this.city.poseOf(back);
    if (pose && home && !(await this.fly([pose.eye, pose.target], [home.eye, home.target], ms))) return;
    this.land(back);
  }
}
