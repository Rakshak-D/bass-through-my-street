import '@fontsource/modak';
import '@fontsource-variable/anek-latin';
import './style.css';
import { Marker, type CanvasSource, type GeoJSONSource, type MapMouseEvent } from 'maplibre-gl';
import { Sound, type Ear } from './audio';
import { DEMOS, findStreet, openPlace, type Found } from './data/places';
import type { QuietPlace, StreetData } from './data/tiles';
import { createMap, homeColour, homesGeoJson } from './map';
import { poster } from './share';
import { corners, makeFrame, metres, toCell, type LngLat } from './sim/geo';
import { SPEAKERS, bandOf, inRoom, type SpeakerSize } from './sim/loudness';
import type { Building } from './sim/raster';
import { DT, Unsupported, WaveSolver } from './sim/solver';
import { Street, type Reading, type Suggestion } from './sim/street';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const still = matchMedia('(prefers-reduced-motion: reduce)');
/** Sound is five times slower on screen, or the eye would miss it. */
const SLOWER = 5;
const KICK_S = 1.5;
/** Between kicks the homes cool by this many dB, so each wave is seen landing. */
const REST_DB = 13;

interface State {
  data: StreetData; street: Street; place: string; reading: Reading | null; size: SpeakerSize;
  home: number | null; ear: Ear; before: Reading | null; suggestion: Suggestion | null; added: Building[];
}
let state: State | null = null;
let shown!: WaveSolver;
let thinker!: WaveSolver;
/** Goes up whenever the street or speaker changes, so late answers are dropped. */
let turn = 0;
let thinking: Promise<unknown> = Promise.resolve();
const sound = new Sound();

function fatal(message: string) {
  const box = $('fatal');
  box.innerHTML = '<h2>The speakers will not start</h2><p></p><p>Try the latest Chrome, Edge or Safari with graphics acceleration turned on.</p>';
  box.querySelector('p')!.textContent = message;
  box.hidden = false;
}

let toastTimer = 0;
function say(text: string, ms = 5000) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), ms);
}

try {
  shown = new WaveSolver();
  thinker = new WaveSolver();
} catch (e) {
  fatal(e instanceof Unsupported ? e.message : 'The wave engine could not start.');
  throw e;
}

const link = readLink();
const first = link?.center ?? DEMOS[0]!.center;
const map = createMap(first);
map.touchZoomRotate.enable();

const speakerEl = document.createElement('div');
speakerEl.className = 'speaker';
speakerEl.tabIndex = 0;
speakerEl.setAttribute('role', 'button');
speakerEl.setAttribute('aria-label', 'Loudspeaker. Drag it, or use the arrow keys to move it.');
speakerEl.innerHTML = `<svg viewBox="0 0 48 72" aria-hidden="true"><path d="M5 5 37 2l7 5v58l-7 5-32-3z" fill="#120a30"/><path d="M5 5 37 2v68L5 67z" fill="#ffb31f"/><path d="M37 2l7 5v58l-7 5z" fill="#c9780a"/><circle cx="21" cy="19" r="8" fill="#1b1140"/><circle cx="21" cy="19" r="3.4" fill="#ffe7ad"/><g class="cone"><circle cx="21" cy="47" r="14" fill="#1b1140"/><circle cx="21" cy="47" r="10" fill="#3d2a7a"/><circle cx="21" cy="47" r="4.6" fill="#fb2a7b"/></g></svg><span>Drag me</span>`;
const speaker = new Marker({ element: speakerEl, anchor: 'bottom', draggable: true });

const bedEl = document.createElement('div');
bedEl.className = 'bed';
bedEl.innerHTML = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 24V8M4 20h24v4M28 20v-4a4 4 0 0 0-4-4H13v8"/><circle cx="8.5" cy="14.5" r="2.5"/></svg>';
const bed = new Marker({ element: bedEl, anchor: 'bottom' });
let quietMarkers: Marker[] = [];

