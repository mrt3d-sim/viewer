# Viewer (M1.6) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> Concept/demo — not an official MRT Jakarta product; data simulated.

**Goal:** Build the Bundaran HI Bank Jakarta 3D viewer (VIEW-01 … VIEW-15): station from the assets
manifest, trains interpolated on both tracks, crowd density, live popups, incident markers and
toasts, HUD, camera presets, mock mode and auto-reconnect — live and in sync with the dashboard.

**Architecture:** React 19 + Vite 8 + React Three Fiber 9. One framework-free station store
(snapshot/delta reducer ported from `../dashboard`) is fed by a WebSocket source (live) or a fixture
source (mock). React renders HTML overlays (HUD, popups, toasts) from the store; the 3D scene reads
the store and does per-frame work only in `useFrame` with refs (train interpolation, door leaves,
pulses). All 3D files load through `${VITE_ASSETS_BASE_URL}/manifest.json`; if the manifest is
missing, primitive placeholders with the same object IDs render instead.

**Tech Stack:** pnpm 11.9.0, Node 26.13.1, TypeScript 5.9.3 strict, React 19.3.1, Vite 8.3.8,
three 0.187.0, @react-three/fiber 9.8.2, @react-three/drei 10.7.9, postprocessing 6.39.6,
@react-three/postprocessing 3.2.2, @types/three 0.187.0, @lottiefiles/dotlottie-react 0.22.3 +
@lottiefiles/dotlottie-web 0.83.2, lucide-react 1.77.0, @fontsource/barlow 5.3.0,
@fontsource-variable/public-sans 5.3.0, openapi-typescript 7.13.0, Vitest 5.1.1, jsdom 31.0.1,
Testing Library, Playwright 1.65.1, ESLint 10 (same versions as `../dashboard/package.json`).

**Spec:** `../platform/docs/PRD.md` (VIEW rows, NFR-01…04, 07, 09…13, 15…18, 20, 22, 23, Demo
script), `../platform/docs/DESIGN.md` (HUD, stat popup, toast, motion, splash, 3D look, disclaimer),
`../platform/docs/ARCHITECTURE.md` (event flow, mid-run join, standalone modes, service build
contract), `../platform/prompts/01e-frontends.md` (lane rules, M1.5 notes), `../assets/README.md`
("Manifest contract for viewer", "Prop placement convention", "Ratangga cars").

## Global Constraints

- Disclaimer verbatim: EN "Concept/demo — not an official MRT Jakarta product; data simulated."; ID
  "Konsep/demo — bukan produk resmi MRT Jakarta; data disimulasikan." ID mode shows both (ID first,
  EN below in `--color-on-sign-muted`); EN mode shows EN. Fully visible without scrolling at
  1280×800 and 1440×900, on the loading screen and the scene. Never covered by popups or toasts.
- Words "resmi"/"official" appear in catalogs only inside `disclaimer.*` (NFR-23).
- All visible text from `src/i18n/id.json` / `en.json`; ID default; `localStorage` key `lang`;
  `<html lang>` follows the toggle; key parity checked in tests (NFR-09).
- Status/severity never by colour alone: icon + word everywhere (NFR-22).
- Dark theme tokens from DESIGN "Color tokens" dark column; Barlow (display, numerals tabular) and
  Public Sans (body), self-hosted.
- Never set React state per frame; per-frame work in `useFrame` with refs (`.claude/rules/r3f.md`).
- Crowd is aggregate (one instanced mesh per platform side), never agents.
- Load 3D files only through the manifest; never hard-code a `.glb` path. Use LOD 0 only (payload
  is 7.5 MB of 40 MB; bench LOD 2 is smeared). Do not place the escalator prop at ESC-C1..C4.
  Do not work around the ESC-P1/P2-between-gates layout issue.
- Generated types from `../platform/contracts/openapi.yaml` (openapi-typescript 7.13.0) committed in
  `src/contracts/schema.d.ts`; never hand-edit; CI drift check.
- Dev/preview port 5174 (`strictPort`). Vite `build.assetsDir: 'app'` so `/assets/` is free for the
  station assets (compose default `VITE_ASSETS_BASE_URL=/assets`).
- No CDN at runtime: dotLottie wasm, KTX2/Basis transcoder and meshopt decoder served locally.
- No credentials; `.env.example` names only. `bash ../platform/scripts/check-secrets.sh .` exits 0
  before every commit. Conventional Commits (`feat(viewer):`, `test:`, `chore:`, `docs:`,
  `fix(viewer):`), subject < 72 chars, no co-author lines, `git push` to `main` after each commit.
- Never edit `../platform` (except the handoff, by permission prompt) or other sibling repos.

## Decisions this plan makes (record in README "Interpretations")

| Topic | Decision | Basis |
|---|---|---|
| Track geometry | Train consist centre `x = STOP_POSITION_M − position_m` with `STOP_POSITION_M = 150` (simulator `stop_position_m`, `assumption`); increasing `position_m` is toward Lebak Bulus = south = −X | contract `Train.position_m`, simulator `internal/config/assumptions.json`, assets frame +X north |
| Track sides | Track 1 = PSD-1 side (z −6.6, west); track 2 = PSD-2 (z +6.6, east) | shell anchors PSD-1 z −5, PSD-2 z +5; `params/shell.yaml` `track.centre_offset` 6.6 |
| Consist | 6 cars, origins at x = 50, 30, 10, −10, −30, −50 (consist frame); `ratangga-head` at +50 (nose +X), `ratangga-middle` ×4, `ratangga-head` rotated 180° at −50; y = −1.15; track 2 consist rotated 180° about Y so doors face the platform | assets README "Stopping datum", `tools/preview/placements.json` |
| Visibility | Hide a consist when its centre is outside `|x| ≤ 150 + 60`; train materials clip at the box end walls x = ±150 | box length 300 m |
| Doors | "Doors" = PSD leaves of that track: open when that track's train is `doors_open` or `boarding`, close otherwise; leaf slide over 800 ms (instant under reduced motion), started on the message that changes state | VIEW-03 "doors open within one tick"; train doors are flush cells, not nodes |
| Crowd count | markers per side = `min(600, max(waiting, round(occupancy × 150)))` | PRD VIEW-04 says proportional to waiting; the fixture reaches `crowded` (occupancy 1.0) with only 12 waiting because occupancy includes alighting passengers, so occupancy keeps density consistent with the level colour. 150 = `assumption` |
| Facility names | From the catalog (`facility.name` = "{type} {n}, {level}"), same keys as dashboard; no REST call | dashboard parity (VIEW-07 "values equal the dashboard") |
| Next departure | `Platform.next_departure` from the stream; no REST timetable | contract |
| Splash | Viewer plays it on every load (it is the loading screen): `intro`, `loop` until the scene is ready, `outro`, then fly-in. Not skippable. Reduced motion: frame 72 + progress bar | DESIGN "Splash" Duration (viewer) row |
| Assets absent | Manifest fetch fails → placeholder scene (same IDs), console warning, test hook `assetsMode: 'placeholder'` | prompt step 6, NFR-17 fresh clone |
| ESC-C1..C4, lift, entrance stub | Primitive meshes in the viewer (no prop exists) | M1.5 notes; VIEW-02 entrance stub not in the shell |

## Review Focus

1. **Seq gap / resync mid-animation:** a resync snapshot (after `jump`, reconnect) moves trains by
   hundreds of metres; the interpolator must snap (|Δx| > 50 m), not glide through the station. →
   test in Task 6.
