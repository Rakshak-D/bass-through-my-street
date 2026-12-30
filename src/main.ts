import '@fontsource/modak';
import '@fontsource-variable/anek-latin';
import './style.css';
import type { GeoJSONSource, MapMouseEvent } from 'maplibre-gl';
import { BEATS, Sound, type BeatName } from './audio';
import { bedroom } from './bedroom';
import { Cast } from './cast';
import { CityLayer } from './city/layer';
import { DEMOS, findStreet, type Found } from './data/places';
import { loadStreet, type QuietPlace, type StreetData } from './data/tiles';
import { face } from './faces';
import { createMap } from './map';
import { Steering } from './pad';
import { Pin, pinsOn } from './pins';
import { poster } from './share';
import { CELL, N, inside, metres, toCell, toLngLat, type Cell, type LngLat } from './sim/geo';
import { BANDS, SPEAKERS, WINDOW_LOSS, bandOf, inRoom, type SpeakerSize } from './sim/loudness';
import type { Building } from './sim/raster';
import { DT, Unsupported, WaveSolver } from './sim/solver';
import { Street, type Reading } from './sim/street';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = () => innerWidth < 860;
/** Sound is five times slower on screen, or the eye would miss it. */
const SLOWER = 5;
const KICK_S = 1.6;
const DRIVE_KICK_S = 0.3;
const DRIVE_MPS = 26;
/** Closer to the edge than this and a fresh stretch of city is laid out ahead. */
const EDGE_CELLS = 150;

interface State {
  data: StreetData; street: Street; place: string; size: SpeakerSize; added: Building[];
  /** What is on screen now, exact or guessed. */
  now: Reading | null;
  /** The last full wave run. */
  reading: Reading | null;
  home: number | null; quiet: QuietPlace | null; open: boolean; before: Reading | null; after: Reading | null;
}
let state: State | null = null;
let thinker!: WaveSolver;
/** Goes up whenever the street or speaker changes, so late answers are dropped. */
let turn = 0;
let thinking: Promise<unknown> = Promise.resolve();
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

try {
  thinker = new WaveSolver();
} catch (e) {
  fatal(e);
  throw e;
}

const link = readLink();
const first = link?.center ?? DEMOS[0]!.center;
const map = createMap(first);
pinsOn(map);
const city = new CityLayer(fatal);
city.still = calmMotion;

const cast = new Cast();
cast.still = calmMotion;
city.onStage = () => cast.sprites(city.place);

const speakerEl = document.createElement('div');
speakerEl.className = 'speaker';
speakerEl.setAttribute('aria-hidden', 'true');
const speaker = new Pin(map, speakerEl, true);
const taught = { drive: false, visit: false };
let quietPins: Pin[] = [];
const KIND_WORD: Record<QuietPlace['kind'], string> = { hospital: 'Hospital or clinic', school: 'School or college', worship: 'Place of worship' };

$('mix').innerHTML = [...BANDS].reverse().map((b) => `<span data-band="${b.key}" title="${b.label}">${face(b.key)}<b>0</b></span>`).join('');
$('room').innerHTML = bedroom();

// ---------- the street ----------

let opening = 0;
async function open(center: LngLat, place: string, wish: { speaker?: LngLat; home?: LngLat; size?: SpeakerSize } = {}) {
  const mine = ++opening;
  turn++;
  document.body.classList.add('loading');
  let data: StreetData;
  try {
    data = await loadStreet(center);
  } catch (e) {
    if (mine !== opening) return;
    console.error(e);
    document.body.classList.remove('loading');
    if (state) return say('The map is not answering. Try again in a moment.');
    if (center === DEMOS[0]!.center) return fatal(e);
    say('That street would not load, so here is Indiranagar.', 7000);
    return open(DEMOS[0]!.center, DEMOS[0]!.name);
  }
  if (mine !== opening) return;
  document.body.classList.remove('loading');
  leaveHome();
  build(data, place, wish.size ?? state?.size ?? 'dj', []);
  const to = wish.speaker ?? onRoad(data, center) ?? center;
  $('here').hidden = true;
  map.setMaxBounds();
  if (calmMotion) map.jumpTo({ center: to, zoom: small() ? 16.2 : 17, pitch: 52, bearing: -22 });
  else {
    map.jumpTo({ center: to, zoom: 15.5, pitch: 36, bearing: -58 });
    map.easeTo({ center: to, zoom: small() ? 16.3 : 17.05, pitch: 54, bearing: -22, duration: 2200, easing: (t) => 1 - (1 - t) ** 3 });
    city.rise = 0;
  }
  if (data.buildings.length < 25) say(data.buildings.length ? 'Few buildings are mapped here. Add the missing ones.' : 'Nobody has mapped this street yet. Add its buildings.', 7000);
  await settle(state!.street.stand(to) ?? { x: N / 2, y: N / 2 }, null, true);
  if (wish.home && state) {
    const i = state.street.nearestBuilding(wish.home);
    if (i !== null) visit(i);
  }
}

