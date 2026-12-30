import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { parsePatch, records } from "../diff.ts";
import { parseLog, readPage, readPatch, runner } from "../git.ts";

it("reads a real working tree via the machine API, follows HEAD, and ignores unstaged changes", async (t) => {
	const cwd = mkdtempSync(join(tmpdir(), "commit-viewer-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	const run = runner(new NodeExecutionEnv({ cwd }), cwd, BACKGROUND_CONTEXT);
	const git = (...args: string[]) =>
		execFileSync(
			"git",
			[
				"-c",
				"user.name=Tester",
				"-c",
				"user.email=test@example.test",
				"-c",
				"commit.gpgSign=false",
				"-c",
				"core.hooksPath=/dev/null",
				...args,
			],
			{ cwd, encoding: "utf8" },
		);
	await assert.rejects(readPage(run, 0), /working tree/);
	git("init", "-q", "-b", "trunk");
	assert.deepEqual((await readPage(run, 0)).commits, []);
	const file = join(cwd, "two words.txt");
	writeFileSync(file, "hello\nworld\n");
	git("add", ".");
	git("commit", "-qm", "Subject", "-m", "Detailed body");
	const first = await readPage(run, 0);
	assert.equal(first.branch, "trunk");
	assert.equal(first.commits[0].message, "Subject\n\nDetailed body");
	assert.equal(first.commits[0].paths, "two words.txt");
	assert.equal((await readPage(run, 0, first.head)).unchanged, true);
	const original = parsePatch((await readPatch(run, first.head)).text)[0];
	assert.equal(original.mode, "A");
	assert.equal(original.plus, 2);
	writeFileSync(file, "Hi\nworld\nagain\n");
	git("commit", "-qam", "Update");
	const second = await readPage(run, 0, first.head);
	assert.equal(second.commits.length, 2);
	assert.equal(second.commits[1].hash, first.head);
	writeFileSync(file, "unstaged\n");
	const patch = await readPatch(run, second.head);
	assert(!patch.text.includes("unstaged"));
	const edited = parsePatch(patch.text)[0];
	assert.deepEqual([edited.plus, edited.minus], [2, 1]);
	const pairs = records(edited.lines, true).filter((r) => r.type === "pair");
	assert.deepEqual(
		pairs.map((r) => [r.before?.text, r.after?.text]),
		[
			["hello", "Hi"],
			["world", "world"],
			[undefined, "again"],
		],
	);
	assert.equal(pairs[2].after?.right, 3);
	git("restore", ".");
	renameSync(file, join(cwd, "different"));
	git("add", "-A");
	git("commit", "-qm", "Rename");
	git("checkout", "--detach", "-q");
	const detached = await readPage(run, 0);
	assert.equal(detached.branch, "Detached HEAD");
	const renamed = parsePatch((await readPatch(run, detached.head)).text)[0];
	assert.deepEqual([renamed.mode, renamed.old, renamed.path], ["R", "two words.txt", "different"]);
});
it("rejects non-commit options and expressions before invoking Git", async () => {
	for (const value of ["HEAD", "--help", `${"a".repeat(39)};`, "a".repeat(41)])
		await assert.rejects(
			readPatch(async () => assert.fail("executed"), value),
			/full commit ID/,
		);
});
it("pages history without publishing a partial record", () => {
	const row = `\0${"f".repeat(40)}\0User\x002024-05-05\0topic\0\nfile\n`;
	const full = parseLog({ text: row.repeat(201), cut: false });
	assert.equal(full.commits.length, 200);
	assert(full.more);
	const partial = parseLog({ text: row.repeat(3), cut: true });
	assert.equal(partial.commits.length, 2);
	assert(partial.more);
});
