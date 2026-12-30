import { CELL, N, type Cell } from './geo';
import { BASS_HZ, SOUND_SPEED } from './level';
import { pushes, type Heading, type Push } from './rig';

/** Largest stable time step for this grid, with a little headroom. */
export const DT = (CELL / (SOUND_SPEED * Math.SQRT2)) * 0.98;
const COURANT2 = ((SOUND_SPEED * DT) / CELL) ** 2;
/** The kick's own pitch. At 63 Hz two thirds of what arrives sits in the octave the rooftop formula is worked out for. At 50 Hz it was only half. */
const KICK_HZ = BASS_HZ;
/** Brick and plaster soak up a little bass on each bounce. */
const WALL_ADMITTANCE = 0.05;

const VERT = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0,1); }`;

const STEP = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uState,uTrace,uWall; uniform vec2 uSource,uKick; uniform vec4 uPush; uniform float uTime,uFadeTrace,uBegan;
layout(location=0) out vec4 oState; layout(location=1) out vec4 oTrace;
const float K=${COURANT2.toFixed(8)}, B=${(Math.sqrt(COURANT2) * WALL_ADMITTANCE * 0.5).toFixed(8)};
void main(){
  ivec2 q=ivec2(gl_FragCoord.xy); vec4 trace=texelFetch(uTrace,q,0);
  // One look says whether this is a wall, and which of its four sides touch one.
  int m=int(texelFetch(uWall,q,0).r*255.+.5);
  if(m>200){ oState=vec4(0); oTrace=trace; return; }
  vec2 s=texelFetch(uState,q,0).rg;
  vec4 open=vec4((m&1)==0,(m&2)==0,(m&4)==0,(m&8)==0);
  vec4 by=vec4(texelFetch(uState,q+ivec2(1,0),0).r,texelFetch(uState,q-ivec2(1,0),0).r,texelFetch(uState,q+ivec2(0,1),0).r,texelFetch(uState,q-ivec2(0,1),0).r);
  float lap=dot(by-s.r,open), b=B*(4.-dot(open,vec4(1)));
  vec2 e=min(vec2(q),vec2(${N - 1})-vec2(q)); float edge=max(0.,(48.-min(e.x,e.y))/48.);
  float sponge=1.-.10*edge*edge;
  float next=(2.*s.r-(1.-b)*s.g*sponge+K*lap)/(1.+b)*sponge;
  vec2 d=vec2(q)-uSource, a=vec2(q)-uPush.xy, z=vec2(q)-uPush.zw;
  next+=uKick.x*exp(-dot(a,a)*.5)+uKick.y*exp(-dot(z,z)*.5);
  oState=vec4(next,s.r,0,1);
  // A repeat kick lights a cell again only when it could really have got there, not on a stray echo.
  float need=length(d)*${(CELL / SOUND_SPEED).toFixed(8)}, spent=uTime-uBegan;
  bool fresh=trace.g==0.||(uFadeTrace<1.&&trace.g<uBegan&&spent>need*.95&&spent<need*1.5+.02);
  float arrived=(fresh&&abs(next)>.004)?uTime:trace.g;
  oTrace=vec4(trace.r*uFadeTrace+next*next,arrived,0,1);
}`;

