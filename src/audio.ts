import { hearing, type Ear } from './sim/hearing';

export const BEATS = { baraat: 'Baraat', club: 'Club', garba: 'Garba' } as const;
export type BeatName = keyof typeof BEATS;

/** Where the ears are. `db` is the bass in the room, or on the street how far the fader is down. */
export interface Spot { ear: Ear; db: number; level?: number; away?: number; pan?: number }

const amp = (db: number) => 10 ** (db / 20);

/** Beat, street, wall and room. Everything is made here: no samples, no downloads. */
export class Sound {
  private ctx: AudioContext | null = null;
  /** Three shelves that take the treble away band by band. */
  private wall: BiquadFilterNode[] = [];
  private level!: GainNode;
  private rumble!: GainNode;
  private dry!: GainNode;
  private wet!: GainNode;
  private rattle!: GainNode;
  private pan!: StereoPannerNode;
  private fan!: GainNode;
  private night!: GainNode;
  private master!: GainNode;
  private meter!: AnalyserNode;
  private samples = new Float32Array(1024);
  private source: AudioNode | null = null;
  private low!: BiquadFilterNode;
  private made = new Map<BeatName, AudioBuffer>();
  /** Your own song: streamed when the browser can, unpacked in memory when it cannot. */
  private own: { stream: HTMLAudioElement; node: MediaElementAudioSourceNode } | { buffer: AudioBuffer } | null = null;
  private peak = 0.1;
  private beat: BeatName = 'baraat';
  private where: Spot = { ear: 'street', db: 0 };
  private pulse = 0;
  /** Goes up with every play and stop, so a slow start knows it is no longer wanted. */
  private ticket = 0;
  playing = false;
  /** Told whenever the browser or the phone starts or stops holding the sound back. */
  onHeld: (held: boolean) => void = () => {};
  /** Is a tune wanted right now, whatever the browser thinks of it? */
  private wanted = false;

