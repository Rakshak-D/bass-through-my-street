import '@fontsource/modak';
import '@fontsource-variable/anek-latin';
import './style.css';
import type { GeoJSONSource, MapMouseEvent } from 'maplibre-gl';
import { BEATS, Sound, type BeatName } from './audio';
import { bedroom } from './bedroom';
import { Cast } from './cast';
import { CityLayer } from './city/layer';
import { warmPlaces } from './data/gazetteer';
import { DEMOS, type Found } from './data/places';
import { clockLine, tonight, type Tonight } from './data/tonight';
import type { QuietPlace, StreetData } from './data/tiles';
import { Fader, LOWEST } from './fader';
import { face } from './faces';
import { Lookout } from './lookout';
import { SHARPEST, createMap } from './map';
import { Steering } from './pad';
import { Pin, pinsOn } from './pins';
import { screen } from './screen';
import { Search } from './search';
import { poster } from './share';
import { CELL, N, inside, metres, toCell, toLngLat, type Cell, type LngLat } from './sim/geo';
import { BANDS, SLEEP_LIMIT, SPEAKERS, WINDOW_LOSS, bandOf, inRoom, type SpeakerSize } from './sim/loudness';
import type { Building } from './sim/raster';
import type { Laid } from './sim/engine';
import { DT, Stopped, Unsupported } from './sim/solver';
import { Street, type Reading } from './sim/street';
import { Thinker } from './thinker';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = () => screen.w < 860;
/** Sound is five times slower on screen, or the eye would miss it. */
const SLOWER = 5;
const KICK_S = 1.6;
const DRIVE_KICK_S = 0.3;
const DRIVE_MPS = 26;
/** Closer to the edge than this and a fresh stretch of city is laid out ahead. */
const EDGE_CELLS = 150;

interface State {
  /** The engine's own number for this street. */
  id: number;
  data: StreetData; street: Street; place: string; size: SpeakerSize; added: Building[];
  /** What is on screen now, exact or guessed. */
  now: Reading | null;
  /** The last full wave run. */
  reading: Reading | null;
  home: number | null; quiet: QuietPlace | null; open: boolean; before: Reading | null; after: Reading | null;
  /** Where the fader stood before and after somebody was helped to sleep. */
  bass: [number, number];
  /** Names on the map, by building. */
  names: Map<number, string>;
}
let state: State | null = null;

const thinker = new Thinker();
/** Goes up whenever the street or speaker changes, so late answers are dropped. */
let turn = 0;
const sound = new Sound();

function fatal(e: unknown) {
  console.error(e);
  const box = $('fatal');
  box.innerHTML = '<h2>The speakers will not start</h2><p></p><p>Try the latest Chrome, Edge or Safari with graphics acceleration turned on.</p>';
  box.querySelector('p')!.textContent = e instanceof Unsupported ? e.message : 'The wave engine could not start.';
  box.hidden = false;
}

let toastTimer = 0;
function say(text: string, ms = 4500) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), ms);
}

const link = readLink();
if (link || calmMotion) document.body.classList.remove('opening');
const first = link?.center ?? DEMOS[0]!.center;
const map = createMap(first);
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
const KIND_WORD: Record<QuietPlace['kind'], string> = { hospital: 'Hospital or clinic', school: 'School or college', worship: 'Place of worship' };

$('mix').innerHTML = [...BANDS].reverse().map((b) => `<span data-band="${b.key}" title="${b.label}">${face(b.key)}<b>0</b></span>`).join('');
$('room').innerHTML = bedroom();
$('count').insertAdjacentHTML('afterbegin', face('calm'));

// ---------- the street ----------

/** The street is there, so the button may be pressed. */
function ready() {
  const b = $<HTMLButtonElement>('start');
  if (!b.disabled) return;
  b.disabled = false;
  b.querySelector('span')!.textContent = 'Play it loud';
  // The place list is worth having before anyone types, once the street has its share of the line.
  setTimeout(warmPlaces, 4000);
}
let opening = 0;
let openedAt = 0;
async function open(center: LngLat, place: string, wish: { speaker?: LngLat; home?: LngLat; size?: SpeakerSize; dare?: Dare | null } = {}) {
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
    if (mine !== opening) return;
    console.error(e);
    document.body.classList.remove('loading');
    if (e instanceof Unsupported) return fatal(e);
    if (state) return say('The map is not answering. Try again in a moment.');
    if (center === DEMOS[0]!.center) return fatal(e);
    say('That street would not load, so here is Indiranagar.', 7000);
    return open(DEMOS[0]!.center, DEMOS[0]!.name);
  }
  if (mine !== opening) return;
  openedAt = performance.now();
  const { data } = laid;
  document.body.classList.remove('loading');
  ready();
  leaveHome();
  cast.hall = null;
  build(laid, place, wish.size ?? state?.size ?? 'dj');
  const to = wish.speaker ?? onRoad(data, center) ?? center;
  $('here').hidden = true;
  map.setMaxBounds();
  dare = wish.dare ?? null;
  void tellTime(center);
  const bird = { center: to, zoom: small() ? 16.3 : 17.05, pitch: 54, bearing: -22 };
  if (lookout.up) await comeDown(0);
  // The very first picture is from the middle of the road, facing the speaker, with everyone asleep.
  const view = !started && !link && !calmMotion ? state!.street.view(state!.street.stand(to) ?? { x: N / 2, y: N / 2 }) : null;
  if (!(view && view.far > 30)) document.body.classList.remove('opening');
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
  if (data.buildings.length < 25) say(data.buildings.length ? 'Few buildings are mapped here. Add the missing ones.' : 'Nobody has mapped this street yet. Add its buildings.', 7000);
  await settle(state!.street.stand(to) ?? { x: N / 2, y: N / 2 }, null, true);
  if (wish.home && state) {
    const i = state.street.nearestBuilding(wish.home);
    if (i !== null) visit(i);
  }
  showDare();
}

