import { DEMOS } from './data/places';
import { loadStreet } from './data/tiles';
import { onRoad } from './sim/road';
import { towards, turned } from './sim/rig';
import type { SpeakerSize } from './sim/loudness';
import { WaveSolver } from './sim/solver';
import { Street, judge, price, type Plan, type Reading } from './sim/street';

export interface Row { street: string; size: SpeakerSize; buildings: number; before: number; aimed: number; aimedFloor: number; planned: number; /** How far the bass would have to come down, without moving or aiming, to wake as few. */ quieter: number; plan: { moved: number; heading: number | null; lift: number; down: number } | null }

/**
 * The numbers in the README: two subwoofers at full bass, standing where the app first puts them.
 * "Aimed" only turns them on the spot (16 headings). "Planned" is what Save their sleep answers.
 * Both hold the dance floor just as loud, on average, as the same two boxes stacked together, or say what it lost.
 */
export async function benchmark(which = DEMOS.map((_, i) => i), sizes: SpeakerSize[] = ['dj', 'wedding']): Promise<Row[]> {
  const solver = new WaveSolver(), rows: Row[] = [];
  for (const d of which.map((i) => DEMOS[i]!)) {
    const data = await loadStreet(d.center), street = new Street(d.center, data.buildings), at = street.stand(onRoad(data, d.center) ?? d.center)!, floor = street.floorFor(at);
    const now = await street.listen(solver, at), was = street.floorLevel(now, floor), turns: Reading[] = [];
    for (let k = 0; k < 16; k++) turns.push(await street.listen(solver, at, undefined, turned(towards(at, floor) + k * 22.5)));
    for (const size of sizes) {
      const ask = { protect: -1, size, trim: 0, pane: 'open' as const, floor }, before = street.awake(now, size);
      const best = turns.map((r) => judge(now, was, r, street.floorLevel(r, floor), ask)).filter((v) => v.drive <= 4 && v.louder <= 3).sort((a, b) => price(a, before, -1) - price(b, before, -1))[0];
      const plan: Plan | null = await street.plan(solver, now, ask);
      let quieter = 0;
      while (quieter < 40 && street.awake(now, size, -quieter) > (plan?.awake ?? before)) quieter += 0.1;
      rows.push({ street: d.name, size, buildings: data.buildings.length, before, aimed: best?.awake ?? before, aimedFloor: -(best?.down ?? 0), planned: plan?.awake ?? before, quieter, plan: plan && { moved: plan.moved, heading: plan.reading.heading, lift: plan.lift, down: plan.down } });
    }
  }
  return rows;
}
