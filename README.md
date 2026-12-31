# Bass Through My Street

**Pick a real street, see which buildings a party's bass may keep awake, and get a plan for two bass speakers that wakes fewer of them while the dance floor stays as loud on average.**

**Try it: https://bass-through-my-street-mocha.vercel.app** (headphones on, no sign-in)

![Two speakers turn, the bass field turns with them, and buildings behind go blue one by one. 64 awake becomes 28. The dance floor stays at 95.](docs/aim-the-bass.gif)

Built for HACKMAS, 30 and 31 December 2026.

## Try it in 30 seconds

1. Open the link and press **Drop the bass**. Buildings light up, and the app counts those that are awake.
2. Press **Save their sleep** and wait for the plan. Then switch between **Before** and **After**.
3. Press any building to hear the party from its bedroom.
4. Type your own street in **Find your street**. This works before or after step 1.

Or press **Watch the story**: the whole idea in about 40 seconds.

## The result, and what it is worth

On the four streets saved in the app, the DJ plan leaves **52 to 81% fewer** buildings awake and the wedding plan **40 to 60% fewer**, with the same average loudness on the dance floor. Other streets can gain less.

**These are results of a model.** The counts rest on assumed speakers and windows. Use it to compare spots, not as a sound meter or legal evidence.

## Who it is for

- **First: small DJ and sound-hire crews** who own two bass speakers and get the complaints. They can pick the spot and the direction before the party, and set the boxes so that the bass mostly cancels behind them. The back box needs a polarity switch (Ø) and a delay setting.
- **Then: the host or the wedding organiser.** They can send the crew a plan, as a picture and a link, instead of only saying "keep it down".
- **Then: the neighbour.** A link from the host opens in their bedroom. They hear roughly what is planned, and can object before the party instead of during it.

## Why not just turn it down?

Turning down works too. It is simpler, and you can do both. But to wake as few buildings that way, the bass must come down by 5.1 to 7.9 dB (last column below). That leaves the whole dance floor less than a third of the bass power. The plan costs the crew some work instead.

## What is known, and what is new here

Aiming bass is not my idea. A cardioid pair, two subwoofers with one reversed and delayed, is standard practice in live sound. [MAPP 3D](https://meyersound.com/product/mapp-3d/) does it in far more detail with measured speakers, the [Subwoofer Array Designer](https://www.merlijnvanveen.nl/en/calculators/28-subwoofer-array-designer) with ideal ones, and [NoizCalc](https://www.dbaudio.com/global/en/about-db/press-news/press-releases-and-articles/05042016-db-launches-noizcalc-the-far-field-immission-modelling-software-tool/) predicts how event noise reaches the area around. For a festival, use those.

New here is putting it in the hands of people without that training:

- **Your own street, in a browser.** Your graphics card solves the wave equation around the buildings in OpenStreetMap. Bass over the rooftops is added with a formula.
- **A few plain steps as the answer.** Spots and directions are compared at the same average loudness on the dance floor. If the floor has to lose some, the plan says how much.
- **A fairness rule.** No building that was under the line may go over it. If one that stays awake gets at least 1 dB louder, the plan says so.

More in [docs/judge-notes.md](docs/judge-notes.md): the physics in simple English, hard questions, all features and keys.

## Benchmark

Buildings awake, as the app estimates them: at least 60 dB of bass in the room, window open. "Before" is the same two boxes stacked together where the app first puts them.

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

With "Save their sleep" the dance-floor average stayed within 0.2 dB, and the speakers moved 3 to 18 metres. Code: [`src/bench.ts`](src/bench.ts).

**The size of the gain depends on how loud the speakers are taken to be.** With everything up to 6 dB louder or quieter, the Indiranagar DJ plan wakes 45 to 58% fewer. The weakest case on the four streets is the Dadar wedding at +6 dB, with 27% fewer. [The numbers](docs/judge-notes.md#if-the-speakers-are-louder-or-quieter-than-assumed).

## What is checked

- **The waves: yes, against theory.** The pair is 24.1 dB weaker behind than in front, and the formula says 24.4. [All checks](docs/judge-notes.md#is-the-wave-engine-right), two of which you can repeat in the app under **?**.
- **The code: yes.** Logic tests and most browser tests run on every push to main and on every pull request. The heaviest browser tests need a real graphics card, so they run with `npm run test:browser` on a computer that has one.
- **The count on a real street: not yet.** The app has a tool for it: **More**, then **Check it for real**. Results will go here, misses included.

## Limits

- Bass only, on a flat map. No voices, treble, wind, trees or slopes.
- Speaker strength (100, 112 and 124 dB of bass at 1 m) and window loss (10 dB open, 18 dB shut) are assumed, not yours.
- Most building heights are a guess, so counts for big speakers may be too high.
- A mapped building counts once, home or shop, however many people are in it. The 60 dB line is a choice, not a medical fact.
- "Same loudness" is an average. One spot on the dance floor can get louder or quieter.
- A house party has one speaker, so there is nothing to aim. The app only moves it and sets its volume.
- The app does not know which spots are private or in the way of traffic.
- A plan is not a permission. In India, outdoor loudspeakers must be off from 10 pm to 6 am, unless the state allows that night, and then only until midnight.

## Privacy

No account. Your song and the microphone never leave your device. The free map, search and weather services see your internet address and roughly where you look, and the search ones what you type. Details are under **?** in the app.

## Setup

You need Git and Node 22 (22.12 or newer) or Node 24. There are no keys to set.

```
git clone https://github.com/Rakshak-D/bass-through-my-street.git
cd bass-through-my-street
npm install
npm run dev
```

Open the address it prints, usually http://localhost:5173.

`npm test` runs the logic tests. For the browser tests, **stop `npm run dev` first** (Ctrl+C), or they will not start. Then:

```
npx playwright install chromium
npm run build
npm run test:browser
```

## AI tools used

The idea was picked from reports written by several AI assistants. During the event Claude Code wrote the code, design and text and ran reviews, under the author's direction.

## Credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), also the tiles saved in `public/tiles`, under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/). Tiles by OpenFreeMap on the OpenMapTiles schema. Search by Photon and Nominatim.
- Place names from [GeoNames](https://www.geonames.org), local time and temperature from [Open-Meteo](https://open-meteo.com), both [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- MapLibre GL JS, `@mapbox/vector-tile`, `pbf`, `earcut`, Vite, TypeScript, Vitest, Playwright.
- Modak and Anek Latin typefaces by Ek Type (SIL Open Font License).

Made by [Rakshak-D](https://github.com/Rakshak-D), solo. The code is under the [MIT licence](LICENSE).

Licences of every package, font and map source in the build: [public/licences.txt](public/licences.txt).