function build({ id, data, buildings, made, mesh }: Laid, place: string, size: SpeakerSize, added: Building[] = []) {
  const open = state?.open ?? true;
  state = { id, data, street: new Street(data.center, buildings, made), place, size, added, now: null, reading: null, home: null, quiet: null, open, before: null, after: null, bass: [0, 0], names: new Map() };
  for (const k of data.known) { const i = state.street.buildingAt(k.at); if (i !== null && !state.names.has(i)) state.names.set(i, k.name); }
  city.setStreet(data, mesh, state.street.scene);
  city.pick = city.hover = -1;
  quietPins.forEach((m) => m.remove());
  cast.quiet = data.quiet;
  cast.bed = cast.ghost = cast.nudge = null;
  quietPins = data.quiet.map((q) => {
    const el = document.createElement('button');
    el.className = `quiet ${q.kind}`;
    el.type = 'button';
    el.title = q.name || KIND_WORD[q.kind];
    el.setAttribute('aria-label', `Go inside: ${q.name || KIND_WORD[q.kind]}`);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const i = state?.street.nearestBuilding(q.at) ?? null;
      if (i === null) say('That building is not mapped yet.');
      else visit(i, q);
    });
    return new Pin(map, el).put(q.at);
  });
}

/** What the bass is doing in a room, with the fader and the off switch counted in. */
const roomDb = (level: number, window: 'open' | 'closed' = 'open') => (on ? inRoom(level, state!.size, window) + fader.value : -99);
/** How bright the homes should be. The picture slides there, so silence spreads like falling asleep. */
const strength = () => SPEAKERS[state!.size].bassAt1m - WINDOW_LOSS.open + (on ? fader.value : -75);
/** Shows the crowd on the fader: everyone, or just the home you are visiting. */
function crowd() {
  const s = state;
  if (!s?.now) return;
  const add = SPEAKERS[s.size].bassAt1m;
  fader.crowd(s.now.level.map((l) => l + add - WINDOW_LOSS.open), SLEEP_LIMIT, s.home === null ? null : s.now.level[s.home]! + add - WINDOW_LOSS[s.open ? 'open' : 'closed']);
}

/** Stops the speaker here and runs the full waves. */
async function settle(cell: Cell, known: Reading | null, drop = false) {
  const s = state!;
  const mine = ++turn;
  // Whatever was being worked out is about a place the speaker has left.
  running?.abort();
  const job = (running = new AbortController());
  at = { x: cell.x, y: cell.y };
  stand(s.street.lngLat(cell));
  if (drop) cast.play('drop');
  city.waves.reset(cell);
  if (!known) turnBusy = mine;
  // Real waves from the last few metres of the ride beat a guess from this exact spot.
  const near = s.now && !s.now.rough && metres(s.now.speaker, cell) < 4 ? s.now : null;
  show(known ?? near ?? s.street.guess(cell));
  if (drop) wake();
  if (on) kick();
  const reading = known ?? (await think(async () => {
    const t = performance.now();
    const r = await thinker.listen(s.id, cell, job.signal);
    solveMs = performance.now() - t;
    return r;
  }));
  if (turnBusy === mine) turnBusy = -1;
  if (!reading || mine !== turn || state !== s) return;
  s.reading = reading;
  city.correct(kickedAt, reading.arrival);
  show(reading);
  crowd();
  teach();
  writeLink();
  // Once per stop, not once per frame of the counter.
  $('spoken').textContent = `${s.street.awake(reading, s.size, fader.value)} homes awake`;
}

/** Puts a set of loudness readings on screen. */
function show(r: Reading) {
  state!.now = r;
  city.setLevels(r.level);
  refresh();
  if (!driving && !dragging) crowd();
  map.triggerRepaint();
}

/** The street starts asleep and the next wave wakes it, home by home. */
function wake() {
  if (calmMotion) return;
  city.hush();
  waking = true;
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
/** Has anyone pressed play yet? */
let started = false;
/** A new wave is on its way out and people are counted as it reaches them. */
let waking = false;
let counted = 0;
/** The wave run in progress, so a newer one can call it off. */
let running: AbortController | null = null;
/** The speaker is in the air on its way to a street that is still being laid. */
let flying = false;
/** How much of the wave picture shows. Fades out when the speaker stops. */
let glow = 0;
let laying = false;
let chase = 0;
let lean = 1;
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
  if (byHand) { callOff(); forgetAnswer(); }
  refresh();
  writeLink();
  map.triggerRepaint();
});

/** The before and after belong to one home, one speaker and one loudness. */
function forgetAnswer() {
  if (state) state.before = state.after = null;
  $('answer').hidden = true;
  $('acts').hidden = false;
}

