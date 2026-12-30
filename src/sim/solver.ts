import { CELL, N, type Cell } from './geo';
import { SOUND_SPEED } from './level';

/** Largest stable time step for this grid, with a little headroom. */
export const DT = (CELL / (SOUND_SPEED * Math.SQRT2)) * 0.98;
const COURANT2 = ((SOUND_SPEED * DT) / CELL) ** 2;
const KICK_HZ = 50;
/** Brick and plaster soak up a little bass on each bounce. */
const WALL_ADMITTANCE = 0.05;

const VERT = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0,1); }`;

const STEP = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uState,uTrace,uWall; uniform vec2 uSource; uniform float uKick,uTime;
layout(location=0) out vec4 oState; layout(location=1) out vec4 oTrace;
const float K=${COURANT2.toFixed(8)}, B=${(Math.sqrt(COURANT2) * WALL_ADMITTANCE * 0.5).toFixed(8)};
float pick(ivec2 q,float p,inout float walls){
  if(texelFetch(uWall,q,0).r>.5){ walls+=1.; return 0.; }
  return texelFetch(uState,q,0).r-p;
}
void main(){
  ivec2 q=ivec2(gl_FragCoord.xy); vec4 trace=texelFetch(uTrace,q,0);
  if(texelFetch(uWall,q,0).r>.5 || q.x<1||q.y<1||q.x>${N - 2}||q.y>${N - 2}){ oState=vec4(0); oTrace=trace; return; }
  vec2 s=texelFetch(uState,q,0).rg; float walls=0.;
  float lap=pick(q+ivec2(1,0),s.r,walls)+pick(q-ivec2(1,0),s.r,walls)+pick(q+ivec2(0,1),s.r,walls)+pick(q-ivec2(0,1),s.r,walls);
  float b=B*walls;
  vec2 e=min(vec2(q),vec2(${N - 1})-vec2(q)); float edge=max(0.,(48.-min(e.x,e.y))/48.);
  float sponge=1.-.10*edge*edge;
  float next=(2.*s.r-(1.-b)*s.g*sponge+K*lap)/(1.+b)*sponge;
  vec2 d=vec2(q)-uSource; next+=uKick*exp(-dot(d,d)*.5);
  oState=vec4(next,s.r,0,1);
  float arrived=(trace.g==0.&&abs(next)>.004)?uTime:trace.g;
  oTrace=vec4(trace.r+next*next,arrived,0,1);
}`;