const ICONS: Record<QuietPlace['kind'], string> = {
  hospital: '<path d="M12 5v14M5 12h14"/>',
  school: '<path d="m2 9 10-5 10 5-10 5zM6 11.5V17c3 2.5 9 2.5 12 0v-5.500"/>',
  worship: '<path d="M4 21V11a8 8 0 0 1 16 0v10M9 21v-6a3 3 0 0 1 6 0v6"/>',
};
const KIND_WORD: Record<QuietPlace['kind'], string> = { hospital: 'Hospital or clinic', school: 'School or college', worship: 'Place of worship' };

// ---------- the street ----------

let opening: AbortController | null = null;
async function open(center: LngLat, place: string, wish?: { speaker?: LngLat; home?: LngLat; size?: SpeakerSize }) {
  opening?.abort();
  const mine = (opening = new AbortController());
  turn++;
  $('count').textContent = `Laying out ${place}…`;
  let data: StreetData;
  try {
    data = await openPlace(center, mine.signal);
  } catch (e) {
    if (mine.signal.aborted) return;
    console.error(e);
    say('The map service is not answering. Showing Indiranagar, which is saved in the app.', 8000);
    return open(DEMOS[0]!.center, DEMOS[0]!.name);
  }
  if (mine.signal.aborted) return;
  closeHome();
  build(data, place, wish?.size ?? state?.size ?? 'dj', []);
  map.flyTo({ center, zoom: innerWidth < 700 ? 16.1 : 17, pitch: 50, bearing: -22, duration: still.matches ? 0 : 1600 });
  if (data.buildings.length < 25)
    say(data.buildings.length ? `Only ${data.buildings.length} buildings are mapped here. Add the missing ones so the bass has walls to hit.` : 'No buildings are mapped here yet. Add a few and the bass will find them.', 9000);
  await place_(wish?.speaker ?? center);
  if (wish?.home && state) {
    const i = state.street.nearestBuilding(wish.home);
    if (i !== null) pickHome(i);
  }
}