function kick() {
  const s = state;
  if (!s?.now) return;
  const cell = { x: Math.round(at.x), y: Math.round(at.y) };
  city.waves.kick(cell);
  kickedAt = city.waves.time;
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
  if (on && !flying && (moving ? age > DRIVE_KICK_S : lookout.up ? (age > 0.26 && beat) || age > 0.55 : sound.playing ? (age > KICK_S * 0.8 && beat) || age > KICK_S * 1.6 : age > KICK_S)) {
    if (!moving && !lookout.up) city.waves.reset({ x: Math.round(at.x), y: Math.round(at.y) });
    kick();
  }
  glow = on && !flying ? 1 : Math.max(0, glow - dt * 1.6);
  if (glow > 0) {
    owed += dt / SLOWER / DT;
    const steps = Math.min(8, Math.floor(owed));
    owed = Math.min(owed - steps, 4);
    if (steps) city.waves.advance(steps);
  }
  city.waves.draw(glow * Math.min(1, 0.3 + 0.7 * city.loud) * (moving || lookout.up ? 1 : Math.max(0, Math.min(1, (KICK_S * (sound.playing ? 0.8 : 1) - age) / 0.25))));
  if (waking && performance.now() - counted > 110) {
    counted = performance.now();
    waking = on && age < 1.1;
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
    // Leave the graphics chip to the search on slow phones.
    doze(solveMs > 400 ? 40 : 0);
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

function drive(dt: number) {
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
  // Meet a wall and the speaker slides along it, like walking with your eyes on your phone.
  const dx = (velocity[0] * dt) / CELL, dy = (-velocity[1] * dt) / CELL;
  for (const bend of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2, 1.45, -1.45]) {
    const a = bend * lean, k = Math.max(0.35, Math.cos(a)), c = Math.cos(a) * k, d = Math.sin(a) * k;
    const x = at.x + dx * c - dy * d, y = at.y + dx * d + dy * c;
    if (!s.street.clear(x, y)) continue;
    // Keep turning the way that worked, or a corner makes it dither.
    if (bend < 0) lean = -lean;
    at = { x, y };
    break;
  }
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
  if (ox || oy) { const k = 1 - Math.exp(-dt * 5); map.panBy([ox * k, oy * k], { duration: 0 }); }
  live();
  if (Math.min(at.x, at.y, N - at.x, N - at.y) < EDGE_CELLS) void layAhead();
}

function startMoving() {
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
    if (!quick) solveMs = solveMs * 0.6 + (performance.now() - now) * 0.4;
    if (r && state === s && (driving || dragging)) show(r);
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
  try {
    const old = state!;
    const center = toLngLat(old.street.frame, at);
    const laid = await lay(center, old.added), { data } = laid;
    if (state !== old) return;
    const where = toLngLat(old.street.frame, at);
    const home = old.home === null ? null : old.street.centres[old.home]!;
    build(laid, roadName(data, where) ?? 'My street', old.size, old.added);
    const s = state!;
    const cell = toCell(s.street.frame, where);
    at = s.street.clear(cell.x, cell.y) ? cell : s.street.stand(where) ?? cell;
    city.waves.reset({ x: Math.round(at.x), y: Math.round(at.y) });
    show(s.street.guess(at));
    if (on) kick();
    if (home) {
      const i = s.street.buildingAt(home);
      if (i === null) leaveHome();
      else visit(i);
    }
    if (!driving && !dragging) await settle(s.street.stand(where) ?? { x: Math.round(at.x), y: Math.round(at.y) }, null);
  } catch (e) {
    console.warn(e);
    say('The map ends here for now.');
  } finally {
    setTimeout(() => (laying = false), 400);
  }
}

/** The nearest spot on a proper road: that is where a speaker would be, and where the waves have room to show. */
function onRoad(data: StreetData, from: LngLat, within = 70): LngLat | null {
  const kx = 111_320 * Math.cos((from[1] * Math.PI) / 180), ky = 110_574;
  let best: LngLat | null = null, bestScore = Infinity;
  for (const { kind, width, line } of data.roads) {
    if (kind === 'rail' || width < 7) continue;
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i]!, line[i + 1]!];
      const ax = (a[0] - from[0]) * kx, ay = (a[1] - from[1]) * ky, dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky;
      const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(ax + dx * t, ay + dy * t);
      // A wider road is worth walking a little further for.
      const score = d - width * 2.5;
      if (d < within && score < bestScore) { bestScore = score; best = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
    }
  }
  return best;
}

