# viewer

The 3D view of MRT3D Sim: a simulated Bundaran HI MRT station in the browser, with trains, crowds and incidents.

> **Concept/demo — not an official MRT Jakarta product; data simulated.**
> Konsep/demo — bukan produk resmi MRT Jakarta; data disimulasikan.

![MRT3D Sim — simulated Bundaran HI station, 3D view](docs/media/demo-light.gif)

Simulation recording

## What it is

A web page that shows one underground metro station in 3D: the street entrances, the ticket hall and the
platform, with trains arriving, opening their doors and leaving on both tracks. Crowds on the platform grow
and shrink with the simulated passengers, and broken escalators or lifts are marked in the scene. Click a
train, a platform or a facility to see its live numbers. Everything comes from a simulation; nothing is
connected to a real operator. In the system it is one of two live front ends (with the dashboard), fed by
the simulator through the api; see the organisation page https://github.com/mrt3d-sim.

| Light | Dark |
|---|---|
| ![Platform level in the light theme: escalators and stairs beside the platform screen doors, a train at the platform](docs/media/platform-light.png) | ![The same platform view with the dark theme interface](docs/media/platform-dark.png) |
| ![Cutaway overview of the whole station in the light theme with the afternoon sky (16:30 simulated)](docs/media/overview-light.png) | ![Cutaway overview in the dark theme, the sky tinted toward the dark page](docs/media/overview-dark.png) |

Screenshots show the Indonesian UI (English is one click away in the header).

## Run it

- Standalone: `pnpm install && pnpm dev:mock`, open http://localhost:5174 in desktop Chrome
  (viewport 1280×800 or larger, or about 720 px wide beside the dashboard). No API needed.
- Faster playback: http://localhost:5174/?mockRate=10 plays the fixture at 10x; the "Rekaman"
  popover shows the rate.
- Deep link: `/?focus=<id>` opens the viewer on one facility or train, for example `?focus=ESC-P2` or
  `?focus=TS-11`. See "Deep link" below.
- Full stack: `make up` in the private companion repo `platform` (members only), then `pnpm dev`.
- Checks: `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e` (first e2e run needs
  `pnpm exec playwright install chromium`). NFR-03 (loading screen gone within 10 s) is a hard assertion locally and
  only logged in CI: any non-empty `CI` value, including `false` and `0`, means log-only. The local
  acceptance run is `env -u CI pnpm e2e`; its log line reads
  `NFR-03 loading screen gone after <ms> ms (limit 10000 ms, hard limit)` and the CI one ends
  `log only (CI)`, so the recorded number shows which mode produced it.
  `PW_MOCK_PORT` (default 5174) moves the mock preview to a free port when 5174 is taken locally.
  `E2E_BUILD_DIR` (default `dist`) is the build and preview directory of the e2e web server and
  `E2E_OUTPUT_DIR` (default `./test-results/e2e`) is Playwright's output directory. Playwright empties
  its output directory at the start of a run; Vite does not empty a build directory outside the repo,
  so give both a fresh, empty path. Allowed: `dist` or `dist-<name>` (build) and
  `test-results/e2e` or `test-results/e2e-<name>` (output) inside the repo, or a path at least two
  levels below `/tmp` (`/private/tmp` on macOS) outside it, such as `/tmp/run1/build`. Empty values
  mean the default; everything else, and shell metacharacters, is refused before anything runs.
- In the compose stack, from `../platform`: `docker compose --profile viewer build viewer` and
  `docker compose --profile viewer up -d --no-deps --wait viewer`; viewer on http://localhost:5174.
  The image takes the station files from `../assets/dist` (compose context `assets`).

## Licence

Code: MIT ([LICENSE](LICENSE)). Docs and images: CC BY 4.0 ([LICENSE-docs](LICENSE-docs)). Third-party
parts keep their own licence: the Archivo font (SIL Open Font License 1.1, via `@fontsource-variable/archivo`)
and the npm dependencies in `package.json`; the 3D station files come from the `assets` repo under its terms.

## How it fits

