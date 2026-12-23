# street.json: licence, source and how to make it again

- **© OpenStreetMap contributors.** `street.json` is a derived database under the
  [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/), not under the licences of the rest of this
  repository. Credit: <https://www.openstreetmap.org/copyright>. The page shows it wherever the data shows.
- Taken on 2026-12-22 from the OpenStreetMap API 0.6 (address written down afterwards, from the bounds in the answer):
  `https://api.openstreetmap.org/api/0.6/map.json?bbox=106.821,-6.197,106.8252,-6.1885`
- There are no names, brands, addresses or map ids in the file, only shapes and heights. The monument, statues and columns
  are left out on purpose.

## What is in it

`paving`, `road`, `green`, `water`: flat shapes, each an outline and its holes. `blocks`: a height in metres, then the
outline. A line is x, z in tenths of a metre: the first corner, then the step from each corner to the next.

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

`worldGeometry.test.ts` checks the limits: size, heights, and that nothing lies over an entrance, a lift or our pavement.