  private async ready() {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
      // A phone call, a locked screen or another app can take the sound away at any time.
      ctx.onstatechange = () => { if (this.wanted && !document.hidden) this.onHeld(ctx.state !== 'running'); };
      document.addEventListener('visibilitychange', () => void this.away(document.hidden));
      this.wall = [125, 500, 2000].map((frequency) => new BiquadFilterNode(ctx, { type: 'highshelf', frequency, gain: 0 }));
      this.level = new GainNode(ctx, { gain: 0 });
      this.rumble = new GainNode(ctx, { gain: 0 });
      this.dry = new GainNode(ctx, { gain: 1 });
      this.wet = new GainNode(ctx, { gain: 0 });
      this.rattle = new GainNode(ctx, { gain: 0 });
      this.pan = new StereoPannerNode(ctx, { pan: 0 });
      this.master = new GainNode(ctx, { gain: 0.9 });
      this.meter = new AnalyserNode(ctx, { fftSize: 1024 });
      const limiter = new DynamicsCompressorNode(ctx, { threshold: -6, knee: 4, ratio: 14, attack: 0.003, release: 0.16 });
      // Small speakers cannot move 60 Hz, so a bent copy adds overtones the ear reads as bass.
      const bend = new WaveShaperNode(ctx, { curve: Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 3.2)) });
      const deep = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 110, Q: 0.6 });
      const bendBand = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 150, Q: 0.7 });
      // The meter listens before the wall, so pictures move with the speaker, not the room.
      this.low = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 130 });
      this.low.connect(this.meter);
      const [a, b, c] = this.wall as [BiquadFilterNode, BiquadFilterNode, BiquadFilterNode];
      a.connect(b).connect(c);
      c.connect(this.dry).connect(this.level);
      // Walls all along the street answer back.
      const lanes = new ConvolverNode(ctx, { buffer: lanesEcho(ctx) });
      c.connect(lanes).connect(this.wet).connect(this.level);
      c.connect(deep).connect(bend).connect(bendBand).connect(this.rumble).connect(this.level);
      this.level.connect(this.pan).connect(this.master);
      // A loose window: noise that is let through only while the bass is pushing on it.
      const hiss = noise(ctx, 1);
      const push = new WaveShaperNode(ctx, { curve: Float32Array.from({ length: 1025 }, (_, i) => Math.max(0, Math.abs(i / 512 - 1) - 0.12)) });
      const gate = new GainNode(ctx, { gain: 0 });
      this.low.connect(push).connect(gate.gain);
      hiss.connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 2300, Q: 2.4 })).connect(gate).connect(this.rattle).connect(this.master);
      // The room itself: a ceiling fan, and the night outside an open window.
      this.fan = new GainNode(ctx, { gain: 0 });
      this.night = new GainNode(ctx, { gain: 0 });
      hiss.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 260, Q: 0.4 })).connect(this.fan).connect(this.master);
      crickets(ctx).connect(this.night).connect(this.master);
      this.master.connect(limiter).connect(ctx.destination);
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    return this.ctx;
  }

  async play() {
    const mine = ++this.ticket, late = () => mine !== this.ticket;
    this.wanted = true;
    const ctx = await this.ready();
    if (!this.own && !this.made.has(this.beat)) this.made.set(this.beat, await makeBeat(ctx.sampleRate, this.beat));
    // Switched off, or on to another tune, while this one was getting ready.
    if (late()) return;
    this.cut();
    this.peak = 0.1;
    if (this.own && 'stream' in this.own) {
      this.source = this.own.node;
      try { await this.own.stream.play(); } catch (e) { if (late()) return; throw e; }
      if (late()) return;
    } else {
      const loop = new AudioBufferSourceNode(ctx, { buffer: this.own?.buffer ?? this.made.get(this.beat)!, loop: true });
      loop.start();
      this.source = loop;
    }
    this.source.connect(this.low);
    this.source.connect(this.wall[0]!);
    this.playing = true;
    this.onHeld(false);
    this.listenFrom(this.where);
  }

  /** Nobody is looking: no sound from a page in the background. It carries on where it was. */
  private async away(hidden: boolean) {
    if (!this.ctx || !this.wanted) return;
    const song = this.own && 'stream' in this.own ? this.own.stream : null;
    try {
      if (hidden) { song?.pause(); await this.ctx.suspend(); }
      else { await Promise.race([this.ctx.resume(), new Promise((_, no) => setTimeout(() => no(new Error('held')), 700))]); if (this.playing) await song?.play(); this.onHeld(false); }
    } catch { if (!document.hidden && this.wanted) this.onHeld(true); }
  }

  /** One tick of a countdown. The last one is higher. */
  async tick(last: boolean) {
    const ctx = await this.ready(), at = ctx.currentTime, o = new OscillatorNode(ctx, { type: 'triangle', frequency: last ? 988 : 659 }), g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0.28, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.32);
    o.connect(g).connect(this.master);
    o.start(at);
    o.stop(at + 0.34);
  }

  /** Lets the sound out if the browser was holding it back. */
  nudge() {
    if (!this.ctx || this.ctx.state === 'running') return;
    const song = this.playing && this.own && 'stream' in this.own ? this.own.stream : null;
    void this.ctx.resume().then(() => song?.play()).catch(() => undefined);
  }

  /** Slides to a new listening place without restarting the song. */
  listenFrom(spot: Spot) {
    this.where = spot;
    if (!this.ctx) return;
    const { ear, db, level = 0, away = 1, pan = 0 } = spot;
    const h = hearing(ear, db, level, away);
    const slide = (p: AudioParam, v: number, s = 0.06) => p.setTargetAtTime(v, this.ctx!.currentTime, s);
    this.wall.forEach((f, i) => slide(f.gain, h.duller[i]! - h.duller[i + 1]!));
    slide(this.level.gain, this.playing ? amp(h.gainDb) : 0, this.playing ? 0.06 : 0.03);
    slide(this.dry.gain, 1 - h.echo * 0.6);
    slide(this.wet.gain, h.echo);
    slide(this.rumble.gain, ear === 'street' ? 0 : 0.5);
    slide(this.rattle.gain, this.playing ? h.rattle * 0.5 : 0);
    slide(this.pan.pan, pan * (ear === 'roof' ? 0.85 : ear === 'open' ? 0.55 : 0.2));
    // Sleep has a sound of its own, and far homes are mostly made of it.
    slide(this.fan.gain, ear === 'open' || ear === 'closed' ? 0.034 : 0, 0.3);
    slide(this.night.gain, ear === 'roof' ? 0.022 : ear === 'open' ? 0.013 : ear === 'closed' ? 0.002 : 0, 0.3);
  }

  /** How hard the bass is hitting right now, 0 to 1. */
  bass(dt: number) {
    if (!this.playing) return (this.pulse = Math.max(0, this.pulse - dt * 5));
    this.meter.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const v of this.samples) sum += v * v;
    // Measured against the song's own loudest bass, so quiet recordings hit just as hard.
    const rms = Math.sqrt(sum / this.samples.length);
    this.peak = Math.max(0.06, rms, this.peak * (1 - dt * 0.04));
    const now = rms / this.peak;
    return (this.pulse = Math.max(now, this.pulse - dt * 4));
  }

  private cut() {
    const old = this.source;
    this.source = null;
    if (!old) return;
    if (old instanceof AudioBufferSourceNode) setTimeout(() => { old.stop(); old.disconnect(); }, 120);
    else {
      (old as MediaElementAudioSourceNode).mediaElement.pause();
      old.disconnect();
    }
  }

  stop() {
    this.ticket++;
    this.wanted = false;
    this.playing = false;
    this.listenFrom(this.where);
    this.cut();
  }

  choose(beat: BeatName) {
    this.beat = beat;
    this.forget();
  }

  /** Any file at all may be tried. Being played is the only test that counts. */
  async useSong(file: File) {
    const ctx = await this.ready();
    const stream = new Audio();
    stream.loop = true;
    stream.preload = 'auto';
    const url = URL.createObjectURL(file);
    const plays = await new Promise<boolean>((ok) => {
      const late = setTimeout(() => ok(false), 6000);
      stream.onloadedmetadata = () => { clearTimeout(late); ok(stream.duration > 0); };
      stream.onerror = () => { clearTimeout(late); ok(false); };
      stream.src = url;
      stream.load();
    });
    if (plays) {
      this.forget();
      this.own = { stream, node: ctx.createMediaElementSource(stream) };
      return;
    }
    URL.revokeObjectURL(url);
    if (file.size > 60_000_000) throw new Error('That file is too big to open here. Try an MP3.');
    try {
      const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
      this.forget();
      this.own = { buffer };
    } catch {
      throw new Error('No sound found in that file. Try an MP3.');
    }
  }

  private forget() {
    // The old tune is gone, so nothing is playing until somebody presses play.
    this.playing = false;
    this.cut();
    if (this.own && 'stream' in this.own) URL.revokeObjectURL(this.own.stream.src);
    this.own = null;
  }
}

