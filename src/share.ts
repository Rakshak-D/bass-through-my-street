import { heat } from './heat';
import { N, metres, type Cell } from './sim/geo';
import { SPEAKERS, SLEEP_LIMIT, inRoom, type SpeakerSize } from './sim/loudness';
import { facing } from './sim/rig';
import type { Street } from './sim/street';
import { buildings } from './tally';
import { floorChange, floorSays, louderSays, needs, steps, type Setup } from './steps';

interface Picture { street: Street; before: Setup; after: Setup | null; home: number | null; size: SpeakerSize; place: string; /** Known to be in India. If nobody knows, the picture says nothing about the law. */ india: boolean }

const W = 1200, INK = '#1b1140', PARTY = '#ffb31f', SLEEP = '#8fdcef';
/** Where anybody can open the app. A picture travels far from the page that made it, so it never names the address of a test server. */
export const PUBLIC = 'https://bass-through-my-street-mocha.vercel.app';
const say = '"Anek Latin Variable"';
/** For whoever runs the sound, so it has to be right without the rest of the app: rule 5 of the Noise Pollution Rules, 2000. */
const LAW = ['In India, loudspeakers need written permission. Outdoors they must be off from 10 pm to 6 am.', 'Only the state can allow a festive night, and then only until midnight.'];

/** The plan, as a picture to send to whoever is setting up the sound. */
export async function poster(p: Picture): Promise<Blob> {
  await Promise.all(['44px Modak', `800 110px ${say}`, `600 34px ${say}`].map((f) => document.fonts.load(f, 'Ag0')));
  const after = p.after, list = after ? steps(p.before, after, p.size) : [], notes = after ? [needs(p.before, after), louderSays(p.before, after, p.size)].filter(Boolean) : [], more = notes.length * 42, law = after && p.india ? 36 : 0, H = after ? 1010 + more + law + list.length * 58 : 1480;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  const write = (text: string, x: number, y: number, font: string) => { g.font = font; g.fillText(text, x, y); return g.measureText(text).width; };
  g.fillStyle = PARTY;
  g.fillRect(0, 0, W, H);
  g.fillStyle = INK;
  const count = (s: Setup) => p.street.awake(s.reading, p.size, s.bass + s.lift), were = count(p.before), are = after ? count(after) : were;
  write(after ? 'Party plan' : 'Bass Through My Street', 48, 70, '44px Modak');
  write(after ? `${were} → ${buildings(are)} awake` : `${buildings(were)} awake`, 44, 172, `800 ${after ? 96 : 110}px ${say}`);
  g.font = `600 32px ${say}`;
  g.fillText(fit(g, `${p.place}. ${SPEAKERS[p.size].label}.${after ? ` ${floorSays(floorChange(p.before, after))}` : ''}`, W - 100), 48, 224);
  notes.forEach((text, i) => g.fillText(text, 48, 266 + i * 42));
  const side = after ? 542 : 1104, top = 254 + more, frame = view(after ? [p.before, after] : [p.before]);
  (after ? [p.before, after] : [p.before]).forEach((s, i) => {
    const x = 48 + i * (side + 20);
    g.drawImage(plan(p, s, side, frame, i ? p.before : null), x, top);
    if (!after) return;
    g.fillStyle = i ? SLEEP : INK;
    g.fillRect(x, top, 150, 48);
    g.fillStyle = i ? INK : '#f6f0ff';
    write(i ? 'After' : 'Before', x + 18, top + 34, `700 30px ${say}`);
  });
  if (after) {
    g.fillStyle = INK;
    list.forEach((text, i) => {
      const y = top + side + 62 + i * 58;
      g.beginPath(); g.arc(70, y - 11, 21, 0, 7); g.fill();
      g.fillStyle = PARTY; g.textAlign = 'center'; write(`${i + 1}`, 70, y, `800 28px ${say}`);
      g.fillStyle = INK; g.textAlign = 'left'; g.font = `650 34px ${say}`; g.fillText(fit(g, text, W - 170), 108, y);
    });
    if (law) LAW.forEach((text, i) => write(text, 48, H - 92 - law * (1 - i), `650 26px ${say}`));
  }
  write('An estimate for comparing spots, not a decibel reading. Map © OpenStreetMap contributors © OpenMapTiles.', 48, H - 28, `500 22px ${say}`);
  g.textAlign = 'right';
  write(PUBLIC.replace('https://', ''), W - 48, 66, `600 26px ${say}`);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('Could not make the picture.'))), 'image/png'));
}

interface Frame { x: number; y: number; span: number }
/** One piece of street that holds every spot, with room around them. Both pictures use it, or nothing would seem to have moved. */
export function view(setups: Pick<Setup, 'reading' | 'floor'>[]): Frame {
  const spots = setups.flatMap((s) => [s.reading.speaker, s.floor]), xs = spots.map((s) => s.x), ys = spots.map((s) => s.y);
  const wide = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const span = Math.min(N, Math.max(300, wide + 170)), fit = (low: number, high: number) => Math.min(N - span, Math.max(0, (low + high) / 2 - span / 2));
  return { x: fit(Math.min(...xs), Math.max(...xs)), y: fit(Math.min(...ys), Math.max(...ys)), span };
}

