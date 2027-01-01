# Local development Pi

Test all three plugins together without installing them in your usual Pi. Use a
separate, trusted development checkout on Linux or macOS with Node 26.15.1,
mise 2026.10.4 or newer and the `pi-roam` CLI (tested with 1.12.0) on PATH.
Review `mise.toml` and the plugins before running them. From the repository root:

```sh
mise trust
mise install
mise run dev:start
mise run dev:status
# Edit a plugin, then:
mise run dev:apply
mise run dev:stop
```

`start` runs a background server on `127.0.0.1` with an OS-assigned port.
`status` shows the current local URL and dev directory, not a login link.
Repeat starts reuse the running Pi. Apply can take a minute. Stop preserves
state. Stop before moving or deleting a checkout. For ordinary plugin-only
branches use [Test a PR](pr-review.md) to switch and apply without stopping.
If a service manages this same checkout, use only `dev:status` and `dev:apply`;
let the service handle start and stop.

For browser access use a separate browser profile. **Only in a private local
terminal**, while the dev Pi is running, request a temporary owner link with
`pi-roam login --link --dir /absolute/dev/directory --host 127.0.0.1 --port 0`.
Substitute the exact `Dev Pi directory` printed by `dev:status` (including the
final `pi`). Never omit `--dir`. Login can start a server if stopped, so use
`dev:start` first. Do not put the link in chat, logs, recordings or issue reports.

## Optional persistent review Pi

Only for an owner who explicitly wants remote access to a **trusted** review
checkout, not a disposable test. First use `dev:status` to confirm the Pi is
running. In a **private interactive terminal** as the development user, on a
reviewed `main`, run `node scripts/dev.mjs login`. This requests a **new Radius
sign-in** for that dev directory and enables remote access through Radius on
approval. Never paste codes or links in chat. The command refuses redirected
output and doesn't need your production login. Under **Global → Radius** set
**Name** to `Development Pi` and bookmark its Radius address. The local port
may change after a restart. Do not enroll or replace the device agent.

Radius sign-in can grant access to other Pis, models and tools. Review the
account and its organization, disable unnecessary integrations and avoid
billable sessions. Prefer a dedicated test account. Sign out and disable
remote access in the **development** Pi when no longer needed. Stopping the
process alone doesn't erase the sign-in.

## What is isolated

- Each checkout has a private `~/.pi-roam-dev-<hash>/` based on its physical
  path. `home/` holds the dev HOME, XDG and temporary folders. `pi/` is the
  explicit `--dir`. Its `plugins/` links point directly to this checkout.
  No `mise dot apply` is needed. The tasks check `paths --json`, directory
  ownership and permissions, symlinks and server status before making changes.
- The tasks pass a minimal environment rather than copying tokens, SSH agent,
  provider settings or shell configuration. They suppress CLI output including
  owner links. Inspect `logs/server.log` inside the printed directory privately
  if needed. For disposable tests do not sign in to providers, enable remote access, add
  plugin sources or introduce other symlinks in this disposable Pi.
- This is **not a sandbox**. Plugins still run as your Unix user with access to
  that user's files and network. Use a separate account or VM for untrusted code.
- To reset, stop first, verify the checkout path in the parent folder's
  `checkout` file, then remove only that private `.pi-roam-dev-<hash>` folder.
  If verification fails, inspect the paths; never substitute a bare CLI command.

`sh tests/dev.sh` tests the lifecycle and refusal cases with a fake CLI and
disposable home. It doesn't require Pi Roam. The four tasks above are the
optional real-server smoke test.
