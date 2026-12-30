export type Ear = 'open' | 'closed' | 'street';
const BPM = 122;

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
  private source: AudioBufferSourceNode | null = null;
  private beat: AudioBuffer | null = null;
  private own: AudioBuffer | null = null;
  playing = false;

  private async ready() {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext());
      this.wall = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0.6, frequency: 18_000 });
      this.wall2 = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0.5, frequency: 18_000 });
      this.level = new GainNode(ctx, { gain: 0 });
      this.rumble = new GainNode(ctx, { gain: 0 });
      this.master = new GainNode(ctx, { gain: 0.9 });
      const limiter = new DynamicsCompressorNode(ctx, { threshold: -8, ratio: 12, attack: 0.004, release: 0.18 });
      // Small speakers cannot move 60 Hz, so a bent copy adds overtones the ear reads as bass.
      const bend = new WaveShaperNode(ctx, { curve: Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 3.2)) });
      const bendBand = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 150, Q: 0.7 });
      this.wall.connect(this.wall2).connect(this.level).connect(this.master);
      this.wall2.connect(bend).connect(bendBand).connect(this.rumble).connect(this.level);
      this.master.connect(limiter).connect(ctx.destination);
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    this.beat ??= await makeBeat(this.ctx.sampleRate);
    return this.ctx;
  }

  async play(ear: Ear, inRoomDb: number) {
    const ctx = await this.ready();
    if (!this.source) {
      this.source = new AudioBufferSourceNode(ctx, { buffer: this.own ?? this.beat, loop: true });
      this.source.connect(this.wall);
      this.source.start();
    }
    this.playing = true;
    this.set(ear, inRoomDb);
  }

  /** Slides to a new listening place without restarting the song. */
  set(ear: Ear, inRoomDb: number) {
    if (!this.ctx || !this.playing) return;
    const t = this.ctx.currentTime;
    const cut = ear === 'street' ? 18_000 : ear === 'open' ? 420 : 150;
    const gain = ear === 'street' ? 0.8 : 10 ** (homeGainDb(inRoomDb) / 20);
    this.wall.frequency.setTargetAtTime(cut, t, 0.08);
    this.wall2.frequency.setTargetAtTime(cut * 1.6 > 18_000 ? 18_000 : cut * 1.6, t, 0.08);
    this.level.gain.setTargetAtTime(gain, t, 0.08);
    this.rumble.gain.setTargetAtTime(ear === 'street' ? 0 : 0.55, t, 0.08);
  }

  stop() {
    if (this.ctx) this.level.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    const old = this.source;
    this.source = null;
    this.playing = false;
    if (old) setTimeout(() => { old.stop(); old.disconnect(); }, 250);
  }

  async useSong(file: File) {
    if (file.size > 40_000_000) throw new Error('That file is over 40 MB. Try a shorter song.');
    const ctx = await this.ready();
    try {
      this.own = await ctx.decodeAudioData(await file.arrayBuffer());
    } catch {
      throw new Error('This browser cannot read that file. Try an MP3 or M4A.');
    }
    this.stop();
  }
}

/** Two bars of street-party beat: kick, dhol-ish slap, hats and a bass line. */
async function makeBeat(rate: number): Promise<AudioBuffer> {
  const beat = 60 / BPM;
  const length = beat * 8;
  const ctx = new OfflineAudioContext(2, Math.round(length * rate), rate);
  const noise = ctx.createBuffer(1, rate, rate);
  const data = noise.getChannelData(0);
  let seed = 7;
  for (let i = 0; i < data.length; i++) { seed = (seed * 16807) % 2147483647; data[i] = (seed / 1073741824) - 1; }
  const env = (at: number, peak: number, fall: number) => {
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0008, at + fall);
    g.connect(ctx.destination);
    return g;
  };
  const tone = (at: number, from: number, to: number, fall: number, peak: number, type: OscillatorType = 'sine') => {
    const o = new OscillatorNode(ctx, { type, frequency: from });
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + 0.07);
    o.connect(env(at, peak, fall));
    o.start(at);
    o.stop(Math.min(length, at + fall + 0.02));
  };
  const hiss = (at: number, hz: number, fall: number, peak: number) => {
    const n = new AudioBufferSourceNode(ctx, { buffer: noise });
    n.connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: hz })).connect(env(at, peak, fall));
    n.start(at, (at * 0.37) % 0.5, fall + 0.02);
  };
  for (let b = 0; b < 8; b++) {
    tone(b * beat, 165, 52, 0.36, 0.95);
    hiss((b + 0.5) * beat, 7000, 0.07, 0.16);
    if (b % 2) hiss(b * beat, 1500, 0.16, 0.3);
    for (const s of [0.75, 1.5, 2.25, 3.25]) if (b % 4 === 0 && b * beat + s * beat < length) tone((b + s) * beat, 330, 205, 0.13, 0.32, 'triangle');
  }
  [55, 55, 65.4, 49].forEach((hz, i) => {
    for (const s of [0.5, 1.25, 1.75]) tone((i * 2 + s) * beat, hz * 1.02, hz, 0.24, 0.42, 'triangle');
  });
  return ctx.startRendering();
}
