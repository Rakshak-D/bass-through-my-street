# Bass Through My Street

Drop a loudspeaker on your real street. Watch the bass bend round the buildings and into people's homes, hear it from any bedroom, then find a kinder spot for it.

**Try it: https://bass-through-my-street-mocha.vercel.app** (headphones on)

Built for HACKMAS, 30 and 31 December 2026, because the deadline is New Year's Eve and every street is about to get a speaker.

## What you can do

1. **Find your street** by name, by coordinates or by location. Four Indian streets are saved in the app, so it opens even when the map service is down.
2. **Drag the speaker** and pick its size. Each kick spreads through the lanes, and every building lights up when the bass reaches it.
3. **Press any building** to hear the beat from inside it, with the window open or shut. You can use your own song. It never leaves your device.
4. **Find a kinder spot.** The app looks for a place within 45 metres that is quieter for that home without keeping more neighbours awake.
5. **Share** a before and after picture, or the link.

If buildings are missing from the map, tap their corners to add them.

## How it works

- **Waves.** A WebGL2 shader solves the 2D wave equation on a 768 × 768 grid of 0.7 m cells (a 538 m square). Building footprints are the walls, slightly absorbing. The edges soak up sound so nothing bounces back.
- **Rooftops.** Real bass also climbs over houses. The app stretches a line over the roofs between speaker and listener and applies the screening formula from ISO 9613-2. Each building gets the louder of the two routes.
- **Kinder spot.** Sound travels the same both ways, so one backwards run from the protected home scores every nearby spot at once. The best twelve are then run forwards, and any that would keep more buildings awake are thrown out.
- **Listening.** The beat is synthesised in the browser with Web Audio, then filtered and turned down for the chosen home.

## Checks

On an RTX 3050 laptop in Chrome:

| Check | Expected | Got |
|---|---|---|
| Speed of sound across the open grid | 343 m/s | 342.5 m/s |
| Energy lost when distance doubles (2D) | 3.01 dB | 2.93 to 3.03 dB |
| Swapping speaker and listener, three real streets | 0 dB change | 0.04 dB or less |

`npm test` covers the map grid, walls, rooftop formula, loudness words and the fairness rule.

## What it does not know

It is for comparing spots. It is not a decibel meter or legal evidence.

- It covers bass only. Voices, wind, trees and slopes are left out.
- Speaker strength, window loss and many building heights are typical values.
- It is only as complete as OpenStreetMap is for your street.
- Loudness differences are compressed in your headphones for safety.

## Run it

Needs Node 22 or newer. There are no keys or accounts.

```
npm install
npm run dev
```

`npm run build` makes the static site. `npm run places` refreshes the saved streets.

## Credits

- Map data © OpenStreetMap contributors (ODbL), tiles by OpenFreeMap on the OpenMapTiles schema, search by Photon and Nominatim.
- MapLibre GL JS, `@mapbox/vector-tile`, `pbf`, Vite, TypeScript, Vitest.
- Modak and Anek Latin typefaces by Ek Type (SIL Open Font License).

## AI tools used

The idea was picked from reports written by several AI assistants. The code, design and text were written during the event with Claude Code, under the author's direction.