function fit(g: CanvasRenderingContext2D, text: string, width: number) {
  while (g.measureText(text).width > width && text.length > 8) text = `${text.slice(0, -2).trimEnd()}…`;
  return text;
}

function plan({ street, home, size }: Picture, now: Setup, side: number, { x: ox, y: oy, span }: Frame, was: Setup | null) {
  const c = document.createElement('canvas');
  c.width = c.height = side;
  const g = c.getContext('2d')!, k = side / span, on = (q: Cell) => [(q.x - ox) * k, (q.y - oy) * k] as const;
  g.fillStyle = '#1f1449';
  g.fillRect(0, 0, side, side);
  const { speaker, heading } = now.reading, [sx, sy] = on(speaker), [fx, fy] = on(now.floor);
  // The bass itself: a circle, or a heart once the pair is aimed.
  const f = facing(heading ?? 0), reach = side * 0.44, shape = new Path2D();
  for (let a = 0; a <= 72; a++) {
    const t = (a / 36) * Math.PI, along = Math.cos(t) * f.x + Math.sin(t) * f.y, r = heading === null ? reach * 0.8 : reach * Math.abs(Math.sin(0.808 * (1 + along)));
    shape.lineTo(sx + Math.cos(t) * r, sy + Math.sin(t) * r);
  }
  const glow = g.createRadialGradient(sx, sy, 0, sx, sy, reach);
  glow.addColorStop(0, 'rgba(251,42,123,.85)');
  glow.addColorStop(1, 'rgba(251,42,123,.18)');
  g.fillStyle = glow;
  g.fill(shape);
  g.setTransform(k, 0, 0, k, -ox * k, -oy * k);
  street.scene.buildings.forEach((_, i) => {
    g.beginPath();
    for (const ring of street.outline(i)) ring.forEach((q, j) => (j ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
    const loud = (t: Setup) => inRoom(t.reading.level[i]!, size, 'open') + t.bass + t.lift;
    // Awake before, asleep now: the colour of sleep, as on the street.
    g.fillStyle = was && loud(was) >= SLEEP_LIMIT && loud(now) < SLEEP_LIMIT ? '#6cc3e6' : heat(loud(now));
    g.fill('evenodd');
    if (i === home) { g.strokeStyle = '#fff'; g.lineWidth = 3 / k; g.stroke(); }
  });
  g.setTransform(1, 0, 0, 1, 0, 0);
  const ring = (x: number, y: number, r: number, line: string, width: number) => { g.strokeStyle = line; g.lineWidth = width; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); };
  // The dance floor.
  g.fillStyle = 'rgba(255,179,31,.35)';
  g.beginPath(); g.arc(fx, fy, Math.max(12, now.floor.r * k), 0, 7); g.fill();
  ring(fx, fy, Math.max(12, now.floor.r * k), PARTY, 4);
  g.lineCap = g.lineJoin = 'round';
  if (was && metres(was.reading.speaker, speaker) > 1.5) {
    // Where it used to stand, and the way it went.
    const [wx, wy] = on(was.reading.speaker), a = Math.atan2(sy - wy, sx - wx), ex = sx - Math.cos(a) * 30, ey = sy - Math.sin(a) * 30;
    ring(wx, wy, 11, '#f6f0ff', 5);
    // Next to the arrow that says which way they face, a second one would only confuse.
    if (Math.hypot(ex - wx, ey - wy) > 90) {
      g.beginPath(); g.moveTo(wx + Math.cos(a) * 14, wy + Math.sin(a) * 14); g.lineTo(ex, ey);
      for (const s of [-1, 1]) { g.moveTo(ex, ey); g.lineTo(ex - Math.cos(a + s * 0.6) * 16, ey - Math.sin(a + s * 0.6) * 16); }
      g.stroke();
    }
  }
  const box = (x: number, y: number, turn: number) => {
    g.save(); g.translate(x, y); g.rotate(turn);
    g.fillStyle = INK; g.strokeStyle = PARTY; g.lineWidth = 5;
    g.beginPath(); g.roundRect(-13, -9, 26, 18, 4); g.fill(); g.stroke();
    g.restore();
  };
  if (heading === null) { box(sx, sy, 0); return c; }
  const turn = (heading * Math.PI) / 180;
  box(sx - f.x * 13, sy - f.y * 13, turn);
  box(sx + f.x * 13, sy + f.y * 13, turn);
  // Which way they face.
  const [ax, ay] = [sx + f.x * 62, sy + f.y * 62], a = Math.atan2(f.y, f.x);
  g.strokeStyle = '#fff'; g.lineWidth = 6;
  g.beginPath(); g.moveTo(sx + f.x * 32, sy + f.y * 32); g.lineTo(ax, ay);
  for (const s of [-1, 1]) { g.moveTo(ax, ay); g.lineTo(ax - Math.cos(a + s * 0.6) * 16, ay - Math.sin(a + s * 0.6) * 16); }
  g.stroke();
  return c;
}
