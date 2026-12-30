import { type Context, withCancel } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { Commit, Page, Patch } from "./contract.ts";

export const pageSize = 200;
export const isHash = (s: string) => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(s);
const safe = [
	"--no-pager",
	"--no-optional-locks",
	"--no-replace-objects",
	"-c",
	"core.fsmonitor=false",
	"-c",
	"core.quotePath=false",
	"-c",
	"log.showSignature=false",
	"-c",
	"diff.relative=false",
	"-c",
	"diff.submodule=short",
	"-c",
	"color.ui=false",
];
const historyFlags = [
	"--no-ext-diff",
	"--no-textconv",
	"--no-color",
	"--no-notes",
	"--no-show-signature",
	"--no-decorate",
	"--no-relative",
	"--diff-merges=first-parent",
	"--root",
];
const environment = {
	GIT_OPTIONAL_LOCKS: "0",
	GIT_NO_LAZY_FETCH: "1",
	GIT_TERMINAL_PROMPT: "0",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_ALLOW_PROTOCOL: "",
	LC_ALL: "C",
};
export type Run = (args: string[], limit: number) => Promise<Patch & { code: number }>;

// The machine supplies argv execution; no shell, user-supplied Git options, worktree diff or network fetch.
export function runner(env: ExecutionEnv, cwd: string, ctx: Context): Run {
	return async (args, limit) => {
		const job = withCancel(ctx);
		let text = "",
			cut = false;
		const result = await env.exec(
			["git", ...safe, ...args],
			{
				cwd,
				env: environment,
				timeout: 15,
				onOutput: (chunk, _context, info) => {
					if (info.stream === "stderr" || cut) return;
					text += chunk;
					if (text.length > limit) {
						cut = true;
						text = text.slice(0, limit);
						job.cancel(new Error("Git output limit"));
					}
				},
			},
			job.context,
		);
		ctx.abortSignal?.throwIfAborted();
		if (cut) return { text, cut, code: 0 };
		if (!result.ok)
			throw new Error(
				result.error.code === "timeout" ? "Git timed out." : `Cannot run Git: ${result.error.message}`,
			);
		return { text, cut, code: result.value.exitCode };
	};
}

// Git quotes filenames containing control characters. NUL separates the five fields, not lines in the message.
export function parseLog(out: Patch) {
	const records = out.text.split("\0");
	const commits: Commit[] = [];
	for (let i = 1; i + 4 < records.length && commits.length < pageSize; i += 5) {
		if (out.cut && i + 5 === records.length) break; // the last path list may be incomplete
		const [hash, author, date, message, paths] = records.slice(i, i + 5);
		if (!isHash(hash)) throw new Error("Unexpected Git log format.");
		commits.push({ hash, author, date, message: message.trimEnd(), paths: paths.trim() });
	}
	if (!commits.length)
		throw new Error(
			out.cut ? "A single commit exceeds the history page limit." : "No history was returned. Refresh to try again.",
		);
	return { commits, more: out.cut || records.length > pageSize * 5 + 1 };
}
export async function readPage(run: Run, offset: number, known?: string): Promise<Page> {
	const repo = await run(["rev-parse", "--show-toplevel"], 16384);
	if (repo.code !== 0 || repo.cut) throw new Error("This folder is not in a Git working tree.");
	const root = repo.text.trimEnd();
	const ref = await run(["symbolic-ref", "-q", "--short", "HEAD"], 4096);
	const branch = ref.code === 0 ? ref.text.trim() : "Detached HEAD";
	const tip = await run(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], 256);
	const head = tip.text.trim();
	const base = { root, branch, head, commits: [], more: false, unchanged: false };
	if (tip.code !== 0 && ref.code === 0) return base;
	if (tip.code !== 0 || !isHash(head)) throw new Error("Cannot resolve HEAD.");
	if (!offset && known === head) return { ...base, unchanged: true };
	// If HEAD moved while paging, start a fresh list rather than merging different histories.
	const start = known === head ? offset : 0;
	const log = await run(
		[
			"log",
			...historyFlags,
			"--no-renames",
			"--name-only",
			"--format=%x00%H%x00%an%x00%aI%x00%B%x00",
			`--skip=${start}`,
			`--max-count=${pageSize + 1}`,
			head,
			"--",
		],
		700000,
	);
	if (log.code !== 0) throw new Error("Cannot read the commit history. Try refreshing.");
	return { ...base, ...parseLog(log) };
}
export async function readPatch(run: Run, hash: string): Promise<Patch> {
	if (!isHash(hash)) throw new Error("Expected a full commit ID.");
	const out = await run(
		[
			"show",
			...historyFlags,
			"--format=",
			"--patch",
			"--find-renames",
			"--src-prefix=a/",
			"--dst-prefix=b/",
			hash,
			"--",
		],
		1500000,
	);
	if (out.code !== 0) throw new Error("Cannot read this commit. Refresh history to try again.");
	return { text: out.cut ? out.text.slice(0, Math.max(0, out.text.lastIndexOf("\n"))) : out.text, cut: out.cut };
}
