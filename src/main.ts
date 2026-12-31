import '@fontsource/modak';
import '@fontsource-variable/anek-latin';
import './style.css';
import type { GeoJSONSource, MapMouseEvent } from 'maplibre-gl';
import { Sound, type BeatName } from './audio';
import { bedroom } from './bedroom';
import { Cast } from './cast';
import { CityLayer } from './city/layer';
import { DEMOS, type Found } from './data/places';
import { clockLine, tonight, type Tonight } from './data/tonight';
import { NoMap, TOO_FAR, type QuietPlace, type StreetData } from './data/tiles';
import { Fader, LOWEST } from './fader';
import { face } from './faces';
import { SHAKE, SLEPT, heat } from './heat';
import { Lookout } from './lookout';
import { SHARPEST, createMap } from './map';
import { Steering } from './pad';
import { Pin, pinsOn } from './pins';
import { screen } from './screen';
import { Search } from './search';
import { readShared, writeShared, type Dare, type Was } from './link';
import { poster } from './share';
import { CELL, N, inside, metres, toCell, toLngLat, type Cell, type LngLat } from './sim/geo';
import { BANDS, SLEEP_LIMIT, SPEAKERS, STIR_LIMIT, WINDOW_LOSS, bandOf, inRoom, type SpeakerSize } from './sim/loudness';
import type { Building } from './sim/raster';
import type { Laid } from './sim/engine';
import { onRoad, roadName } from './sim/road';
import { turned as around, type Heading } from './sim/rig';
import { DT, Stopped, Unsupported } from './sim/solver';
import { Street, judge, turnDown, type Floor, type Reading, FLOOR_LEAST, FLOOR_R } from './sim/street';
import { Way } from './sim/way';
import { floorChange, floorSays, louderSays, needs, steps, tradeSays, type Setup } from './steps';
import { FEW, TALLY, UNMAPPED, allClear, buildings, knowledge, roomSays, underSays, type Basis } from './tally';
import { Thinker } from './thinker';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = () => screen.w < 860;
/** Sound is five times slower on screen, or the eye would miss it. */
const SLOWER = 5;
/** Seconds between kicks, in the waves' own slow time: with no music on, while rolling, and up on a roof. */
const KICK_S = 0.9, DRIVE_KICK_S = 0.3, ROOF_KICK_S = 0.55;
/** How far from the middle of the drawn city the map may wander, in metres. */
const FENCE_M = 480;
const DRIVE_MPS = 26;
/** Closer to the edge than this and a fresh stretch of city is laid out ahead. */
const EDGE_CELLS = 150;

interface State {
  /** The engine's own number for this street. */
  id: number;
  data: StreetData; street: Street; way: Way; place: string; size: SpeakerSize; added: Building[];
  /** What is on screen now, exact or guessed. */
  now: Reading | null;
  /** The last full wave run. */
  reading: Reading | null;
  /** The waves for this spot could not be worked out. */
  failed: boolean;
  home: number | null; quiet: QuietPlace | null; open: boolean; before: Setup | null; after: Setup | null;
  /** The home the answer was made for, or null when it is for the whole street. */
  asked: number | null;
  /** Which of the two is on the street now, and whether the card is wanted once no home is open. */
  shown: 'before' | 'after'; card: boolean;
  /** This plan came in a link from somebody else, and whether a plan from a link is still being worked out. */
  sent: boolean; expecting: boolean;
  /** Works that plan out once more, because the waves failed the first time. Until then the address keeps the plan. */
  again: (() => Promise<void>) | null;
  /** Where people dance, and whether somebody put it there by hand. */
  floor: Floor; placed: boolean;
  /** Which way a pair of subwoofers faces, and the extra drive that keeps the dance floor as loud on average as before. */
  heading: Heading; lift: number;
  /** What every building hears as drawn right now, extra drive included. */
  seen: Float32Array | null;
  /** Homes somebody looked up by name. */
  names: Map<number, string>;
}
let state: State | null = null;

const thinker = new Thinker();
/** Goes up whenever the street or speaker changes, so late answers are dropped. */
let turn = 0;
const sound = new Sound();

/** Something the page cannot do without is missing. Says so plainly and offers another go. */
function fatal(e: unknown) {
  console.error(e);
  const box = $('fatal'), chip = e instanceof Unsupported || /webgl/i.test(`${(e as Error)?.message}`);
  box.innerHTML = '<h2>The speakers will not start</h2><p></p><button type="button">Try again</button>';
  box.querySelector('p')!.textContent = chip ? `${e instanceof Unsupported ? `${e.message} ` : ''}Try the latest Chrome, Edge or Safari with graphics acceleration turned on.` : 'The street did not load. Check your connection.';
  box.querySelector('button')!.addEventListener('click', () => location.reload());
  box.hidden = false;
}
addEventListener('unhandledrejection', (e) => console.warn(e.reason));

let toastTimer = 0;
function say(text: string, ms = 4500, offer?: { label: string; act: () => void }) {
  const t = $('toast');
  t.textContent = text;
  if (offer) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = offer.label;
    b.addEventListener('click', () => { t.hidden = true; offer.act(); });
    t.append(b);
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), ms);
}

const link = readShared(location.hash);
/** Every address this page writes says whether its plan came from somebody else, so a reload never calls your own plan a gift. */
const gift = (history.state as { sent?: boolean } | null)?.sent !== false;
if (link || calmMotion) document.body.classList.remove('opening');
const first = link?.center ?? DEMOS[0]!.center;
const map = ((fence: (p: LngLat) => LngLat) => { try { return createMap(first, fence); } catch (e) { fatal(e); throw e; } })((p) => {
  // Before the street is laid, and while the camera stands on a roof, anything goes.
  if (!state || lookout.away) return p;
  const c = toCell(state.street.frame, p), off = metres(c, { x: N / 2, y: N / 2 });
  if (off <= FENCE_M) return p;
  const k = FENCE_M / off;
  return toLngLat(state.street.frame, { x: N / 2 + (c.x - N / 2) * k, y: N / 2 + (c.y - N / 2) * k });
});
pinsOn(map);
const city = new CityLayer(fatal);
city.still = calmMotion;

const lookout = new Lookout(map, city, calmMotion);
const cast = new Cast();
cast.still = calmMotion;
city.onStage = () => cast.sprites(city.place);
city.solids = () => cast.solids(city.place, map.getBearing());

const speakerEl = document.createElement('div');
speakerEl.className = 'speaker';
speakerEl.setAttribute('aria-hidden', 'true');
const speaker = new Pin(map, speakerEl, true);
const taught = { drive: false, visit: false };
let quietPins: Pin[] = [];
const floorEl = document.createElement('button');
floorEl.type = 'button';
floorEl.className = 'floor';
floorEl.title = 'Dance floor. Drag it to where people dance.';
floorEl.setAttribute('aria-label', 'Dance floor. The arrow keys move it.');
const floorPin = new Pin(map, floorEl);
const KIND_WORD: Record<QuietPlace['kind'], string> = { hospital: 'Hospital or clinic', school: 'School or college', worship: 'Place of worship' };

$('mix').innerHTML = [...BANDS].reverse().map((b) => `<span data-band="${b.key}" title="${b.label}" style="--c:${heat(b.from)}">${face(b.key)}<b>0</b></span>`).join('');
// The colours of the map, for whoever sees it for the first time. The same words stand under the bar in More, where a phone has room for them.
const KEY = [['asleep', heat(-99), heat(SLEEP_LIMIT - 0.1)], [`awake, ${SLEEP_LIMIT} dB and up`, heat(SLEEP_LIMIT), heat(SHAKE - 0.1)], [`shaking, ${SHAKE} dB and up`, heat(SHAKE), heat(86)], ['can sleep now', SLEPT, SLEPT]];
document.querySelectorAll('.key').forEach((k) => (k.innerHTML = KEY.map(([words, low, high]) => `<span><i style="background:linear-gradient(90deg,${low},${high})"></i>${words}</span>`).join('')));
$('room').innerHTML = bedroom();
$('count').insertAdjacentHTML('afterbegin', face('calm'));

// ---------- the street ----------

/** The street is there, so the button may be pressed. */
function ready() {
  const b = $<HTMLButtonElement>('start');
  if (!b.disabled) return;
  b.disabled = false;
  b.querySelector('span')!.textContent = neighbour ? 'Tap for sound' : 'Drop the bass';
}
let opening = 0;
let openedAt = 0;
/** Goes to another street. True once it is really on screen. */
async function open(center: LngLat, place: string, wish: Wish = {}): Promise<boolean> {
  try { return await visitStreet(center, place, wish); } catch (e) {
    // The street came but could not be stood up. Never leave a loading page behind.
    document.body.classList.remove('loading');
    if (state) { console.error(e); say('That street would not open. Try again in a moment.'); refresh(); } else fatal(e);
    return false;
  }
}
type Wish = { speaker?: LngLat; home?: LngLat; size?: SpeakerSize; dare?: Dare | null; heading?: Heading; floor?: LngLat; lift?: number; bass?: number; was?: Was; shut?: boolean };
async function visitStreet(center: LngLat, place: string, wish: Wish): Promise<boolean> {
  const mine = ++opening;
  turn++;
  document.body.classList.add('loading');
  running?.abort();
  callOff();
  flying = false;
  let laid: Laid;
  try {
    laid = await thinker.load(center);
  } catch (e) {
    if (mine !== opening) return false;
    console.error(e);
    document.body.classList.remove('loading');
    if (e instanceof Unsupported || (!state && place === DEMOS[0]!.name)) fatal(e);
    else if (state) stay(e);
    else {
      say('That street would not load, so here is Indiranagar.', 7000);
      await open(DEMOS[0]!.center, DEMOS[0]!.name);
    }
    return false;
  }
  if (mine !== opening) return false;
  // Only now is the old street over. Had this one failed, the camera would still have to come down there.
  clearTimeout(risen);
  clearTimeout(coached);
  risen = 0;
  // It came after all. A street that took too long has already been given up on in words.
  $('fatal').hidden = true;
  openedAt = performance.now();
  const { data } = laid;
  document.body.classList.remove('loading');
  ready();
  if (outline) stopDrawing();
  leaveHome();
  grounded();
  cast.hall = null;
  build(laid, place, wish.size ?? state?.size ?? 'dj');
  cast.size = state!.size;
  // A link that was edited by hand may ask for a spot outside the square.
  const linked = wish.speaker && inside(toCell(state!.street.frame, wish.speaker), 45) ? wish.speaker : null, to = linked ?? onRoad(data, center) ?? outside(state!.street, center);
  hereIs(null);
  dare = wish.dare ?? null;
  cast.theirs = dare ? to : null;
  void tellTime(center).catch(() => undefined);
  const bird = { center: to, zoom: small() ? 16.3 : 17.05, pitch: 54, bearing: -22 };
  // The very first picture is from the middle of the road, facing the speaker, with everyone asleep.
  const view = !started && !link && !calmMotion ? state!.street.view(state!.street.stand(to) ?? { x: N / 2, y: N / 2 }) : null;
  // Another street picked before the first press gets an opening of its own: that press only lifts the camera when this is set.
  document.body.classList.toggle('opening', !!view && view.far > 30);
  if (view && view.far > 30) {
    const box = city.place(to), eye = city.place(toLngLat(state!.street.frame, view));
    city.patch = { x: (box.x + eye.x) / 2, y: (box.y + eye.y) / 2 };
    cast.signs = false;
    lookout.perch({ ...eye, z: small() ? 11 : 9 }, { ...box, z: small() ? 1 : 5 }, bird);
  } else if (calmMotion) map.jumpTo(bird);
  else {
    map.jumpTo({ center: to, zoom: 15.5, pitch: 36, bearing: -58 });
    map.easeTo({ ...bird, duration: 2200, easing: (t) => 1 - (1 - t) ** 3 });
    city.rise = 0;
  }
  document.body.classList.toggle('sparse', data.buildings.length < 60);
  if (data.buildings.length < FEW) say(data.buildings.length ? 'Few buildings are mapped here. Add the missing ones.' : 'Nobody has mapped this street yet. Add its buildings.', 7000);
  else if (data.missing) say(`Part of this street is missing: ${data.missing} of the map pieces did not load. Search it again in a moment.`, 9000);
  const s = state!, cell = (linked ? s.street.linked(linked) : s.street.stand(to)) ?? { x: N / 2, y: N / 2 }, was = linked && wish.was ? stoodBefore(s, cell, wish.was) : null;
  // A party that moved far took its dancers along, and the link says where to. Without that, the old floor stays only if it is in reach.
  const stays = !!was && danceable(was.floor, cell);
  Object.assign(s, { floor: stays ? was.floor : s.street.floorFor(cell), placed: stays && !!wish.was!.floor });
  if (wish.floor) { const f = toCell(s.street.frame, wish.floor); if (inside(f, 45) && danceable(f, cell)) Object.assign(s, { floor: { ...f, r: s.floor.r }, placed: true }); }
  if (wish.heading !== undefined && s.size !== 'party') s.heading = wish.heading;
  s.lift = wish.lift ?? 0;
  if (was && wish.shut) s.open = false;
  dared = dare && { at: toLngLat(s.street.frame, cell), heading: s.heading };
  s.expecting = !!was;
  invite(!!was);
  await settle(cell, null, { drop: true, keep: true });
  if (wish.home && state) {
    const i = state.street.linkedHome(wish.home);
    if (i !== null) visit(i);
    else { neighbour = false; document.body.classList.remove('next-door'); }
  }
  showDare();
  if (was) void recall(s, was, wish);
  return true;
}