2. **Train removed while selected:** a popup for a train in `trains_removed` must close (not show
   stale numbers or crash). → test in Task 8.
3. **Language switch with open popups and toasts:** text re-renders in the new language without
   reopening (DESIGN Language toggle). → test in Task 8 and Task 9.
4. **Paused / multiplier change:** while `clock.paused` trains must hold still (no extrapolation);
   at 60× the interpolation window shrinks with the tick gap. → test in Task 6.
5. **Socket closes with 1013 during api seq-gap hold / api restart:** HUD shows "Terputus", then
   "Terhubung" after the next snapshot within 10 s, state replaced not merged. → tests in Task 3
   and live e2e in Task 11.

---

## File structure

```
index.html                     sets lang from localStorage before first paint
vite.config.ts                 port 5174, assetsDir 'app', stationAssets plugin, vitest config
vite-plugins/stationAssets.ts  serve/copy ../assets/dist at /assets (dev, preview, build)
scripts/sync-upstream.ts       copy+drift-check fixture, splash; marker check vs manifest
scripts/copy-decoders.ts       copy three basis transcoder + dotLottie wasm into public/ (gitignored)
scripts/fetch-logo.sh          one-time public logo download + provenance (as dashboard)
src/main.tsx, App.tsx, config.ts
src/contracts/schema.d.ts (generated), types.ts
src/i18n/{I18nProvider.tsx, LanguageToggle.tsx, id.json, en.json}
src/state/{reducer.ts, store.ts, StoreProvider.tsx}
src/source/{dataSource.ts, streamMessage.ts, wsSource.ts, fixtureSource.ts, useDataSource.ts}
src/hud/{Hud.tsx, SignBand.tsx, DisclaimerChip.tsx, DisclaimerBar.tsx, MockBanner.tsx,
         CameraPresets.tsx, StatusBadge.tsx}
src/splash/{LoadingScreen.tsx, markers.ts, splash-markers.json, wasm.ts}
src/assets/{manifest.ts, loaders.ts, lightmap.ts, anchors.ts, useStationAssets.ts}
src/scene/{StationCanvas.tsx, Lighting.tsx, StationModel.tsx, layout.ts, Psd.tsx, Gates.tsx,
           Escalators.tsx, Placeholders.tsx, Pickable.tsx}
src/trains/{trackMath.ts, interpolator.ts, Trains.tsx, Consist.tsx}
src/crowd/{crowdMath.ts, Crowd.tsx}
src/selection/{selection.ts, popupModels.ts, format.ts, Popup.tsx, Popups.tsx}
src/alerts/{alertText.ts, toasts.ts, Toasts.tsx, outages.ts, OutageMarkers.tsx}
src/camera/{presets.ts, flight.ts, CameraRig.tsx}
src/testHooks.ts               window.__viewer when ?testHooks=1
src/styles/{tokens.css, app.css}
test/{catalog.test.ts, no-literals.test.ts}
e2e/{helpers.ts, disclaimer.spec.ts, splash.spec.ts, mock.spec.ts, popups.spec.ts,
     incident.spec.ts, payload.spec.ts, live.spec.ts, perf.spec.ts}
Dockerfile, httpd.conf, public/healthz, .dockerignore
docs/acceptance/2026-11-2x-m1.6.md
```

Porting rule: where a task says "port from `../dashboard/<path>`", copy that file's behaviour and
tests, adapting imports and names; keep the semantics identical unless the task says otherwise.
No shared package (ADR 0007).

---

### Task 1: Scaffold, config, contract types, CI

**Files:**
- Create: `package.json`, `pnpm-lock.yaml`, `tsconfig*.json`, `eslint.config.js`, `vite.config.ts`,
  `vite-plugins/stationAssets.ts`, `index.html`, `src/main.tsx`, `src/App.tsx` (stub), `src/config.ts`,
  `src/contracts/schema.d.ts`, `src/contracts/types.ts`, `src/styles/tokens.css`, `src/styles/app.css`,
  `src/test-setup.ts`, `scripts/copy-decoders.ts`, `playwright.config.ts`, `.github/workflows/ci.yml`
- Modify: `.gitignore` (add `public/basis/`, `public/dotlottie/`, `test-results/`, `playwright-report/`,
  `dist-live/`), `.env.example`
- Test: `src/config.test.ts`, `vite-plugins/stationAssets.test.ts`

**Interfaces:**
- Produces: `readConfig(env: Record<string,string|undefined>, search: string): AppConfig` with
  `AppConfig { apiBaseUrl: string; wsUrl: string; assetsBaseUrl: string; webUrl: string;
  dashboardUrl: string; mockMode: boolean; mockRate: number; testHooks: boolean }`.
- Produces: `src/contracts/types.ts` exporting the same aliases as `../dashboard/src/contracts/types.ts`
  plus `TrainId`, `Track`.
- Produces: `stationAssets(o: { dir: string; base: string }): Plugin` — dev and preview middleware
  serving files under `dir` at `base` (`/assets`), `closeBundle` copies `dir` into `dist/assets`
  when `dir` exists, logs and skips when absent. `dir` = env `ASSETS_DIR` or `../assets/dist`.

- [ ] **Step 1:** Write `src/config.test.ts`: defaults `apiBaseUrl` `http://localhost:8080`,
  `wsUrl` `ws://localhost:8080/api/v1/stream`, `assetsBaseUrl` `/assets`, `webUrl`
  `http://localhost:4321`, `dashboardUrl` `http://localhost:5173`, `mockMode` false; `VITE_MOCK_MODE=true`
  → true; `?mockRate=10` → 10, `?mockRate=0`/`abc` → 1; `?testHooks=1` → true; trailing slash on
  `VITE_ASSETS_BASE_URL` removed. Write `vite-plugins/stationAssets.test.ts`: middleware serves
  `manifest.json` from a temp dir with `application/json`, `.glb` as `model/gltf-binary`, `.ktx2`
  as `image/ktx2`, rejects `..` traversal with 404, passes through non-`/assets/` URLs.
- [ ] **Step 2:** Run `pnpm test` → FAIL (modules missing).
- [ ] **Step 3:** Scaffold with exact versions from Tech Stack (copy `../dashboard/package.json`
  structure; add three/R3F deps; scripts: `dev` = `node scripts/copy-decoders.ts && vite`,
  `dev:mock` = same with `VITE_MOCK_MODE=true`, `build` = `node scripts/copy-decoders.ts && tsc -b && vite build`,
  `preview`, `lint`, `typecheck`, `test`, `e2e`, `gen:types`
  (`openapi-typescript ../platform/contracts/openapi.yaml -o src/contracts/schema.d.ts`),
  `sync:upstream`). Run `pnpm gen:types`. Port `tokens.css` from dashboard (dark tokens,
  `--color-crowd-*`, `--color-sev-*`, motion tokens). `copy-decoders.ts` copies
  `node_modules/three/examples/jsm/libs/basis/basis_transcoder.{js,wasm}` → `public/basis/` and the
  dotLottie wasm → `public/dotlottie/` (port from dashboard `src/splash/wasm.ts` approach).
  Implement `readConfig`, `stationAssets`.
- [ ] **Step 4:** `pnpm test && pnpm typecheck && pnpm lint` → all pass.
- [ ] **Step 5:** CI: port `../dashboard/.github/workflows/ci.yml` (path `viewer`), steps: install,
  lint, typecheck, test, gen:types drift (`git diff --exit-code`), `sync:upstream --check`,
  check-secrets, build, playwright install chromium, e2e. Update `.env.example` (add
  `VITE_WEB_URL=`, `VITE_DASHBOARD_URL=`, `ASSETS_DIR=` with comments, names only).
