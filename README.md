# Bass Through My Street

Drop a loudspeaker on your real street. Press play and watch the bass roll down the road, bend round the buildings and wake people up. Hear it from any bedroom, then find a kinder spot for it.

**Try it: https://bass-through-my-street-mocha.vercel.app** (headphones on)

Built for HACKMAS, 30 and 31 December 2026, because the deadline is New Year's Eve and every street is about to get a speaker.

![Bass rolling down a real Bengaluru street and waking the homes along it](public/preview.jpg)

## What you can do

1. **Press play.** You start in the middle of a sleeping road, facing the speaker. The first beat rolls past you, then the camera lifts to show how far it goes. Pause, and everyone goes back to sleep.
2. **Drive a loudspeaker through a real city.** Use the arrow keys or WASD, the thumb pad, or drag it. New streets load as you go. Q and E turn the view.
3. **Watch the street wake up.** Bass rolls down the lanes. Buildings jump as it lands, windows light up, and sleeping Zs turn into very awake faces.
4. **Go inside any home.** Press a building to see and hear its bedroom. Near and far sound different: near ones shake and rattle, far ones are a dull thud under the ceiling fan. Tap the window to shut it. Go up on their roof and watch the waves come at you.
5. **Pull the bass down.** The fader's track is a picture of the crowd: wider means more people awake. The sleeping face marks the loudest setting that lets them sleep.
6. **Let them sleep.** The app tries spots within 45 metres while you watch, and picks the one that costs the party the least bass. Then it turns the music down just enough that they can sleep **and no home that was asleep before is awake now**. Every home is checked, not only the total.
7. **Ask whose sleep matters.** Type your grandmother's street, or use your location, and you are in that bed.
8. **Start from a real wedding hall.** The search box lists halls mapped around you and stands a wedding stack at the one you pick.
9. **Play your own song.** Press Add MP3 or drop a file on the page. Anything your browser can play will work. It never leaves your device. Or pick Baraat, Club or Garba.
10. **Share a dare.** You get a picture and a link that asks a friend to wake fewer homes than you did with the same speaker.

The clock and temperature are the real ones on that street. In India it also reminds you when the 10 pm rule starts.

Search as you type: 30,000 places are built in, so suggestions appear at once, with typos and old city names forgiven. Shops, halls and roads on the map in front of you are searched too, and other streets come live from Photon and OpenStreetMap. Or use your location. If buildings are missing from the map, tap their corners to add them. Four Indian streets are saved in the app, so it opens even when the map service is down.

| Key | Does |
|---|---|
| Arrows or WASD | Move the speaker |
| Q, E | Turn the view |
| 1, 2, 3 | House speaker, DJ box, wedding stack |
| Space | Speaker on or off |
| - and = | Less or more bass |
| K | Let them sleep |
| O | Open or shut the window |
| V | Up on their roof, and back down |
| Esc | Leave the home |

## How it works

- **Waves.** A WebGL2 shader solves the 2D wave equation on a 768 × 768 grid of 0.7 m cells (a 538 m square). Building footprints are the walls, slightly absorbing. The edges soak up sound so nothing bounces back.
- **Rooftops.** Real bass also climbs over houses. The app stretches a line over the roofs between speaker and listener and applies the screening formula from ISO 9613-2. The two routes are added together, as the standard does for separate paths.
- **Kinder spot.** Sound travels the same both ways, so one backwards run from the protected home scores every nearby spot at once. A quick estimate ranks them by how far the bass would have to come down before nobody is worse off. The best few are then run forwards. Any that make the loudest bedroom more than 3 dB louder are thrown out, and the rest are compared home by home with how things were before.
- **The city.** One custom WebGL layer draws the whole neighbourhood and shares its graphics context with the wave solver, so nothing is copied. Every building reads its own loudness and arrival time from a small texture, which is how it knows when to jump. Balconies, shutters and roof slabs are drawn by the shader, so they cost no extra geometry. MapLibre only handles the camera and gestures.
- **Traffic.** Cars, autos, buses and scooters are small 3D models drawn in batches. They follow the real road network, keep to the correct side for the country, turn at real junctions and swerve round your speaker. Parked cars sound their alarms when the bass is strong enough.
- **Driving.** The speaker holds the road like a car, using the real road lines. Pushed against houses, it looks 35 metres around for a way through.
- **Moving.** A fast computer runs the full waves again and again while the speaker rolls. A slow phone shows a quick guess, then the full waves when it stops.
- **No freezing.** Fetching a street, building it, solving the waves and searching places all happen in web workers. Moving the speaker calls off any run it has made pointless, recent answers are kept, and the next street is laid out before you press the button.
- **Standing waves up.** From a roof, the live pressure on the graphics card lifts a 260 × 260 grid (170 × 170 on phones), drawn between two steps of the simulation so it glides. Nothing is read back to the processor.
- **Listening.** The beat is synthesised in the browser with Web Audio. For each home the app works out, in four frequency bands, how much the detour round buildings, the air and the window glass take away, then adds street echo, a rattling pane for the loudest rooms, and which side the speaker is on.

