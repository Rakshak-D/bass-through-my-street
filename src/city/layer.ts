import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as StreetMap } from 'maplibre-gl';
import type { StreetData } from '../data/tiles';
import { faceAtlas } from '../faces';
import { CELL, N, type Cell, type LngLat } from '../sim/geo';
import type { Scene } from '../sim/raster';
import { WaveSolver } from '../sim/solver';
import { GROUND_STRIDE, HOME_STRIDE, ZZZ_STRIDE, streetSigns, type Mesh } from './mesh';
import * as S from './shaders';
import { Headstand, INSTANCE, KINDS, SOLID_STRIDE, headOver, solidMesh, type Kind } from './solids';
import { Traffic } from './traffic';
import { SPRITE_STRIDE, spriteMesh, spriteSheet, type Sprite } from './sprites';

type M4 = Float64Array;
const ROWS = 32;
const MAX_HOMES = 256 * ROWS;

function multiply(a: ArrayLike<number>, b: ArrayLike<number>): M4 {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r]! * b[c * 4 + k]!;
    o[c * 4 + r] = s;
  }
  return o;
}

/** Something solid to draw this frame. Its height is in screen pixels, or metres if that is bigger. */
export interface Solid { kind: Kind; x: number; y: number; lift: number; tall: number; least: number; wide: number; high: number; yaw: number; roll: number; cone: number; alpha: number; /** Moved forward along the way it faces, in its own heights. Backwards means it is the rear box of a pair. */ shift?: number }
const MANY = 72;

interface Part { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number }

/** Draws the whole neighbourhood in a handful of draw calls, straight into the map. */
export class CityLayer implements CustomLayerInterface {
  readonly id = 'city';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;
  waves!: WaveSolver;
  /** Runs before every picture. Returns true to keep the film rolling. */
  onTick: (dt: number) => boolean = () => false;
  /** Who stands on the street in this picture. */
  onStage: () => Sprite[] = () => [];
  /** The speaker and its ghost. */
  solids: () => Solid[] = () => [];
  readonly traffic = new Traffic();
  /** How hard the bass hits right now, and how far it sets off car alarms. */
  bass = 0;
  alarm = 0;
  pick = -1;
  hover = -1;
  /** Speaker strength minus an open window, in dB. */
  add = 0;
  blend = 1;
  rise = 1;
  /** Nobody knows yet who sleeps, so no Z and no face floats over a roof. */
  unsure = false;
  still = false;
  detail = true;
  /** 0 lies the waves flat on the street, 1 stands them up. */
  relief = 0;
  private haze = 0;
  /** Which way the bass is sent, in metres and degrees from north. `turned` goes from a circle (0) to a heart (1). */
  readonly aim = { x: 0, y: 0, heading: 0, turned: 0, size: 60, show: 0 };
  /** The dance floor, in metres. */
  readonly floor = { x: 0, y: 0, r: 5, show: 0 };
  /** How tall the waves stand: the speaker's size and the fader together. */
  loud = 1;
  /** The middle of the patch of waves that stands up, in metres. */
  patch = { x: 0, y: 0 };
  private map!: StreetMap;
  private gl!: WebGL2RenderingContext;
  private programs = new Map<string, { p: WebGLProgram; at: Map<string, WebGLUniformLocation | null>; checked: boolean }>();
  private parts: { homes?: Part; ground?: Part; zzz?: Part; signs?: Part; sprites?: Part } = {};
  private center: LngLat = [0, 0];
  /** Remembered, because asking the page for its size every frame forces a layout. */
  private screen: [number, number] = [1, 1];
  private homes!: WebGLTexture;
  private signs!: WebGLTexture;
  private faces!: WebGLTexture;
  private sheet!: WebGLTexture;
  private empty!: WebGLVertexArrayObject;
  private fleet!: { buffer: WebGLBuffer; data: Float32Array; kinds: { vao: WebGLVertexArrayObject; shadow: WebGLVertexArrayObject; from: number; count: number; now: number }[] };
  private watching = false;
  private view32 = new Float32Array(16);
  private quick = 0;
  /** The rear boxes: the one that plays, and the one that is only being tried. */
  private rear = [new Headstand(), new Headstand()];
  /** Loudness and arrival for every home, then the same number of rows saying whose sleep was just saved. */
  private values = new Float32Array(MAX_HOMES * 8);
  private dirty = false;
  /** Homes whose next wave belongs to the latest kick, not to one already under way. */
  private latest = new Uint8Array(MAX_HOMES);
  private tallest = 60;
  private grids = new Map<number, { vao: WebGLVertexArrayObject; count: number }>();
  private model: M4 | null = null;
  private view: M4 = new Float64Array(16);
  private last = 0;
  private clock = 0;
  private failed: (e: unknown) => void;

