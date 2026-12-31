# Standalone plugin source archives

Each archive contains one plugin, ready for Pi Roam. No infrastructure repo, AWS
account, npm install, or build step on the Pi is required. Plugins run trusted
code: review the pinned source and its README before installing.

## Build or obtain an archive

From the repository root on a build machine with Git and Node 26.15.1:

```sh
# All plugins at HEAD, one archive each
node scripts/releases.mjs dist

# Or just one (or list more folder names after it) at an exact commit
pin=$(git rev-parse HEAD)  # replace with your reviewed full commit ID
node scripts/releases.mjs selected "$pin" subscription-usage
```

Use a **new** output directory each time. The build reads Git objects, not local
edits, the index or `node_modules`. Use a trusted checkout with default Git
attributes. The commit must be available locally and include the project LICENSE.
Older pins without LICENSE still work with the original Git checkout deployment;
the archive builder doesn't redistribute them. Existing `git archive` consumers
can continue pinning the repository commit and selecting `plugins/` directly.

Alternatively, open **Plugin archives** under GitHub Actions on `main`, download
`plugins-<commit>` from a trusted run and unzip it. The job tests the packager on
pull requests and stores a temporary artifact on `main` pushes and manual `main`
runs. It doesn't publish a release,
install plugins, or replace normal code review and CI.

- `<folder>-<version>-<full-commit>.tar.gz` contains `LICENSE` and
  `plugins/<folder>/` including source, docs, tests and package metadata.
- `catalog.json` (schema version 1) records the exact `commit` and one entry per
  selected plugin: folder `slug`, manifest `name`, `version`, `title`, `description`,
  required plugins, declared Pi Roam and Node ranges, plugin `path`, `archive`
  filename and compressed `sha256`. The folder and plugin name can differ.
- `SHA256SUMS` covers the archives and catalog. A checksum detects corruption;
  it doesn't authenticate the author. Obtain hashes from a trusted build, not
  just the same untrusted mirror as the archive. Pin the commit and hash, not
  just the plugin version. Use the same Git and Node versions when rebuilding.

## Install one plugin

Transfer just the desired archive to the machine running Pi Roam. Compare its
SHA-256 with the trusted catalog entry **before** extracting (`sha256sum FILE`
on Linux, `shasum -a 256 FILE` on macOS). With the whole build directory, run
`sha256sum -c SHA256SUMS` or `shasum -a 256 -c SHA256SUMS` there.

For example, as the non-root user running Pi Roam, from a directory containing
only one verified Subscription Usage archive of that version:

```sh
(
  set -eu
  base="$HOME/.local/share/pi-plugin-releases"
  mkdir -p "$base"
  release=$(mktemp -d "$base/subscription-usage.XXXXXXXX")
  tar -xzf subscription-usage-0.1.0-*.tar.gz -C "$release"
  plugin="$release/plugins/subscription-usage"
  printf 'Plugin folder: %s\n' "$plugin"
  pi-roam plugin check "$plugin"
)
```

Keep this directory in place. After reviewing it, use `pi-roam paths` to identify
**that Pi's own** plugins directory. Do not install if the same plugin is already
registered, linked or managed elsewhere. For a fresh install, substitute the
printed absolute paths below, keeping the final folder name:

```sh
(
  set -eu
  root='/absolute/path/to/your/pi/plugins'
  plugin='/absolute/path/printed/above/plugins/subscription-usage'
  mkdir -p "$root"
  target="$root/subscription-usage"
  test ! -e "$target" && test ! -L "$target"
  ln -s "$plugin" "$target"
)
```

Start Pi Roam or choose **Apply** on its Plugins page. Verify the selected plugin
loads once. For updates, verify and unpack to a new directory, record the previous
link target, then remove **only the symlink you created**, link the new folder and
apply again. Restore the previous link to roll back the code, or remove the link
and apply to uninstall. This does not revert or erase plugin data.

## Test the builder

Run `node --test tests/releases.test.mjs` from the repository root (requires
Git, Node and `tar`). It checks full and selective builds, contents against Git,
metadata and checksums, and refusal of invalid requests. No live Pi is needed.
