# Viewer M1.8 Demo Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline, per
> `../platform/prompts/02-demo-hardening.md`). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close viewer items V1 (platform 1 overview click area, decision 28 option P1-a) and V2
(re-sample overview hits on STR-C1 and STR-P5; propose a fix to the owner if still low).

**Architecture:** Platform 2 already has a spare, cutaway-only pick volume (`PLATFORM_2_REACH`,
6196910) that wins only where no real pick is hit. V1 gives platform 1 the mirrored volume reaching
west to its screen-door rail. V2 is measurement only unless the owner approves a fix.

**Tech Stack:** React Three Fiber, three.js, Vitest, Playwright.

**Spec:** `../platform/prompts/02-demo-hardening.md` (V1, V2), PROGRESS decision 28, viewer
acceptance `docs/acceptance/2026-11-23-m1.6.md` items h and m.

## Global Constraints

- No new features, no contract changes, no asset changes; no change to STR-C1/STR-P5 without the
  owner's OK.
- Never run pnpm with `CI` set in this checkout; write only inside this repo or the scratchpad.
- `bash ../platform/scripts/check-secrets.sh .` exits 0 before every commit; Conventional Commits;
  push to `main` after each commit.
- Full gate before handoff: lint, typecheck, unit tests, Playwright, codegen drift, check-secrets.

## Review Focus

1. The platform 1 reach must never beat a real pick (train on track 1, PSD-1, escalators, benches
   area facilities) — covered by the existing `choosePick with a spare volume` unit tests and the
   overview "real clicks" e2e that now runs with the reach in place.
2. The reach must not exist outside the cutaway (concourse/Peron presets): `spareRaycast` already
   gates it; e2e "concourse and Peron land in the solid interior" must stay green.
3. Platform 2 hit rate must not drop (its ≥ 8 of 10 test stays).
4. Both viewports in `VIEWPORTS` (1280×800, 1440×900) and the ~720 px split.

---

### Task 1: V1 — platform 1 reach (P1-a)

**Files:**
- Modify: `src/scene/layout.ts` (replace `PLATFORM_2_REACH` with `PLATFORM_REACH: Record<Track, HitBox>`)
- Modify: `src/scene/PlatformVolumes.tsx` (spare volume for both tracks)
- Test: `e2e/cutaway.spec.ts`, `src/scene/layout.test.ts` if present

**Interfaces:**
- Produces: `PLATFORM_REACH: Record<Track, HitBox>`; track 2 equals the old `PLATFORM_2_REACH`
  (`size [PLATFORM_LENGTH, 2.75, 5.05]`, `centre [0, 1.375, 2.525]`); track 1 mirrored in z
  (`centre [0, 1.375, -2.525]`).

- [ ] **Step 1: Failing test.** Generalise `platform2Opened` to `platformOpened(page, track)`
  clicking `[-63 + 14 i, 0, ±2.5]`, i = 0…9 (the M1.6 middle-line sampling); add
  `platform 1 is easy to hit from the overview, with and without trains` expecting ≥ 8 of 10 in
  both states; log the counts.
- [ ] **Step 2:** `pnpm exec playwright test e2e/cutaway.spec.ts -g "platform 1"` → FAIL (~3 of 10).
- [ ] **Step 3:** Implement `PLATFORM_REACH` and render it for both tracks.
- [ ] **Step 4:** Same command → PASS; record the counts; run the whole `cutaway.spec.ts` and
  `pnpm test`.
- [ ] **Step 5:** Commit `fix(viewer): extend platform 1 hit area west in cutaway`, push.

### Task 2: V2 — STR-C1 and STR-P5 sampling

**Files:**
- Test: `e2e/cutaway.spec.ts` (log-only probe, kept as a soft report so the numbers are reproducible)

- [ ] **Step 1:** Add `overview hits on STR-C1 and STR-P5 (V2, report)`: 11 points evenly along each
  stair's length (x from `centre.x − length/2` to `+length/2`) on its box's centre line at the
  drawn height used in `OVERVIEW_AIM` (STR-C1 y 7.74 z −1.3; STR-P5 y 2.19 z 1.2); count clicks
  that open the stair; `console.log` the counts. Assertion: at least 1 (today's floor), so it
  guards against regression without deciding the target.
- [ ] **Step 2:** Run at both viewports; record counts.
- [ ] **Step 3:** If either stays low (< 6 of 11), write a fix proposal for the owner (options and
  trade-offs) and stop on that item; no code change.
- [ ] **Step 4:** Commit `test(viewer): report overview hits on STR-C1 and STR-P5`, push.

### Task 3: Gate and handoff

- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm e2e`, `pnpm gen:types` + `git diff --exit-code`,
  check-secrets — all green with output.
- [ ] Wait for CI green on the pushed HEAD (`gh run list`).
- [ ] `docs/acceptance/2026-12-03-m1.8.md` with numbers; print the PROGRESS handoff block.