function noise(ctx: BaseAudioContext, seconds: number) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds * 3, ctx.sampleRate);
  const d = buffer.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const n = new AudioBufferSourceNode(ctx, { buffer, loop: true });
  n.start();
  return n;
}

/** A second of a narrow street: a few hard slaps off nearby walls, then a dull tail. */
function lanesEcho(ctx: BaseAudioContext) {
  const rate = ctx.sampleRate, buffer = ctx.createBuffer(2, Math.round(rate * 1.1), rate);
  for (let side = 0; side < 2; side++) {
    const d = buffer.getChannelData(side);
    let dull = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / rate;
      dull += (Math.random() * 2 - 1 - dull) * (0.05 + 0.4 * Math.exp(-t * 9));
      d[i] = dull * Math.exp(-t * 5.2) * Math.min(1, t * 60);
    }
    for (const ms of [23, 41, 67, 98, 131]) d[Math.round(((ms + side * 6) / 1000) * rate)]! += 0.9 * Math.exp(-ms / 80);
  }
  return buffer;
}

/** Two crickets, slightly out of step, drawn straight into a few seconds of sound. */
function crickets(ctx: BaseAudioContext) {
  const rate = ctx.sampleRate, buffer = ctx.createBuffer(2, rate * 5, rate);
  for (let side = 0; side < 2; side++) {
    const d = buffer.getChannelData(side), hz = side ? 4350 : 4020, every = side ? 1.25 : 1;
    for (let i = 0; i < d.length; i++) {
      const t = i / rate, u = (t + side * 0.4) % every;
      const chirp = u < 0.32 ? Math.max(0, Math.sin(u * Math.PI * 2 * 28)) * Math.sin((u / 0.32) * Math.PI) : 0;
      d[i] = Math.sin(t * Math.PI * 2 * hz) * chirp;
    }
  }
  const n = new AudioBufferSourceNode(ctx, { buffer, loop: true });
  n.start();
  return n;
}

