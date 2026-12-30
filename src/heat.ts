/** In-room dB to colour. Lightness only ever rises, so it reads without hue. The big step is at 60 dB, where people wake: purple sleeps, pink and up is awake. */
export const HEAT: [number, string][] = [
  [34, '#46388a'], [50, '#593b9b'], [59, '#7f3a97'], [62, '#e23773'], [75, '#ff7d33'], [86, '#ffbe3d'], [100, '#fff0bd'],
];

export const heat = (db: number) => {
  if (db <= HEAT[0]![0]) return HEAT[0]![1];
  for (let i = 1; i < HEAT.length; i++) {
    const [b, cb] = HEAT[i]!;
    if (db > b) continue;
    const [a, ca] = HEAT[i - 1]!;
    const t = (db - a) / (b - a);
    const part = (hex: string, k: number) => parseInt(hex.slice(1 + k * 2, 3 + k * 2), 16);
    return `rgb(${[0, 1, 2].map((k) => Math.round(part(ca, k) + (part(cb, k) - part(ca, k)) * t)).join()})`;
  }
  return HEAT.at(-1)![1];
};
