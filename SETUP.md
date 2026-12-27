# SETUP — viewer (MacBook, from zero)

> Concept/demo — not an official MRT Jakarta product. All operational data is simulated.

No access to `platform`? The README's Run it steps are enough.

Runs this repo alone. The live site is https://3d.mrt3d.didapatria.com; its image: [Image for hosting](#image-for-hosting). Whole-system setup:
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

## Image for hosting

After a green run on `main` that changes more than documents, CI publishes `ghcr.io/mrt3d-sim/viewer` (tags: `main` and the commit; linux/amd64). It holds the
station from `dist` of the `assets` repo; the label `io.github.mrt3d-sim.assets.revision` names the commit it came from. The
addresses in `.env.example` are fixed when an image is built, so this one is built for the stand-in domain
`base-domain.invalid`, and `start.sh` puts `BASE_DOMAIN` in its place when the container starts:

`docker run -e BASE_DOMAIN=sim.example.org -p 5174:5174 ghcr.io/mrt3d-sim/viewer:main`

| App | Address with `BASE_DOMAIN=sim.example.org` |
|---|---|
| Landing page (`VITE_WEB_URL`) | `https://sim.example.org` |
| Dashboard (`VITE_DASHBOARD_URL`) | `https://dash.sim.example.org` |
| This viewer | `https://3d.sim.example.org` |
| `api` (`VITE_API_BASE_URL`, `VITE_WS_URL`) | `https://api.sim.example.org`, stream `wss://api.sim.example.org/api/v1/stream` |
| `auth` (`VITE_AUTH_URL`) | `https://auth.sim.example.org` |

- Without `BASE_DOMAIN`, or with anything but a domain in lower case, the container stops and says so. An image built with
  other addresses, such as the one of the compose stack, has no stand-in and needs no `BASE_DOMAIN`.
- The container speaks plain HTTP; HTTPS comes from a proxy in front of it.
- A Content-Security-Policy for the viewer needs `'unsafe-eval'` in `script-src` and `'self' blob:` in `worker-src`: the
  texture decoder (Basis Universal, from three.js) builds functions from strings inside its workers. Without them the loading
  screen never ends. `'self'` is for the worker that makes the noise of the surfaces; without it the page makes that itself,
  and the first picture comes later.
- The files in `/app/` and `/assets/h/` (the 3D station) have a content hash in their names and may be cached for good.
  Each model lies there a second time as `.glb.gz`; the container sends that one to every client that takes gzip, without a
  `Vary` header, so a shared cache in front of it has to add one.
  `/assets/manifest.json`, which lists the station files, the rest of `/assets/`, `/mock/` and the files in the root keep
  their names when they change.
