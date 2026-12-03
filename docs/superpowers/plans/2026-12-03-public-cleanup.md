# Public cleanup (viewer) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline, per
> `../platform/prompts/03-public-cleanup.md`). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the real MRT Jakarta logo in `viewer` with the original "MRT3D Sim" project mark
from `../assets`, sync the splash rebuilt from that mark, remove the logo download script, and clear
the public-release scan in this repo.

**Architecture:** No new code paths. `../assets/dist/brand/logo-white.{png,provenance.json}` are
copied over `src/assets/brand/` (same file names, same `SignBand.tsx` import); `pnpm sync:upstream`
copies the new `dist/splash.lottie` (markers contract unchanged, guarded by `sync:upstream --check`
in CI). A unit test pins the brand files to the original mark.

**Tech Stack:** React + Vite + R3F, Vitest, Playwright.

**Spec:** `../platform/prompts/03-public-cleanup.md` (owner decisions 2026-11-23; F5, F6);
`../assets/docs/superpowers/plans/2026-12-03-public-cleanup.md` (brand outputs).

## Global Constraints

- No breaking changes: same file names (`src/assets/brand/logo-white.png`,
  `logo-white.provenance.json`, `public/splash.lottie`, `src/splash/splash-markers.json`), ports,
  commands, message keys (`brand.logo_alt` stays as a key).
- Splash markers `intro 0–72`, `loop 72–120`, `outro 120–135`, `reducedMotionFrame 72`;
  size ≤ 300,000 B; timing gates unchanged.
- Disclaimer verbatim, station names, public-source citations kept.
- `.claude/` is owner-edited: F6 goes out as a patch file in the scratchpad.
- No history rewrite. check-secrets before every commit; push `main` after each commit.
- Scan command (prompt 03) afterwards returns only `.claude/rules/data-safety.md` (owner patch) and
  the generic Vite "dev server" wording in `e2e/live.spec.ts` and `vite-plugins/stationAssets*`
  (not internal infrastructure).

## Review Focus

- Logo PNG is now 746×144 (aspect ≈ 5.2, ~104 px wide at 20 px high) instead of the old ~71 px:
  the sign band at 720 px must not overflow → existing `e2e/narrow.spec.ts` covers it.
- Provenance must not keep the jakartamrt.co.id logo URL → brand test asserts no `url` key and no
  `jakartamrt` text.
- Local brand copy drifting from `../assets` → brand test compares sha256 when `../assets` is present.
- Alt text still "MRT Jakarta logo" (implies the official logo) → brand test asserts `MRT3D Sim`.
- Splash drift after assets rebuild → `pnpm sync:upstream --check` is red until synced.

---

### Task 1: Sync splash rebuilt from the project mark

**Files:** Modify: `public/splash.lottie` (via `pnpm sync:upstream`)

- [ ] Step 1: `pnpm sync:upstream --check` → exit 1 (drift: sha256 mismatch).
- [ ] Step 2: `pnpm sync:upstream`.
- [ ] Step 3: `pnpm sync:upstream --check` → exit 0; `pnpm test` → PASS.
- [ ] Step 4: Commit `feat(viewer): sync splash rebuilt from original project mark`.

### Task 2: Original project mark in the sign band

**Files:**
- Create: `test/brand.test.ts`
- Modify: `src/assets/brand/logo-white.png`, `src/assets/brand/logo-white.provenance.json` (copied
  from `../assets/dist/brand/`), `src/i18n/id.json`, `src/i18n/en.json` (`brand.logo_alt` →
  `"MRT3D Sim"`)
- Delete: `scripts/fetch-logo.sh`

- [ ] Step 1: `test/brand.test.ts`:
  - provenance `note === 'original project mark'`, `name === 'MRT3D Sim project mark'`, no `url`
    key, raw text does not match `/jakartamrt/i`;
  - `sha256(logo-white.png) === provenance.sha256`;
  - if `../assets/dist/brand/logo-white.png` exists (not an LFS pointer): sha256 of both equal;
  - `existsSync('scripts/fetch-logo.sh') === false`;
  - `id.json` and `en.json` `brand.logo_alt === 'MRT3D Sim'`.
- [ ] Step 2: `pnpm test test/brand.test.ts` → FAIL.
- [ ] Step 3: Copy the two files, delete the script, set the alt text.
- [ ] Step 4: `pnpm test`, `pnpm build`, `pnpm e2e narrow disclaimer splash` → PASS; look at a
  1280×800 screenshot of the sign band.
- [ ] Step 5: Commit `feat(viewer): replace MRT logo with original project mark`.

### Task 3: Neutral wording and F6 patch

**Files:**
- Modify: `CLAUDE.md` line 50 → "No credentials in any file, prompt, commit or log. No internal
  systems, dev servers or databases." is the F6 wording, but CLAUDE.md is not under `.claude/`:
  use "No internal systems or non-public data; data only from public sources."
- Modify: `docs/superpowers/plans/2026-11-22-phase1-01e-viewer.md` (top line "Edited 2026-12-03 for
  public release; decisions unchanged."; logo lines describe the copied project mark, no download
  script), `docs/acceptance/2026-11-23-m1.6.md:60` (NFR-23 row: original project mark, historical
  note).
- Create (scratchpad, not committed): `data-safety.patch` for `.claude/rules/data-safety.md` line 4.

- [ ] Step 1: Re-run the scan → only the expected lines (Global Constraints) remain.
- [ ] Step 2: Full gate: `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e &&
  pnpm sync:upstream --check`.
- [ ] Step 3: check-secrets, commit `docs: neutral wording for public release`, push.
- [ ] Step 4: Print the F6 patch and the handoff block for `platform` PROGRESS.