const SHOW = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uState,uTrace,uWall; uniform float uGain,uFade,uTime,uPhase; uniform vec2 uSource; out vec4 o;
// Between two steps, so the front glides however many steps a frame gets.
float at(ivec2 q){ vec2 s=texelFetch(uState,clamp(q,ivec2(0),ivec2(${N - 1})),0).rg; return mix(s.g,s.r,uPhase); }
void main(){
  ivec2 q=ivec2(gl_FragCoord.xy);
  if(texelFetch(uWall,q,0).r>.8){ o=vec4(0); return; }
  float near=(at(q+ivec2(2,0))+at(q-ivec2(2,0))+at(q+ivec2(0,2))+at(q-ivec2(0,2)))*.25;
  float far=length(vec2(q)-uSource)*${CELL};
  // Undo the natural fading with distance, so the front stays readable to the edge.
  float p=(at(q)*.65+near*.6)*uGain*sqrt(1.+far*.55);
  vec2 tr=texelFetch(uTrace,q,0).rg;
  float age=tr.g>0.?uTime-tr.g:1e3;
  float glow=clamp((log(tr.r*(1.+far*.5)+1e-9)/log(10.)+1.6)/2.8,0.,1.);
  // The very edge of the front fades in over a few metres, or it would show the grid.
  float soft=smoothstep(0.,.012,age); glow*=soft;
  float front=tr.g>0.?exp(-age*26.)*soft:0.;
  float crest=smoothstep(.10,.95,p), trough=smoothstep(.10,.95,-p);
  vec3 c=vec3(.62,.07,.40)*glow*(.55+.45*exp(-age*2.2));
  c+=vec3(1.,.36,.16)*front*glow;
  c+=vec3(1.,.66,.14)*crest+vec3(.45,.42,.45)*pow(crest,3.)+vec3(.95,.10,.50)*trough*.8;
  vec2 g=min(vec2(q),vec2(${N - 1})-vec2(q)); float rim=smoothstep(8.,70.,min(g.x,g.y));
  float a=clamp(max(max(c.r,c.g),c.b)*1.15,0.,1.)*rim*uFade; o=vec4(min(c,vec3(1))*rim*uFade,a);
}`;

/** The same picture, moved over by whole cells: the city has been laid out again around a new middle. */
const SHIFT = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uState,uTrace; uniform ivec2 uBy;
layout(location=0) out vec4 oState; layout(location=1) out vec4 oTrace;
void main(){
  ivec2 q=ivec2(gl_FragCoord.xy)+uBy; bool on=all(greaterThanEqual(q,ivec2(0)))&&all(lessThan(q,ivec2(${N})));
  oState=on?texelFetch(uState,q,0):vec4(0); oTrace=on?texelFetch(uTrace,q,0):vec4(0);
}`;

/** For every cell: 255 inside a wall, or which of its four sides touch one. The outermost ring is silent too, but nothing bounces off it. */
export function wallMask(ids: Int32Array): Uint8Array {
  const mask = new Uint8Array(N * N).fill(255);
  for (let y = 1; y < N - 1; y++) for (let i = y * N + 1, end = i + N - 2; i < end; i++)
    if (!ids[i]) mask[i] = (ids[i + 1] ? 1 : 0) | (ids[i - 1] ? 2 : 0) | (ids[i + N] ? 4 : 0) | (ids[i - N] ? 8 : 0);
  return mask;
}

/** Steps aside for a moment. Timers are held back four milliseconds each time; messages are not. */
const door = new MessageChannel(), waiting: (() => void)[] = [];
door.port1.onmessage = () => waiting.shift()?.();
const breath = () => new Promise<void>((r) => { waiting.push(r); door.port2.postMessage(0); });

export class Unsupported extends Error {}
/** Somebody moved the speaker, so this answer is no longer wanted. */
export class Stopped extends Error {}

/**
 * Solves the 2D wave equation on the graphics card, with buildings as walls.
 * Row 0 of every buffer is north, matching the raster.
 */
export class WaveSolver {
  /** The finished picture, row 0 north, ready to lay on the street. */
  readonly picture: WebGLTexture;
  private pictureFbo: WebGLFramebuffer;
  private vao: WebGLVertexArrayObject;
  private began = 0;
  private gl: WebGL2RenderingContext;
  private step: WebGLProgram;
  private show: WebGLProgram;
  private slide: WebGLProgram | null = null;
  private walls: Uint8Array | null = null;
  private blank = false;
  /** Has there been only one kick since the silence? Then nothing outruns its first wave. */
  private lone = true;
  /** How far the picture is between the last two steps, 0 to 1. */
  phase = 1;
  private uniforms = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private wall: WebGLTexture;
  private sides: { state: WebGLTexture; trace: WebGLTexture; fbo: WebGLFramebuffer }[] = [];
  private readFbo: WebGLFramebuffer;
  private turn = 0;
  private source: Cell = { x: N / 2, y: N / 2 };
  private team: Push[] = pushes(this.source, null, CELL);
  steps = 0;

