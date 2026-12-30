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

const ART = {
  box: [48, 72, wrap(48, 72, '<path d="M5 5 37 2l7 5v58l-7 5-32-3z" fill="#120a30"/><path d="M5 5 37 2v68L5 67z" fill="#ffb31f"/><path d="M37 2l7 5v58l-7 5z" fill="#c9780a"/><circle cx="21" cy="19" r="8" fill="#1b1140"/><circle cx="21" cy="19" r="3.400" fill="#ffe7ad"/><circle cx="21" cy="47" r="14" fill="#1b1140"/>')],
  cone: [28, 28, wrap(28, 28, '<circle cx="14" cy="14" r="10" fill="#3d2a7a"/><circle cx="14" cy="14" r="4.600" fill="#fb2a7b"/>')],
  shade: [64, 20, wrap(64, 20, '<defs><radialGradient id="g"><stop offset=".3" stop-color="#0c0624" stop-opacity=".75"/><stop offset="1" stop-color="#0c0624" stop-opacity="0"/></radialGradient></defs><ellipse cx="32" cy="10" rx="32" ry="10" fill="url(#g)"/>')],
  hand: [40, 48, wrap(40, 48, '<path d="M14 27V8a4 4 0 0 1 8 0v13l11 3c3 1 4 3 4 6l-2 9c-1 4-3 6-7 6h-7c-3 0-5-1-7-3L5 32c-2-3 1-7 5-5Z" fill="#fff" stroke="#1b1140" stroke-width="3" stroke-linejoin="round"/>')],
  ring: [64, 64, wrap(64, 64, '<circle cx="32" cy="32" r="28" fill="none" stroke="#ffd36b" stroke-width="5"/>')],
  calm: [68, 68, awake('calm')], thump: [68, 68, awake('thump')], awake: [68, 68, awake('awake')], shake: [68, 68, awake('shake')],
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
