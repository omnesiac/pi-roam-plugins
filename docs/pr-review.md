# Test a plugin pull request on one development Pi

Use a single, trusted development checkout and bookmark the development Pi. The
plugins follow the files in that checkout, not the PR number or a GitHub event.
Pi notices edits, but **Apply** loads them. Switching Git branches alone isn't a test.

## Reviewing in the browser

1. Ask the developer (or your agent): **“Load plugin PR #12 on the development Pi,
   tell me the commit, and give me the steps to test it.”** Confirm the commit
   matches the PR. No production installation or merge is needed.
2. Open the **Development Pi** bookmark, not your normal Pi. Reload the page and
   check **Plugins** for failed or pending entries. Try the PR's test steps. Check
   one nearby feature that should still work. Use sample data, not live credentials.
3. Report what you did, what you expected and what happened. After a fix, ask
   for the new commit to be applied, then refresh the same bookmark. One person
   switching branches affects **everyone** on this development Pi.
4. Approve and merge only after reviewing the latest diff, test results and UI.
   Ask the developer to return the checkout to `main` and apply again, even if
   the PR was closed without merging. Production is separate: a pinned install
   stays pinned; an opted-in updater waits for its own checks on merged `main`.

## Developer workflow

Use [the local launcher](local-dev.md) or a development Pi already running as a
service. Keep this checkout separate from production links. Only test **trusted,
reviewed code**: plugins and repository scripts run as your Unix user. A reboot
could load whatever is checked out, even before you choose Apply. Use an isolated
VM for untrusted contributions. Never run `mise dot apply` or a bare `pi-roam apply`
to test a branch.

1. Start a feature branch from current `main`. Implement, add regression tests,
   and run the [contributor checks](../CONTRIBUTING.md). Push a focused PR.
   Include a short checklist with a starting screen, steps, expected results,
   and any required fixtures or sign-ins. Mention skipped tests and costs.
2. If that exact branch is already checked out and clean, just run
   `mise run dev:apply`. Otherwise use the commands below. Send the reviewer
   the PR link, tested SHA and checklist. Keep the checkout on that revision
   during review; don't start unrelated work there.
3. For revisions, edit on the feature branch (not a detached checkout), test,
   push and reapply. If reviewing another developer's PR, repeat the checkout
   steps for the new head. GitHub updates don't change your working files.

### Load or refresh a PR yourself

Run in the **development** checkout as its owner. Use the intended repository
(`gh repo view`), not a fork's PR with the same number. Review the diff and
head commit on GitHub first, including any changes to scripts or mise tasks.

```sh
mise run dev:status                    # must be running
pwd
git status --short --branch            # stop for local changes or unpushed work
```

For a plugin-only change that keeps the same launcher, folders and plugin IDs:

```sh
pr=12                                  # replace with your PR number
gh pr checkout "$pr" --detach && git rev-parse HEAD
```

Compare the printed SHA with the reviewed head. If it differs, **stop** and
review the new commit. Confirm the checkout is clean. Then:

```sh
mise run dev:apply                     # reloads only this checkout's Pi
```

Wait for all three plugins to report loaded. The browser's **Apply** on the
**development** Pi also works; check plugin states yourself in that case.
No need to reinstall links or restart. If mise asks to trust changed config,
inspect it first. Never force checkout, clean or reset someone else's work.

### Return to main or recover from a broken plugin

Check for local work again. With a clean checkout and `main` tracking the
intended upstream:

```sh
git switch main && git pull --ff-only && mise run dev:apply
```

Verify `main` matches the expected upstream SHA and refresh the browser. If Git
refuses, resolve the divergence without discarding work. If a plugin fails to
load, inspect the development Plugins page and reapply a known-good revision.
This restores **code**, not prior data, settings or migrations.

For changes to the launcher, plugin layout, dependencies requiring a reinstall,
or host integration, stop the development Pi **before** switching, review the
setup changes and start it again afterwards. Use the same supervisor that
started it (`dev:stop`/`dev:start` locally, or the administrator's service
controls). Don't test infrastructure changes by applying a plugin branch.