/** No road nearby, and perhaps the middle of a mall: the nearest place where a speaker could stand. */
function outside(street: Street, p: LngLat): LngLat { const c = street.buildingAt(p) === null ? null : street.stand(p); return c ? toLngLat(street.frame, c) : p; }

/** What the button and the line above it promise. */
const LEDE = document.querySelector('.lede')!.textContent;
function invite(plan: boolean) {
  if (started || neighbour) return;
  $('start').querySelector('span')!.textContent = plan ? 'See the plan' : 'Drop the bass';
  document.querySelector('.lede')!.textContent = plan && gift ? 'This is the party plan you were sent.' : LEDE;
}

/** Where the party in a plan's link stood before the plan, or null if nobody could have stood there. */
function stoodBefore(s: State, now: Cell, was: Was): { cell: Cell; floor: Floor } | null {
  const cell = { x: now.x + was.by.x, y: now.y + was.by.y };
  if (!inside(cell, 45) || !s.street.clear(cell.x, cell.y)) return null;
  const floor = was.floor ? { x: cell.x + was.floor.x, y: cell.y + was.floor.y, r: FLOOR_R } : s.street.floorFor(cell);
  return inside(floor, 45) && danceable(floor, cell) ? { cell, floor } : null;
}
/** The party in the link is on the street. Works out the one before it as well, and then the plan is whole again. */
async function recall(s: State, { cell, floor }: { cell: Cell; floor: Floor }, wish: Wish) {
  const was = wish.was!, mine = turn;
  let reading: Reading | null = null;
  if (state === s && exact(s) && s.expecting) {
    turnBusy = mine;
    reading = await think(() => thinker.listen(s.id, cell, s.size === 'party' ? null : was.heading, running?.signal));
    if (turnBusy === mine) turnBusy = -1;
    // Moved, turned or turned down in the meantime, it is another party.
    if (state !== s || !s.expecting) return;
    if (reading && exact(s) && Math.abs(fader.value - (wish.bass ?? 0)) < 0.01) {
      const before: Setup = { reading, floor, lift: was.lift, bass: was.bass }, after = setupNow(), party = (x: Setup) => s.street.floorLevel(x.reading, x.floor) + x.lift;
      // The card says what the dance floor gets. A link written by hand may claim more than is true.
      if (Math.abs(party(after) - party(before)) < 1) keepAnswer(s, before, after, wish.home ? s.home : null, gift);
    }
  }
  if (state !== s) return;
  // Without its waves the plan is neither right nor wrong. It is still the one that was sent, so it can be asked for again.
  s.again = s.expecting && !s.before && !reading ? () => { s.expecting = true; return recall(s, { cell, floor }, wish); } : null;
  s.expecting = false;
  if (!s.before) return invite(false);
  writeLink();
  showPlan();
}
/** Shows the plan that came with the link, once somebody has pressed start. */
function showPlan() {
  const s = state;
  if (!s?.before || !started || unprobe || s.home !== s.asked) return;
  if (s.seen) city.setLevels(s.seen, spared(s.seen));
  if (s.asked === null) frameParty();
  report(s.asked);
}

/** The other street never came, so this one carries on. Waves that were called off for the other one run again. */
function stay(why: unknown) {
  say(why instanceof NoMap ? `The map is not answering. Try ${DEMOS.map((d) => d.name.split(', ')[0]).join(', ').replace(/, (?=[^,]*$)/, ' or ')}.` : (why as Error)?.message === TOO_FAR ? TOO_FAR : 'That street would not open. Try again in a moment.', 7000);
  if (!driving && !dragging && !exact(state!)) void settle({ x: Math.round(at.x), y: Math.round(at.y) }, null, { keep: true });
  refresh();
}

/** Ends any flight to or from a roof, because the street below is about to change. */
function grounded() {
  if (!lookout.away) return;
  lookout.cancel();
  document.body.classList.remove('up', 'opening');
  cast.signs = started;
}

