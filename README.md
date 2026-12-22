# viewer

The 3D view of MRT3D Sim: a simulated Bundaran HI MRT station in the browser, with trains, crowds and incidents.

> **Concept/demo — not an official MRT Jakarta product. All operational data is simulated.**

![MRT3D Sim — simulated Bundaran HI station, 3D view](docs/media/demo-light.gif)

*Simulation recording: a train arrives, an escalator goes out of service, and the dashboard alert leads to it in 3D.*

## What it is

A web page that shows one underground metro station in 3D: the street entrances, the ticket hall and the
platform, with trains arriving, opening their doors and leaving on both tracks. Crowds on the platform grow
and shrink with the simulated passengers, and broken escalators or lifts are marked in the scene. Click a
train, a platform or a facility to see its live numbers. A switch shows one floor at a time from above, like the floor map of a
shopping centre: the street, the ticket hall or the platform. Everything comes from a simulation; nothing is
connected to a real operator. The station keeps Jakarta time, so at a quiet hour or at night a visitor sees a
recording of the morning peak instead, with a bar that says so and leads to real time. On the first visit a short
guided tour goes from the entrance to the platform and round the station. In the system it is one of two live
front ends (with the dashboard), fed by the simulator through the api; see the organisation page https://github.com/mrt3d-sim.

| The whole station, afternoon (light theme) | Street entrance at dusk (dark theme) |
|---|---|
| ![Cutaway overview of the whole station in the light theme with the afternoon sky](docs/media/overview-light.png) | ![Street level at 17:55 in the dark theme: the glass entrance A with its steps and canopy lights under an orange dusk sky](docs/media/entrance-dusk.png) |

| Platform | Incident (16:30) |
|---|---|
| ![Platform level: escalators and stairs beside the platform screen doors, a train at the platform](docs/media/platform-light.png) | ![Escalator 2 on the platform is out of service: it glows red under a marker, and the alert says so in words](docs/media/incident-light.png) |

<img src="docs/media/phone-light.png" width="260" alt="Phone layout: the red escalator in 3D above a bottom sheet with the platform figures and the track chart">

Screenshots show the Indonesian UI (English is one click away in the header).

## Run it

You need Git, pnpm and Node 24 or newer; `.nvmrc` pins 26.

- Standalone: `pnpm install && pnpm dev:mock`, open http://localhost:5174 in desktop Chrome (1280×800 or larger, or
  about 720 px wide beside the dashboard). No API needed. Without the `assets` repo you see a placeholder scene of simple
  boxes, and a chip on screen says so; for the real station, clone `assets` next to `viewer`, then restart the viewer.
  From the folder that holds `viewer/` (about 16 MB, needs [Git LFS](https://git-lfs.com)):

  ```bash
  GIT_LFS_SKIP_SMUDGE=1 git clone https://github.com/mrt3d-sim/assets && cd assets && git lfs pull -I "dist/**"
  ```

- The project mark and the icon at the right end of the header lead to the landing page (port 4321) and the dashboard
  (port 5173). These links work only while those apps run too.
- Faster playback: http://localhost:5174/?mockRate=10 plays the recording at 10x; the "Rekaman" popover shows the rate.
- The afternoon of the GIF: http://localhost:5174/?fixture=pm, with the escalator fault at 16:30.
- Live site: `/?replay=off` always shows real time, `/?replay=<unix seconds>` always the recording of the peak hour.
- Deep links: `/?focus=<id>` opens on one facility or train, for example `?focus=ESC-P2`; `/?floor=concourse` (or `street`,
  `platform`, `all`) opens on one floor.
- `/?world=1` shows the streets round the station, a first version: [docs/notes.md](docs/notes.md#the-streets-round-the-station-world1).
- Full stack: `make up` in the private companion repo `platform` (members only), then `pnpm dev`.
- No sign-in here: everybody sees the whole live station, and there is nothing on the page that needs an account. The one
  control, "Kembali ke waktu nyata" / "Return to real time", appears in the clock's popover only for a person who has signed in
  in another app, such as the dashboard, and may control the simulation.
- Checks: `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e`.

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
enough to run, test and build. Requirements VIEW-01 … VIEW-19 and VIEW-21 are listed in `CLAUDE.md`.

## Capture

`scripts/capture.ts` makes the pictures from recordings, in three modes. `hero` films the clips of the landing page
without the HUD: a train arrives and opens its doors, light and dark. `readme` makes the GIF and the screenshots above,
with the HUD and one shot of the dashboard. `dusk` takes the entrance at dusk. Usage and the recording commands:
[docs/notes.md](docs/notes.md#capture).

## Links

- [SETUP.md](SETUP.md): machine setup, step by step.
- [docs/notes.md](docs/notes.md): checks and e2e settings, deep links, floors, the streets round the station, guided tour, shortcuts,
  theme and language, capture and the recording command, station assets, and the choices the viewer makes where the
  requirements leave room.
- Product and design docs live in the private companion repo `platform` (members only).