function build(data: StreetData, place: string, size: SpeakerSize, added: Building[]) {
  const buildings = [...data.buildings, ...added];
  state = { data, street: new Street(data.center, buildings), place, reading: null, size, home: null, ear: 'open', before: null, suggestion: null, added };
  (map.getSource('homes') as GeoJSONSource).setData(homesGeoJson(buildings));
  map.removeFeatureState({ source: 'homes' });
  (map.getSource('waves') as CanvasSource).setCoordinates(corners(makeFrame(data.center)));
  quietMarkers.forEach((m) => m.remove());
  quietMarkers = data.quiet.map((q) => {
    const el = document.createElement('button');
    el.className = `quiet ${q.kind}`;
    el.type = 'button';
    el.title = q.name || KIND_WORD[q.kind];
    el.setAttribute('aria-label', `${q.name || KIND_WORD[q.kind]}. Hear the bass from here.`);
    el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[q.kind]}</svg>`;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const i = state?.street.nearestBuilding(q.at) ?? null;
      if (i === null) say('That building is not mapped yet. Add it, then listen.');
      else pickHome(i, q);
    });
    return new Marker({ element: el, anchor: 'center' }).setLngLat(q.at).addTo(map);
  });
  shown.setWalls(state.street.scene.ids);
}

/** Puts the speaker down and works out who hears it. */
async function place_(at: LngLat) {
  const s = state;
  if (!s) return;
  const cell = s.street.stand(at);
  if (!cell) {
    say('Keep the speaker inside the raised part of the map, away from its edge.');
    if (s.reading) speaker.setLngLat(s.street.lngLat(s.reading.speaker));
    else speaker.setLngLat(s.data.center).addTo(map);
    return;
  }
  speaker.setLngLat(s.street.lngLat(cell)).addTo(map);
  await settle(cell, null);
}

async function settle(cell: { x: number; y: number }, known: Reading | null) {
  const s = state!;
  const mine = ++turn;
  kickOff(cell);
  $('count').textContent = 'Sending one kick down every lane…';
  const reading = known ?? (await think(() => (mine === turn ? s.street.listen(thinker, cell) : null)));
  if (!reading || mine !== turn || state !== s) return;
  s.reading = reading;
  if (still.matches) paint(Infinity);
  refresh();
  writeLink();
}

/** One long calculation at a time: they share a graphics buffer. */
function think<T>(job: () => Promise<T> | null): Promise<T | null> {
  const next = thinking.then(job, job);
  thinking = next.catch(() => undefined);
  return next.catch((e) => {
    console.error(e);
    if (e instanceof Unsupported) fatal(e.message);
    else say('The wave engine stumbled. Move the speaker to try again.');
    return null;
  });
}

// ---------- the show ----------

let source = { x: 384, y: 384 };
let lit = new Float32Array(0);
let owed = 0;
let last = 0;
let wavesOn = false;

function kickOff(cell: { x: number; y: number }) {
  source = cell;
  shown.reset(cell);
  lit = new Float32Array(state!.data.buildings.length + state!.added.length).fill(-1);
  for (let i = 0; i < lit.length; i++) map.setFeatureState({ source: 'homes', id: i }, { db: 0 });
  owed = 0;
  wavesOn = true;
  if (still.matches) {
    shown.advance(Math.round(0.3 / DT));
    shown.draw(0.8);
  }
  thump();
}

function thump() {
  speakerEl.classList.remove('kick');
  void speakerEl.offsetWidth;
  speakerEl.classList.add('kick');
}

/** Lights each building the moment the bass reaches it. */
function paint(time: number) {
  const s = state;
  if (!s?.reading) return;
  const { arrival, level } = s.reading;
  for (let i = 0; i < level.length; i++) {
    const db = inRoom(level[i]!, s.size, 'open');
    const cooling = Number.isFinite(time) ? Math.min(1, Math.max(0, (time - KICK_S + 0.2) / 0.2)) : 0;
    if (time < arrival[i]! || cooling > 0) {
      if (lit[i]! < 0) continue;
      const rest = Math.round((db - REST_DB * (time < arrival[i]! ? 1 : cooling)) / 2) * 2;
      if (lit[i] !== rest) { lit[i] = rest; map.setFeatureState({ source: 'homes', id: i }, { db: Math.max(0, rest) }); }
      continue;
    }
    const since = time - arrival[i]!;
    const flash = since < 0.05 && db > 40 ? 9 : since < 0.11 && db > 40 ? 4 : 0;
    const want = Math.round((db + flash) * 2) / 2;
    if (lit[i] === want) continue;
    lit[i] = want;
    map.setFeatureState({ source: 'homes', id: i }, { db: want });
  }
}

function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!wavesOn || !state || still.matches || document.hidden) return;
  owed += dt / SLOWER / DT;
  const steps = Math.min(12, Math.floor(owed));
  owed -= steps;
  if (shown.time > KICK_S) {
    shown.reset(source);
    thump();
  }
  if (steps) shown.advance(steps);
  const left = KICK_S - shown.time;
  shown.draw(Math.min(1, left / 0.2));
  paint(shown.time);
}

// ---------- what a home hears ----------

function refresh() {
  const s = state;
  if (!s?.reading) return;
  const awake = s.street.awake(s.reading, s.size);
  const total = s.reading.level.length;
  const box = $('count');
  box.innerHTML = '<strong></strong><span></span>';
  box.firstElementChild!.textContent = `${awake}`;
  box.lastElementChild!.textContent = total === 0 ? 'buildings mapped here' : `of ${total} buildings would struggle to sleep`;
  document.querySelectorAll<HTMLElement>('[data-size]').forEach((b) => b.setAttribute('aria-pressed', `${b.dataset['size'] === s.size}`));
  document.querySelectorAll<HTMLElement>('[data-ear]').forEach((b) => b.setAttribute('aria-pressed', `${b.dataset['ear'] === s.ear}`));
  if (s.home === null) return;
  const db = heard();
  const band = bandOf(db);
  $('home').dataset['band'] = band.key;
  $('home-word').textContent = s.ear === 'street' ? 'Right at the speaker' : band.label;
  $('home-line').textContent = s.ear === 'street' ? 'Everything the crowd hears, at a safe volume.' : band.line;
  sound.set(s.ear, db);
}

function heard() {
  const s = state!;
  return inRoom(s.reading!.level[s.home!]!, s.size, s.ear === 'closed' ? 'closed' : 'open');
}

function pickHome(i: number, quiet?: QuietPlace) {
  const s = state;
  if (!s?.reading) return;
  s.home = i;
  s.before = s.suggestion = null;
  const at = s.street.centres[i]!;
  bed.setLngLat(at).addTo(map);
  const away = Math.round(metres(s.reading.speaker, toCell(s.street.frame, at)));
  const near = quiet ?? s.data.quiet.find((q) => s.street.nearestBuilding(q.at, 15) === i);
  const zone = near && near.kind !== 'worship' && away <= 100 ? ' This close, it may be a declared silence zone.' : '';
  $('home-where').textContent = `${near?.name ? `${near.name}, ` : ''}${away} metres from the speaker.${zone}`;
  $('kinder').textContent = near ? 'Find a kinder spot for this place' : 'Find a kinder spot for this home';
  $('kinder').hidden = false;
  $('answer').hidden = true;
  $('home').hidden = false;
  document.body.classList.add('has-home');
  refresh();
  writeLink();
}

function closeHome() {
  $('home').hidden = true;
  document.body.classList.remove('has-home');
  bed.remove();
  sound.stop();
  listenLabel();
  if (state) { state.home = null; state.before = state.suggestion = null; }
}

function listenLabel() {
  const b = $('listen');
  b.classList.toggle('on', sound.playing);
  b.querySelector('span')!.textContent = sound.playing ? 'Stop the music' : 'Hear it from this bedroom';
}

async function findKinder() {
  const s = state;
  if (!s?.reading || s.home === null) return;
  const button = $<HTMLButtonElement>('kinder');
  const home = s.home;
  const mine = turn;
  const start = s.reading;
  button.disabled = true;
  button.textContent = 'Running the waves backwards…';
  const found = await think(() => s.street.kinderSpot(thinker, start, home, s.size));
  button.disabled = false;
  button.textContent = 'Find a kinder spot for this home';
  if (mine !== turn || state !== s || s.home !== home) return;
  const box = $('answer');
  box.hidden = false;
  if (!found) {
    box.innerHTML = '<p>Every quieter spot within 45 metres would keep more neighbours awake. A smaller speaker is the kinder choice.</p>';
    return;
  }
  s.before = start;
  s.suggestion = found;
  button.hidden = true;
  const q = Math.round(found.quieter);
  const w = Math.max(0, Math.round(found.walkingAway));
  const neighbours = found.awakeAfter < found.awakeBefore ? `Around the neighbourhood, ${found.awakeBefore - found.awakeAfter} fewer buildings struggle to sleep.`
    : 'The same number of buildings struggle to sleep as before.';
  box.innerHTML = '<p class="gain"></p><p class="why"></p><div class="row"><button type="button" id="flip" class="line"></button><button type="button" id="share" class="line">Share the picture</button></div>';
  box.querySelector('.gain')!.textContent = `Move it ${Math.round(found.moved)} metres and this home gets ${q} dB less bass.`;
  box.querySelector('.why')!.textContent = `${w < q ? `Walking the same distance straight away gives ${w} dB.` : 'Walking straight away works about as well here.'} ${neighbours}`;
  $('flip').addEventListener('click', () => go(state!.reading === found.reading ? start : found.reading));
  $('share').addEventListener('click', () => void share());
  await go(found.reading);
}

async function go(reading: Reading) {
  const s = state!;
  speaker.setLngLat(s.street.lngLat(reading.speaker));
  await settle(reading.speaker, reading);
  const flip = document.getElementById('flip');
  if (flip) flip.textContent = reading === s.before ? 'Show the kinder spot' : 'Show the old spot';
}

async function share() {
  const s = state;
  if (!s?.reading) return;
  try {
    const blob = await poster({ street: s.street, before: s.before ?? s.reading, after: s.suggestion?.reading ?? null, home: s.home, size: s.size, place: s.place });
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
    say('Picture saved to your downloads.');
  } catch (e) {
    if ((e as Error).name !== 'AbortError') say('The picture could not be made. Try again.');
  }
}

// ---------- links ----------

function writeLink() {
  const s = state;
  if (!s?.reading) return;
  const f = (p: LngLat) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`;
  const q = new URLSearchParams({ at: f(s.data.center), speaker: f(s.street.lngLat(s.reading.speaker)), size: s.size, place: s.place });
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
  return { center, place: (q.get('place') ?? 'your street').slice(0, 80), speaker: point('speaker'), home: point('home'), size: size && size in SPEAKERS ? (size as SpeakerSize) : undefined };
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
      ($('q') as HTMLInputElement).blur();
      void open(f.at, [f.title, f.detail.split(', ')[0]].filter(Boolean).join(', '));
    });
    results.append(b);
  }
  results.hidden = false;
}
const demos = () => showResults(DEMOS.map((d) => ({ title: d.name, detail: '', at: d.center })), 'Or try one of these');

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
document.addEventListener('pointerdown', (e) => { if (!(e.target as Element).closest('.sign')) results.hidden = true; });
$('locate').addEventListener('click', () => {
  if (!navigator.geolocation) return say('This browser cannot share your location. Search for your street instead.');
  say('Finding you…');
  navigator.geolocation.getCurrentPosition(
    (p) => { $('toast').hidden = true; void open([p.coords.longitude, p.coords.latitude], 'My street'); },
    () => say('Your location is off. Search for your street instead.'),
    { timeout: 10_000, maximumAge: 60_000 },
  );
});