function roadName(data: StreetData, [lng, lat]: LngLat) {
  let best: string | null = null, bestD = Infinity;
  for (const { text, line } of data.names) for (const p of line) {
    const d = (p[0] - lng) ** 2 + (p[1] - lat) ** 2;
    if (d < bestD) { bestD = d; best = text; }
  }
  return best;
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

let shownAwake = 0;
let counting = 0;
function refresh() {
  const s = state;
  if (!s?.now) return;
  const counts = Object.fromEntries(BANDS.map((b) => [b.key, 0])) as Record<string, number>;
  s.now.level.forEach((l, i) => counts[bandOf(waking && !city.reached(i) ? -99 : roomDb(l)).key]!++);
  for (const el of $('mix').children as Iterable<HTMLElement> & HTMLCollection) {
    const n = counts[(el as HTMLElement).dataset['band']!]!;
    (el as HTMLElement).style.flexGrow = `${n}`;
    (el as HTMLElement).hidden = !n;
    el.querySelector('b')!.textContent = `${n}`;
  }
  countTo(counts['awake']! + counts['shake']!);
  // A quick guess says so, until the full waves have run.
  $('count').classList.toggle('rough', !!s.now.rough);
  beaten(counts['awake']! + counts['shake']!);
  document.querySelectorAll<HTMLElement>('[data-size]').forEach((b) => b.setAttribute('aria-pressed', `${b.dataset['size'] === s.size}`));
  const nobody = !(counts['awake']! + counts['shake']!);
  $('count').classList.toggle('zero', nobody);
  $('awake-word').textContent = !s.now.level.length ? 'No homes mapped here' : nobody ? 'Everyone is asleep' : 'awake';
  if (s.home === null) return listen();
  const db = heard(s.home);
  const band = bandOf(db);
  const box = $('home');
  if (box.dataset['band'] !== band.key || box.dataset['on'] !== `${on}`) {
    box.dataset['on'] = `${on}`;
    box.dataset['band'] = band.key;
    $('home-word').textContent = on ? band.label : 'Fast asleep';
    if (cast.bed) cast.bed.mood = band.key;
    $('up-mood').innerHTML = `${face(band.key)}<strong>${on ? band.label : 'Fast asleep'}</strong>`;
  }
  box.classList.toggle('shut', !s.open);
  // Nobody needs rescuing if they are asleep already.
  $('kinder').hidden = on && db < SLEEP_LIMIT - 0.05;
  $('window').setAttribute('aria-pressed', `${s.open}`);
  $('window').setAttribute('aria-label', s.open ? 'Window open. Press to shut it.' : 'Window shut. Press to open it.');
  const away = Math.round(metres(s.now.speaker, toCell(s.street.frame, s.street.centres[s.home]!)));
  const name = s.quiet?.name || s.names.get(s.home) || roadName(s.data, s.street.centres[s.home]!);
  $('home-where').textContent = `${name ? `${name}, ` : ''}${away} m away${s.quiet && s.quiet.kind !== 'worship' && away <= 100 ? '. May be a silence zone' : ''}`;
  listen();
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

/** Puts your ears in a home, on its roof, or back beside the speaker. */
function listen(i = state?.home ?? null) {
  const s = state;
  if (!s?.now || i === null) return sound.listenFrom({ ear: 'street', db: fader.value });
  const home = city.place(s.street.centres[i]!), box = city.place(toLngLat(s.street.frame, at));
  const level = s.now.level[i]!, away = Math.hypot(home.x - box.x, home.y - box.y);
  const ear = lookout.up ? 'roof' : i !== s.home || s.open ? 'open' : 'closed';
  // Which side the speaker is on, the way you are facing.
  const facing = (map.getBearing() * Math.PI) / 180, side = Math.atan2(box.x - home.x, box.y - home.y) - facing;
  sound.listenFrom({ ear, db: ear === 'roof' ? roomDb(level) + WINDOW_LOSS.open : roomDb(level, ear), level, away, pan: Math.sin(side) });
}

const heard = (i: number) => roomDb(state!.now!.level[i]!, state!.open ? 'open' : 'closed');

function visit(i: number, quiet: QuietPlace | null = null) {
  const s = state;
  if (!s?.now) return;
  if (s.home !== i) { callOff(); forgetAnswer(); }
  s.home = i;
  s.quiet = quiet ?? s.data.quiet.find((q) => s.street.nearestBuilding(q.at, 15) === i) ?? null;
  taught.visit = true;
  cast.nudge = null;
  cast.coach = false;
  city.pick = i;
  cast.bed = { at: s.street.centres[i]!, mood: bandOf(heard(i)).key };
  cast.play('bed');
  const wasHidden = $('home').hidden;
  $('home').hidden = false;
  document.body.classList.add('has-home');
  $('home').dataset['band'] = '';
  refresh();
  crowd();
  writeLink();
  if (wasHidden) frameHome();
}

/** On a phone the bedroom covers half the map, so keep the speaker and the home in what is left. */
function frameHome() {
  const s = state;
  if (!s || s.home === null || !small()) return;
  const [a, b] = [toLngLat(s.street.frame, at), s.street.centres[s.home]!];
  const free = innerHeight - $('home').offsetHeight;
  map.easeTo({ center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], offset: innerWidth > innerHeight ? [-$('home').offsetWidth / 2, 20] : [-innerWidth * 0.12, free * 0.62 - innerHeight / 2], duration: calmMotion ? 0 : 600 });
}

function leaveHome() {
  callOff();
  $('home').hidden = true;
  document.body.classList.remove('has-home');
  cast.bed = null;
  city.pick = -1;
  if (state) { state.home = state.quiet = null; state.before = state.after = null; }
  crowd();
  listen();
}

/** Show, don't tell: a hand on the speaker first, then on a home worth visiting. */
function teach() {
  const s = state!;
  if (!on || !taught.drive || taught.visit || s.home !== null || lookout.up) return;
  let best = -1, bestScore = Infinity;
  s.now!.level.forEach((l, i) => {
    const score = Math.abs(roomDb(l) - 68) + metres(s.now!.speaker, toCell(s.street.frame, s.street.centres[i]!)) * 0.05;
    if (score < bestScore) { bestScore = score; best = i; }
  });
  if (best >= 0) cast.nudge = s.street.centres[best]!;
}

// ---------- from their roof ----------

/** Up the stairs to the terrace of the home you are visiting. */
async function climb() {
  const s = state;
  if (!s || s.home === null || lookout.up) return;
  if (!on) void power(true);
  const you = toLngLat(s.street.frame, at), roof = city.place(s.street.centres[s.home]!), box = city.place(you);
  const height = s.street.scene.buildings[s.home]!.height;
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
  if (s && s === state && s.home !== null) cast.bed = { at: s.street.centres[s.home]!, mood: bandOf(heard(s.home)).key };
}
// A mouse click should not leave a button holding the keyboard, or Space would press it again.
addEventListener('click', (e) => { if (e.detail > 0) (e.target as Element).closest?.('button')?.blur(); });
$('climb').addEventListener('click', () => void climb());
$('up-back').addEventListener('click', () => void comeDown());

// ---------- a kinder spot ----------

let seeking: AbortController | null = null;
/** Ends the search for a kinder spot, because it is finished or because the question has changed. */
function callOff(why = 'changed') {
  if (!seeking) return;
  seeking.abort(why);
  seeking = null;
  auditioning = false;
  cast.ghost = null;
  $('kinder').classList.remove('busy');
  $('kinder').querySelector('span')!.textContent = 'Let them sleep';
  map.triggerRepaint();
}

async function letThemSleep() {
  const s = state;
  if (!s?.reading || s.home === null || driving) return;
  const button = $<HTMLButtonElement>('kinder'), word = button.querySelector('span')!;
  if (button.hidden) return;
  // Pressing it again calls the search off.
  if (seeking) return callOff();
  if (!on) void power(true);
  const home = s.home, start = s.reading, full = fader.value;
  const loud = (r: Reading) => inRoom(r.level[home]!, s.size, s.open ? 'open' : 'closed');
  const job = (seeking = new AbortController());
  button.classList.add('busy');
  auditioning = true;
  // Every spot the search tries appears on the street, so you watch it think.
  const tries = Math.max(2, Math.min(12, Math.round(8000 / solveMs)));
  const enough = SLEEP_LIMIT - 1 - full - (loud(start) - start.level[home]!);
  let n = 0;
  word.textContent = 'Trying spots';
  const found = await think(() => thinker.spot(s.id, start, home, s.size, full, tries, enough, (spot) => {
    if (job.signal.aborted) return;
    word.textContent = `Trying spot ${++n}`;
    cast.ghost = s.street.lngLat(spot);
    cast.play('ghost');
  }, job.signal));
  if (seeking === job) callOff('done');
  if (job.signal.reason !== 'done' || state !== s || s.home !== home) return;
  s.before = start;
  s.after = found?.reading ?? start;
  s.bass = [full, full];
  if (found) await go(found.reading);
  if (state !== s || s.home !== home || !s.after) return;
  // If moving is not enough, turn it down as well, just until they drop off.
  const over = loud(s.after) + fader.value - (SLEEP_LIMIT - 0.1);
  const down = over > 0 && fader.value - over >= LOWEST ? over : 0;
  if (down) await fader.glide(full - down, calmMotion ? 0 : 1300);
  if (state !== s || s.home !== home || !s.after) return;
  s.bass = [full, fader.value];
  refresh();
  writeLink();
  const were = s.street.awake(start, s.size, full), are = s.street.awake(s.after, s.size, fader.value);
  const mood = (r: Reading, bass: number) => face(bandOf(loud(r) + bass).key);
  const steps = [found ? `Moved ${Math.round(found.moved)} m` : '', down ? `${found ? 'turned' : 'Turned'} down ${Math.max(1, Math.round(down))} dB` : ''].filter(Boolean).join(', ');
  const asleep = loud(s.after) + fader.value < SLEEP_LIMIT;
  const box = $('answer');
  $('acts').hidden = true;
  box.hidden = false;
  box.innerHTML = `<div class="won"><span class="moods">${mood(start, full)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg>${mood(s.after, fader.value)}</span><p><strong>${asleep ? 'They can sleep' : 'Quieter, not quiet'}</strong><br>${steps || 'Every spot nearby is as loud'}${are < were ? `<br>${are} awake, was ${were}` : ''}</p></div>
<div class="acts"><div class="swap" role="group" aria-label="Compare"><button type="button" data-spot="before" aria-pressed="false">Before</button><button type="button" data-spot="after" aria-pressed="true">After</button></div><button type="button" id="share" class="act main"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M5 13v8h14v-8"/></svg><span>Share</span></button></div>`;
  box.querySelectorAll<HTMLElement>('[data-spot]').forEach((b) => b.addEventListener('click', () => {
    if (!s.before || !s.after) return;
    const after = b.dataset['spot'] === 'after';
    box.querySelectorAll('[data-spot]').forEach((o) => o.setAttribute('aria-pressed', `${o === b}`));
    void fader.glide(s.bass[after ? 1 : 0], calmMotion ? 0 : 650);
    if (s.after !== s.before) void go(after ? s.after : s.before);
  }));
  $('share').addEventListener('click', () => void share());
}

async function go(reading: Reading) {
  const s = state!;
  turn++;
  const from = { ...at }, to = reading.speaker, mine = turn;
  if (!calmMotion) {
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
  }
  cast.play('drop');
  await settle(to, reading);
  frameHome();
}

/** The picture and a link that dares the next person to wake fewer. */
async function share() {
  const s = state;
  if (!s?.reading) return;
  saveLink();
  const awake = s.street.awake(s.reading, s.size, fader.value);
  const url = `${location.origin}${location.pathname}${location.hash}&beat=${awake}`;
  const text = `My speaker keeps ${awake} homes awake${s.place ? ` in ${s.place}` : ''}. Can you do better?`;
  try {
    const blob = await poster({ street: s.street, before: s.before ?? s.reading, after: s.after === s.before && s.bass[0] === s.bass[1] ? null : s.after, home: s.home, size: s.size, trim: s.after ? s.bass[0] : fader.value, trimAfter: s.bass[1], place: s.place });
    const file = new File([blob], 'bass-through-my-street.png', { type: 'image/png' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Bass Through My Street', text, url });
      return;
    }
    const copied = await navigator.clipboard?.writeText(`${text} ${url}`).then(() => true, () => false);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    say(copied ? 'Picture saved and link copied. Paste it to a friend.' : 'Picture saved');
  } catch (e) {
    if ((e as Error).name !== 'AbortError') say('The picture could not be made. Try again.');
  }
}

// ---------- the dare ----------

/** Somebody sent a link: wake fewer homes than they did, with the same speaker just as loud. */
interface Dare { beat: number; size: SpeakerSize; bass: number }
let dare: Dare | null = null;
function showDare() {
  const box = $('dare');
  box.hidden = !dare;
  if (dare) box.textContent = `Beat ${dare.beat}`;
  box.classList.remove('won');
}
function beaten(awake: number) {
  const s = state;
  if (!dare || !s?.reading || s.now !== s.reading || !on || waking || driving || dragging || s.size !== dare.size || fader.value < dare.bass - 0.2 || awake >= dare.beat) return;
  const by = dare.beat - awake;
  dare = { ...dare, beat: awake };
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
  const t = await tonight(at);
  if (mine !== timed) return;
  clock = t;
  tick();
}
function tick() {
  const box = $('clock');
  box.hidden = !clock;
  if (!clock) return;
  const { time, note, late } = clockLine(clock);
  box.classList.toggle('late', late);
  box.innerHTML = '<b></b> <span></span>';
  box.querySelector('b')!.textContent = clock.warm === null ? time : `${time}, ${Math.round(clock.warm)}°`;
  box.querySelector('span')!.textContent = note;
}
setInterval(tick, 20_000);

// ---------- whose sleep matters ----------

$('whose').addEventListener('click', () => search.forHome());
/** Puts you in the bed you asked about, or says honestly that it is too far to work out. */
function sleeper(f: { title: string; at: LngLat }) {
  const s = state;
  if (!s) return;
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
  const s = state;
  if (!s?.now) return;
  const f = (p: LngLat) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`;
  const q = new URLSearchParams({ at: f(s.data.center), speaker: f(s.street.lngLat(s.now.speaker)), size: s.size, place: s.place });
  if (fader.value) q.set('bass', fader.value.toFixed(1));
  if (s.home !== null) q.set('home', f(s.street.centres[s.home]!));
  try { history.replaceState(null, '', `#${q}`); } catch { /* asked too often: the next one will do */ }
}
// Somebody pasted another link into this tab.
addEventListener('hashchange', () => location.reload());

function readLink() {
  const q = new URLSearchParams(location.hash.slice(1));
  const point = (k: string): LngLat | undefined => {
    const [lat, lng] = (q.get(k) ?? '').split(',').map(Number);
    return q.get(k) && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat!) < 85 && Math.abs(lng!) <= 180 ? [lng!, lat!] : undefined;
  };
  const center = point('at');
  if (!center) return null;
  const size = q.get('size'), bass = Number(q.get('bass'));
  const beat = Number(q.get('beat')), speakerSize = size && Object.hasOwn(SPEAKERS, size) ? (size as SpeakerSize) : 'dj';
  return { dare: q.has('beat') && beat > 0 && beat < 9999 ? { beat: Math.round(beat), size: speakerSize, bass: Number.isFinite(bass) ? bass : 0 } : null, bass: Number.isFinite(bass) ? bass : 0, center, place: (q.get('place') ?? 'My street').slice(0, 80), speaker: point('speaker'), home: point('home'), size: size && Object.hasOwn(SPEAKERS, size) ? (size as SpeakerSize) : undefined };
}

// ---------- controls ----------

const search = new Search($<HTMLFormElement>('search'), $<HTMLInputElement>('q'), $('results'), {
  near: () => state?.data.center ?? first,
  roads: () => state?.data.names ?? [],
  known: () => state?.data.known ?? [],
  sleeper,
  go: (f: Found) => void (async () => {
    const hall = f.kind === 'hall';
    // Nobody books a hall for a house party.
    if (hall) cast.size = 'wedding';
    await open(f.at, [f.title, f.detail === 'On this map' ? '' : f.detail.split(', ')[0]].filter(Boolean).join(', '), hall ? { size: 'wedding' } : {});
    if (hall && state) { cast.hall = f.at; say(`A wedding stack at ${f.title}. Whose sleep matters?`, 6000); }
  })(),
  warm: (at) => void thinker.load(at).catch(() => {}),
});
document.addEventListener('pointerdown', (e) => { if (!(e.target as Element).closest('.songs')) songList(false); });
$('locate').addEventListener('click', () => {
  if (!navigator.geolocation) return say('This browser cannot share your location. Search instead.');
  say('Finding you…');
  const bed = search.wantsHome;
  navigator.geolocation.getCurrentPosition(
    (p) => { $('toast').hidden = true; const here: LngLat = [p.coords.longitude, p.coords.latitude]; if (bed) { search.street(); sleeper({ title: 'Your place', at: here }); } else void open(here, 'My street'); },
    () => say('Your location is off. Search for your street instead.'),
    { timeout: 10_000, maximumAge: 60_000 },
  );
});

function resize(size: SpeakerSize) {
  if (!state) return;
  callOff();
  state.size = size;
  forgetAnswer();
  cast.size = size;
  cast.play('drop');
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
  $('start').hidden = true;
  if (!started) {
    started = true;
    // The first wave rolls past you, then the camera lifts to show how far it goes.
    const rise = document.body.classList.contains('opening') ? 2300 : 0;
    if (rise) setTimeout(() => void comeDown(2300), rise);
    setTimeout(() => { cast.coach = !taught.drive && state?.home === null && !lookout.up; }, 3800 + rise * 1.3);
  }
  if (!on) {
    sound.stop();
    callOff();
    waking = false;
    cast.nudge = null;
    refresh();
    return map.triggerRepaint();
  }
  // Pictures do not wait for a browser that is still deciding about sound.
  const music = sound.play().catch(() => say('Sound is blocked. Check that this tab is not muted.'));
  await Promise.race([music, new Promise((r) => setTimeout(r, 350))]);
  if (!on || !state) return;
  if (!driving && !dragging) {
    const cell = { x: Math.round(at.x), y: Math.round(at.y) };
    city.waves.reset(cell);
    wake();
    kick();
  }
  refresh();
  map.triggerRepaint();
}
$('play').addEventListener('click', () => void power(!on));
$('start').addEventListener('click', () => void power(true));
// Some browsers only let sound out after a finger lifts or a key goes down.
for (const t of ['pointerup', 'keydown']) addEventListener(t, () => { if (on) sound.nudge(); }, { passive: true });
$('listen').addEventListener('click', () => void power(!on));
$('kinder').addEventListener('click', () => void letThemSleep());
$('home-close').addEventListener('click', () => { leaveHome(); writeLink(); });
$('window').addEventListener('click', () => {
  if (!state) return;
  state.open = !state.open;
  $('window').classList.add('known');
  refresh();
  crowd();
});

// The thumb pad rides on top of the bedroom card, however tall it gets.
new ResizeObserver(() => document.body.style.setProperty('--card', `${$('home').offsetHeight}px`)).observe($('home'));

function songList(open: boolean) {
  $('song-list').hidden = !open;
  $('song').setAttribute('aria-expanded', `${open}`);
}
/** Lights up whichever tune is on: one of the beats, or your own song. */
const named = (beat: BeatName | null, own = '') => {
  if (beat) $('song-name').textContent = BEATS[beat];
  $('own-name').textContent = own || 'Add MP3';
  $('own').classList.toggle('on', !beat);
  document.querySelectorAll<HTMLElement>('[data-beat]').forEach((b) => b.setAttribute('aria-pressed', `${b.dataset['beat'] === beat}`));
};
$('song').addEventListener('click', () => songList(!!$('song-list').hidden));
document.querySelectorAll<HTMLElement>('[data-beat]').forEach((b) => b.addEventListener('click', () => {
  const beat = b.dataset['beat'] as BeatName;
  sound.choose(beat);
  named(beat);
  songList(false);
  void song();
}));
/** A new tune starts at once, whether or not the speaker was on. */
async function song() {
  if (on) await sound.play().catch(() => say('Sound is blocked. Check that this tab is not muted.'));
  else await power(true);
}
async function ownSong(file: File | undefined) {
  if (!file) return;
  songList(false);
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
$('about').addEventListener('click', () => { truth.showModal(); truth.scrollTop = 0; });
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
  if (outline) return;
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
  tap() { void power(!on); },
  end(p) {
    dragging = false;
    cast.rolling = false;
    const cell = state!.street.stand(p) ?? state!.street.stand(toLngLat(state!.street.frame, at));
    if (cell) void settle(cell, null);
  },
});

