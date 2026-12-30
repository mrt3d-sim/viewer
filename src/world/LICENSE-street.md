# street.json and landmarks.json: licence, source and how to make them again

- **© OpenStreetMap contributors.** `street.json` and `landmarks.json` are derived databases under the
  [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/), not under the licences of the rest of this
  repository. Credit: <https://www.openstreetmap.org/copyright>. The page shows it wherever the data shows.
- Taken on 2026-12-24 from the OpenStreetMap API 0.6 (address written down afterwards, from the bounds in the answer):
  `https://api.openstreetmap.org/api/0.6/map.json?bbox=106.8185,-6.199,106.827,-6.187`
- The street over the station, Jalan M.H. Thamrin between x −296 and 100 (z −27 … 26.5), is **not** in the file. It has heights, so
  `thamrin.ts` makes it: see "The street over the station" below.
- There are no names, brands, addresses or map ids in `street.json`, only shapes, heights and places. The monument, statues and
  columns are left out of it on purpose (decision 603). The named buildings stand in `landmarks.json`, see below.

## What is in it

`paving`, `road`, `busway` (concrete, on top of `road`), `green`, `water`: flat shapes, each an outline and its holes. `blocks`: a
height in metres, then the outline. A line is x, z in tenths of a metre: the first corner, then the step from each corner to the next.

Places, one after the other, x and z in tenths of a metre too: `trees`, `palms`, `lanterns` (lamps for people on foot); `lamps`
with the way the arm points, in degrees from north towards east; `zebra` with the way people walk, in degrees, and the length.

## How it was reduced

1. **Our frame.** North and east in metres from the platform centre (−6.19148, 106.82298), turned to the axis (358.8°):
   x = north, z = east.
2. **Within 560 m** of the middle of the station (x −86, z 0). Blocks up to 500 m, and farther than 215 m from the axis only
   those of 35 m or more, which are seen over the others.
3. **Roads:** primary, secondary, tertiary, residential, living street, busway. Width: lanes × 3.3 m; without lanes 13 m
   primary, 8 m secondary and tertiary, 6 m residential, 5 m links and living streets, 3.6 m busway (`assumption`).
   Tunnels, service roads and footpaths are left out.
4. **Pavement:** 5 m beside main roads and busways, 2 m beside the others (`assumption`).
5. **Water** over 300 m²; **green**: woods, grass, parks, gardens.
6. **Blocks:** buildings, without stations, canopies and underground ones. Height: the tag, or levels × 3.5 m; without
   both 24 m over 800 m² of ground, 12 m over 300 m² and 8 m below (`assumption`: only 83 of the 1508 buildings in the answer
   have one of the two). The towers and malls by the station are left out, because they are made on their own.
7. **Clear of the model:** blocks keep 0.5 m from the pavements of our street, 1.5 m from the entrances and 1 m from asphalt.
   Neighbours of one height are one block; blocks under 80 m² are left out.
8. Corners are simplified (0.2 … 1.5 m) and rounded to 10 cm.

## The street over the station

`thamrin.ts` holds its measures, both directions alike. The edges of the road and of the medians, the corners of the two islands in the
south and the place of the crossing are the map's. What lies between them was read from public photos on Wikimedia Commons (none is used in the page):

