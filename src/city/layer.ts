import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as StreetMap } from 'maplibre-gl';
import type { StreetData } from '../data/tiles';
import { faceAtlas } from '../faces';
import { CELL, N, type LngLat } from '../sim/geo';
import type { Scene } from '../sim/raster';
import { WaveSolver } from '../sim/solver';
import { GROUND_STRIDE, HOME_STRIDE, ZZZ_STRIDE, streetSigns, type Mesh } from './mesh';
import * as S from './shaders';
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

interface Part { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number }

/** Draws the whole neighbourhood in six draw calls, straight into the map. */
export class CityLayer implements CustomLayerInterface {
  readonly id = 'city';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;
  waves!: WaveSolver;
  /** Runs before every picture. Returns true to keep the film rolling. */
  onTick: (dt: number) => boolean = () => false;
  /** Who stands on the street in this picture. */
  onStage: () => Sprite[] = () => [];
  pick = -1;
  hover = -1;
  /** Speaker strength minus an open window, in dB. */
  add = 0;
  blend = 1;
  rise = 1;
  fade = 1;
  still = false;
  detail = true;
  /** 0 lies the waves flat on the street, 1 stands them up. */
  relief = 0;
  /** How tall the waves stand: the speaker's size and the fader together. */
  loud = 1;
  /** The middle of the patch of waves that stands up, in metres. */
  patch = { x: 0, y: 0 };
  private map!: StreetMap;
  private gl!: WebGL2RenderingContext;
  private programs = new Map<string, { p: WebGLProgram; at: Map<string, WebGLUniformLocation | null> }>();
  private parts: { homes?: Part; ground?: Part; zzz?: Part; signs?: Part; sprites?: Part } = {};
  private center: LngLat = [0, 0];
  /** Remembered, because asking the page for its size every frame forces a layout. */
  private screen: [number, number] = [1, 1];
  private homes!: WebGLTexture;
  private signs!: WebGLTexture;
  private faces!: WebGLTexture;
  private sheet!: WebGLTexture;
  private empty!: WebGLVertexArrayObject;
  private values = new Float32Array(MAX_HOMES * 4);
  private dirty = false;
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
    map.on('resize', measure);
    try {
      this.waves = new WaveSolver(gl, true);
      this.empty = gl.createVertexArray()!;
      this.homes = this.texture(gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 256, ROWS, 0, gl.RGBA, gl.FLOAT, null);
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

  setStreet(data: StreetData, mesh: { homes: Mesh; ground: Mesh; zzz: Mesh }, scene: Scene) {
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
    this.paintSigns(data);
    this.values.fill(-200);
    for (let i = 0; i < MAX_HOMES; i++) this.values[i * 4 + 2] = this.values[i * 4 + 3] = 1e6;
    this.dirty = true;
    this.waves.setWalls(scene.ids);
    gl.bindVertexArray(null);
    this.map.triggerRepaint();
  }

  /** New loudness for every home, sliding from whatever is on screen now. */
  setLevels(level: Float32Array) {
    const v = this.values;
    const n = Math.min(level.length, MAX_HOMES);
    for (let i = 0; i < n; i++) {
      const now = v[i * 4]! + (v[i * 4 + 1]! - v[i * 4]!) * this.blend;
      v[i * 4] = now < -150 ? level[i]! : now;
      v[i * 4 + 1] = level[i]!;
    }
    this.blend = 0;
    this.dirty = true;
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

  /** Has any wave reached this home yet? */
  reached(i: number) {
    const t = this.waves.time;
    return this.values[i * 4 + 3]! <= t || this.values[i * 4 + 2]! <= t;
  }

  /** Better arrival times for a kick already on its way. Homes it has reached keep theirs. */
  correct(began: number, delay: Float32Array) {
    const v = this.values, t = this.waves.time, n = Math.min(delay.length, MAX_HOMES);
    for (let i = 0; i < n; i++) if (v[i * 4 + 3]! > t) v[i * 4 + 3] = Math.max(t, began + delay[i]!);
    this.dirty = true;
  }

  /** Tells every home when the kick that starts now will reach it. */
  setArrivals(delay: Float32Array) {
    const v = this.values;
    const t = this.waves.time;
    const n = Math.min(delay.length, MAX_HOMES);
    for (let i = 0; i < n; i++) {
      if (v[i * 4 + 3]! <= t) v[i * 4 + 2] = v[i * 4 + 3]!;
      v[i * 4 + 3] = t + delay[i]!;
    }
    this.dirty = true;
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
    if (this.dirty) {
      this.dirty = false;
      this.bind(0, this.homes);
      this.plain();
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, ROWS, gl.RGBA, gl.FLOAT, this.values);
    }
    if (more) this.map.triggerRepaint();
  }

  render(gl: WebGL2RenderingContext, input: CustomRenderMethodInput) {
    const { homes, ground, zzz, signs } = this.parts;
    if (!this.model || !homes || !ground) return;
    this.view = multiply(input.defaultProjectionData.mainMatrix as unknown as ArrayLike<number>, this.model);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    this.use('base', S.FLAT_VS, S.BASE_FS);
    gl.uniform1f(this.at('base', 'uHalf'), 1000);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    this.use('ground', S.GROUND_VS, S.GROUND_FS);
    this.draw(ground);

    if (signs) {
      this.use('signs', S.SIGNS_VS, S.SIGNS_FS);
      const b = (this.map.getBearing() * Math.PI) / 180;
      gl.uniform2f(this.at('signs', 'uRight'), Math.cos(b), -Math.sin(b));
      this.sample('signs', 'uSigns', 0, this.signs);
      this.draw(signs);
    }

    this.use('waves', S.FLAT_VS, S.WAVES_FS);
    gl.uniform1f(this.at('waves', 'uHalf'), S.HALF);
    gl.uniform1f(this.at('waves', 'uGlow'), 1 - this.relief * 0.45);
    this.sample('waves', 'uPicture', 0, this.waves.picture);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthRange(0, 1);
    gl.depthMask(true);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.BLEND);
    this.use('homes', S.HOMES_VS, S.HOMES_FS);
    this.homeUniforms('homes');
    gl.uniform1f(this.at('homes', 'uPick'), this.pick);
    gl.uniform1f(this.at('homes', 'uHover'), this.hover);
    gl.uniform1f(this.at('homes', 'uRise'), this.rise);
    this.draw(homes);

    if (this.relief > 0.02) {
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      this.use('swell', S.SWELL_VS, S.SWELL_FS);
      this.sample('swell', 'uPicture', 0, this.waves.picture);
      this.sample('swell', 'uState', 1, this.waves.water);
      gl.uniform1f(this.at('swell', 'uRelief'), this.relief);
      gl.uniform1f(this.at('swell', 'uLoud'), this.loud);
      gl.uniform2f(this.at('swell', 'uMiddle'), this.patch.x, this.patch.y);
      gl.uniform2f(this.at('swell', 'uSource'), this.waves.at.x, this.waves.at.y);
      const grid = this.detail ? 300 : 170;
      gl.uniform1i(this.at('swell', 'uGrid'), grid);
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLES, 0, grid * grid * 6);
      gl.depthMask(true);
    }
    if (zzz) {
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      this.use('zzz', S.ZZZ_VS, S.ZZZ_FS);
      this.homeUniforms('zzz');
      this.sample('zzz', 'uFaces', 1, this.faces);
      // Turns metres at a given depth into pixels.
      const v = this.view;
      gl.uniform1f(this.at('zzz', 'uPixel'), Math.hypot(v[1]!, v[5]!, v[9]!) * gl.drawingBufferHeight * 0.5);
      gl.bindVertexArray(zzz.vao);
      gl.drawArrays(gl.POINTS, 0, zzz.count);
      gl.depthMask(true);
    }
    const stage = this.onStage();
    if (stage.length) {
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      this.set('sprites', { vertices: spriteMesh(stage), count: stage.length * 6 }, SPRITE_STRIDE, [3, 2, 3], gl.DYNAMIC_DRAW);
      this.use('sprites', S.SPRITES_VS, S.SPRITES_FS);
      gl.uniform2f(this.at('sprites', 'uScreen'), ...this.screen);
      this.sample('sprites', 'uSheet', 0, this.sheet);
      this.draw(this.parts.sprites!);
    }
    gl.bindVertexArray(null);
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
    const c = this.map.getCanvas();
    const inverse = invert(this.view);
    if (!inverse) return null;
    const nx = (x / c.clientWidth) * 2 - 1, ny = 1 - (y / c.clientHeight) * 2;
    const point = (z: number) => {
      const p = [0, 1, 2, 3].map((r) => inverse[r]! * nx + inverse[4 + r]! * ny + inverse[8 + r]! * z + inverse[12 + r]!);
      return p.slice(0, 3).map((q) => q / p[3]!) as [number, number, number];
    };
    const a = point(-1), b = point(1);
    const at = (h: number) => { const t = (a[2] - h) / (a[2] - b[2]); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as const; };
    for (let h = 60; h >= 0; h -= 0.75) {
      const [px, py] = at(h);
      const cx = Math.floor(px / CELL + N / 2), cy = Math.floor(N / 2 - py / CELL);
      if (cx < 0 || cy < 0 || cx >= N || cy >= N) continue;
      const i = cy * N + cx;
      if (scene.ids[i] && scene.heights[i]! >= h) return scene.ids[i]! - 1;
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

  private use(name: string, vs: string, fs: string) {
    const { gl } = this;
    let known = this.programs.get(name);
    if (!known) {
      const p = gl.createProgram()!;
      for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(s)}`);
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(p)}`);
      this.programs.set(name, (known = { p, at: new Map() }));
    }
    gl.useProgram(known.p);
    gl.uniformMatrix4fv(this.at(name, 'uView'), false, new Float32Array(this.view));
    gl.uniform1f(this.at(name, 'uClock'), this.clock);
    gl.uniform1f(this.at(name, 'uStill'), this.still ? 1 : 0);
    gl.uniform1f(this.at(name, 'uDetail'), this.detail ? 1 : 0);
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