$('here').addEventListener('click', () => {
  const c = map.getCenter();
  $('here').hidden = true;
  void moveTo([c.lng, c.lat]);
});
/** Picks the speaker up here and drops it there. The old street goes quiet before the new one is even ready. */
async function moveTo(where: LngLat) {
  const mine = ++opening;
  turn++;
  running?.abort();
  callOff();
  leaveHome();
  taught.drive = true;
  cast.coach = false;
  flying = true;
  city.hush();
  shownAwake = 0;
  stand(where);
  cast.play('drop');
  map.triggerRepaint();
  document.body.classList.add('loading');
  try {
    const added = state!.added, laid = await lay(where, added);
    if (mine !== opening) return;
    build(laid, roadName(laid.data, where) ?? 'My street', state!.size, added);
    flying = false;
    const landing = settle(state!.street.stand(where) ?? { x: N / 2, y: N / 2 }, null);
    wake();
    if (!started) void power(true);
    await landing;
  } catch (e) {
    console.warn(e);
    if (mine !== opening) return;
    flying = false;
    stand(toLngLat(state!.street.frame, at));
    say('The map is not answering. Try again in a moment.');
  } finally {
    if (mine === opening) document.body.classList.remove('loading');
  }
}
let ahead = 0;
map.on('moveend', () => {
  if (!state || driving || lookout.up) return;
  const c = map.getCenter();
  const p = toCell(state.street.frame, [c.lng, c.lat]);
  const far = metres(p, at) >= 230 && !outline;
  $('here').hidden = !far;
  // Lay the street out before anyone asks for it, so the drop is instant.
  clearTimeout(ahead);
  if (far) ahead = window.setTimeout(() => void thinker.load([c.lng, c.lat]).catch(() => {}), 180);
  // The drawn city is a kilometre wide island. Do not let anyone sail off it.
  const off = metres(p, { x: N / 2, y: N / 2 });
  if (off > 820) {
    const k = 800 / off;
    map.easeTo({ center: toLngLat(state.street.frame, { x: N / 2 + (p.x - N / 2) * k, y: N / 2 + (p.y - N / 2) * k }), duration: 400 });
  }
});

