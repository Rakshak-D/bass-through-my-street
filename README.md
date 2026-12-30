# Bass Through My Street

Drop a loudspeaker on your real street. Watch the bass bend round the buildings and into people's homes, hear it from any bedroom, then find a kinder spot for it.

**Try it: https://bass-through-my-street-mocha.vercel.app** (headphones on)

Built for HACKMAS, 30 and 31 December 2026, because the deadline is New Year's Eve and every street is about to get a speaker.

![A wedding speaker stack waking a Bengaluru street](public/preview.jpg)

## What you can do

1. **Drive a loudspeaker through a real city.** Use the arrow keys or WASD, the thumb pad, or drag it. New streets load as you go. Q and E turn the view.
2. **Watch the street wake up.** Bass rolls down the lanes. Buildings jump as it lands, windows light up, and sleeping Zs turn into very awake faces.
3. **Go inside any home.** Press a building to see and hear its bedroom. Tap the window to shut it.
4. **Let them sleep.** The app tries spots within 45 metres in front of you, and keeps one that is quieter for that home without keeping more neighbours awake.
5. **Play your own song.** MP3, M4A, WAV and more, by button or drag and drop. It never leaves your device. Or pick Baraat, Club or Garba.
6. **Share** a before and after picture, or the link.

Search any street in the world, or use your location. If buildings are missing from the map, tap their corners to add them. Four Indian streets are saved in the app, so it opens even when the map service is down.

| Key | Does |
|---|---|
| Arrows or WASD | Move the speaker |
| Q, E | Turn the view |
| 1, 2, 3 | House speaker, DJ box, wedding stack |
| Space | Play or stop |
| K | Let them sleep |
| O | Open or shut the window |
| Esc | Leave the home |

## How it works

- **Waves.** A WebGL2 shader solves the 2D wave equation on a 768 × 768 grid of 0.7 m cells (a 538 m square). Building footprints are the walls, slightly absorbing. The edges soak up sound so nothing bounces back.
- **Rooftops.** Real bass also climbs over houses. The app stretches a line over the roofs between speaker and listener and applies the screening formula from ISO 9613-2. Each building gets the louder of the two routes.
- **Kinder spot.** Sound travels the same both ways, so one backwards run from the protected home scores every nearby spot at once. The best few (up to twelve) are then run forwards, and any that would keep more buildings awake are thrown out.
- **The city.** One custom WebGL layer draws the whole neighbourhood in seven draw calls and shares its graphics context with the wave solver, so nothing is copied. Every building reads its own loudness and arrival time from a small texture, which is how it knows when to jump. MapLibre only handles the camera and gestures.
- **Moving.** A fast computer runs the full waves again and again while the speaker rolls. A slow phone shows a quick guess, then the full waves when it stops.
- **Listening.** The beat is synthesised in the browser with Web Audio, then filtered and turned down for the chosen home.

## Checks

On an RTX 3050 laptop in Chrome:

| Check | Expected | Got |
|---|---|---|
| Speed of sound across the open grid | 343 m/s | 342.5 m/s |
| Energy lost when distance doubles (2D) | 3.01 dB | 2.93 to 3.03 dB |
| Swapping speaker and listener, three real streets | 0 dB change | 0.04 dB or less |

Dragging a finger on a simulated slow phone (Chrome, processor slowed six times, 412 × 860), first version against this one:

| Gesture | Before | Now |
|---|---|---|
| Moving the map | 13 fps | 44 fps |
| Moving the speaker | 12 fps | 55 fps |

`npm test` covers the map grid, real map tiles, the city mesh, walls, rooftop formula, loudness words and the fairness rule.

## What it does not know

It is for comparing spots. It is not a decibel meter or legal evidence.

- It covers bass only. Voices, wind, trees and slopes are left out.
- Speaker strength, window loss and many building heights are typical values.
- It is only as complete as OpenStreetMap is for your street.
- Each face stands for a loud building, not a real person. Cars, street lamps, water tanks and window lights are decoration.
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
- MapLibre GL JS, `@mapbox/vector-tile`, `pbf`, `earcut`, Vite, TypeScript, Vitest.
- Modak and Anek Latin typefaces by Ek Type (SIL Open Font License).

## AI tools used

The idea was picked from reports written by several AI assistants. The code, design and text were written during the event with Claude Code, under the author's direction.
