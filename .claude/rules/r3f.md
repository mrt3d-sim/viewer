# React Three Fiber rules

- TypeScript strict; named exports only (default exports only for lazy-loaded pages).
- Scene state comes from the WebSocket store; components never open sockets themselves.
- Never set React state per frame. Use `useFrame` with refs; interpolate train positions between
  ticks (VIEW-03). Server is the source of truth (ADR 0002).
- Crowd is an aggregate (instanced mesh or shader density), never individual agents (VIEW-04).
- Load glTF via the assets manifest; keep the initial payload ≤ 40 MB (NFR-02); dispose geometries
  and textures on unmount.
- Target 60 fps on Apple Silicon Chrome (NFR-01); profile before adding effects.
- Colors and tokens from `../platform/docs/DESIGN.md`; never color alone for status (NFR-22).
- All visible text via message catalogs, ID default (NFR-09, ADR 0009).
- Types from `../platform/contracts` via openapi-typescript; do not hand-edit generated files.
