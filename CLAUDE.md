# Working in this repo

## Commits: keep them atomic

- **One logical change per commit.** A bug fix, a feature, a refactor, a
  dependency or a docs change each get their own commit. Never bundle
  unrelated changes, even small ones.
- **Every commit must pass `npm test`.** Don't commit a red tree and fix it in
  the next commit; fold the fix into the commit it belongs to (before pushing).
- **A change that touches both languages lands together.** If a geometry fix
  applies to `web/patterns.js` and `python/kirigami.py`, change both in the
  same commit so they never disagree.
- **Tests travel with the code they cover** — add or update them in the same
  commit as the change.
- **Conventional messages:** `type(scope): summary` in the imperative, e.g.
  `fix(spiral): skip the spiral cut when no turn fits`. Types used here:
  `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `style`, `chore`.
  Add a body when the *why* isn't obvious.
- Don't rewrite history that has been pushed to `origin`.

## Project notes

- `web/patterns.js` is the single source of geometry for the UI and tests;
  `python/kirigami.py` mirrors it for the CLI. Keep them in sync.
- The UI has no build step: `web/index.html` must keep working when opened
  straight from disk (classic `<script>` tags, no ES modules).
- Lattice rule: cut every interior edge, leaving a hinge at exactly one end,
  so each hinge joins exactly two pieces.
- User-facing inputs (sliders, typed values, URL parameters) must be clamped to
  the limits in `PATTERNS`, since out-of-range values can stall the generators.