function build({ id, data, buildings, made, mesh }: Laid, place: string, size: SpeakerSize, added: Building[] = [], rolling = false) {
  const open = state?.open ?? true, old = rolling ? state : null;
  const street = new Street(data.center, buildings, made);
  state = { id, data, street, way: new Way(street, data.roads), place, size, added, now: null, reading: null, failed: false, home: null, quiet: null, open, before: null, after: null, asked: null, shown: 'after', card: false, sent: false, expecting: false, again: null, floor: { x: N / 2, y: N / 2, r: FLOOR_R }, placed: false, heading: null, lift: 0, seen: null, names: new Map() };
  bias = null;
  $('place').textContent = place;
  let carry: { from: Int32Array; by: Cell } | undefined;
  if (old) {
    // The same homes, counted from another middle. Whoever was awake stays awake.
    const c = toCell(old.street.frame, data.center), from = new Int32Array(buildings.length).fill(-1);
    const key = (p: LngLat) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`, where = new Map(state.street.centres.map((p, i) => [key(p), i]));
    old.street.centres.forEach((p, j) => { const i = where.get(key(p)) ?? state!.street.buildingAt(p); if (i !== null) from[i] = j; });
    carry = { from, by: { x: Math.round(c.x - N / 2), y: Math.round(c.y - N / 2) } };
  }
  city.setStreet(data, mesh, state.street.scene, state.street.mask, carry);
  city.pick = city.hover = pinned = -1;
  quietPins.forEach((m) => m.remove());
  cast.quiet = data.quiet;
  cast.bed = cast.ghost = cast.nudge = null;
  quietPins = data.quiet.map((q) => {
    const el = document.createElement('button');
    el.className = `quiet ${q.kind}`;
    el.type = 'button';
    el.title = q.name || KIND_WORD[q.kind];
    el.setAttribute('aria-label', `Go inside: ${q.name || KIND_WORD[q.kind]}`);
    el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { pinned = state?.street.nearestBuilding(q.at) ?? -1; peek(); } });
    el.addEventListener('pointerleave', () => { pinned = -1; peek(); });
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const i = state?.street.nearestBuilding(q.at) ?? null;
      if (i === null) say('That building is not mapped yet.');
      else visit(i, q);
    });
    return new Pin(map, el).put(q.at);
  });
  peek();
  return carry;
}

/** What the bass is doing in a room, with the fader and the off switch counted in. */
const roomDb = (level: number, window: 'open' | 'closed' = 'open') => (on ? inRoom(level, state!.size, window) + fader.value : -99);
/** How bright the homes should be. The picture slides there, so silence spreads like falling asleep. */
const strength = () => SPEAKERS[state!.size].bassAt1m - WINDOW_LOSS.open + (on ? fader.value : -75);
/** Shows the crowd on the fader: everyone, or just the home you are visiting. */
function crowd() {
  const s = state;
  if (!s?.seen) return;
  // The sleeper on the fader marks where the last home drops under the line. Unknown homes have no such place.
  if (blank()) return fader.crowd([], SLEEP_LIMIT);
  const add = SPEAKERS[s.size].bassAt1m;
  fader.crowd(s.seen.map((l) => l + add - WINDOW_LOSS.open), SLEEP_LIMIT, s.home === null ? null : s.seen[s.home]! + add - WINDOW_LOSS[s.open ? 'open' : 'closed']);
}

/** How far from the speaker people still dance, in metres. A link rounds its places, so reading one allows 2 m more. */
const FLOOR_MOST = 45;
/** May a dance floor that was put here by hand, or by a link, stay for a speaker that stands there? Not on top of it, and not out of earshot. */
const danceable = (floor: Cell, speaker: Cell) => { const d = metres(floor, speaker); return d >= FLOOR_LEAST && d < FLOOR_MOST + 2; };

/** Stops the speaker here and runs the full waves. */
async function settle(cell: Cell, known: Reading | null, { drop = false, keep = false, dusk = false } = {}) {
  const s = state!;
  // Moved by hand, the boxes stand together again and play in every direction.
  if (!known && !keep) { s.heading = null; s.lift = 0; }
  if (!known && !keep && !(s.placed && danceable(s.floor, cell))) Object.assign(s, { floor: s.street.floorFor(cell), placed: false });
  layFloor();
  const { heading } = s;
  const mine = ++turn;
  // Whatever was being worked out is about a place the speaker has left.
  running?.abort();
  const job = (running = new AbortController());
  at = { x: cell.x, y: cell.y };
  stand(s.street.lngLat(cell));
  if (drop) cast.play('drop');
  // A fresh drop starts from silence. Otherwise the waves already out there roll on under the new ones.
  if (drop) city.waves.reset(cell);
  if (!known) turnBusy = mine;
  // Real waves from the last few metres of the ride beat a guess from this exact spot.
  const near = s.now && !s.now.rough && s.now.heading === heading && metres(s.now.speaker, cell) < 4 ? s.now : null;
  const landed = show(known ?? near ?? s.street.guess(cell, heading), dusk);
  if (drop) wake();
  if (on) kick();
  const reading = known ?? (await think(() => thinker.listen(s.id, cell, heading, job.signal)));
  if (reading?.took) solveMs = reading.took;
  if (turnBusy === mine) turnBusy = -1;
  if (mine !== turn || state !== s) return;
  if (!reading) {
    // Nobody called this run off, so it failed. What is on screen is only a guess, and it must not pass for an answer.
    s.failed = true;
    refresh();
    crowd();
    return;
  }
  s.reading = reading;
  city.correct(kickedAt, reading.arrival);
  if (known) await landed;
  else void show(reading);
  if (mine !== turn || state !== s) return;
  crowd();
  teach();
  writeLink();
  offerHere();
  peek();
}

/** Puts a set of loudness readings on screen. With `dusk` the changes sweep across the street, window by window. */
function show(r: Reading, dusk = false): Promise<void> {
  const s = state!;
  r = steady(r);
  s.now = r;
  s.failed = false;
  const want = r.level.map((l) => l + s.lift), from = s.seen, mine = ++sweep;
  const put = (level: Float32Array) => {
    s.seen = level;
    city.setLevels(level, spared(level));
    refresh();
    if (!driving && !dragging) crowd();
  };
  if (!dusk || !from || calmMotion || !on) { put(want); return Promise.resolve(); }
  // Whoever drops off goes one by one, the ones behind the speakers first.
  const awake = (l: number) => roomDb(l) >= SLEEP_LIMIT, box = r.speaker, f = s.heading === null ? null : (s.heading * Math.PI) / 180;
  const rank = (i: number) => { const c = toCell(s.street.frame, s.street.centres[i]!), a = Math.atan2(c.x - box.x, box.y - c.y); return (f === null ? 0 : -Math.abs(Math.atan2(Math.sin(a - f), Math.cos(a - f)))) + metres(box, c) * 0.004; };
  const flips = [...want.keys()].filter((i) => awake(from[i]!) !== awake(want[i]!)).sort((a, b) => rank(a) - rank(b)), flip = new Set(flips);
  const level = want.map((l, i) => (flip.has(i) ? from[i]! : l)), each = Math.max(1, Math.ceil(flips.length / 26));
  put(level);
  return new Promise((done) => {
    let k = 0;
    const next = () => {
      if (mine !== sweep || state !== s) return done();
      for (const i of flips.slice(k, k + each)) level[i] = want[i]!;
      k += each;
      put(level.slice());
      if (k >= flips.length) return done();
      setTimeout(next, 105);
    };
    setTimeout(next, 500);
  });
}
/** Who was awake before the new plan and sleeps now. They light up in the colour of sleep. */
function spared(level: Float32Array) {
  const s = state, b = s?.before;
  return s && b ? (i: number) => inRoom(b.reading.level[i]!, s.size, 'open') + b.bass + b.lift >= SLEEP_LIMIT && roomDb(level[i]!) < SLEEP_LIMIT : undefined;
}

/** Goes up with every new picture, so an older sweep stops. */
let sweep = 0;

/** Stands the dance floor's picture and its handle where the party is. */
function layFloor() {
  const s = state;
  if (!s) return;
  const at = toLngLat(s.street.frame, s.floor);
  Object.assign(city.floor, city.place(at), { r: s.floor.r * CELL });
  floorPin.put(at);
}
/** The bass on the dance floor, in estimated decibels. */
const partyDb = () => { const s = state!; return SPEAKERS[s.size].bassAt1m + s.street.floorLevel(s.now!, s.floor) + s.lift + fader.value; };

/**
 * A quick guess is a few decibels off for some homes. Near the last full wave run
 * that error is known, so it is taken out: the count rolls on instead of lurching.
 */
let bias: { at: Cell; by: Float32Array; all: number } | null = null;
function anchor(true_: ArrayLike<number>, guess: Reading, known: (i: number) => boolean = () => true) {
  const by = guess.level.map((l, i) => (known(i) ? true_[i]! - l : 0));
  // Part of the error is shared by the whole neighbourhood and lasts. The rest belongs to this spot and fades on the way.
  const near = [...by.keys()].filter(known).sort((a, b) => guess.level[b]! - guess.level[a]!).slice(0, 140);
  bias = { at: { ...guess.speaker }, by, all: near.reduce((sum, i) => sum + by[i]!, 0) / (near.length || 1) };
}
function steady(r: Reading): Reading {
  if (!r.rough || !bias) return r;
  const k = Math.exp(-metres(r.speaker, bias.at) / 35), { by, all } = bias;
  return { ...r, level: r.level.map((l, i) => l + all + (by[i]! - all) * k) };
}

/** The street starts asleep and the next wave wakes it, home by home. */
function wake() {
  if (calmMotion) return;
  city.hush();
  waking = true;
  wokenAt = -1;
  shownAwake = 0;
}

async function think<T>(job: () => Promise<T>): Promise<T | null> {
  try {
    return await job();
  } catch (e) {
    if (e instanceof Stopped) return null;
    if (e instanceof Unsupported) fatal(e);
    else { console.error(e); say('The wave engine stumbled. Move the speaker to try again.'); }
    return null;
  }
}

// ---------- the show ----------

/** The speaker, in cells. Fractions matter while it is rolling. */
let at: Cell = { x: N / 2, y: N / 2 };
let velocity: [number, number] = [0, 0];
let driving = false;
let dragging = false;
let guessed = 0;
let owed = 0;
let lastPulse = 0;
let wasMoving = false;
let shownBeat = 0;
let kickedAt = 0;
/** Is the speaker switched on? Off means silence, and a street fast asleep. */
let on = false;
/** Opened from a link that puts you in the bedroom next door. */
let neighbour = false;
/** Has anyone pressed play yet? */
let started = false;
/** Two things that wait after the first press: the camera coming down, and a hand that shows how to drag. */
let risen = 0, coached = 0;
let startedAt = -1e9;
/** A new wave is on its way out and people are counted as it reaches them. */
let waking = false;
let wokenAt = -1;
let counted = 0;
/** The wave run in progress, so a newer one can call it off. */
let running: AbortController | null = null;
/** The speaker is in the air on its way to a street that is still being laid. */
let flying = false;
/** How much of the wave picture shows. Fades out when the speaker stops. */
let glow = 0;
let laying = false;
let chase = 0;
/** How long one full wave run takes here, in milliseconds. */
let solveMs = 1000;
let solving = false;
/** True while spots are being tried for a kinder place. */
let auditioning = false;
/** The turn whose full waves are still running. */
let turnBusy = -1;
const steering = new Steering($('pad'));
const fader = new Fader($('fader'), (_, byHand) => {
  if (!state) return;
  if (byHand) { callOff(); forgetAnswer(); cast.coach = false; }
  refresh();
  writeLink();
  map.triggerRepaint();
});

/** Keeps a finished answer, with the kinder setup on the street. */
const keepAnswer = (s: State, before: Setup, after: Setup, asked: number | null = null, sent = false) => Object.assign(s, { before, after, asked, sent, shown: 'after', card: true });
/** The before and after belong to one home, one speaker and one loudness. */
function forgetAnswer() {
  // The story keeps its answer on the street while it walks in and out of a bedroom.
  if (document.body.classList.contains('story')) return;
  const had = !!state?.before;
  if (state) { state.before = state.after = state.asked = state.again = null; state.expecting = false; }
  if (had && state?.seen) city.setLevels(state.seen);
  document.body.classList.remove('slept');
  // The address still holds the plan.
  if (had) writeLink();
  hideAnswer();
  $('result').classList.remove('ending');
}
/** Takes the card away and nothing else: a plan for the whole street outlives a look into a bedroom. */
function hideAnswer() {
  $('answer').hidden = $('result').hidden = true;
  $('acts').hidden = false;
  document.body.classList.toggle('has-result', !!unprobe);
}

function kick() {
  const s = state;
  if (!s?.now) return;
  const cell = { x: Math.round(at.x), y: Math.round(at.y) };
  city.waves.kick(cell, s.heading);
  kickedAt = city.waves.time;
  if (waking && wokenAt < 0) wokenAt = kickedAt;
  city.setArrivals(s.now.arrival);
  if (!sound.playing) cast.play('kick');
}

/** Moves the speaker's picture and its invisible handle together. */
function stand(where: LngLat, lift = 0) {
  cast.speaker = where;
  cast.lift = lift;
  speaker.put(where);
}

let napping = 0;
function doze(ms: number) {
  napping ||= window.setTimeout(() => { napping = 0; map.triggerRepaint(); }, ms);
}

city.onTick = (dt) => {
  const s = state;
  if (!s) return false;
  if (city.rise < 1) city.rise = Math.min(1, city.rise + dt * 1.1);
  // Loud arrives at once. Silence takes a breath, with the nearest homes last to settle.
  const goal = strength();
  city.add = calmMotion || Math.abs(goal - city.add) < 0.05 ? goal : city.add + (goal - city.add) * (1 - Math.exp(-dt * (on ? 14 : 2.6)));
  // Loudness you can see: 12 dB is a speaker size, and every size stands about half as tall again.
  // Parked cars go off where the bass passes about 88 dB in the open street.
  city.bass = on ? sound.playing ? cast.bass : 0.6 : 0;
  city.alarm = on ? 10 ** ((SPEAKERS[s.size].bassAt1m + fader.value - 88) / 20) : 0;
  city.loud = Math.max(0.12, 1.5 ** ((SPEAKERS[s.size].bassAt1m - 112 + fader.value) / 12));
  drive(dt);
  const moving = driving || dragging;
  field(dt, moving);
  if (moving !== wasMoving) document.body.classList.toggle('driving', (wasMoving = moving));
  const age = city.waves.time - kickedAt;
  if (calmMotion) {
    if (!on) city.waves.draw(0);
    else if (age < 0.3) { city.waves.advance(Math.round(0.3 / DT)); city.waves.draw(0.9); }
    return moving;
  }
  const pulse = sound.bass(dt);
  // With the music on, the next wave waits for the song's own beat.
  const beat = pulse > 0.45 && pulse > lastPulse + 0.02;
  lastPulse = pulse;
  const wait = moving ? DRIVE_KICK_S : lookout.up ? ROOF_KICK_S : KICK_S;
  if (on && !flying && (age > (sound.playing && !moving ? wait * 1.5 : wait) || (!moving && beat && age > wait * 0.6))) kick();
  glow = on && !flying ? 1 : Math.max(0, glow - dt * 1.6);
  if (glow > 0) {
    owed += dt / SLOWER / DT;
    const steps = Math.min(8, Math.floor(owed));
    owed = Math.min(owed - steps, 1);
    if (steps) city.waves.advance(steps);
    // What is left over is how far the picture sits between two steps, so the waves glide.
    city.waves.phase = Math.min(1, owed);
  }
  city.waves.draw(glow * Math.min(1, 0.3 + 0.7 * city.loud));
  if (waking && performance.now() - counted > 110) {
    counted = performance.now();
    waking = on && (wokenAt < 0 || city.waves.time - wokenAt < 1.1);
    refresh();
  }
  if (sound.playing || pulse > 0) {
    cast.bass = pulse;
    // Page elements that move while the map moves are what makes phones stutter.
    const beatNow = moving || map.isMoving() || lookout.up ? 0 : Math.round(pulse * 12) / 12;
    if (beatNow !== shownBeat) {
      shownBeat = beatNow;
      (s.home !== null ? $('home') : $('play')).style.setProperty('--b', `${beatNow}`);
    }
  }
  if (auditioning || (!moving && solveMs > 900 && turnBusy === turn)) {
    // Leave the graphics chip to the search. The slower it proves to be, the fewer pictures it is asked for.
    doze(solveMs > 1500 ? Math.min(1500, solveMs / 4) : solveMs > 400 ? 40 : 0);
    return false;
  }
  if (!on && glow === 0 && !moving && !lookout.up && city.rise === 1 && !map.isMoving()) {
    // A sleeping street needs half the pictures, and half the battery.
    doze(30);
    return false;
  }
  watchSpeed(dt);
  return true;
};

/** The shape of the bass on the ground: a circle, or a heart that swings round to wherever the pair is aimed. */
function field(dt: number, moving: boolean) {
  const s = state!, { aim, floor } = city, trying = cast.ghost !== null && auditioning;
  const k = calmMotion ? 1 : 1 - Math.exp(-dt * (trying ? 11 : 4.5)), heading = trying ? cast.ghostHeading : s.heading;
  const spot = city.place(trying ? cast.ghost! : toLngLat(s.street.frame, at));
  aim.x = trying ? aim.x + (spot.x - aim.x) * k : spot.x;
  aim.y = trying ? aim.y + (spot.y - aim.y) * k : spot.y;
  if (heading !== null) aim.heading = aim.turned < 0.05 ? heading : aim.heading + (around(heading - aim.heading + 180) - 180) * k;
  aim.turned += (Number(heading !== null) - aim.turned) * k;
  const size = ({ party: 36, dj: 78, wedding: 100 } as const)[s.size] * 10 ** (fader.value / 45);
  aim.size += (size - aim.size) * k;
  const seen = !on || moving || flying || lookout.away ? 0 : trying ? 1 : s.heading !== null ? 0.8 : 0.34;
  aim.show += (seen - aim.show) * k;
  const dance = !started || moving || flying || lookout.away || !s.now ? 0 : 1;
  floor.show += (dance - floor.show) * k;
  cast.floor = dance ? { at: toLngLat(s.street.frame, s.floor), r: floor.r } : null;
  cast.party = on;
  cast.heading = s.heading;
}

function drive(dt: number) {
  // The camera is somebody else's until it has landed.
  if (lookout.away) return;
  const s = state!;
  const turnBy = steering.turn();
  if (turnBy) map.setBearing(map.getBearing() + turnBy * dt * 80);
  const [px, py] = steering.push();
  const b = (map.getBearing() * Math.PI) / 180;
  const want = [(px * Math.cos(b) + py * Math.sin(b)) * DRIVE_MPS, (py * Math.cos(b) - px * Math.sin(b)) * DRIVE_MPS];
  const grip = 1 - Math.exp(-dt * 9);
  velocity = [velocity[0] + (want[0]! - velocity[0]) * grip, velocity[1] + (want[1]! - velocity[1]) * grip];
  const speed = Math.hypot(...velocity);
  if (!px && !py && speed < 1.5) {
    velocity = [0, 0];
    if (driving) {
      driving = false;
      cast.rolling = false;
      cast.lean = 0;
      void settle({ x: Math.round(at.x), y: Math.round(at.y) }, null);
    }
    return;
  }
  if (!driving) startMoving();
  driving = true;
  // It keeps to the road like a car, and finds its own way round the houses.
  const way = s.way.on(at, Math.atan2(-velocity[1], velocity[0]), performance.now());
  let went = false;
  if (way !== null) {
    const step = (speed * dt) / CELL, x = at.x + Math.cos(way) * step, y = at.y + Math.sin(way) * step;
    if (s.street.clear(x, y)) { at = { x, y }; went = true; }
  }
  // Boxed in on every side: step out to the nearest open bit of road.
  if (!went && !s.street.clear(at.x, at.y)) at = s.street.stand(toLngLat(s.street.frame, at)) ?? at;
  at.x = Math.min(N - 45, Math.max(45, at.x));
  at.y = Math.min(N - 45, Math.max(45, at.y));
  const here = toLngLat(s.street.frame, at);
  stand(here);
  cast.lean += (px * 0.16 - cast.lean) * grip;
  if (chase > 0 && !calmMotion) {
    // Setting off dips the camera down to street level, once per ride.
    chase = Math.max(0, chase - dt);
    const k = 1 - Math.exp(-dt * 3);
    const z = map.getZoom(), tilt = map.getPitch();
    const c = map.getCenter();
    map.jumpTo({ center: [c.lng + (here[0] - c.lng) * k, c.lat + (here[1] - c.lat) * k], zoom: z + Math.max(0, (small() ? 17.1 : 17.8) - z) * k, pitch: tilt + Math.max(0, 63 - tilt) * k });
  }
  // Only chase the speaker once it leaves the middle of the view.
  const p = map.project(here), w = screen.w, h = screen.h;
  const ox = Math.max(0, Math.abs(p.x - w / 2) - w * 0.1) * Math.sign(p.x - w / 2), oy = Math.max(0, Math.abs(p.y - h * 0.46) - h * 0.08) * Math.sign(p.y - h * 0.46);
  if (ox || oy) { const k = 1 - Math.exp(-dt * 9); map.panBy([ox * k, oy * k], { duration: 0 }); }
  live();
  if (Math.min(at.x, at.y, N - at.x, N - at.y) < EDGE_CELLS) void layAhead();
}

function startMoving() {
  const s = state!;
  if (s.now && !s.now.rough) anchor(s.now.level, s.street.guess(s.now.speaker, s.now.heading));
  s.heading = null;
  s.lift = 0;
  mouse = null;
  peek();
  hereIs(null);
  turn++;
  running?.abort();
  waking = false;
  if (!started) void power(true);
  chase = 1.6;
  callOff();
  forgetAnswer();
  cast.coach = false;
  cast.rolling = true;
  taught.drive = true;
  cast.nudge = null;
}

/** Real waves while rolling if this device can keep up, a quick guess if it cannot. */
function live() {
  const now = performance.now();
  if (now - guessed < 140) return;
  guessed = now;
  const s = state!;
  if (solving) return;
  solving = true;
  const cell = { x: Math.round(at.x), y: Math.round(at.y) };
  const quick = solveMs > 380;
  void think(() => (quick ? thinker.guess(s.id, cell) : thinker.listen(s.id, cell))).then((r) => {
    solving = false;
    if (r?.took) solveMs = solveMs * 0.6 + r.took * 0.4;
    if (r && state === s && (driving || dragging)) void show(r);
  });
}

/** A stretch of city, with the buildings you drew yourself still standing in it. */
async function lay(center: LngLat, added: Building[]) {
  const laid = await thinker.load(center);
  return added.length ? thinker.extend(laid.id, added) : laid;
}

/** Lays out the next stretch of city around a speaker that is about to run off the edge. */
async function layAhead() {
  if (laying) return;
  laying = true;
  let again = 400;
  try {
    const old = state!;
    // Whole cells, so the waves on screen can be carried over exactly.
    const center = toLngLat(old.street.frame, { x: Math.round(at.x), y: Math.round(at.y) });
    const laid = await lay(center, old.added), { data } = laid;
    if (state !== old) return;
    const where = toLngLat(old.street.frame, at);
    const home = old.home === null ? null : old.street.centres[old.home]!;
    const carry = build(laid, roadName(data, where) ?? 'My street', old.size, old.added, true);
    const s = state!;
    const cell = toCell(s.street.frame, where);
    at = s.street.clear(cell.x, cell.y) ? cell : s.street.stand(where) ?? cell;
    const guess = s.street.guess(at);
    if (carry && old.now) { const was = old.now.level; anchor(Float32Array.from(carry.from, (j) => (j < 0 ? 0 : was[j]!)), guess, (i) => carry.from[i]! >= 0); }
    void show(guess);
    if (home) {
      const i = s.street.buildingAt(home);
      if (i === null) leaveHome();
      else visit(i);
    }
    if (!driving && !dragging) await settle(s.street.stand(where) ?? { x: Math.round(at.x), y: Math.round(at.y) }, null);
  } catch (e) {
    console.warn(e);
    say('The map ends here for now.');
    // Probably offline. Asking on every frame would not help.
    again = 8000;
  } finally {
    setTimeout(() => (laying = false), again);
  }
}

/** Quietly trades sharpness for smoothness on a phone that is struggling, and tries once to give it back. */
let slow = 0, frames = 0, eased = 0, easy = 0, gaveBack = false;
function watchSpeed(dt: number) {
  frames++;
  slow += dt;
  if (slow < 2) return;
  const each = slow / frames;
  slow = frames = 0;
  if (document.hidden || performance.now() - openedAt < 5000) return;
  easy = each < 0.0185 ? easy + 1 : 0;
  if (each > 0.024 && eased < 2) eased++;
  else if (easy > 3 && eased && !gaveBack) { eased--; gaveBack = true; }
  else return;
  easy = 0;
  city.detail = eased < 2;
  map.setPixelRatio([SHARPEST, Math.min(SHARPEST, 1.3), 1][eased]!);
}

// ---------- numbers and faces ----------

/** What the numbers on screen rest on. A guess counts once real waves have corrected it, or while the speaker rolls. */
function basis(): Basis {
  const s = state!;
  if (s.failed || !s.now) return 'failed';
  if (flying || (s.now.rough && !bias && !driving && !dragging)) return 'nothing';
  return s.now.rough || waking ? 'guess' : 'waves';
}
/** Nothing is known about anybody here, so no face and no number may be shown. */
const blank = () => ['failed', 'nothing'].includes(basis());
/** The full waves have run for exactly what is on screen. */
const exact = (s: State) => !!s.reading && s.now === s.reading;
/** The face for a home: none while the music is on and nobody knows how it sounds in there. */
const mood = (i: number) => (on && blank() ? null : bandOf(heard(i)).key);
/** Nobody can be counted where nothing is mapped. Says so, offers to draw the buildings, and is true if that is the case. */
function unmapped() {
  if (!state || state.street.scene.buildings.length) return false;
  say(UNMAPPED, 9000, { label: 'Add a building', act: () => $('draw').click() });
  return true;
}

let shownAwake = 0;
let speaking = 0;
let counting = 0;
function refresh() {
  const s = state;
  if (!s) return;
  const unsure = on && blank(), counts = Object.fromEntries(BANDS.map((b) => [b.key, 0])) as Record<string, number>;
  city.unsure = unsure;
  if (!unsure) s.seen?.forEach((l, i) => counts[bandOf(waking && !city.reached(i) ? -99 : roomDb(l)).key]!++);
  for (const el of $('mix').children as Iterable<HTMLElement> & HTMLCollection) {
    const n = counts[(el as HTMLElement).dataset['band']!]!;
    (el as HTMLElement).style.flexGrow = `${n}`;
    el.classList.toggle('none', !n);
    el.querySelector('b')!.textContent = `${n}`;
  }
  const awake = counts['awake']! + counts['shake']!, known = knowledge(s.street.scene.buildings.length, on, basis(), awake);
  const words = known === 'awake' ? `${awake === 1 ? 'building' : 'buildings'}<br>awake` : TALLY[known], plain = words.replace('<br>', ' ');
  $('mix').dataset['none'] = unsure || known === 'empty' ? plain : '';
  countTo(awake);
  $('count').classList.toggle('zero', known === 'off' || known === 'clear');
  $('count').classList.toggle('blank', known === 'empty' || known === 'lost' || known === 'wait');
  $('awake-word').innerHTML = words;
  if (!s.now || !s.seen) return;
  // Blue is on the map only once a plan has put somebody to sleep.
  const slept = spared(s.seen);
  document.body.classList.toggle('slept', !!slept && !unsure && s.seen.some((_, i) => slept(i)));
  // The dance floor may not show a guess as its answer while the count beside it is still waiting for one.
  const unsaid = on && (blank() || (!!s.now.rough && known === 'wait'));
  // A quick guess says so, until the full waves have run.
  $('count').classList.toggle('rough', !!s.now.rough);
  // An empty map is not a win.
  if (known !== 'empty') beaten(awake);
  // Only against the same speaker just as loud. Until then the badge waits.
  if (dare) $('dare').classList.toggle('waits', !fair(dare));
  // Read out once things hold still, not once per frame of the counter.
  clearTimeout(speaking);
  speaking = window.setTimeout(() => { if (started) $('spoken').textContent = `${known === 'awake' ? `${awake} ` : ''}${plain.replace(/\.$/, '')}. ${unsaid ? '' : on ? `Dance floor about ${Math.round(partyDb())} decibels of bass.` : 'The music is off.'}`.trim(); }, 900);
  document.querySelectorAll<HTMLElement>('[data-size]').forEach((b) => b.setAttribute('aria-pressed', `${b.dataset['size'] === s.size}`));
  meter(unsaid);
  if (s.home === null) return listen();
  const db = heard(s.home);
  const band = bandOf(db), key = unsure ? known : band.key;
  const box = $('home');
  if (box.dataset['band'] !== key || box.dataset['on'] !== `${on}`) {
    const word = unsure ? (known === 'lost' ? 'Could not tell' : 'Working it out…') : on ? band.label : 'Fast asleep';
    box.dataset['on'] = `${on}`;
    box.dataset['band'] = key;
    $('home-word').textContent = word;
    $('home-says').textContent = unsure ? '' : ROOM_SAYS[on ? band.key : 'calm']!;
    if (cast.bed) cast.bed.mood = mood(s.home);
    $('up-mood').innerHTML = `${unsure ? '' : face(band.key)}<strong>${word}</strong>`;
  }
  box.classList.toggle('shut', !s.open);
  box.dataset['stack'] = s.size;
  // The plan's verdict follows the room: another window, or "Before", is another answer.
  const said = $('answer').querySelector('em'), verdict = roomSays(db, s.open, on);
  if (said && !unsure && said.textContent !== verdict) said.innerHTML = loudly(verdict);
  // Whoever still stirs may want more help. While the room is unknown, pressing it finds out.
  $('kinder').hidden = !on || (!unsure && db < STIR_LIMIT - 0.05);
  $('window').setAttribute('aria-pressed', `${s.open}`);
  $('window').setAttribute('aria-label', s.open ? 'Window open. Press to shut it.' : 'Window shut. Press to open it.');
  const away = Math.round(metres(s.now.speaker, toCell(s.street.frame, s.street.centres[s.home]!)));
  const name = s.names.get(s.home) || s.quiet?.name || roadName(s.data, s.street.centres[s.home]!);
  $('home-where').textContent = `${name ? `${name}, ` : ''}${away} m away${s.quiet && s.quiet.kind !== 'worship' && away <= 100 ? '. May be a silence zone' : ''}`;
  listen();
}

/** The verdict big, its condition small beside it, so both fit on one line. */
const loudly = (verdict: string) => verdict.replace(/ with .*/, '<small>$&</small>');
/** The bedroom picture in words, for anybody who cannot see it. */
const ROOM_SAYS: Record<string, string> = {
  calm: 'The person in bed is asleep and nothing moves.', thump: 'The person in bed stirs. The water in the glass trembles.',
  awake: 'The person is sitting up in bed, awake. The glass and the picture on the wall shake.', shake: 'The person is wide awake with both hands on their ears. The whole room rattles.',
};

/** The dance floor's number and its bar, or a dash while nobody knows. While the speaker rolls nobody dances, so the last number stays. */
function meter(unsaid: boolean) {
  const s = state!;
  if (driving || dragging) return;
  const db = partyDb(), top = SPEAKERS[s.size].bassAt1m - 17;
  $('party-db').textContent = unsaid ? '–' : on ? `${Math.round(db)}` : 'Off';
  $('party').classList.toggle('off', !on || unsaid);
  $('party').classList.toggle('rough', on && !!s.now!.rough);
  $('party-bar').style.scale = `${on && !unsaid ? Math.min(1, Math.max(0.03, 1 + (db - top) / 34)) : 0} 1`;
}

function countTo(n: number) {
  cancelAnimationFrame(counting);
  const step = () => {
    const gap = n - shownAwake;
    shownAwake = calmMotion || Math.abs(gap) < 1 ? n : shownAwake + gap * 0.22;
    $('awake').textContent = `${Math.round(shownAwake)}`;
    if (shownAwake !== n) counting = requestAnimationFrame(step);
  };
  step();
}

/** Where your ears are: the home under the mouse, else the one you are visiting, else beside the speaker. */
const ears = () => (city.hover >= 0 && !lookout.up ? city.hover : state?.home ?? null);
/** Puts your ears in a home, on its roof, or back beside the speaker. */
function listen(i = ears()) {
  const s = state;
  if (!s?.now || i === null) return sound.listenFrom({ ear: 'street', db: fader.value });
  const home = city.place(s.street.centres[i]!), box = city.place(toLngLat(s.street.frame, at));
  const level = s.seen![i]!, away = Math.hypot(home.x - box.x, home.y - box.y);
  const ear = lookout.up ? 'roof' : i !== s.home || s.open ? 'open' : 'closed';
  // Which side the speaker is on, the way you are facing.
  const facing = (map.getBearing() * Math.PI) / 180, side = Math.atan2(box.x - home.x, box.y - home.y) - facing;
  sound.listenFrom({ ear, db: ear === 'roof' ? roomDb(level) + WINDOW_LOSS.open : roomDb(level, ear), level, away, pan: Math.sin(side) });
}

const heard = (i: number) => roomDb(state!.seen![i]!, state!.open ? 'open' : 'closed');

function visit(i: number, quiet: QuietPlace | null = null) {
  const s = state;
  if (!s?.now) return;
  // An answer for another bedroom is over. A plan for the whole street only steps aside.
  if (s.home !== i) { callOff(); if (s.asked === null) hideAnswer(); else forgetAnswer(); }
  s.home = i;
  s.quiet = quiet ?? s.data.quiet.find((q) => s.street.nearestBuilding(q.at, 15) === i) ?? null;
  taught.visit = true;
  cast.nudge = null;
  cast.coach = false;
  city.pick = i;
  cast.bed = { at: s.street.centres[i]!, mood: mood(i) };
  cast.play('bed');
  const wasHidden = $('home').hidden || !!leaving;
  leaving?.cancel();
  leaving = null;
  $('home').hidden = false;
  document.body.classList.add('has-home');
  $('home').dataset['band'] = '';
  refresh();
  crowd();
  writeLink();
  if (wasHidden) {
    if (small() && !lookout.away) { const c = map.getCenter(); seat = { center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() }; }
    frameHome();
  }
}
/** Where the camera was before a phone made room for the bedroom. Forgotten once a finger moves the map. */
let seat: { center: [number, number]; zoom: number; pitch: number; bearing: number } | null = null;
let leaving: Animation | null = null;

/** On a phone the bedroom covers half the map, so keep the speaker and the home in what is left. */
function frameHome() {
  const s = state;
  if (!s || s.home === null || !small()) return;
  const [a, b] = [toLngLat(s.street.frame, at), s.street.centres[s.home]!];
  const free = innerHeight - $('home').offsetHeight;
  map.easeTo({ center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], offset: innerWidth > innerHeight ? [-$('home').offsetWidth / 2, 20] : [-innerWidth * 0.12, free * 0.62 - innerHeight / 2], duration: calmMotion ? 0 : 600 });
}

function leaveHome(back = false) {
  callOff();
  const card = $('home');
  if (!card.hidden && !leaving) {
    if (calmMotion || !back) card.hidden = true;
    else {
      const out = (leaving = card.animate([{}, small() ? { transform: 'translateY(100%)' } : { transform: 'translateX(24px) scale(.96)', opacity: 0 }], { duration: 170, easing: 'cubic-bezier(.4, 0, 1, 1)' }));
      out.onfinish = () => { card.hidden = true; leaving = null; };
    }
  }
  if (back) {
    if (seat && small()) map.easeTo({ ...seat, duration: calmMotion ? 0 : 500 });
    writeLink();
  }
  seat = null;
  document.body.classList.remove('has-home');
  cast.bed = null;
  city.pick = -1;
  if (state) state.home = state.quiet = null;
  // Back on the street, the street's own plan is still standing there.
  if (back && state?.before && state.asked === null) { if (state.card && !unprobe) report(null); } else forgetAnswer();
  crowd();
  listen();
}

/** Show, don't tell: a hand on the speaker first, then on a home worth visiting. */
function teach() {
  const s = state!;
  if (!on || !taught.drive || taught.visit || s.home !== null || lookout.up) return;
  let best = -1, bestScore = Infinity;
  s.seen!.forEach((l, i) => {
    const score = Math.abs(roomDb(l) - 68) + metres(s.now!.speaker, toCell(s.street.frame, s.street.centres[i]!)) * 0.05;
    if (score < bestScore) { bestScore = score; best = i; }
  });
  if (best >= 0) cast.nudge = s.street.centres[best]!;
}

// ---------- from their roof ----------

/** Up the stairs to the terrace of the home you are visiting. */
async function climb() {
  const s = state;
  if (!s || lookout.up) return;
  // No home open? The loudest roof has the best view.
  if (s.home === null) { if (unmapped()) return; const i = s.seen ? s.seen.indexOf(Math.max(...s.seen)) : -1; if (i < 0) return; visit(i); }
  const mine = s.home!;
  if (!on) void power(true);
  steering.release();
  velocity = [0, 0];
  if (driving) {
    driving = cast.rolling = false;
    void settle({ x: Math.round(at.x), y: Math.round(at.y) }, null);
  }
  hoverTo(-1);
  const you = toLngLat(s.street.frame, at), roof = city.place(s.street.centres[mine]!), box = city.place(you);
  const height = s.street.scene.buildings[mine]!.height;
  const far = Math.hypot(box.x - roof.x, box.y - roof.y) || 1;
  // Stand back from the edge a little, so their own parapet frames the picture.
  let z = height + 5 + Math.min(10, far * 0.07);
  // Tiptoe over whatever stands between you and the speaker, within reason.
  const { ids, heights } = s.street.scene, most = z + 18;
  for (let t = 0.05; t < 0.96; t += 0.02) {
    const cx = Math.floor((roof.x + (box.x - roof.x) * t) / CELL + N / 2), cy = Math.floor(N / 2 - (roof.y + (box.y - roof.y) * t) / CELL), i = cy * N + cx;
    if (ids[i]) z = Math.max(z, Math.min(most, (heights[i]! + 1.5 - 2 * t) / (1 - t)));
  }
  const eye = { x: roof.x, y: roof.y, z };
  city.patch = { x: (roof.x + box.x) / 2, y: (roof.y + box.y) / 2 };
  document.body.classList.add('up');
  cast.coach = false;
  cast.bed = cast.nudge = null;
  cast.signs = false;
  const up = lookout.climb(eye, { ...box, z: 2 });
  listen();
  await up;
}
async function comeDown(ms?: number) {
  const s = state;
  document.body.classList.remove('up', 'opening');
  cast.signs = true;
  await lookout.down(ms);
  listen();
  if (s && s === state && s.home !== null) cast.bed = { at: s.street.centres[s.home]!, mood: mood(s.home) };
}
// A mouse click should not leave a button holding the keyboard, or Space would press it again.
addEventListener('click', (e) => { if (e.detail > 0) (e.target as Element).closest?.('button')?.blur(); });
$('climb').addEventListener('click', () => { sheet(false); void climb(); });
$('up-back').addEventListener('click', () => void comeDown());

// ---------- a kinder spot ----------

let seeking: AbortController | null = null, hurried = false;
/** Ends the search for a kinder spot, because it is finished or because the question has changed. */
function callOff(why = 'changed') {
  if (!seeking) return;
  seeking.abort(why);
  seeking = null;
  auditioning = false;
  cast.ghost = null;
  for (const b of [$('kinder'), $('save')]) { b.classList.remove('busy'); b.style.removeProperty('--done'); b.querySelector('span')!.textContent = 'Save their sleep'; }
  map.triggerRepaint();
}

/** Buttons that were pressed too early and are waiting for the waves. */
const early = new Set<HTMLElement>();
/**
 * The street, once full waves have run for the party as it stands now and a plan from a link is whole. However
 * slow the device, a press is never lost. Null if there is no such answer, or if the street has changed.
 */
async function workedOut(button: HTMLElement): Promise<State | null> {
  if (!state || early.has(button)) return null;
  const done = (s: State) => state === s && exact(s) && !s.expecting && !s.again && !flying && !driving && !dragging, pause = () => new Promise((r) => setTimeout(r, 100));
  if (done(state)) return state;
  early.add(button);
  button.classList.add('busy');
  while (flying) await pause();
  const s = state!, waits = () => state === s && !exact(s) && !driving && !dragging;
  while (waits() && turnBusy !== -1) await pause();
  // That run failed. Pressing the button is a good reason to try it once more.
  if (waits()) await settle({ x: Math.round(at.x), y: Math.round(at.y) }, null, { keep: true });
  if (state === s && exact(s) && !s.expecting) void s.again?.();
  while (state === s && exact(s) && s.expecting) await pause();
  early.delete(button);
  if (button !== $('save') || !seeking) button.classList.remove('busy');
  return done(s) ? s : null;
}

/** The party as it stands. */
const setupNow = (): Setup => { const s = state!; return { reading: s.reading!, floor: { ...s.floor }, lift: s.lift, bass: fader.value }; };

/**
 * Same party, fewer people awake. With a bedroom open it is for that one home, otherwise for the whole
 * street. Moving, aiming and turning down are weighed together, and the party's loudness is what counts most.
 */
async function letThemSleep(): Promise<boolean> {
  // Not in the middle of a real check: its readings are about the party as it stands.
  if (unprobe) return false;
  // Pressed while the camera is still lifting off the road: get it up there, then do as asked.
  if (lookout.away) {
    if (hurried) return false;
    hurried = true;
    $('save').classList.add('busy');
    if (risen) { clearTimeout(risen); risen = 0; void comeDown(900); }
    for (let i = 0; i < 60 && lookout.away; i++) await new Promise((r) => setTimeout(r, 100));
    hurried = false;
    if (!seeking) $('save').classList.remove('busy');
  }
  if (!lookout.away && unmapped()) return false;
  // A plan came with the link and is nearly there. That one is the answer.
  const sent = !!state?.expecting || !!state?.again, s = await workedOut($('save'));
  if (!s?.reading || lookout.away) return false;
  if (sent && s.before && s.home !== null && s.asked === s.home) return true;
  // Pressing it again calls the search off.
  if (seeking) { callOff(); return false; }
  const home = s.home, buttons = [$<HTMLButtonElement>('kinder'), $<HTMLButtonElement>('save')];
  if (home !== null && $('kinder').hidden) return false;
  if (home === null && s.before && s.after) {
    // The plan for this very party is known already. Show it again instead of looking for a better one.
    const { after } = s, back = s.shown === 'before';
    s.shown = 'after';
    s.card = true;
    if (!on) await power(true);
    if (back && state === s && s.after === after) await present(after);
    if (state === s && s.after === after && s.home === null) report(null);
    return true;
  }
  if (!on) await power(true);
  if (state !== s || !exact(s)) return false;
  if (home === null && !s.street.awake(s.reading, s.size, fader.value + s.lift)) { say(allClear(s.street.scene.buildings.length, s.data.missing), 7000); return false; }
  sheet(false);
  // The street's plan stays until there is an answer for this bedroom to take its place.
  if (s.asked !== null) forgetAnswer();
  const before = setupNow(), pane = s.open ? 'open' : 'closed', trim = before.bass + before.lift;
  // Awake: get them under the line. Under it already and still stirring: get them to where the bass is barely there.
  const goal = home !== null && heard(home) < SLEEP_LIMIT - 0.05 ? STIR_LIMIT : SLEEP_LIMIT;
  const job = (seeking = new AbortController());
  const words = (text: string, done = 0) => buttons.forEach((b) => { b.querySelector('span')!.textContent = text; b.style.setProperty('--done', `${done}`); });
  buttons.forEach((b) => b.classList.add('busy'));
  auditioning = true;
  words(s.size === 'party' ? 'Moving it' : 'Aiming');
  cast.coach = false;
  // They found the big button. No more pointing at buildings.
  cast.nudge = null;
  taught.visit = true;
  clearTimeout(coached);
  frameParty();
  // Every setup the search tries appears on the street, so you watch it think.
  const answer = await think(async () => ({ plan: await thinker.plan(s.id, s.reading!, { protect: home ?? -1, size: s.size, trim, pane, goal, floor: before.floor, drive: before.lift }, (spot, heading, done, of) => {
    if (job.signal.aborted) return;
    words(metres(spot, before.reading.speaker) < 1 && heading !== null ? 'Aiming' : 'Trying spots', done / of);
    const where = s.street.lngLat(spot), same = cast.ghost && metres(toCell(s.street.frame, cast.ghost), toCell(s.street.frame, where)) < 0.5;
    cast.ghost = where;
    cast.ghostHeading = heading;
    if (!same) cast.play('ghost');
  }, job.signal) }));
  if (seeking === job) callOff('done');
  // A search that broke down has not shown that this is the kindest place.
  if (!answer || job.signal.reason !== 'done' || state !== s || s.home !== home) return false;
  const found = answer.plan;
  let after: Setup;
  if (found) after = { reading: found.reading, floor: found.floor, lift: before.lift + found.lift, bass: Math.max(LOWEST, before.bass - found.down) };
  else if (home !== null) {
    // Nowhere nearby is kinder. What is left is the volume.
    const down = turnDown(before.reading.level, before.reading.level, s.size, trim, home, pane, goal);
    after = { ...before, bass: Math.max(LOWEST, before.bass - down) };
  } else {
    say('This is already the kindest place here. Turn the bass down to wake fewer.', 7000);
    return false;
  }
  keepAnswer(s, before, after, home);
  await present(after);
  if (state !== s || s.home !== home || s.after !== after) return false;
  writeLink();
  report(home);
  return true;
}

/** Stands the party up as described: the boxes hop over, swing round, and the street answers. */
async function present(to: Setup) {
  const s = state!;
  s.floor = { ...to.floor };
  s.heading = to.reading.heading;
  s.lift = to.lift;
  await go(to.reading);
  if (state === s && Math.abs(fader.value - to.bass) > 0.02) await fader.glide(to.bass, calmMotion ? 0 : 1100);
  if (state === s && s.seen) city.setLevels(s.seen, spared(s.seen));
}

/** What it did, in plain words, with both ways to look at it. */
function report(home: number | null) {
  const s = state!, { before, after } = s;
  if (!before || !after) return;
  const were = s.street.awake(before.reading, s.size, before.bass + before.lift), are = s.street.awake(after.reading, s.size, after.bass + after.lift);
  const box = $(home === null ? 'result' : 'answer'), list = steps(before, after, s.size), louder = louderSays(before, after, s.size), need = needs(before, after);
  $('acts').hidden = home !== null;
  box.hidden = false;
  document.body.classList.toggle('has-result', home === null);
  box.innerHTML = `${home === null ? '<button type="button" class="round close" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>' : ''}<div class="told" role="status">${s.sent ? '<p class="sent">This is the party plan you were sent.</p>' : ''}
<p class="big-line">${home === null ? '' : `<em>${loudly(roomSays(heard(home), s.open, on))}</em>`}<b class="was">${were}</b><svg viewBox="0 0 24 24" aria-label="to"><path d="M3 12h17M14 6l6 6-6 6"/></svg><b>${are}</b> <span>${are === 1 ? 'building' : 'buildings'} awake.</span></p>
<p class="same">${(home === null ? floorSays : tradeSays)(floorChange(before, after))}</p>${need && `<p class="needs">${need}</p>`}${louder && `<p class="sent louder">${louder}</p>`}</div>
<ol class="steps"></ol>
<div class="acts"><div class="swap" role="group" aria-label="Compare"><button type="button" data-spot="before" aria-pressed="${s.shown === 'before'}">Before</button><button type="button" data-spot="after" aria-pressed="${s.shown === 'after'}">After</button></div><button type="button" class="act main keep"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 20h14"/></svg><span>${neighbour ? 'Send them a better plan' : 'Save party plan'}</span></button></div>`;
  box.querySelector('ol')!.append(...list.map((t) => { const li = document.createElement('li'); li.textContent = t; return li; }));
  box.querySelectorAll<HTMLElement>('[data-spot]').forEach((b) => b.addEventListener('click', () => {
    if (!s.before || !s.after || b.getAttribute('aria-pressed') === 'true') return;
    box.querySelectorAll('[data-spot]').forEach((o) => o.setAttribute('aria-pressed', `${o === b}`));
    s.shown = b.dataset['spot'] as 'before' | 'after';
    void present(s[s.shown]!);
  }));
  box.querySelector('.close')?.addEventListener('click', closeCard);
  box.querySelector('.keep')!.addEventListener('click', () => void share());
  if (home !== null) frameHome();
}

/** Closing the card leaves the kinder party playing, and "Save their sleep" brings the card back. Closed on "Before", the plan is turned down. */
function closeCard() {
  const s = state;
  if (s?.shown !== 'after') return forgetAnswer();
  s.card = false;
  hideAnswer();
}

/** Comes closer and looks down, so the shape of the bass, the dancers and the homes behind them fit in one picture. */
function frameParty() {
  const s = state!, phone = small();
  if (s.home !== null) return;
  const mid = { x: (at.x + s.floor.x) / 2, y: (at.y + s.floor.y) / 2 }, close = { party: 0.5, dj: 0, wedding: -0.35 }[s.size];
  map.easeTo({ center: toLngLat(s.street.frame, mid), zoom: (phone ? 16.75 : 17.75) + close, pitch: 34, offset: phone && innerWidth > innerHeight ? [-150, 10] : phone ? [0, -innerHeight * 0.13] : [-Math.min(170, innerWidth * 0.1), -20], duration: calmMotion ? 0 : 1100 });
}

async function go(reading: Reading) {
  const s = state!;
  turn++;
  const from = { ...at }, to = reading.speaker, mine = turn;
  if (!calmMotion && metres(from, to) > 0.5) {
    cast.coach = false;
    await new Promise<void>((done) => {
      const t0 = performance.now();
      const hop = (now: number) => {
        const t = Math.min(1, (now - t0) / 650), k = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
        at = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
        stand(toLngLat(s.street.frame, at), Math.sin(t * Math.PI) * 70);
        if (t < 1 && mine === turn) requestAnimationFrame(hop);
        else done();
      };
      requestAnimationFrame(hop);
    });
    if (mine !== turn || state !== s) return;
    cast.play('drop');
  }
  await settle(to, reading, { dusk: true });
  frameHome();
}

/** The plan as a picture, with a link that dares the next person to wake fewer. */
async function share() {
  if (unmapped()) return;
  if (driving || dragging) return say('Let the speaker stop first. Then share it.');
  // A plan is worked out already. Anything else has to be counted where the speaker stands now, not where it stood before.
  const s = state?.after ? state : await workedOut($('share-now'));
  if (!s?.reading) return;
  saveLink();
  const now = setupNow(), best = s.after ?? now, awake = s.street.awake(best.reading, s.size, best.bass + best.lift);
  // A plan is there to be followed. It is a dare only for somebody who was dared.
  const url = address({ dare: s.after && !dare ? null : { beat: awake, size: s.size, bass: best.bass } });
  const text = s.after ? `Same party, ${buildings(s.street.awake(s.after.reading, s.size, s.after.bass + s.after.lift))} awake instead of ${s.street.awake(s.before!.reading, s.size, s.before!.bass + s.before!.lift)}${s.place ? ` in ${s.place}` : ''}. The plan:` : `My speaker keeps ${buildings(awake)} awake${s.place ? ` in ${s.place}` : ''}. Can you do better?`;
  try {
    const blob = await poster({ street: s.street, before: s.before ?? now, after: s.after, home: s.after && s.asked === null ? null : s.home, size: s.size, place: s.place, india: !!clock?.india });
    await send({ file: new File([blob], s.after ? 'party-plan.png' : 'bass-through-my-street.png', { type: 'image/png' }), text, url, done: s.after ? 'Party plan saved and link copied.' : 'Picture saved and link copied.' });
  } catch (e) {
    // Phones open their share sheet only right after a press, and the waves may have taken longer than that.
    if ((e as Error).name === 'NotAllowedError') say('It is ready now. Press Share again.');
    else if ((e as Error).name !== 'AbortError') { console.warn(e); say('The picture could not be made. Try again.'); }
  }
}
const address = (more: { dare?: Dare | null; neighbour?: boolean } = {}) => `${location.origin}${location.pathname}#${linkTo(more)}`;

/** The phone's own share sheet where there is one, otherwise a download and the clipboard. */
async function send({ file, text, url, done }: { file?: File; text: string; url: string; done: string }) {
  const data: ShareData = { title: 'Bass Through My Street', text, url, ...(file ? { files: [file] } : {}) };
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.(data)) return void (await navigator.share(data));
  const copied = await navigator.clipboard?.writeText(`${text} ${url}`).then(() => true, () => false);
  if (file) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }
  say(copied ? done : file ? 'Picture saved' : 'Copy the link from the address bar.');
}
/** Lets the people in that bedroom hear exactly what you are planning. */
async function tellNeighbour() {
  const s = state;
  if (!s?.reading || s.home === null) return;
  try { await send({ text: 'This is how my party will sound in your bedroom. Tap for sound:', url: address({ neighbour: true }), done: 'Link copied. It opens inside this bedroom.' }); } catch { /* they changed their mind */ }
}
$('tell').addEventListener('click', () => void tellNeighbour());

