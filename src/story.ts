import type { Setup } from './steps';
import { buildings } from './tally';

/** What the story needs from the page. It drives the real thing: nothing here is a recording. */
export interface Stage {
  /** Stands the saved street up with everybody asleep and the music off. */
  set(): Promise<boolean>;
  play(): Promise<void>;
  tick(last: boolean): void;
  before(): Setup;
  /** The kinder setup for this street, worked out by the same engine. */
  after(): Promise<Setup>;
  /** Somebody who is awake in the first setup and asleep in the second. */
  bedroom(before: Setup, after: Setup): number;
  awake(s: Setup): number;
  visit(home: number): void;
  leave(): void;
  close(): void;
  /** Turns the pair through a few directions, for the eye. */
  sweep(ms: number): Promise<void>;
  present(s: Setup): Promise<void>;
  finish(before: Setup | null, after: Setup | null): void;
}
class Skipped extends Error {}

/** New Year's Eve in about 45 seconds. Resolves when it is over or skipped. */
export async function tell(stage: Stage, box: HTMLElement): Promise<void> {
  box.innerHTML = '<p class="count-in" aria-hidden="true"></p><p class="caption" role="status"></p><button type="button" class="skip">Skip</button><i class="line" aria-hidden="true"></i>';
  box.hidden = false;
  document.body.classList.add('story');
  const caption = box.querySelector<HTMLElement>('.caption')!, digits = box.querySelector<HTMLElement>('.count-in')!, stop = new AbortController();
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); stop.abort(); } };
  addEventListener('keydown', key, true);
  box.querySelector('.skip')!.addEventListener('click', () => stop.abort());
  /** Skip works at once, whatever the story is waiting for. The street may be loading, or a slow phone counting. */
  const skipped = new Promise<never>((_, no) => stop.signal.addEventListener('abort', () => no(new Skipped()), { once: true }));
  skipped.catch(() => undefined);
  const wait = (ms: number) => new Promise<void>((ok, no) => {
    if (stop.signal.aborted) return no(new Skipped());
    const t = setTimeout(ok, ms);
    stop.signal.addEventListener('abort', () => { clearTimeout(t); no(new Skipped()); }, { once: true });
  });
  /** Never sooner than this, however fast the device, and never cut off by a slow one. */
  const during = async <T,>(ms: number, job: Promise<T>) => { const [v] = await Promise.race([Promise.all([job, wait(ms)]), skipped]); return v; };
  const says = (text: string) => { caption.textContent = text; caption.classList.remove('in'); void caption.offsetWidth; caption.classList.add('in'); };
  let before: Setup | null = null, after: Setup | null = null;
  try {
    says('');
    if (!(await during(0, stage.set()))) throw new Skipped();
    const kinder = stage.after();
    kinder.catch(() => undefined);
    says('New Year’s Eve. One street wants to dance. The same street wants to sleep.');
    await wait(4200);
    says('');
    for (const n of [3, 2, 1]) {
      digits.textContent = `${n}`;
      digits.classList.remove('in'); void digits.offsetWidth; digits.classList.add('in');
      stage.tick(n === 1);
      await wait(900);
    }
    digits.textContent = '';
    says('Happy New Year!');
    await during(4600, stage.play());
    before = stage.before();
    says(`One DJ setup. ${buildings(stage.awake(before))} awake.`);
    after = await during(5200, kinder);
    const home = stage.bedroom(before, after);
    says('This is one of those bedrooms. Listen.');
    stage.visit(home);
    await wait(6200);
    stage.leave();
    stage.close();
    says('Turn it down and the party dies. So aim it.');
    await wait(2600);
    says('Two speakers. The back one plays upside down and 4 milliseconds late. Behind them, the bass mostly cancels.');
    await during(4600, stage.sweep(3000));
    says('On average, the dance floor is just as loud. Watch the windows.');
    await during(6000, stage.present(after));
    says('Back in that bedroom.');
    stage.visit(home);
    await wait(4800);
    stage.leave();
  } catch (e) {
    if (!(e instanceof Skipped)) console.warn('story:', e);
  } finally {
    removeEventListener('keydown', key, true);
    document.body.classList.remove('story');
    box.hidden = true;
    box.replaceChildren();
    stage.finish(before, stop.signal.aborted ? null : after);
  }
}
