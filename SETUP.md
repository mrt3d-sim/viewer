# SETUP — viewer (MacBook, from zero)

> Concept/demo — not an official MRT Jakarta product; data simulated.

Runs this repo alone. Whole-system setup: `../platform/docs/SETUP-MACBOOK.md`.

Clone `platform` and `viewer` as siblings in one folder. Recommended `~/code/mrt3d-sim/`; any
sibling folder works.

1. Install Homebrew, then `brew install git gh node@24 pnpm` and `gh auth login`.
   `node@24` is keg-only: add `export PATH="$(brew --prefix node@24)/bin:$PATH"` to `~/.zshrc`
   (see `../platform/docs/SETUP-MACBOOK.md`). No global npm installs; tools run via `pnpm dlx` or
   as project devDependencies (planned, versions pinned in Phase 1).
2. `cd ~/code/mrt3d-sim && gh repo clone mrt3d-sim/platform && gh repo clone mrt3d-sim/viewer`
3. `cd viewer && git config user.name "didapatria" && git config user.email "55367940+didapatria@users.noreply.github.com"`
4. `cp .env.example .env` (names only; mock mode needs no values).
5. Planned — Phase 1 (no product code yet): `pnpm install`, then `pnpm dev:mock`, open
   http://localhost:5174 in desktop Chrome (viewport ≥ 1280×800).
6. Before every commit: `bash ../platform/scripts/check-secrets.sh .`