  constructor(failed: (e: unknown) => void) {
    this.failed = failed;
  }

  onAdd(map: StreetMap, gl: WebGL2RenderingContext) {
    this.map = map;
    this.gl = gl;
    const measure = () => { this.screen = [map.getCanvas().clientWidth, map.getCanvas().clientHeight]; };
    measure();
    if (!this.watching) map.on('resize', measure);
    this.watching = true;
    try {
      this.prepare();
      this.waves = new WaveSolver(gl, true);
      this.empty = gl.createVertexArray()!;
      this.fleet = this.garage();
      this.homes = this.texture(gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 256, ROWS * 2, 0, gl.RGBA, gl.FLOAT, null);
      this.signs = this.texture(gl.LINEAR);
      this.faces = this.texture(gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      this.sheet = this.texture(gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      void spriteSheet().then((c) => this.upload(this.sheet, c)).catch(this.failed);
      void faceAtlas().then((c) => this.upload(this.faces, c)).catch(this.failed);
    } catch (e) {
      this.failed(e);
    }
  }

  /** Hands every shader to the graphics driver at once, without waiting, so the first picture does not. */
  private prepare() {
    const { gl } = this;
    const all: [string, string, string][] = [['base', S.FLAT_VS, S.BASE_FS], ['ground', S.GROUND_VS, S.GROUND_FS], ['signs', S.SIGNS_VS, S.SIGNS_FS], ['beam', S.BEAM_VS, S.BEAM_FS], ['waves', S.FLAT_VS, S.WAVES_FS], ['aim', S.FLAT_VS, S.AIM_FS], ['homes', S.HOMES_VS, S.HOMES_FS], ['solid', S.SOLID_VS, S.SOLID_FS], ['swell', S.SWELL_VS, S.SWELL_FS], ['zzz', S.ZZZ_VS, S.ZZZ_FS], ['sprites', S.SPRITES_VS, S.SPRITES_FS]];
    for (const [name, vs, fs] of all) {
      const p = gl.createProgram()!;
      for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, source);
        gl.compileShader(s);
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      this.programs.set(name, { p, at: new Map(), checked: false });
    }
  }

  /** The graphics card dropped everything it was given. Nothing kept here is worth holding on to. */
  forget() {
    this.programs.clear();
    this.parts = {};
    this.grids.clear();
    this.model = null;
  }

  /** `carry` says which home each one was before, and how far the middle moved, so the show goes on while the city is laid out again. */
  setStreet(data: StreetData, mesh: { homes: Mesh; ground: Mesh; zzz: Mesh }, scene: Scene, mask: Uint8Array, carry?: { from: Int32Array; by: Cell }) {
    const { gl } = this;
    const [lng, lat] = (this.center = data.center);
    const at = MercatorCoordinate.fromLngLat({ lng, lat });
    const s = at.meterInMercatorCoordinateUnits();
    const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
    const sx = 1 / 360 / kx;
    // Match the map's own projection so pins and buildings never drift apart.
    const sy = (MercatorCoordinate.fromLngLat({ lng, lat: lat - 0.001 }).y - at.y) / (0.001 * 110_574);
    this.model = new Float64Array([sx, 0, 0, 0, 0, -sy, 0, 0, 0, 0, s, 0, at.x, at.y, 0, 1]);
    this.set('homes', mesh.homes, HOME_STRIDE, [3, 3, 3]);
    this.set('ground', mesh.ground, GROUND_STRIDE, [3, 4]);
    this.set('zzz', mesh.zzz, ZZZ_STRIDE, [3, 2]);
    const half = N / 2;
    this.traffic.still = this.still;
    this.traffic.lay(data.roads, data.center, this.place, (x, y) => {
      const cx = Math.floor(x / CELL + half), cy = Math.floor(half - y / CELL);
      return cx < 0 || cy < 0 || cx >= N || cy >= N || scene.ids[cy * N + cx] === 0;
    }, this.screen[0] < 860 ? 34 : 64, carry && { x: carry.by.x * CELL, y: -carry.by.y * CELL });
    this.paintSigns(data);
    const v = this.values, old = carry && v.slice(), t = this.waves.time;
    const was = this.latest.slice();
    this.latest.fill(0);
    if (carry) carry.from.forEach((j, i) => { if (j >= 0 && i < MAX_HOMES) this.latest[i] = was[j]!; });
    v.fill(-200);
    v.fill(0, MAX_HOMES * 4);
    for (let i = 0; i < MAX_HOMES; i++) v[i * 4 + 2] = v[i * 4 + 3] = 1e6;
    if (carry && old) {
      carry.from.forEach((j, i) => {
        if (i >= MAX_HOMES) return;
        if (j >= 0) for (let k = 0; k < 4; k++) v[i * 4 + k] = old[j * 4 + k]!;
        // New to the picture, but the music has been playing there all along.
        else v[i * 4 + 2] = t - 1;
      });
      this.waves.shift(carry.by);
    }
    this.dirty = true;
    this.tallest = scene.buildings.reduce((h, b) => Math.max(h, b.height), 0);
    this.waves.setWalls(mask);
    gl.bindVertexArray(null);
    this.map.triggerRepaint();
  }

  /** New loudness for every home, sliding from whatever is on screen now. */
  setLevels(level: Float32Array, saved?: (home: number) => boolean) {
    const v = this.values;
    const n = Math.min(level.length, MAX_HOMES);
    for (let i = 0; i < n; i++) {
      const now = v[i * 4]! + (v[i * 4 + 1]! - v[i * 4]!) * this.blend;
      v[i * 4] = now < -150 ? level[i]! : now;
      v[i * 4 + 1] = level[i]!;
      const c = (MAX_HOMES + i) * 4;
      v[c] = v[c]! + (v[c + 1]! - v[c]!) * this.blend;
      v[c + 1] = saved?.(i) ? 1 : 0;
    }
    this.blend = 0;
    this.changed();
  }

  /** Everyone back to sleep. Each home wakes only when a new wave gets to it. */
  hush() {
    const v = this.values;
    for (let i = 0; i < MAX_HOMES; i++) {
      v[i * 4] = v[i * 4 + 1]!;
      v[i * 4 + 2] = v[i * 4 + 3] = 1e6;
    }
    this.dirty = true;
  }

  /** New numbers only show if somebody asks for a picture. */
  private changed() {
    this.dirty = true;
    this.map?.triggerRepaint();
  }

  /** Has any wave reached this home yet? */
  reached(i: number) {
    const t = this.waves.time;
    return this.values[i * 4 + 3]! <= t || this.values[i * 4 + 2]! <= t;
  }

  /** Better arrival times for a kick already on its way. Homes it has reached keep theirs. */
  correct(began: number, delay: Float32Array) {
    const v = this.values, t = this.waves.time, n = Math.min(delay.length, MAX_HOMES);
    for (let i = 0; i < n; i++) if (this.latest[i] && v[i * 4 + 3]! > t) v[i * 4 + 3] = Math.max(t, began + delay[i]!);
    this.changed();
  }

  /** Tells every home when the kick that starts now will reach it. */
  setArrivals(delay: Float32Array) {
    const v = this.values;
    const t = this.waves.time;
    const n = Math.min(delay.length, MAX_HOMES);
    for (let i = 0; i < n; i++) {
      const next = v[i * 4 + 3]!;
      // One is already on its way there. Putting it off for every new kick would leave far homes waiting for ever.
      if (next > t && next < 1e5) { this.latest[i] = 0; continue; }
      if (next <= t) v[i * 4 + 2] = next;
      this.latest[i] = 1;
      v[i * 4 + 3] = t + delay[i]!;
    }
    this.changed();
  }

  prerender(gl: WebGL2RenderingContext) {
    if (!this.model) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (!this.still) this.clock = (this.clock + dt) % 3600;
    this.blend = Math.min(1, this.blend + dt * 4);
    if (this.still) this.blend = 1;
    const more = this.onTick(dt);
    this.quick = dt;
    if (this.dirty) {
      this.dirty = false;
      this.bind(0, this.homes);
      this.plain();
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, ROWS * 2, gl.RGBA, gl.FLOAT, this.values);
    }
    if (more) this.map.triggerRepaint();
  }

