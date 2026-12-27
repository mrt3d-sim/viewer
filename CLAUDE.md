# CLAUDE.md — viewer

## Purpose

Browser 3D simulation of the Bundaran HI MRT station: trains on both platforms, crowd
density, clickable trains/platforms/facilities with live stats, in-scene alerts and a HUD. Reads the
same WebSocket stream as the dashboard. Concept/demo — not an official MRT Jakarta product. All
operational data is simulated.

## Stack

- **React + Vite + React Three Fiber** (one main framework; ADR 0007). TypeScript strict.
- Go in `simulator` and `api`; Rust in `cms` and `auth`; neither in this repo. Assets come
  from the `assets` repo output (static glTF files).
- Dev port 5174 (port map in ARCHITECTURE).
- Public repo. CI publishes the image of green `main` to GHCR; the hosted stack is in `platform/deploy` (ADR 0015). `../platform` is the private companion repo `platform`
  (members only); paths below point into a sibling clone of it.
- Types generated from `../platform/contracts` by openapi-typescript, committed (ADR 0010).
- i18n from the start: Bahasa Indonesia default, English toggle, message catalogs (ADR 0009).

## Commands

```bash
pnpm install         # install dependencies
pnpm dev             # Vite on :5174, real api on :8080
pnpm dev:mock        # mock mode, plays the fixture, no API (?mockRate=10 for 10x)
pnpm build           # tsc -b, vite build
pnpm lint
pnpm typecheck
pnpm test            # Vitest
pnpm e2e             # Playwright against a mock-mode preview build
pnpm sync:upstream   # copy and drift-check fixture, tokens, accessibility panel and mark from upstream
pnpm gen:types       # openapi-typescript from ../platform/contracts
bash ../platform/scripts/check-secrets.sh .   # run before every commit
```

## Contracts

- Source of truth: `../platform/contracts` (OpenAPI 3.1 + AsyncAPI). Never hand-write message types.
- Consumes WebSocket: first message is the `snapshot`, then ordered `delta` messages; reference data
  by REST `/api/v1/*` (API-02, API-03). Events carry message keys, never sentences (SIM-19).
- Generated types are committed; CI regenerates and fails on drift (NFR-15).
- Mock fixture: `../platform/contracts/fixtures/` (PLAT-06).

## Mock / standalone mode

`VIEW-13`: with the mock flag the viewer plays the recorded fixture without the API (trains move,
popups work). Must run alone from a fresh clone (NFR-17). Real mode connects to the api on :8080 and
auto-reconnects, resyncing from the snapshot (VIEW-14). `VITE_AUTH_URL` names the auth service,
asked only whether the shared session holds `sim.control` for "back to real time"; empty: that control is never there.
The live build shows real time; the same recording is a visitor's choice there (`src/source/siteSource.ts`, `?replay=`, docs/notes.md).

## Rules

- No credentials in any file, prompt, commit or log. No internal systems or non-public data.
- Data only from public https://www.jakartamrt.co.id, https://bisnis.jakartamrt.co.id (decision 127)
  or cited public sources; every seed value has a source URL or is labeled `assumption`. Never use Bundaran HI "Tentang Stasiun"/Metromini content.
- The disclaimer "Concept/demo — not an official MRT Jakarta product; data simulated." shows
  verbatim on the splash and HUD, visible without scrolling at 1280×800 and 1440×900 (NFR-10).
- "© OpenStreetMap contributors" stays in view while the streets round the station show, in pictures too (ODbL, `src/world/LICENSE-street.md`).
  `street.json` holds no names. Real buildings may carry their names as plain text, never a logo, brand colour, sponsor name or copied facade (decision 602).
  The Selamat Datang monument is not copied, not even as a silhouette: a plain column with its name stands in the pond (decision 603).
- UI copy Bahasa Indonesia first, English toggle, no hard-coded UI text (NFR-09).
- Severity and status never by color alone (NFR-22). Visual tokens from `../platform/docs/DESIGN.md`.
- Go and Rust never in frontend; one framework only.
- Conventional Commits, no `Co-Authored-By`.
- Changes reach `main` by a pull request (owner, 2026-12-24), which replaces "push to `main`" in older rules: one branch per topic; `gh pr create --assignee @me` with what, why, evidence and before/after; an independent reviewer agent comments and its findings are mended; with green CI a merge commit, then the branch is deleted. Small useful PRs, never a force-push; on conflicts merge `main` into the branch.
- Run `bash ../platform/scripts/check-secrets.sh .` before every commit.
- No manual Blender work; assets are rebuilt by script in `assets`.

