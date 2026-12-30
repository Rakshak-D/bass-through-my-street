/** The simulated square: N x N cells of CELL metres, centred on a lng/lat point. */
export const N = 768;
export const CELL = 0.7;
export const SIZE_M = N * CELL;

export type LngLat = [number, number];
export type Cell = { x: number; y: number };

export interface Frame {
  center: LngLat;
  kx: number;
  ky: number;
}

/** Local flat-earth frame. Over half a kilometre the error is a few centimetres. */
export function makeFrame(center: LngLat): Frame {
  return { center, kx: 111_320 * Math.cos((center[1] * Math.PI) / 180), ky: 110_574 };
}

export function toCell(f: Frame, [lng, lat]: LngLat): Cell {
  return {
    x: ((lng - f.center[0]) * f.kx) / CELL + N / 2,
    y: N / 2 - ((lat - f.center[1]) * f.ky) / CELL,
  };
}

export function toLngLat(f: Frame, { x, y }: Cell): LngLat {
  return [f.center[0] + ((x - N / 2) * CELL) / f.kx, f.center[1] - ((y - N / 2) * CELL) / f.ky];
}

/** Corners in the order map image sources expect: NW, NE, SE, SW. */
export function corners(f: Frame): [LngLat, LngLat, LngLat, LngLat] {
  return [
    toLngLat(f, { x: 0, y: 0 }),
    toLngLat(f, { x: N, y: 0 }),
    toLngLat(f, { x: N, y: N }),
    toLngLat(f, { x: 0, y: N }),
  ];
}

export const metres = (a: Cell, b: Cell) => Math.hypot(a.x - b.x, a.y - b.y) * CELL;
export const inside = (c: Cell, margin = 0) =>
  c.x >= margin && c.y >= margin && c.x < N - margin && c.y < N - margin;
