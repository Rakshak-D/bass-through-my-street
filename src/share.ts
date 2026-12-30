import { heat } from './heat';
import { N, metres, type Cell } from './sim/geo';
import { SPEAKERS, inRoom, type SpeakerSize } from './sim/loudness';
import type { Reading, Street } from './sim/street';

interface Picture {
  street: Street; before: Reading; after: Reading | null; home: number | null; size: SpeakerSize; trim: number; trimAfter?: number; place: string;
}

const W = 1200;

/** A poster someone would actually send to the family group. */
export async function poster(p: Picture): Promise<Blob> {
  await Promise.all(['44px Modak', '800 110px "Anek Latin Variable"', '600 34px "Anek Latin Variable"'].map((f) => document.fonts.load(f, 'Ag0')));
  const after = p.after, trimAfter = p.trimAfter ?? p.trim, H = after ? 940 : 1480;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  const write = (text: string, x: number, y: number, font: string) => { g.font = font; g.fillText(text, x, y); return g.measureText(text).width; };
  const say = '"Anek Latin Variable"';
  g.fillStyle = '#ffb31f';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#1b1140';
  const were = p.street.awake(p.before, p.size, p.trim), are = after ? p.street.awake(after, p.size, trimAfter) : were;
  write('Bass Through My Street', 48, 70, '44px Modak');
  write(after && are < were ? `${were - are} more asleep` : `${are} homes awake`, 44, 176, `800 110px ${say}`);
  // What it took, in one line.
  const moved = after ? Math.round(metres(p.before.speaker, after.speaker)) : 0, down = Math.round(p.trim - trimAfter);
  const did = [moved ? `moved ${moved} m` : '', down > 0 ? `turned down ${down} dB` : ''].filter(Boolean).join(' and ');
  g.font = `600 32px ${say}`;
  g.fillText(fit(g, `${p.place}. ${SPEAKERS[p.size].label}${did ? `, ${did}` : ''}.`, W - 100), 48, 226);
  const side = after ? 542 : 1104, top = 256;
  // Both pictures show the same piece of street, or nothing would seem to have moved.
  const middle = after ? { x: (p.before.speaker.x + after.speaker.x) / 2, y: (p.before.speaker.y + after.speaker.y) / 2 } : p.before.speaker;
  (after ? [p.before, after] : [p.before]).forEach((reading, i) => {
    const x = 48 + i * (side + 20);
    g.drawImage(plan({ ...p, trim: i ? trimAfter : p.trim }, reading, side, middle, i ? p.before.speaker : null), x, top);
    if (!after) return;
    g.fillStyle = '#1b1140';
    const w = write(`${i ? are : were}`, x, top + side + 66, `800 72px ${say}`);
    write(i ? 'awake after' : 'awake before', x + w + 14, top + side + 64, `600 30px ${say}`);
  });
  write('An estimate for comparing spots, not a decibel reading. Map © OpenStreetMap.', 48, H - 24, `500 24px ${say}`);
  g.textAlign = 'right';
  write(location.host, W - 48, 66, `600 26px ${say}`);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('Could not make the picture.'))), 'image/png'));
}

function fit(g: CanvasRenderingContext2D, text: string, width: number) {
  while (g.measureText(text).width > width && text.length > 8) text = `${text.slice(0, -2).trimEnd()}…`;
  return text;
}

function plan({ street, home, size, trim }: Picture, reading: Reading, side: number, middle: Cell, from: Cell | null) {
  const c = document.createElement('canvas');
  c.width = c.height = side;
  const g = c.getContext('2d')!;
  const span = 440;
  const k = side / span;
  const ox = Math.min(N - span, Math.max(0, middle.x - span / 2));
  const oy = Math.min(N - span, Math.max(0, middle.y - span / 2));
  g.fillStyle = '#1f1449';
  g.fillRect(0, 0, side, side);
  const sx = (reading.speaker.x - ox) * k;
  const sy = (reading.speaker.y - oy) * k;
  const glow = g.createRadialGradient(sx, sy, 0, sx, sy, side * 0.42);
  glow.addColorStop(0, 'rgba(251,42,123,.65)');
  glow.addColorStop(1, 'rgba(251,42,123,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, side, side);
  g.setTransform(k, 0, 0, k, -ox * k, -oy * k);
  street.scene.buildings.forEach((_, i) => {
    g.beginPath();
    for (const ring of street.outline(i)) ring.forEach((q, j) => (j ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
    g.fillStyle = heat(inRoom(reading.level[i]!, size, 'open') + trim);
    g.fill('evenodd');
    if (i === home) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke(); }
  });
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (from && metres(from, reading.speaker) > 6) {
    // Where it used to stand, and the way it went.
    const fx = (from.x - ox) * k, fy = (from.y - oy) * k, a = Math.atan2(sy - fy, sx - fx), ex = sx - Math.cos(a) * 26, ey = sy - Math.sin(a) * 26;
    g.strokeStyle = '#f6f0ff';
    g.lineWidth = 6;
    g.lineCap = g.lineJoin = 'round';
    g.beginPath(); g.arc(fx, fy, 11, 0, 7); g.stroke();
    if (Math.hypot(ex - fx, ey - fy) > 14) {
      g.beginPath(); g.moveTo(fx + Math.cos(a) * 14, fy + Math.sin(a) * 14); g.lineTo(ex, ey);
      for (const s of [-1, 1]) { g.moveTo(ex, ey); g.lineTo(ex - Math.cos(a + s * 0.6) * 18, ey - Math.sin(a + s * 0.6) * 18); }
      g.stroke();
    }
  }
  g.fillStyle = '#1b1140';
  g.strokeStyle = '#ffb31f';
  g.lineWidth = 6;
  g.beginPath();
  g.arc(sx, sy, 16, 0, 7);
  g.fill();
  g.stroke();
  return c;
}
