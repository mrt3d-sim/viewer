# viewer

The 3D view of MRT3D Sim: a simulated Bundaran HI MRT station in the browser, with trains, crowds and incidents.

> **Concept/demo — not an official MRT Jakarta product. All operational data is simulated.**

Live: **https://3d.mrt3d.didapatria.com**, no account needed. Dashboard: https://dash.mrt3d.didapatria.com. About the project:
https://mrt3d.didapatria.com/en/.

![MRT3D Sim — simulated Bundaran HI station, 3D view; the train's arrival is sped up 3x](docs/media/demo-light.gif)

*Simulation recording: a train arrives (sped up 3x), an escalator goes out of service, and the dashboard alert leads to it in 3D (real time, with cuts).*

## What it is

A web page that shows one underground metro station in 3D: the street entrances, the ticket hall and the
platform, with trains arriving, opening their doors and leaving on both tracks. Crowds on the platform grow
and shrink with the simulated passengers, and broken escalators or lifts are marked in the scene. Click a
train, a platform or a facility to see its live numbers. Everything comes from a simulation; nothing is
connected to a real operator. In the system it is one of two live
front ends (with the dashboard), fed by the simulator through the api; see the organisation page https://github.com/mrt3d-sim.

- **Street view.** The page opens on the pavement at Entrance A. Round it lie the streets of the area, from OpenStreetMap, with
  plain blocks, trees, lamps that glow after dark, crossings, bus stops, passing cars, motorcycles and buses, and the round pond with its fountain. The street stays while you move
  the camera, and the eye stays above the ground.
- **Floor switch.** "Jalan / Concourse / Peron / Semua" (Street / Concourse / Platform / All) shows one floor at a time from above, like
  the floor map of a shopping centre. Page Up and Page Down go one floor up or down.
- **Car-free Sunday.** Every Sunday from 05:30 to 10:00 the road belongs to people, as in Jakarta: they walk, run, cycle, skate and take pictures, and only
  the buses go on.
- **Real time, or a recording.** The station keeps Jakarta time. Press the clock for "Lihat jam sibuk" / "See the peak hour" on a weekday or "Car Free Day,
  Minggu pagi" / "Car-free day, Sunday morning", both from 06:55 to 07:50, and for the way back, "Lihat waktu nyata" / "See real time". While the station is
  quiet or closed, and while a recording plays, a bar over the scene says so and has a button.
- **Guided tour.** Six steps on the first visit, from the entrance to the platform and round the station; again from "Bantuan" / "Help".

| Floor switch | Guided tour, first steps (the way to the platform is sped up 1.5x) |
|---|---|
| ![The floor switch at work: a pointer picks the street, the ticket hall, the platform and then the whole station, and the 3D view shows only that floor from above](docs/media/floors.gif) | ![The first steps of the guided tour: a card at the street entrance, then the camera goes down to the platform where a train arrives, sped up 1.5x](docs/media/tour.gif) |

| The whole station (light theme) | Ticket hall alone (dark theme) |
|---|---|
| ![The whole station from above in the light theme: transparent walls, the ticket hall over the platform, trains on both tracks](docs/media/overview-light-en.png) | ![The ticket hall alone from above in the dark theme: security checks before the ticket gates, a side exit, stairs and escalators, people](docs/media/concourse-dark-en.png) |

| Platform with a train | Incident (07:05) |
|---|---|
| ![On the platform: a train stands behind the open platform screen doors](docs/media/platform-light-en.png) | ![Escalator 2 on the platform is out of service: it glows red under a marker, and the alert says so in words](docs/media/incident-light-en.png) |

| Entrance A at 17:55 (dark theme) | On a phone |
|---|---|
| ![Street level at 17:55 in the dark theme: Entrance A with its canopy lights, a bicycle rack and people on the pavement, cars on the road and palms under an orange dusk sky](docs/media/entrance-dusk.png) | <img src="docs/media/phone-light-en.png" width="260" alt="Phone layout: the platform floor in 3D with the floor switch, above a bottom sheet with the platform figures and the track chart"> |

<details>
<summary>The same pictures with the Indonesian UI, the default</summary>

| The whole station (light theme) | Ticket hall alone (dark theme) |
|---|---|
| ![The whole station from above in the light theme: transparent walls, the ticket hall over the platform, trains on both tracks, Indonesian UI](docs/media/overview-light.png) | ![The ticket hall alone from above in the dark theme: security checks before the ticket gates, a side exit, stairs and escalators, people, Indonesian UI](docs/media/concourse-dark.png) |

| Platform with a train | Incident (07:05) |
|---|---|
| ![On the platform: a train stands behind the open platform screen doors, Indonesian UI](docs/media/platform-light.png) | ![Escalator 2 on the platform is out of service: it glows red under a marker, and the alert says so in words, Indonesian UI](docs/media/incident-light.png) |

<img src="docs/media/phone-light.png" width="260" alt="Phone layout: the platform floor in 3D with the floor switch, above a bottom sheet with the platform figures and the track chart, Indonesian UI">

</details>

The GIFs show the Indonesian UI. All of it is the peak-hour recording, but for the entrance at 17:55. Streets: ©
[OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

## How fast it loads

| First visit | Desktop, 40 Mbit/s | Phone, throttled 4G |
|---|---|---|
| Ready to use after | 1.7 s (was 13.4 s) | 4.7 s (was 22.7 s) |
| Downloaded in all | 10.8 MB (was 19.3 MB) | 7.8 MB (was 19.3 MB) |

Until the first useful frame about 3.7 MB arrive on the desktop and 1.9 MB on the phone; people and furniture follow. "Was" is before the station
was loaded in stages. The times were measured side by side on 22 December 2026, with other programs running; on a quiet computer the version of
27 December is ready after 1.4 s and 3.3 s, with the streets complete in its first picture. All of it in Chrome on a MacBook Air M1 with a local
server. The phone is a phone-sized window on that Mac with a slower line and processor, not a real phone, and the live site was not measured again
after the change. How it works: [Loading order](docs/notes.md#loading-order).

## Run it

You need Git, pnpm and Node 24 or newer; `.nvmrc` pins 26.

- Standalone: `pnpm install && pnpm dev:mock`, open http://localhost:5174 in desktop Chrome (1280×800 or larger, or
  about 720 px wide beside the dashboard). No API needed. Without the `assets` repo you see a placeholder scene of simple
  boxes, and a chip on screen says so; for the real station, clone `assets` next to `viewer`, then restart the viewer.
  From the folder that holds `viewer/` (about 15 MB, needs [Git LFS](https://git-lfs.com)):

  ```bash
  GIT_LFS_SKIP_SMUDGE=1 git clone https://github.com/mrt3d-sim/assets && cd assets && git lfs pull -I "dist/**"
  ```

- The project mark and the icon at the right end of the header lead to the landing page (port 4321) and the dashboard
  (port 5173). These links work only while those apps run too.
- Faster playback: http://localhost:5174/?mockRate=10 plays the recording at 10x; the "Rekaman" popover shows the rate.
- The afternoon of the GIF: http://localhost:5174/?fixture=pm, with the escalator fault at 16:30.
- Live site: `/?replay=<unix seconds>` opens on the recording of the peak hour, at the same second in every tab. The links between this view and the
  dashboard carry it. `/?carfree=<unix seconds>` does the same with the car-free Sunday, which only this view has.
- Deep links: `/?focus=<id>` opens on one facility or train, for example `?focus=ESC-P2`; `/?floor=concourse` (or `street`,
  `platform`, `all`) opens on one floor.
- `/?world=0` leaves out the streets round the station: [docs/notes.md](docs/notes.md#the-streets-round-the-station).
- Full stack: `make up` in the private companion repo `platform` (members only), then `pnpm dev`.
- No sign-in here: everybody sees the whole live station, and there is nothing on the page that needs an account. The one
  control, "Kembali ke waktu nyata" / "Return to real time", appears in the clock's popover only for a person who has signed in
  in another app, such as the dashboard, and may control the simulation.
- Checks: `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e`. On GitHub a push to `main` takes about 8.5 minutes (December 2026); one
  that changes only documents skips the browser tests, the image and its publishing.

## Licence

Code: MIT ([LICENSE](LICENSE)). Docs and images: CC BY 4.0 ([LICENSE-docs](LICENSE-docs)). Third-party
parts keep their own licence: the Archivo and Sometype Mono fonts (SIL Open Font License 1.1, via `@fontsource-variable`)
and the npm dependencies in `package.json`; the 3D station files come from the `assets` repo under its terms. The streets round the
station (`src/world/street.json`) are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the Open Database
License 1.0: [src/world/LICENSE-street.md](src/world/LICENSE-street.md).

## How it fits

`simulator` -> RabbitMQ -> `api` -> WebSocket -> `viewer` (and `dashboard`). 3D files come from
`assets`; `auth` says whether the session shared with the other apps may control the simulation. The viewer also runs
alone in mock mode: it plays a recorded fixture and needs no API. Message types are generated from the contracts in the
private companion repo `platform` (members only), and the fixture is copied from there. The copies committed here are
enough to run, test and build. The requirements (VIEW-01 to VIEW-26) are listed in `CLAUDE.md`.

## Capture

`scripts/capture.ts` makes the pictures from recordings, in four modes. `hero` films the clips of the landing page
without the HUD: a train arrives and opens its doors, light and dark. `readme` makes the GIF and the screenshots above,
with the HUD and one shot of the dashboard. `dusk` takes the entrance at dusk, `sign-in` the two pictures of the sign-in
page. Usage and the recording commands: [docs/notes.md](docs/notes.md#capture).

## Links

- [SETUP.md](SETUP.md): machine setup, step by step.
- [docs/notes.md](docs/notes.md): checks and e2e settings, deep links, floors, the streets round the station, guided tour, shortcuts,
  theme and language, capture and the recording command, station assets, and the choices the viewer makes where the
  requirements leave room.
- Product and design docs live in the private companion repo `platform` (members only).
