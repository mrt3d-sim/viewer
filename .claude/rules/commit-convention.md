# Commit convention

- Conventional Commits: `feat(scope):`, `fix(scope):`, `chore:`, `docs:`, `refactor(scope):`.
- Subject under 72 characters. One logical change per commit. No `Co-Authored-By`.
- Run `bash ../platform/scripts/check-secrets.sh .` before every commit; changes reach `main` by a pull request (`CLAUDE.md`).
- Identity comes from the repo git config.
