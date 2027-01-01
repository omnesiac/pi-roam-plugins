import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner, person, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Usage } from "../contract.ts";

test("only the owner can open usage, even without a Radius sign-in", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "pi-usage-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const plugin = join(dir, "subscription-usage");
	await cp(fileURLToPath(new URL("../", import.meta.url)), plugin, {
		recursive: true,
		filter: (from) => basename(from) !== "node_modules",
	});
	const server = await testServer({ plugins: [plugin] }, context);
	t.after(() => server.close(context));
	const guest = await server.client(await person(server, { name: "Guest" }, context), context);
	await assert.rejects(
		guest.root(async (ctx) => {
			await ctx.get(Usage, {});
		}, context),
	);
	const client = await server.client(await owner(server, context), context);
	// Admission only: do not invoke the host's CLIs.
	await client.root(async (ctx) => {
		await ctx.get(Usage, {});
	}, context);
});