  render(gl: WebGL2RenderingContext, input: CustomRenderMethodInput) {
    const { homes, ground, zzz, signs } = this.parts;
    if (!this.model || !homes || !ground) return;
    this.view = multiply(input.defaultProjectionData.mainMatrix as unknown as ArrayLike<number>, this.model);
    this.view32.set(this.view);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // Tilted far enough to see the horizon, the city needs one: ground that runs on into the haze.
    this.haze = Math.max(this.relief, Math.min(1, Math.max(0, (this.map.getPitch() - 56) / 10)));
    this.use('base');
    gl.uniform1f(this.at('base', 'uHalf'), this.haze > 0.02 ? 5000 : 1000);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    this.use('ground');
    this.draw(ground);

    if (signs) {
      this.use('signs');
      const b = (this.map.getBearing() * Math.PI) / 180;
      gl.uniform2f(this.at('signs', 'uRight'), Math.cos(b), -Math.sin(b));
      this.sample('signs', 'uSigns', 0, this.signs);
      this.draw(signs);
    }

    this.stage();
    this.shadows();

    if (!this.waves.empty) {
      this.use('waves');
      gl.uniform1f(this.at('waves', 'uHalf'), S.HALF);
      gl.uniform1f(this.at('waves', 'uGlow'), 1 - this.relief * 0.45);
      this.sample('waves', 'uPicture', 0, this.waves.picture);
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    this.field(false);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthRange(0, 1);
    gl.depthMask(true);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.BLEND);
    this.use('homes');
    this.homeUniforms('homes');
    gl.uniform1f(this.at('homes', 'uPick'), this.pick);
    gl.uniform1f(this.at('homes', 'uHover'), this.hover);
    gl.uniform1f(this.at('homes', 'uRise'), this.rise);
    this.draw(homes);
    this.drawSolids();

    if (this.relief > 0.02 && !this.waves.empty) {
      this.use('swell');
      this.sample('swell', 'uPicture', 0, this.waves.picture);
      this.sample('swell', 'uState', 1, this.waves.water);
      gl.uniform1f(this.at('swell', 'uRelief'), this.relief);
      gl.uniform1f(this.at('swell', 'uLoud'), this.loud);
      gl.uniform2f(this.at('swell', 'uMiddle'), this.patch.x, this.patch.y);
      gl.uniform2f(this.at('swell', 'uSource'), this.waves.at.x, this.waves.at.y);
      gl.uniform1f(this.at('swell', 'uPhase'), this.waves.phase);
      const side = this.detail && this.screen[0] >= 860 ? 260 : 170, grid = this.sheetOf(side);
      gl.uniform1i(this.at('swell', 'uGrid'), side);
      gl.bindVertexArray(grid.vao);
      // First only how far away the water is, then its colour once per pixel. Seen through itself it looks like broken glass.
      gl.colorMask(false, false, false, false);
      gl.drawElements(gl.TRIANGLES, grid.count, gl.UNSIGNED_INT, 0);
      gl.colorMask(true, true, true, true);
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      gl.drawElements(gl.TRIANGLES, grid.count, gl.UNSIGNED_INT, 0);
      gl.depthMask(true);
    }
    if (zzz && !this.unsure) {
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      this.use('zzz');
      this.homeUniforms('zzz');
      this.sample('zzz', 'uFaces', 1, this.faces);
      // Turns metres at a given depth into pixels.
      const v = this.view;
      gl.uniform1f(this.at('zzz', 'uPixel'), Math.hypot(v[1]!, v[5]!, v[9]!) * gl.drawingBufferHeight * 0.5);
      gl.bindVertexArray(zzz.vao);
      gl.drawArrays(gl.POINTS, 0, zzz.count);
      gl.depthMask(true);
    }
    this.field(true);
    const stage = this.onStage();
    if (stage.length) {
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      this.set('sprites', { vertices: spriteMesh(stage), count: stage.length * 6 }, SPRITE_STRIDE, [3, 2, 3], gl.DYNAMIC_DRAW);
      this.use('sprites');
      gl.uniform2f(this.at('sprites', 'uScreen'), ...this.screen);
      this.sample('sprites', 'uSheet', 0, this.sheet);
      this.draw(this.parts.sprites!);
    }
    gl.bindVertexArray(null);
  }