document.querySelectorAll<HTMLElement>('[data-size]').forEach((b) => b.addEventListener('click', () => {
  if (!state) return;
  state.size = b.dataset['size'] as SpeakerSize;
  lit.fill(0);
  if (still.matches) paint(Infinity);
  refresh();
  writeLink();
}));
document.querySelectorAll<HTMLElement>('[data-ear]').forEach((b) => b.addEventListener('click', () => {
  if (!state) return;
  state.ear = b.dataset['ear'] as Ear;
  refresh();
}));
$('listen').addEventListener('click', async () => {
  if (state?.home == null || !state.reading) return;
  if (sound.playing) sound.stop();
  else await sound.play(state.ear, heard()).catch(() => say('Sound is blocked. Check that this tab is not muted.'));
  listenLabel();
});
$('kinder').addEventListener('click', () => void findKinder());
$('home-close').addEventListener('click', () => { closeHome(); writeLink(); });
$('song').addEventListener('click', () => $('song-file').click());
$<HTMLInputElement>('song-file').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    await sound.useSong(file);
    listenLabel();
    say(state?.home == null ? 'Song ready. Press a building to hear it from inside.' : 'Song ready. Press play.');
  } catch (err) {
    say((err as Error).message);
  }
});
const truth = $<HTMLDialogElement>('truth');
$('about').addEventListener('click', () => truth.showModal());
$('truth-close').addEventListener('click', () => truth.close());
truth.addEventListener('click', (e) => { if (e.target === truth) truth.close(); });

