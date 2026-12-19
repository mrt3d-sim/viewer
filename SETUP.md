# SETUP — viewer (MacBook, from zero)

> Concept/demo — not an official MRT Jakarta product. All operational data is simulated.

No access to `platform`? The README's Run it steps are enough.

Runs this repo alone. Public repo; no deploy, no hosting. Whole-system setup:
`../platform/docs/SETUP-MACBOOK.md` in the private companion repo `platform` (members only).

Mock mode needs only this repo. Members clone `platform` and `viewer` as siblings in one folder
(`platform` is needed for `pnpm gen:types`, `pnpm sync:upstream`, check-secrets and the stack).
Recommended `~/code/mrt3d-sim/`; any sibling folder works.

1. Install Homebrew, then `brew install git gh git-lfs node pnpm` and `gh auth login`. Node 24 or
   newer; `.nvmrc` pins 26 (the scripts run TypeScript natively); pnpm 11.9.0 is pinned in `package.json`. No
   global npm installs. Machine-level setup: `../platform/docs/SETUP-MACBOOK.md`.
2. `cd ~/code/mrt3d-sim && gh repo clone mrt3d-sim/platform && gh repo clone mrt3d-sim/viewer`
3. `cd viewer && git config user.name "Your Name" && git config user.email "you@example.com"`
4. `cp .env.example .env` (names only; mock mode needs no values).
5. `pnpm install`, then `pnpm dev:mock` and open http://localhost:5174 in desktop Chrome
   (viewport >= 1280×800). Faster playback: http://localhost:5174/?mockRate=10 (fixture at 10x).
6. Real station models (optional), from the folder that holds `viewer/` (`git lfs install` once per machine):

   ```bash
   GIT_LFS_SKIP_SMUDGE=1 git clone https://github.com/mrt3d-sim/assets && cd assets && git lfs pull -I "dist/**"
   ```

   The viewer serves `../assets/dist` at `/assets`; set `ASSETS_DIR` to use another folder. Without it the viewer runs a
   placeholder scene, with a chip on screen that says so.
7. Checks: `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e` (first e2e run needs
   `pnpm exec playwright install chromium`). Local and CI differences, ports and output folders: `docs/notes.md` "Checks".
8. Against the api: `pnpm dev` with the stack up (`make up` in `../platform`). For sign-in set
   `VITE_AUTH_URL=http://localhost:8083` in `.env`; empty, nobody can sign in. In compose, from
   `../platform`: `docker compose --profile viewer build viewer`, then
   `docker compose --profile viewer up -d --no-deps --wait viewer`.
9. Before every commit: `bash ../platform/scripts/check-secrets.sh .`
