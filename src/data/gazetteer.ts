import type { LngLat } from '../sim/geo';

export interface Place { title: string; detail: string; at: LngLat; kind: 'city' | 'area'; /** Only found by allowing for a slip of the finger. */ guess?: boolean }

const OLD_NAMES: [string, string][] = [
  ['bangalore', 'bengaluru'], ['bombay', 'mumbai'], ['calcutta', 'kolkata'], ['madras', 'chennai'], ['mysore', 'mysuru'], ['shimoga', 'shivamogga'],
  ['mangalore', 'mangaluru'], ['gurgaon', 'gurugram'], ['poona', 'pune'], ['trivandrum', 'thiruvananthapuram'], ['cochin', 'kochi'], ['baroda', 'vadodara'],
  ['allahabad', 'prayagraj'], ['pondicherry', 'puducherry'], ['vizag', 'visakhapatnam'], ['benares', 'varanasi'], ['banaras', 'varanasi'], ['hubli', 'hubballi'],
  ['belgaum', 'belagavi'], ['gulbarga', 'kalaburagi'], ['bellary', 'ballari'], ['bijapur', 'vijayapura'], ['tumkur', 'tumakuru'], ['calicut', 'kozhikode'],
  ['trichur', 'thrissur'], ['quilon', 'kollam'], ['alleppey', 'alappuzha'], ['trichy', 'tiruchirappalli'], ['new delhi', 'delhi'],
  // Spelled this way so often that shops and roads all over the world carry the slip in their name.
  ['banglore', 'bengaluru'], ['bangaluru', 'bengaluru'], ['hydrabad', 'hyderabad'],
];
/** The same name however it is typed. Accents go, but the vowel signs of Indian scripts stay: without them बूंदी and बांदा are one word. */
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f\u200c\u200d]/g, '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
/** What was typed, then the same with today's name for an old one. `whole` is false while the old name is still being typed. */
export const ways = (q: string) => {
  const words = q.split(' '), out = [{ q, whole: true }];
  for (const [old, now] of OLD_NAMES) for (const w of words) if (w.length > 3 && old.startsWith(w)) out.push({ q: words.map((t) => (t === w ? now : t)).join(' '), whole: w === old });
  return out;
};

/**
 * Thirty thousand places, searched on every keystroke. All names live in one
 * long string, biggest places first, so a plain text scan meets the best
 * matches early and can stop. There is no tree to build and nothing to wait for.
 */
export class Gazetteer {
  private rows: string[];
  private text: string;
  private starts: Int32Array;
  /** lat, lng, and how much size and shortness count, three numbers a row. */
  private facts: Float32Array;

  constructor(file: string) {
    this.rows = file.split('\n').filter(Boolean);
    this.starts = new Int32Array(this.rows.length + 1);
    this.facts = new Float32Array(this.rows.length * 3);
    const lines: string[] = [];
    let at = 0;
    this.rows.forEach((r, i) => {
      const [name, area, lat, lng, weight] = r.split('\t');
      this.facts.set([+lat!, +lng!, +weight! * 0.7 - name!.length * 0.15], i * 3);
      const line = `\n${tidy(name!)}\t ${tidy(area!)}`;
      this.starts[i] = at;
      at += line.length;
      lines.push(line);
    });
    this.starts[this.rows.length] = at;
    this.text = lines.join('');
  }

