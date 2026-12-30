import { Map as StreetMap, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { LngLat } from './sim/geo';

setWorkerUrl(workerUrl);

/** As sharp as is worth paying for. */
export const SHARPEST = Math.min(devicePixelRatio, devicePixelRatio >= 2 ? 1.75 : 2);

/** MapLibre is only the camera and the fingers here. The city layer draws everything. */
export function createMap(center: LngLat) {
  const dense = devicePixelRatio >= 2;
  return new StreetMap({
    container: 'map', center, zoom: 15.6, pitch: 40, bearing: -40, minZoom: 14.6, maxZoom: 19.6, maxPitch: 72,
    style: {
      version: 8, sources: {},
      sky: { 'sky-color': '#130b30', 'horizon-color': '#5a2878', 'fog-color': '#1b1140', 'sky-horizon-blend': 0.8, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.9 },
      // The night colour is CSS. Painting it here costs a phone ten milliseconds a frame.
      layers: [],
    },
    keyboard: false,
    fadeDuration: 0,
    pixelRatio: SHARPEST,
    attributionControl: { compact: true, customAttribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://openmaptiles.org">OpenMapTiles</a> <a href="https://openfreemap.org">OpenFreeMap</a>' },
    canvasContextAttributes: { antialias: !dense, powerPreference: 'high-performance' },
  });
}
