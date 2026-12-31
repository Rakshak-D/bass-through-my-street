# Bass Through My Street

**Same party. Same loudness on the dance floor. Bass aimed away from the bedrooms.**

**Try it: https://bass-through-my-street-mocha.vercel.app** (headphones on, no sign-in)

Video: _coming before the deadline_

![Two speakers turn, the bass field turns with them, and buildings behind go blue one by one. 64 awake becomes 30. The dance floor stays at 95.](docs/aim-the-bass.gif)

Built for HACKMAS, 30 and 31 December 2026. The deadline is New Year's Eve, when every street is about to get a speaker.

## Why it matters

Bass goes through walls and round corners, so one party can keep a whole street awake. The usual answer is "turn it down", and nobody at the party wants that. Sound crews have a better one: stand two subwoofers so that the bass mostly cancels behind them. But the software for it is made for engineers and big events. This is for the person with two hired speakers and a neighbour.

## How it works

1. Pick any street. Its real buildings come from OpenStreetMap.
2. Your graphics card solves the wave equation around those buildings, and rooftops are added with a formula from ISO 9613-2:1996.
3. Every mapped building, home or shop, counts as awake when bass in the room reaches 60 dB with the window open.
4. **Save their sleep** tries spots and directions for the speakers, always with the same average loudness on the dance floor.
5. You get plain steps, a before and after you can hear, and a party plan to send.

## What is different

- **Your street, not an empty field.** The bass is worked out around the real buildings, in the browser, with nothing to install.
- **The party is protected too.** A plan only gets credit at the same average loudness on the dance floor. If the floor gives something up, the app says how much.
- **Nobody new is woken.** Every building is checked, not only the total: none that was under the line may go over it. A few that were already over it can get louder, and then the plan says how many and by how much. Some quiet ones can get more bass too, but stay under the line.
- **You can hear it from their bed.** Go into any building, or send the neighbour a link that opens in their bedroom.