// drawing a missing building
let corners_: LngLat[] | null = null;
const sketch = () => {
  const pts = corners_ ?? [];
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
  corners_ = null;
  sketch();
  $('drawing').hidden = true;
  map.getCanvas().style.cursor = '';
}
$('draw').addEventListener('click', () => {
  corners_ = [];
  $('drawing').hidden = false;
  map.getCanvas().style.cursor = 'crosshair';
  map.easeTo({ pitch: 0, duration: still.matches ? 0 : 500 });
});
$('draw-cancel').addEventListener('click', stopDrawing);
$('draw-done').addEventListener('click', async () => {
  const s = state;
  if (!s || !corners_ || corners_.length < 3) return;
  const made: Building = { rings: [[...corners_, corners_[0]!]], height: 6 };
  const where = s.reading ? s.street.lngLat(s.reading.speaker) : s.data.center;
  stopDrawing();
  closeHome();
  build(s.data, s.place, s.size, [...s.added, made]);
  await place_(where);
});

speaker.on('dragstart', () => speakerEl.classList.add('moved'));
speaker.on('dragend', () => {
  const p = speaker.getLngLat();
  void moved([p.lng, p.lat]);
});
speakerEl.addEventListener('keydown', (e) => {
  const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key];
  if (!step || !state) return;
  e.preventDefault();
  e.stopPropagation();
  const p = speaker.getLngLat();
  void moved([p.lng + step[0]! / state.street.frame.kx, p.lat + step[1]! / state.street.frame.ky]);
});
async function moved(at: LngLat) {
  const s = state;
  if (!s) return;
  const home = s.home;
  s.before = s.suggestion = null;
  $('answer').hidden = true;
  await place_(at);
  if (home !== null && state === s && s.home === home) pickHome(home);
}
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || truth.open) return;
  if (corners_) stopDrawing();
  else if (!results.hidden) results.hidden = true;
  else if (state?.home != null) closeHome();
});

