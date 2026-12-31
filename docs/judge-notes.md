# Notes for judges

Short answers, in simple English.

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

The app calls a building awake when bass in the room passes 60 dB with the window open. This is a choice, not a medical fact. People differ, and so do songs. What matters more is that before and after use the same line. If you move the line, or if the speakers are louder than assumed, the counts and the size of the gain change. The Indiranagar DJ plan wakes 56% fewer as assumed, and 45 to 58% fewer when everything is up to 6 dB louder or quieter.

## Why this is not the dB(A) in noise law

Noise limits, such as India's 45 dB(A) at night in residential areas, use A-weighting. That copies how our ears hear quiet sounds, and it takes about 26 dB off a 63 Hz tone. So 60 dB of bass here is roughly 34 dB(A), if nothing else is playing. A dB(A) meter can show a low number while a bedroom window is humming. And from 10 pm to 6 am an outdoor loudspeaker breaks the rule whatever the meter says, unless the state has allowed that night, and then only until midnight. The law also averages over time. This app looks at one kick.

So never compare a number from the app with a legal limit.

## What we do not model

- Voices, treble, wind, temperature layers, trees, hills, parked cars.
- Real speakers. Each box plays equally in every direction by itself, and its strength is assumed: 100, 112 or 124 dB of bass at 1 m.
- How each wall, window and room really behaves. One assumed window is used for all: 10 dB when open, 18 dB when shut.
- Low rumble travelling through the ground or the building.
- Anything OpenStreetMap does not know. Most building heights are guessed: when the map has none, a building counts as about 5 m tall.
- People. A mapped building counts once, home or shop, if it holds one person or fifty.

## Has it been checked outdoors?

Not yet. The wave engine has been checked against theory. The street estimate has not been checked against a street. "Check it for real" in the app is there to do it with one phone: a steady 63 Hz tone, differences between places only, and nothing kept that is less than 10 dB above the background. One steady tone has loud and quiet patches a few steps apart, so expect scatter.
