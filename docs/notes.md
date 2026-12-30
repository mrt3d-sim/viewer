# Notes: viewer

> Concept/demo — not an official MRT Jakarta product. All operational data is simulated.

Reference detail behind the [README](../README.md). Numbers such as VIEW-04 or NFR-10, and the names PRD, DESIGN and ADR,
point to documents in the private companion repo `platform` (members only).

## Checks

`pnpm lint && pnpm typecheck && pnpm test && pnpm e2e`; the first e2e run needs `pnpm exec playwright install chromium`.

- NFR-03 (loading screen gone within 10 s) is a hard assertion locally and only logged in CI: any non-empty `CI` value,
  including `false` and `0`, means log-only. The local acceptance run is `env -u CI pnpm e2e`; its log line reads
  `NFR-03 loading screen gone after <ms> ms (limit 10000 ms, hard limit)` and the CI one ends `log only (CI)`, so the
  recorded number shows which mode produced it.
- CI has no graphics chip, and the first picture of the streets takes software drawing 10 to 20 s. There only the tests about the streets ask for them
  (`world: 1`); every other one runs with `?world=0` (`address` in `e2e/helpers.ts`). With a graphics chip every test has them, as people do.
- `PW_MOCK_PORT` (default 4175, not the 5174 of a running viewer) moves the mock preview to a free port. No run reuses a
  server that it did not start. `session.spec.ts` runs against a second build without mock mode on `PW_LIVE_PORT`
  (4174), with `e2e/fake-auth.ts` on `PW_AUTH_PORT` (4184) in place of auth and the api's control endpoint; `replay.spec.ts`
  runs there too.
- `E2E_BUILD_DIR` (default `dist`) is the build and preview directory of the e2e web server (the second build gets the
  same path with `-live` after it) and `E2E_OUTPUT_DIR` (default `./test-results/e2e`) is Playwright's output
  directory. Playwright empties its output directory at the start of a run; Vite does not empty a build directory
  outside the repo, so give both a fresh, empty path. Allowed: `dist` or `dist-<name>` (build) and `test-results/e2e`
  or `test-results/e2e-<name>` (output) inside the repo, or a path at least two levels below `/tmp` (`/private/tmp` on
  macOS) outside it, such as `/tmp/run1/build`. Empty values mean the default; everything else, and shell
  metacharacters, is refused before anything runs.
- CI deals the browser tests out one by one over twelve jobs. A push to `main` takes about 8.5 minutes (December 2026). When only documents
  have changed since the last green `main` (Markdown in the root, `LICENSE*`, `docs/`, `.claude/`), the browser tests and the image are skipped.

## The two recordings on the live site: `?replay=` and `?carfree=`

A live build shows the stream of the api at every hour, also when the station is quiet or closed. Two recordings are a choice
(`src/source/siteSource.ts`), and nothing of them is loaded before. Both run from 06:55 to 07:50: the peak hour of a weekday
(`public/mock/bhi-weekday-am-peak.ndjson`) and a Sunday on car-free day (`public/mock/bhi-sunday-car-free.ndjson`).

| In the address | Shows |
|---|---|
| neither, `replay=off` or anything else | Real time; `?capture=1` always |
| `replay=<unix seconds>` | The peak hour. The number is when its first message would have played: the place in it is (now − number) mod 3301 s, at 1x. Every tab with the same number shows the same second, in the dashboard too |
| `carfree=<unix seconds>` | The Sunday, in the same way. The dashboard does not have it: its link leads to real time |

- The popover of the clock leads to both recordings at any hour, from one to the other and back to real time. The bar at the top of the scene leads to
  the peak hour or back where it shows: it names the recording, or says that the station is quiet or closed, or that the road is car-free. Busy, and
  without a bar, is a weekday from 07:00 to 09:00, or an active incident (`isBusy`). In a demo the bar says only that the road is car-free, without a button.
- The choice writes the number into the address, real time takes it out. The link to the dashboard carries `replay` too.
- The choice starts a recording at 07:22:30: at the peak hour TS-16 has just opened its doors, on Sunday TS-12 is about to leave. All messages before that
  moment are applied first, on top of the past of the recording ("The past of the chart" below). The stream runs on until the recording is there. Every press
  shares one download; the bar says that it is on its way, or for 8 s that it did not come (`recording` in the store), at any hour.
- A change of source empties the store (`restart`): nothing of the other world stays in the chart, figures, alerts, toasts or announcements.
- Mock mode (`VITE_MOCK_MODE`) has none of this: no bar, neither word.

The Sunday is recorded with the simulator, in `../simulator`. Its trains come every ten minutes and nothing breaks down:

```bash
go run ./cmd/simulator --record ../viewer/public/mock/bhi-sunday-car-free.ndjson --seed 42 --day-type weekend_holiday \
  --start 06:55:00 --until 07:50:00 --multiplier 1 --fast
go run ./cmd/validate ../viewer/public/mock/bhi-sunday-car-free.ndjson
```

## The past of the chart

The chart of the tracks and the figures of the last hour are full as soon as they are there. The stream says nothing of what came before it
(`../platform/contracts/README.md`, "History"), so the page asks after each `snapshot`: a connection, a jump, a reset.
`GET /api/v1/state?history=true` (`src/source/past.ts`, called by `wsSource.ts`) has about 1 KB compressed. The store keeps the answer as
`past`; `strip/occupancy.ts` and `panel/kpis.ts` fill from it and go on with the stream.

- Until the answer, five seconds at most, the chart and the two figures say "Memuat data stasiun…"; they never show half. A later answer
  still fills them. When only the connection is new, a full chart stays.
- Without an answer, as from an older `api`, the page knows what it has seen itself, as before.
- A recording has its past in `<name>.history.json` beside it. `--record` of the simulator writes both files. Without that file it plays without a past.
- A closed station (before 05:00) is a grey band with "Stasiun tutup".

## Deep link: `?focus=<facility id | train id>`

The dashboard's "Lihat di 3D" opens `<viewer>/?focus=<id>`. The fly-in after the loading screen goes to
that object instead of the entrance and selects it, as a click on its row in the station panel does.

- The id is the contract's `FacilityId` or `TrainId`, exact and upper case. A malformed or unknown id is
  ignored: normal start, no message.
- A train must be in the station data when the loading screen ends; one that has left or comes later is ignored. The text view names the platform for it all the same, and "Tampilkan 3D" then opens at Entrance A.
- When the data comes after the loading screen, the normal fly-in runs and the first snapshot moves the
  camera to the object, unless the user has chosen a view or an object meanwhile.
- It is used once per page load. Reduced motion: one cut instead of the flight.
- It works with `mockRate` and `testHooks`; `capture=1` ignores it.

## Floors: the switch and `?floor=<street | concourse | platform | all>`

"Jalan / Concourse / Peron / Semua" (`src/hud/FloorSwitch.tsx`) shows one floor from above, cut flat under its ceiling. The other floors
are not drawn, so nothing on them can be picked and nothing of them (figures, trains, signs, markers, outlines) shows. "Semua" is the overview
with faint floors, as before.

- `src/scene/floors.ts` holds the floor in view and which floors a thing can be seen on: a train is on the platform; an escalator, a
  stair and a lift are on their own (lower) floor and on the one above. `src/camera/floorView.ts` says what to draw from where
  the camera is (`viewAt`) and `CameraRig` sets it per frame, so the switch marks the floor on screen however the camera got there:
  a preset, a flight to a facility, the tour or a move by hand. Moving the camera by hand keeps the floor; the eye inside another floor's
  room changes it.
- Something chosen in the panel, by "Lihat" or by `?focus=` is shown on the floor in view when it reaches it, else on its own floor. Never on
  the street: the ground and the canopy cover it there.
- A click on the floor in view goes back to its view. Page Up / Page Down go one floor up or down where nothing scrolls; the arrows work
  on the switch, which is a radio group.
- The switch comes when the scene is ready, just before the loading screen fades: until then the camera goes through every floor to warm it up,
  which nobody needs to hear, and Page Up would count from there. `PopupTracker` waits with it, because it looks the switch up once.
- The cut is one clipping plane for the whole renderer, there from the first frame (`cutPlane` in `src/scene/cutaway.ts`), of which only
  the height changes: y 11.15 on the concourse, 3.45 on the platform, right over the closed ends of the columns, and 1000 for no cut. More or fewer planes would compile
  every shader again at the first switch. The stairs are hollow, so a dark face closes them at the cut (`sectionOf`).
- What opens (`floorToOpen` in `src/scene/floors.ts`): `?focus=`, then `?floor=`, then the floor chosen with the switch earlier in this tab (`sessionStorage` `floor`), then Entrance A.
  An invalid value counts as absent; `?capture=1` ignores all but the overview. With a floor the tour does not open by itself.
  A choice is written into the address when that names a floor or an object, and takes the place of `?focus=`, so that a reload and "Tampilkan 3D" open on the floor chosen last.
- In a window too small for a popup, a toast and the switch (phones under 800 px high, windows under 510 px) the switch waits until one of them
  closes; in such a low window also while the tour is open. Where the open panel leaves a message less than 220 px, the message waits in the bell.
- A message is whole or waits in the bell, and the newest comes first: the stack wraps, and what has no room stands in a second column, which is
  not drawn until the keyboard goes there. In larger text the newest keeps its first words, and the rest of it scrolls. In a room lower than 120 px
  (165 px in the largest text) a message goes without its level and time.

## The streets round the station

Roads, pavements and plain blocks from OpenStreetMap round the station, the street over it at its true width with a bus lane a direction,
and what stands there: the round pond with its fountain, trees, lamps, crossings (the one by Entrance A with lights), bus stops (`src/world/`). They bring one
more view into the Views menu, "Bundaran". `?world=0` leaves them out: then nothing of it is requested but the models of the vehicles, which come with those of the station.

- The buildings a visitor knows stand at their true height with walls of their own (`landmarks.json`, `landmarks.ts`) and carry their names as
  plain text (decision 602): never a logo, a brand colour, a sponsor's name or the picture of a facade. The monument is a work of art and is not
  copied (decision 603): a plain column stands in the pond, with no figure. Its label is only the name, "Monumen Selamat Datang"; that the statue is not modelled
  stands on the about page of `web`. On a phone, where the bars leave no room on the column, the name lies on the water under it.
  The bus station says "Halte Bundaran HI", without the sponsor in its real name.
- Two switches in the Views menu, neither of which depends on the other (decision 650), kept in `localStorage` as `on` | `off`: "Nama gedung" / "Building names" for the seven
  best known (`known` in `landmarks.ts`, the monument and the bus station; `building-names`, default `on`) and "Nama gedung lain" / "Other building names" for the rest
  (`other-building-names`, default `off`).
- `labelPlaces.ts` says where a name stands for this camera: on a wall of its own building that is in sight, as near to the middle of what shows of it as the rules allow. Behind
  the plate lies nothing that is nearer than the building, and no house of an entrance, lift tower or roof of a side stop, unless it is three times as far off as the building: nearer it would read as theirs. A name without
  such a place does not show, nor one over a nearer name, under a bar or farther off than 520 m, and none at all from inside an entrance or under the bus station. It asks the outlines
  of the buildings and rough shapes of the rest (`HOUSE_HULLS`, `STATION_BOXES`), never the meshes. `Labels.tsx` asks ten times a second and draws them all in one draw.
- A flight from or to a view beside the road goes over the road (`toRoad` in `flight.ts`): a straight one would lead through buildings.
- Data: `src/world/street.json`, 32 kB (13 kB gzip); source, licence (ODbL 1.0), assumptions and how to make it again: `src/world/LICENSE-street.md`. Its axes are
  those of the station: +x north, +z east.
- `World.tsx` and the data are one lazy chunk. Where the page opens on the street (`opensOutside` in `station.ts`) it is asked for right before the
  station files, so that its shapes are made while those come (0.3 s sooner on a phone); they are the last tenth of the progress bar, and the loading screen stays until they stand whole: the first picture is the
  finished one, but for the pattern of the surfaces if its worker is late (`grain.ts`). It waits at most 5 s after the station is ready (`STREETS_MS`); then the page opens on the street of the station file and the streets
  fade in over it. Where it opens inside or on "Semua", the chunk is asked for when the loading screen has gone, and nothing waits for it.
- The shapes are made one piece a frame (`PIECES`), so that nothing stops for them, and shown when their shaders are ready.
  Under the loading screen a frame takes as many as fit into 30 ms (`SLICE_MS`), and the finished streets are drawn once and then rest until it goes:
  a slow graphics chip has the station to take in there.
  If the chunk does not come or a shape cannot be made, the page is as with `?world=0`, also without that view. The console says why, the page does not.
- Shown whenever the outdoors is (`outdoorsActive()`): on the floor "Jalan", in the street views, and on the stairs and in the passages of the
  entrances, from where people look up at it. Never in the hall, on another floor or in the cutaway.
