import { heat } from './heat';
import { N } from './sim/geo';
import { SPEAKERS, inRoom, type SpeakerSize } from './sim/loudness';
import type { Reading, Street } from './sim/street';

interface Picture {
  street: Street; before: Reading; after: Reading | null; home: number | null; size: SpeakerSize; place: string;
}

const W = 1200;

/** A poster someone would actually send to the family group. */
export async function poster(p: Picture): Promise<Blob> {
  await Promise.all([document.fonts.load('90px Modak'), document.fonts.load('600 34px "Anek Latin Variable"')]);
  const H = p.after ? 930 : 1490;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#ffb31f';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#1b1140';
  g.font = '92px Modak';
  g.textBaseline = 'alphabetic';
  g.fillText('Bass Through My Street', 44, 116);
  g.font = '600 32px "Anek Latin Variable"';
  g.fillText(fit(g, `${p.place}. ${SPEAKERS[p.size].label}.`, W - 100), 48, 166);
  const panes = p.after ? [p.before, p.after] : [p.before];
  const side = p.after ? 542 : 1104;
  panes.forEach((reading, i) => {
    const x = 48 + i * (side + 20);
    g.drawImage(plan(p.street, reading, p.home, p.size, side), x, 196);
    g.fillStyle = '#1b1140';
    g.font = '64px Modak';
    const n = p.street.awake(reading, p.size);
    g.fillText(`${n}`, x, 196 + side + 74);
    const w = g.measureText(`${n}`).width;
    g.font = '600 30px "Anek Latin Variable"';
    g.fillText(p.after ? (i ? 'kept awake after moving' : 'buildings kept awake') : 'buildings kept awake by the bass', x + w + 16, 196 + side + 66);
  });
  g.font = '500 25px "Anek Latin Variable"';
  g.fillText('An estimate for comparing spots, not a decibel reading. Map © OpenStreetMap.', 48, H - 56);
  g.fillText(location.host, 48, H - 22);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('Could not make the picture.'))), 'image/png'));
}

function fit(g: CanvasRenderingContext2D, text: string, width: number) {
  while (g.measureText(text).width > width && text.length > 8) text = `${text.slice(0, -2).trimEnd()}…`;
  return text;
}

function plan(street: Street, reading: Reading, home: number | null, size: SpeakerSize, side: number) {
  const c = document.createElement('canvas');
  c.width = c.height = side;
  const g = c.getContext('2d')!;
  const span = 520;
  const k = side / span;
  const ox = Math.min(N - span, Math.max(0, reading.speaker.x - span / 2));
  const oy = Math.min(N - span, Math.max(0, reading.speaker.y - span / 2));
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
    g.fillStyle = heat(inRoom(reading.level[i]!, size, 'open'));
    g.fill('evenodd');
    if (i === home) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke(); }
  });
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#1b1140';
  g.strokeStyle = '#ffb31f';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(sx, sy, 14, 0, 7);
  g.fill();
  g.stroke();
  return c;
}