`simulator` -> RabbitMQ -> `api` -> WebSocket -> `viewer` (and `dashboard`). 3D files come from
`assets`. Runs alone in mock mode (plays a recorded fixture, no API). Message types are generated
from the contracts in the private companion repo `platform` (members only) and the fixture is copied from
there; the copies committed here are enough to run, test and build. Requirements VIEW-01 … VIEW-17 are listed
in `CLAUDE.md`.

## Deep link: `?focus=<facility id | train id>`

The dashboard's "Lihat di 3D" opens `<viewer>/?focus=<id>`. The fly-in after the loading screen goes to
that object instead of the overview and selects it, as a click on its row in the station panel does.

- The id is the contract's `FacilityId` or `TrainId`, exact and upper case. A malformed or unknown id is
  ignored: normal start, no message.
- A train must be in the station data when the loading screen ends; one that has left or comes later is ignored.
- When the data comes after the loading screen, the normal fly-in runs and the first snapshot moves the
  camera to the object, unless the user has chosen a view or an object meanwhile.
- It is used once per page load. Reduced motion: one cut instead of the flight.
- It works with `mockRate` and `testHooks`; `capture=1` ignores it.

## Keyboard shortcuts

`?` or the keyboard button in the camera toolbar lists them. "Pintasan satu tombol" / "Single-key
shortcuts" in that sheet turns every single-character shortcut off (WCAG 2.1.4); Esc, Tab, arrows and Enter
keep working. Stored in `localStorage` as `shortcuts` = `on` | `off` (default `on`).

Mouse: left-drag pans, right-drag rotates around the target, scroll zooms toward the
cursor; touch is unchanged (one finger orbits, two fingers pan and zoom). Opening one HUD popover, menu or sheet
closes any other that is open (`useDismiss`, one shared registry), also when it is opened by a key.

## Theme, language and the disclaimer

- Theme default "Ikuti sistem" (`system`); `light`, `dark` and "Ikuti siang/malam simulasi" (`sim`) are stored in
  `localStorage['theme']`.
- `?theme=<light|dark|system>&lang=<id|en>` from another app is stored before first paint and removed from the
  address bar (`history.replaceState`); `focus`, `capture`, `mockRate` and the rest stay; invalid values are
  ignored. The links to the dashboard and the landing page carry the current values (`sim` sends what shows).
- Tone mapping follows the theme: Khronos PBR Neutral in light, ACES in dark.
- A theme change cross-fades the page over 200 ms (View Transitions) and lerps the 3D void and the sky tint over
  the same 200 ms with `--ease-standard`; none on first paint or under reduced motion. An OS theme flip while on
  `system` switches the page at once (the 3D colours still fade).
- The language button shows the flag only; its name and tooltip are "Bahasa: Bahasa Indonesia" / "Language:
  English".
- Disclaimer (NFR-10): one line in the active language, a 32 px bar on the bottom edge, on
  the loading screen and below the phone bottom sheet; Archivo condensed (`wdth` 75) below 600 px so it never wraps.

## Capture (`?capture=1`)

