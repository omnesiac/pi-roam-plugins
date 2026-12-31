#!/bin/sh
# Run from the repository root. Only a fake CLI is on this test's PATH.
set -eu
sandbox=$(mktemp -d "${TMPDIR:-/tmp}/roam-dev.XXXXXXXX")
trap 'rm -rf "$sandbox"' EXIT
sandbox=$(cd "$sandbox" && pwd -P)
export HOME="$sandbox/fake home" XDG_CONFIG_HOME="$sandbox/live" PI_ROAM_DIR="$sandbox/live"
export OPENAI_API_KEY=canary SSH_AUTH_SOCK=canary
mkdir -p "$HOME" "$sandbox/live" "$sandbox/bin"
node=$(command -v node)
cat > "$sandbox/bin/pi-roam" <<'FAKE'
#!/bin/sh
set -eu
test "$2" = --dir
dir=$3
root=${dir%/pi}
test "$HOME" = "$root/home"
test "$PWD" = "$HOME"
test "$XDG_CONFIG_HOME" = "$HOME/config"
test "$XDG_STATE_HOME" = "$HOME/state"
test "$XDG_DATA_HOME" = "$HOME/data"
test "$XDG_CACHE_HOME" = "$HOME/cache"
test "$TMPDIR" = "$HOME/tmp"
test -z "${PI_ROAM_DIR-}${OPENAI_API_KEY-}${SSH_AUTH_SOCK-}"
echo "$1" >> "$root/calls"
echo 'test-sensitive-output' >&2
case "$1" in
  paths)
    test "$4" = --json
    [ ! -f "$root/mismatch" ] || dir=/wrong
    printf '{"config":"%s","data":"%s","state":"%s","plugins":["%s/plugins"],"cache":"%s/cache"}\n' "$dir" "$dir" "$dir" "$dir" "$dir" ;;
  status)
    if [ ! -f "$root/running" ]; then
      printf 'not running\n  data directory  %s\n' "$dir"
      exit 1
    fi
    [ ! -f "$root/redirect" ] || dir=/wrong
    printf 'running\n  data directory  %s\n  port  4321\n  listens on  127.0.0.1\n' "$dir" ;;
  start)
    test "$4 $5 $6 $7" = '--host 127.0.0.1 --port 0'
    echo 'test-sensitive-output'
    : > "$root/running" ;;
  apply) test ! -f "$root/fail" ;;
  stop) rm "$root/running" ;;
  *) exit 1 ;;
esac
FAKE
chmod 700 "$sandbox/bin/pi-roam"
run() {
  rc=0
  PATH="$sandbox/bin" "$node" scripts/dev.mjs "$@" > "$sandbox/result" 2>&1 || rc=$?
  if grep -q 'test-sensitive-output' "$sandbox/result"; then exit 1; fi
  return "$rc"
}
refuse() {
  if run "$@"; then exit 1; fi
}
run status
refuse apply
refuse start --dir "$sandbox/live"
run start
grep -q 'http://127.0.0.1:4321' "$sandbox/result"
set -- "$HOME"/.pi-roam-dev-*
root=$1
test -d "$root"
for name in commit-viewer subscription-usage voice; do
  test "$(readlink "$root/pi/plugins/$name")" = "$(pwd -P)/plugins/$name"
done
run start
test "$(grep -c '^start$' "$root/calls")" = 1
run apply
touch "$root/fail"
refuse apply
touch "$root/mismatch"
refuse stop
test "$(tail -1 "$root/calls")" = paths
rm "$root/mismatch"
touch "$root/redirect"
refuse stop
test "$(tail -1 "$root/calls")" = status
rm "$root/redirect"
run stop
run stop
run status
grep -q 'stopped' "$sandbox/result"
: > "$root/calls"
ln -s "$sandbox/live" "$root/pi/server.sock"
refuse stop
rm "$root/pi/server.sock"
rm "$root/pi/plugins/voice"
ln -s "$sandbox/live" "$root/pi/plugins/voice"
refuse start
mv "$root" "$sandbox/old"
ln -s "$sandbox/old" "$root"
refuse start
test ! -s "$sandbox/old/calls"
test -z "$(ls -A "$sandbox/live")"
echo 'Dev Pi lifecycle tests passed.'