// ---------- the dare ----------

let dare: Dare | null = null;
/** The setup their link opened with. Only a different one can beat it. */
let dared: { at: LngLat; heading: Heading } | null = null;
const changed = (s: State) => !dared || s.heading !== dared.heading || metres(toCell(s.street.frame, dared.at), s.now!.speaker) > CELL / 2;
function showDare() {
  const box = $('dare');
  box.hidden = !dare;
  box.title = 'Same speaker, just as loud';
  if (dare) box.textContent = `Beat ${dare.beat}`;
  box.classList.remove('won');
}
/** The same speaker, at least as loud as theirs. */
const fair = (d: Dare) => !!state && on && state.size === d.size && fader.value >= d.bass - 0.05;
function beaten(awake: number) {
  const s = state;
  if (!dare || !s?.reading || s.now !== s.reading || !fair(dare) || !changed(s) || waking || driving || dragging || awake >= dare.beat) return;
  const by = dare.beat - awake;
  dare = { ...dare, beat: awake };
  writeLink();
  $('dare').textContent = `${awake} is yours`;
  $('dare').classList.add('won');
  cast.play('cheer');
  say(`You beat them by ${by}. Share it back.`);
}
$('share-now').addEventListener('click', () => void share());

// ---------- the clock on that street ----------