- [ ] **Step 6:** `bash ../platform/scripts/check-secrets.sh .` → OK. Commit
  `chore: scaffold vite r3f app with generated contract types`; push.

### Task 2: i18n catalogs, toggle, text guards

**Files:**
- Create: `src/i18n/I18nProvider.tsx`, `src/i18n/LanguageToggle.tsx`, `src/i18n/id.json`, `src/i18n/en.json`
- Test: `src/i18n/I18nProvider.test.tsx`, `test/catalog.test.ts`, `test/no-literals.test.ts`

**Interfaces:**
- Produces: `I18nProvider`, `useI18n(): { lang: Lang; setLang(l: Lang): void; t(key: MessageKey, params?: MessageParams): string }`,
  `readStoredLang()`, `applyLang()`, `LanguageToggle` (port from dashboard, identical behaviour).
- Produces catalog keys used by later tasks (both languages, copy dashboard wording where the key
  exists there): `app.title` ("Simulasi Stasiun 3D" / "3D Station Simulation"), `disclaimer.id`,
  `disclaimer.en`, `lang.*`, `conn.connecting|connected|disconnected|mock`, `daytype.*`,
  `hud.speed` ("{n}×"), `hud.paused` ("Dijeda"/"Paused"), `crowd.normal|busy|crowded`,
  `facility.in_service|out_of_service`, `facility.type.*`, `facility.name`, `level.*`,
  `level.inline.*`, `train.state.*`, `alert.platform_crowded|facility_out_of_service|train_delayed`,
  `alert.cleared`, `alert.severity.info|warning|critical`, `mock.notice`, `mock.rate`,
  `splash.loading` ("Memuat"/"Loading"), `splash.progress` ("Memuat stasiun… {pct} %" /
  "Loading station… {pct} %"), `camera.group`, `camera.overview|concourse|platform`
  ("Ikhtisar"/"Overview", "Concourse"/"Concourse", "Peron"/"Platform"), `popup.close`,
  `popup.train.title` ("Kereta {id}"/"Train {id}"), `popup.platform.title` ("Peron jalur {track}" /
  "Platform track {track}"), `popup.field.state|track|load|delay|waiting|crowd|next_departure|type|status|incident`,
  `popup.incident.none` ("Tidak ada"/"None"; empty numeric values use the `EMPTY` "—" constant, not a key),
  `nav.web`, `nav.dashboard`, `scene.label` ("Tampilan 3D stasiun" / "3D station view").
- [ ] **Step 1:** Port `I18nProvider.test.tsx`, `test/catalog.test.ts` (same key set both catalogs;
  every `{param}` set equal per key; only `disclaimer.*` contain `/resmi|official/i`; no value
  contains "real-time"/"live data"/"data nyata"), `test/no-literals.test.ts` from dashboard.
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3:** Port provider + toggle; write catalogs; `index.html` inline script sets
  `document.documentElement.lang` from `localStorage.lang` before first paint.
- [ ] **Step 4:** `pnpm test` → PASS.
- [ ] **Step 5:** Commit `feat(viewer): add id/en catalogs and language toggle`; push.

### Task 3: Station store and data sources (VIEW-08, VIEW-13, VIEW-14, NFR-04)

**Files:**
- Create: `src/state/reducer.ts`, `src/state/store.ts`, `src/state/StoreProvider.tsx`,
  `src/source/{dataSource,streamMessage,wsSource,fixtureSource,useDataSource}.ts`,
  `src/source/fakeWebSocket.ts`, `src/state/testMessages.ts`, `scripts/sync-upstream.ts`,
  `public/mock/bhi-weekday-am-peak.ndjson` (synced copy), `public/splash.lottie` (synced copy),
  `src/splash/splash-markers.json`
- Test: `src/state/reducer.test.ts`, `src/state/store.test.tsx`, `src/source/wsSource.test.ts`,
  `src/source/fixtureSource.test.ts`, `src/state/lateJoin.test.ts`

**Interfaces:**
- Produces (ported from dashboard, same names and semantics): `applyMessage(state, msg): ApplyResult`,
  `StationState { snapshot: Snapshot; alertLog: LoggedAlert[] }`, `alertKey(a)`,
  `createStationStore(): StationStore` (`getState`, `subscribe`, `receive`, `setConnection`),
  `ConnectionStatus = 'connecting'|'connected'|'disconnected'|'mock'`,
  `createWsSource({url, store, WebSocketImpl?, backoffMs?})`,
  `createFixtureSource({load, store, rate})`, `useDataSource(config, store)`,
  `StoreProvider`, `useStation<T>(selector: (s: StoreState) => T): T` (useSyncExternalStore),
  `useStore(): StationStore`.
- Addition to the store: `getVersion(): number` incremented on every applied message (used by
  `useFrame` code to detect new data without React state), and `lastAppliedAt(): number`
  (`performance.now()` of the last applied message).
- [ ] **Step 1:** Port the dashboard tests for reducer, store, ws and fixture sources. Add
  `lateJoin.test.ts`: play the synced fixture through store A from line 1; build store B from the
  first snapshot after line 1500, then feed B the remaining lines; after each subsequent delta,
  `A.getState().station.snapshot` deep-equals B's (ignoring nothing) — NFR-04. Add ws test: close
  code 1013 → `disconnected`, reconnect after backoff, next snapshot replaces state (train absent in
  new snapshot is gone) → `connected`.
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3:** Port implementations; add `getVersion`/`lastAppliedAt`. Port
  `scripts/sync-upstream.ts` (fixture + splash, sha256 drift, splash ≤ 300,000 B, markers equal to
  `../assets/dist/manifest.json` `splash.markers`, skip when sibling absent). Run
  `pnpm sync:upstream`.
- [ ] **Step 4:** `pnpm test` → PASS; `pnpm sync:upstream --check` → exit 0.
- [ ] **Step 5:** Commit `feat(viewer): add station store with websocket and fixture sources`; push.

### Task 4: HUD, disclaimer, mock banner, loading screen (VIEW-01, VIEW-12, NFR-10, NFR-11)

**Files:**
- Create: `src/hud/{Hud,SignBand,DisclaimerChip,DisclaimerBar,MockBanner,CameraPresets,StatusBadge}.tsx`,
  `src/splash/{LoadingScreen.tsx,markers.ts,wasm.ts}`, `scripts/fetch-logo.sh`,
  `src/assets/brand/logo-white.png` + `logo-white.provenance.json`
- Modify: `src/App.tsx`, `src/styles/app.css`
- Test: `src/hud/Hud.test.tsx`, `src/splash/LoadingScreen.test.tsx`

**Interfaces:**
- Consumes: `useStation`, `useI18n`, `AppConfig`.
- Produces: `Hud({ config, preset, onPreset }: { config: AppConfig; preset: PresetId; onPreset(p: PresetId): void })`;
  `LoadingScreen({ progress, ready, reducedMotion, onDone }: { progress: number /*0..1*/; ready: boolean; reducedMotion: boolean; onDone(): void })`
  — plays `intro` (0–72), then `loop` (72–120) repeatedly while `!ready`, then `outro` (120–135),
  then `onDone`; reduced motion: frame 72 static, `onDone` 200 ms after `ready`; hard cap: `onDone`
  20 s after mount even if not ready (scene then shows its own progress-free state).
- Produces: `PresetId = 'overview' | 'concourse' | 'platform'` (exported from `src/camera/presets.ts`,
  create the type there now).