  /** The dance floor and the glow of the bass on the ground, then its outline once more over the rooftops, or the houses would hide it. */
  private field(over: boolean) {
    const { gl, aim, floor, view: v } = this, a = (aim.heading * Math.PI) / 180, heart = aim.show * (1 - this.relief), dance = over ? 0 : floor.show;
    if (heart < 0.003 && dance < 0.003) return;
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    this.use('aim');
    gl.uniform1f(this.at('aim', 'uHalf'), 420);
    gl.uniform4f(this.at('aim', 'uAim'), aim.x, aim.y, aim.size, heart);
    gl.uniform2f(this.at('aim', 'uFace'), Math.sin(a), Math.cos(a));
    gl.uniform1f(this.at('aim', 'uTurned'), aim.turned);
    gl.uniform1f(this.at('aim', 'uOver'), Number(over));
    // Pixels to metres where the floor lies. From high up it is drawn a little larger, or nobody would find it.
    const pixel = Math.hypot(v[1]!, v[5]!, v[9]!) * this.screen[1] * 0.5, metre = Math.max(1, v[3]! * floor.x + v[7]! * floor.y + v[15]!) / pixel;
    gl.uniform4f(this.at('aim', 'uFloor'), floor.x, floor.y, Math.max(floor.r, Math.min(floor.r * 2, metre * 24)), dance);
    gl.uniform1f(this.at('aim', 'uPixel'), Math.max(1, v[3]! * aim.x + v[7]! * aim.y + v[15]!) / pixel);
    gl.uniform1f(this.at('aim', 'uBass'), this.bass);
    gl.uniform1f(this.at('aim', 'uClock'), this.clock);
    gl.uniform1f(this.at('aim', 'uStill'), Number(this.still));
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** A square sheet with `side` steps each way. Every corner is worked out once and shared by its six triangles. */
  private sheetOf(side: number) {
    let g = this.grids.get(side);
    if (g) return g;
    const { gl } = this, index = new Uint32Array(side * side * 6);
    let k = 0;
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const a = y * (side + 1) + x, b = a + side + 1;
      index[k++] = a; index[k++] = a + 1; index[k++] = b + 1; index[k++] = a; index[k++] = b + 1; index[k++] = b;
    }
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.grids.set(side, (g = { vao, count: k }));
    return g;
  }