let clock: Tonight | null = null;
let timed = 0;
async function tellTime(at: LngLat) {
  const mine = ++timed;
  // The old street's clock is wrong here, and so is its rule.
  clock = null;
  tick();
  const t = await tonight(at);
  if (mine !== timed) return;
  clock = t;
  tick();
}
function tick() {
  const box = $('clock');
  box.hidden = !clock;
  if (!clock) return;
  const { time, rule, party, late } = clockLine(clock);
  box.classList.toggle('late', late);
  box.innerHTML = '<b></b> <span></span><i></i>';
  box.querySelector('b')!.textContent = clock.warm === null ? time : `${time}, ${Math.round(clock.warm)}°`;
  box.querySelector('span')!.textContent = rule;
  box.querySelector('i')!.textContent = party;
}
setInterval(tick, 20_000);

// ---------- whose sleep matters ----------

$('whose').addEventListener('click', () => { sheet(false); search.forHome(); });
/** Puts you in the bed you asked about, or says honestly that it is too far to work out. */
function sleeper(f: { title: string; at: LngLat }) {
  const s = state;
  if (!s || inStory()) return;
  const c = toCell(s.street.frame, f.at), i = inside(c, 4) ? s.street.nearestBuilding(f.at, 90) : null;
  if (i !== null) {
    s.names.set(i, f.title);
    visit(i);
    return;
  }
  const far = metres(c, toCell(s.street.frame, toLngLat(s.street.frame, at)));
  const most = SPEAKERS[s.size].bassAt1m - WINDOW_LOSS.open - 20 * Math.log10(Math.max(1, far));
  const away = far < 1000 ? `${Math.round(far / 10) * 10} m` : `${(far / 1000).toFixed(1)} km`;
  say(inside(c) ? 'No building is mapped there yet.' : most < 48 ? `${f.title} is ${away} away. Even with nothing in between, bass this size barely gets there.` : `${f.title} is ${away} away, further than this street reaches. Move the speaker closer.`, 7000);
}