- The street over the station (`thamrin.ts`) is made in code, not from the data, because it has heights. All its measures come from one table
  (`SECTIONS`: medians, kerbs and the width of the bus lanes along x); `groundAt(x, z)` gives the height under a place, `kerbAt` the kerb. Stairs, lifts and entrances come from
  `src/scene/layout.ts`. The station file has a narrower street of its own, without bus lanes, for `?world=0` and for when the
  streets do not come: `World.tsx` hides those parts (`STAND_INS`) from the moment the streets show whole, and gives them back when they go.
- What lies between its pavements and the houses is made up (`assumption`), because the map has next to nothing there: `forecourts.ts` has one table for each kind of thing. Paving as high as the pavement goes up to the fronts; behind it lie
  lanes, yards with bays and stops for the wheels, lawns and beds behind kerb stones, trees, bushes, planters, low walls, lamps and the hut of a guard with two bars. Six driveways (`GATES` in `thamrin.ts`) go over the pavement as concrete, down over a
  ramp of 3 m; there the kerb is flush with the road and the planters of the cycle lane leave a gap. `heightAt(x, z)` gives the height under a place here too: whoever stands, lies or falls beyond a pavement asks it. A lamp stands on the highest ground beside it, or the paving would lie over its light. A tree that stands in
  paving has a square of soil. `BAYS` says where a car may stand. A phone has every second planter, about half of the trees, simpler lamp posts and no wheel stops. The test asks that no lane goes through a house, that nothing stands on a lane, and that
  everything raised has a side towards what lies lower.
- The yellow strip for blind people (`guideStrip.ts`) goes round what stands on the pavements, behind it, and to the steps of the entrances. It works that
  out from the houses, the lift between D and E with its ramp and bicycle rack, and the shelters, so nothing is to be changed when one of them moves.
  The rack before Entrance A stands beside it, with more than 0.6 m free on the side of its bicycle too: there it goes straight on.
- The sun gets into the station only through the stairwells and lifts: a copy of the ground, half a metre lower, throws its shadow and is never drawn itself
  (`cover` in `streetObjects.ts`). The ground cannot, or it would get stripes; the shell throws none at all. The cover comes with the streets: with `?world=0`, and
  until they have loaded, the sun still shines in. Its map has to hold the passages and the ground over them also when the sun is low (`SUN_DISTANCE` in `sunMaps.ts`).
- A light haze lies over them in the colour of the horizon at that hour (`HAZE` in `Lighting.tsx`): at noon it takes 12 % of what is 250 m away and half of what is 600 m away
  (`assumption`, by eye), in the two rush hours of a working day it is 1.65 times as thick, on a day off a little thinner (`hazeAt`). It is the fog of three.js, there from the first picture and 0 in the hall, on the platform and on "Semua", so no shader is built twice. The
  sky dome has none. Shaders of our own take it from `haze.ts`: a lamp's glow and a name get weaker with it, the jets take its colour. Towards the edge the ground,
  the flat shapes on it and the blocks also turn into the sky behind them (`endInSky` in `src/scene/skyLook.ts`, the same formula as the sky dome). That goes by colour: they stay
  opaque, so nothing shines through them, and the graphics chip never works out what they hide.
- One function makes the sky (`skyLook` in `src/scene/skyLook.ts`): the air, clouds in three sizes from the soft noise of `grain.ts`, lit from the side of the sun, and a glow round the sun, wide and
  golden when it is low. The dome, the windows of the buildings, the paint and glass of vehicles, the pond and what ends in the sky all ask it, so they show the same clouds; the dome adds the disc of
  the sun. `WIND` says where the clouds go, for everything that moves with the wind; after 10,000 s they are where they were. With reduced motion they stand still. Forms and strengths are an `assumption`, by eye.
- What flies (`flyers.ts`) is decoration too: by day two flocks on ovals over the roundabout and over the street before Entrance A, single birds from crown to crown, and some on the paving round the pond,
  which fly up when the eye of the camera comes within 4.5 m; every two to four minutes a plane 1.1 km up and 2.4 km to the north-east, where the views along the street have it in the picture, between south-east and north-west; by night one sees only its lamps. All of it follows
  from the time of the page, only the birds on the ground keep a state. It loads when the loading screen has gone; a phone has two thirds of the birds, and with reduced motion there are none and no plane.
- Under the streets there is nothing, so beside the station a move by mouse, touch, button or key stays over them (`lift` in `CameraRig.tsx`). Over the station it goes in, as without them.
- One draw for everything flat and one for all buildings, whose windows the shader makes. `flatGeometry` paints everything flat on the plain ground (`Ground.tsx`), in the order pavement, green, road, bus lanes, water, white
  paint, then the lanes and lawns of the forecourts, the slabs round the pond (`islandFlats`), the decks and the paint of the street over the station, and last the paving that lies as high as its pavements. It writes no depth, so at one height the later shape wins and nothing can
  flicker. It is drawn after what stands on it: whatever reaches under the ground would show through it otherwise.
  Between the kerbs of that street the ground goes without light while the streets show whole (`roadOver`): nobody sees it there, also not from far
  off under a pavement, which has a side at its outer edge for that. Its light took 1.5 ms of a frame on the crossing (M1, resolution 2). It keeps
  its depth, which the road does not write.
  `landmarks.ts` makes the named buildings and the plain houses between them, which come in five kinds. The glass lies up to 34 cm behind its wall (`DEPTH_M`): it moves against the edge of its window when one walks by, lies
  in the shade of that edge and mirrors the sky; joints at the floors, runs of rain and a dirty foot. No corner is made for any of it. Both turn into the sky towards the edge like the ground.
- The tall panes beside the start view (`shopWindows.ts`) have no colour of their own. Behind them the shader works out a dim hall for each pixel, 14 m deep: a ceiling with rows of lamps, a floor of polished stone that
  mirrors them, two rows of columns, and lit rooms with shelves in the back wall. No shop, no brand, no name: all of it is made up (`assumption`). What gets finer than a pixel is averaged (`bars`), so nothing flickers. In the
  glass one sees the street opposite, from one picture of it all round (1024 px a side, 512 on a phone), taken where the eye of the start view lies in the mirror of these panes: for that view it is exact, for others it is bent
  to a ball of 45 m round that place. It shows the sky and what stands, but nobody who walks or drives, and is taken again, one side a frame, after five minutes of the simulation, only while the visitor is on the street or above it: in the passages everything has the light of the station. The strips of
  wall with these panes are a draw of their own (`landmarks.ts`): with the hall in the program of all houses every pixel of every house paid for it, 3 to 5 ms of a frame. The first picture waits neither for that long program
  nor for the picture of the street: until both are there the panes are dark glass that mirrors the sky, then the hall comes in softly. The floors of the station have such pictures too (`FloorMirror.tsx`); `drawOnly` leaves out of a picture what is not in it.
- Room for a frame (M1, resolution 2; batch A10, 14.2 to 14.8 ms became 6.7 to 7.1 ms in the street views). Whatever is mixed with what lies behind it costs the chip the light of both, so
  the streets are mixed only while they fade in (`comeIn` in `src/scene/warmUp.ts`), and what has soft edges has a material of its own.
  From the street the hall and the platform are not drawn, only what one can see down the stairs and lifts (`HIDDEN.street` and `DOWNSTAIRS` in `cutaway.ts`), as found with pictures from about 6,000
  places over all nine openings: whoever puts something new into the hall says there whether it shows. The scene is drawn into 4 bytes a sample without keeping its depth (`slimBuffer` in
  `SelectionOutline.tsx`); a fine grain in the materials of three.js hides the steps of that, and a chip that cannot draw into it keeps half floats.
- The flat shapes are used (`surfaces.ts`). Pavement: slabs of 0.8 × 0.4 m, each row half a slab further, each slab a little lighter or darker and now and then one laid anew, spills, chewing gum. Asphalt: grain, two
  wheel tracks in each lane, oil between them, places cut out and filled, cracks filled with tar. Bus lanes: concrete in fields of 5 m with tar joints. Paint and the cycle lane are worn through in places; the strip for
  blind people has knobs, with dirt between them. The tracks lie under the wheels in every bend, because `laneMap.ts` takes them from the lines the vehicles drive on. A stain has an edge: a soft dark patch would look like
  the shadow of something that is not there. Lawns are dry in patches and bare here and there. The plain ground beside the streets is concrete in fields of 5 m, larger pieces of it laid at another time, with stains (`forecourts` in `Ground.tsx`). Which pattern a shape has is a number (`SURFACE`) in the alpha of its colour, so a colour can change without its pattern. The dark blocks inside hedges and planters show leaves in the same way
  (`SHINE.leaf` in `solid.ts`); all other things of `Solid` have dust up to the knee, and those of stone, steel or paint runs of rain (`WORN`). The grain on them is laid slanted, and turned round on sides that look the other way (`vTwist`): on a round post it would be drawn out into the strands of a cable. Sizes and strengths are chosen by eye (`assumption`).
- Nothing there is perfect. `uneven(n)` in `solid.ts` gives the n-th thing of a row its own number, the same on every visit; from that posts, lamps, kerb stones, barriers, bins and planters are out of their place by up to
  1.5 cm, lean or turn by up to 0.7° (planters 3°) and differ by up to 6 % in their tint. Every edge is round over one centimetre, in the shader: `side` holds how wide and high the flat side of a corner is, so the light runs along the
  edge without one more corner in the mesh (`rounded` in `solid.ts`). A `piece` of a curve has none where the next one goes on from it. The boxes made for the station (`shapes.ts`) have theirs in the mesh. Concrete (`SHINE.stone`) is chipped at its edges, its paint peels
  and tyres have left their marks; the steel of posts, racks and bins (`SHINE.steel`) rusts under a screw. In the ground some slabs are broken, sunken or without a corner, grass comes up in the joints where nobody walks, and beside the lanes are two shallow holes (`HOLES`).
  What has no finish of its own (`SHINE.no`) is kept clean: whatever stands for a real building, but also the column of the roundabout, the side stops, the bins. Dust at its foot, short and faint runs under the upper edge of a high wall, nothing under a roof, even dust and seams on it, and nothing broken. Kerb stones are 1 m long, on a phone 3 m. All of it is an `assumption`, by eye.
- Litter lies where wind and people leave it (`litter.ts`): along the kerbs, under hedges and benches, round the five bins, of which one is full. None on the strip for blind people, on the crossing or in the station; the test asks every
  piece. A phone has half of it. It is a mesh of its own, drawn after the road: that is pulled towards the camera and would cover what lies so low. It shrinks to nothing between 30 and 60 m, before it would flicker. One plastic bag goes round where the hedge at Entrance A begins and nobody walks, only while a gust pushes it, and comes down flat.
- One wind (`wind.ts`): `gustAt(x, z, seconds)` is 0 in a lull and 1 in a gust. Gusts go over the street the way the clouds go (`WIND`), 9 m in a second, and come again after 120 s. The shaders have the same function (`GUST`):
  crowns lean and swing back, leaves flutter, the jets of the fountain lean a little. Trunks stand, and so does the shadow of a plant in the maps of the sun: they are not drawn anew for every gust.
- Plants (`foliage.ts`) are cards with leaves cut out of them, on trunks and branches of wood: two kinds of street tree in turn, palms, bushes with and without blossoms, and leaves that stand out from the top and sides of every
  hedge and planter, whose block inside is dark: rays in `foliage.test.ts` ask that at most a fifth of it shows, that no leaf grows out of the stone below and that none comes through the wall of a house. All cards share one picture of
  512 × 512 with four parts (`leafMap.ts`), made in code in a worker; the streets wait for it, because a map of the sun that is drawn before would stay without the crowns. Four things keep a crown from getting pale, thin or restless:
  beside a leaf lies the colour of that leaf and not white; the canvas has no alpha through which the page could shine; every smaller picture keeps as much leaf as the first, with the ramp of a soft edge round one half and not above
  it; and the four samples of a pixel are covered by alpha, so nothing is mixed. A card is lit the way its crown faces the light, not the way it lies itself, so all of it is drawn in one pass (`forceSinglePass`): in two, three.js turns
  the light of every second card round. Farther trees and phones have fewer and larger sprays (`LEAVES` in `streetObjects.ts`). Whoever adds an instanced plant gives each one a tint: with and without are two programs.
  Bark is worked out in the shader too: long plates with cracks where the noise is just one half, and on a palm (`RINGED`) rings a hand apart, where old fronds have been. Every piece of wood carries
  coordinates of its own (`bark`: turns round it, and metres up), so the plates run along a branch as they run up a trunk, without a seam. From afar the cracks fade to their mean: each smaller picture of the noise comes to one half,
  and a whole trunk would be one crack.
- Now and then a leaf comes off (`leaves.ts`): 6 in the air near the camera in a lull, 15 in a gust. It turns while it falls, drifts with the wind, lies for 6 to 14 s and is gone. One that the wind takes towards a
  house, a shelter, the bus station or a building shrinks away before it is there (`CLOSED`). There are none when the camera is higher than 26 m over the street, and none with less motion. Seven more lie under each tree (`litterPlaces`).
