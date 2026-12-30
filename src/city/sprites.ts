import { face } from '../faces';
import type { PlaceKind } from '../data/tiles';

/** Everything that stands on the street and moves with the camera, drawn by the graphics card. */
const wrap = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 4}" height="${h * 4}">${body}</svg>`;
const ICONS: Record<PlaceKind, [string, string]> = {
  hospital: ['#c0104f', '<path d="M12 5v14M5 12h14"/>'],
  school: ['#1b1140', '<path d="m2 9 10-5 10 5-10 5zM6 11.500V17c3 2.500 9 2.500 12 0v-5.500"/>'],
  worship: ['#1b1140', '<path d="M4 21V11a8 8 0 0 1 16 0v10M9 21v-6a3 3 0 0 1 6 0v6"/>'],
};
const icon = (k: PlaceKind) => wrap(32, 32, `<rect x="1" y="1" width="30" height="30" rx="9" fill="#f3edff"/><g transform="translate(6 6) scale(.83)" fill="none" stroke="${ICONS[k][0]}" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round">${ICONS[k][1]}</g>`);
const awake = (k: Parameters<typeof face>[0]) => wrap(68, 68, `<circle cx="34" cy="40" r="28" fill="#fff"/><g transform="translate(2 2)">${face(k).replace(/^<svg[^>]*>|<\/svg>$/g, '')}</g>`);

/** Somebody having a good time. */
function person(colour: string, limbs: string) {
  const body = `<circle cx="13" cy="8" r="4.500"/><path d="M13 15v11" stroke-width="8"/>`;
  return `<g fill="#1b1140" stroke="#1b1140" stroke-width="7" stroke-linecap="round">${limbs}${body.replace('stroke-width="8"', 'stroke-width="12"')}</g><g fill="${colour}" stroke="${colour}" stroke-width="3.500" stroke-linecap="round">${limbs}<circle cx="13" cy="8" r="4.500" stroke="none"/><path d="M13 15v11" stroke-width="8"/></g>`;
}

const ART = {
  hand: [40, 48, wrap(40, 48, '<path d="M14 27V8a4 4 0 0 1 8 0v13l11 3c3 1 4 3 4 6l-2 9c-1 4-3 6-7 6h-7c-3 0-5-1-7-3L5 32c-2-3 1-7 5-5Z" fill="#fff" stroke="#1b1140" stroke-width="3" stroke-linejoin="round"/>')],
  ring: [64, 64, wrap(64, 64, '<circle cx="32" cy="32" r="28" fill="none" stroke="#ffd36b" stroke-width="5"/>')],
  calm: [68, 68, awake('calm')], thump: [68, 68, awake('thump')], awake: [68, 68, awake('awake')], shake: [68, 68, awake('shake')],
  dance1: [26, 40, wrap(26, 40, person('#ffb31f', '<path d="M9 17 3 7M17 17l6-10M11 26 8 37M15 26l4 11"/>'))],
  dance2: [26, 40, wrap(26, 40, person('#fb2a7b', '<path d="M9 17 2 21M17 17l6-9M11 26l-5 10M15 26l1 11"/>'))],
  dance3: [26, 40, wrap(26, 40, person('#f6f0ff', '<path d="M9 17 4 8M17 17l7 3M11 26l0 11M15 26l5 10"/>'))],
  bit: [10, 14, wrap(10, 14, '<rect x="1" y="1" width="8" height="12" rx="1.500" fill="#ffb31f"/>')], bit2: [10, 14, wrap(10, 14, '<rect x="1" y="1" width="8" height="12" rx="1.500" fill="#fb2a7b"/>')], bit3: [10, 14, wrap(10, 14, '<circle cx="5" cy="7" r="4" fill="#f6f0ff"/>')],
  hall: [44, 44, wrap(44, 44, '<rect x="1" y="1" width="42" height="42" rx="12" fill="#fb2a7b"/><path d="M9 34V20q0-3 3-3 1-6 10-10 9 4 10 10 3 0 3 3v14M17 34v-7a5 5 0 0 1 10 0v7M6 34h32M22 7V4" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>')],
  hospital: [32, 32, icon('hospital')], school: [32, 32, icon('school')], worship: [32, 32, icon('worship')],
} satisfies Record<string, [number, number, string]>;
export type Art = keyof typeof ART;

export interface Sprite {
  art: Art;
  /** Metres east and north of the street's centre. */
  x: number; y: number; z?: number;
  /** Shift from there in screen pixels: right and up. */
  dx?: number; dy?: number;
  /** The point of the picture that stands on the spot. 0,0 is its middle, 0,-1 its foot. */
  ax?: number; ay?: number;
  scale?: number; sx?: number; sy?: number; turn?: number; alpha?: number;
}

const [COLS, W, H] = [5, 204, 300];
const names = Object.keys(ART) as Art[];
const SHEET_W = COLS * W, SHEET_H = Math.ceil(names.length / COLS) * H;
const at = Object.fromEntries(names.map((n, i) => {
  const [w, h] = ART[n], k = Math.min((W - 8) / w, (H - 8) / h);
  return [n, { x: (i % COLS) * W + 4, y: Math.floor(i / COLS) * H + 4, w: w * k, h: h * k }];
})) as Record<Art, { x: number; y: number; w: number; h: number }>;

export async function spriteSheet() {
  const c = document.createElement('canvas');
  c.width = SHEET_W;
  c.height = SHEET_H;
  const g = c.getContext('2d')!;
  await Promise.all(names.map(async (n) => {
    const img = new Image();
    img.src = `data:image/svg+xml,${encodeURIComponent(ART[n][2])}`;
    await img.decode();
    g.drawImage(img, at[n].x, at[n].y, at[n].w, at[n].h);
  }));
  return c;
}

export const SPRITE_STRIDE = 8;
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const;

/** x y z | right, up in pixels | u v | alpha */
export function spriteMesh(list: Sprite[]) {
  const out = new Float32Array(list.length * 6 * SPRITE_STRIDE);
  let i = 0;
  for (const s of list) {
    const [w, h] = ART[s.art], r = at[s.art], k = s.scale ?? 1;
    const c = Math.cos(s.turn ?? 0), d = Math.sin(s.turn ?? 0);
    for (const [cx, cy] of CORNERS) {
      const px = ((cx - (s.ax ?? 0)) * w * k * (s.sx ?? 1)) / 2, py = ((cy - (s.ay ?? 0)) * h * k * (s.sy ?? 1)) / 2;
      out.set([s.x, s.y, s.z ?? 0, px * c + py * d + (s.dx ?? 0), py * c - px * d + (s.dy ?? 0), (r.x + ((cx + 1) / 2) * r.w) / SHEET_W, (r.y + ((1 - cy) / 2) * r.h) / SHEET_H, s.alpha ?? 1], i);
      i += SPRITE_STRIDE;
    }
  }
  return out;
}