  /** Pass the map's own context to draw without copying pixels between contexts. */
  constructor(shared?: WebGL2RenderingContext, private live = false) {
    const own = typeof document === 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
    own.width = own.height = 1;
    const gl = shared ?? (own as HTMLCanvasElement).getContext('webgl2', { antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) throw new Unsupported('This browser has no WebGL2.');
    const full = !!gl.getExtension('EXT_color_buffer_float');
    if (!full && !gl.getExtension('EXT_color_buffer_half_float'))
      throw new Unsupported('This graphics card cannot store decimal pixels.');
    const [store, kind] = full ? [gl.RG32F, gl.FLOAT] : [gl.RG16F, gl.HALF_FLOAT];
    this.gl = gl;
    this.step = this.program(STEP);
    this.show = this.program(SHOW);
    this.wall = this.texture(gl.R8, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(N * N));
    for (let i = 0; i < 2; i++) {
      const state = this.texture(store, gl.RG, kind, null);
      const trace = this.texture(store, gl.RG, kind, null);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, state, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, trace, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Unsupported('This graphics card refused the simulation buffers.');
      this.sides.push({ state, trace, fbo });
    }
    this.readFbo = gl.createFramebuffer()!;
    this.vao = gl.createVertexArray()!;
    this.picture = this.texture(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    this.pictureFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pictureFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.picture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** A shared context arrives in any state, so set everything these passes rely on. */
  private claim() {
    const { gl } = this;
    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, N, N);
    gl.colorMask(true, true, true, true);
    for (const c of [gl.BLEND, gl.DEPTH_TEST, gl.STENCIL_TEST, gl.SCISSOR_TEST, gl.CULL_FACE]) gl.disable(c);
  }

  setWalls(mask: Uint8Array) {
    const { gl } = this;
    if (this.walls === mask) return;
    this.walls = mask;
    gl.bindTexture(gl.TEXTURE_2D, this.wall);
    this.plainPixels();
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RED, gl.UNSIGNED_BYTE, mask);
  }

  /** Silence everything and get ready for one kick from here. */
  reset(source: Cell, heading: Heading = null) {
    const { gl } = this;
    this.aim(source, heading);
    this.began = this.time;
    this.lone = true;
    this.claim();
    for (const side of this.sides) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, side.fbo);
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
    }
  }

  /** Carries the waves over to a street laid out around another middle, `by` cells away. */
  shift(by: Cell) {
    const { gl } = this, from = this.sides[this.turn]!;
    this.slide ??= this.program(SHIFT);
    this.claim();
    this.turn ^= 1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sides[this.turn]!.fbo);
    gl.useProgram(this.slide);
    this.bind(0, from.state);
    this.bind(1, from.trace);
    gl.uniform1i(this.spot(this.slide, 'uState'), 0);
    gl.uniform1i(this.spot(this.slide, 'uTrace'), 1);
    gl.uniform2i(this.spot(this.slide, 'uBy'), by.x, by.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.source = { x: this.source.x - by.x, y: this.source.y - by.y };
    this.team = this.team.map((p) => ({ ...p, x: p.x - by.x, y: p.y - by.y }));
  }

  /** Another kick, without silencing the waves already on their way. */
  kick(source: Cell, heading: Heading = null) {
    this.aim(source, heading);
    this.began = this.time;
    this.lone = false;
  }

  private aim(source: Cell, heading: Heading) {
    this.source = { x: Math.round(source.x), y: Math.round(source.y) };
    this.team = pushes(this.source, heading, CELL);
  }

  private plainPixels() {
    const { gl } = this;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  get lost() { return this.gl.isContextLost(); }

  /** Raw pressure right now, for drawing the waves in relief. */
  get water() { return this.sides[this.turn]!.state; }
  get at() { return this.source; }

  get time() {
    return this.steps * DT;
  }

  advance(count: number) {
    const { gl } = this;
    this.claim();
    gl.useProgram(this.step);
    gl.uniform1f(this.spot(this.step, 'uFadeTrace'), this.live ? 0.9975 : 1);
    gl.uniform1f(this.spot(this.step, 'uBegan'), this.began);
    gl.uniform1i(this.spot(this.step, 'uState'), 0);
    gl.uniform1i(this.spot(this.step, 'uTrace'), 1);
    gl.uniform1i(this.spot(this.step, 'uWall'), 2);
    gl.uniform2f(this.spot(this.step, 'uSource'), Math.round(this.source.x), Math.round(this.source.y));
    const [one, two = { ...one!, gain: 0 }] = this.team;
    gl.uniform4f(this.spot(this.step, 'uPush'), one!.x, one!.y, two.x, two.y);
    // The beat is worked out for the exact moment, so a delay need not be a whole number of steps.
    const beat = ({ gain, delay }: Push) => { const a = (Math.PI * KICK_HZ * (this.time - this.began - delay - 1.4 / KICK_HZ)) ** 2; return a < 40 ? gain * (1 - 2 * a) * Math.exp(-a) * 0.5 : 0; };
    this.bind(2, this.wall);
    // Before the first wave gets somewhere there is nothing to work out. Only from silence, and only when nobody is watching.
    const { x, y } = this.source, front = Math.ceil(((this.time - this.began) / DT + count) * Math.sqrt(COURANT2) * 1.04) + 16;
    const ahead = !this.live && this.lone && front < N;
    if (ahead) { gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.max(0, Math.round(x) - front), Math.max(0, Math.round(y) - front), front * 2 + 1, front * 2 + 1); }
    for (let i = 0; i < count; i++) {
      const from = this.sides[this.turn]!;
      this.turn ^= 1;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sides[this.turn]!.fbo);
      this.bind(0, from.state);
      this.bind(1, from.trace);
      gl.uniform2f(this.spot(this.step, 'uKick'), beat(one!), beat(two));
      gl.uniform1f(this.spot(this.step, 'uTime'), this.time + DT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.steps++;
    }
    if (ahead) gl.disable(gl.SCISSOR_TEST);
  }

  /** The same work in small bites, so slow phones stay responsive. */
  async advanceGently(count: number, stop: () => boolean = () => false) {
    const { gl } = this;
    let bite = 32;
    for (let left = count; left > 0; ) {
      const n = Math.min(bite, left);
      const t = performance.now();
      this.advance(n);
      left -= n;
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (!fence) continue;
      while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) await breath();
      gl.deleteSync(fence);
      // Leave room for the map to draw between bites, whatever the graphics chip.
      const took = performance.now() - t;
      // The map's own frame is part of the wait, so tiny bites would only crawl.
      bite = took < 16 ? Math.min(192, bite * 2) : took > 45 ? Math.max(24, bite >> 1) : bite;
      // Always step aside once, or word that this run is stale could never get in.
      await breath();
      if (stop()) throw new Stopped();
      if (gl.isContextLost()) throw new Unsupported('The graphics card stopped responding.');
    }
  }

  /** Is there anything at all in the picture? */
  get empty() { return this.blank; }

  draw(fade = 1) {
    const { gl } = this;
    if (!fade && this.blank) return;
    this.blank = !fade;
    const side = this.sides[this.turn]!;
    this.claim();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pictureFbo);
    gl.useProgram(this.show);
    this.bind(0, side.state);
    this.bind(1, side.trace);
    this.bind(2, this.wall);
    gl.uniform1i(this.spot(this.show, 'uState'), 0);
    gl.uniform1i(this.spot(this.show, 'uTrace'), 1);
    gl.uniform1i(this.spot(this.show, 'uWall'), 2);
    gl.uniform1f(this.spot(this.show, 'uGain'), 1.9);
    gl.uniform1f(this.spot(this.show, 'uTime'), this.time - (1 - this.phase) * DT);
    gl.uniform1f(this.spot(this.show, 'uPhase'), this.phase);
    gl.uniform2f(this.spot(this.show, 'uSource'), this.source.x, this.source.y);
    gl.uniform1f(this.spot(this.show, 'uFade'), fade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Energy and first arrival time for every cell. */
  read(): { energy: Float32Array; arrival: Float32Array } {
    const raw = this.pixels('trace');
    const energy = new Float32Array(N * N);
    const arrival = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) {
      energy[i] = raw[i * 4]!;
      arrival[i] = raw[i * 4 + 1]! ? raw[i * 4 + 1]! - this.began : 0;
    }
    return { energy, arrival };
  }

  private pixels(which: 'state' | 'trace') {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.readFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sides[this.turn]![which], 0);
    const raw = new Float32Array(N * N * 4);
    gl.readPixels(0, 0, N, N, gl.RGBA, gl.FLOAT, raw);
    return raw;
  }

  private bind(unit: number, tex: WebGLTexture) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, tex);
  }

  private spot(program: WebGLProgram, name: string) {
    let known = this.uniforms.get(program);
    if (!known) this.uniforms.set(program, (known = new Map()));
    if (!known.has(name)) known.set(name, this.gl.getUniformLocation(program, name));
    return known.get(name)!;
  }

  private texture(internal: number, format: number, type: number, data: ArrayBufferView | null) {
    const { gl } = this;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    this.plainPixels();
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, N, N, 0, format, type, data);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private program(fragment: string) {
    const { gl } = this;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader failed to compile.');
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) ?? 'Shader failed to link.');
    return program;
  }
}
