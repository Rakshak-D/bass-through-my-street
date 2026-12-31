import { findPlaces, fold, warmPlaces } from './data/gazetteer';
import { DEMOS, askHalls, askNominatim, askPhoton, parseCoordinates, type Found } from './data/places';
import { Recent } from './sim/engine';
import { metres, type LngLat } from './sim/geo';

const ICON: Record<NonNullable<Found['kind']>, string> = {
  city: '<path d="M4 21V9l6-3v15M10 21h10V11l-6-3M7 12v.01M7 16v.01M14 13v.01M14 17v.01M17 13v.01M17 17v.01"/>',
  area: '<path d="M12 21s7-6.200 7-11.500A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21Z"/><circle cx="12" cy="9.500" r="2.500"/>',
  road: '<path d="M7 21 10 3M17 21 14 3M12 5v2M12 11v2M12 17v2"/>',
  past: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  hall: '<path d="M3 21V11l9-7 9 7v10M9 21v-6a3 3 0 0 1 6 0v6M12 4V2"/>',
  home: '<path d="M3 18v-6h18v6M3 15h18M5 12V8a2 2 0 0 1 2-2h4v6"/>',
  more: '<circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/>',
};
const KEPT = 'streets-visited';
const NONE = 'No street found. Try the area and the city.';

/** The search box: suggestions from the first letter, arrow keys, and no waiting on anyone's server. */
export class Search {
  private items: Found[] = [];
  /** The text these suggestions belong to. */
  private about = '';
  private chosen = -1;
  private online: AbortController | null = null;
  private asked = new Recent<Found[]>(40);
  private timer = 0;
  private warm = 0;
  private troubled = 0;
  private lastAsked = -1e9;
  private turn = 0;
  /** Looking for somebody's bed instead of a street to visit. */
  private bed = false;
  private title = 'Find your street';