// ---------- links ----------

/** Kept up to date a moment behind, because browsers refuse pages that rewrite their address too often. */
let linking = 0;
function writeLink() {
  clearTimeout(linking);
  linking = window.setTimeout(saveLink, 250);
}
function saveLink() {
  clearTimeout(linking);
  // Until the plan in the link is worked out, the address knows more than the page.
  if (!state?.now || state.expecting || state.again) return;
  try { history.replaceState({ sent: state.sent }, '', `#${linkTo()}`); } catch { /* asked too often: the next one will do */ }
}
/** Everything needed to see this street again, and the dare that goes with it. While a plan stands, the link is the plan. */
function linkTo({ dare: d = dare, neighbour: inside = false }: { dare?: Dare | null; neighbour?: boolean } = {}) {
  const s = state!, { before, after } = s, { street } = s, near = (a: Cell, b: Cell) => metres(a, b) < 0.01;
  const { speaker, heading, floor, lift, bass } = after ? { ...after, ...after.reading } : { speaker: s.now!.speaker, heading: s.heading, floor: s.floor, lift: s.lift, bass: fader.value };
  const all = { center: s.data.center, place: s.place, speaker: street.lngLat(speaker), size: s.size, bass, heading, lift, neighbour: inside, dare: inside ? null : d };
  const spot = (i: number | null) => (i === null ? undefined : street.centres[i]!), stage = toLngLat(street.frame, floor);
  if (before && after && !inside) {
    const { reading: { speaker: from, heading: faced }, floor: danced } = before;
    const was: Was = { by: { x: from.x - speaker.x, y: from.y - speaker.y }, heading: faced, lift: before.lift, bass: before.bass, ...(!near(danced, street.floorFor(from)) && { floor: { x: danced.x - from.x, y: danced.y - from.y } }) };
    return writeShared({ ...all, was, home: spot(s.asked), shut: !s.open, floor: near(floor, danced) ? undefined : stage });
  }
  // A plan may have stood the speaker somewhere else around the same dancers, so the floor goes along whenever it is not the obvious one.
  return writeShared({ ...all, home: spot(s.home), floor: s.placed || heading !== null || !near(floor, street.floorFor(speaker)) ? stage : undefined });
}
// Somebody pasted another link into this tab.
addEventListener('hashchange', () => location.reload());

// ---------- controls ----------

const search = new Search($<HTMLFormElement>('search'), $<HTMLInputElement>('q'), $('results'), {
  near: () => state?.data.center ?? first,
  roads: () => state?.data.names ?? [],
  known: () => state?.data.known ?? [],
  sleeper,
  go: (f: Found) => void (async () => {
    if (inStory()) return;
    const hall = f.kind === 'hall';
    // Nobody books a hall for a house party.
    const there = await open(f.at, [f.title, f.detail === 'On this map' ? '' : f.detail.split(', ')[0]].filter(Boolean).join(', '), hall ? { size: 'wedding' } : {});
    if (hall && there) { cast.hall = f.at; say(`A wedding stack at ${f.title}. Whose sleep matters?`, 6000); }
  })(),
  warm: (at) => void thinker.load(at).catch(() => {}),
});
$('locate').addEventListener('click', () => {
  if (!navigator.geolocation) return say('This browser cannot share your location. Search instead.');
  say('Finding you…');
  const bed = search.wantsHome;
  navigator.geolocation.getCurrentPosition(
    (p) => { if (inStory()) return; $('toast').hidden = true; const here: LngLat = [p.coords.longitude, p.coords.latitude]; if (bed) { search.street(); sleeper({ title: 'Your place', at: here }); } else void open(here, 'My street'); },
    () => say('Your location is off. Search for your street instead.'),
    { timeout: 10_000, maximumAge: 60_000 },
  );
});

function resize(size: SpeakerSize) {
  if (!state) return;
  // The speaker that is there already. Pressing it changes nothing, so it must not cost anybody their plan.
  if (state.size === size) return cast.play('drop');
  callOff();
  // One small speaker cannot be aimed, and a pair starts out stacked together.
  const aimed = state.heading !== null;
  state.size = size;
  forgetAnswer();
  cast.size = size;
  cast.coach = false;
  cast.play('drop');
  if (aimed && size === 'party') void settle({ x: Math.round(at.x), y: Math.round(at.y) }, null);
  refresh();
  crowd();
  writeLink();
  map.triggerRepaint();
  if (on) navigator.vibrate?.(size === 'wedding' ? [30, 40, 30] : 18);
}
document.querySelectorAll<HTMLElement>('[data-size]').forEach((b) => b.addEventListener('click', () => resize(b.dataset['size'] as SpeakerSize)));

