# Personal Pi Roam plugins

- [Commit viewer](plugins/commit-viewer/README.md): browse Git history in a session.
- [Subscription Usage](plugins/subscription-usage/README.md): show local Codex and Claude quota windows.
- [Voice](plugins/voice/README.md): talk to the session agent using an OpenAI API key.

## Deployment

Run `mise bootstrap` at the dotfiles root. Each plugin directory is linked into
`~/.config/pi/plugins/`, which every Pi Roam instance for this user discovers.
The parent directory and unrelated plugins are not managed. If a plugin was
previously registered as a local source, remove that registration in Pi Roam
before deploying its link: duplicate plugin names can prevent loading.

Start Pi Roam or choose **Apply** on the Plugins page after deployment or
source changes. No npm install is needed for normal use. Keep credentials and
runtime data local: configure Voice in Pi Roam and follow the Subscription Usage
README for CLI sign-in and optional Claude capture.

## Development

Each plugin has its own npm lockfile. From the plugin directory, use Node
26.15.1 or later for development without changing the repo's default Node:

```sh
mise exec node@26.15.1 -- npm ci --ignore-scripts
mise exec node@26.15.1 -- npm run check
mise exec node@26.15.1 -- npm test
```

Commit viewer also has browser tests (`mise exec node@26.15.1 -- npm run test:page`)
that require Chrome or Chromium. To add a plugin, add a directory symlink entry
in `mise/config.toml` and update the deployment test in `tests/test_dotfile_deployment.py`.
