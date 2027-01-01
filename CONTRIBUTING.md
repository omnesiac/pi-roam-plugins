# Contributing

Start with the [development instructions](README.md#development). Use a separate
checkout from any installation: plugins are trusted code, and a symlink may point
at files you're editing. Review a branch before trusting its mise tasks or running
its npm scripts. No AWS account, production Pi or provider credentials are required.

1. Create a branch from the current `main`, in a fork if needed. Keep each change
   independently reviewable. Don't include generated dependency directories.
2. Test your change, including failures and access checks. Run `mise run check` and
   `mise run page`. Set `CHROMIUM_BIN` to your Chrome or Chromium executable if it
   isn't on PATH. A skipped suite isn't a pass. The link test reads Git's index;
   stage new plugin files before checking an installation.
3. Open a pull request against `main`. Describe the problem, changed behaviour,
   tests, and any new access or external requests. For UI changes, include a
   screenshot using sample data. Include manual test steps and expected results.
   Follow [the development Pi review workflow](docs/pr-review.md) to test the PR,
   retest fixes and return to `main`. The owner reviews changes before merge.

## Adding a plugin

Give it a unique name, README, manifest, lockfile, license information and tests
under `plugins/<folder>/`. The root dependency and check tasks discover plugin
packages automatically. Add an individually selectable link to `mise.toml` and
cover it in `tests/deployment.sh`. Document required sign-ins, permissions, any
billable operations and how to uninstall. Use public Pi Roam APIs and test that
installing the plugin by itself works. Don't assume a particular account, host
path or cloud provider.