## Requirements

Owned (PRD `../platform/docs/PRD.md`):

- VIEW-01 load scene from assets manifest behind the loading screen: the drawn mark and progress
- VIEW-02 scene: entrance stub, B1 concourse, B2 island platform, gates, escalators, stairs, lift
- VIEW-03 trains at simulated positions, interpolated between ticks
- VIEW-04 platform crowd density by waiting count, colored by crowd level
- VIEW-05 train popup (ID, state, track, load %, delay)
- VIEW-06 platform popup (waiting, crowd level, next departure)
- VIEW-07 facility popup (name, type, status, incident)
- VIEW-08 open popups update live from deltas
- VIEW-09 out-of-service facility marked in scene
- VIEW-10 in-scene alerts resolved from message keys
- VIEW-11 orbit camera plus presets with fly-in
- VIEW-12 HUD: time, day type, speed, connection status
- VIEW-13 mock mode plays fixture without the API
- VIEW-14 auto-reconnect and snapshot resync
- VIEW-15 Ratangga livery and station signage
- VIEW-16 (Phase 2) station switcher; VIEW-17 (Phase 3) line overview with drill-down
- VIEW-18 no sign-in on the page (decision 251); "Back to real time" is there only when the shared session holds
  `sim.control`
- VIEW-19 guided tour of six steps: once per browser by itself, again from Bantuan (`src/tour/`)
- VIEW-20 real time at every hour; the peak hour and a car-free Sunday morning are labelled recordings to choose
  (`src/source/siteSource.ts`; docs/notes.md "The two recordings on the live site")
- VIEW-21 floor switch: street, concourse, platform or the whole station; camera, tour, picking and links follow it
  (`src/scene/floors.ts`, `src/hud/FloorSwitch.tsx`; docs/notes.md "Floors")
- VIEW-22 streets round the station from OpenStreetMap with fountain, trees, lamps, crossings and stops; `?world=0` leaves them out
- VIEW-23 "Laporkan tampilan ini" in Bantuan opens the feedback form of `web` with floor, camera, simulated time and build
  (`src/hud/report.ts`)
- VIEW-24 accessibility panel with "Bacakan", the same file in five apps (`src/a11y/a11y.js`, `src/styles/a11y.css`: synced, never hand-edited),
  the 3D view in words (beside it, or instead of it), announcements (`src/a11y/`, `src/text/`; docs/notes.md "Accessibility"). Ask `lessMotion()`,
  never the media query; what the scene newly shows is worth a line of text too, and "Bacakan" reads that line
- VIEW-25 cinematic shot at the roundabout on request: menu, key C, `?cinema=1` (`src/cinema/`; docs/notes.md "The shot at the roundabout").
  Its path is only in `shot.ts`; the film tool of `platform` plays the same
- VIEW-26 car-free Sunday, 05:30 to 10:00: people have the road instead of cars and motorcycles (`src/world/carFree.ts`;
  docs/notes.md "The car-free Sunday")

NFRs applying: NFR-01 fps, NFR-02 payload ≤ 40 MB, NFR-03 load ≤ 10 s, NFR-04 mid-run join,
NFR-07 incident ≤ 2 s, NFR-09 i18n, NFR-10 disclaimer, NFR-11 splash, NFR-12 provenance,
NFR-13 no credentials, NFR-14 public, hosted, NFR-15 contract-first, NFR-16 one framework,
NFR-17 standalone, NFR-18 quality gates, NFR-20 desktop Chrome, NFR-22 readable status, NFR-23 no
official impression.

## Platform docs (private companion repo `platform`, members only)

- `../platform/docs/PRD.md`, `../platform/docs/ARCHITECTURE.md`, `../platform/docs/DESIGN.md`
- ADRs: `../platform/docs/decisions/0002-server-side-simulation.md`,
  `0005-snapshot-ownership.md`, `0006-sibling-clone-orchestration.md`,
  `0007-vite-for-app-repos.md`, `0009-i18n-id-first.md`, `0010-contracts-in-platform.md`