- All of them read one picture of 256 × 256 that repeats and is made in code (`src/scene/grain.ts`), in a worker, so that the first picture does not wait
  for it: grain, clouds and leaves, one a channel. It is there about 2 s before the loading screen goes; without it hedges are one flat green, and roads and pavements have no
  grain. If the worker cannot start, the page makes the picture itself. Each goes round one half, and its smaller pictures come to just that, so from afar a surface has its plain colour again.
  The joints of the slabs get weaker instead of finer than a pixel. So nothing flickers.
- Roads, pavements and everything of `Solid` are matt (`MeshLambertMaterial`). The light panels that they mirrored took 2 to 3 ms of a frame (M1, resolution 2), and on things this rough they gave
  only a pale sheen, stronger the flatter one looks along them. `SHEEN` in `solid.ts` works that out without a look-up. The plain ground round the streets (`Ground.tsx`), glass and people still mirror the light panels; the water, the windows of the buildings and the paint and glass of vehicles the sky.
- What stands there is made in code too, no model and no picture is downloaded (`streetObjects.ts`): one mesh for everything that is there once
  (`Solid`), instances for lamps, plants and jets, one draw for all light at night. Everything of `Solid` shares one material; the alpha of a
  colour says what makes a face shine: the night, or a signal that is on. A phone gets fewer leaves, bush leaves and jets.
- The entrances have their houses there (`entranceHouses.ts`): A, C, D, E and F the glass house with the curved roof, B one low building, the lift
  between D and E its tower. Forms and sizes measured in free photos (10 to 20 %), places from `scene/layout.ts`. Every stair and lift lies wholly
  under a roof; `entranceHouses.test.ts` checks it. The stairwells of the station file are 21 to 22 m long, because its concourse lies 10 m under the
  street, and the real roofs over them 14 m: `assumption`, the roofs are 3.6 to 6.6 m longer and a stone trough with a hedge closes over the low end of
  each stair. B stands where the map has it and is 16 m wide as in the photos: a door each for the escalator, the lift and the stair, with a ramp in the
  middle one. Its real flights turn back half way; ours are straight and rise away from the road, so people walk past the stairwell and turn back to its
  top step, and the house is 27 m deep (`assumption`).