- HUD layout (DESIGN "HUD"): 48 px sign band top on `--color-sign` 88 % opacity + 3 px queue-line
  rule: reversed logo (20 px), divider, `app.title`; right: clock `HH:MM:SS` (`--text-clock`,
  tabular), day type word, speed `hud.speed` (+ `hud.paused` badge with pause icon when paused),
  connection dot + word (`conn.*`), `LanguageToggle`. Bottom-left `CameraPresets` (radiogroup pill,
  keyboard operable). Bottom-right `DisclaimerChip` at 100 % `--color-sign`, z-index above popups
  and toasts. `MockBanner` (info stripe, `mock.notice` + `mock.rate` when rate ≠ 1) under the sign
  band when `mockMode`. Links `nav.web` / `nav.dashboard` in the sign band (VIEW is opened from the
  dashboard; a link back is part of the demo flow).
- [ ] **Step 1:** Tests: HUD shows clock/daytype/speed from store snapshot (`07:00:00`, "Hari kerja",
  "60×"); connection word for each status with an icon element present (NFR-22); disclaimer chip ID
  shows both lines, EN only EN; toggle switches HUD text without remount; mock banner only in mock
  mode. LoadingScreen (dotLottie mocked as in dashboard `Splash.test.tsx`): progress text
  "Memuat stasiun… 64 %" for 0.64; segment `loop` set after intro completes while not ready;
  `outro` then `onDone` after `ready`; reduced motion → `setFrame(72)`, no loop, progress bar only;
  disclaimer bar pinned at bottom; region `aria-busy="true"` with `aria-label` "Memuat".
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3:** Implement; `fetch-logo.sh` ported from dashboard (public site URL from DESIGN
  Brand table), run once, commit PNG + provenance.
- [ ] **Step 4:** `pnpm test` → PASS.
- [ ] **Step 5:** Commit `feat(viewer): add hud, disclaimer chip and loading screen`; push.

### Task 5: Manifest loading, lightmaps, anchors, station model and layout (VIEW-01, VIEW-02, VIEW-15)

**Files:**
- Create: `src/assets/{manifest,loaders,lightmap,anchors,useStationAssets}.ts`,
  `src/scene/{StationCanvas,Lighting,StationModel,Psd,Gates,Escalators,Placeholders,Pickable}.tsx`,
  `src/scene/layout.ts`
- Test: `src/assets/manifest.test.ts`, `src/assets/lightmap.test.ts`, `src/assets/anchors.test.ts`,
  `src/scene/layout.test.ts`