function build(data: StreetData, place: string, size: SpeakerSize, added: Building[]) {
  const buildings = [...data.buildings, ...added];
  const open = state?.open ?? true;
  state = { data, street: new Street(data.center, buildings), place, size, added, now: null, reading: null, home: null, quiet: null, open, before: null, after: null };
  city.setStreet(data, buildings, state.street.scene);
  city.pick = city.hover = -1;
  strength();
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

const strength = () => { city.add = SPEAKERS[state!.size].bassAt1m - WINDOW_LOSS.open; };

/** Stops the speaker here and runs the full waves. */
async function settle(cell: Cell, known: Reading | null, drop = false) {
  const s = state!;
  const mine = ++turn;
  at = { x: cell.x, y: cell.y };
  stand(s.street.lngLat(cell));
  if (drop) cast.play('drop');
  city.waves.reset(cell);
  if (!known) turnBusy = mine;
  const early = known ?? s.street.guess(cell);
  show(early, !!known);
  kick();
  const reading = known ?? (await think(async () => {
    if (mine !== turn) return null;
    const t = performance.now();
    const r = await s.street.listen(thinker, cell);
    solveMs = performance.now() - t;
    return r;
  }));
  if (turnBusy === mine) turnBusy = -1;
  if (!reading || mine !== turn || state !== s) return;
  s.reading = reading;
  show(reading, true);
  teach();
  writeLink();
}

/** Puts a set of loudness readings on screen. */
function show(r: Reading, exact: boolean) {
  const s = state!;
  s.now = r;
  city.setLevels(r.level);
  // A kick already on its way keeps its timing; only a new one picks up the exact arrivals.
  if (exact && city.waves.time - kickedAt < 0.04) city.setArrivals(r.arrival);
  refresh();
  map.triggerRepaint();
}

/** One long calculation at a time: they share a graphics buffer. */
function think<T>(job: () => Promise<T> | null): Promise<T | null> {
  const next = thinking.then(job, job);
  thinking = next.catch(() => undefined);
  return next.catch((e) => {
    if (e instanceof Unsupported) fatal(e);
    else { console.error(e); say('The wave engine stumbled. Move the speaker to try again.'); }
    return null;
  });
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
let kickedAt = 0;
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

city.onTick = (dt) => {
  const s = state;
  if (!s) return false;
  if (city.rise < 1) city.rise = Math.min(1, city.rise + dt * 1.1);
  drive(dt);
  const moving = driving || dragging;
  const age = city.waves.time - kickedAt;
  if (calmMotion) {
    if (age < 0.3) { city.waves.advance(Math.round(0.3 / DT)); city.waves.draw(0.9); }
    return moving;
  }
  const pulse = sound.bass(dt);
  // With the music on, the next wave waits for the song's own beat.
  const beat = pulse > 0.45 && pulse > lastPulse + 0.02;
  lastPulse = pulse;
  if (moving ? age > DRIVE_KICK_S : sound.playing ? (age > KICK_S * 0.8 && beat) || age > KICK_S * 1.6 : age > KICK_S) {
    if (!moving) city.waves.reset({ x: Math.round(at.x), y: Math.round(at.y) });
    kick();
  }
  owed += dt / SLOWER / DT;
  const steps = Math.min(8, Math.floor(owed));
  owed = Math.min(owed - steps, 4);
  if (steps) city.waves.advance(steps);
  city.waves.draw(moving ? 1 : Math.max(0, Math.min(1, (KICK_S * (sound.playing ? 0.8 : 1) - age) / 0.25)));
  if (sound.playing || pulse > 0) {
    cast.bass = pulse;
    if (s.home !== null) $('home').style.setProperty('--b', pulse.toFixed(3));
    $('play').style.setProperty('--b', pulse.toFixed(3));
  }
  if (auditioning || (!moving && solveMs > 700 && turnBusy === turn)) {
    // Leave the graphics chip to the search on slow phones.
    setTimeout(() => map.triggerRepaint(), solveMs > 400 ? 70 : 0);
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
  const p = map.project(here), w = innerWidth, h = innerHeight;
  const ox = Math.max(0, Math.abs(p.x - w / 2) - w * 0.1) * Math.sign(p.x - w / 2), oy = Math.max(0, Math.abs(p.y - h * 0.46) - h * 0.08) * Math.sign(p.y - h * 0.46);
  if (ox || oy) { const k = 1 - Math.exp(-dt * 5); map.panBy([ox * k, oy * k], { duration: 0 }); }
  live();
  if (Math.min(at.x, at.y, N - at.x, N - at.y) < EDGE_CELLS) void layAhead();
}

function startMoving() {
  turn++;
  chase = 1.6;
  const s = state!;
  s.before = s.after = null;
  $('answer').hidden = true;
  $('acts').hidden = false;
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
  if (solveMs > 380) return show(s.street.guess(at), false);
  if (solving) return;
  solving = true;
  const cell = { x: Math.round(at.x), y: Math.round(at.y) };
  void think(() => s.street.listen(thinker, cell)).then((r) => {
    solving = false;
    solveMs = solveMs * 0.6 + (performance.now() - now) * 0.4;
    if (r && state === s && (driving || dragging)) show(r, false);
  });
}

/** Lays out the next stretch of city around a speaker that is about to run off the edge. */
async function layAhead() {
  if (laying) return;
  laying = true;
  try {
    const old = state!;
    const center = toLngLat(old.street.frame, at);
    const data = await loadStreet(center);
    if (state !== old) return;
    const where = toLngLat(old.street.frame, at);
    const home = old.home === null ? null : old.street.centres[old.home]!;
    build(data, roadName(data, where) ?? 'My street', old.size, []);
    const s = state!;
    const cell = toCell(s.street.frame, where);
    at = s.street.clear(cell.x, cell.y) ? cell : s.street.stand(where) ?? cell;
    city.waves.reset({ x: Math.round(at.x), y: Math.round(at.y) });
    show(s.street.guess(at), false);
    kick();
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

/** Quietly trades sharpness for smoothness on a phone that is struggling. */
let slow = 0, frames = 0, eased = 0;
function watchSpeed(dt: number) {
  frames++;
  slow += dt;
  if (slow < 2) return;
  const each = slow / frames;
  slow = frames = 0;
  if (each < 0.024 || eased > 1 || document.hidden) return;
  eased++;
  city.detail = eased < 2;
  map.setPixelRatio(eased > 1 ? 1 : 1.3);
}

// ---------- numbers and faces ----------

let shownAwake = 0;
let counting = 0;
function refresh() {
  const s = state;
  if (!s?.now) return;
  const counts = Object.fromEntries(BANDS.map((b) => [b.key, 0])) as Record<string, number>;
  for (const l of s.now.level) counts[bandOf(inRoom(l, s.size, 'open')).key]!++;
  for (const el of $('mix').children as Iterable<HTMLElement> & HTMLCollection) {
    const n = counts[(el as HTMLElement).dataset['band']!]!;
    (el as HTMLElement).style.flexGrow = `${Math.sqrt(n) + 0.5}`;
    el.querySelector('b')!.textContent = `${n}`;
  }
  countTo(counts['awake']! + counts['shake']!);
  document.querySelectorAll<HTMLElement>('[data-size]').forEach((b) => b.setAttribute('aria-pressed', `${b.dataset['size'] === s.size}`));
  if (s.home === null) return sound.listenFrom('street', 0);
  const db = heard(s.home);
  const band = bandOf(db);
  const box = $('home');
  if (box.dataset['band'] !== band.key) {
    box.dataset['band'] = band.key;
    $('home-word').textContent = band.label;
    if (cast.bed) cast.bed.mood = band.key;
  }
  box.classList.toggle('shut', !s.open);
  $('window').setAttribute('aria-pressed', `${s.open}`);
  $('window').setAttribute('aria-label', s.open ? 'Window open. Press to shut it.' : 'Window shut. Press to open it.');
  const away = Math.round(metres(s.now.speaker, toCell(s.street.frame, s.street.centres[s.home]!)));
  $('home-where').textContent = `${s.quiet?.name ? `${s.quiet.name}, ` : ''}${away} m away${s.quiet && s.quiet.kind !== 'worship' && away <= 100 ? '. May be a silence zone' : ''}`;
  sound.listenFrom(s.open ? 'open' : 'closed', db);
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

const heard = (i: number) => inRoom(state!.now!.level[i]!, state!.size, state!.open ? 'open' : 'closed');

function visit(i: number, quiet: QuietPlace | null = null) {
  const s = state;
  if (!s?.now) return;
  s.home = i;
  s.quiet = quiet ?? s.data.quiet.find((q) => s.street.nearestBuilding(q.at, 15) === i) ?? null;
  if (!s.after) { $('answer').hidden = true; $('acts').hidden = false; }
  taught.visit = true;
  cast.nudge = null;
  city.pick = i;
  cast.bed = { at: s.street.centres[i]!, mood: bandOf(heard(i)).key };
  cast.play('bed');
  const wasHidden = $('home').hidden;
  $('home').hidden = false;
  document.body.classList.add('has-home');
  $('home').dataset['band'] = '';
  refresh();
  writeLink();
  if (wasHidden) frameHome();
}

/** On a phone the bedroom covers half the map, so keep the speaker and the home in what is left. */
function frameHome() {
  const s = state;
  if (!s || s.home === null || !small()) return;
  const [a, b] = [toLngLat(s.street.frame, at), s.street.centres[s.home]!];
  const free = innerHeight - $('home').offsetHeight;
  map.easeTo({ center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], offset: [-innerWidth * 0.12, free * 0.62 - innerHeight / 2], duration: calmMotion ? 0 : 600 });
}

function leaveHome() {
  $('home').hidden = true;
  document.body.classList.remove('has-home');
  cast.bed = null;
  city.pick = -1;
  if (state) { state.home = state.quiet = null; state.before = state.after = null; }
  sound.listenFrom('street', 0);
}

/** Show, don't tell: a hand on the speaker first, then on a home worth visiting. */
function teach() {
  const s = state!;
  if (!taught.drive || taught.visit || s.home !== null) return;
  let best = -1, bestScore = Infinity;
  s.now!.level.forEach((l, i) => {
    const score = Math.abs(inRoom(l, s.size, 'open') - 68) + metres(s.now!.speaker, toCell(s.street.frame, s.street.centres[i]!)) * 0.05;
    if (score < bestScore) { bestScore = score; best = i; }
  });
  if (best >= 0) cast.nudge = s.street.centres[best]!;
}

// ---------- a kinder spot ----------

async function letThemSleep() {
  const s = state;
  if (!s?.reading || s.home === null || driving) return;
  const button = $<HTMLButtonElement>('kinder');
  if (button.disabled) return;
  const home = s.home, start = s.reading, mine = turn;
  button.disabled = true;
  button.classList.add('busy');
  auditioning = true;
  // Every spot the search tries appears on the street, so you watch it think.
  const found = await think(() => s.street.kinderSpot(thinker, start, home, s.size, (spot) => {
    cast.ghost = s.street.lngLat(spot);
    cast.play('ghost');
  }));
  auditioning = false;
  cast.ghost = null;
  map.triggerRepaint();
  button.disabled = false;
  button.classList.remove('busy');
  if (mine !== turn || state !== s || s.home !== home) return;
  const box = $('answer');
  $('acts').hidden = true;
  box.hidden = false;
  if (!found) {
    const less = s.size === 'wedding' ? 'dj' : 'party';
    box.innerHTML = `<div class="won">${face('awake')}<p>Any quieter spot nearby wakes more neighbours.</p></div><div class="acts">${s.size === 'party' ? '' : '<button type="button" class="act main" id="less">Use a smaller speaker</button>'}<button type="button" class="act" id="back">Back</button></div>`;
    document.getElementById('less')?.addEventListener('click', () => { resize(less); $('acts').hidden = false; box.hidden = true; });
    $('back').addEventListener('click', () => { $('acts').hidden = false; box.hidden = true; });
    return;
  }
  s.before = start;
  s.after = found.reading;
  const better = found.awakeBefore - found.awakeAfter;
  const mood = (r: Reading) => face(bandOf(inRoom(r.level[home]!, s.size, s.open ? 'open' : 'closed')).key);
  box.innerHTML = `<div class="won"><span class="moods">${mood(start)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg>${mood(found.reading)}</span><p><strong>${Math.round(found.quieter)} dB</strong> less bass${better > 0 ? `<br><strong>${better}</strong> more asleep` : ''}</p></div>
<div class="acts"><div class="swap" role="group" aria-label="Compare"><button type="button" data-spot="before" aria-pressed="false">Before</button><button type="button" data-spot="after" aria-pressed="true">After</button></div><button type="button" id="share" class="act main"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M5 13v8h14v-8"/></svg><span>Share</span></button></div>`;
  box.querySelectorAll<HTMLElement>('[data-spot]').forEach((b) => b.addEventListener('click', () => void go(b.dataset['spot'] === 'before' ? start : found.reading)));
  $('share').addEventListener('click', () => void share());
  await go(found.reading);
}

async function go(reading: Reading) {
  const s = state!;
  turn++;
  document.querySelectorAll<HTMLElement>('[data-spot]').forEach((b) => b.setAttribute('aria-pressed', `${(b.dataset['spot'] === 'after') === (reading === s.after)}`));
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
  await settle(to, reading, true);
  frameHome();
}

async function share() {
  const s = state;
  if (!s?.reading) return;
  try {
    const blob = await poster({ street: s.street, before: s.before ?? s.reading, after: s.after, home: s.home, size: s.size, place: s.place });
    const file = new File([blob], 'bass-through-my-street.png', { type: 'image/png' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Bass Through My Street', url: location.href });
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    say('Picture saved');
  } catch (e) {
    if ((e as Error).name !== 'AbortError') say('The picture could not be made. Try again.');
  }
}

// ---------- links ----------

function writeLink() {
  const s = state;
  if (!s?.now) return;
  const f = (p: LngLat) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`;
  const q = new URLSearchParams({ at: f(s.data.center), speaker: f(s.street.lngLat(s.now.speaker)), size: s.size, place: s.place });
  if (s.home !== null) q.set('home', f(s.street.centres[s.home]!));
  history.replaceState(null, '', `#${q}`);
}

function readLink() {
  const q = new URLSearchParams(location.hash.slice(1));
  const point = (k: string): LngLat | undefined => {
    const [lat, lng] = (q.get(k) ?? '').split(',').map(Number);
    return q.get(k) && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat!) < 85 && Math.abs(lng!) <= 180 ? [lng!, lat!] : undefined;
  };
  const center = point('at');
  if (!center) return null;
  const size = q.get('size');
  return { center, place: (q.get('place') ?? 'My street').slice(0, 80), speaker: point('speaker'), home: point('home'), size: size && Object.hasOwn(SPEAKERS, size) ? (size as SpeakerSize) : undefined };
}

// ---------- controls ----------

const results = $('results');
function showResults(items: Found[], note = '') {
  results.replaceChildren();
  if (note) {
    const p = document.createElement('p');
    p.textContent = note;
    results.append(p);
  }
  for (const f of items) {
    const b = document.createElement('button');
    b.type = 'button';
    const t = document.createElement('strong');
    t.textContent = f.title;
    const d = document.createElement('span');
    d.textContent = f.detail;
    b.append(t, d);
    b.addEventListener('click', () => {
      results.hidden = true;
      $<HTMLInputElement>('q').value = '';
      $('q').blur();
      void open(f.at, [f.title, f.detail.split(', ')[0]].filter(Boolean).join(', '));
    });
    results.append(b);
  }
  results.hidden = false;
}
const demos = () => showResults(DEMOS.map((d) => ({ title: d.name, detail: '', at: d.center })));

let searching: AbortController | null = null;
$('search').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $<HTMLInputElement>('q').value.trim();
  if (!text) return demos();
  searching?.abort();
  const mine = (searching = new AbortController());
  showResults([], 'Looking…');
  try {
    const found = await findStreet(text, state?.data.center ?? first, mine.signal);
    if (mine.signal.aborted) return;
    if (found.length) showResults(found);
    else showResults([], 'Nothing found. Try the area and city, like "Kothrud, Pune".');
  } catch {
    if (!mine.signal.aborted) showResults([], 'Search is not answering. Type coordinates instead, like 12.97, 77.64.');
  }
});
$('q').addEventListener('focus', () => { if (!$<HTMLInputElement>('q').value) demos(); });
document.addEventListener('pointerdown', (e) => {
  const t = e.target as Element;
  if (!t.closest('.sign')) results.hidden = true;
  if (!t.closest('.songs')) songList(false);
});
$('locate').addEventListener('click', () => {
  if (!navigator.geolocation) return say('This browser cannot share your location. Search instead.');
  say('Finding you…');
  navigator.geolocation.getCurrentPosition(
    (p) => { $('toast').hidden = true; void open([p.coords.longitude, p.coords.latitude], 'My street'); },
    () => say('Your location is off. Search for your street instead.'),
    { timeout: 10_000, maximumAge: 60_000 },
  );
});

function resize(size: SpeakerSize) {
  if (!state) return;
  state.size = size;
  state.before = state.after = null;
  $('answer').hidden = true;
  $('acts').hidden = false;
  strength();
  cast.size = size;
  cast.play('drop');
  refresh();
  writeLink();
  map.triggerRepaint();
}
document.querySelectorAll<HTMLElement>('[data-size]').forEach((b) => b.addEventListener('click', () => resize(b.dataset['size'] as SpeakerSize)));

async function music(on: boolean) {
  if (on) {
    try {
      await sound.play();
    } catch {
      return say('Sound is blocked. Check that this tab is not muted.');
    }
  } else sound.stop();
  document.body.classList.toggle('playing', on);
  $('play').setAttribute('aria-pressed', `${on}`);
  $('play').setAttribute('aria-label', on ? 'Stop the music' : 'Play the music');
  $('listen').querySelector('span')!.textContent = on ? 'Stop' : 'Listen';
}
$('play').addEventListener('click', () => void music(!sound.playing));
$('listen').addEventListener('click', () => void music(!sound.playing));
$('kinder').addEventListener('click', () => void letThemSleep());
$('home-close').addEventListener('click', () => { leaveHome(); writeLink(); });
$('window').addEventListener('click', () => {
  if (!state) return;
  state.open = !state.open;
  $('window').classList.add('known');
  refresh();
});

// The thumb pad rides on top of the bedroom card, however tall it gets.
new ResizeObserver(() => document.body.style.setProperty('--card', `${$('home').offsetHeight}px`)).observe($('home'));

function songList(open: boolean) {
  $('song-list').hidden = !open;
  $('song').setAttribute('aria-expanded', `${open}`);
}
const named = (name: string, beat = '') => {
  $('song-name').textContent = name;
  document.querySelectorAll<HTMLElement>('[data-beat]').forEach((b) => b.setAttribute('aria-pressed', `${b.dataset['beat'] === beat}`));
};
$('song').addEventListener('click', () => songList(!!$('song-list').hidden));
document.querySelectorAll<HTMLElement>('[data-beat]').forEach((b) => b.addEventListener('click', () => {
  const beat = b.dataset['beat'] as BeatName;
  sound.choose(beat);
  named(BEATS[beat], beat);
  songList(false);
  void music(true);
}));
async function ownSong(file: File | undefined) {
  if (!file) return;
  songList(false);
  say('Loading your song…', 20_000);
  try {
    await sound.useSong(file);
    $('toast').hidden = true;
    named(file.name.replace(/\.[^.]+$/, '').slice(0, 40));
    await music(true);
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
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); void ownSong(e.dataTransfer?.files[0]); });

const truth = $<HTMLDialogElement>('truth');
$('about').addEventListener('click', () => truth.showModal());
$('truth-close').addEventListener('click', () => truth.close());
truth.addEventListener('click', (e) => { if (e.target === truth) truth.close(); });

// drawing a missing building
let outline: LngLat[] | null = null;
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
function stopDrawing() {
  outline = null;
  for (const id of ['sketch-fill', 'sketch-dots']) if (map.getLayer(id)) map.removeLayer(id);
  if (map.getSource('sketch')) map.removeSource('sketch');
  $('drawing').hidden = true;
  map.getCanvas().style.cursor = '';
}
$('draw').addEventListener('click', () => {
  if (outline) return;
  outline = [];
  sketchLayers();
  sketch();
  $('drawing').hidden = false;
  map.getCanvas().style.cursor = 'crosshair';
  map.easeTo({ pitch: 0, duration: calmMotion ? 0 : 500 });
});
$('draw-cancel').addEventListener('click', stopDrawing);
$('draw-done').addEventListener('click', async () => {
  const s = state;
  if (!s || !outline || outline.length < 3) return;
  const made: Building = { rings: [[...outline, outline[0]!]], height: 6 };
  const where = toLngLat(s.street.frame, at);
  stopDrawing();
  leaveHome();
  build(s.data, s.place, s.size, [...s.added, made]);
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
async function moveTo(where: LngLat) {
  const mine = ++opening;
  document.body.classList.add('loading');
  try {
    const data = await loadStreet(where);
    if (mine !== opening) return;
    leaveHome();
    build(data, roadName(data, where) ?? 'My street', state!.size, []);
    taught.drive = true;
    cast.coach = false;
    await settle(state!.street.stand(where) ?? { x: N / 2, y: N / 2 }, null, true);
  } catch (e) {
    console.warn(e);
    say('The map is not answering. Try again in a moment.');
  } finally {
    document.body.classList.remove('loading');
  }
}
map.on('moveend', () => {
  if (!state || driving) return;
  const c = map.getCenter();
  const p = toCell(state.street.frame, [c.lng, c.lat]);
  $('here').hidden = metres(p, at) < 230 || !!outline;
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
  if (steering.key(e.code, true)) { e.preventDefault(); map.triggerRepaint(); return; }
  if (e.repeat) return;
  const size = { Digit1: 'party', Digit2: 'dj', Digit3: 'wedding' }[e.code] as SpeakerSize | undefined;
  if (size) resize(size);
  else if (e.code === 'Space' && !(e.target as Element).closest?.('button')) { e.preventDefault(); void music(!sound.playing); }
  else if (e.code === 'KeyK') void letThemSleep();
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
  if (!s) return;
  if (outline) {
    outline.push([e.lngLat.lng, e.lngLat.lat]);
    return sketch();
  }
  const i = city.homeAt(e.point.x, e.point.y, s.street.scene);
  if (i !== null) visit(i);
  else if (s.home !== null && !s.after) leaveHome();
});

/** With the music on, a mouse becomes an ear: every home you pass over plays its own sound. */
let peeking = 0;
map.on('mousemove', (e) => {
  if (outline || !state?.now || peeking) return;
  peeking = requestAnimationFrame(() => {
    peeking = 0;
    const s = state!;
    const i = map.isMoving() ? null : city.homeAt(e.point.x, e.point.y, s.street.scene);
    city.hover = i ?? -1;
    map.getCanvas().style.cursor = i === null ? '' : 'pointer';
    if (s.home !== null || !s.now || !sound.playing) return;
    if (i === null) sound.listenFrom('street', 0);
    else sound.listenFrom('open', inRoom(s.now.level[i]!, s.size, 'open'));
  });
});

map.on('error', (e) => console.warn('map:', e.error?.message));
map.once('style.load', () => {
  map.addLayer(city);
  if (!$('fatal').hidden) return;
  if (link) Object.assign(taught, { drive: true, visit: !!link.home });
  cast.coach = !taught.drive;
  cast.size = link?.size ?? 'dj';
  void document.fonts.load('650 27px "Anek Latin Variable"').catch(() => undefined).then(() => open(first, link?.place ?? DEMOS[0]!.name, link ?? {}));
});
// The credit folds behind its (i) button on small screens instead of covering the map.
if (small()) setTimeout(() => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'), 2500);

if (import.meta.env.DEV) Object.assign(window, { app: { map, city, sound, visit, thinker, think, get state() { return state; }, get at() { return at; } } });