- Two bicycle racks, each one tube bent into a wave between two wheels (`rack` in `entranceHouses.ts`): by the lift between D and E, and in the middle of the pavement before
  Entrance A, where the start view looks past it, so that one has more sides. A BMX is parked in it (`bmx` in `rides.ts`): one plain yellow, no brand. It leans against the
  tube, as it has no stand. Wheelbase (0.91 m), chain stay, angles, low top tube and bottom bracket are those of a
  [GT Pro Performer 20](https://gtbicycles.com/products/pro-performer-20), the bars (0.73 m wide, 0.23 m high) and the tyres (6 cm) those of a
  [Sunday Blueprint 20](https://epicbmx.com/products/sunday-blueprint-20), as a web search showed them on 26 December 2026. The rest is an `assumption`: saddle (0.64 m
  over the ground), fork, pedals, 18 spokes a wheel (half as many as usual), 7° of lean.
- The clock is that of the simulation, in real time and in a replay: the lamps and some windows of the blocks come on slowly between 17:45 and
  18:10 and go out between 05:20 and 05:45 (`lampLevel`). Both shipped recordings are of daytime, so the night shows in real time or with a night
  hour in the simulation. No real light is added, because that would build every shader of the station again.
- The crossing by Entrance A is one that people on foot switch with a button. While the road is open nobody walks on it, so cars always have green and people wait.
- Cars, buses and scooters drive by (`traffic.ts`): decoration, not data, and generic, without the colours of a brand or an operator. Most cars are family vans, as in Jakarta, one in eight is a plain taxi; of the scooters,
  32 and on a phone 20, a third has a box behind the seat, and on each rides a man or a woman in a helmet. `lanes.ts` has the lanes, on the left of the road and in two halves round the pond, wider in the bends: tests
  check that every corner stays on a road, that nobody touches another wherever the two are on their lines, mirrors included, and that nobody touches anything solid. Where each is follows from the time alone, which is the clock
  of the page: like the water they go on while the simulation is paused, and they are no faster at 60x. A bus stands for ten seconds behind the arch of the bus station that lies farthest ahead; the next one comes
  more than ten seconds after it has left. With reduced motion there are none, nor before their models are here (`vehicles` in the manifest).
  In the bays of the forecourts stand cars (`parked`), on a phone half as many, at any hour the same ones, so nobody sees one come or go. They are vehicles like the others, but no lamp is on and nobody sits in one, and people who ask for less motion see them too.
- How they drive (`drive.ts`) is worked out once for each line, one row for each tenth of a second, and all on a line follow the same table. The rear axle is pulled along and never slides to its side; the front wheels are turned as
  that asks for, and every wheel turns by the metres it has rolled. In a bend they go as fast as the push to the side allows, scooters more slowly than cars. On its springs the body leans out of a bend and dips when it
  brakes, a scooter leans into it; the brake lamps come on where more than the foot goes off the pedal. The numbers are an `assumption`, by eye.
- Their models (`vehicles.ts`) are three files with all seven kinds and the two riders in one size each (`assets`, docs/specification.md "Vehicles"), one draw for each kind and size: the finest within 25 m, never on a phone, the second up to 60 m, on a
  phone 35 m, then the third. They have no picture: `_part` in the file says what turns and what a face is made of, so one shader does wheels, handlebars, springs, paint, glass and lamps, and the file also has the measures
  that the driving, the smoke and the tests ask for. Paint and glass mirror the road, the sky and the houses between them; those are made up in the shader, two rows of them by their place along the road, because a real mirror
  picture would have to be drawn anew for each vehicle. Through the glass of the two finer sizes one sees seats, passengers and a driver: it is a draw of its own, after all that lies behind it, and mixed with that. What is
  inside gets no sun, and in the buses the lamps are on at night. Each vehicle is as dirty as a number of its own says. Spokes that turn fast are one blur, or a wheel would seem to stand or to turn back. The lamp of a scooter is on by day too, as the law asks for ([law 22/2009](https://pasal.id/peraturan/uu/uu-no-22-tahun-2009/pasal-107),
  article 107). At night a haze hangs round the head lamps and a pool of light lies on the road before each vehicle, in one draw (`glow.ts`), as at the street lamps.
- Smoke hangs behind a third of the cars and scooters and four fifths of the buses (`exhaust.ts`), one draw for each of the three, so thin that one sees it only at the second look. A puff is born where the pipe is just then, stays there and reaches to where the next one is born, the
  newest to the pipe, so all of them are one trail; the shader lets it rise, grow, go with the wind and thin out. So the trail lies in every bend where the vehicle went, and at a bus that stands it rises at the pipe. Where a
  vehicle was at any second is a formula, so after a jump of the clock the whole trail is there at once, or none if its vehicle is gone, and each vehicle has its puffs in a place of its own, whoever leaves the view. That of
  buses is darker. By day it has the light of the road under it, from the same maps of the sun, or it would lie pale on a road in the shade. All numbers are an `assumption`, by eye.
- Every Sunday from 05:30 to 10:00 the road and the roundabout are closed to cars and motorcycles, and the buses go on: [the car-free Sunday](#the-car-free-sunday).
- The water moves by its shaders. With reduced motion it stands still, and so do the jets and the plants. It mirrors the sky of the hour with its clouds, not the light panels
  that everything else in the station mirrors: those made the pond a white sheet from the west.
- "© OpenStreetMap contributors" stands beside the scene while they show, with `?capture=1` too, and in the help sheet. The
  licence asks for it: do not hide it, and keep it in every picture that shows them. On a phone it stands between the toolbar and the
  floor switch, in a window lower than 510 px (and 600 px wide or more) at the end of the disclaimer bar; popups make way for it. Only when the
  sheet of a phone covers the whole scene does it go with the scene.

## The car-free Sunday

Jalan Sudirman-Thamrin with the roundabout is closed to cars and motorcycles every Sunday from 05:30 to 10:00, while the buses go on: the hours that the
transport agency of Jakarta set from 7 June 2026 ([RRI](https://rri.co.id/nasional/2474707/jam-cfd-jakarta-berubah-catat-jadwal-terbaru-hbkb-per-7-juni-2026)).
The streets follow that. All of it is decoration, not data, like the traffic.

- **When** (`carFree.ts`): in real time the date in Jakarta tells, because `weekend_holiday` is Saturday too, and Saturday has none. A demo and a recording have no
  date, there `weekend_holiday` counts as Sunday. Nothing of it is in the contracts.
- **Cars and scooters** leave the road at its ends and come back there: whether one is on the road is asked only when its line begins anew (`Turns`). People come
  when the last car has gone, cars when the last person has gone. Where the clock jumps or shows its first second, everything is as it belongs at once. On a clock
  that runs faster than life people come and go where they are, in 0.6 s; cars still drive at the speed of life, so by such a clock the change takes longer.
- **Who has which part of the road** (`assumption`): from the bus lane outwards wheels, runners, walkers, each on two lines at one speed a line, the second against
  the traffic. Bicycles beside the busway, runners left of them and walkers outside is how
  [Kompas](https://megapolitan.kompas.com/read/2020/06/21/06242831/car-free-day-sudirman-thamrin-kembali-digelar-simak-segala-info-yang?page=all) described an
  earlier car-free day. The bus lane stays free. How many there are at which minute is an `assumption` too: few at 05:30, all from 06:30 to 09:00, few again towards 10:00.
- **Everybody's place is a formula of the time** (`people.ts`), as in the traffic, so nobody runs into anybody, a post, a barrier or a bus: `people.test.ts` checks
  every half second of ten minutes. Photographers at the edge and groups before the fountain stand still, and come and go where nobody sees it.
- **They are the six figures of the station** (`figures.ts`, `gait.ts`), without a skeleton: every vertex knows its part of the body (`_part`, written once by
  `scripts/body-parts.ts` in `assets`), and hip, knee, shoulder and elbow swing in the vertex shader. Files without it show nobody. Their clothes are coloured by the
  part of the body, so each person has a shirt of its own. Bicycles, skates, boards, cameras, helmets, cones and barriers are made in code (`rides.ts`).
- **How many** (`MANY`): 798 people on a desktop and 417 on a phone, four and five times as many as before batch A7.8, when the road looked empty. With 442
  it still had gaps, and more than now would be a procession. On the crossing a frame took 7.1 ms with them on a car-free Sunday after batch A10's part 1 (M1, resolution 2). The finer figures
  only nearer than 45 m, on a phone 20 m. The shadow of each walks along (`thrown.ts`).
- **No twins:** there are six figures only, so each of them wears the 15 shirts in turn, and nobody on a line has one like himself nearer than 60 m (`people.test.ts`).
- With reduced motion people stand still on the road, and nobody drives.

## The shot at the roundabout: `?cinema=1`

A short film-like shot, 24 s of camera and 2 s at rest, with a flight there from wherever the camera is and back again (5 to 7 s each). It plays when somebody asks for it:
"Putar sinematik" / "Play cinematic shot" beside "Bundaran" in the Views menu, key C, or the link, which waits for the end of the loading screen and begins with the shot
itself (`src/cinema/`). The view "Bundaran" and the plain orbit are something else and stay.

- `shot.ts` has the path of the shot, `cinemaPose(seconds, upright)`. It imports nothing, and there is no second copy: the film tool of the demo videos plays this same
  shot. Change the path only with its tests: they keep it smooth, over the ground, ten metres from every building and without a lamp post right before the lens. The bare
  top of the column is never in the picture, because people miss the statue there, which is not modelled: the camera looks down at the water while it goes round, and rises
  past the column, not behind it. It is no full circle, because towards the south and the east there is little to see.
- `way.ts` is the flight: from a pavement over the car lanes, over the bus station (26 m), round the pond only when that is near, and there with the speed, the turn and the
  lens that the shot has at that moment. The way back is the way from the last second of the shot, played backwards. The view "Bundaran" turns: from the far side of the pond
  the camera is pulled to the lanes by 12 m at most, or it would fly at the column or a lamp post (`trip.test.ts`, `streetObjects.test.ts` have the turned starts).
- `trip.ts` puts them together. With the streets in the picture and nothing before it, it is one flight. From a room, a way down, a train or the open station a straight
  flight would show the open model and then an empty sky: so the camera begins to move where it is (0.8 s, at most 0.6 m, clear of walls and people), and the picture melts
  into the same move over that place. The other way round at the end. The floor of the moment stays until the melt (`Loan.streets` in `CameraRig.tsx`).
- While the streets still load, the camera stays where it is and the lower bar says so.
- The picture is 2.39:1 between black bars, 4:5 on a window held upright. The bars lie over the canvas, which keeps its size (decision 532). They are as high as their
  words need, also in a low window: there the picture gets smaller, never another shape. They grow in from the edges of the window in 1.5 s, and at the end back to them.
  The angle is that of the picture, so the lens of the canvas is wider and shifted, the more the nearer the shot (`Cinema.tsx`). The lower bar has the disclaimer and the
  credit of the map.
- It is a modal `<dialog>`: the browser makes the rest of the page inert and gives the focus back. The page and the names of the buildings fade with the bars.
- Light: that of the clock on the page, before, during and after it.
- `CameraHandle.lend` lends it the camera. However it ends (Esc, a click or tap, leaving the full screen, less motion switched on: with a fade of 0.3 s; or after the way
  back), view, floor and lens are as before. Asked for in the middle of a flight, it goes back to where that flight was going. A tab that was out of sight until it was over
  ends with the fade too: the page has to be there again before the dialog closes, or the focus is lost.
- With less motion it is off: the menu item is disabled, and key, link and a press on the item say why beside the toolbar. `?world=0`, `?capture=1` and `?focus=` leave
  the link without effect, and without streets it is not offered. With the link the guided tour does not open by itself.
- Loaded when it is asked for: the first load has only the button. When it does not come, a note beside the toolbar says so and the page stays as it is.

## Help: the guided tour and the keyboard shortcuts

`?` or the last button of the camera toolbar opens the help sheet: "Buka tur" / "Open the tour" and "Laporkan tampilan ini" /
"Report this view" on top, the shortcuts below.

- The tour (`src/tour/`, six steps) opens by itself once per browser, after the first flight: `localStorage` `tour` = `seen`. Not
  with `?focus=`, `?cinema=1` or `?capture=1`, not when the scene failed, not where storage is blocked, and not in a browser driven by a script
  (`navigator.webdriver`), so tests, `scripts/capture.ts` and the video never see it. To see it again as a first visit, delete that key.
- `App.tsx` flies the camera per step through the same functions as the Views menu and the station panel. Step 2
  stands beside the rails, a few steps past the place where the train stops (`arrival-1` / `arrival-2`, in no menu), on the track of the
  train that arrives, else of one that stands, else of the next one to come (`arrivalView`); when the station is closed it is the platform view.
  In the recording it first jumps forward, at most five minutes, to 10 s before the next train stops: after the flight it still has 38 m to roll, and brakes on them. In real time nothing jumps: when no train stands
  there or comes within two minutes, the card says when the next one does (`nextTrain`: 7 minutes before it leaves, `assumption`), or that the station
  is closed or not connected yet, and offers the recording, whose next arrival it then shows. That is decided when the step opens and stays until it
  ends, so that nothing moves while one reads. Step 4 opens the popup of
  the train with its doors open, else of the platform lift, and closes it when the step ends.
- In a window from 600 to 945 px wide and lower than 700 px the card and the popup of step 4 stand side by side: the floor switch and the bar of a
  recording wait for the next step, and below 844 px card and popup are narrower. Lower than 510 px the bar waits until the tour ends, as the switch
  does. The bar never waits while a recording is on its way or did not come, which nothing else says. With larger text on a phone lower than 600 px
  (with "Mudah dibaca" too: 860 px) the switch waits as well, and the popup keeps its name and first figure. The card of a phone leaves the four tools
  their lowest height, from 450 px up. Where its words scroll, its buttons stay in sight.
- Esc closes an open menu first, then the tour, then the popups.

"Pintasan satu tombol" / "Single-key shortcuts" in that sheet turns every single-character shortcut off (WCAG 2.1.4); Esc, Tab, arrows and Enter
keep working. Stored in `localStorage` as `shortcuts` = `on` | `off` (default `on`).

Mouse: left-drag pans, right-drag rotates around the target, scroll zooms toward the
cursor; touch is unchanged (one finger orbits, two fingers pan and zoom). Opening one HUD popover, menu or sheet
closes any other that is open (`useDismiss`, one shared registry), also when it is opened by a key.

The two turn buttons and Q and E swing the eye 15° round what it looks at, and stop before it would go into a wall, a room, a screen door, a stair
on the platform, the side of the train, the bus station or a building at Entrance A or B, and before a corner hides what it looks at (`turnPose` in
`src/camera/nudge.ts`; `standingAt` in `src/camera/flight.ts` has the places). In the cut-away station, whose walls are not drawn, nothing stops it.
In a narrow place the target of a view lies near the eye: round one farther off, a press would end at once.

In a street view (Entrance A, where the page opens, and Entrance B) the street stays while somebody moves the camera, with the pointer, a
finger, the toolbar or the keys: the eye never goes below 1.15 m over the pavement, the view stays by the entrance, and zooming out stops
40 m from what the camera looks at. Zooming out once more from there, after a short rest, opens the cut-away station, or shows the street from above
when "Jalan" was chosen before. Looking straight down is allowed; the view at Entrance B looks at the pavement before the ramp, not at the
flat roof, so that steep views show both. Round the modelled street lies a plain ground (`src/scene/Ground.tsx`) that fades into
the horizon. The limits are in `src/camera/flight.ts` (`streetAt`, `streetShift`), the mode is kept in `src/camera/driver.ts`.

## "Laporkan tampilan ini" / "Report this view"

A link in the help sheet to the feedback form of `web` (`/masukan/`, `/en/feedback/`) in a new tab. Beside `theme` and `lang` it carries
`kind=looks_wrong&app=viewer&floor=&camera=&sim_time=&version=`; the patterns are those of `FeedbackView` in
`../platform/contracts/cms/openapi.yaml`. The form shows them and has a button to leave them out.

- `camera` is eye and target in metres, two decimals; to stand there again: `?testHooks=1` and
  `__viewer.look({ eye: [x, y, z], target: [x, y, z] })` in the console.
- `sim_time` is the clock of the HUD in Unix seconds. The stream has no date, so the day is the one nearest to when the message was made: today
  in real time. The peak-hour recording was made at 22:37 on 17 December, so its 06:55 counts as 18 December.
- `version` is the short hash of the commit: CI gives it to the Docker build as `VITE_VERSION`. A build that was not told says `dev`.
- What is not known (no scene, no data yet) is left out. The address is written again on every press, so a middle click and Enter have it too.

## The live control

- The viewer has no sign-in, no name and no way out (decision 251): a visitor can change nothing here, so nothing asks for
  an account. "Kembali ke waktu nyata" in the clock's popover is there only when the session shared with the other apps
  holds `sim.control`; otherwise it is absent, without a hint.
- `src/session/` asks auth (`GET /v1/session`, with cookies) when that popover opens in a demo run, and again when the tab
  gets the focus while it is open. Nothing is asked at page load, in real time, in a recording or with `?capture=1`, so a
  page whose auth is down or not set loads without an error in the console. When auth is down and the popover is opened, the
  browser itself logs the failed request; no page can prevent that line.
- An access token that has run out is refreshed once; on a 401 from the api the viewer refreshes and repeats once. When the
  session has ended, the control disappears without a message.
- The client in `session.ts` is the same as the one of the dashboard, without its sign-in addresses.

## Theme, language and the disclaimer

- Theme default "Ikuti sistem" (`system`); the other choices are `light`, `dark` and "Ikuti siang/malam simulasi" (`sim`).
- Theme and language hold in every app of the project. A choice in a menu goes into the cookie `mrt3d_prefs`, for
  example `theme=dark&lang=en`, which all of them read. The links to the dashboard and the landing page also carry
  `theme=<light|dark|system>&lang=<id|en>`, for browsers that keep no cookies.
- When the viewer opens, this counts, in this order: `theme` and `lang` in the address (once: they go into the cookie and
  leave the address bar; `focus`, `capture`, `mockRate` and the rest stay), the cookie, the viewer's own copy in
  `localStorage`, then the system theme and Bahasa Indonesia. Unknown values are ignored. `public/head.js` does this before
  first paint.
- Only the viewer knows `sim`. The cookie may say it, and the other apps skip it. An address cannot: a link sends the theme
  that shows, and the app it leads to keeps that one for all, so following a link ends `sim`.
- Tone mapping follows the theme: Khronos PBR Neutral in light, ACES in dark.
- A theme change cross-fades the page over 200 ms (View Transitions) and lerps the 3D void and the sky tint over
  the same 200 ms with `--ease-standard`; none on first paint or under reduced motion. An OS theme flip while on
  `system` switches the page at once (the 3D colours still fade).
- The language button shows the flag only; its name and tooltip are "Bahasa: Bahasa Indonesia" / "Language:
  English".
- Disclaimer (NFR-10): one line in the active language in a 32 px bar on the bottom edge, on every view, on the loading
  screen and below the phone bottom sheet; below 600 px it uses Archivo condensed (`wdth` 75), so it stays one line down
  to 360 px wide. With larger text, and below 360 px, it takes a second line instead of being cut.

## Accessibility

- The panel "Aksesibilitas" is one file for five apps, `src/a11y/a11y.js` with `src/styles/a11y.css`: copies of `../platform/design`, made by
  `pnpm sync:upstream`. Here are only its button and its place (`src/a11y/A11yMenu.tsx`). It sets keys of the cookie `mrt3d_prefs`, for all apps.
  `public/head.js` turns each into an attribute of `<html>` before first paint, for contrast and motion also when the system asks; a unit test
  compares its table with that of the panel. In a browser without cookies a choice holds until the page is loaded again.
- "Bacakan" reads `<main>`: the station in words, also beside the 3D view, where only a screen reader finds it. A fault that begins meanwhile is read in
  its place. While announcements are on it goes on listening and says each new one (`src/text/Announcer.tsx`). Escape stops the voice first, also while
  it waits, and closes the panel or the tour second.
- On a phone the button stands in the header beside the menu button. The menu has copies of the other tools, only while it is open, so the button
  never moves in the page.
- `src/a11y/motion.ts` is the one place that knows about less motion: the system setting or `data-motion="less"`.
- Larger text and the wider space of "Mudah dibaca": the block at the end of `src/styles/app.css`, all of it under `:root[data-text]` or
  `[data-read]`, so the normal look stays as it was. Checked from 320 px up, and in 640x360 and 640x400 (laptops at 200 % zoom). Pulled up, the whole
  sheet of a phone scrolls, not only its list, and so does the panel beside the scene in a low window. Below 375 px the level of crowding is a word without its drawing. In a row without room the figures and the button go
  under the words, and a popup or a menu that is higher than the window scrolls.
- In a low window, in every look, the eight tools of the camera share what the header and the disclaimer leave, and the four floors what the header and
  the strip leave: their buttons get lower, down to 24 px, before one of them lies under something. With the largest
  text, or larger text and "Mudah dibaca", such a window also goes without the station menu, the word beside the mark, the drawing of the mode and the
  legend of the strip, and under 720 px the gaps of the header give way. With any larger text, or "Mudah dibaca", the name of the mode is narrower up to
  960 px. A second row there would take the height of the floors.
- On a phone the four tools and the four floors share in the same way what the sheet at rest leaves, or the card of the tour in its place. The sheet
  gives way first, and shows the rest when it is pulled up. Below these heights of the window it goes without ("bar": that of a recording or of a
  quiet station):

  | | Usual look | Larger text or "Mudah dibaca" | Both |
  |---|---|---|---|
  | its chart | 553 px | 700 px | 760 px (largest text) |
  | its chart, under the bar or while a message shows | 660 px, with bar and message 700 px | 700 px | 800 px (largest text) |
  | its figures | 400 px | 553 px | 553 px |
  | its figures, under the bar | 520 px | 660 px | 700 px |
  | the day type and the number of those who wait | | | 700 px |

- The station in words (`src/text/StationText.tsx`): hidden beside the canvas, before the controls, and the description of the canvas; at most one
  update a second, no live region. It names a floor and a view only while the scene is there, and the streets only while they show.
- "Tampilan 3D sebagai teks" (`view=text`) shows it instead of the 3D view. No station file is asked for and WebGL does not start; the manifest
  (preloaded by index.html) and the app's own bundle still load. "Tampilkan 3D" loads the page again. When the 3D view fails, its message
  offers the same text. Chosen while the station loads, the text names the floor that would have opened, with `?focus=` that of the object.
  Chosen later it names the floor in view, however that was reached, and "Tampilkan 3D" opens it again.
- Announcements (`src/text/whatToSay.ts`): one polite live region, at most one message in 10 s, faults before trains, of the trains the newest event.
  Silent on the loading screen and during the tour; from 10x on only faults. What is there at the start or after a jump of the clock is no news. The
  toasts are no live regions, so nothing is said twice.
- Load in words: below 10 % almost empty, below 50 % light, below 85 % busy, else full (`assumption`).

## Capture

`scripts/capture.ts` has four modes. All need a mock build of the viewer (`VITE_MOCK_MODE=true`) and, but for `sign-in`, ffmpeg on `PATH`,
and write to `work/capture` (gitignored) unless an output folder is given. The clips and the GIF are taken frame by frame
on a stopped clock, so the motion is even however busy the machine is. The files are copied to their places by hand.

- `node scripts/capture.ts hero <viewerUrl> [outDir]`: the landing page, light and dark, without the HUD and the disclaimer
  bar, because the page has its own. `hero-<theme>-1600.mp4` (1600×900) and `hero-<theme>-1080.mp4` (1080×810, for phones)
  are 9 s at 25 fps that loop, in real time: beside the rails a train pulls in, then its doors open on the platform.
  `hero-<theme>.png` (1920×1080) is the first frame of the clips. Also `view-light.png`, the platform cut open (3200×1892).
- The files that are there now do not come from this script but from two outside the repos, with the cameras of
  this one. They are from 2026-12-29 and show the clear glass of batch A8.2; only `entrance-dusk.png`, the landing page's four times of day
  and the two street pictures of the sign-in page are from the day before (batch A8.1), because the station's glass can hardly be made out in them. Those in `docs/media` play the peak-hour recording
  that both apps ship (`?replay=`), and their arriving train is seen from beside the rails; those of the landing page play the afternoon below,
  with the doors at normal speed. `entrance-dusk.png` and the landing page's four times of day show other hours: the morning recording with its clock moved. Where the street shows, "© OpenStreetMap contributors" stands in the picture or beside it.
  A clip starts at the earliest when the floors have their reflection (about 4 s after the first picture), or it would fade in on film; after a flight to another floor it always comes in within 0.6 s. The colour table of a GIF is made with small things counted as much as the whole picture: the people in `train.gif` and `tour.gif`, or their skin turns yellow, and in `demo-light.gif` the charts of the dashboard, or both tracks get one colour.
- `node scripts/capture.ts readme <viewerUrl> <dashboardUrl> [outDir]`: the files in `docs/media`, HUD on:
  `demo-light.gif` (800×500: a train arrives and opens its doors, escalator 2 stops, its alert and its card, the dashboard alert and
  "Lihat di 3D") and the light stills. The GIF plays the recording at 6x; cuts skip simulated time, never reorder it. The
  dashboard is a live build of `../dashboard`, so that the header shows "Masuk". Its services do not exist: the script answers for `auth`,
  presses "Lihat jam sibuk" and gives it this recording. Build it with
  `VITE_AUTH_URL=http://auth.invalid VITE_API_BASE_URL=http://api.invalid pnpm exec vite build`.
- `node scripts/capture.ts dusk <viewerUrl> <recording.ndjson> [outDir]`: `entrance-dusk.png`, entrance A at 17:55. The
  recording is the command below with `--start 17:50:00 --until 17:56:00`, another output file and no `--script`.
- `node scripts/capture.ts sign-in <viewerUrl> [outDir]`: `street-evening.webp` (18:02) and `street-night.webp` (19:30) for `../auth/public`, Entrance A
  over the rack without controls and names of buildings. `auth` allows 120 kB for each; its page names the time and the source of the map.

`?fixture=pm` plays `public/mock/bhi-weekday-pm-1630.ndjson` instead of the AM peak recording: a weekday from
16:28 to 17:08 with ESC-P2 out of service from 16:30 to 16:40, so clock, sky and trains agree at about 16:30. It lives
only here (`pnpm sync:upstream` does not touch it) and is recorded with the simulator, in `../simulator`:

```bash
go run ./cmd/simulator --record ../viewer/public/mock/bhi-weekday-pm-1630.ndjson --seed 42 --day-type weekday \
  --start 16:28:00 --until 17:08:00 --multiplier 1 --fast --script ../viewer/docs/pm-recording-script.json
go run ./cmd/validate ../viewer/public/mock/bhi-weekday-pm-1630.ndjson
```

It also writes `bhi-weekday-pm-1630.history.json`, and `capture.ts dusk` reads the one beside its recording. The same command gives the same file except `emitted_at`, which starts at the time of recording:
`sed -E 's/"emitted_at":"[^"]*"//' <file> | shasum -a 256` is
`d24cb82a8b553b50a17867b4ed8cdb89e0fc65b3db3cb4a3f9e277c61824cfe0`.

## Station assets and placeholder mode

The scene loads glTF through `/assets/manifest.json`. In dev, preview and build, `vite-plugins/stationAssets.ts`
serves `../assets/dist` at `/assets` (override the folder with `ASSETS_DIR`), packed by `packStation.ts`: each model is
`/assets/h/<name>.<hash>.glb`, and the baked lightmaps of the shell are lifted out into files of their own. Beside each model
lies a gzip twin (`….glb.gz`): the web server of the image, busybox httpd, sends it to every browser that takes gzip, and the
first frame waits for 0.57 instead of 1.20 MB of models. Dev and preview send the plain file. Nothing in `assets` changes. The
`.glb` files there are stored with Git LFS; the README has the download command for the part the viewer needs (`dist/**`).

### Loading order

1. `station.ts`, the first module of the page, asks through `stationFiles.ts` for the manifest and the files of the first
   view: shell without lightmaps, signs, escalators, and the models for afar of screen doors, gates, lifts and trains (1.20 MB, 0.57 with
   gzip), and the texture decoder. React and three start once these requests are out, because starting them holds the page. Files with a
   hash are kept in Cache Storage (`station`), so a reload downloads none of them; what an older release left there is
   deleted once the station is whole.
2. `useStationAssets.ts` decodes them. `StationCanvas.tsx` then compiles all shaders and draws six views, each in one frame, under the
   loading screen, so that the first flight does not stop for them. Then the screen goes; on the street it waits for the
   streets too ("The streets round the station").
3. After that, in this order: people from afar (some stand at the entrance; they fade in over 0.6 s), lightmaps (until then an even light stands
   in; with them the floors take the pictures of their rooms), furniture, the models for close by ("Two models of a thing", below), people from close by. They download meanwhile, but decoding and warming them waits until the first view
   is drawn, or it would hold that up. A chip says so. `?focus=` also waits for the lightmaps, `?capture=1` and
   `__viewer.ready` for everything.
4. Phones (`station.ts`: narrower than 600 px, or a touch screen lower than 600 px; decided once, never with
   `?capture=1`) start with LOD 1 of the furniture, the people in wheelchairs and the figures, about 8.5 instead of 9.7 MB in all.
   `closeUp.ts` looks for the nearest object: within 6 m its LOD 0 is loaded, put on the GPU, swapped in, and stays.
   `whole` on a phone means that LOD 1 is there.

### Two models of a thing

Trains, screen doors, gates, lifts and ticket machines have small parts that flicker from afar, so each has one model for afar and one for close by
(`AFAR` in `manifest.ts`, `src/scene/nearAndFar.ts`). The files for close by are 0.42 MB on a desktop, 0.14 with gzip, and 0.21 MB on a phone.

| Thing | Model for afar | Close by, desktop | Close by, phone | Nearer than (`NEAR_M`) |
|---|---|---|---|---|
| Trains, car by car | LOD 2 | LOD 0 | LOD 1 | 12 m |
| Screen doors, bay by bay | LOD 2 | LOD 0 | LOD 1 | 4 m |
| Gates, line by line, those of the side exit too | LOD 1 | LOD 0 | none | 5 m |
| Lifts | LOD 1 | LOD 0 | none | 10 m |
| Ticket machines, one by one | LOD 1, with the furniture | LOD 0 | LOD 0, once it is there (`closeUp.ts`) | 6 m |

- The third LOD of each is left out: it is hardly smaller or calmer than the one beside it. A station from before, with LOD 0 alone, is drawn with that.
- The distances are for a picture 900 pixels high. A finer one shows fine lines from farther off, so there they are longer in proportion, but never over 25 m (owner).
  They follow from how many pixels change while the camera turns. A thing goes back to the model for afar 15 % farther off than it left it, so nothing changes to and fro.
- Doors, flaps, lamps and displays stand alike in both models. Outline and outage colours know both.
- The shadow is that of the model for afar at any distance, or each change would have the maps of the sun drawn again: `SHADOW_LAYER` holds what throws a shadow and is not drawn.
- Screen doors and ticket machines are instanced (`many.ts`): one draw for each part of a model, however many stand there.
- The shader programs of the models for close by are made before one of them is drawn.

A missing manifest (404) means the placeholder scene; a download that fails or brings nothing for 30 s means the error on
the loading screen (or the chip) with "Coba lagi", which asks only for what is missing.

Without the assets repo, or with LFS pointers instead of binaries, the manifest fetch fails and the viewer shows a
placeholder scene with the same IDs, a chip on screen that says so and a console warning (`assetsMode: 'placeholder'`).
Everything still works, so a fresh clone runs alone (NFR-17).

CI runs placeholder mode only. The NFR-02 payload check and the real-asset visuals are verified locally with `../assets`
present, not in CI.

## What is solid

`src/obstacles/` knows what nobody can walk or fly through, in the street and on both floors of the station: flat outlines with a height from and to. It draws
nothing and knows no scene. The station comes from the tables of `layout.ts` (`stationObstacles.ts`; the few sizes that only the model has stand at its top), the street from the pieces it is drawn
with, its lamps, its trees and the outlines of the buildings (`streetObstacles.ts`). The street part is made when somebody asks for it: about 0.5 s of work on an M1, in slices of 8 ms between two
pictures. Longer are the bus station and the houses of the entrances (up to 60 ms each, as when the street is drawn) and `add`, which puts all of it in at once (27 ms).

| Question | Answer (`obstacles.ts`) |
|---|---|
| Is there room here for somebody so wide and so tall? | `inTheWay`: what stands in the way, or `null` |
| How far does one get, and where does one slide along? | `walk`: along walls and round corners, up steps of 0.2 m, down 0.25 m, never over an edge. `reach`: how far something round gets on a straight way, for a camera or a thing that flies |
| How high is the ground? | `ground`: each step of a stair and every place of an escalator has its own height; −Infinity over a hole |

- What opens has a name of its own, and stands open while that name is in `open`: `GATE-1 0` … (lanes from the lowest z on), `side exit 0` …, `bus gates 0` …, `PSD-1 0` … `PSD-1 23`
  (from the south), `LFT-1 8 +` (the lift, the height of the floor, the side of its door).
- What is there only now goes into `passing`: people, those in wheelchairs too, and vehicles. `vehiclesNow` has everybody on the road, as large as his model. Who is in it himself names his own outline as
  `self`, or he is pushed out of himself.
- Leaves, flowers, litter and water give way, and so does the outermost part of a crown.
- Test, both ways, for the station and the street: whatever shows between 0.3 and 1.8 m over a floor is in the module, and along everything in the module something shows. The street test goes over the triangles themselves. CI has no
  station models, so `drawn.json` holds the fields of 10 cm in which they show something. After a change of a place or a size in the station make it anew, from a mock build with the real assets:
  `node scripts/drawn.ts <address of the preview>`.
- The train at a platform is a list of its own (`trainObstacles.ts`): floor, walls, benches, glass screens and poles of its six cars, with doors named `TRAIN-1` and `TRAIN-2`. Its sizes are those of the model.
- Not in it: people, where the car of a lift is, and the 24 signs that hang from about 2.5 m over a floor up. Ceilings and the thickness of walls are read off the model by eye (`assumption`).
- Not exact: on an escalator the ground is the line over the front edges of the steps, up to 0.23 m over the step one sees. The trunk of a palm bends up to 0.3 m out of its straight post.

## Those who walk along

People walk on both pavements, to the entrances and from them, and through the hall: the check, a gate that opens for them, stairs and escalators. They are decoration, not data (`assumption`), like
the traffic. On the platforms the published number decides who comes and who goes ("On the platforms", below).

| File (`src/crowd/`) | What it knows |
|---|---|
| `journeys.ts` | The 15 ways, and on which second somebody sets out on each. A way is a list of places, flights of stairs and waits |
| `walk.ts` | Of one way: where somebody is so many seconds after he set out, which way he looks, and where in his step he is. On stairs each foot has its own tread; on an escalator he stands on a step and goes along with it, because both go by the same clock |
| `passers.ts` | Who is under way now: all places of the timetable in both rush hours, a quarter at 05:00 and a fifth at 23:32 (`SHARE`, `assumption`), half as many on a phone. It is decided when somebody sets out, and then he walks to the end. Nobody sets out whose escalator or gate line is out of service, or who would still be there when the station closes |
| `walking.ts` | Draws them: one mesh for each figure and size, bent by the shader as the people of the car-free Sunday are. An escalator that stops under somebody is climbed on foot |
| `../scene/gateLanes.ts` | Which lanes of the gates stand open for them; `Gates.tsx` moves the flaps |

- **Nobody meets anybody.** Nobody looks out for others: the timetable is made so that with every place taken two people never come nearer than 0.6 m, and it repeats every 24 s. `journeys.test.ts` proves it over ten
  minutes, and that every way keeps clear of what is solid, of those who stand and, by a metre, of the camera of each named view. A timetable costs nothing while it runs, and what is proven once stays so.
- **To change a way:** change its places in `journeys.ts` and run the test. It names the two ways that now come too near each other; another `first` for one of them (whole times of 0.8 s, one round of an
  escalator's steps) mostly solves that. `Paths` in `obstacles/route.ts` finds a way round everything from one place to another.
- **Where ways begin and end:** behind the houses in the south, at the end of the pavement in the north, and on the stairs between hall and platform, 5.6 m up. From the hall one sees down to there, so everybody
  comes softly in his first second and goes in his last one (`ENDS_S`). From the platform none of them is drawn. In the overview, which sees all floors at once, they fade over 0.9 m of the stairs, and under a
  flat cut before it slices them. A clock that runs faster than real time, or jumps, changes who is there within 0.6 s.
- Everybody keeps left, on stairs and escalators too. No escalator runs down, so whoever goes down takes the stairs beside it. At Entrance D there is only an escalator, so people only leave there, and nobody uses C.
- Whoever comes nearer than 0.8 m to the camera dissolves grain by grain, so nobody walks through it in the cinematic.
- For people who ask for less motion they stand still where they are at one moment.
- Limits: when a gate line fails, whoever has set out already still walks through it, and its flaps open for him, up to five minutes
  later. On a landing of the stairs the standing foot slips by about 5 cm at each step. No one walks on the pavements while the streets are not there (`?world=0`). Whoever only walks along holds no phone.

### On the platforms

When the number of a platform rises while a train lets people off (`doors_open`), the new ones come out of its doors: first those who stand there, up to six at each (never where they close the way for those who get on), then a few from farther inside. Each
walks to a free place before the stair that is nearest to his door, and stands there. At any other time the new ones come down a stair and walk to a free place.

When the number falls while a train takes people (`boarding`), those who have waited get on: they walk through the nearest open door and stand in the car. Once none of them is left, and whenever no train
takes people, somebody goes up, first who has got off and stands nearest to a stair. For a full train the two escalators and STR-P3 are too few, so those who got off also climb the stairs beside the
escalators. The simulator counts each of them for 90 s, longer while a stair or an escalator is out of service; here that shows in the number alone, and nobody has a clock of his own.

In the rush hours somebody walks along about every 12 s from one stair to another one, on a phone every 24 s, but nobody sets out for that while people get off. That is decoration and not in the number
(`assumption`).

| File | What it knows |
|---|---|
| `platformLife.ts` | Who waits, who comes and who goes. A way is found when somebody sets out (`Paths`), round everything solid and round everybody who stands. He sets out as soon as nobody who is under way will come nearer to him than 0.6 m, up to 8 s later: whoever comes is out of sight until then. In a picture one way is looked for, about 1 ms, seldom 10; under ten pictures a second more |
| `platforms.ts` | When people come and go on foot: at 1×, while one sees the platform and the station is open. Else they come and go softly where they stand ("People come and go"). After a jump in time, a quarter of a minute without a message or two seconds without a picture, everybody stands there at once |
| `standing.ts` | The places of a platform in the order in which they are taken. `platforms.ts` changes it, `Crowd.tsx` draws people at the first so many. On the next ones stand those who have got off: `walking.ts` draws them, and `Crowd.tsx` only the rings under them |
| `trainsNow` in `../trains/Trains.tsx` | Which train is at each platform, how far its doors stand open, and its state and load. From the load of a train that comes follows how many stand at its doors: 1,950 people are a full one, 100 a full platform (`assumption`, as the simulator has it) |

- **The number is right at every moment.** Whoever is on his way to his place counts, whoever is on his way to the train or to a stair does not. In the recordings it is right within the second of the message. Who
  gets off counts from the message on that has him: he sets out 0.3 to 0.7 s later on average, one of 595 only after 39 s, when others closed all ways from his door. The stairs take about five people a second: 40 more at once are all on their way after 4 s, 140 more after half a minute.
- `platformLife.test.ts` plays four times ten minutes of the recordings, also the fullest trains, and looks five times a second: nobody is in anything solid or in a door that is not open, nobody comes nearer than 0.59 m to somebody who walks or
  0.45 m to somebody who stands or 1 m to the eye of a view, and nobody comes or goes on the floor or where the view of the platform sees him. From no place on the platform one sees somebody begin halfway up a stair. `walking.test.ts` follows everybody who is drawn, from the stair to his place and into the train, and out of it.
- **In one frame somebody either stands or walks.** The camera moves first (−0.5), then the trains (−0.3), then those who walk (−0.2), then the rest. Both drawings take the place where he waits for his habits, so he breathes on
  in the same pose. He puts his phone away before he goes and takes it out once he stands there.
- From the platform one sees them on the stairs as high up as the ceiling lets one look, and those of the hall are not drawn. From over it, and in the overview, they fade before those of the hall begin.
- A stair or an escalator that is out of service is taken by nobody who has not set out yet; who comes while all three stairs are, comes softly.
- Limits: whoever is not through a door when it shuts goes softly, and so does whoever finds no way for 8 s (never in the recordings). Whoever is on his way to an escalator when it stops still climbs it, up to
  20 s later. Whoever stands throws the shadow of the lamps of the station and whoever walks does not, so a patch of floor beside him gets lighter or darker by up to 22 of 255 when he sets out or arrives. The windows of the train show
  its car without the people, so one sees those who got on by the open doors and from within only. The people of the hall and those of the platforms are two sets that end on the stairs: somebody who stood on a stair would see it.

## Interpretations

Choices the viewer makes where the PRD or contract leaves room. Values marked `assumption` have no
public source.

| Topic | Decision | Basis |
|---|---|---|
| Track geometry | Train consist centre `x = STOP_POSITION_M − position_m` with `STOP_POSITION_M = 150` (`assumption`, mirrors the simulator `stop_position_m`); increasing `position_m` is toward Lebak Bulus = south = −X | contract `Train.position_m`, simulator `internal/config/assumptions.json`, assets frame +X north |
| Track sides | Track 1 = PSD-1 side (z −6.6, west); track 2 = PSD-2 (z +6.6, east). Track 1 = west is what the signs on the real platform show: public photos of [2019](https://commons.wikimedia.org/?curid=77538062) and [2025](https://commons.wikimedia.org/?curid=202444636), and OpenStreetMap | shell anchors PSD-1 z −5, PSD-2 z +5; `params/shell.yaml` `track.centre_offset` 6.6 |
| Braking and pulling away | The simulator publishes the last 300 m to the stop in 40 s and the first 300 m from it in 30 s, each at one speed, and `TrainInterpolator` goes evenly between two messages. Only what is drawn bends (`drawnX`), with 0.8 m/s² both ways (`assumption`): a train comes in at 8.7 m/s and brakes over the last 47 m in 10.8 s; it pulls away over 126 m in 17.8 s up to 14.2 m/s. At the stop and 300 m from it the drawn and the published place are one, so nothing jumps; in between the drawn train is nearer to the stop, by at most 35 m on the way in and 63 m on the way out. Everything that goes by a drawn train (doors, pick point, popup, focus) goes with it | owner, batch A8.1; simulator `internal/config/assumptions.json` (`arriving_start_m`, `arriving_s`, `departed_m`, `departed_after_s`) |
| Consist | 6 cars, origins at x = 50, 30, 10, −10, −30, −50 (consist frame); `ratangga-head` at +50 (nose +X), `ratangga-middle` ×4, `ratangga-head` rotated 180° at −50; y = −1.15; track 2 consist rotated 180° about Y so doors face the platform | assets README "Stopping datum", `tools/preview/placements.json` |
| Lamps of a train | White ones lead, red ones follow, the others are dark (`lamps.ts`). The ends change when people begin to get on, because the station is the terminus and both trains leave the way they came. Painted round the train, one draw for each: a soft disc of light over each lit lamp, as at the street lamps, light on 18 m of track before the white ones and on 7 m behind the red ones, and on the slab, below the rails, the dark under the train, without which it seems to hover. When the lamps change, and how strong all of this is, is an `assumption` | batch A10 |
| Windows of a train | The panes are shut, but one looks through them into the lit car (`windows.ts`): their shader follows the look of the camera to the far wall, the floor or the ceiling and paints there what the model has, wall, windows with the light of the other side, seats, doors, poles and lamps. Through the windscreen it paints the cab, with nobody in it and no light on. That costs no draw and works from any distance, while the model of the inside is drawn only with the doors open or the camera near; there the same shader lights the windows from inside and mirrors the car in the floor. People are not in it. The glass at the ends of the benches is clear, or the saloon would be hidden behind it when the doors stand open | batch A10 |
| Visibility | A consist is hidden when its centre is more than 60 m (half a consist) past an end wall of the box, x −256.8…143.2; train materials clip at the end walls | shell.yaml `box` (length 400, centre_x −56.8) |
| Doors | A train's doors and the screen doors of its track move as one (`Trains.tsx`): open while it is `doors_open` or `boarding`, over 2.2 s (owner, batch A8.1), from 11× on in less, 24 simulated seconds (at once under reduced motion). They start when the drawn train stands still, one message after the state changes (about 1 s at 1×). A train on its way has them shut: they close in the 30 simulated seconds before it leaves, and at once when messages are missing (a break in the stream, a jump). `TrainDoors.test.tsx` plays the whole recording, and the live stream at 1×, 45× and 60×, and fails if a train moves with a door open | VIEW-03; owner decision 2026-12-23 |
| Station glass | The glass of the station files (`mat.psd-glass`: pale, 25 %) hides the train behind a shut screen door. `setLook` (`useStationAssets.ts`) gives it the look of `MATERIAL_TOKENS.glass` when a file comes in (`#2A3237` at 12 %, roughness as in the file): the shell (railings and fences of the hall, ticket offices, shops, stairs of the entrances) and the escalators. Panes that have colours of their own keep them: those of the screen doors are clear, with a frosted stripe at eye height. They are closed all round, so only their front is drawn: from both sides each would count twice, a grey film. The lifts have a cool tint (`liftGlass`, `#6E8F9A` at 25 %): clear, one sees only the bars of a shaft. The flaps of the gates and the fences beside the bus gates keep the pale glass: clear, the flaps look like a shadow on the floor and the fences like an empty frame. All of it mirrors as strongly as glass does (`glass.ts`): three.js weakens the reflection on a clear material as much as its colour. The panes of the houses over the entrances are made here (`entranceHouses.ts`) and stay as they are: clear, their walls seem to be missing | owner, batches A8.2 and A10 |
| Crowd count | Markers per side = `min(600, max(waiting, round(occupancy × CROWD_FULL)))` with `CROWD_FULL = 150` (`assumption`). The PRD VIEW-04 wording says proportional to waiting; the fixture reaches `crowded` (occupancy 1.0) with only 12 waiting because occupancy includes alighting passengers, so occupancy keeps density consistent with the level colour. Needs a PRD/simulator decision | PRD VIEW-04, fixture |
| Places on a platform | Everybody has a place of his own (`crowdSlots`): at least 0.45 m between the middles of two people, also for those who come or go, and 0.7 m, as in the hall, while no more are there than fill the platform (`CROWD_FULL`): at 0.45 m arms still go into each other. People wait behind the yellow line, as far from it as from a wall or a column (0.35 m, `assumption`). Everybody wants a random place along the platform, so they stand evenly along it; who finds no room there looks farther and farther away. The seed is chosen by eye: with it nobody stands large before the camera in a named view or a film | owner, batch A7.10 |
| People come and go | A platform has a fixed list of places in mixed order, and people stand on the first so many of them. At 1× they come and go on foot, by the stairs and the doors of the train ("On the platforms"). The simulation raises the number while people get off and lowers it when they have left the platform, and so they do here, as the owner asked. While the clock runs faster, those who come or go are drawn with see-through copies of the materials for 0.4 s (`CHANGE_MS`, `assumption`, by eye), where they stand. Their shadow comes and goes in the middle of it. They are drawn after the glass of the screen doors, seen from the track before it: somebody half see-through keeps out what is drawn behind him later, so a pane behind him would be missing in him, and a pane before him has to be drawn over him. A count that arrives meanwhile waits for the end, so at 60× they come in groups. All of them stand there at once in the first picture, after a jump in time (`rebuilt`) and under reduced motion. Each platform keeps its copies, because three throws a shader away with its last material and would build it again while a train stands there | owner, batches A7.9 and A10 |
| Who stands where | Six figures share all places (`crowdLook`): place after place gets the figure whose nearest double among the places before it is farthest away, and the seeded chance decides a tie. So no two of a kind stand within 2 m of each other while up to 80 people wait at a track, and none in the hall (nearest 5.1 m) or at Entrance A (8.5 m). In the hall the guards, who are the office man in other clothes, and the people at the security checks keep their figures and count. On a platform as full as the simulation makes it (150 at a track) a few stand 1.7 m apart | owner, batch A8.1 |
| Those who stand | 120 on the concourse, two at each security check there and 11 at Entrance A (`ENTRANCE_PEOPLE`: pavement, steps, under the canopy), all `assumption`. Others walk past them ("Those who walk along"). Nobody stands within 1.5 m of the head or the foot of an escalator or a stair, nor in a lane of the gates, on any floor or on the street (`crowdMath.test.ts` asks all of them; indoors it is 2.5 m, before the stairs of the platform 4.5 m). The ones at the entrance are drawn only with the street. When the station is closed none of them is there | owner, batches A3, A8 and A10 |
| They are alive | They breathe, shift their weight and turn their heads, each in a time of its own that follows from his place, and about a third look at a phone in the right hand; the guards and the people round the checks have none. The graphics chip works it out from the parts of the body in the figure files (`_PART`, `living.ts`), so it costs the page nothing. The feet stay where they are, and the rings round them fit. For people who ask for less motion they stand still | owner, batch A10 |
| Skin and faces | On the pictures of the figures the skin is orange as on a toy. The shader gives it one brown hue, as light or dark as the picture has it, and makes skin and cloth matt. It also mends the pictures: eyes, brows and a mouth for the office man and the woman in the scarf, who have none, and for the other woman, whose eyes are smeared; skin under the sleeves where the white of the cloth runs down the arm; a hole in the front of the office man's shirt. Who sits in a wheelchair has a bald head without a face in the file: here he gets skin, hair and a face, and turns his head | owner, batch A10 |
| Facility names | From the catalog (`facility.name` = "{type} {n}, {level}"), same keys as the dashboard; no REST call | dashboard parity (VIEW-07 "values equal the dashboard") |
| Next departure | `Platform.next_departure` from the stream; no REST timetable | contract |
| Splash | Shown on every load (it is the loading screen): the mark draws itself in 2.4 s, then a dot runs along the track until the first view is ready, a 200 ms fade, then the fly-in. No time limit, not skippable. The drawing is inline SVG in `index.html`, moved by CSS (`.splash-mark` in `app.css`), so it shows with the first paint; `src/splash/Mark.tsx` goes on with it where it stands. Reduced motion: the drawing whole and at rest, plus progress bar | DESIGN "Splash" Duration (viewer) row |
| Assets absent | Manifest answers 404 or is not valid: placeholder scene (same IDs), console warning, test hook `assetsMode: 'placeholder'` | NFR-17 fresh clone |
| Facilities | The 20 IDs of contract 0.2.0: 6 escalators (ESC-C1..C4, ESC-P1..P2), 7 stairs (STR-C1..C4, STR-P1..P3), 3 lifts (LFT-1..3), 2 ticket gate lines, 2 sets of screen doors; Entrance C's stair has no ID. Manifest props `escalator` (ESC-P), `escalator-concourse` (ESC-C), `lift` (LFT-1, door side −X by the anchor's −90°) and `lift-street` (LFT-2, LFT-3). Lift cars stay at the lower landing. Entrances are part of the shell (layout v2); positions `assumption` until the owner site check. Placeholder mode draws primitives in the same convention | assets README "Manifest contract" |
| Bus gates | Before the stair of Entrance C one pays for the bus: three low cabinets, each with a turnstile on the left, between two glass fences (`src/scene/BusGates.tsx`), as on two free photos of November 2022 ([125985077](https://commons.wikimedia.org/?curid=125985077), [125985078](https://commons.wikimedia.org/?curid=125985078), CC0), without the stickers on them. Sizes read from the photos; the place is an `assumption`: straight before the stair, because ours has no landing where the real one turns. They have no ID and no state | public photos |
| Security checks | Before each gate line people walk through a metal detector while their bag goes through a machine beside it (`src/scene/SecurityChecks.tsx`; who walks through it is in "Those who walk along"). Three things are public: MRT Jakarta checks bags by X-ray at every station ([MRT Jakarta on X, 6 October 2025](https://x.com/mrtjakarta/status/1975110698423202081)), it has done so since May 2022 ([kompas.com, 13 January 2023](https://www.kompas.com/tren/read/2023/01/13/173000765/ramai-soal-antrean-panjang-x-ray-stasiun-mrt-jakarta-apa-tujuannya-)), and every station has walk-through detectors too, at Dukuh Atas with the check in the hall before the gates ([study of the polytechnic PTDI-STTD, 2023](https://digilib.ptdisttd.ac.id/5417/)). Place, form and sizes here are an `assumption`, looked at in the viewer. The set is made in code from the steel and the black of the gates; the second one is the first with everything turned by 180° on its place. No lettering, no ID and no state: a click on it does what one on the floor does. It keeps 0.6 m off the guide strips and leaves 1.5 m free to the ticket machines, the counters and the wide gates (`SecurityChecks.test.tsx`). A small suitcase and a backpack go through in turn, never the same one at both checks, at 0.2 m/s, in real time as the steps of the escalators, because at 60× they would only flicker; they stand while the simulation is paused, and under reduced motion the suitcase waits at the end of the belt before GATE-1 and the backpack before GATE-2. The guard is the office man, his clothes darkened in the shader | public sources; owner, batches A7.8 and A7.9 |
| Side exit | Halfway along the side fence of the paid area (z −7.2) stand three gates and a wide one, for leaving only: the models of the gate lines, turned so that one walks west into the free passage. They stand inside the paid area and end flush with the rail of the fence, so the passage keeps its width; the opening in the fence and the sign "Keluar / Exit" over it are in the station files (`SIDE_EXIT` in `src/scene/layout.ts` mirrors `placements.json`). No ID and no state, a click on them does what one on the floor does, and they share a mesh for each material with the bus gates (`PlainGates`). The two outer flaps are left out, because they close no lane. The crowd keeps 1.5 m off them on every side, so whoever walks out finds the floor behind the lanes free. The owner chose the place by eye; place and number are an `assumption` | owner, batch A7.8 |
| Sorted bins | Two of them, against the wall before the ticket machines in the south and on the east wall of the passage from Entrance B (`src/scene/SortedBins.tsx`): one steel body, 1.80 × 0.46 × 1.02 m, with four doors, from left to right green for organic waste with a square flap, yellow for what can be recycled with a round hole, red for hazardous waste with a small round hole and grey for the rest with a flat slot, and over them a sign in both languages, whatever the page speaks. The four kinds and their colours are those of the governor's instruction 5 of 2026, in force since 10 May 2026, as the press reports it ([Detik](https://news.detik.com/berita/d-8484485/jakarta-wajibkan-pilah-sampah-ini-4-jenis-dan-pengolahannya), [HaiJakarta](https://haijakarta.id/jakarta-resmi-wajibkan-pemilahan-sampah-mulai-dari-rumah-simak-aturan-lengkapnya/)); its own text was not found, and no known photo shows a bin in this station. Places, sizes and shades are an `assumption`, looked at in the viewer. The shades are dark because the lamps of the hall make them about twice as bright: in the south the words have 4.6 to 9.7 : 1 on them in the picture, at any hour. In the passage, where all that has no light map takes the light of the sky, they have 7.2 to 8.9 : 1 by day, but only 3.9 to 5.6 at 18:05 and 2.4 to 3.2 at 20:15. People leave 1 m free before them. Made in code from the steel of the gates and one picture for all that is painted, two draws, once the furniture is there. They have no ID and no state, and take the place of the grey bins in the hall and on the platform; the one before Entrance B is still there | public sources; owner, batch A7.10 |
| Column heads | Round the head of every column of the platform lies a flat square plate in the ceiling, 1.56 × 1.56 m, with a dark joint about 1 cm wide round it, as two public photos show it ([30 March 2019](https://railtravelstation.com/mrt-jakarta-bundaran-hi-to-lebak-bulus-grab-by-ratangga-train/), [29 January 2025](https://commons.wikimedia.org/wiki/File:Bundaran_HI_MRT_Station_Platform.jpg)). The size is read off them (`assumption`). It lies 1 cm under what is round it: the blades end on it, and where our ceiling has none, over the openings to the concourse (eight of the 24 columns), it lies 1 cm under the bare ceiling. Beside the stairs it ends at the wall round them (`COLUMN_HEADS` in `src/scene/layout.ts`). All of them are one mesh in the material of the ceiling and each takes one value of its light map: next to the light row, where it is as light as the blades look from below, or farther out, where it is like the bare ceiling. So they look like what is round them, as on the photos, and dim with the ceiling when the station closes; the sides take the shade between the blades, which makes the joint (`src/scene/ColumnHeads.tsx`). They come with the light maps, after the first picture, so that they do not hold it up. The thin ring of light round the column in the photos is left out | public photos; owner, batch A7.10 |
| Alert toasts | `toastQueue` raises a toast again when a cleared alert becomes active again. An alert already over when the viewer first sees it (the history of a recording) goes to the bell only | VIEW-10 alerts; a repeat incident must be visible |
| Reduced motion | Escalator steps and handrails stop under reduced motion, and people come to a platform and go at once | `prefers-reduced-motion` |
| Escalator steps and handrails | Steps are one instanced mesh per escalator, inside its prop, so the outage glow includes them. The selection outline leaves them out and goes round a flat band along their way (`outlineBand`), because it shows hidden edges and the risers of the level steps reach 0.23 m under the floor. The steps ride `stepPitch` apart along the `path` in the extras of the `-steps` node: from under the lower landing plate, two level steps, round a bend, up, round a bend, two level steps, under the upper plate. Each escalator scrolls its own copy of the `-handrails` base-colour map along U at `STEP_SPEED_MPS × uPerMetre` (node extras), in step with the steps; both stop when the escalator is out of service. The ribs are a texture whose smaller copies turn plain before a rib gets finer than two pixels: no moiré, and no shader of their own. The amber lamps beside the combs dim with the station from 00:00 to 05:00 | assets `docs/specification.md` "Moving escalator steps", VIEW-09; owner, batch A7.10 |
| Outage markers | Depth-tested: walls, slabs and props hide a marker (owner review). Escalators and stairs carry it 2.1 m above the lower landing, under the ceiling, 1.5 m in from the end, not over the truss (on the floor "Concourse" at their upper end); a lift 1.75 m before its door and a gate line over the gates on one side of its ticket office, because in the car or the office nobody sees it; screen doors over their middle. Beside a wall it is smaller, or the wall would cut its ring: 0.76 of its size over the escalators of the platform, 0.95 over STR-P1 and STR-P2 (`markerScale`). The `Insiden` view frames the demo incident (ESC-P2) and its toast flies there | owner review |
| Popover of a stair or an escalator | It hangs on the middle of the flight, as every popover on the middle of its object. Where that is out of the picture, as over the foot of ESC-P2 on an upright phone, it hangs on the nearest part of the flight that shows, so it keeps its dot and its line (`projectPickPoint`) | DESIGN "Object popover" |
| Crowd rings | The crowd-level ring under each platform figure shows only while that platform is selected, thin and at 55 % opacity; the crowd labels always carry the level | owner review |
| Interior clear colour | Inside the shell the clear colour is `mat.wall-white`; the cutaway keeps the page colour. The parts of `shell.glb` that meet share one grid of 6.25 mm (`assets`, `sharedGrid`), so no slit opens between them; where the corner of one face lies on the edge of another a single pixel can still show, and in a dark colour it reads as a crack (owner review) | assets dist `KHR_mesh_quantization` |
| HUD clock | One clock, the stream's `sim_time` as `07.08.58 WIB` / `07:08:58 WIB`; the viewer never reads the device clock. A chip always names the mode (`Waktu nyata`, `Rekaman jam sibuk`, `Rekaman` in mock mode, `Dijeda`, `Simulasi N×`); N is the rate on screen: the simulation multiplier, times `mockRate` in a recording | DESIGN "Clock" |
| Side-by-side window | From 720 px wide the viewer is supported beside the dashboard (an exception to NFR-20's 1280 px floor). Below an aspect of 16:10 the vertical field of view widens so that the presets keep what 1280×800 shows from side to side (86° at 720×900, at most 89°; upright phones have their own angle, below). The header stays one row: the station name goes below 1200 px, the wordmark below 900 px | PRD Demo script steps 3–6 |
| Views in the hall and on the platform | Plans of the second bake and of the walls round the stairs (batches A7.6 and A7.7, `assumption`, by eye). `Concourse`: at the head of ESC-P1, over the first opening to the GATE-1 line on both sides of its office, on an upright phone nearer, to the office and the gates beside it; its target is 6 m off, for room to zoom in, which the tour invites to do there. `Peron`: before the foot of ESC-P1, along the lane between the columns and the screen doors of track 1. Paid area: the GATE-1 line from outside, since batch A7.8 from beside the security check, which stands before the place it had. `Cek keamanan`: that check from the gates, because from there one sees who comes through the detector and the bag that comes out of the machine; on an upright phone from farther off, over the gates, so that the detector stands between the toolbar and the floor switch. `Bangku peron`: along the row of four benches in the south from beside the first one, on an upright phone from the south end of the row, where all four fit in (their shape is that of a photo of 30 March 2019, which also shows the one in the north; the page is named in `../assets/params/props.yaml`, `platform-bench`; number and distance of the four are an `assumption`). `Gate keluar samping`: the gates of the side exit and the sign over them, from the paid area, between the columns and the railing of the way down; on an upright phone from the other side of that way, where all of them fit in and the sign is clear of the floor switch, in low windows too. `Lift & kursi roda`: the south door of LFT-1 and who waits before it, from the lane of track 2, because from the other one they stand against the light; on an upright phone from that one all the same, or the floor switch covers the door, and so that both who wait show between the switch and the sheet. `Insiden` (in the menu "Ke insiden aktif"): the open front of ESC-P2 and its stair from between the south group and theirs, the one place from which no column and no wall stands before the outage marker, from the side of the stair, so that the foot of the escalator and the platform show too, with room to come nearer and to step back; on an upright phone turned less, so that the marker is free of the toolbar and the floor switch. All but these two stand on the side of track 1: a flight leaves over the trackway beside its eye, and in the east it would pass through the way in of D and E there (not from the lift view: they end 3.1 m south of its eye); one along the lane stays on the platform. From each a press turns a whole step to both sides, and one of "−" leaves the eye in its room, but for `Peron` on a phone (11° to the left, screen doors); a test holds both. The entrances A to E have new places since the light of 2026-12-25: the foot of the way up and, but for B, its top with daylight (at C the underside of the bus station, and its gates in front); on an upright phone B from the side and A and E turned a little to the escalator. Scissors is `proposed` | assets `params/shell.yaml`, VIEW-11 |
| Overview cutaway ("Semua") | Overview eye (−150, 60, −55), target (−56.8, 6, 0). `SHELL-baffles`, `SHELL-concourse-ceiling`, `SHELL-platform-ceiling`, `SHELL-column-heads`, `SHELL-led-strips`, `SHELL-passage-ceiling` and `SHELL-street` are hidden; `SHELL-concourse-floor`, `SHELL-concourse-walls`, `SHELL-platform-walls`, `SHELL-passage-floor`, `SHELL-passage-walls`, `SHELL-concourse-columns`, `SHELL-wells` and `SHELL-tactile` are at opacity 0.12 without depth write; the columns of the platform stay solid. It is on for every flight and while the eye is outside the two levels; inside the concourse or platform level the shell is solid, and with one floor chosen the lists of that floor hold ("Floors" above). On the stairs and escalators between two levels the view stays as it was: solid for an eye that comes down from the concourse, open for one that looks at a floor from above. A cut there is solid (`__viewer.look()` without a floor, as for every picture of a film). Hidden and ghosted parts do not block picking, nor do the thin rails of `SHELL-steel` in any view. Escalators and stairs pick on their side profile, not their whole box. The railings round the voids and street wells (in `SHELL-steel` and `SHELL-glass`) are left out too, the stairs keep their handrails and balustrades | owner review; picking must work in it |
| Street and sky | `SHELL-street` (canopies of the entrances, pavement, road) and the sky dome are drawn only when the eye is on the pavement by A or B or on the median by C (`streetAt`: x −206…−118, z −45…−2; x 5…62, z −65…−2; x −170…−112, z −14…14; y 18.7…21.5) or in an entrance passage, and from above on the floor "Jalan"; never on the concourse or the platform and never in the cutaway (the road covers the box from above). View "Pintu masuk A, jalan" stands where people come from the crossing, with the bicycle rack at the left in front and the steps behind it (owner; the exact place is an `assumption`, by eye). The rack shows whole over the chart of the trains and over the sheet of a phone, and `entranceHouses.test.ts` holds it in nine windows; in a window lower than about 640 px they cover part of it. An upright phone looks straight along the pavement, or the floor switch would lie over the entrance; "Pintu masuk B, jalan" shows the whole front of the house from the road (`assumption`, by eye). The sky dome alone also stands round the cutaway overview (below) | assets handoff batch 3 |
| Overview sky | In the cutaway the sky dome of the current `sim_time` replaces the plain void (the void shows only before the first clock message); its gradient spans the lower half too, since the overview looks down, and it has colours of its own, without clouds and without the pale air of the city (`backdrop` in `timeOfDay.ts`). The station keeps its own indoor light (no sun, no second shadow light); the dome's colours change at most once per simulated minute. In the dark theme it leans 60 % toward the page colour (`assumption`) | DESIGN "3D look", "Theme" |
| "Dalam kereta" view | Views menu, Detail group (no key): eye (18.5, 1.6, ∓7.1) in the middle car at x 0…20 of the train docked on track 1 (else track 2), looking along the car at its open platform-side doors and end screens; a docked consist always stands centred on x 0 (`STOP_POSITION_M`). Disabled, with the reason under it, while no train stands with its doors open; when the train leaves the camera stays where it was | DESIGN "3D look" |
| Door side | Only the platform-side leaves move: `platformSide()` (track 1 west of the island, track 2 east, the trailing head car turned π) agrees with the assets' `sideNormal` extras turned into world space for all six cars on both tracks (unit test); end-screen glass `interior.screen_glass` stays transparent, no depth write, no shadow (e2e) | assets handoff batch 4 |
| Time of day (D1) | Sun, hemisphere and a gradient sky dome follow the stream's `sim_time` (one clock), recomputed once per simulated minute, outdoors (the sky also in the cutaway overview): sunrise 05:40, sunset 17:50 WIB, phases from public sunrise / sunset times, colours and strengths `assumption`. The sun itself stands where it does over Jakarta at that hour on the day the message was made (`sunAt`, `dayOfYear`): in December it comes from the south, in June from the north, and it rises and sets up to half an hour before or after those two hours. Outdoors the station's one light becomes the sun, and "Shadows of the sun" says what it draws. On the way down to a passage the light from all sides turns into that of the station. Indoors nothing changes except 00:00–05:00, when lightmaps and emissive strips run at 0.85. Theme option "Ikuti siang/malam simulasi" (off by default) is light from sunrise to sunset | DESIGN "Theme", "Clock" |
| Indoor shadows | The shell throws no shadow, or the platform would lie in that of the concourse floor, and one shadow map serves all floors. So only what stands between two heights throws one (`castBetween`): from the rails to the concourse floor on the platform and in the overview, from the platform ceiling to the street on the concourse. The platform seen from the concourse, through an escalator opening, has no shadows. For the platform the map lies along the tracks, or the shadow of a train would have teeth. That one light throws next to nothing at the foot of a thing, so gates, lifts and ticket machines have a soft dark patch there, one draw for each floor (`FootShades.tsx`, by eye) | owner, 2026-12-23; batch A10 |
| Floors that mirror their room | The floors of the hall and of the platform mirror the lamps and the walls of their own room, and nothing else (`FloorMirror.tsx`). Each has one picture of it, taken in the browser once the lightmaps are there, one room a frame, without people, trains, columns and loose things, and with the screen doors as they stand at that moment. Nothing waits for it, and it comes in over 0.6 s. In it the lamps are 13 times as bright as they are drawn, because a real lamp is far brighter than a screen can show; all else has a strength of 0.6, or the floors get pale. Steel and glass are matt in it: they would show the light panels of the environment, up to 20 times as bright as white, and the sill of an open screen door lay on the floor as a white patch. The reflection is bent to a box: the walls of the hall at the height of its straight lamps, with the corridor beyond GATE-1, to which it is open; the platform from screen door to screen door. Along the platform the ceiling is the same everywhere, so its picture goes along with the place that mirrors it; the doors repeat every 5 m, their pitch, and halfway from one pair to the next one picture passes softly into the other, or a seam would show. Each tile leans by up to 0.3°, so that the streaks of light break at the joints. The one light of the station leaves no spot on these floors, because it is no lamp. Nothing is mirrored where a view opens the ceiling, nor in the passages: there the gloss fades beside the hall, over 3 m, and over 12 m along the corridor. The dark bands in the floor have no lightmap and stay matt. From 00:00 to 05:00 it dims with the lightmaps. The tiles of the platform, 0.6 × 0.6 m as in a public photo of [2025](https://commons.wikimedia.org/wiki/File:Bundaran_HI_MRT_Station_Platform.jpg), are made in the shader too, on the same grid as those of the hall. Gloss and strengths are an `assumption`, by eye | owner, batch A7.10 |
| Steel that mirrors its room | The trains, the screen doors with their beams and the ticket machines mirror the picture that the floor of their room has (`mirrorPlatform`, `mirrorHall` in `FloorMirror.tsx`). Before it is there, and for all else, it is the environment, whose lamps are as large as a car: they made a train white in one place and black in the next. The picture shows no trains and no people, so none is seen in the steel. How bright it is, is an `assumption`, by eye | batch A10 |
| Used walls of the station | The walls and columns of the hall and the platform have joints of 8 mm (level at 1.2 and 2.4 m, upright every 1.2 m along a wall), panels of slightly different tone, a dark skirting of 11 cm and scuffs up to the hip (`usedWalls.ts`; `assumption`, by eye). Only the shader draws them, from the place in the room: geometry, UVs and lightmaps are those of `assets`. In measure, because it is a well-kept station; no crack and nothing broken |
| Shadows of the sun | On the street everything that stands throws a shadow and takes one. Three maps make them (`sunMaps.ts`), because one cannot hold a tower and a spoke: one of all streets (1080 m, a texel is 53 cm), one round the place one looks at (152 m, 7 cm) and one for thin things near by (40 m, 2 cm). A phone has the two small ones at half the resolution. A place asks the finest map that reaches it and passes softly into the next, so none has an edge that one sees. The small ones go with the camera in steps of 64 whole texels: the shadows in them stay as they are, and where they end at most 0.2 % of the picture changes by more than 3 of 255. A map is drawn again when it has moved, when the minute has changed or when something that throws a shadow over the hall has; the figures of the station count as moved only when one of them gets another model. For three.js each map is a light of its own; it would light every surface three times, so two lines of its shaders are replaced and a function is added (`ShaderChunk`), and a test fails when a new version of three.js has other lines | batch A10 |
| Shadows of what moves | Cars, buses, riders and people on foot are not in those maps, or all three would be drawn anew for every picture. The shader works out their shadow on the level ground instead (`thrown.ts`): each kind of vehicle as two boxes with round corners made from its own model, a scooter as a narrow one with its rider on it, people as limbs that swing with their gait, softer the farther the light has come past them. It is multiplied onto the ground, as dark as in the maps, and where a map has shade already nothing gets darker. Where two of these shadows meet the ground gets darker than any shade, because none knows of the other: about one in ten on a car-free Sunday at 07:30. It lies on level ground only, not on a car or a wall. Whoever stands has a dark spot under the shoes in the station too, where the light comes from above | batch A10 |
| Shadows are kept | The shadow map is drawn again only when its light has changed or something that throws a shadow between its two heights came, went or moved (`shadowWatch`, asked in every frame, about 0.1 ms): while the camera rests, so does the map in most views, until a train moves. The steps of the escalators throw none, or it would never rest; without them single pixels change where tread and riser meet | batch A7.6 |
| Car interior | `<car>-interior` shows and `<car>-vestibules` hides while that train's doors are open, or while the camera is on the platform level within 12 m across and 70 m along of the consist (`assumption`); one distance check per train per frame, no allocation. Interior meshes cast no shadows | assets handoff batch 3 |
| Screens of a train | One canvas for each kind of screen in a consist, by what the model says in `userData.display` (`doorDisplay.ts`), redrawn only when the train state or the language changes. On both noses and on both sides of each car where the train goes: Bundaran HI, and from when people begin to get on Lebak Bulus (`goesTo`, as the lamps change; the text view says it too). Over each screen door "Tujuan / To" Lebak Bulus, always, because both tracks end here. Over the doors, both sides alike: arriving "Segera tiba di / Arriving at" or at the platform "Stasiun ini / This station" + Bundaran HI + door side; else "Stasiun berikutnya / Next station" Dukuh Atas, "Tujuan / To" Lebak Bulus (line order from `src/data/stations.json`). Door side for a train heading north into the terminus: track 1 (west of the island) right, track 2 left (`assumption`). Generic amber on black, no operator styling | DESIGN "3D look" |
| Station menu | Header dropdown of the 13 North–South stations from `src/data/stations.json` (synced from `../platform/reference/stations.json`, drift-checked by `sync:upstream --check`); only Bundaran HI can be chosen, the rest read "belum disimulasikan / not simulated yet". The header brand is the logo, below 900 px its mark only | DESIGN "Header" |
| Fly-in start | 6 m back on the line of sight of the start view, Entrance A (`START_VIEW`). With `?focus=` and `?capture=1`: eye (−300, 80, 0), target (−56.8, 18, 0), above and behind the south end of the box | DESIGN "Motion" camera fly-in; assets layout v2 report |
| Upright phones | Windows narrower than 3:4 (`isPortrait`): 60° vertical angle, own poses for the overview, the floors, `Concourse`, `Peron`, `Bangku peron`, `Gate keluar samping`, `Insiden`, the paid area, `Cek keamanan`, `Lift & kursi roda`, the Entrances A, B and E, the street views of A and B, the roundabout and the arriving train of the tour (`PORTRAIT` in `src/camera/presets.ts`; whoever flies to a view takes its pose from `presetPose`) | platform research viewer-phone-framing |
