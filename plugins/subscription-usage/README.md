# Subscription Usage

Owner-only Home tile for ChatGPT Pro / Codex, Claude Max and Radius. Open **Home → Subscription Usage**. Other people on this Pi cannot read the data: the server rejects all non-owner callers, independent of the page.

- **Codex:** Refresh calls the documented `account/rateLimits/read` method of the local Codex App Server over stdio. It uses the local Codex CLI's ChatGPT login, which can differ from the account in Pi Roam's provider settings. If needed, run `codex login`. The plugin never reads the CLI credential file or starts a model turn.
- **Claude:** Refresh reads a local snapshot, not an on-demand subscription endpoint. To enable capture just for one Claude Code launch, run:

  ```sh
  claude --settings "$(node "$HOME/.config/pi/plugins/subscription-usage/capture-claude.mjs" --settings)"
  ```

  Replace the script path if you installed the plugin elsewhere. Sign Claude Code into the intended subscription. Send a message in that Claude Code session and then refresh the Pi Roam dashboard. This launch uses the quota status line but does not modify any Claude settings file. It records only the documented subscription percentages, window reset times, and a timestamp in `~/.claude/pi-subscription-usage.json` (private file, mode 0600). The plugin does not initiate Claude messages or read browser cookies. To stop collecting, launch Claude Code normally. To remove the snapshot, delete that file.

- **Radius (optional):** Sign in under **Global → Radius**. Opening the dashboard or refreshing it makes two read-only HTTPS requests to the connected gateway: organization billing membership and budget usage for the signed-in principal. No model call, separate API key or MCP tools are needed. The server uses Pi Roam’s Radius access and sends only normalized readings and status to the owner, not tokens or other seat records. Nothing is saved to disk. Missing permissions may leave one or both readings unavailable; local providers still work.

  Seat allowance and active personal and shared budget limits are separate USD amounts, not additive or a measure of organization credit. Shared usage includes others. Remaining amounts stop at zero. A membership period end is not a promise of renewal; budget reset times appear only when reported.

Missing/expired windows aren't treated as zero. Check the linked provider pages for limits the CLIs don't expose.

Provider docs: [Codex App Server](https://developers.openai.com/codex/app-server) and [Claude Code status line](https://code.claude.com/docs/en/statusline#rate-limit-usage).
