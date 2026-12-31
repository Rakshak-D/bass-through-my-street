# Notes for judges

Short answers, in simple English. The results, the limits and the setup are in the [README](../README.md).

## Hard questions

**Who can stand speakers in the middle of a road?** The app does not know who owns a spot or where cars must pass. It only keeps speakers out of buildings. Drag the speaker to where it can really stand. **Save their sleep** then looks for spots around the dance floor, so read its first step with the same care.

**What if the crew treats the wrong box?** If the front box is reversed and delayed instead of the back one, the quiet side points at the dancers. If a system has no delay setting, the aiming step cannot be used: the app has not worked out that case.

**Is this a tool for illegal parties?** It should not be. On Indian streets the clock line gives the 10 pm rule in the evening and at night, and the plan picture repeats it. A plan is not a permission.

**Why one number and not a range?** The count hangs on assumed speakers and windows, so [a table below](#if-the-speakers-are-louder-or-quieter-than-assumed) shows how the result moves when they are up to 6 dB off. "Before" and "after" always use the same assumptions.

## What is being solved

Sound is air pressure moving. The wave equation says how pressure at one point pushes on the points next to it. The app cuts the street into 768 × 768 squares, each 0.7 m wide. For every small step in time it works out the new pressure in each square from its four neighbours and from its own last two values. Buildings are walls that send almost everything back. The edge of the map soaks sound up.

One kick is played. For each building the app adds up the energy that reaches its walls, and notes when it arrived.

This is flat, so it cannot know about roofs. Bass also climbs over houses, so a second route is worked out with the screening formula in ISO 9613-2:1996. That formula starts at the 63 Hz band (about 45 to 90 Hz), so deeper bass is outside it, and a newer edition came out in 2024. The two routes are added as energy. If the speaker is in plain sight, they are the same route and count once.

## Why aiming works

Two subwoofers stand 1.4 m apart, one behind the other. The back one is turned upside down (reversed polarity) and plays 1.4 / 343 = 4.1 milliseconds late.

- **Behind them:** the front box's sound takes 4.1 ms to reach the back box, so it passes just as the back box plays the same beat upside down. They mostly cancel.
- **In front:** the back box's sound is 4.1 ms late and has 4.1 ms further to go. That is 8.2 ms, about half of one 63 Hz wave. Half a wave late and upside down is nearly in step again. They add up.

In the app the pair is about 24 dB weaker behind than in front, in the open, 70 m away. The back box is taken to be 1 dB weaker than the front one, because no two boxes match. Walls send some of the sound back, so on a real street the gain is smaller. That is why the app runs the waves instead of trusting the formula.

The pair is a little weaker in front than the same two boxes stacked together, by about 1.6 dB. The app gives that back with extra drive, 4 dB at most, so the dance floor is just as loud on average. At any one spot the bass can still be louder or quieter than before. Aiming never gets credit for being quieter overall.

## The backward search

Bass travels the same both ways. If you swap the speaker and the listener, the loudness between them does not change (we measure less than 0.1 dB). So for one bedroom, a single run that starts **from that bedroom** scores every spot where the speaker could stand.

That run knows loudness but not timing, and a pair depends on timing. So it only makes the shortlist. The real answer comes from forward runs of the actual pair, first in eight directions and then finer around the best one.

For the whole street there is no single bedroom to start from, so a quick estimate makes the shortlist, and forward runs decide.

## Why 60 dB

The app calls a building awake when bass in the room passes 60 dB with the window open. This is a choice, not a medical fact. People differ, and so do songs. What matters more is that before and after use the same line. If you move the line, or if the speakers are louder than assumed, the counts and the size of the gain change.

## If the speakers are louder or quieter than assumed

The Indiranagar DJ plan again, with everything louder or quieter by the same amount. The numbers are buildings awake.

| Louder or quieter than assumed | Before | Save their sleep |
|---|---|---|
| −6 dB | 28 | 13 (−54%) |
| −3 dB | 37 | 19 (−49%) |
| as assumed | 64 | 28 (−56%) |
| +3 dB | 85 | 46 (−46%) |
| +6 dB | 116 | 63 (−46%) |

In steps of 1 dB it stays between 45 and 58% fewer. On the other streets it can be less: the weakest case is the Dadar wedding at +6 dB, with 27% fewer.

## Why this is not the dB(A) in noise law

Noise limits, such as India's 45 dB(A) at night in residential areas, use A-weighting. That copies how our ears hear quiet sounds, and it takes about 26 dB off a 63 Hz tone. So 60 dB of bass here is roughly 34 dB(A), if nothing else is playing. A dB(A) meter can show a low number while a bedroom window is humming. And from 10 pm to 6 am an outdoor loudspeaker breaks the rule whatever the meter says, unless the state has allowed that night, and then only until midnight. The law also averages over time. This app looks at one kick.

So never compare a number from the app with a legal limit.

## Who can get more bass

A plan may not push a building over the line that was under it. Every building is checked for that, not only the total. A few that were already over the line can get louder. If one gains at least 1 dB, the plan says how many and by how much. Some quiet buildings can get more bass too, but they stay under the line. A plan made for one bedroom can cost the party some loudness, and the card says how much.

## Is the wave engine right?

These checks are about the waves only. They do not prove the count of buildings.

| Check | Expected | Got |
|---|---|---|
| Speed of sound across the open grid | 343 m/s | 341.4 m/s |
| Energy lost when distance doubles (2D) | 3.01 dB | 3.01 dB |
| Swapping speaker and listener, four real streets | 0 dB change | less than 0.1 dB |
| The pair in the open, 70 m ahead against 70 m behind | 24.4 dB (formula) | 24.1 dB |

Measured on a laptop's built-in Intel UHD graphics. The first two you can repeat: open **?** in the app and press **Test the wave engine on this device**.

- `npm test`: the logic. Map tiles (each real building counts once, even when a tile edge cuts it), rooftops, the fairness rule, equal dance-floor loudness, search, links and steps.
- `npm run test:browser`: the real solver in a real browser (cancelling behind, left and right alike, turning, standing next to a wall, overlapping beats, half-precision phones), then the page itself, from the first press to the saved plan.

## What we do not model

- Voices, treble, wind, temperature layers, trees, hills, parked cars.
- Real speakers. Each box plays equally in every direction by itself, and its strength is assumed: 100, 112 or 124 dB of bass at 1 m.
- How each wall, window and room really behaves. One assumed window is used for all: 10 dB when open, 18 dB when shut.
- Low rumble travelling through the ground or the building.
- Anything OpenStreetMap does not know. Most building heights are guessed: when the map has none, a building counts as about 5 m tall.
- People. A mapped building counts once, home or shop, if it holds one person or fifty.
- The edge. Close to the edge of the 538 m square the waves read low.

Two things you see or hear are not to scale. Waves are drawn brighter far away than they really are, but building colours and counts are not. And the listening preview turns the whole song down, while aiming real subwoofers lowers only the bass.

## Has it been checked outdoors?

Not yet. The wave engine has been checked against theory. The street estimate has not been checked against a street. "Check it for real" in the app is there to do it with one phone: a steady 63 Hz tone, differences between places only, and nothing kept that is less than 10 dB above the background. One steady tone has loud and quiet patches a few steps apart, so expect scatter.

## Everything else in the app

- **Watch the story**: New Year's Eve on a saved street in about 40 seconds, run live by the same engine.
- Drive the speaker with the keys, a thumb pad, or by dragging. New streets load as you go. The dance floor can be dragged too.
- Play your own song, or pick Baraat, Club or Garba.
- Search about 30,000 built-in places, streets and landmarks online, wedding halls near you, or your location.
- Draw a building that the map is missing.
- Dare a friend to wake fewer buildings with the same speakers.
- The street's real clock and temperature. On Indian streets it also shows the 10 pm rule for outdoor speakers.
- Four Indian streets are saved with the app, so they open even when the map service is down.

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

`npm run places` refreshes the saved streets. `scripts/make-places.mjs` rebuilds the search list from GeoNames files.
