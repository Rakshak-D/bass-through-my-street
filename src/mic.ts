import type { LngLat } from './sim/geo';
import { CLEAR_DB, TONE_HZ, compare, middle, toneLevel, untouched } from './sim/tone';

interface World {
  /** Expected bass at a place outdoors, in dB, or null where there is no answer. */
  expected(at: LngLat): number | null;
  floor(): LngLat;
  /** Waits for a press on the map. */
  pick(): Promise<LngLat | null>;
  hush(): Promise<void>;
  closed(): void;
}
interface Row { predicted: number; measured: number; off: number; above: number }
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}`;

/** "Check it for real": one steady note from the real speakers, one phone, and differences only. */
export function realCheck(box: HTMLElement, world: World) {
  let ctx: AudioContext | null = null, stream: MediaStream | null = null, ear: AnalyserNode | null = null, tone: { stop(): void } | null = null;
  let quiet = NaN, reference: { heard: number; expected: number } | null = null, trusted = false, busy = false, gone = false;
  const rows: Row[] = [];
  box.innerHTML = `<button type="button" class="round close" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
<div class="told"><h2>Check it for real</h2><p>Set your speakers up as the map shows. Use one device to play the tone and this phone to listen.</p></div>
<div class="acts one"><button type="button" class="act tone" aria-pressed="false">Play the 63 Hz tone</button></div>
<div class="told"><p class="step" role="status"></p><p class="fine">Walk slowly in a small circle while it listens: a single note has loud and quiet patches a few steps apart. The sound is measured on this phone and never saved or sent.</p></div>
<div class="acts one"><button type="button" class="act main next"></button></div>
<table class="found" hidden><thead><tr><th scope="col">Place</th><th scope="col">Expected</th><th scope="col">Heard</th><th scope="col">Apart</th></tr></thead><tbody></tbody></table>
<div class="acts one"><button type="button" class="act copy" hidden>Copy the readings</button></div>`;
  box.hidden = false;
  const q = <T extends HTMLElement>(s: string) => box.querySelector<T>(s)!, step = q('.step'), next = q<HTMLButtonElement>('.next');
  const ask = () => {
    const [text, button] = !Number.isFinite(quiet) ? ['1. Stand on the dance floor with the tone off.', 'Listen to the silence'] : !reference ? ['2. Start the tone. Stay on the dance floor.', 'Listen here'] : [`${rows.length + 3}. Walk to another open place outdoors, then mark it on the map.`, 'Mark where I am'];
    step.textContent = text;
    next.textContent = button;
  };
  const audio = async () => { ctx ??= new AudioContext(); if (ctx.state !== 'running') await ctx.resume(); return ctx; };
  const open = async () => {
    if (ear) return ear;
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    if (gone) { stream.getTracks().forEach((t) => t.stop()); throw new Error('closed'); }
    // Asking is not enough: some phones say yes and clean the sound up all the same.
    trusted = untouched(stream.getAudioTracks()[0]!.getSettings());
    const c = await audio();
    ear = new AnalyserNode(c, { fftSize: 32768, smoothingTimeConstant: 0 });
    c.createMediaStreamSource(stream).connect(ear);
    return ear;
  };
  /** Five seconds, in overlapping pieces. */
  const listen = async () => {
    const e = await open(), piece = new Float32Array(e.fftSize), found: number[] = [];
    if (!trusted) throw new Error('This phone keeps its voice clean-up on, so its numbers cannot be trusted. Try another phone or browser.');
    await new Promise((r) => setTimeout(r, 800));
    for (let i = 0; i < 12 && !gone; i++) {
      next.textContent = `Listening ${Math.ceil((12 - i) * 0.4)}`;
      await new Promise((r) => setTimeout(r, 400));
      e.getFloatTimeDomainData(piece);
      found.push(toneLevel(piece, e.context.sampleRate));
    }
    return middle(found);
  };
  const draw = () => {
    q('.found').hidden = q('.copy').hidden = !rows.length;
    q('tbody').replaceChildren(...rows.map((r, i) => { const tr = document.createElement('tr'); for (const t of [`${i + 1}`, `${signed(r.predicted)} dB`, `${signed(r.measured)} dB`, `${Math.abs(r.off).toFixed(1)} dB`]) { const td = document.createElement('td'); td.textContent = t; tr.append(td); } return tr; }));
  };
  next.addEventListener('click', async () => {
    if (busy) return;
    busy = next.disabled = true;
    let problem = '';
    try {
      await world.hush();
      if (!Number.isFinite(quiet)) quiet = await listen();
      else if (!reference) {
        const heard = await listen(), expected = world.expected(world.floor());
        if (heard - quiet < CLEAR_DB) problem = `Only ${Math.max(0, heard - quiet).toFixed(0)} dB above the street’s own noise. It needs ${CLEAR_DB}. Turn the tone up and listen again.`;
        else if (expected === null) problem = 'The dance floor has no estimate here. Move it on the map first.';
        else reference = { heard, expected };
      } else {
        step.textContent = 'Press the place where you stand on the map.';
        box.classList.add('marking');
        const at = await world.pick();
        box.classList.remove('marking');
        const there = at && world.expected(at);
        if (there === null || there === undefined) problem = 'That place is inside a building or off the map. Mark an open place.';
        else {
          const heard = await listen();
          if (heard - quiet < CLEAR_DB) problem = `Too quiet here to tell from the street’s own noise, so this one does not count. Go closer or turn the tone up.`;
          else rows.push({ ...compare(there, reference.expected, heard, reference.heard), above: heard - quiet });
        }
      }
    } catch (e) {
      problem = (e as Error).name === 'NotAllowedError' ? 'The microphone is switched off for this page. Allow it in the browser and try again.' : (e as Error).name === 'NotFoundError' ? 'No microphone was found.' : (e as Error).message;
    }
    if (gone) return;
    busy = next.disabled = false;
    draw();
    ask();
    if (problem) step.textContent = problem;
  });
  let starting = false;
  q('.tone').addEventListener('click', async () => {
    const b = q('.tone');
    if (starting) return;
    if (tone) { tone.stop(); tone = null; }
    else {
      // A second tap while the sound is waking up would start a second tone that nothing can stop.
      starting = true;
      let c: AudioContext;
      try { await world.hush(); c = await audio(); } finally { starting = false; }
      if (gone) return;
      const o = new OscillatorNode(c, { frequency: TONE_HZ }), g = new GainNode(c, { gain: 0 });
      o.connect(g).connect(c.destination);
      g.gain.linearRampToValueAtTime(0.7, c.currentTime + 1.5);
      o.start();
      tone = { stop() { g.gain.cancelScheduledValues(c.currentTime); g.gain.setTargetAtTime(0, c.currentTime, 0.1); o.stop(c.currentTime + 0.6); } };
    }
    b.setAttribute('aria-pressed', `${!!tone}`);
    b.textContent = tone ? 'Stop the tone' : 'Play the 63 Hz tone';
  });
  q('.copy').addEventListener('click', () => {
    const text = ['place,expected_dB,heard_dB,difference_dB,above_background_dB', ...rows.map((r, i) => [i + 1, r.predicted.toFixed(1), r.measured.toFixed(1), r.off.toFixed(1), r.above.toFixed(1)].join(','))].join('\n');
    void navigator.clipboard.writeText(text).then(() => { step.textContent = 'Copied. Every reading is in there, the bad ones too.'; }, () => { step.textContent = 'Copying is blocked in this browser.'; });
  });
  const close = () => {
    if (gone) return;
    gone = true;
    tone?.stop();
    stream?.getTracks().forEach((t) => t.stop());
    setTimeout(() => void ctx?.close(), 700);
    box.hidden = true;
    box.replaceChildren();
    world.closed();
  };
  q('.close').addEventListener('click', close);
  ask();
  return close;
}
