import { CELL, N } from './sim/geo';
import { DT, WaveSolver, wallMask } from './sim/solver';

/** Runs one kick across an empty square on this very graphics card and measures what comes out. */
export async function checkWaves(): Promise<{ speed: number; doubling: number }> {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false });
  if (!gl) throw new Error('No WebGL2 here.');
  const solver = new WaveSolver(gl);
  try {
    solver.setWalls(wallMask(new Int32Array(N * N)));
    solver.reset({ x: N / 2, y: N / 2 });
    await solver.advanceGently(Math.round(0.72 / DT));
    const { energy, arrival } = solver.read(), at = (cells: number) => (N / 2) * N + N / 2 + cells;
    return {
      speed: (200 * CELL) / (arrival[at(300)]! - arrival[at(100)]!),
      doubling: 10 * Math.log10(energy[at(100)]! / energy[at(200)]!),
    };
  } finally {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