  private row(at: number) {
    let lo = 0, hi = this.rows.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.starts[m]! <= at) lo = m; else hi = m - 1; }
    return lo;
  }

  private place(i: number): Place {
    const [title, detail, lat, lng, weight] = this.rows[i]!.split('\t') as [string, string, string, string, string];
    return { title, detail, at: [+lng, +lat], kind: +weight > 66.5 ? 'city' : 'area' };
  }

  find(query: string, near: LngLat, most = 6): Place[] {
    const q = fold(query);
    if (!q) return [];
    const scores = new Map<number, number>();
    const words = q.split(' ');
    const take = (tokens: string[], bonus: number) => {
      const lead = tokens.reduce((a, b) => (b.length > a.length ? b : a));
      const rest = tokens.filter((t) => t !== lead);
      for (const [mark, score] of [['\n', 40], [' ', 12]] as const) {
        const want = mark + lead;
        for (let at = this.text.indexOf(want), n = 0; at >= 0 && n < 240; at = this.text.indexOf(want, at + 1), n++) {
          const i = this.row(at), line = this.text.slice(this.starts[i], this.starts[i + 1]);
          if (!rest.every((t) => line.includes(`\n${t}`) || line.includes(` ${t}`))) continue;
          const whole = '\n\t '.includes(line[at - this.starts[i]! + want.length] ?? ' ');
          this.keep(scores, i, near, score + bonus + (whole ? 10 : 0) + (line.startsWith(`\n${q}`) ? 14 : 0));
        }
      }
    };
    for (const [i, way] of ways(q).entries()) {
      take(way.q.split(' '), i ? 24 : 0);
      // The very name that was typed is always on the list, however small the place. Four letters may still be a beginning.
      const want = `\n${way.q}\t`;
      for (let at = way.whole && q.length > 4 ? this.text.indexOf(want) : -1; at >= 0; at = this.text.indexOf(want, at + 1)) this.keep(scores, this.row(at), near, 120);
    }
    // "Jaya nagar" and "Jayanagar" are the same place.
    if (words.length > 1) take([words.join('')], 8);
    const real = new Set(scores.keys());
    if (scores.size < 3 && q.length > 3) this.forgive(q, near, scores);
    return [...scores].sort((a, b) => Number(real.has(b[0])) - Number(real.has(a[0])) || b[1] - a[1]).slice(0, most).map(([i]) => (real.has(i) ? this.place(i) : { ...this.place(i), guess: true }));
  }

  private keep(scores: Map<number, number>, i: number, near: LngLat, score: number) {
    const km = Math.hypot((this.facts[i * 3]! - near[1]) * 110, (this.facts[i * 3 + 1]! - near[0]) * 100);
    const total = score + this.facts[i * 3 + 2]! + (km < 40 ? 12 : km < 400 ? 3 : 0);
    if (total > (scores.get(i) ?? -1)) scores.set(i, total);
  }

  /** Nothing fits, so allow a slip or two of the finger. Never in a number or in initials: 5th Block is not 8th Block, and HSR is not HBR. */
  private forgive(q: string, near: LngLat, scores: Map<number, number>) {
    const slips = q.length > 7 ? 2 : 1;
    const want = `\n${q[0]}`, numbers = q.match(/\p{N}+/gu) ?? [], short = q.split(' ').filter((w) => w.length < 4);
    for (let at = this.text.indexOf(want); at >= 0; at = this.text.indexOf(want, at + 1)) {
      const end = this.text.indexOf('\t', at), name = this.text.slice(at + 1, end);
      const off = slipsIn(q, name, slips);
      if (off > slips) continue;
      const theirs = name.match(/\p{N}+/gu) ?? [], joined = name.replaceAll(' ', '');
      if (numbers.every((n, i) => theirs[i] === n) && short.every((w) => joined.includes(w))) this.keep(scores, this.row(at), near, 20 - off * 8);
    }
  }
}
const tidy = (s: string) => (/^[a-z ]+$/i.test(s) ? s.toLowerCase() : fold(s));

/** Edits needed to turn what was typed into the start of a name. Swapped letters count once. */
export function slipsIn(typed: string, name: string, most: number) {
  const n = Math.min(name.length, typed.length + most);
  if (n < typed.length - most) return most + 1;
  let before = [] as number[], last = [] as number[];
  for (let j = 0; j <= n; j++) last.push(j);
  for (let i = 1; i <= typed.length; i++) {
    const row = [i];
    let least = i;
    for (let j = 1; j <= n; j++) {
      // Further off the diagonal than the slips allowed, nothing can match.
      if (j < i - most || j > i + most) { row.push(99); continue; }
      let v = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (typed[i - 1] === name[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && typed[i - 1] === name[j - 2] && typed[i - 2] === name[j - 1]) v = Math.min(v, before[j - 2]! + 1);
      row.push(v);
      if (v < least) least = v;
    }
    if (least > most) return most + 1;
    before = last;
    last = row;
  }
  return Math.min(...last);
}

let worker: Worker | null = null;
let count = 0;
const waiting = new Map<number, (found: Place[]) => void>();
/** Starts fetching the list in the background, the first time somebody touches the search box. */
export function warmPlaces() {
  if (worker) return worker;
  worker = new Worker(new URL('../places.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => { waiting.get(data.id)?.(data.found); waiting.delete(data.id); };
  // No list, no harm: the online search still answers.
  worker.onerror = () => { waiting.forEach((done) => done([])); waiting.clear(); worker?.terminate(); worker = null; };
  return worker;
}
export const findPlaces = (text: string, near: LngLat) => new Promise<Place[]>((done) => {
  const id = ++count;
  waiting.set(id, done);
  warmPlaces().postMessage({ id, text, near });
});