`node scripts/capture.ts <viewerUrl> [outDir]` against a mock build (`VITE_MOCK_MODE=true`, ffmpeg on `PATH`) records
light and dark in one run, at dpr 2 in a 1280×752 viewport: the fly-in and one 24 s orbit. The HUD is hidden but the
disclaimer, the bottom 32 px of every frame. Per theme it writes the raw webm, the hero clips (mp4 and webm: the 24 s
orbit, one full turn that loops, cropped to the top 1280×720 without the bar), three dpr-2 stills at 0, 8 and 16 s of
the orbit (2560×1440, without the bar; still 1 is the clips' first frame) and the
README screenshots (1280×800 with the HUD, `?fixture=pm`); plus `demo-light.gif` (8 s of the light orbit, 800×470, bar included).
Default folder `work/capture` (gitignored); the GIF and the four screenshots go to `docs/media/` by hand.

Time: `?fixture=pm` plays `public/mock/bhi-weekday-pm-1630.ndjson` instead of the AM peak recording: a weekday from
16:28 to 17:08 with ESC-P2 out of service from 16:30 to 16:40, so clock, sky and trains agree at about 16:30. It lives
only here (`pnpm sync:upstream` does not touch it) and is recorded with the simulator, in `../simulator`:

```bash
go run ./cmd/simulator --record ../viewer/public/mock/bhi-weekday-pm-1630.ndjson --seed 42 --day-type weekday \
  --start 16:28:00 --until 17:08:00 --multiplier 1 --fast --script ../viewer/docs/pm-recording-script.json
go run ./cmd/validate ../viewer/public/mock/bhi-weekday-pm-1630.ndjson
```

The same command gives the same file except `emitted_at`, which starts at the time of recording:
`sed -E 's/"emitted_at":"[^"]*"//' <file> | shasum -a 256` is
`d24cb82a8b553b50a17867b4ed8cdb89e0fc65b3db3cb4a3f9e277c61824cfe0`.

## Station assets and placeholder mode

The scene loads glTF through `/assets/manifest.json`. In dev, preview and build, `vite-plugins/stationAssets.ts`
serves `../assets/dist` at `/assets` (override the folder with `ASSETS_DIR`). The `.glb` files in the
`assets` repo are stored with Git LFS: run `git lfs pull` in `../assets` before using them.

Without the assets repo, or with LFS pointers instead of binaries, the manifest fetch fails and the
viewer shows a placeholder scene with the same IDs and a console warning (`assetsMode: 'placeholder'`).
Everything still works, so a fresh clone runs alone (NFR-17).

CI runs placeholder mode only. The NFR-02 payload check and the real-asset visuals are verified
locally with `../assets` present, not in CI.

## Interpretations

Choices the viewer makes where the PRD or contract leaves room. Values marked `assumption` have no
public source.

| Topic | Decision | Basis |
|---|---|---|
| Track geometry | Train consist centre `x = STOP_POSITION_M − position_m` with `STOP_POSITION_M = 150` (`assumption`, mirrors the simulator `stop_position_m`); increasing `position_m` is toward Lebak Bulus = south = −X | contract `Train.position_m`, simulator `internal/config/assumptions.json`, assets frame +X north |
| Track sides | Track 1 = PSD-1 side (z −6.6, west); track 2 = PSD-2 (z +6.6, east). Track 1 = west is an `assumption` until the owner's site check (ASSET-02) | shell anchors PSD-1 z −5, PSD-2 z +5; `params/shell.yaml` `track.centre_offset` 6.6 |
| Consist | 6 cars, origins at x = 50, 30, 10, −10, −30, −50 (consist frame); `ratangga-head` at +50 (nose +X), `ratangga-middle` ×4, `ratangga-head` rotated 180° at −50; y = −1.15; track 2 consist rotated 180° about Y so doors face the platform | assets README "Stopping datum", `tools/preview/placements.json` |
| Visibility | A consist is hidden when its centre is more than 60 m (half a consist) past an end wall of the box, x −256.8…143.2; train materials clip at the end walls | shell.yaml `box` (length 400, centre_x −56.8) |
| Doors | "Doors" = PSD leaves of that track: open when that track's train is `doors_open` or `boarding`, closed otherwise; leaf slide over 800 ms (instant under reduced motion), started on the message that changes state | VIEW-03 "doors open within one tick"; train doors are flush cells, not nodes |
| Crowd count | Markers per side = `min(600, max(waiting, round(occupancy × CROWD_FULL)))` with `CROWD_FULL = 150` (`assumption`). The PRD VIEW-04 wording says proportional to waiting; the fixture reaches `crowded` (occupancy 1.0) with only 12 waiting because occupancy includes alighting passengers, so occupancy keeps density consistent with the level colour. Needs a PRD/simulator decision | PRD VIEW-04, fixture |
| Facility names | From the catalog (`facility.name` = "{type} {n}, {level}"), same keys as the dashboard; no REST call | dashboard parity (VIEW-07 "values equal the dashboard") |
| Next departure | `Platform.next_departure` from the stream; no REST timetable | contract |
| Splash | Played on every load (it is the loading screen): `intro`, `loop` until the scene is ready, `outro`, then fly-in. Not skippable. Reduced motion: frame 72 plus progress bar | DESIGN "Splash" Duration (viewer) row |
| Assets absent | Manifest fetch fails: placeholder scene (same IDs), console warning, test hook `assetsMode: 'placeholder'` | NFR-17 fresh clone |
| Facilities | The 20 IDs of contract 0.2.0: 6 escalators (ESC-C1..C4, ESC-P1..P2), 7 stairs (STR-C1..C4, STR-P1..P3), 3 lifts (LFT-1..3), 2 ticket gate lines, 2 sets of screen doors; Entrance C's stair has no ID. Manifest props `escalator` (ESC-P), `escalator-concourse` (ESC-C), `lift` (LFT-1, door side −X by the anchor's −90°) and `lift-street` (LFT-2, LFT-3). Lift cars stay at the lower landing. Entrances are part of the shell (layout v2); positions `assumption` until the owner site check. Placeholder mode draws primitives in the same convention | assets README "Manifest contract" |
| Alert toasts | `toastQueue` raises a toast again when a cleared alert becomes active again | VIEW-10 alerts; a repeat incident must be visible |
| Reduced motion | Escalator steps and handrails stop under reduced motion | `prefers-reduced-motion` |
| Escalator handrails | Each escalator scrolls its own copy of the `-handrails` base-colour map along U at `STEP_SPEED_MPS × uPerMetre` (node extras), in step with the steps; both stop when the escalator is out of service. Steps are one instanced mesh per escalator, inside its prop, so the outage glow and the selection outline include them | assets README escalator handrails, VIEW-09 |
| Outage markers | Depth-tested: walls, slabs and props hide a marker (owner review). Escalators and stairs carry it 3 m above the lower landing, 1.5 m in from the end, not over the truss; other facilities over their box centre. The `Insiden` view frames the demo incident (ESC-P2) and its toast flies there | owner review |
| Crowd rings | The crowd-level ring under each platform figure shows only while that platform is selected, thin and at 55 % opacity; the crowd labels always carry the level | owner review |
| Mirrors | `SHELL-mirrors` reflect one 256² cube capture from inside the partition (x 11.9, eye height), taken once on the first solid frame with trains, markers, the partition and the mirrors hidden | assets handoff 2026-12-16, NFR-01 |
| Interior clear colour | Inside the shell the clear colour is `mat.wall-white`; the cutaway keeps the page colour. `shell.glb` positions are quantized per mesh (~5 mm steps over the 324 m passages), so shared corners can leave sub-pixel cracks that otherwise read as dark lines (owner review) | assets dist `KHR_mesh_quantization` |
| HUD clock | One clock, the stream's `sim_time` as `07.08.58 WIB` / `07:08:58 WIB`; the viewer never reads the device clock. A chip says when it is not real time (`Rekaman`, `Dijeda`, `Simulasi N×`); N is the rate on screen: the simulation multiplier, times `mockRate` in a recording | DESIGN "Clock" |
| Side-by-side window | From 720 px wide the viewer is supported beside the dashboard (an exception to NFR-20's 1280 px floor). Below an aspect of 16:10 the vertical field of view widens so that the presets keep what 1280×800 shows from side to side (86° at 720×900, at most 100°). Below 1280 px the sign band wraps and the camera presets stand above the disclaimer chip | PRD Demo script steps 3–6 |
| Platform camera pose | Eye (−45, 1.8, 3.5), target (−31, 1, −1): the foot of the escalator group, from the assets layout v2 phase 1 report "Suggested camera targets". Other presets (concourse, entrances A, B, E) come from the same report; scissors is `proposed`. Owner review: paid area = the GATE-1 line with its wide gate; entrances C, D and F re-aimed at their passage and stair or escalator; `Insiden`, `Bangku peron`, `Lift & kursi roda` and `Gate lebar` added (`assumption`). Layout v2 phase 2: entrances C, E and F, `Insiden` and `Bangku peron` re-aimed at the moved stairs, lift and escalators (`assumption`) | assets layout v2 report, VIEW-11 |
| Overview cutaway | Overview eye (−150, 60, 55), target (−56.8, 6, 0). `SHELL-baffles`, `SHELL-concourse-ceiling`, `SHELL-platform-ceiling`, `SHELL-led-strips`, `SHELL-passage-ceiling` and `SHELL-street` are hidden; `SHELL-concourse-floor`, `SHELL-concourse-walls`, `SHELL-platform-walls`, `SHELL-passage-floor`, `SHELL-passage-walls`, `SHELL-wells` and `SHELL-tactile` are at opacity 0.12 without depth write. It is on for every flight and while the eye is outside the two levels; inside the concourse or platform level the shell is solid. Hidden and ghosted parts do not block picking, nor do the thin rails of `SHELL-steel` in any view. Escalators and stairs pick on their side profile, not their whole box. The railings round the voids and street wells (in `SHELL-steel` and `SHELL-glass`) are left out too, the stairs keep their handrails and balustrades | owner review; picking must work in it |
| Street and sky | `SHELL-street` (entrances A canopy, B portal, pavement, road) and the sky dome are drawn only when the eye is on the pavement by A or B (`onStreet`: x −262…−185, z 2…45 and x 12…90, z 2…65, y 17.4…30) or in an entrance passage; never on the concourse or the platform and never in the cutaway (the road covers the box from above). Views "Pintu masuk A / B, jalan" use the assets handoff poses. The sky dome alone also stands round the cutaway overview (below) | assets handoff batch 3 |
| Overview sky | In the cutaway the sky dome of the current `sim_time` replaces the plain void (the void shows only before the first clock message); its gradient spans the lower half too, since the overview looks down. The station keeps its own indoor light (no sun, no second shadow light); the dome's colours change at most once per simulated minute. In the dark theme it leans 60 % toward the page colour (`assumption`) | DESIGN "3D look", "Theme" |
| "Dalam kereta" view | Views menu, Detail group (no key): eye (18.5, 1.6, ∓7.1) in the middle car at x 0…20 of the train docked on track 1 (else track 2), looking along the car at its open platform-side doors and end screens; a docked consist always stands centred on x 0 (`STOP_POSITION_M`). Disabled, with the reason under it, while no train stands with its doors open; when the train leaves the camera stays where it was | DESIGN "3D look" |
| Door side | Only the platform-side leaves move: `platformSide()` (track 1 west of the island, track 2 east, the trailing head car turned π) agrees with the assets' `sideNormal` extras turned into world space for all six cars on both tracks (unit test); end-screen glass `interior.screen_glass` stays transparent, no depth write, no shadow (e2e) | assets handoff batch 4 |
| Time of day (D1) | Sun, hemisphere and a gradient sky dome follow the stream's `sim_time` (one clock), recomputed once per simulated minute, outdoors (the sky also in the cutaway overview): sunrise 05:40, sunset 17:50 WIB, phases from public sunrise / sunset times, colours `assumption`. Outdoors the station's one shadow light becomes the sun, its 2048 px map centred on the nearer entrance (no second shadow light). Indoors nothing changes except 00:00–05:00, when lightmaps and emissive strips run at 0.85. Theme option "Ikuti siang/malam simulasi" (off by default) is light from sunrise to sunset | DESIGN "Theme", "Clock" |
| Car interior | `<car>-interior` shows and `<car>-vestibules` hides while that train's doors are open, or while the camera is on the platform level within 12 m across and 70 m along of the consist (`assumption`); one distance check per train per frame, no allocation. Interior meshes cast no shadows | assets handoff batch 3 |
| Door indicators | One 512 × 128 canvas per consist on every `interior.display` screen (both sides show the same text), redrawn only when the train state or the language changes: arriving "Segera tiba di / Arriving at" or at the platform "Stasiun ini / This station" + Bundaran HI + door side; else "Stasiun berikutnya / Next station" Dukuh Atas, "Tujuan / To" Lebak Bulus (line order from `src/data/stations.json`). Door side for a train heading north into the terminus: track 1 (west of the island) right, track 2 left (`assumption`). Generic amber on black, no operator styling | DESIGN "3D look" |
| Station menu | Header dropdown of the 13 North–South stations from `src/data/stations.json` (synced from `../platform/reference/stations.json`, drift-checked by `sync:upstream --check`); only Bundaran HI can be chosen, the rest read "belum disimulasikan / not simulated yet". The header brand is the mark only | DESIGN "Header" |
| Fly-in start | Eye (−300, 80, 0), target (−56.8, 18, 0): above and behind the south end of the box, descending to the overview | DESIGN "Motion" camera fly-in; assets layout v2 report |

## Links

- Setup: `SETUP.md`
- Product and design docs live in the private companion repo `platform` (members only).