const SHOW = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uState,uTrace,uWall; uniform float uGain,uFade,uTime; uniform vec2 uSource; out vec4 o;
float at(ivec2 q){ return texelFetch(uState,clamp(q,ivec2(0),ivec2(${N - 1})),0).r; }
void main(){
  ivec2 q=ivec2(gl_FragCoord.xy); q.y=${N - 1}-q.y;
  if(texelFetch(uWall,q,0).r>.5){ o=vec4(0); return; }
  float near=(at(q+ivec2(2,0))+at(q-ivec2(2,0))+at(q+ivec2(0,2))+at(q-ivec2(0,2)))*.25;
  float far=length(vec2(q)-uSource)*${CELL};
  // Undo the natural fading with distance, so the front stays readable to the edge.
  float p=(at(q)*.65+near*.6)*uGain*sqrt(1.+far*.55);
  vec2 tr=texelFetch(uTrace,q,0).rg;
  float age=tr.g>0.?uTime-tr.g:1e3;
  float glow=clamp((log(tr.r*(1.+far*.5)+1e-9)/log(10.)+1.6)/2.8,0.,1.);
  float front=tr.g>0.?exp(-age*26.):0.;
  float crest=smoothstep(.10,.95,p), trough=smoothstep(.10,.95,-p);
  vec3 c=vec3(.62,.07,.40)*glow*(.55+.45*exp(-age*2.2));
  c+=vec3(1.,.36,.16)*front*glow;
  c+=vec3(1.,.66,.14)*crest+vec3(.45,.42,.45)*pow(crest,3.)+vec3(.95,.10,.50)*trough*.8;
  vec2 g=min(vec2(q),vec2(${N - 1})-vec2(q)); float rim=smoothstep(8.,70.,min(g.x,g.y));
  float a=clamp(max(max(c.r,c.g),c.b)*1.15,0.,1.)*rim*uFade; o=vec4(min(c,vec3(1))*rim*uFade,a);
}`;

export class Unsupported extends Error {}

/**
 * Solves the 2D wave equation on the graphics card, with buildings as walls.
 * Row 0 of every buffer is north, matching the raster.
 */
export class WaveSolver {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private step: WebGLProgram;
  private show: WebGLProgram;
  private uniforms = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private wall: WebGLTexture;
  private sides: { state: WebGLTexture; trace: WebGLTexture; fbo: WebGLFramebuffer }[] = [];
  private readFbo: WebGLFramebuffer;
  private turn = 0;
  private source: Cell = { x: N / 2, y: N / 2 };
  steps = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = N;
    const gl = this.canvas.getContext('webgl2', {
      antialias: false, depth: false, premultipliedAlpha: true, preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Unsupported('This browser has no WebGL2.');
    if (!gl.getExtension('EXT_color_buffer_float'))
      throw new Unsupported('This graphics card cannot store decimal pixels.');
    this.gl = gl;
    this.step = this.program(STEP);
    this.show = this.program(SHOW);
    this.wall = this.texture(gl.R8, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(N * N));
    for (let i = 0; i < 2; i++) {
      const state = this.texture(gl.RG32F, gl.RG, gl.FLOAT, null);
      const trace = this.texture(gl.RG32F, gl.RG, gl.FLOAT, null);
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
    gl.bindVertexArray(gl.createVertexArray());
    gl.viewport(0, 0, N, N);
  }

  setWalls(ids: Int32Array) {
    const { gl } = this;
    const mask = new Uint8Array(N * N);
    for (let i = 0; i < mask.length; i++) mask[i] = ids[i] ? 255 : 0;
    gl.bindTexture(gl.TEXTURE_2D, this.wall);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RED, gl.UNSIGNED_BYTE, mask);
  }

  /** Silence everything and get ready for one kick from here. */
  reset(source: Cell) {
    const { gl } = this;
    this.source = source;
    this.steps = 0;
    for (const side of this.sides) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, side.fbo);
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
    }
  }

  get time() {
    return this.steps * DT;
  }

  advance(count: number) {
    const { gl } = this;
    gl.useProgram(this.step);
    gl.uniform1i(this.at(this.step, 'uState'), 0);
    gl.uniform1i(this.at(this.step, 'uTrace'), 1);
    gl.uniform1i(this.at(this.step, 'uWall'), 2);
    gl.uniform2f(this.at(this.step, 'uSource'), Math.round(this.source.x), Math.round(this.source.y));
    this.bind(2, this.wall);
    for (let i = 0; i < count; i++) {
      const from = this.sides[this.turn]!;
      this.turn ^= 1;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sides[this.turn]!.fbo);
      this.bind(0, from.state);
      this.bind(1, from.trace);
      const a = (Math.PI * KICK_HZ * (this.time - 1.4 / KICK_HZ)) ** 2;
      gl.uniform1f(this.at(this.step, 'uKick'), a < 40 ? (1 - 2 * a) * Math.exp(-a) * 0.5 : 0);
      gl.uniform1f(this.at(this.step, 'uTime'), this.time + DT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.steps++;
    }
  }

  /** The same work in small bites, so slow phones stay responsive. */
  async advanceGently(count: number) {
    const { gl } = this;
    for (let left = count; left > 0; left -= 120) {
      this.advance(Math.min(120, left));
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (!fence) continue;
      while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) await new Promise((r) => setTimeout(r, 0));
      gl.deleteSync(fence);
      if (gl.isContextLost()) throw new Unsupported('The graphics card stopped responding.');
    }
  }

  draw(fade = 1) {
    const { gl } = this;
    const side = this.sides[this.turn]!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.show);
    this.bind(0, side.state);
    this.bind(1, side.trace);
    this.bind(2, this.wall);
    gl.uniform1i(this.at(this.show, 'uState'), 0);
    gl.uniform1i(this.at(this.show, 'uTrace'), 1);
    gl.uniform1i(this.at(this.show, 'uWall'), 2);
    gl.uniform1f(this.at(this.show, 'uGain'), 1.9);
    gl.uniform1f(this.at(this.show, 'uTime'), this.time);
    gl.uniform2f(this.at(this.show, 'uSource'), this.source.x, this.source.y);
    gl.uniform1f(this.at(this.show, 'uFade'), fade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Energy and first arrival time for every cell. */
  read(): { energy: Float32Array; arrival: Float32Array } {
    const raw = this.pixels('trace');
    const energy = new Float32Array(N * N);
    const arrival = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) {
      energy[i] = raw[i * 4]!;
      arrival[i] = raw[i * 4 + 1]!;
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

  private at(program: WebGLProgram, name: string) {
    let known = this.uniforms.get(program);
    if (!known) this.uniforms.set(program, (known = new Map()));
    if (!known.has(name)) known.set(name, this.gl.getUniformLocation(program, name));
    return known.get(name)!;
  }

  private texture(internal: number, format: number, type: number, data: ArrayBufferView | null) {
    const { gl } = this;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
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
