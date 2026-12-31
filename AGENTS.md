# Working on Pi Roam plugins

- Read `README.md` and the affected plugin's README first. Each folder in `plugins/`
  is a standalone plugin with its own manifest, tests and lockfile. Keep it usable
  without this repository's other plugins, companion infrastructure or a build step.
- Work on a feature branch, not `main`. Use a fork when you lack write access.
  Submit focused PRs for owner review. Never merge, release or change a live Pi
  on the strength of a request to edit source.
- Use the versioned Pi Roam public APIs. Enforce access on the server, not just
  in the page. Keep credentials and provider responses out of logs and fixtures.
  Mock network services; don't start billable sessions in tests.
- After reviewing `mise.toml`, use `mise run deps`, `mise run check` and `mise run page`
  from the root. For one plugin run `npm run check && npm test` in its folder.
  Add regression tests. Note skipped browser tests and any manual steps in the PR.
- The link test uses staged plugin files and a temporary home. Never run `mise dot apply`
  against a real home or use an unqualified `pi-roam apply` as a test. Don't edit
  installed releases, move production links or restart the host service.
- Keep setup, access, provider costs and data handling documented when they change.
  Don't commit local settings, recordings, snapshots, tokens or server state.
