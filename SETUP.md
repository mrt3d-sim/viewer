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
2. `cd ~/code/mrt3d-sim && git clone https://github.com/mrt3d-sim/viewer`. Members only, optional:
   `git clone https://github.com/mrt3d-sim/platform` in the same folder.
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
8. Against the api: `pnpm dev` with the stack up (`make up` in `../platform`). The viewer has no
   sign-in, because a visitor can change nothing in it. To see "Return to real time" in the clock's popover, set
   `VITE_AUTH_URL=http://localhost:8083` in `.env` and sign in on the dashboard (http://localhost:5173) with an account that
   may control the simulation; the two share the session. Empty: the control is never there. In compose, from
   `../platform`: `docker compose --profile viewer build viewer`, then
   `docker compose --profile viewer up -d --no-deps --wait viewer`.
9. Live acceptance, `e2e/live.spec.ts` (optional). **Only against a throwaway stack**: it resets the simulation and restarts
   the api. Nothing has a default: without one of the required variables below it stops and names what is missing. It needs
   rabbitmq, postgres, simulator, api and auth, and a build of the viewer and of the dashboard that use them:

   ```bash
   LIVE_API=1 VIEWER_URL=<viewer> DASHBOARD_URL=<dashboard> API_BASE_URL=<api> AUTH_URL=<auth> \
     COMPOSE_PROJECT_NAME=<name> DEMO_BEARER=<access token> pnpm exec playwright test --project live-api
   ```

   | Variable | Meaning |
   |---|---|
   | `DEMO_BEARER` | Access token of an account with `sim.control`, valid for 10 minutes: `docker compose -p <name> exec -T auth /auth token mint --login <username>` in `../platform` |
   | `API_BASE_URL` | The api; its stream address follows from it |
   | `AUTH_URL` | The auth service |
   | `VIEWER_URL` | The viewer, a build and not the dev server |
   | `DASHBOARD_URL` | The dashboard, a build and not the dev server |
   | `COMPOSE_PROJECT_NAME` | Read by docker compose: the stack whose api is restarted |
   | `COMPOSE_FILE` | Optional, also read by docker compose; needed when the stack has a second compose file |

   Addresses have no slash at the end. For a stack beside the usual one, start the five services by name under their own
   project name (`docker compose -p <name>`), with a second compose file that gives them other ports (`ports: !override [...]`, because
   compose merges lists) and the matching `CORS_ALLOWED_ORIGINS` and `AUTH_ISSUER` (api), `AUTH_PUBLIC_ORIGIN`,
   `AUTH_ALLOWED_ORIGINS`, `AUTH_ADMIN_URL` and `AUTH_HOME_URL` (auth). `COMPOSE_PROJECT_NAME` is that name, and
   `COMPOSE_FILE` names both files. Afterwards: `docker compose -p <name> down -v`.
10. Before every commit: `bash ../platform/scripts/check-secrets.sh .`