/** Two bars of street party, drummed from scratch. */
async function makeBeat(rate: number, name: BeatName): Promise<AudioBuffer> {
  const beat = 60 / { baraat: 112, club: 126, garba: 138 }[name];
  const length = beat * (name === 'garba' ? 12 : 8);
  const ctx = new OfflineAudioContext(2, Math.round(length * rate), rate);
  const noise = ctx.createBuffer(1, rate, rate);
  const data = noise.getChannelData(0);
  let seed = 7;
  for (let i = 0; i < data.length; i++) { seed = (seed * 16807) % 2147483647; data[i] = seed / 1073741824 - 1; }
  const env = (at: number, peak: number, fall: number) => {
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0008, at + fall);
    g.connect(ctx.destination);
    return g;
  };
  const tone = (b: number, from: number, to: number, fall: number, peak: number, type: OscillatorType = 'sine') => {
    const at = b * beat;
    if (at >= length) return;
    const o = new OscillatorNode(ctx, { type, frequency: from });
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + 0.07);
    o.connect(env(at, peak, fall));
    o.start(at);
    o.stop(at + fall + 0.02);
  };
  const hiss = (b: number, hz: number, fall: number, peak: number) => {
    const at = b * beat;
    const n = new AudioBufferSourceNode(ctx, { buffer: noise });
    n.connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: hz })).connect(env(at, peak, fall));
    n.start(at, (at * 0.37) % 0.5, fall + 0.02);
  };
  const kick = (b: number, peak = 0.95) => tone(b, 165, 52, 0.36, peak);
  const dhol = (b: number, peak = 0.3) => tone(b, 330, 205, 0.13, peak, 'triangle');
  const bass = (b: number, hz: number) => tone(b, hz * 1.02, hz, 0.24, 0.42, 'triangle');
  if (name === 'club') {
    for (let b = 0; b < 8; b++) { kick(b); hiss(b + 0.5, 7000, 0.07, 0.17); if (b % 2) hiss(b, 1500, 0.16, 0.3); }
    [55, 55, 65.4, 49].forEach((hz, i) => [0.5, 1.25, 1.75].forEach((s) => bass(i * 2 + s, hz)));
  } else if (name === 'baraat') {
    for (let bar = 0; bar < 8; bar += 4) {
      [0, 1.5, 2, 3.5].forEach((b, i) => kick(bar + b, i % 2 ? 0.7 : 0.95));
      [0.5, 0.75, 1, 2.5, 2.75, 3, 3.25].forEach((b, i) => dhol(bar + b, 0.24 + (i % 3) * 0.06));
      for (let b = 0; b < 4; b++) hiss(bar + b + 0.5, 6500, 0.06, 0.12);
      hiss(bar + 1, 1800, 0.12, 0.24); hiss(bar + 3, 1800, 0.12, 0.24);
      [0, 2].forEach((b) => bass(bar + b, bar ? 49 : 55));
    }
  } else {
    for (let bar = 0; bar < 12; bar += 3) {
      kick(bar); kick(bar + 1.5, 0.7);
      [1, 2, 2.5].forEach((b) => dhol(bar + b, 0.3));
      [0.5, 1, 1.5, 2, 2.5].forEach((b) => hiss(bar + b, 7500, 0.05, 0.11));
      hiss(bar + 2, 1700, 0.1, 0.2);
      bass(bar, [55, 65.4, 73.4, 49][bar / 3]!);
    }
  }
  return ctx.startRendering();
}