/** The off switch is real: no music, no waves, and everyone goes back to sleep. */
async function power(next: boolean) {
  if (next === on || !state) return;
  on = next;
  document.body.classList.toggle('playing', on);
  $('play').setAttribute('aria-pressed', `${on}`);
  $('play').setAttribute('aria-label', on ? 'Switch the speaker off' : 'Switch the speaker on');
  $('listen').querySelector('span')!.textContent = on ? 'Stop' : 'Listen';
  if (!started) {
    started = true;
    document.body.classList.add('begun');
    if (!document.body.classList.contains('opening')) cast.signs = true;
    startedAt = performance.now();
    // The first wave rolls past you, then the camera lifts to show how far it goes.
    const rise = document.body.classList.contains('opening') ? 2300 : 0;
    if (rise) risen = window.setTimeout(() => { risen = 0; void comeDown(2300); }, rise);
    coached = window.setTimeout(() => { cast.coach = !taught.drive && state?.home === null && !lookout.up; }, 3800 + rise * 1.3);
    showPlan();
  }
  if (!on) {
    sound.stop();
    callOff();
    held(false);
    clearTimeout(coached);
    cast.coach = false;
    // Stopped before the camera had lifted: lift it now, or it would stay on the road.
    if (risen) { clearTimeout(risen); risen = 0; void comeDown(900); }
    waking = false;
    cast.nudge = null;
    refresh();
    return map.triggerRepaint();
  }
  // Pictures do not wait for a browser that is still deciding about sound.
  await Promise.race([music(), new Promise((r) => setTimeout(r, 350))]);
  if (!on || !state) return;
  if (neighbour && !nextDoor) nextDoor = window.setTimeout(() => void betterPlan(), 6500);
  if (!driving && !dragging) {
    const cell = { x: Math.round(at.x), y: Math.round(at.y) };
    city.waves.reset(cell);
    wake();
    kick();
  }
  refresh();
  map.triggerRepaint();
}
/** The neighbour has heard the party through their wall. Now the app looks for a plan that lets them sleep. */
let nextDoor = 0;
async function betterPlan() {
  const s = state;
  nextDoor = 0;
  if (!s || s.home === null || !on || seeking || s.before) return;
  // The waves may still be on their way on a slow phone. Say nothing about this bedroom until they are in.
  if (!exact(s)) { if (!s.failed) nextDoor = window.setTimeout(() => void betterPlan(), 1000); return; }
  if (heard(s.home) < SLEEP_LIMIT) return say(underSays(heard(s.home)), 7000);
  say('That is their party in your bedroom. Finding them a better plan…', 5000);
  await letThemSleep();
}

/** Somebody asked for another street and the answer came while the story was on. It is dropped, and they are told afterwards. */
let tooLate = false;
const inStory = () => document.body.classList.contains('story') && (tooLate = true);
/** Where the story's party should stand: what "Save their sleep" answers on this street. The engine still works out every number. */
const STORY = { speaker: [77.6412613, 12.9718778] as LngLat, heading: 200 };
async function story() {
  if (document.body.classList.contains('story')) return;
  truth.close();
  sheet(false);
  forgetAnswer();
  const { tell } = await import('./story');
  let stage: State | null = null;
  tooLate = false;
  await tell({
    async set() {
      neighbour = false;
      document.body.classList.remove('next-door');
      if (on) await power(false);
      fader.set(0);
      cast.nudge = null;
      const fresh = !started && !link && !document.body.classList.contains('loading') && state?.place === DEMOS[0]!.name && state.home === null && !state.placed;
      if (!fresh && !(await open(DEMOS[0]!.center, DEMOS[0]!.name, { size: 'dj' }))) return false;
      // The full waves may still be running on a slow phone.
      for (let i = 0; i < 300 && !state?.reading; i++) await new Promise((r) => setTimeout(r, 100));
      stage = state;
      return !!state?.reading;
    },
    tick: (last) => void sound.tick(last).catch(() => undefined),
    async play() { await power(true); clearTimeout(coached); cast.coach = false; Object.assign(taught, { drive: true, visit: true }); },
    before: setupNow,
    async after() {
      const s = state!, before = setupNow(), cell = s.street.linked(STORY.speaker)!, reading = await thinker.listen(s.id, cell, STORY.heading);
      const v = judge(before.reading, s.street.floorLevel(before.reading, before.floor), reading, s.street.floorLevel(reading, before.floor), { protect: -1, size: s.size, trim: 0, pane: 'open', floor: before.floor });
      return { reading, floor: before.floor, lift: v.lift, bass: -v.down };
    },
    bedroom(before, after) {
      const s = state!, was = before.reading.level.map((l) => inRoom(l, s.size, 'open')), is = after.reading.level.map((l) => inRoom(l, s.size, 'open') + after.lift + after.bass);
      let best = 0, most = -Infinity;
      was.forEach((l, i) => { const v = l < SLEEP_LIMIT + 1.5 ? -99 : Math.min(l, 78) - (is[i]! > SLEEP_LIMIT - 2 ? 50 : 0) - is[i]!; if (v > most) { most = v; best = i; } });
      return best;
    },
    awake: (x) => state!.street.awake(x.reading, state!.size, x.bass + x.lift),
    visit, leave: () => leaveHome(), close: () => frameParty(),
    present(x) { keepAnswer(state!, setupNow(), x); return present(x); },
    async sweep(ms) {
      const s = state!, box = s.street.lngLat(s.reading!.speaker), t0 = performance.now();
      if (calmMotion) return;
      auditioning = true;
      cast.ghost = box;
      cast.ghostHeading = 160;
      await new Promise<void>((done) => { const turnIt = () => { const t = (performance.now() - t0) / ms; if (t >= 1 || !document.body.classList.contains('story')) return done(); cast.ghostHeading = 160 + 340 * t * t * (3 - 2 * t); requestAnimationFrame(turnIt); }; turnIt(); });
      cast.ghost = null;
      auditioning = false;
    },
    finish(before, after) {
      // Skipped while its street was still loading: whoever pressed Skip stays where they are.
      if (!before && state && document.body.classList.contains('loading')) {
        opening++;
        document.body.classList.remove('loading');
        if (!exact(state)) void settle({ x: Math.round(at.x), y: Math.round(at.y) }, null, { keep: true });
      }
      cast.ghost = null;
      auditioning = false;
      if (state?.home != null) leaveHome();
      // The answer belongs to the street the story was told on, and to no other.
      if (!started || !before || !after || !state || state !== stage) return forgetAnswer();
      keepAnswer(state, before, after);
      report(null);
      $('result').classList.add('ending');
      writeLink();
    },
  }, $('story'));
  if (tooLate) say('That street would not open. Try again in a moment.', 7000);
}
$('watch').addEventListener('click', () => void story());
$('story-too').addEventListener('click', () => void story());

/** A real tone, a real phone and differences only. */
let picking: ((at: LngLat | null) => void) | null = null;
let unprobe: (() => void) | null = null;
$('real').addEventListener('click', async () => {
  sheet(false);
  callOff();
  // The check is about the party that stands there. A plan for the street steps aside and comes back afterwards.
  if (state?.home != null) leaveHome(true);
  const { realCheck } = await import('./mic');
  unprobe?.();
  hideAnswer();
  document.body.classList.add('has-result', 'probing');
  unprobe = realCheck($('probe'), {
    expected(p) {
      const s = state, c = s && toCell(s.street.frame, p);
      if (!s?.reading || !c || !inside(c, 8) || s.street.buildingAt(p) !== null) return null;
      const db = s.street.floorLevel(s.reading, { x: c.x, y: c.y, r: 5 });
      return db > -110 ? db : null;
    },
    floor: () => toLngLat(state!.street.frame, state!.floor),
    pick: () => new Promise((ok) => { picking?.(null); picking = ok; }),
    async hush() { if (on) await power(false); },
    closed() { picking?.(null); picking = null; unprobe = null; document.body.classList.remove('has-result', 'probing'); if (state?.before && state.card && state.home === null) report(null); },
  });
});

/** Starts the tune. If the browser holds it back the show goes on, and one tap brings the sound. */
async function music() {
  const slow = setTimeout(() => { if (on && !sound.playing) held(true); }, 900);
  try { await sound.play(); if (on) held(!sound.playing); } catch (e) { console.warn('sound:', e); held(on); } finally { clearTimeout(slow); }
}
const held = (is: boolean) => { $('unmute').hidden = !is || !on; };
sound.onHeld = held;
$('unmute').addEventListener('click', () => void music());
$('save').addEventListener('click', () => void letThemSleep());

/** Everything that is not needed in the first ten seconds. */
function sheet(open: boolean) {
  $('sheet').hidden = !open;
  $('more').setAttribute('aria-expanded', `${open}`);
}
$('more').addEventListener('click', () => sheet(!!$('sheet').hidden));
document.addEventListener('pointerdown', (e) => { if (!(e.target as Element).closest('#sheet, #more')) sheet(false); });

$('play').addEventListener('click', () => void power(!on));
$('start').addEventListener('click', () => void power(true));
// Some browsers only let sound out after a finger lifts or a key goes down.
for (const t of ['pointerup', 'keydown']) addEventListener(t, () => { if (on) sound.nudge(); }, { passive: true });
$('listen').addEventListener('click', () => void power(!on));
$('kinder').addEventListener('click', () => void letThemSleep());
$('home-close').addEventListener('click', () => leaveHome(true));
$('window').addEventListener('click', () => {
  if (!state) return;
  state.open = !state.open;
  $('window').classList.add('known');
  refresh();
  crowd();
});

// The thumb pad rides on top of the bedroom card, however tall it gets.
new ResizeObserver(() => document.body.style.setProperty('--card', `${$('home').offsetHeight}px`)).observe($('home'));

/** Lights up whichever tune is on: one of the beats, or your own song. */
const named = (beat: BeatName | null, own = '') => {
  $('own-name').textContent = own || 'Add MP3';
  $('own').classList.toggle('on', !beat);
  document.querySelectorAll<HTMLElement>('[data-beat]').forEach((b) => b.setAttribute('aria-pressed', `${b.dataset['beat'] === beat}`));
};
document.querySelectorAll<HTMLElement>('[data-beat]').forEach((b) => b.addEventListener('click', () => {
  const beat = b.dataset['beat'] as BeatName;
  sound.choose(beat);
  named(beat);
  void song().catch(() => undefined);
}));
/** A new tune starts at once, whether or not the speaker was on. */
async function song() {
  if (on) await music();
  else await power(true);
}
async function ownSong(file: File | undefined) {
  if (!file) return;
  say('Loading your song…', 20_000);
  try {
    await sound.useSong(file);
    $('toast').hidden = true;
    named(null, file.name.replace(/\.[^.]+$/, '').slice(0, 40));
    await song();
  } catch (err) {
    say((err as Error).message);
  }
}
$<HTMLInputElement>('song-file').addEventListener('change', (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  void ownSong(file);
});
// A song can also be dropped anywhere on the page.
addEventListener('dragover', (e) => { e.preventDefault(); $('dropzone').hidden = !e.dataTransfer?.types.includes('Files'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('dropzone').hidden = true; });
addEventListener('drop', (e) => { e.preventDefault(); $('dropzone').hidden = true; void ownSong(e.dataTransfer?.files[0]); });

const truth = $<HTMLDialogElement>('truth');
$('about').addEventListener('click', () => { sheet(false); truth.showModal(); truth.scrollTop = 0; });
$('check').addEventListener('click', async () => {
  const button = $<HTMLButtonElement>('check'), out = $('checked');
  button.disabled = true;
  out.hidden = false;
  out.textContent = 'Sending one kick across an empty square…';
  try {
    const { speed, doubling } = await (await import('./check')).checkWaves();
    out.innerHTML = `<strong>${speed.toFixed(1)} m/s.</strong> Real sound does 343. <strong>${doubling.toFixed(2)} dB</strong> quieter at twice the distance. A flat wave should lose 3.01.`;
  } catch { out.textContent = 'The test could not run on this device.'; }
  button.disabled = false;
});
$('truth-close').addEventListener('click', () => truth.close());
truth.addEventListener('click', (e) => { if (e.target === truth) truth.close(); });

// drawing a missing building
let outline: LngLat[] | null = null;
let tilted = 54;
/** These layers cost every frame, so they exist only while someone is drawing. */
function sketchLayers() {
  map.addSource('sketch', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'sketch-fill', type: 'fill', source: 'sketch', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#ffb31f', 'fill-opacity': 0.5 } });
  map.addLayer({ id: 'sketch-dots', type: 'circle', source: 'sketch', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 6, 'circle-color': '#ffb31f', 'circle-stroke-color': '#1b1140', 'circle-stroke-width': 2 } });
}
const sketch = () => {
  const pts = outline ?? [];
  (map.getSource('sketch') as GeoJSONSource).setData({
    type: 'FeatureCollection',
    features: [
      ...(pts.length > 2 ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[...pts, pts[0]!]] } }] : []),
      ...pts.map((p) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Point' as const, coordinates: p } })),
    ],
  });
  $<HTMLButtonElement>('draw-done').disabled = pts.length < 3;
};
/** A closed ring. Corners tapped in a crossed order become the shape around them all. */
function tidy(pts: LngLat[]): LngLat[] {
  const side = (a: LngLat, b: LngLat, c: LngLat) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const at = (i: number) => pts[i % pts.length]!;
  const crossed = pts.some((_, i) => pts.some((_, j) => j > i + 1 && (j + 1) % pts.length !== i && side(at(i), at(i + 1), at(j)) * side(at(i), at(i + 1), at(j + 1)) < 0 && side(at(j), at(j + 1), at(i)) * side(at(j), at(j + 1), at(i + 1)) < 0));
  if (!crossed) return [...pts, pts[0]!];
  const sorted = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: LngLat[]) => list.reduce<LngLat[]>((h, p) => { while (h.length > 1 && side(h.at(-2)!, h.at(-1)!, p) <= 0) h.pop(); return [...h, p]; }, []);
  return [...half(sorted).slice(0, -1), ...half(sorted.reverse())];
}
function stopDrawing() {
  outline = null;
  for (const id of ['sketch-fill', 'sketch-dots']) if (map.getLayer(id)) map.removeLayer(id);
  if (map.getSource('sketch')) map.removeSource('sketch');
  $('drawing').hidden = true;
  document.body.classList.remove('drawing');
  map.getCanvas().style.cursor = '';
  map.easeTo({ pitch: tilted, duration: calmMotion ? 0 : 500 });
}
$('draw').addEventListener('click', () => {
  sheet(false);
  if (outline || !state) return;
  outline = [];
  sketchLayers();
  sketch();
  $('drawing').hidden = false;
  $('toast').hidden = true;
  document.body.classList.add('drawing');
  tilted = map.getPitch();
  map.getCanvas().style.cursor = 'crosshair';
  map.easeTo({ pitch: 0, duration: calmMotion ? 0 : 500 });
});
$('draw-too').addEventListener('click', () => { truth.close(); $('draw').click(); });
$('draw-cancel').addEventListener('click', stopDrawing);
$('draw-done').addEventListener('click', async () => {
  const s = state;
  if (!s || !outline || outline.length < 3) return;
  const made: Building = { rings: [tidy(outline)], height: 6 };
  const where = toLngLat(s.street.frame, at);
  stopDrawing();
  leaveHome();
  const added = [...s.added, made];
  const laid = await think(() => thinker.extend(s.id, added));
  if (!laid || state !== s) return;
  leaveHome();
  build(laid, s.place, s.size, added);
  await settle(state!.street.stand(where) ?? { x: N / 2, y: N / 2 }, null);
});