  /** One vertex array per kind over a shared instance buffer, so nothing is rebound while drawing. */
  private garage() {
    const { gl } = this, { vertices, parts } = solidMesh();
    const mesh = gl.createBuffer()!, buffer = gl.createBuffer()!, data = new Float32Array(KINDS.length * MANY * INSTANCE);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    const each = (k: number, solid: boolean) => {
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      if (solid) {
        gl.bindBuffer(gl.ARRAY_BUFFER, mesh);
        let at = 0;
        [3, 3, 1].forEach((size, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, SOLID_STRIDE * 4, at * 4); at += size; });
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      for (let i = 0; i < 3; i++) {
        gl.enableVertexAttribArray(3 + i);
        gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, INSTANCE * 4, (k * MANY * INSTANCE + i * 4) * 4);
        gl.vertexAttribDivisor(3 + i, 1);
      }
      return vao;
    };
    const kinds = parts.map((p, k) => ({ vao: each(k, true), shadow: each(k, false), ...p, now: 0 }));
    gl.bindVertexArray(null);
    return { buffer, data, kinds };
  }

  private put = (kind: Kind, x: number, y: number, z: number, yaw: number, wide: number, high: number, seed: number, roll: number, lamps: number, cone: number, alpha: number, beam: number) => {
    const k = KINDS.indexOf(kind), row = this.fleet.kinds[k]!;
    if (row.now >= MANY) return;
    const d = this.fleet.data, i = (k * MANY + row.now++) * INSTANCE;
    d[i] = x; d[i + 1] = y; d[i + 2] = z; d[i + 3] = yaw; d[i + 4] = wide; d[i + 5] = high; d[i + 6] = seed; d[i + 7] = roll; d[i + 8] = lamps; d[i + 9] = cone; d[i + 10] = alpha; d[i + 11] = beam;
  };

  /** Moves the traffic on and gathers everything solid into the instance buffer. */
  private stage() {
    const { gl, fleet, view: v } = this;
    for (const row of fleet.kinds) row.now = 0;
    const pixel = Math.hypot(v[1]!, v[5]!, v[9]!) * this.screen[1] * 0.5;
    const solids = this.solids(), behind = solids.filter((s) => (s.shift ?? 0) < 0), [real, tried] = [behind.find((s) => s.alpha === 1), behind.find((s) => s.alpha < 1)];
    const turn = [real, tried].map((s, i) => this.rear[i]!.step(s ?? null, this.quick, this.still));
    for (const s of solids) {
      // Pixels to metres at the depth where it stands.
      const metre = Math.max(1, v[3]! * s.x + v[7]! * s.y + v[15]!) / pixel;
      const size = Math.max(s.least, s.tall * metre);
      const ahead = (s.shift ?? 0) * size, over = headOver(s === real ? turn[0]! : s === tried ? turn[1]! : 0, size * s.high, s.yaw);
      this.put(s.kind, s.x + Math.cos(s.yaw) * ahead + over.x, s.y + Math.sin(s.yaw) * ahead + over.y, s.lift * metre + over.z, s.yaw, size * s.wide, size * s.high, 0, s.roll + over.roll, 0, s.cone, s.alpha, 0);
    }
    // Seen from high up, traffic is drawn a little larger than life so it still reads as traffic.
    const centre = Math.max(1, v[15]!) / pixel, swell = Math.min(1.7, Math.max(1.05, centre * 2.3));
    const you = solids[0] ? { x: solids[0].x, y: solids[0].y } : null;
    const bounce = this.bass > 0.3 ? this.bass : 0;
    this.traffic.drive(this.quick, this.clock, you, (far) => bounce * Math.max(0, 1 - far / (this.alarm * 1.5 + 1)), this.alarm, (kind, x, y, z, yaw, size, seed, lamps, beam) => this.put(kind, x, y, z, yaw, size * swell, size * swell, seed, 0, lamps, 0, 1, beam));
    this.quick = 0;
    gl.bindBuffer(gl.ARRAY_BUFFER, fleet.buffer);
    fleet.kinds.forEach((row, k) => { if (row.now) gl.bufferSubData(gl.ARRAY_BUFFER, k * MANY * INSTANCE * 4, fleet.data, k * MANY * INSTANCE, row.now * INSTANCE); });
  }

  private shadows() {
    const { gl } = this;
    this.use('beam');
    this.fleet.kinds.forEach((row, k) => {
      if (!row.now) return;
      const speaker = k < 2, long = KINDS[k] === 'bus' ? 5.2 : KINDS[k] === 'car' ? 2.3 : KINDS[k] === 'auto' ? 1.6 : 1.1;
      if (speaker) { gl.uniform4f(this.at('beam', 'uReach'), 1.5, 1.5, 1.7, 0); gl.uniform2f(this.at('beam', 'uFoot'), 0.42, k ? 0.8 : 0.48); }
      else { gl.uniform4f(this.at('beam', 'uReach'), long + 3, long + 14, 5, 1); gl.uniform2f(this.at('beam', 'uFoot'), long, KINDS[k] === 'bus' ? 1.5 : KINDS[k] === 'scooter' ? 0.4 : 1.05); }
      gl.bindVertexArray(row.shadow);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, row.now);
    });
  }

  private drawSolids() {
    const { gl } = this;
    gl.enable(gl.BLEND);
    this.use('solid');
    const some = (from: number, to: number) => {
      for (let k = from; k < to; k++) {
        const row = this.fleet.kinds[k]!;
        if (!row.now) continue;
        gl.bindVertexArray(row.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, row.from, row.count, row.now);
      }
    };
    // Behind a building the speaker shows through as a ghost, so it can never be lost.
    gl.depthMask(false);
    gl.depthFunc(gl.GREATER);
    gl.uniform1f(this.at('solid', 'uGhost'), 1);
    some(0, 2);
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);
    gl.uniform1f(this.at('solid', 'uGhost'), 0);
    some(0, KINDS.length);
    gl.disable(gl.BLEND);
  }

  /** Metres east and north of the street's centre. */
  place = ([lng, lat]: LngLat) => ({ x: (lng - this.center[0]) * 111_320 * Math.cos((this.center[1] * Math.PI) / 180), y: (lat - this.center[1]) * 110_574 });

  lngLat = ({ x, y }: { x: number; y: number }): LngLat => [this.center[0] + x / (111_320 * Math.cos((this.center[1] * Math.PI) / 180)), this.center[1] + y / 110_574];

  /** Where the camera hangs right now, and the ground it looks at. */
  pose() {
    const inverse = invert(this.view);
    if (!inverse) return null;
    // Every line of sight meets in the eye, which is where the matrix sends depth alone.
    const w = inverse[11]!;
    const eye = { x: inverse[8]! / w, y: inverse[9]! / w, z: inverse[10]! / w };
    const p = [0, 1, 2, 3].map((r) => inverse[8 + r]! * 0.5 + inverse[12 + r]!).map((v, _, a) => v / a[3]!);
    const dx = p[0]! - eye.x, dy = p[1]! - eye.y, dz = p[2]! - eye.z;
    const k = dz < -1e-6 ? Math.min(-eye.z / dz, 600 / Math.hypot(dx, dy, dz)) : 80 / Math.hypot(dx, dy, dz);
    return { eye, target: { x: eye.x + dx * k, y: eye.y + dy * k, z: eye.z + dz * k } };
  }

  /** The same for a camera described the map's way. */
  poseOf({ center, zoom, pitch, bearing }: { center: LngLat; zoom: number; pitch: number; bearing: number }) {
    const c = this.place(center), p = (pitch * Math.PI) / 180, b = (bearing * Math.PI) / 180;
    const metresPerPixel = (40_075_016.7 * Math.cos((center[1] * Math.PI) / 180)) / (512 * 2 ** zoom);
    const far = (0.5 / Math.tan((this.map.getVerticalFieldOfView() * Math.PI) / 360)) * this.screen[1] * metresPerPixel;
    const back = Math.sin(p) * far;
    return { eye: { x: c.x - Math.sin(b) * back, y: c.y - Math.cos(b) * back, z: Math.cos(p) * far }, target: { ...c, z: 0 } };
  }

  /** Which home is under this screen point, walking down the line of sight. */
  homeAt(x: number, y: number, scene: Scene): number | null {
    const inverse = invert(this.view);
    if (!inverse) return null;
    const nx = (x / this.screen[0]) * 2 - 1, ny = 1 - (y / this.screen[1]) * 2;
    const point = (z: number) => {
      const p = [0, 1, 2, 3].map((r) => inverse[r]! * nx + inverse[4 + r]! * ny + inverse[8 + r]! * z + inverse[12 + r]!);
      return p.slice(0, 3).map((q) => q / p[3]!) as [number, number, number];
    };
    const a = point(-1), b = point(1);
    const at = (h: number) => { const t = (a[2] - h) / (a[2] - b[2]); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as const; };
    for (let h = this.tallest; h >= 0; h -= 0.75) {
      const [px, py] = at(h);
      const cx = Math.floor(px / CELL + N / 2), cy = Math.floor(N / 2 - py / CELL);
      if (cx < 0 || cy < 0 || cx >= N || cy >= N) continue;
      const i = cy * N + cx;
      if (scene.ids[i] && scene.heights[i]! >= h) return scene.ids[i]! - 1;
    }
    return null;
  }

  /** The home under this point, or the closest one within `reach` pixels: fingers are wider than houses. */
  homeNear(x: number, y: number, scene: Scene, reach: number): number | null {
    for (let r = 0; r <= reach; r += 6) for (let a = 0; a < (r ? 10 : 1); a++) {
      const i = this.homeAt(x + Math.cos(a * 0.628) * r, y + Math.sin(a * 0.628) * r, scene);
      if (i !== null) return i;
    }
    return null;
  }

  private homeUniforms(name: string) {
    const { gl } = this;
    this.sample(name, 'uHomes', 0, this.homes);
    gl.uniform1f(this.at(name, 'uTime'), this.waves.time);
    gl.uniform1f(this.at(name, 'uMix'), this.blend);
    gl.uniform1f(this.at(name, 'uAdd'), this.add);
  }

  private paintSigns(data: StreetData) {
    const signs = streetSigns(data);
    const { gl } = this;
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 1024;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.textBaseline = 'middle';
    g.font = '650 27px "Anek Latin Variable", "Noto Sans", sans-serif';
    const out: number[] = [];
    signs.forEach((s, i) => {
      const y = i * 38 + 4;
      const w = Math.min(1010, g.measureText(s.text).width + 8);
      g.fillText(s.text, 4, y + 17, 1002);
      const hx = (w * 7) / 34 / 2, hy = 3.5;
      const v = (sx: number, sy: number) => out.push(s.x, s.y, sx * hx, sy * hy, (sx < 0 ? 0 : w) / 1024, (y + (sy < 0 ? 34 : 0)) / 1024, s.angle, 0);
      v(-1, -1); v(1, -1); v(1, 1); v(-1, -1); v(1, 1); v(-1, 1);
    });
    this.upload(this.signs, c);
    this.set('signs', { vertices: new Float32Array(out), count: out.length / 8 }, 8, [4, 4]);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private set(name: keyof CityLayer['parts'], mesh: Mesh, stride: number, sizes: number[], usage: number = this.gl.STATIC_DRAW) {
    const { gl } = this;
    let part = this.parts[name];
    if (!part) part = this.parts[name] = { vao: gl.createVertexArray()!, buffer: gl.createBuffer()!, count: 0 };
    gl.bindVertexArray(part.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, part.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, usage);
    let offset = 0;
    sizes.forEach((size, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride * 4, offset * 4);
      gl.vertexAttribDivisor(i, 0);
      offset += size;
    });
    gl.bindVertexArray(null);
    part.count = mesh.count;
  }

  private draw(part: Part) {
    this.gl.bindVertexArray(part.vao);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, part.count);
  }

  private use(name: string) {
    const { gl } = this, known = this.programs.get(name)!;
    if (!known.checked) {
      known.checked = true;
      if (!gl.getProgramParameter(known.p, gl.LINK_STATUS) && !gl.isContextLost())
        throw new Error(`${name}: ${gl.getProgramInfoLog(known.p)} ${gl.getAttachedShaders(known.p)!.map((s) => gl.getShaderInfoLog(s)).join(' ')}`);
    }
    gl.useProgram(known.p);
    gl.uniformMatrix4fv(this.at(name, 'uView'), false, this.view32);
    gl.uniform1f(this.at(name, 'uClock'), this.clock);
    gl.uniform1f(this.at(name, 'uStill'), this.still ? 1 : 0);
    gl.uniform1f(this.at(name, 'uDetail'), this.detail ? 1 : 0);
    gl.uniform1f(this.at(name, 'uHaze'), this.haze);
    gl.uniform1f(this.at(name, 'uUp'), this.relief);
  }

  private at(name: string, uniform: string) {
    const known = this.programs.get(name)!;
    if (!known.at.has(uniform)) known.at.set(uniform, this.gl.getUniformLocation(known.p, uniform));
    return known.at.get(uniform)!;
  }

  private sample(name: string, uniform: string, unit: number, texture: WebGLTexture) {
    this.bind(unit, texture);
    this.gl.uniform1i(this.at(name, uniform), unit);
  }

  private bind(unit: number, texture: WebGLTexture) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
    this.gl.bindSampler(unit, null);
  }

  private plain() {
    const { gl } = this;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  private upload(texture: WebGLTexture, picture: HTMLCanvasElement) {
    const { gl } = this;
    this.plain();
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    this.bind(0, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.map.triggerRepaint();
  }

  private texture(filter: number) {
    const { gl } = this;
    const t = gl.createTexture()!;
    this.plain();
    this.bind(0, t);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, filter);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    return t;
  }
}

export function invert(m: ArrayLike<number>): M4 | null {
  const a = Array.from({ length: 4 }, (_, r) => [...Array.from({ length: 4 }, (_, c) => m[c * 4 + r]!), ...[0, 1, 2, 3].map((c) => (c === r ? 1 : 0))]);
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(a[r]![c]!) > Math.abs(a[p]![c]!)) p = r;
    if (!a[p]![c]) return null;
    [a[c], a[p]] = [a[p]!, a[c]!];
    const d = a[c]![c]!;
    a[c] = a[c]!.map((v) => v / d);
    for (let r = 0; r < 4; r++) if (r !== c) { const f = a[r]![c]!; a[r] = a[r]!.map((v, k) => v - f * a[c]![k]!); }
  }
  const o = new Float64Array(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[c * 4 + r] = a[r]![4 + c]!;
  return o;
}
