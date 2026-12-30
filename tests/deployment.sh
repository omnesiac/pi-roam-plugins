#!/bin/sh
# Run from the repo root. Keep the caller's config, plugins and mise state untouched.
set -eu
sandbox=$(mktemp -d "${TMPDIR:-/tmp}/roam-plugins.XXXXXXXX")
trap 'rm -rf "$sandbox"' EXIT
sandbox=$(cd "$sandbox" && pwd -P)
# Stay outside the real home directory so mise cannot discover ancestor configs.
root="$sandbox/clean checkout"
mkdir "$root"
cp mise.toml "$root/"
git ls-files -z plugins | git checkout-index --prefix="$root/" --stdin -z
cd "$root"
export HOME="$sandbox/home"
export XDG_CONFIG_HOME="$HOME/.config"
export MISE_CONFIG_DIR="$XDG_CONFIG_HOME/mise"
export MISE_GLOBAL_CONFIG_FILE="$MISE_CONFIG_DIR/config.toml"
export MISE_DATA_DIR="$HOME/data" MISE_CACHE_DIR="$HOME/cache" MISE_STATE_DIR="$HOME/state"
export MISE_TRUSTED_CONFIG_PATHS="$root"
plugins="$XDG_CONFIG_HOME/pi/plugins"
mkdir -p "$plugins/local-experiment"
set -- '~/.config/pi/plugins/commit-viewer' '~/.config/pi/plugins/subscription-usage' '~/.config/pi/plugins/voice'
mise dot apply --dry-run "$@"
for target do test ! -L "$plugins/${target##*/}"; done
mise dot apply --yes "$@"
mise dot apply --yes "$@"
test ! -L "$plugins"
test -d "$plugins/local-experiment"
for name in commit-viewer subscription-usage voice; do
  test -L "$plugins/$name"
  test "$(cd "$plugins/$name" && pwd -P)" = "$root/plugins/$name"
  test -f "$plugins/$name/plugin.json"
  test ! -e "$plugins/$name/node_modules"
done
