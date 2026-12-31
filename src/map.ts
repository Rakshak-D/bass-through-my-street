import { LngLat as Spot, Map as StreetMap, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { LngLat } from './sim/geo';

setWorkerUrl(workerUrl);

/** As sharp as is worth paying for. */
export const SHARPEST = Math.min(devicePixelRatio, devicePixelRatio >= 2 ? 1.75 : 2);

/**
 * How far out and how close the camera may go. The map calls transformConstrain while it is still working out
 * the camera, and asking it for its limits in there makes it start over, without end. So they are kept here.
 */
const zooms = { min: 14.6, max: 19.6 };
/** Changes how close the camera may go. Always use this instead of the map's own setMaxZoom, or the two disagree. */
export function setClosest(map: StreetMap, zoom: number) {
  zooms.max = zoom;
  map.setMaxZoom(zoom);
}

/** MapLibre is only the camera and the fingers here. The city layer draws everything. */
export function createMap(center: LngLat, fence: (at: LngLat) => LngLat) {
  const dense = devicePixelRatio >= 2;
  const map = new StreetMap({
    container: 'map', center, zoom: 15.6, pitch: 40, bearing: -40, minZoom: zooms.min, maxZoom: zooms.max, maxPitch: 72,
    style: {
      version: 8, sources: {},
      sky: { 'sky-color': '#130b30', 'horizon-color': '#5a2878', 'fog-color': '#1b1140', 'sky-horizon-blend': 0.8, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.9 },
      // The night colour is CSS. Painting it here costs a phone ten milliseconds a frame.
      layers: [],
    },
    keyboard: false,
    // A hand is never perfectly still: a press that slips a little is still a press.
    clickTolerance: 7,
    // The drawn city is an island. The map stops at its edge instead of sailing off and springing back.
    // Setting this replaces the library's own limits, so the zoom ones are kept here as well.
    transformConstrain: (at, zoom) => ({ center: Spot.convert(fence([at.lng, at.lat])), zoom: Math.min(zooms.max, Math.max(zooms.min, zoom)) }),
    fadeDuration: 0,
    pixelRatio: SHARPEST,
    attributionControl: { compact: true, customAttribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://openmaptiles.org">OpenMapTiles</a> <a href="https://openfreemap.org">OpenFreeMap</a>' },
    canvasContextAttributes: { antialias: !dense, powerPreference: 'high-performance' },
  });
  map.dragPan.enable({ deceleration: 4600, maxSpeed: 1100 });
  return map;
}