/** The dance floor goes where the people are. Moving it starts a new comparison. */
function moveFloor(p: LngLat, done: boolean) {
  const s = state;
  if (!s) return;
  const c = toCell(s.street.frame, p), room = metres(c, at);
  // Nobody dances inside a wall, on top of the speaker or out of earshot.
  if (done) { const open = s.street.stand(p); if (open && metres(open, at) >= FLOOR_LEAST && metres(open, at) < FLOOR_MOST) Object.assign(s, { floor: { ...open, r: s.floor.r }, placed: true }); else if (room >= FLOOR_MOST) say(`Keep the dance floor within ${FLOOR_MOST} m of the speaker.`); layFloor(); writeLink(); refresh(); }
  else { Object.assign(city.floor, city.place(p)); }
  map.triggerRepaint();
}
floorPin.drag({
  start() { callOff(); forgetAnswer(); },
  move(p) { moveFloor(p, false); },
  end(p) { moveFloor(p, true); },
  tap() { say('Drag the dance floor to where people dance.'); },
});
floorEl.addEventListener('keydown', (e) => {
  const by = { ArrowUp: [0, -3], ArrowDown: [0, 3], ArrowLeft: [-3, 0], ArrowRight: [3, 0] }[e.key], s = state;
  if (!by || !s) return;
  e.preventDefault();
  e.stopPropagation();
  callOff();
  forgetAnswer();
  moveFloor(toLngLat(s.street.frame, { x: s.floor.x + by[0]!, y: s.floor.y + by[1]! }), true);
});

speaker.drag({
  start() { startMoving(); dragging = true; map.triggerRepaint(); },
  move(p) {
    const c = toCell(state!.street.frame, p);
    if (!inside(c, 45)) return;
    at = c;
    cast.speaker = p;
    live();
    if (Math.min(at.x, at.y, N - at.x, N - at.y) < EDGE_CELLS / 2) void layAhead();
  },
  tap(x, y) {
    const i = city.homeAt(x, y, state!.street.scene);
    // Their windows show past the speaker. Pressing one is pressing the home.
    if (i !== null) visit(i);
    else if (!on) void power(true);
    else cast.play('kick');
  },
  end(p) {
    dragging = false;
    cast.rolling = false;
    const cell = state!.street.stand(p) ?? state!.street.stand(toLngLat(state!.street.frame, at));
    if (cell) void settle(cell, null);
  },
});

/** Offers to bring the speaker to the middle of the view, or to the spot that was pressed. */
let hereAt: LngLat | null = null;
function hereIs(where: LngLat | null, show = !!where) {
  hereAt = where;
  $('here').hidden = !show;
}
$('here').addEventListener('click', () => {
  const c = map.getCenter(), where: LngLat = hereAt ?? [c.lng, c.lat];
  hereIs(null);
  void moveTo(where);
});
/** Picks the speaker up here and drops it there. The old street goes quiet before the new one is even ready. */
async function moveTo(where: LngLat) {
  const mine = ++opening;
  turn++;
  running?.abort();
  callOff();
  leaveHome();
  grounded();
  taught.drive = true;
  cast.coach = false;
  flying = true;
  city.hush();
  shownAwake = 0;
  stand(where);
  refresh();
  cast.play('drop');
  map.triggerRepaint();
  document.body.classList.add('loading');
  try {
    const added = state!.added, laid = await lay(where, added);
    if (mine !== opening) return;
    build(laid, roadName(laid.data, where) ?? 'My street', state!.size, added);
    const p = map.project(where);
    if (Math.abs(p.x - screen.w / 2) > screen.w * 0.25 || Math.abs(p.y - screen.h / 2) > screen.h * 0.22) map.easeTo({ center: where, duration: calmMotion ? 0 : 700 });
    flying = false;
    const cell = state!.street.stand(where) ?? { x: N / 2, y: N / 2 };
    city.waves.reset(cell);
    wake();
    const landing = settle(cell, null);
    if (!started) void power(true);
    await landing;
  } catch (e) {
    console.warn(e);
    if (mine !== opening) return;
    flying = false;
    stand(toLngLat(state!.street.frame, at));
    stay(e);
  } finally {
    if (mine === opening) document.body.classList.remove('loading');
  }
}
let ahead = 0;
function offerHere() {
  if (!state || driving || dragging || lookout.away) return;
  const box = map.project(toLngLat(state.street.frame, at));
  // Lost sight of it? The pad's middle glows, and pressing it takes you back.
  $('pad').classList.toggle('lost', box.x < 0 || box.y < 0 || box.x > screen.w || box.y > screen.h);
  const c = map.getCenter();
  const p = toCell(state.street.frame, [c.lng, c.lat]);
  const far = metres(p, at) >= 230 && !outline;
  hereIs(null, far);
  // Lay the street out before anyone asks for it, so the drop is instant.
  clearTimeout(ahead);
  if (far) ahead = window.setTimeout(() => void thinker.load([c.lng, c.lat]).catch(() => {}), 180);
}
map.on('moveend', () => { offerHere(); peek(); });
map.on('movestart', (e) => { if ((e as { originalEvent?: Event }).originalEvent) seat = null; });
steering.onMiddle = () => {
  if (!state || lookout.away) return;
  map.easeTo({ center: toLngLat(state.street.frame, at), zoom: Math.max(map.getZoom(), small() ? 16.3 : 16.9), duration: calmMotion ? 0 : 800 });
};

const typing = (e: Event) => (e.target as Element).closest?.('input:not([type=file]), dialog');
addEventListener('keydown', (e) => {
  if (document.body.classList.contains('story')) return;
  if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (lookout.up) { if (e.key === 'Escape' || e.code === 'KeyV') { e.preventDefault(); return void comeDown(); } if (e.code !== 'Space' && !'-=+'.includes(e.key)) return; }
  if (steering.key(e.code, true)) { e.preventDefault(); map.triggerRepaint(); return; }
  if (e.repeat) return;
  const size = { Digit1: 'party', Digit2: 'dj', Digit3: 'wedding' }[e.code] as SpeakerSize | undefined;
  if (size) resize(size);
  else if (e.code === 'Space' && !(e.target as Element).closest?.('button, input')) { e.preventDefault(); void power(!on); }
  else if (e.key === '-' || e.key === '=' || e.key === '+') fader.set(fader.value + (e.key === '-' ? -2 : 2));
  else if (e.code === 'KeyK') void letThemSleep();
  else if (e.code === 'KeyV') void climb();
  else if (e.code === 'KeyO' && state?.home != null) $('window').click();
  else if (e.key === 'Escape') {
    if (outline) stopDrawing();
    else if (unprobe) unprobe();
    else if (!$('sheet').hidden) sheet(false);
    else if (!$('result').hidden) closeCard();
    else if (state?.home != null) leaveHome(true);
  }
});
addEventListener('keyup', (e) => { steering.key(e.code, false); });
steering.onStart = () => map.triggerRepaint();

map.on('click', (e: MapMouseEvent) => {
  const s = state;
  if (!s || lookout.up) return;
  if (outline) {
    outline.push([e.lngLat.lng, e.lngLat.lat]);
    return sketch();
  }
  // The second half of a double press on the start button is not a visit.
  if (performance.now() - startedAt < 450) return;
  if (picking) { const ok = picking; picking = null; return ok([e.lngLat.lng, e.lngLat.lat]); }
  if (document.body.classList.contains('story')) return;
  const i = city.homeNear(e.point.x, e.point.y, s.street.scene, touching ? 18 : 0);
  if (i !== null) return visit(i);
  if (s.home !== null) return leaveHome(true);
  // Beyond the square nothing is worked out yet. Say so by offering to bring the speaker over.
  const spot: LngLat = [e.lngLat.lng, e.lngLat.lat];
  if (!inside(toCell(s.street.frame, spot), 40)) hereIs(spot);
});
map.on('dblclick', (e: MapMouseEvent) => {
  // Two quick presses on a home mean that home, not a closer look at the street.
  if (state && !lookout.up && city.homeNear(e.point.x, e.point.y, state.street.scene, touching ? 18 : 0) !== null) e.preventDefault();
});

/**
 * With the music on, a mouse becomes an ear: every home you pass over plays its own sound.
 * The last place of the mouse is kept, so when the map or the street moves under a resting
 * mouse the right home is found again without waiting for it to stir.
 */
let mouse: { x: number; y: number } | null = null;
/** The building a sign on the map stands for, while the mouse is on that sign. */
let pinned = -1;
let peeking = 0;
let touching = false;
const ground = map.getCanvasContainer();
addEventListener('pointerdown', (e) => { touching = e.pointerType !== 'mouse'; }, { capture: true, passive: true });
ground.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  // With a button held the hand is moving the map, not looking around.
  mouse = e.buttons ? null : { x: e.clientX, y: e.clientY };
  if (mouse) peek();
}, { passive: true });
ground.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') { mouse = { x: e.clientX, y: e.clientY }; peek(); } }, { passive: true });
ground.addEventListener('pointerleave', () => { mouse = null; peek(); });
function peek() {
  peeking ||= requestAnimationFrame(() => {
    peeking = 0;
    const s = state, looking = s?.now && !outline && !lookout.away && !dragging && !flying;
    hoverTo(!looking || !mouse ? -1 : pinned >= 0 ? pinned : city.homeAt(mouse.x, mouse.y, s.street.scene) ?? -1);
  });
}
function hoverTo(i: number) {
  if (city.hover === i) return;
  city.hover = i;
  map.getCanvas().style.cursor = outline ? 'crosshair' : i < 0 ? '' : 'pointer';
  listen();
  map.triggerRepaint();
}

/** Turn your head and the speaker moves to your other ear. */
let turned = 0;
map.on('rotate', () => {
  if (ears() === null || performance.now() - turned < 90) return;
  turned = performance.now();
  listen();
});

// Phones take the graphics chip away from pages that have been in the background. Paint it all again.
map.on('webglcontextrestored', () => void think(async () => {
  city.forget();
  // The map puts itself back together first.
  for (let i = 0; i < 100 && !map.isStyleLoaded(); i++) await new Promise((r) => setTimeout(r, 50));
  if (map.getLayer('city')) map.removeLayer('city');
  map.addLayer(city);
  const s = state;
  if (!s) return;
  const { mesh } = await thinker.redraw(s.id);
  if (state !== s) return;
  city.setStreet(s.data, mesh, s.street.scene, s.street.mask);
  if (s.seen) { city.setLevels(s.seen, spared(s.seen)); layFloor(); if (on) kick(); }
  map.triggerRepaint();
}));

map.on('error', (e) => console.warn('map:', e.error?.message));
map.once('style.load', () => {
  map.addLayer(city);
  if (!$('fatal').hidden) return;
  if (link) Object.assign(taught, { drive: true, visit: !!link.home });
  cast.coach = false;
  if (link?.bass) fader.set(link.bass);
  neighbour = !!link?.neighbour;
  document.body.classList.toggle('next-door', neighbour);
  if (neighbour) document.querySelector('.lede')!.textContent = 'This is your bedroom when their party starts.';
  cast.size = link?.size ?? 'dj';
  void document.fonts.load('650 27px "Anek Latin Variable"', 'Ag').catch(() => undefined).then(() => open(first, link?.place ?? DEMOS[0]!.name, link ?? {})).catch(fatal);
  // Nothing after this long means nothing is coming.
  setTimeout(() => { if (!state && $('fatal').hidden) fatal(new Error('The street took too long.')); }, 40_000);
});
// The credit folds behind its (i) button on small screens instead of covering the map.
if (small()) setTimeout(() => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'), 2500);

if (import.meta.env.DEV) Object.assign(window, { app: { story, letThemSleep, settle, setupNow, present, map, city, sound, visit, climb, comeDown, lookout, thinker, power, fader, get on() { return on; }, get state() { return state; }, get at() { return at; } } });