map.on('click', (e: MapMouseEvent) => {
  const s = state;
  if (!s) return;
  if (corners_) {
    corners_.push([e.lngLat.lng, e.lngLat.lat]);
    return sketch();
  }
  const hit = map.queryRenderedFeatures(e.point, { layers: ['homes'] })[0];
  const i = hit ? Number(hit.id) : s.street.buildingAt([e.lngLat.lng, e.lngLat.lat]);
  if (i !== null && Number.isInteger(i)) pickHome(i);
});
map.on('mousemove', (e) => {
  if (!corners_) map.getCanvas().style.cursor = map.queryRenderedFeatures(e.point, { layers: ['homes'] }).length ? 'pointer' : '';
});

map.on('error', (e) => console.warn('map:', e.error?.message));
let started = false;
function start() {
  if (started) return;
  started = true;
  const empty = homesGeoJson([]);
  map.addSource('waves', { type: 'canvas', canvas: shown.canvas, coordinates: corners(makeFrame(first)), animate: !still.matches });
  map.addSource('homes', { type: 'geojson', data: empty });
  map.addSource('sketch', { type: 'geojson', data: empty });
  map.addLayer({ id: 'waves', type: 'raster', source: 'waves', paint: { 'raster-fade-duration': 0, 'raster-opacity': 1 } }, map.getLayer('road-names') ? 'road-names' : undefined);
  map.addLayer({ id: 'homes', type: 'fill-extrusion', source: 'homes', paint: { 'fill-extrusion-color': homeColour, 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-vertical-gradient': true, 'fill-extrusion-opacity': 1 } }, map.getLayer('road-names') ? 'road-names' : undefined);
  map.addLayer({ id: 'sketch-fill', type: 'fill', source: 'sketch', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#ffb31f', 'fill-opacity': 0.5 } });
  map.addLayer({ id: 'sketch-dots', type: 'circle', source: 'sketch', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 6, 'circle-color': '#ffb31f', 'circle-stroke-color': '#1b1140', 'circle-stroke-width': 2 } });
  requestAnimationFrame(frame);
  void open(first, link?.place ?? DEMOS[0]!.name, link ?? undefined);
}
map.on('style.load', start);
// The credit folds behind its (i) button on small screens instead of covering the map.
if (innerWidth < 860) setTimeout(() => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'), 2500);

if (import.meta.env.DEV) Object.assign(window, { app: { map, get state() { return state; }, shown, sound } });
