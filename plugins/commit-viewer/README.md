# Commit viewer

Open **+ → Commits** in the session’s pane area. It uses the current conversation’s machine and working folder. Each session gets the same plugin, not a copy of a widget. A folder change opens a fresh viewer. No plugin data store, shell bridge, external service or model is involved in reading history.

- **Refresh** reads the current Git HEAD directly. The visible pane also checks on window focus, returning to the page, and every 20 seconds. It does not fetch from a remote or modify the worktree. The list follows HEAD until you choose a commit or start a question. If HEAD changes, a selected commit in the new first page stays selected.
- **History** opens the list on narrow panes. Search the loaded messages, authors, paths and hashes; load older commits at the bottom. `/` focuses search and `J`/`K` move through the results while the pane has focus. Click the short hash to copy the full one.
- Pick a file, switch between unified and side-by-side, wrap long lines, or fold files. Merges compare against the first parent. Large files start collapsed; larger hunks render in batches. Binary changes show metadata, not file contents.
- **Ask Pi** sends a normal user message to this conversation. By default it includes the repository root and selected commit. Click an old/new line number to attach its path, side and number, or select **Codebase only**. Press Shift+Enter for a newline. Replies appear in chat. Only sending a question requests a model response.

## Access and limits

The viewer requires a Git working tree, Git on that machine, session access and machine **Use**. Ask Pi also requires **Send** for the conversation. The server checks machine reach on each request and runs fixed read-only Git commands with argument arrays. External diff programs, text conversion, hooks via fsmonitor, lazy fetching, optional locks and terminal prompts are disabled. History is read in pages of up to 200 commits and 700,000 characters. A diff longer than 1,500,000 characters is visibly marked as truncated. Git commands time out after 15 seconds.

## Install and develop

Use Node 26.15.1 or newer and Pi Roam 1.12. In this folder:

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run test:page
```

The page tests use Chrome/Chromium and an isolated temporary Git repository. They stage the plugin under `node_modules` so the Pi Roam test host's built-in API contracts resolve outside the plugin source root, as on the installed server.

The [repository deployment](../../README.md#deployment) links this plugin into `~/.config/pi/plugins/commit-viewer`. Do not register the same folder a second time. After editing, run `npm run format`, check and test, then **Apply** on the Plugins page. Changes apply across sessions; Git activity never needs Apply. The original HTML widgets are independent, frozen snapshots.
