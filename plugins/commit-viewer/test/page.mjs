// Pi Roam 1.12 checks bundled API contracts against the plugin root. Its dev dependency
// must live outside that root, just as it does in a running Pi. Stage only plugin sources.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const stage = mkdtempSync(resolve("node_modules/commits-test-"));
try {
	mkdirSync(join(stage, "test"));
	for (const path of [
		...readdirSync(".").filter((f) => /\.(tsx?|css|json)$/.test(f)),
		...readdirSync("test")
			.filter((f) => f.endsWith(".tsx"))
			.map((f) => `test/${f}`),
	])
		copyFileSync(path, join(stage, path));
	const repo = join(stage, "sample");
	mkdirSync(repo);
	const git = (...args) =>
		execFileSync(
			"git",
			[
				"-c",
				"core.hooksPath=/dev/null",
				"-c",
				"user.name=Test",
				"-c",
				"user.email=test@example.test",
				"-c",
				"commit.gpgSign=false",
				...args,
			],
			{ cwd: repo },
		);
	git("init", "-q", "-b", "trunk");
	writeFileSync(join(repo, "sample.txt"), "hello from Git\n");
	git("add", ".");
	git("commit", "-qm", "Test the live viewer");
	writeFileSync(join(stage, "test/fixture.ts"), `export const folder=${JSON.stringify(repo)};`);
	execFileSync(
		process.execPath,
		[
			"--disable-warning=ExperimentalWarning",
			"--import",
			"@earendil-works/pi-roam/v1/testing/register",
			"--test",
			"--test-timeout=120000",
			"--test-force-exit",
			"test/*.test.tsx",
		],
		{ cwd: stage, stdio: "inherit" },
	);
} finally {
	rmSync(stage, { recursive: true, force: true });
}