It stands on the work of others. Cancelling bass with a delayed, reversed subwoofer is standard practice in live sound. [MAPP 3D](https://meyersound.com/product/mapp-3d/) (Meyer Sound) plans such arrays in far more detail with measured speakers, and Merlijn van Veen's [Subwoofer Array Designer](https://www.merlijnvanveen.nl/en/calculators/28-subwoofer-array-designer) does it with ideal ones. [NoizCalc](https://www.dbaudio.com/global/en/about-db/press-news/press-releases-and-articles/05042016-db-launches-noizcalc-the-far-field-immission-modelling-software-tool/) (d&b audiotechnik, with SoundPLAN) predicts how event noise reaches the area around. If you run a festival, use those.

## Benchmark

All four streets saved in the app, two sizes, speakers standing where the app first puts them. "Before" is the same two boxes stacked together. Same drive limit, same average loudness on the dance floor.

| Street | Size | Before | Only turned on the spot | Save their sleep | Turning down instead would cost |
|---|---|---|---|---|---|
| Indiranagar, Bengaluru (656 buildings) | DJ | 64 | 41 (−36%) | **28 (−56%)** | 5.4 dB |
| | Wedding | 240 | 150 (−37%), floor −0.7 dB | **122 (−49%)** | 5.4 dB |
| Dadar, Mumbai (240) | DJ | 48 | 34 (−29%) | **23 (−52%)** | 6.1 dB |
| | Wedding | 154 | 113 (−27%), floor −0.9 dB | **93 (−40%)** | 6.3 dB |
| Karol Bagh, Delhi (381) | DJ | 45 | 30 (−33%) | **20 (−56%)** | 5.1 dB |
| | Wedding | 169 | 93 (−45%), floor −1.3 dB | **74 (−56%)** | 6.9 dB |
| Shivamogga (129) | DJ | 21 | 9 (−57%), floor −0.7 dB | **4 (−81%)** | 6.4 dB |
| | Wedding | 111 | 48 (−57%), floor −1.8 dB | **44 (−60%)** | 7.9 dB |

Buildings awake, as the app estimates them. In every "Save their sleep" result the average over every 0.7 m square of the dance floor stayed within 0.2 dB, and the speakers moved 3 to 18 metres. The last column is how far the bass would have to come down, with nothing moved, to wake as few. The code is in [`src/bench.ts`](src/bench.ts).

The counts depend on how loud the speakers are taken to be. The same Indiranagar DJ plan, with everything louder or quieter by the same amount:

| Louder or quieter than assumed | Before | Save their sleep |
|---|---|---|
| −6 dB | 28 | 13 (−54%) |
| −3 dB | 37 | 19 (−49%) |
| as assumed | 64 | 28 (−56%) |
| +3 dB | 85 | 46 (−46%) |
| +6 dB | 116 | 63 (−46%) |

In steps of 1 dB it stays between 45 and 58% fewer. On the other streets it can be less: the weakest case is the Dadar wedding at +6 dB, with 27% fewer.

A house party has one speaker, so there is nothing to aim. There the app only moves it and turns it down.

## Is the wave engine right?

These checks are about the waves only. They do not prove the count of buildings: that needs a check on a real street.

| Check | Expected | Got |
|---|---|---|
| Speed of sound across the open grid | 343 m/s | 341.4 m/s |
| Energy lost when distance doubles (2D) | 3.01 dB | 3.01 dB |
| Swapping speaker and listener, four real streets | 0 dB change | less than 0.1 dB |
| The pair in the open, 70 m ahead against 70 m behind | 24.4 dB (formula) | 24.1 dB |

Measured on a laptop's built-in Intel UHD graphics. The first two you can repeat: open **?** in the app and press **Test the wave engine on this device**.

- `npm test`: the logic tests. They cover map tiles (each real building counts once, even when a tile edge cuts it), rooftops, the fairness rule, equal dance-floor loudness, links and steps.
- `npm run test:browser`: the real solver in a real browser (cancelling behind, left and right alike, turning, standing next to a wall, overlapping beats, half-precision phones), then the whole journey with every map service blocked.
- Both run on every push to main and on every pull request.

**Checked on a real street: not yet.** The app has the tool for it: **More**, then **Check it for real**. It plays a steady 63 Hz tone, listens through a phone and compares places with each other. Results will be added here with the misses included.

## Limits

It is for comparing spots. It is not a decibel meter or legal evidence.

- Bass only. Voices, wind, trees and slopes are left out.
- The waves are solved flat (2D). Rooftops are a formula, not a wave.
- Speaker strength (100, 112 and 124 dB of bass at 1 m), window loss (10 dB open, 18 dB shut) and how well two boxes match are assumed values, not yours.
- Most building heights are a guess. When the map has none, a building counts as about 5 m tall, so counts for big speakers may be too high.
- It is only as complete as OpenStreetMap is for your street. You can draw a missing building.
- 60 dB of bass in the room with the window open counts as awake. That is a choice, not a medical fact.
- Each mapped building counts once, home or shop, however many people are in it.
- The listening preview turns the whole song down. In real life, aiming the subwoofers lowers only the bass.
- Close to the edge of the 538 m square the waves read low.
- Waves are drawn brighter far away than they really are. Building colours and counts are not.

More in [docs/judge-notes.md](docs/judge-notes.md): the physics in simple English, and why a bass number is not the dB(A) in noise law.

## Everything else in it

- **Watch the story**: 45 seconds of New Year's Eve on a saved street, run live by the same engine.
- Drive the speaker with the arrow keys or WASD, a thumb pad, or by dragging. New streets load as you go. Drag the dance floor too.
- Play your own song, or pick Baraat, Club or Garba. Your song and the microphone never leave your device.
- Search as you type over 30,000 built-in places, wedding halls near you, or your location. Streets and landmarks come from Photon. It gets what you type as soon as you pause after four letters or more, and the place on the map to within about 11 km. **?** in the app says what each service gets.
- Dare a friend to wake fewer buildings with the same speakers.
- The street's real clock and temperature. On Indian streets it also shows the 10 pm rule for outdoor speakers.
- Four Indian streets are saved in the app, so it opens even when the map service is down.

| Key | Does |
|---|---|
| Arrows or WASD | Move the speaker |
| Q, E | Turn the view |
| 1, 2, 3 | House speaker, DJ speakers, wedding stack |
| Space | Speaker on or off |
| - and = | Less or more bass |
| K | Save their sleep |
| O | Open or shut the window |
| V | Up on their roof, and back down |
| Esc | Leave |

## Setup

Needs Node 22 or newer. There are no keys, accounts or servers.

```
npm install
npm run dev
```

`npm run build` makes the static site. For the browser tests, run `npx playwright install chromium` once, then `npm run build` and `npm run test:browser`. `npm run places` refreshes the saved streets, and `scripts/make-places.mjs` rebuilds the search list from GeoNames files.

## AI tools used

The idea was picked from reports written by several AI assistants. The code, design and text were written during the event with Claude Code, under the author's direction.

## Credits

- Map data © OpenStreetMap contributors (ODbL), tiles by OpenFreeMap on the OpenMapTiles schema, search by Photon and Nominatim.
- Place names from GeoNames (CC BY 4.0). Local time and temperature from Open-Meteo (CC BY 4.0).
- MapLibre GL JS, `@mapbox/vector-tile`, `pbf`, `earcut`, Vite, TypeScript, Vitest, Playwright.
- Modak and Anek Latin typefaces by Ek Type (SIL Open Font License).

## Team

[Rakshak-D](https://github.com/Rakshak-D), solo.

The code is under the [MIT licence](LICENSE).
