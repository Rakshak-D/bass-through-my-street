export type Ear = 'open' | 'closed' | 'street';
export const BEATS = { baraat: 'Baraat', club: 'Club', garba: 'Garba' } as const;
export type BeatName = keyof typeof BEATS;

/** Real loudness squeezed into a safe headphone range. A home never beats standing at the speaker. */
export const homeGainDb = (inRoomDb: number) => Math.max(-40, Math.min(-9, (inRoomDb - 88) * 0.55 - 7));

/** Beat, room and wall. Everything is made here: no samples, no downloads. */
export class Sound {
  private ctx: AudioContext | null = null;
  private wall!: BiquadFilterNode;
  private wall2!: BiquadFilterNode;
  private level!: GainNode;
  private rumble!: GainNode;
  private master!: GainNode;
  private meter!: AnalyserNode;
  private samples = new Float32Array(1024);
  private source: AudioBufferSourceNode | null = null;
  private made = new Map<BeatName, AudioBuffer>();
  private own: AudioBuffer | null = null;
  private beat: BeatName = 'baraat';
  private where: { ear: Ear; db: number } = { ear: 'street', db: 0 };
  private pulse = 0;
  playing = false;

  private async ready() {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext());
      this.wall = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0.6, frequency: 18_000 });
      this.wall2 = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0.5, frequency: 18_000 });
      this.level = new GainNode(ctx, { gain: 0 });
      this.rumble = new GainNode(ctx, { gain: 0 });
      this.master = new GainNode(ctx, { gain: 0.9 });
      this.meter = new AnalyserNode(ctx, { fftSize: 1024 });
      const limiter = new DynamicsCompressorNode(ctx, { threshold: -8, ratio: 12, attack: 0.004, release: 0.18 });
      // Small speakers cannot move 60 Hz, so a bent copy adds overtones the ear reads as bass.
      const bend = new WaveShaperNode(ctx, { curve: Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 3.2)) });
      const bendBand = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 150, Q: 0.7 });
      this.wall.connect(this.wall2).connect(this.level).connect(this.master);
      this.wall2.connect(bend).connect(bendBand).connect(this.rumble).connect(this.level);
      this.master.connect(limiter).connect(ctx.destination);
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    return this.ctx;
  }

  async play() {
    const ctx = await this.ready();
    if (!this.own && !this.made.has(this.beat)) this.made.set(this.beat, await makeBeat(ctx.sampleRate, this.beat));
    this.cut();
    this.source = new AudioBufferSourceNode(ctx, { buffer: this.own ?? this.made.get(this.beat)!, loop: true });
    // The meter listens before the wall, so pictures move with the speaker, not the room.
    const low = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 130 });
    this.source.connect(low).connect(this.meter);
    this.source.connect(this.wall);
    this.source.start();
    this.playing = true;
    this.listenFrom(this.where.ear, this.where.db);
  }

  /** Slides to a new listening place without restarting the song. */
  listenFrom(ear: Ear, inRoomDb: number) {
    this.where = { ear, db: inRoomDb };
    if (!this.ctx || !this.playing) return;
    const t = this.ctx.currentTime;
    const cut = ear === 'street' ? 18_000 : ear === 'open' ? 420 : 150;
    const gain = ear === 'street' ? 0.8 : 10 ** (homeGainDb(inRoomDb) / 20);
    this.wall.frequency.setTargetAtTime(cut, t, 0.06);
    this.wall2.frequency.setTargetAtTime(Math.min(18_000, cut * 1.6), t, 0.06);
    this.level.gain.setTargetAtTime(gain, t, 0.06);
    this.rumble.gain.setTargetAtTime(ear === 'street' ? 0 : 0.55, t, 0.06);
  }

  /** How hard the bass is hitting right now, 0 to 1. */
  bass(dt: number) {
    if (!this.playing) return (this.pulse = Math.max(0, this.pulse - dt * 5));
    this.meter.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const v of this.samples) sum += v * v;
    const now = Math.min(1, Math.sqrt(sum / this.samples.length) * 2.6);
    return (this.pulse = Math.max(now, this.pulse - dt * 4));
  }

  private cut() {
    const old = this.source;
    this.source = null;
    if (old) setTimeout(() => { old.stop(); old.disconnect(); }, 120);
  }

  stop() {
    if (this.ctx) this.level.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
    this.playing = false;
    this.cut();
  }

  choose(beat: BeatName) {
    this.beat = beat;
    this.own = null;
  }

  async useSong(file: File) {
    if (file.size > 60_000_000) throw new Error('That file is over 60 MB. Try a shorter song.');
    const ctx = await this.ready();
    try {
      this.own = await ctx.decodeAudioData(await file.arrayBuffer());
    } catch {
      throw new Error('This browser cannot play that file. Try an MP3.');
    }
  }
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
