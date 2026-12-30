import { Map as StreetMap, setWorkerUrl, type StyleSpecification, type ExpressionSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { LngLat } from './sim/geo';
import type { Building } from './sim/raster';

setWorkerUrl(workerUrl);

/** In-room dB to colour. Lightness only ever rises, so it reads without hue. */
export const HEAT: [number, string][] = [
  [34, '#3d3078'], [48, '#6a3fa3'], [58, '#a8348f'], [66, '#e83a74'], [75, '#ff7d33'], [86, '#ffbe3d'], [100, '#fff0bd'],
];
export const heat = (db: number) => {
  if (db <= HEAT[0]![0]) return HEAT[0]![1];
  for (let i = 1; i < HEAT.length; i++) {
    const [b, cb] = HEAT[i]!;
    if (db > b) continue;
    const [a, ca] = HEAT[i - 1]!;
    const t = (db - a) / (b - a);
    const part = (hex: string, k: number) => parseInt(hex.slice(1 + k * 2, 3 + k * 2), 16);
    return `rgb(${[0, 1, 2].map((k) => Math.round(part(ca, k) + (part(cb, k) - part(ca, k)) * t)).join()})`;
  }
  return HEAT.at(-1)![1];
};

const byWidth = (z15: number, z18: number): ExpressionSpecification =>
  ['interpolate', ['exponential', 1.6], ['zoom'], 14, z15 * 0.6, 15, z15, 18, z18];

const style: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: { osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
  sky: { 'sky-color': '#130b30', 'horizon-color': '#4b2470', 'fog-color': '#231550', 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.55 },
  light: { anchor: 'viewport', color: '#ffffff', intensity: 0.32, position: [1.3, 210, 35] },
  layers: [
    { id: 'night', type: 'background', paint: { 'background-color': '#1f1449' } },
    { id: 'green', type: 'fill', source: 'osm', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['grass', 'wood']]], paint: { 'fill-color': '#1c2354' } },
    { id: 'park', type: 'fill', source: 'osm', 'source-layer': 'park', paint: { 'fill-color': '#1b2656' } },
    { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', paint: { 'fill-color': '#142f6b' } },
    { id: 'flat-homes', type: 'fill', source: 'osm', 'source-layer': 'building', minzoom: 13.5, paint: { 'fill-color': '#2b1d5c' } },
    { id: 'lanes', type: 'line', source: 'osm', 'source-layer': 'transportation', filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'path', 'track']]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#2e2063', 'line-width': byWidth(2, 16) } },
    { id: 'roads', type: 'line', source: 'osm', 'source-layer': 'transportation', filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary']]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#3a2872', 'line-width': byWidth(5, 30) } },
    { id: 'rail', type: 'line', source: 'osm', 'source-layer': 'transportation', filter: ['==', ['get', 'class'], 'rail'], paint: { 'line-color': '#4a3a80', 'line-width': 1.5, 'line-dasharray': [4, 3] } },
    { id: 'road-names', type: 'symbol', source: 'osm', 'source-layer': 'transportation_name', minzoom: 15, layout: { 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-letter-spacing': 0.02, 'symbol-spacing': 420 }, paint: { 'text-color': '#c3b5f2', 'text-halo-color': '#1f1449', 'text-halo-width': 1.4 } },
  ],
};

export function createMap(center: LngLat) {
  return new StreetMap({
    container: 'map', style, center, zoom: 16.2, pitch: 50, bearing: -22, minZoom: 13, maxZoom: 19, maxPitch: 68,
    attributionControl: { compact: true, customAttribution: '© <a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
    canvasContextAttributes: { antialias: true },
  });
}

export const homesGeoJson = (buildings: Building[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: buildings.map((b, id) => ({
    type: 'Feature', id, properties: { height: b.height }, geometry: { type: 'Polygon', coordinates: b.rings },
  })),
});

const loud: ExpressionSpecification = ['number', ['feature-state', 'db'], 0];
export const homeColour = ['interpolate', ['linear'], loud, ...HEAT.flat()] as unknown as ExpressionSpecification;