## Checks

On an RTX 3050 laptop in Chrome:

| Check | Expected | Got |
|---|---|---|
| Speed of sound across the open grid | 343 m/s | 342.5 m/s |
| Energy lost when distance doubles (2D) | 3.01 dB | 2.93 to 3.03 dB |
| Swapping speaker and listener, three real streets | 0 dB change | 0.04 dB or less |

The first two you can repeat yourself: open **?** in the app and press **Test the wave engine on this device**.

A source right against a wall reads about 2.2 dB low, so the backwards search corrects for it.

One full wave run (Indiranagar, two rounds of three each, on slow built-in Intel UHD graphics): 1.2 to 1.7 s before, 0.6 to 0.8 s now, with the same answer to within 0.00001 dB.

Dragging a finger on a simulated slow phone (Chrome, processor slowed six times, 412 × 860), first version against this one:

| Gesture | Before | Now |
|---|---|---|
| Moving the map | 13 fps | 44 fps |
| Moving the speaker | 12 fps | 55 fps |

Those were measured before the 3D traffic and detailed houses went in. Tested side by side afterwards (processor slowed four times), the busier city drew 158 frames in three seconds against 163 for the version before it.

Dropping the speaker in a new part of town (processor slowed five times, 1200 × 760, two runs each):

| | Before | Now |
|---|---|---|
| Longest freeze | 2.1 and 3.5 s | 0.15 and 0.24 s |
| Until the exact answer | 4.3 and 6.0 s | 1.5 and 1.9 s |

`npm test` covers search, the map grid, real map tiles, the city mesh, walls, rooftop formula, loudness words, steering along every road on the first map, and the fairness rule.

## What it does not know

It is for comparing spots. It is not a decibel meter or legal evidence.

- It covers bass only. Voices, wind, trees and slopes are left out.
- Speaker strength, window loss and many building heights are typical values.
- It is only as complete as OpenStreetMap is for your street.
- A home counts as awake at 60 dB of bass in the room. That limit is a choice, not a medical fact: people differ.
- Every building counts as one home. Each face stands for a loud one, not a real person. Cars, street lamps, water tanks and window lights are decoration.
- The awake count assumes every window is open.
- Waves are drawn brighter far from the speaker than they really are, so you can follow them. Home colours and counts are not boosted.
- Trust the inner 480 metres most. Close to the edge of the square the waves read low.
- In your headphones, differences between homes are kept true. Only the loudest moments are held back.

## Run it

Needs Node 22 or newer. There are no keys or accounts.

```
npm install
npm run dev
```

`npm run build` makes the static site. `npm run places` refreshes the saved streets. `scripts/make-places.mjs` rebuilds the search list from GeoNames files.

## Credits

- Map data © OpenStreetMap contributors (ODbL), tiles by OpenFreeMap on the OpenMapTiles schema, search by Photon and Nominatim.
- Place names from GeoNames (CC BY 4.0). Local time and temperature from Open-Meteo (CC BY 4.0).
- MapLibre GL JS, `@mapbox/vector-tile`, `pbf`, `earcut`, Vite, TypeScript, Vitest.
- Modak and Anek Latin typefaces by Ek Type (SIL Open Font License).

## Licence

The code is under the [MIT licence](LICENSE).

## AI tools used

The idea was picked from reports written by several AI assistants. The code, design and text were written during the event with Claude Code, under the author's direction.
