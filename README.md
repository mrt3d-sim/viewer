# viewer

3D station viewer for the MRT Jakarta station simulation: React + Vite + React Three Fiber.

> Concept/demo — not an official MRT Jakarta product; data simulated.

## What and why

Shows the Bundaran HI Bank Jakarta station in 3D: trains on both tracks, platform crowd density,
clickable trains, platforms and facilities with live stats, and incident alerts. It reads the live
stream from `api` and stays in sync with the `dashboard`. Part of a leadership demo of an
internal-grade system.

## How it fits

`simulator` -> RabbitMQ -> `api` -> WebSocket -> `viewer` (and `dashboard`). 3D files come from
`assets`. Runs alone in mock mode (plays a recorded fixture, no API).

## Owned requirements

VIEW-01 … VIEW-15 (Phase 1), VIEW-16 and VIEW-17 (later phases). Details in `CLAUDE.md`.

## Links

- Setup: `SETUP.md`
- Platform docs (sibling clone): `../platform/docs/PRD.md`, `../platform/docs/ARCHITECTURE.md`,
  `../platform/docs/DESIGN.md`
- Status: skeleton only, no product code yet (Phase 1 builds it).
