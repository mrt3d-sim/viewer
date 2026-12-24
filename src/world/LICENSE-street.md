# street.json and landmarks.json: licence, source and how to make them again

- **© OpenStreetMap contributors.** `street.json` and `landmarks.json` are derived databases under the
  [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/), not under the licences of the rest of this
  repository. Credit: <https://www.openstreetmap.org/copyright>. The page shows it wherever the data shows.
- Taken on 2026-12-22 from the OpenStreetMap API 0.6 (address written down afterwards, from the bounds in the answer):
  `https://api.openstreetmap.org/api/0.6/map.json?bbox=106.821,-6.197,106.8252,-6.1885`
- What stands in the streets (trees, crossings, stops) was taken on 2026-12-23 from
  `https://api.openstreetmap.org/api/0.6/map.json?bbox=106.8195,-6.1985,106.8265,-6.1880`
- There are no names, brands, addresses or map ids in `street.json`, only shapes, heights and places. The monument, statues and
  columns are left out of it on purpose (decision 603). The named buildings stand in `landmarks.json`, see below.

## What is in it

`paving`, `road`, `green`, `water`: flat shapes, each an outline and its holes. `blocks`: a height in metres, then the
outline. A line is x, z in tenths of a metre: the first corner, then the step from each corner to the next.

Places, one after the other, x and z in tenths of a metre too: `trees`, `palms`, `lanterns` (lamps for people on foot); `lamps`
with the way the arm points, in degrees from north towards east; `zebra` with the way people walk, in degrees, and the length.

## How it was reduced

1. **Our frame.** North and east in metres from the platform centre (−6.19148, 106.82298), turned to the axis (358.8°):
   x = north, z = east. The file was made with z = minus east, because our station had east and west swapped. When the station
   was put right (2026-12-23), every z here got the other sign; nothing was taken from the map again.
2. **Within 560 m** of the middle of the modelled street (x −86, z −20). Blocks up to 500 m.
3. **Roads:** primary, secondary, tertiary, residential, living street, busway. Width: lanes × 3.3 m; without lanes 13 m
   primary, 8 m secondary and tertiary, 6 m residential, 5 m links and living streets, 3.6 m busway (`assumption`).
   Tunnels, service roads and footpaths are left out.
4. **Beside our own road** (x −262 … 150) the main road is cut to the width of ours, with a slope of 38 m and 40 m at the ends.
   Pavement: 5 m beside main roads, 2 m beside the others, 12 m beside ours (`assumption`).
5. **Water** over 300 m²; **green**: woods, grass, parks, gardens.
6. **Blocks:** buildings, without stations, canopies and underground ones. Height: the tag, or levels × 3.5 m; without
   both 24 m over 800 m² of ground and 12 m below (`assumption`: 147 of 197 buildings). At most 60 m. At most 14 m within
   60 m of the modelled street, so that no block stands between the camera and the entrances.
7. **Clear of the model:** blocks keep 16 m from our road, 36 m and 14 m from the pavements at entrances A and B, 6 m from the
   other openings and 1.5 m from asphalt. Neighbours of one height are one block; blocks under 80 m² are left out.
8. Corners are simplified (0.2 … 1.5 m) and rounded to 10 cm.

## What stands in the streets (batch A7)

| Thing | Where from |
|---|---|
| Trees and palms | 171 trees and 3 palms of the map; a row of trees is one every 9 m. Left out where they would stand on our asphalt, in a block, in the pond, less than 5 m from another one, where the haze hides them, or at Entrance B, so that it stays in sight (six trees) |
| 17 more trees and palms | `assumption`: every 24 m on the two pavements of our own street, where the map has none |
| Crossings | Five of the map: the one with lights by Entrance A, and four round the pond, all five tagged `crossing:markings=yes` there, moved onto our asphalt. Its other crossings are left out |
| Lights of the crossing | The map says that there are some. Their place and their times are an `assumption` |
| Two stops at the side | At the stops of the map with a shelter, west and east of our street, moved to our kerb |
| The stop in the middle of the road | At the bus station of the map. Its length is an `assumption`: 58 m, about a third of the real one, because our road is shorter there |
| Pond, flower beds | The pond is a circle that covers the shape in the map. The four beds have the directions of the map; they lie 3.5 m nearer to the water, because our road is wider |
| Lamps, lanterns | `assumption`: every 30 to 34 m along the roads, every 24 m on our pavements, 12 round the pond. The map has five lamps here, all west of the station |
| Jets, hedges, flowers, kerbs, paint | `assumption` |

The things themselves are made in code (`furniture.ts`, `trees.ts`, `fountain.ts`): plain forms of no maker and no operator, with no name, logo or colours of one.
In the middle of the pond stands a plain round column on a low step, 24 m high (`assumption`), with no figure and no ornament: it marks the place of the
monument, which is a work of art and is not copied (decision 603).

## The named buildings (`landmarks.json`)

Taken on 2026-12-24 from the same source. Each building is a list of parts: the height it starts at and the height it ends at, in metres, then the
outline as above. Names stand in `landmarks.ts`, as the map has them, as plain text (decision 602). Walls and windows are by eye from public
photos (`assumption`): tone and rhythm only, no sign and no picture of a facade.

- **Outlines and heights of the map**, way by way: Grand Hyatt 538319724, Wisma Nusantara 120691360, Pullman 120691230, Indonesia-1 851599144 and
  851599145, Kempinski Private Apartment 1340527906, Menara BCA 492250605, Mandarin Oriental 374263985 and 374263986, Deutsche Bank 120691223
  and 860284928, and 120691255, which has no name here: the map calls it by the old name of its neighbour, Plaza Bank Index.
- **Outlines of the map, heights from its number of storeys** (`assumption`): Plaza Indonesia 538319726, Plaza Bank Index 120691348, Pertamina
  120691386, Bank Sinarmas 120691311, Sinarmas Land Plaza 120691249 (named by node 4245864705, the way has the old name), Embassy of Japan
  120691326, Hotel Indonesia Kempinski 120691276, Grand Indonesia 120691243.
- **The Plaza and Keraton: heights of the map, place and outline an `assumption`**, within about 15 m. The outlines with their names in the map are
  parts of the mall below. Four street pictures (Wikimedia Commons 187282817, 187282840, 187282874, 187282888) show the towers farther north.
  The outline "The Plaza" (483368939) is the brown stone front of the mall.

`landmarks.test.ts` checks the named buildings and `labelPlaces.test.ts` their names. `worldGeometry.test.ts` checks the limits: size, heights, and that nothing lies over an entrance, a lift or our pavement.
`streetObjects.test.ts` checks that nothing stands on a road, in a block, in a stairwell, among the people or before the camera.
