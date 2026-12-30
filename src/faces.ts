import type { Band } from './sim/loudness';

type Key = Band['key'];
const cap = '<path d="M9 25C10 11 23 5 35 8c9 2 16 8 19 7-1 5-6 7-10 6 5 3 9 7 10 11-14-7-31-8-45-7Z" fill="#fb2a7b"/><circle cx="55" cy="15" r="5" fill="#ffe7ad"/><path d="M8 25c13-3 32-2 47 7" stroke="#ffe7ad" stroke-width="6" stroke-linecap="round" fill="none"/>';
const line = 'fill="none" stroke="#1b1140" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"';

const LOOKS: Record<Key, string> = {
  calm: `${cap}<path ${line} d="M17 41q4.500 4 9 0M37 41q4.500 4 9 0M27 51q5 3.500 9 0"/>`,
  thump: `${cap}<path ${line} d="M17 41q4.500 4 9 0M27 52h9"/><circle cx="42" cy="41" r="6" fill="#fff" stroke="#1b1140" stroke-width="3"/><circle cx="42" cy="42" r="2.300" fill="#1b1140"/>`,
  awake: `${cap}<circle cx="22" cy="41" r="7" fill="#fff" stroke="#1b1140" stroke-width="3"/><circle cx="42" cy="41" r="7" fill="#fff" stroke="#1b1140" stroke-width="3"/><circle cx="22" cy="41" r="2.500" fill="#1b1140"/><circle cx="42" cy="41" r="2.500" fill="#1b1140"/><path ${line} d="M25 55q3-4 7 0t7 0"/>`,
  shake: `<path d="M12 24 8 9l11 8 4-13 8 11 8-12 3 13 12-7-3 15Z" fill="#1b1140"/><circle cx="21" cy="37" r="8" fill="#fff" stroke="#1b1140" stroke-width="3"/><circle cx="43" cy="37" r="8" fill="#fff" stroke="#1b1140" stroke-width="3"/><circle cx="21" cy="37" r="2" fill="#1b1140"/><circle cx="43" cy="37" r="2" fill="#1b1140"/><ellipse cx="32" cy="53" rx="6.500" ry="5.500" fill="#1b1140"/><path d="M28 55q4-3 8 0" stroke="#fb2a7b" stroke-width="3" fill="none"/>`,
};
const SKIN: Record<Key, string> = { calm: '#e9deff', thump: '#e9deff', awake: '#ffd9a0', shake: '#ffb31f' };

/** The same sleeper everywhere: on the scale, in the bedroom, over the rooftops and on the poster. */
export const face = (key: Key) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" class="face" aria-hidden="true"><circle cx="32" cy="38" r="24" fill="${SKIN[key]}"/>${LOOKS[key]}</svg>`;

const Z = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><path d="M16 14h32L18 50h31" fill="none" stroke="#1b1140" stroke-width="17" stroke-linejoin="round" stroke-linecap="round"/><path d="M16 14h32L18 50h31" fill="none" stroke="#e9deff" stroke-width="9" stroke-linejoin="round" stroke-linecap="round"/></svg>';

/** Z, awake face and shaken face side by side for the graphics card. */
export async function faceAtlas(): Promise<HTMLCanvasElement> {
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 128;
  const g = c.getContext('2d')!;
  await Promise.all([Z, face('awake'), face('shake')].map(async (svg, i) => {
    const img = new Image();
    img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    await img.decode();
    g.drawImage(img, i * 128 + 6, 6, 116, 116);
  }));
  return c;
}