  constructor(
    form: HTMLFormElement, private box: HTMLInputElement, private list: HTMLElement,
    private world: { near(): LngLat; roads(): { text: string; line: LngLat[] }[]; known(): { name: string; at: LngLat; hall: boolean }[]; go(f: Found): void; sleeper(f: Found): void; warm(at: LngLat): void },
  ) {
    box.addEventListener('focus', () => { warmPlaces(); void this.type(); });
    form.addEventListener('pointerenter', () => warmPlaces(), { once: true });
    box.addEventListener('input', () => void this.type());
    box.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = this.items.length;
        if (n) this.choose((this.chosen + (e.key === 'ArrowDown' ? 1 : this.chosen < 0 ? 0 : -1) + n) % n);
      } else if (e.key === 'Escape') { this.close(); this.items = []; this.about = ''; this.chosen = -1; this.list.replaceChildren(); box.value = ''; this.street(); box.blur(); }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      // Quicker on Enter than the first list was to load? Wait for it.
      if (this.about !== box.value.trim()) await this.type();
      // Still an answer to older words: a newer look is on its way.
      if (this.about !== box.value.trim()) return;
      const pick = this.items[Math.max(0, this.chosen)];
      if (pick) this.pick(pick);
      else if (box.value.trim()) void this.askEveryone();
      else box.focus();
    });
    // Tabbing away closes the list as well.
    box.closest('.sign')!.addEventListener('focusout', (e) => { const to = (e as FocusEvent).relatedTarget as Element | null; if (to && !to.closest('.sign')) this.close(); });
    document.addEventListener('pointerdown', (e) => { if (!(e.target as Element).closest('.sign')) { this.close(); if (!box.value) this.street(); } });
  }

  /** "Whose sleep matters?": the same box, now asking for a home. */
  forHome() {
    this.bed = true;
    this.box.form!.classList.add('bed');
    this.box.placeholder = 'Their street or landmark';
    this.box.value = '';
    this.box.focus();
    void this.type();
  }
  /** Back to asking for streets. */
  street() {
    this.bed = false;
    this.box.form!.classList.remove('bed');
    this.box.placeholder = this.title;
  }
  /** Where you are, in the box, so a search visibly lands somewhere. */
  arrived(place: string) {
    this.title = place;
    if (!this.bed) this.box.placeholder = place;
  }
  get wantsHome() { return this.bed; }

  private close() {
    this.turn++;
    this.online?.abort();
    clearTimeout(this.timer);
    this.list.hidden = true;
    this.box.setAttribute('aria-expanded', 'false');
  }

  private async type() {
    const text = this.box.value.trim(), mine = ++this.turn;
    this.online?.abort();
    clearTimeout(this.timer);
    if (!text && this.bed) return this.note('Type it here, or just press their building.');
    if (!text) return this.showStart([...past(), ...DEMOS.map((d) => ({ title: d.name.split(', ')[0]!, detail: d.name.split(', ')[1] ?? 'Karnataka', at: d.center, kind: 'area' as const }))].slice(0, 6));
    const typed = parseCoordinates(text);
    if (typed) return this.show([{ title: 'This exact spot', detail: `${typed[1]}, ${typed[0]}`, at: typed, kind: 'area' }]);
    const near = this.world.near();
    const places = await findPlaces(text, near);
    if (mine !== this.turn) return;
    const own = merge(this.roads(text), places);
    const cached = this.asked.get(fold(text));
    this.show(cached ? merge(own, cached) : own, text);
    if (cached || text.length < 4 || performance.now() < this.troubled) return;
    // Streets and landmarks come from Photon, a shared free service: asked late, and not again for words it has just answered.
    this.timer = window.setTimeout(async () => {
      const job = (this.online = new AbortController());
      const late = setTimeout(() => job.abort('late'), 3500);
      try {
        const found = await askPhoton(text, near, job.signal);
        this.asked.set(fold(text), found);
        if (mine === this.turn) this.show(merge(own, found), text);
      } catch {
        // Slow or down: leave it alone for a while. The built-in list still works.
        if (!job.signal.aborted || job.signal.reason === 'late') this.troubled = performance.now() + 45_000;
      } finally { clearTimeout(late); }
    }, 350);
  }

  /** Before anything is typed: somewhere to begin, and the halls around here. */
  private showStart(items: Found[]) {
    this.show(items);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'more';
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON.hall}</svg><span class="who"><strong>Wedding halls near here</strong></span>`;
    b.addEventListener('click', () => void this.halls());
    this.list.prepend(b);
  }

  private async halls() {
    const mine = ++this.turn, near = this.world.near(), key = `halls ${near.map((v) => v.toFixed(3)).join()}`;
    this.note('Looking for halls…');
    const found = this.asked.get(key) ?? (await askHalls(near, AbortSignal.timeout(6000)).catch(() => null));
    if (mine !== this.turn) return;
    if (found?.length) { this.asked.set(key, found); this.show(found, '', false); }
    else this.note(found ? 'No hall is mapped near here.' : 'The hall search is not answering. Try again in a moment.');
  }

  /** Streets and places already drawn on screen need no server at all. */
  private roads(text: string): Found[] {
    const q = fold(text), out: Found[] = [], best = new Map<string, { name: string; at: LngLat; far: number }>();
    if (q.length < 2) return out;
    const here = flat(this.world.near());
    // A name like 1st Cross Road comes up all over town. The nearest stretch is the one they mean.
    for (const { text: name, line } of this.world.roads()) {
      const f = fold(name);
      if (!(f.startsWith(q) || f.includes(` ${q}`))) continue;
      for (const at of line) {
        const far = metres(here, flat(at));
        if (far < (best.get(f)?.far ?? Infinity)) best.set(f, { name, at, far });
      }
    }
    const seen = new Set(best.keys());
    for (const { name, at } of [...best.values()].sort((a, b) => a.far - b.far).slice(0, 2)) out.push({ title: name, detail: 'On this map', at, kind: 'road' });
    for (const { name, at, hall } of this.world.known()) {
      const f = fold(name);
      if (seen.has(f) || !(f.startsWith(q) || f.includes(` ${q}`))) continue;
      seen.add(f);
      out.push({ title: name, detail: 'On this map', at, kind: hall ? 'hall' : 'area' });
      if (out.length === 4) break;
    }
    return out;
  }

  /** Only when asked for: this service does not allow searching on every key. */
  private async askEveryone() {
    const text = this.box.value.trim(), mine = ++this.turn;
    const known = this.asked.get(`all ${fold(text)}`);
    if (known) return known.length ? this.show(known, text, false) : this.note(NONE);
    clearTimeout(this.timer);
    this.note('Looking…');
    const near = this.world.near();
    // Photon has often answered these words already, while they were being typed.
    let found: Found[] | null = this.asked.get(fold(text)) ?? null;
    // It said it was in trouble a moment ago? Leave it alone and go straight to the other one.
    if (!found && performance.now() >= this.troubled) {
      found = await askPhoton(text, near, AbortSignal.timeout(4000)).catch(() => { this.troubled = performance.now() + 45_000; return null; });
      if (found) this.asked.set(fold(text), found);
    }
    if (!found?.length) {
      // OpenStreetMap's own search asks for no more than one question a second.
      const wait = this.lastAsked + 1100 - performance.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (mine !== this.turn) return;
      // "Nothing there" only counts when both have looked. One of them failing is not an answer, so it is not kept.
      this.lastAsked = performance.now();
      found = await askNominatim(text, AbortSignal.timeout(8000)).catch(() => null);
    }
    if (found) this.asked.set(`all ${fold(text)}`, found);
    if (mine !== this.turn) return;
    if (found?.length) this.show(found, text, false);
    else this.note(found ? NONE : 'Street search is not answering. Try an area or a city name.');
  }

  private note(text: string) {
    const p = document.createElement('p');
    p.textContent = text;
    this.items = [];
    this.list.replaceChildren(p);
    this.list.hidden = false;
  }

  private show(items: Found[], text = '', more = true) {
    this.items = items.slice(0, 7);
    this.about = this.box.value.trim();
    this.chosen = -1;
    const rows = this.items.map((f, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = `found-${i}`;
      b.tabIndex = -1;
      b.setAttribute('role', 'option');
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[f.kind ?? 'area']}</svg><span class="who"><strong></strong><small></small></span>`;
      const title = b.querySelector('strong')!, hit = text ? f.title.toLowerCase().indexOf(text.toLowerCase()) : -1;
      if (hit >= 0) {
        const mark = document.createElement('mark');
        mark.textContent = f.title.slice(hit, hit + text.length);
        title.append(f.title.slice(0, hit), mark, f.title.slice(hit + text.length));
      } else title.textContent = f.title;
      b.querySelector('small')!.textContent = f.detail;
      b.addEventListener('pointerenter', () => this.choose(i));
      b.addEventListener('click', () => this.pick(f));
      return b;
    });
    if (text && more) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'more';
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON.more}</svg><span class="who"><strong></strong></span>`;
      b.querySelector('strong')!.textContent = `Search every street for “${text.slice(0, 30)}”`;
      b.addEventListener('click', () => void this.askEveryone());
      rows.push(b);
    }
    this.list.replaceChildren(...rows);
    this.list.hidden = !rows.length;
    this.box.setAttribute('aria-expanded', `${!!rows.length}`);
    this.box.removeAttribute('aria-activedescendant');
  }

  private choose(i: number) {
    this.chosen = i;
    this.list.querySelectorAll('[role=option]').forEach((b, k) => b.setAttribute('aria-selected', `${k === i}`));
    this.box.setAttribute('aria-activedescendant', `found-${i}`);
    // Start laying the street while they are still deciding.
    clearTimeout(this.warm);
    this.warm = window.setTimeout(() => { const f = this.items[i]; if (f && !this.bed) this.world.warm(f.at); }, 160);
  }

  private pick(f: Found) {
    this.close();
    this.box.value = '';
    this.box.blur();
    if (this.bed) { this.street(); return this.world.sleeper(f); }
    try { localStorage.setItem(KEPT, JSON.stringify([{ ...f, kind: 'past' }, ...past().filter((p) => p.title !== f.title)].slice(0, 3))); } catch { /* private window */ }
    this.world.go(f);
  }
}

function past(): Found[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEPT) ?? '[]') as Found[];
    return list.filter((f) => typeof f.title === 'string' && f.at?.length === 2);
  } catch { return []; }
}

const flat = ([lng, lat]: LngLat) => ({ x: (lng * 111_320 * Math.cos((lat * Math.PI) / 180)) / 0.7, y: (lat * 110_574) / 0.7 });
export function merge(first: Found[], then: Found[]): Found[] {
  const out = [...first];
  for (const f of then) if (!out.some((o) => fold(o.title) === fold(f.title) && metres(flat(o.at), flat(f.at)) < 2500)) out.push(f);
  return out;
}