**Interfaces:**
- Produces: `parseManifest(raw: unknown): StationManifest | null` (checks `schemaVersion === 1`,
  assets with ids `shell`, `signage`, `escalator`, `psd-panel`, `ticket-gate`, `ratangga-head`,
  `ratangga-middle`, `bench`; returns `{ urls: Record<AssetId, string>; payloadBytes: number }`
  using each asset's level-0 path joined to `assetsBaseUrl`); `loadManifest(baseUrl): Promise<StationManifest | null>`
  (null on 404/network/invalid, with `console.warn`).
- Produces: `createGltfLoader(renderer: WebGLRenderer, manager: LoadingManager): GLTFLoader`
  (MeshoptDecoder, KTX2Loader with transcoder path `${BASE_URL}basis/`).
- Produces: `applyLightmaps(root: Object3D): number` — for each mesh material with
  `userData.lightMap` and an `aoMap`: `lightMap = aoMap`, `lightMap.channel = 1`,
  `colorSpace = NoColorSpace`, `aoMap = null`, `lightMapIntensity = Math.PI` (as
  `../assets/tools/preview/station.html`), `needsUpdate = true`; returns count changed.
- Produces: `readAnchors(shell: Object3D): Map<FacilityId, Matrix4>` (world matrices of nodes named
  like the facility registry) and `FACILITY_IDS` (20 ids, same order as dashboard).
- Produces in `layout.ts` (all metres, glTF frame, each constant commented with its source):
  `TRACK_Z: Record<Track, number>` = {1: −6.6, 2: 6.6}; `RAIL_Y = −1.15`; `PSD_Z` = {1: −4.875, 2: 4.875};
  `PSD_YAW` = {1: 0, 2: Math.PI}; `psdBayCentres(): number[]` (24 values −57.5 … 57.5 step 5);
  `gateCabinets(gate: 'GATE-1'|'GATE-2'): Vector3[]` (9 cabinets at x −30, y 6, z centre ±8,
  pitch 0.9 m: GATE-1 z −11.6 … −4.4, GATE-2 z 4.4 … 11.6); `ESCALATOR_PROP_IDS` = ESC-P1..P4;
  `FACILITY_BOXES: Record<FacilityId, { size: [number, number, number]; centre: [number, number, number] }>`
  hit volumes from `../assets/params/shell.yaml` facilities (length along X, width along Z; ESC/STR
  rise to concourse 6.0 or street 11.5; LFT 2×2×6; GATE 3×1.2×8 at rotation 90; PSD 120×2.4×0.3
  at the PSD rail); `STREET_Y = 11.5`; `BENCHES` (x 8, z ±2.5, yaw 180/0).
- Produces: `StationCanvas({ manifest, onProgress, onReady, children })` — R3F `<Canvas>` with
  `shadows`, ACES filmic, sRGB, dpr `[1, 2]`, `gl.localClippingEnabled = true`, `aria-label`
  `scene.label`; `onReady` fires after shell, signage and props resolve (or immediately in
  placeholder mode). `Pickable({ target, children })` with `target: SelectionTarget` (from Task 8;
  define the type now in `src/selection/selection.ts`:
  `type SelectionTarget = { kind: 'train'; id: string } | { kind: 'platform'; track: Track } | { kind: 'facility'; id: FacilityId }`).
- Scene content: shell (lightmapped), signage glb, PSD panels instanced per side (24 × 2) at
  `psdBayCentres()` with leaf nodes kept per bay for Task 6, ticket gates (9 × 2), escalator prop at
  ESC-P1..P4 anchors, ESC-C1..C4 as sloped stainless primitives (12 × 1.6 m, rising 5.5 m toward +X
  from y 6.0), lift glass box at LFT-1, entrance stub (canopy box over ESC-C anchors at `STREET_Y`),
  two benches (LOD 0). Every facility gets an invisible `Pickable` hit box from `FACILITY_BOXES`;
  both platform halves (x −70…70, z 0…±5, y 0) get `Pickable` platform targets. Lighting per DESIGN
  "Lighting": hemisphere (sky `#F4F6F8`, ground `#7A6A60`, 0.6), one directional shadow light over
  the platform (2048 map), `RoomEnvironment` PMREM env. Placeholder mode: shell slabs as boxes from
  `layout.ts` dimensions with the same anchors and pickables.
- [ ] **Step 1:** Tests: `parseManifest` on `../assets/dist/manifest.json` (skip with
  `it.skipIf(!existsSync)`) and on a trimmed inline copy → urls `/assets/shell.glb`,
  `/assets/props/escalator.lod0.glb`; rejects missing `shell`. `applyLightmaps` on a fake
  `MeshStandardMaterial` with `userData.lightMap` + aoMap → lightMap set, channel 1, aoMap null; skips
  materials without extras. `readAnchors` on a hand-built Object3D tree → 20 ids with positions
  ESC-P2 (−30, 0, 1.6), GATE-1 (−30, 6, −8). `layout`: 24 bay centres first −57.5 last 57.5;
  GATE-2 cabinets first z 4.4 last 11.6; every `FACILITY_IDS` entry has a box; ESC-C boxes are not
  in `ESCALATOR_PROP_IDS`.
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3:** Implement. `useStationAssets(manifest)` loads all glbs with one `LoadingManager`
  and reports progress 0..1; dispose geometries/materials/textures on unmount.
- [ ] **Step 4:** `pnpm test` → PASS. `pnpm dev`, open `http://localhost:5174/?testHooks=1` in
  Playwright (MCP or script), screenshot overview, platform and concourse: shell lit, signage reads
  "Bundaran HI Bank Jakarta", PSDs on both edges, gates on the concourse, 4 platform escalators.
  Save screenshots to `test-results/` (not committed) and describe them in the task report.
- [ ] **Step 5:** Commit `feat(viewer): load station from assets manifest`; push.

### Task 6: Trains, interpolation and PSD doors (VIEW-03, VIEW-15)

**Files:**
- Create: `src/trains/{trackMath,interpolator}.ts`, `src/trains/{Trains,Consist}.tsx`
- Modify: `src/scene/Psd.tsx` (door leaf animation per track)
- Test: `src/trains/trackMath.test.ts`, `src/trains/interpolator.test.ts`, `src/trains/doors.test.ts`

**Interfaces:**
- Consumes: store (`getVersion`, `getState`), `layout.ts` (`TRACK_Z`, `RAIL_Y`), manifest props.
- Produces: `STOP_POSITION_M = 150`; `trainCentreX(positionM: number): number` (= 150 − positionM);
  `isConsistVisible(x: number): boolean` (|x| ≤ 210); `CAR_OFFSETS = [50, 30, 10, -10, -30, -50]`.
- Produces: `class TrainInterpolator { update(trains: readonly Train[], nowMs: number, paused: boolean): void; sample(nowMs: number): Map<string, { x: number; track: Track }>; }`
  Rules: on a new sample for a known train, start a segment from the currently displayed x to the
  new target x over `window` ms, where `window` = EMA (α 0.3) of inter-arrival gaps of updates
  carrying any change, clamped to [16, 1500] ms, initial 1000; |target − displayed| > 50 m → snap;
  a new train → snap; paused → displayed x frozen at target; trains absent from `trains` are dropped.
- Produces: `doorsOpen(trains: readonly Train[], track: Track): boolean` (true when a train on that
  track is `doors_open` or `boarding`).
- Rendering: `Trains` creates one `Consist` per train id (head + 4 middle + head rotated π, cloned
  from the loaded scenes, shared geometry/material), group at (x, `RAIL_Y`, `TRACK_Z[track]`), yaw
  π for track 2; materials get clipping planes at x = ±150; `useFrame` calls `sample(performance.now())`
  and writes positions into refs; `visible = isConsistVisible(x)`. Each consist is wrapped in
  `Pickable({ kind: 'train', id })`. PSD leaves: `useFrame` eases each track's leaf offset toward
  `slideDistance` (open) or 0 over 800 ms; reduced motion → set directly.
- [ ] **Step 1:** Tests: `trainCentreX(150) === 0`, `(450) === -300`; visibility at x −209/−211.
  Interpolator: feeding the synced fixture's trains at 1× wall pacing (`emitted_at` gaps) and
  sampling every 16.67 ms, the max per-frame |Δx| for every train over every arrival and departure in
  the fixture (≥ 10 state transitions to/from `doors_open`/`departing`) is ≤ 0.5 m (VIEW-03), and
  displayed x equals the last target within 1 window after the last sample. Snap: target jump of
  300 m → displayed equals target on the next sample. Paused: two samples 1 s apart while paused →
  identical x. 60× pacing (gaps 16.67 ms) → window converges to ≤ 40 ms. Doors: message where TS-x
  enters `doors_open` on track 2 → `doorsOpen(trains, 2)` true on that same message; `doors_closed`
  → false.
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pnpm test` → PASS. Visual check in `pnpm dev:mock` with `?mockRate=10`: a train
  arrives on a track, stops with doors aligned to PSD bays, PSD leaves open, then departs south;
  screenshot before/after.
- [ ] **Step 5:** Commit `feat(viewer): add interpolated trains and psd doors`; push.

### Task 7: Crowd density (VIEW-04)

**Files:**
- Create: `src/crowd/crowdMath.ts`, `src/crowd/Crowd.tsx`
- Test: `src/crowd/crowdMath.test.ts`

**Interfaces:**
- Produces: `CROWD_MAX = 600`, `CROWD_FULL = 150`; `crowdMarkerCount(p: Platform): number`
  (= `min(CROWD_MAX, max(p.waiting, round(p.occupancy × CROWD_FULL)))`);
  `crowdSlots(track: Track, seed?: number): Float32Array` — 600 deterministic (x, z) pairs (mulberry32,
  seed 42 + track) over x −58…58, |z| 2.7…4.5 on that track's side (outside the escalator/stair band
  |z| < 2.4 and inside the PSD line at |z| 4.875), sorted so the first n fill the platform evenly
  (stratified by x into 600 cells, shuffled); `CROWD_COLOR: Record<CrowdLevel, string>` = dark-theme
  signal tokens `#2CA51F`, `#E08600`, `#E5534B`; `CROWD_RIM = '#111721'`.
- Rendering: per track one `InstancedMesh` of a low-poly standing figure (capsule ~0.45 × 1.7 m,
  ≤ 64 tris) tinted the level colour plus one `InstancedMesh` of rim discs in `CROWD_RIM`; `count`
  set from `crowdMarkerCount` when the store version changes (in `useFrame`, not React state).
  Platform popup and label carry the level word (DESIGN rule for low floor contrast).
- [ ] **Step 1:** Tests: counts {waiting 50, occ .5} → 75; {500, 1} → 500; {12, 1} → 150; {0, 0} → 0;
  {900, 1} → 600; slots deterministic (same seed → identical array), all inside bounds, first 50
  slots span x range ≥ 80 m (spread, not clumped); colours equal tokens in `src/styles/tokens.css`
  (parse the file).
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pnpm test` → PASS.
- [ ] **Step 5:** Commit `feat(viewer): render platform crowd density`; push.

### Task 8: Selection, popups and live updates (VIEW-05 … VIEW-08)

**Files:**
- Create: `src/selection/{selection,popupModels,format}.ts`, `src/selection/{Popup,Popups}.tsx`
- Modify: `src/scene/Pickable.tsx` (hover/selected outline), `src/App.tsx`
- Test: `src/selection/selection.test.ts`, `src/selection/popupModels.test.ts`,
  `src/selection/Popups.test.tsx`

**Interfaces:**
- Produces: `selectionReducer(state: SelectionTarget[], action: { type: 'open'; target } | { type: 'close'; key: string } | { type: 'closeLast' } | { type: 'prune'; snapshot: Snapshot }): SelectionTarget[]`
  — max 2, a third replaces the oldest, re-opening an open target is a no-op, `prune` removes trains
  no longer in `snapshot.trains`; `targetKey(t): string`.
- Produces: `format.ts` ported from dashboard (`EMPTY`, `formatPercent`, `formatDuration`) —
  identical outputs so values equal the dashboard (VIEW-05…07 acceptance).
- Produces: `trainPopup(s: Snapshot, id): PopupModel | null` fields: id, state word key, track,
  load `formatPercent(load)` (key figure), delay (`delay_s === 0 ? EMPTY : formatDuration(delay_s)`);
  `platformPopup(s, track)`: waiting (key figure), crowd level word key + icon + meter (occupancy %,
  ticks 60/85), next departure (`next_departure ?? EMPTY`); `facilityPopup(s, id)`: name
  (`facility.name` via type/number/level), type word, status word + icon, incident (active incident
  id + `alert.*` text of its alert, or `popup.incident.none`). `PopupModel = { title: {key, params}; icon: 'train'|'platform'|FacilityType; rows: { label: MessageKey; value: string | { key: MessageKey; params? } ; key?: boolean; status?: 'ok'|'warn'|'bad'|'info' }[] }`.
- UI per DESIGN "Stat popup": 280 px, anchored with drei `<Html>` to the object's pick point with a
  1 px leader line and 6 px dot; header icon + title (`--text-h2`) + close button
  (`aria-label` `popup.close`); key/value grid; key figure in `--text-stat`; changed value → 600 ms
  `--color-primary` 16 % background fade (reduced motion: 2 px underline 600 ms); Esc closes the
  newest; scale 0.96 → 1 + fade over 200 ms. Popups clamp so they never overlap the disclaimer chip
  or the sign band (reposition inside the safe rect). Hover outline 2 px `--color-queue-line` via
  `@react-three/postprocessing` `Outline` on hovered + selected objects.
- [ ] **Step 1:** Tests: reducer max-2/replace-oldest/no-dup/prune; models from
  `testMessages` snapshot: train TS-07 load 0.92 → "92 %", delay 180 → "3:00", 0 → "—"; platform
  without `next_departure` → "—"; ESC-P2 with incident → status `bad`, incident text "Eskalator 2,
  peron tidak beroperasi". Component: open train popup, push a delta changing load 0.40 → 0.55 →
  text updates without reopening and the value cell has `data-changed="true"`; switch to EN → title
  "Train TS-07"; delta with `trains_removed: ['TS-07']` → popup gone; Esc closes newest.
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pnpm test` → PASS.
- [ ] **Step 5:** Commit `feat(viewer): add live train, platform and facility popups`; push.

### Task 9: Incidents in scene and alert toasts (VIEW-09, VIEW-10, NFR-07)

**Files:**
- Create: `src/alerts/{alertText,toasts,outages}.ts`, `src/alerts/{Toasts,OutageMarkers}.tsx`
- Modify: `src/scene/Escalators.tsx` (moving steps stop when out of service)
- Test: `src/alerts/toasts.test.ts`, `src/alerts/alertText.test.ts`, `src/alerts/outages.test.ts`,
  `src/alerts/Toasts.test.tsx`

**Interfaces:**
- Produces: `alertText(t, alert): string` — `t(alert.key, params)` where `facility` param is the
  localized facility name when `params.facility_id` is a FacilityId (same rule as dashboard
  `AlertFeed`; read it), `track`, `train_id`, `delay_minutes` passed through.
- Produces: `toastQueue(prev: ToastState, alertLog: readonly LoggedAlert[], now: number): ToastState`
  with `ToastState = { items: { key: string; alert: Alert; cleared: boolean; shownAt: number; clearedAt?: number }[] }`;
  rules: a log entry not seen before → new toast on top; `info` expires 6 s after `shownAt`;
  `warning`/`critical` stay until cleared; cleared → stays 4 s after `clearedAt` then removed; at
  most 3 visible (older ones beyond 3 are dropped from view, not from state); alerts already present
  in the first snapshot at join are shown too.
- Produces: `outOfService(s: Snapshot): Set<FacilityId>`.
- UI: toast 360 px top-right under the HUD band, 4 px stripe in severity signal colour (grey when
  cleared), severity icon (info / triangle / octagon-alert), text `--text-ui` 500, sim time
  `raised_at` small muted, "Selesai"/"Resolved" badge when cleared; `role="status"` (info, warning)
  or `role="alert"` (critical); slide 16 px + fade 200 ms. Toast stack never overlaps the
  disclaimer chip.
- 3D marker per out-of-service facility: billboard (drei `<Billboard>`) x-octagon icon sprite in
  `--color-status-bad-text` with `--color-sign` backing plus additive ring sprite pulse (scale
  1 → 1.8, opacity 0.6 → 0, 1200 ms, 3 pulses then steady glow — warning severity from alert:
  2 pulses; reduced motion: steady glow only); facility hit-volume mesh shows emissive rising 0 →
  1.5 in `#E5534B` over 400 ms; escalator steps texture offset animation stops (in-service steps
  scroll at 0.5 m/s). Marker appears on the store version that carries the change (no debounce).
- [ ] **Step 1:** Tests: toast lifecycle with fake clock (info gone at 6 s; warning stays 60 s;
  clear → "Selesai" then gone 4 s later; 4 alerts → 3 visible newest first); `alertText` ID/EN for
  all three keys (ESC-P2 → "Eskalator 2, peron tidak beroperasi" / "Escalator 2, platform out of
  service"); `outOfService` on fixture lines at 07:05:00 contains ESC-P2 and at 07:12:00 does not.
  Component: language toggle re-renders an open toast.
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pnpm test` → PASS.
- [ ] **Step 5:** Commit `feat(viewer): mark outages in scene and show alert toasts`; push.

### Task 10: Camera presets and fly-in (VIEW-11)

**Files:**
- Create: `src/camera/{presets,flight}.ts`, `src/camera/CameraRig.tsx`
- Modify: `src/hud/CameraPresets.tsx`, `src/App.tsx`
- Test: `src/camera/flight.test.ts`

**Interfaces:**
- Produces: `PRESETS: Record<PresetId, { eye: Vec3; target: Vec3 }>` — overview eye (−95, 22, 30)
  target (0, 2, 0); concourse eye (−14, 9, 2) target (−30, 6.3, −6.5); platform eye (−40.6, 1.7, 0)
  target (−20, 0.5, 0) (concourse from `../assets/tools/preview/station.html`; platform `proposed`:
  at the foot of ESC-P1/P2 with both PSD lines and the ESC-P2 demo incident in view, because the
  preview pose (12, 1.7, 2.5) → (40, 1.3, −5.5) had LFT-1 over about 44 % of the frame; overview
  `proposed`); `FLY_IN_START = { eye: (−150, 30, 0), target: (−60, 11.5, 0) }` (above-behind the
  entrance stub, along the concourse axis); `SAFE_Y = 14`.
- Produces: `flightPath(from: CameraPose, to: CameraPose): (t: number) => CameraPose` — cubic
  ease-in-out; when from and to are on different levels (|Δy| > 3) the eye path goes up to `SAFE_Y`,
  across, then down (three-segment curve) so it never crosses a slab between y 4.97 and 6.0 inside
  the box; durations `FLY_IN_MS = 2400`, `PRESET_MS = 1200`.
- `CameraRig`: drei `OrbitControls` (damping, min/max distance, maxPolarAngle 0.49π); any orbit
  `start` event cancels an active flight; fly-in starts when `LoadingScreen.onDone` fires; presets
  from HUD (one click each). Reduced motion: cut to the pose with a 200 ms opacity crossfade overlay.
- [ ] **Step 1:** Tests: path(0) = from, path(1) = to; ease is monotone in t; for concourse ↔ platform
  every sampled eye with |x| < 150, |z| < 16.9 has y outside (4.97, 6.0) or the sample is above
  `SAFE_Y − 0.01` during the crossing; overview → platform also safe; same-level flight is a single
  smooth segment.
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pnpm test` → PASS. Visual check of each preset and the fly-in in `pnpm dev:mock`.
  The overview pose is a starting value: if ceilings occlude the view from above (single-sided
  ceiling meshes are expected to cull from above, unverified), move the overview eye until both
  tracks and the concourse gates are visible, update `PRESETS.overview` and the tests, and note the
  final pose in the task report.
- [ ] **Step 5:** Commit `feat(viewer): add camera presets and fly-in`; push.

### Task 11: Test hooks and Playwright acceptance (all VIEW rows, NFR-01/02/03/07/10/11)

**Files:**
- Create: `src/testHooks.ts`, `e2e/{helpers,disclaimer,splash,mock,popups,incident,payload,live,perf}.spec.ts`
  (`helpers.ts` not a spec)
- Modify: `playwright.config.ts`, `src/App.tsx`

**Interfaces:**
- Produces (only when `config.testHooks`): `window.__viewer = { ready: boolean; assetsMode: 'manifest' | 'placeholder'; project(t: SelectionTarget): { x: number; y: number } | null; trainX(id: string): number | null; startFrameLog(id: string): void; stopFrameLog(): number[] /* per-frame x */; simTime(): string | null }`.
  `project` returns CSS-pixel screen coordinates of the target's pick point (null if off-screen).
- Playwright projects (port structure from dashboard): `mock` (build with `VITE_MOCK_MODE=true`,
  preview on 5174, `?testHooks=1`), `live-api` opt-in `LIVE_API=1` (against compose viewer on 5174
  and dashboard on 5173, workers 1), `perf` opt-in `PERF=1` (headed Chrome, GPU).
- Specs (mock unless noted):
  - `disclaimer`: 1280×800 and 1440×900 × ID/EN, on the loading screen and after `ready`: EN line
    (and ID line in ID mode) `toBeInViewport({ ratio: 1 })`, no page scroll; also with two popups
    and three toasts open, the chip is not overlapped (bounding boxes disjoint).
  - `splash`: cold load shows the loading screen with progress text then the canvas, never a blank
    page (screenshot at 200 ms shows the splash); `reducedMotion: 'reduce'` → no loop segment,
    progress bar visible; loading screen gone ≤ 10 s on localhost (NFR-03 smoke).
  - `mock`: HUD clock advances; connection word "Mode rekaman"; within 15 s at `mockRate=10` a
    train's `trainX` changes; frame log at `mockRate=1` for 10 s → max |Δx| per frame ≤ 0.5 m.
  - `popups`: click at `project(train)` → popup with "Kereta TS-.."; values equal the store; click
    platform track 1, then ESC-P2 → third popup replaces the oldest; load % changes during boarding
    without reopening (wait for `data-changed`); Esc closes.
  - `incident`: `mockRate=60` from start; at sim ≥ 07:05:00 ESC-P2 marker visible and toast text
    "Eskalator 2, peron tidak beroperasi"; toggle EN → "Escalator 2, platform out of service"; at
    ≥ 07:12:00 marker gone and toast shows "Resolved".
  - `payload`: skip when `assetsMode === 'placeholder'`; sum of response body sizes until `ready`
    ≤ 40,000,000 B (NFR-02); no request to a non-localhost origin.
  - `live` (LIVE_API=1): viewer and dashboard open in two pages after `make demo-reset`; HUD clock
    equals the dashboard header clock within one tick (VIEW-12/DASH-09); POST
    `/api/v1/control/incidents` `{type:'facility_out_of_service', facility_id:'ESC-P2'}` → marker
    visible ≤ 2 s (NFR-07), clear → gone ≤ 2 s; pause → popup values of a train equal the dashboard
    train row (VIEW-05); `docker compose restart api` → "Terputus" then "Terhubung" ≤ 10 s and
    trains match `/api/v1/state` (VIEW-14).
  - `perf` (PERF=1, headed): 60 s at 60× spanning the incident; avg fps ≥ 55 and no frame > 100 ms
    (NFR-01) — log numbers for the acceptance doc.
- [ ] **Step 1:** Write the specs; run `pnpm e2e` → failures only where hooks are missing.
- [ ] **Step 2:** Implement `testHooks.ts` (reads refs from Trains/Pickable registries; no React
  state per frame).
- [ ] **Step 3:** `pnpm build && pnpm e2e` → all mock specs pass (with `../assets/dist` present, and
  once with `ASSETS_DIR=/nonexistent` to prove placeholder mode passes everything except `payload`,
  which skips).
- [ ] **Step 4:** Commit `test: add playwright viewer acceptance specs`; push.

### Task 12: Dockerfile, docs, live acceptance, handoff

**Files:**
- Create: `Dockerfile`, `httpd.conf`, `public/healthz`, `.dockerignore`,
  `docs/acceptance/<date>-m1.6.md`
- Modify: `README.md` (status, run modes, interpretations table from this plan, owned IDs),
  `SETUP.md` (node 26 / pnpm 11 via brew, `git lfs pull` in `../assets`, `pnpm dev:mock`,
  `?mockRate`), `CLAUDE.md` (Commands section: replace "planned" with real commands; Phase 1 status)

**Interfaces:**
- Dockerfile per ARCHITECTURE "Service build contract": `node:26.13.1-alpine3.23` build stage,
  `npm install -g pnpm@11.9.0`, build args `VITE_MOCK_MODE`, `VITE_API_BASE_URL`, `VITE_WS_URL`,
  `VITE_ASSETS_BASE_URL`; `COPY --from=assets dist /www/assets` (additional context `assets`);
  runtime `alpine:3.23.3` + `busybox-extras httpd` on 5174, non-root user; `httpd.conf` MIME
  `.wasm:application/wasm`, `.glb:model/gltf-binary`, `.ktx2:image/ktx2`, `.lottie:application/zip`;
  `/healthz` returns 200.
- [ ] **Step 1:** `docker compose --profile viewer build viewer && docker compose --profile viewer up -d --wait viewer`
  (from `../platform`) → healthy; `curl -s http://127.0.0.1:5174/healthz` → 200;
  `curl -sI http://127.0.0.1:5174/assets/manifest.json` → 200.
- [ ] **Step 2 (after Tasks 13–15):** Live run in a compose project of its own
  (`COMPOSE_PROJECT_NAME=viewer-m16-accept`, with `make up` / `make demo-reset`), so no existing
  container, image tag or volume is recreated or removed; afterwards stop only that project.
  `LIVE_API=1 pnpm exec playwright test --project live-api` → all pass (the spec's api restart
  targets the same project). `PERF=1` → record fps including overview cutaway, flights and the
  incident. Local acceptance run without `CI` set: NFR-03 is a hard ≤ 10 s pass, number recorded.
  10 arrivals and departures from logged rendered positions; doors within one tick. Manual demo
  steps 3–6 in two Chrome windows at ~720 px each; record stopwatch NFR-03 and NFR-07 (5 trials).
- [ ] **Step 3:** Write `docs/acceptance/<date>-m1.6.md`: per VIEW-01…15 and NFR row: check,
  command, output excerpt, screenshots list, open items. Commit
  `chore: add viewer dockerfile` and `docs: record m1.6 acceptance and run instructions`; push.
  The acceptance doc states clearly that the NFR-02 payload check and the real-asset visuals are
  verified locally with `../assets` present, not in CI (CI runs placeholder mode).
- [ ] **Step 4:** Handoff (owner notes 2026-11-22: M1.8 items go in the handoff, never as TODOs in
  code): (a) track sides (track 1 west / track 2 east) to confirm in the owner's site check
  (ASSET-02); (b) crowd formula deviates from the VIEW-04 wording because simulator occupancy
  includes alighting passengers — needs a PRD/simulator decision; (c) assets: door nodes on the
  scripted Ratangga cars so train doors open with the PSDs, and models for ESC-C1..C4, the lift and
  the entrance stub to replace the viewer primitives; (d) the dashboard must be checked at the same
  ~720 px width (disclaimer visible, controls usable), since the demo shows both side by side —
  never edit `../dashboard` here; (e) the dashboard `fixtureSource.ts` has the replay-drift bug
  fixed here in 3128e28; (f) the incident: a subagent overwrote and deleted `/tmp/x` without
  permission; (g) the owner's decisions of 2026-11-22 (Tasks 13–15), including the ~720 px exception
  to NFR-20, for platform to record; (h) overview click targets STR-C1 and STR-P5 are small (1 of 11
  sampled points each): M1.8, no change now; (i) platform `scripts/check-secrets.sh` prints OK when
  its `mktemp` fails (it then scans nothing). README "Interpretations" marks
  `STOP_POSITION_M` 150, track 1 = west and `CROWD_FULL` 150 as `assumption`. Print the PROGRESS entry (date, sub-lane viewer, closed IDs, vitest /
  Playwright / live output, what waits for upstream: ESC-C escalator variant, ASSET-02 freeze,
  splash style match) and, since viewer is the last open M1.x lane, ask the owner who writes
  `../platform/prompts/02-demo-hardening.md` (M1.8). Do not commit in `../platform`.

---

Tasks 13–15 implement the owner's decisions of 2026-11-22 ("1 A X"). They run in this order before
Task 12 Steps 2–4.

File safety for every task (owner, 2026-11-22): each agent writes only inside the repo or its
scratchpad and deletes only what it created. Build and test output that a tool empties first goes
to a fresh directory of that agent's own.

### Task 13: NFR-03 log-only in CI, per-run output directories (owner decision 3X)

**Files:**
- Modify: `e2e/splash.spec.ts`, `playwright.config.ts`, `README.md`, `SETUP.md`

**Interfaces:**
- NFR-03 smoke: without `CI`, a hard `≤ 10_000` ms assertion; with `CI`, the number is only logged
  (labelled `log only (CI)`), while the loading screen must still finish within the test timeout.
  Both modes always print the measured ms. No other assertion, limit, retry or skip changes.
- `E2E_BUILD_DIR` (default `dist`) is the build and preview directory of the Playwright web server;
  `E2E_OUTPUT_DIR` (default `./test-results/e2e`) is Playwright's outputDir. An agent sets both to
  fresh scratchpad paths, so a run empties only its own output.
- [ ] **Step 1:** RED: with the loading held past 10 s, the spec fails locally and, before the
  change, also with `CI=1`.
- [ ] **Step 2:** Implement; GREEN: the held load fails locally and passes with `CI=1`, logging the
  number; a load that never finishes fails in both modes.
- [ ] **Step 3:** Gates + e2e in the new directories; document the rule and both variables.
  Commit `test: log nfr-03 loading time only in ci`; push; CI green.

### Task 14: Overview cutaway (owner decision 1)

**Files:**
- Create: `src/scene/cutaway.ts`, `src/scene/cutaway.test.ts`, `e2e/cutaway.spec.ts`
- Modify: `src/camera/{presets,driver}.ts`, `src/camera/CameraRig.tsx`, `src/scene/StationModel.tsx`,
  `src/scene/Placeholders.tsx`, `src/scene/picking.ts` (if needed), `e2e/perf.spec.ts`, `README.md`

**Interfaces:**
- Cutaway as probed: hide `SHELL-baffles`, `SHELL-concourse-ceiling`, `SHELL-platform-ceiling`,
  `SHELL-led-strips`; `SHELL-concourse-floor`, `SHELL-concourse-walls`, `SHELL-platform-walls` at
  opacity 0.12 without depth write. Placeholder mode: the equivalent slabs.
- Active in the overview and during every flight, including the fly-in and a flight cancelled
  outside the station interior; concourse and platform presets land in the solid interior. Switched
  from `useFrame` with refs; materials cloned once and disposed; no frame > 100 ms on the switch.
- `PRESETS.overview` = eye (−105, 48, 42), target (−18, 2, 0). `FLY_IN_START` moves (`proposed`)
  so the fly-in still starts above and behind the entrance stub and descends to the overview.
- Picking in cutaway: hidden and ghosted shell surfaces do not block; trains, both platforms and
  facilities open by real clicks. In solid mode clicks still do not pass through floors.
- [ ] **Step 1:** RED unit tests: the mode per camera state, restore to the exact solid materials,
  picking in both modes. RED e2e at 1280×800 and 1440×900: gates, both tracks, a train and crowd
  are visible in the overview; real clicks on a train, each platform and each facility type from
  the overview; the solid interior after landing on concourse and platform; mid-flight not blank.
- [ ] **Step 2:** Implement; GREEN with assets and in placeholder mode; screenshots reviewed; report
  which of the 20 facilities are clickable from the overview.
- [ ] **Step 3:** `perf.spec.ts`: the 60 s capture spans overview cutaway, flights both ways and the
  whole incident (run in Task 12 Step 2).
- [ ] **Step 4:** Commit `feat(viewer): show station cutaway in overview and flights`; push.

### Task 15: ~720 px side-by-side support (owner decision 2A)

**Files:**
- Create: `src/camera/fov.ts`, `src/camera/fov.test.ts`, `e2e/narrow.spec.ts`
- Modify: `src/camera/CameraRig.tsx`, `src/styles/app.css`, `src/hud/*`, `src/selection/placement.ts`,
  `e2e/helpers.ts`, `README.md`

**Interfaces:**
- `fovFor(width: number, height: number): number`: exactly 50 at 1280×800 and 1440×900; widens as
  the aspect narrows (86 at 720×900, as probed); applied on resize, shared with the e2e helpers.
- Compact HUD from 720 px up to 1279 px: no clipped or overlapping element, no horizontal scroll;
  logo, title, clock, day type, speed, connection icon + word, language toggle, nav and presets
  stay usable and keyboard reachable. No change at ≥ 1280 px.
- Disclaimer verbatim and fully visible at 720 px, never covered, clear of the preset control, on
  the scene and the loading screen; popups and toasts fit.
- [ ] **Step 1:** RED tests: `fovFor`; e2e at 720×780 and 720×900 × ID/EN: disclaimer, no
  clipping/overlap, three toasts + two popups clear of the chip, real clicks from Peron on a train,
  the platform and ESC-P2, and from the overview on a train.
- [ ] **Step 2:** Implement; GREEN including every existing 1280/1440 spec; screenshots reviewed.
- [ ] **Step 3:** Commit `feat(viewer): support 720 px side-by-side layout`; push.

---

## Self-review notes

- Coverage: VIEW-01 T4/T5/T11; VIEW-02 T5; VIEW-03 T6/T11; VIEW-04 T7; VIEW-05…08 T8/T11; VIEW-09/10
  T9/T11; VIEW-11 T10; VIEW-12 T4/T11; VIEW-13 T3/T11; VIEW-14 T3/T11; VIEW-15 T5/T6; NFR-01 T11 perf;
  NFR-02 T11 payload; NFR-03 T11/T12; NFR-04 T3; NFR-07 T9/T11; NFR-09 T2; NFR-10 T4/T11; NFR-11 T4;
  NFR-13 every commit; NFR-15 T1 CI; NFR-17 T12 SETUP + placeholder mode; NFR-18 T1 CI; NFR-22
  T4/T8/T9; NFR-23 T2.
- Types: `SelectionTarget` defined in T5 (`src/selection/selection.ts`), used in T8/T11; `PresetId`
  defined in T4 (`src/camera/presets.ts`), used in T10; `Track`/`TrainId` from `types.ts` (T1).