| Thing | Seen on |
|---|---|
| One bus lane a direction, light concrete, 3.9 m (at both ends 3.6 m, as on the map); three lanes beside it | [148880709](https://commons.wikimedia.org/?curid=148880709) |
| The closed row of barriers with yellow tops, with a gap at the crossing | [187282888](https://commons.wikimedia.org/?curid=187282888), [128017283](https://commons.wikimedia.org/?curid=128017283), [148877283](https://commons.wikimedia.org/?curid=148877283) |
| Green cycle lane behind white planters | [127103289](https://commons.wikimedia.org/?curid=127103289), [187282888](https://commons.wikimedia.org/?curid=187282888) |
| Hedge and hut in the median, north of Entrance C | [187282874](https://commons.wikimedia.org/?curid=187282874), [187282878](https://commons.wikimedia.org/?curid=187282878) |

An `assumption`: the heights (road 0.2 m, pavement 0.35 m, median 0.42 m over the streets round it, a ramp of 6 m at both ends), where
barriers, planters and hedges begin and end, the yellow strip in the pavement, and all colours.

## What stands in the streets (batch A7)

| Thing | Where from |
|---|---|
| Trees and palms | 172 trees and 3 palms of the map; a row of trees is one every 9 m. Left out where they would stand on our asphalt, in a block, in the pond, less than 4.5 m from another one, where the haze hides them, before entrances A and B, so that they stay in sight, or before the steps of an entrance |
| 24 more trees and palms | `assumption`: every 17 m on the two pavements of our own street, trees in the west and palms in the east, where the map has none |
| Crossings | Four of the map round the pond, tagged `crossing:markings=yes` there, moved onto our asphalt. The one with lights by Entrance A is made with the street. The map's other crossings are left out |
| Lights of the crossing | The map says that there are some. Their place is an `assumption` |
| Two stops at the side | At the stops of the map with a shelter, west and east of our street, behind the kerb |
| The stop in the middle of the road | At the bus station of the map. Its length is an `assumption`: 58 m, about a third of the real one, because our road is shorter there |
| Pond, flower beds | The pond is a circle that covers the shape in the map. The four beds have the directions of the map; they lie 3.5 m nearer to the water, because our road is wider |
| Lamps, lanterns | `assumption`: every 30 to 34 m along the roads, every 24 m on our pavements, 12 round the pond, none among the people before Entrance A |
| Jets, hedges, flowers, kerbs, paint | `assumption` |
| Everything between the pavements of our street and the houses (`forecourts.ts`): driveways, lanes, car parks, lawns, trees, planters, walls, the hut of a guard | `assumption`: the map has only one green area there, beside the avenue in the west, and it is not followed. It is laid out so that no lane goes through a house of the map, and stands for no real place |

The things themselves are made in code (`furniture.ts`, `trees.ts`, `fountain.ts`): plain forms of no maker and no operator, with no name, logo or colours of one.
In the middle of the pond stands a plain round column on a low step, 24 m high (`assumption`), with no figure and no ornament: it marks the place of the
monument, which is a work of art and is not copied (decision 603).

## The named buildings (`landmarks.json`)

Taken on 2026-12-24 from the same source. Each building is a list of parts: the height it starts at and the height it ends at, in metres, then the
outline as above. Names stand in `landmarks.ts`, as the map has them, as plain text (decision 602). Walls and windows are by eye from public
photos (`assumption`): tone and rhythm only, no sign and no picture of a facade. Two more names stand in `labelPlaces.ts`: the monument's, and
"Halte Bundaran HI" for the bus station, without the sponsor in its real name (decision 650).

- **Outlines and heights of the map**, way by way: Grand Hyatt 538319724, Wisma Nusantara 120691360, Pullman 120691230, Indonesia-1 851599144 and
  851599145, Kempinski Private Apartment 1340527906, Menara BCA 492250605, Mandarin Oriental 374263985 and 374263986, Deutsche Bank 120691223
  and 860284928, and 120691255, which has no name here: the map calls it by the old name of its neighbour, Plaza Bank Index.
- **Outlines of the map, heights from its number of storeys** (`assumption`): Plaza Indonesia 538319726, Plaza Bank Index 120691348, Pertamina
  120691386, Bank Sinarmas 120691311, Sinarmas Land Plaza 120691249 (named by node 4245864705, the way has the old name), Embassy of Japan
  120691326, Hotel Indonesia Kempinski 120691276, Grand Indonesia 120691243.
- **The Plaza and Keraton: heights of the map, place and outline an `assumption`**, within about 10 m. The outlines with their names in the map are
  parts of the mall below. Four street pictures (Wikimedia Commons 187282817, 187282840, 187282874, 187282888) show the towers farther north.
  The outline "The Plaza" (483368939) is the brown stone front of the mall.

`landmarks.test.ts` checks the named buildings, `labelPlaces.test.ts` that each name stands on its own, over nothing nearer, and over no entrance unless it is three times as far off as the building.
`worldGeometry.test.ts` checks the limits: size, heights, and that nothing of the map lies over our street, a stair or a lift.
`streetObjects.test.ts` checks that nothing stands on a road, in a block, in a stairwell, among the people, before the camera or before the pond;
`walkToA.test.ts` that the way from the crossing to Entrance A and the ground before the steps of every entrance are free.
