# SETUP — viewer (MacBook, from zero)

> Concept/demo — not an official MRT Jakarta product; data simulated.

Runs this repo alone. Public repo; no deploy, no hosting. Whole-system setup:
`../platform/docs/SETUP-MACBOOK.md` in the private companion repo `platform` (members only).

Mock mode needs only this repo. Members clone `platform` and `viewer` as siblings in one folder
(`platform` is needed for `pnpm gen:types`, `pnpm sync:upstream`, check-secrets and the stack).
Recommended `~/code/mrt3d-sim/`; any sibling folder works.

1. Install Homebrew, then `brew install git gh git-lfs node pnpm` and `gh auth login`. Node must be
   >= 26.13.1 (the scripts run TypeScript natively); pnpm 11.9.0 is pinned in `package.json`. No
   global npm installs. Machine-level setup: `../platform/docs/SETUP-MACBOOK.md`.
2. `cd ~/code/mrt3d-sim && gh repo clone mrt3d-sim/platform && gh repo clone mrt3d-sim/viewer`
3. `cd viewer && git config user.name "didapatria" && git config user.email "55367940+didapatria@users.noreply.github.com"`
4. `cp .env.example .env` (names only; mock mode needs no values).
5. `pnpm install`, then `pnpm dev:mock` and open http://localhost:5174 in desktop Chrome
   (viewport >= 1280×800). Faster playback: http://localhost:5174/?mockRate=10 (fixture at 10x).
6. Real station models (optional): clone `assets` next to `viewer`, run `git lfs install` once, then
   `git lfs pull` in `../assets`. The viewer serves `../assets/dist` at `/assets`; set `ASSETS_DIR` to
   use another folder. Without it the viewer runs a placeholder scene (console warning), so a clone
   without assets still works. CI runs placeholder mode; the NFR-02 payload check and the real-asset
   visuals are verified locally with `../assets` present.
7. Checks: `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e` (first e2e run needs
   `pnpm exec playwright install chromium`). NFR-03 (loading screen within 10 s) is a hard assertion locally and
   log-only in CI: any non-empty `CI` value, including `false` and `0`. The local acceptance run is
   `env -u CI pnpm e2e` (log line ends `hard limit`; CI's ends `log only (CI)`). `E2E_BUILD_DIR`
   (default `dist`) and `E2E_OUTPUT_DIR` (default `./test-results/e2e`) set the e2e build/preview and
   output directories. Playwright empties its output directory; Vite does not empty a build directory
   outside the repo, so use fresh, empty paths. Allowed: `dist` or `dist-<name>` and `test-results/e2e` or
   `test-results/e2e-<name>` inside the repo, or a path at least two levels below `/tmp`
   (`/private/tmp` on macOS); anything else is refused.
8. Against the api: `pnpm dev` with the stack up (`make up` in `../platform`). In compose, from
   `../platform`: `docker compose --profile viewer build viewer`, then
   `docker compose --profile viewer up -d --no-deps --wait viewer`.
9. Before every commit: `bash ../platform/scripts/check-secrets.sh .`
