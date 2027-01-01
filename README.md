# Pi Roam plugins

Install one or more plugins independently on a Pi Roam host. No particular cloud
provider or infrastructure repository is required. See [Contributing](CONTRIBUTING.md)
for the development and review workflow.

- [Commit viewer](plugins/commit-viewer/README.md): browse Git history in a session.
- [Subscription Usage](plugins/subscription-usage/README.md): show Codex and Claude quotas and optional Radius seat and budget usage.
- [Voice](plugins/voice/README.md): talk to the session agent using an OpenAI API key.

## Deployment

For one plugin without a persistent checkout or mise, see [standalone source archives](docs/releases.md).

Use a clean checkout on the machine running Pi Roam. Keep it at a stable path:
Pi Roam reads the plugin files through symlinks, not copies. For the server, pin a
reviewed commit and run the commands as the non-root Pi Roam user. No `npm install`
or desktop dotfiles bootstrap is needed at runtime.

Review `mise.toml`, then from the repository root with mise 2026.10.4 or newer:

```sh
mise trust
set -- '~/.config/pi/plugins/commit-viewer' '~/.config/pi/plugins/subscription-usage' '~/.config/pi/plugins/voice'
mise dot apply --dry-run "$@"
mise dot apply "$@"
```

Inspect the preview first. Select only the desired targets; don't use `--force`
or `--prune`. Do not leave another bootstrap managing the same links, or register
another copy of the same plugin with Pi Roam. The parent directory and unrelated
plugins should remain untouched. Start Pi Roam or choose **Apply** on the Plugins
page and verify that each selected plugin is loaded once. To roll back, restore
the previous checkout revision and apply again.

Use a separate development checkout. Never commit credentials, quota snapshots,
local state or recordings. Configure Voice through Pi Roam. Subscription Usage
reads Radius usage through the Pi’s sign-in and CLI data on the host running the plugin, not on a connected phone or laptop.

## Development

[How to test a PR on a running development Pi](docs/pr-review.md) covers browser review,
branch switching, retesting revisions and returning to `main`.

For a private loopback Pi that loads the plugins from this checkout, see
[Local development Pi](docs/local-dev.md). No deployment or production links required.

Each plugin has an independent lockfile. The development tools target Node
26.15.1 and Pi Roam 1.12.0. After reviewing and trusting `mise.toml`:

```sh
mise install
mise run deps   # locked npm dependencies; lifecycle scripts disabled
mise run check  # types, formatting, plugin checks, unit tests and isolated link test
mise run page   # Commit viewer browser suite; needs Chrome or Chromium
```

`sh tests/deployment.sh` also works without installing npm dependencies. It uses
the staged plugin files and a disposable home to check a fresh install and a
second application without touching live plugin links.
