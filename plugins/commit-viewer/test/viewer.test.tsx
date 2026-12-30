import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { Viewer } from "../viewer.tsx";

it("refreshes without chat, switches diff layouts, and sends the selected line only on Ask Pi", async () => {
	const ui = await componentPage({ as: "owner" });
	const questions: string[] = [];
	const first = {
		hash: "a".repeat(40),
		author: "Ada",
		date: "2026-06-10T00:00:00Z",
		message: "Original",
		paths: "example.ts",
	};
	const latest = { ...first, hash: "b".repeat(40), message: "Updated" };
	let commits = [first];
	ui.render(
		<div style={{ display: "flex", height: 700, width: 960 }}>
			<Viewer
				page={async () => ({
					kind: "done",
					value: {
						head: commits[0].hash,
						root: "/test/repo",
						branch: "test",
						commits,
						unchanged: false,
						more: false,
					},
				})}
				patch={async (hash) => ({
					kind: "done",
					value: {
						text: `diff --git a/example.ts b/example.ts\n@@ -1 +1 @@\n-old\n+${hash === latest.hash ? "new" : "first"}\n`,
						cut: false,
					},
				})}
				ask={async (text) => {
					questions.push(text);
					return { kind: "done", value: null };
				}}
			/>
		</div>,
	);
	await ui.screen.findByText("first");
	commits = [latest, first];
	const click = async (name: string) => ui.user.click(await ui.screen.findByRole("button", { name }));
	await click("Refresh from Git");
	await ui.screen.findByText("new");
	await click("Side-by-side diff");
	await ui.screen.findByText("After");
	await click("Ask about line 1 (before)");
	assert.equal(questions.length, 0);
	await ui.user.type(ui.screen.getByLabelText("Question for Pi"), "Why?");
	await click("Ask Pi");
	await waitFor(() => assert.equal(questions.length, 1));
	assert.equal(
		questions[0],
		`Repository: /test/repo\nCommit: ${latest.hash}\nFile: example.ts:1 (before change)\n\nWhy?`,
	);
	await click("Older commit");
	await ui.screen.findByText("first");
	assert.equal(ui.screen.queryByText("new"), null);
});