const typing = (e: Event) => (e.target as Element).closest?.('input:not([type=file]), dialog');
addEventListener('keydown', (e) => {
  if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (lookout.up) { if (e.key === 'Escape' || e.code === 'KeyV') { e.preventDefault(); return void comeDown(); } if (e.code !== 'Space' && !'-=+'.includes(e.key)) return; }
  if (steering.key(e.code, true)) { e.preventDefault(); map.triggerRepaint(); return; }
  if (e.repeat) return;
  const size = { Digit1: 'party', Digit2: 'dj', Digit3: 'wedding' }[e.code] as SpeakerSize | undefined;
  if (size) resize(size);
  else if (e.code === 'Space' && !(e.target as Element).closest?.('button')) { e.preventDefault(); void power(!on); }
  else if (e.key === '-' || e.key === '=' || e.key === '+') fader.set(fader.value + (e.key === '-' ? -2 : 2));
  else if (e.code === 'KeyK') void letThemSleep();
  else if (e.code === 'KeyV') void climb();
  else if (e.code === 'KeyO' && state?.home != null) $('window').click();
  else if (e.key === 'Escape') {
    if (outline) stopDrawing();
    else if (!$('song-list').hidden) songList(false);
    else if (state?.home != null) leaveHome();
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
  const i = city.homeAt(e.point.x, e.point.y, s.street.scene);
  if (i !== null) visit(i);
  else if (s.home !== null && !s.after) { leaveHome(); writeLink(); }
});

/** With the music on, a mouse becomes an ear: every home you pass over plays its own sound. */
let peeking = 0;
map.on('mouseout', () => {
  if (city.hover < 0) return;
  city.hover = -1;
  listen();
});
map.on('mousemove', (e) => {
  if (outline || !state?.now || peeking || lookout.up) return;
  peeking = requestAnimationFrame(() => {
    peeking = 0;
    const s = state!;
    const i = map.isMoving() ? null : city.homeAt(e.point.x, e.point.y, s.street.scene);
    city.hover = i ?? -1;
    map.getCanvas().style.cursor = i === null ? '' : 'pointer';
    if (s.home !== null || !s.now || !sound.playing) return;
    listen(i);
  });
});

/** Turn your head and the speaker moves to your other ear. */
let turned = 0;
map.on('rotate', () => {
  if (!state || state.home === null || performance.now() - turned < 90) return;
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
  const { mesh } = await (s.added.length ? thinker.extend(s.id, s.added) : thinker.load(s.data.center));
  if (state !== s) return;
  city.setStreet(s.data, mesh, s.street.scene);
  if (s.now) { city.setLevels(s.now.level); if (on) kick(); }
  map.triggerRepaint();
}));

map.on('error', (e) => console.warn('map:', e.error?.message));
map.once('style.load', () => {
  map.addLayer(city);
  if (!$('fatal').hidden) return;
  if (link) Object.assign(taught, { drive: true, visit: !!link.home });
  cast.coach = false;
  if (link?.bass) fader.set(link.bass);
  cast.size = link?.size ?? 'dj';
  void document.fonts.load('650 27px "Anek Latin Variable"', 'Ag').catch(() => undefined).then(() => open(first, link?.place ?? DEMOS[0]!.name, link ?? {}));
});
// The credit folds behind its (i) button on small screens instead of covering the map.
if (small()) setTimeout(() => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'), 2500);

if (import.meta.env.DEV) Object.assign(window, { app: { map, city, sound, visit, climb, comeDown, lookout, thinker, power, fader, get on() { return on; }, get state() { return state; }, get at() { return at; } } });
