// The voice object on a real server: the owner's alone, and its key only ever stored sealed.
import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { owner as machineOwner, person, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Voice } from "../contract.ts";
import { VoiceStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
/** The plugin without its node_modules: a test server refuses built-in contracts out of a tested folder. */
let copy: string;
let t: Awaited<ReturnType<typeof testServer>>;
beforeEach(async () => {
	copy = join(await mkdtemp(join(tmpdir(), "pi-voice-")), "pi-voice");
	await cp(ROOT, copy, { recursive: true, filter: (from) => basename(from) !== "node_modules" });
	t = await testServer({ plugins: [copy] }, context);
});
afterEach(async () => {
	mock.restoreAll();
	await t.close(context);
	await rm(join(copy, ".."), { recursive: true, force: true });
});

it("keeps the owner's key sealed, uses it for a call, and removes it", async () => {
	// Pi makes its key vault as it starts; a key sealed before is refused.
	await t.host.root(async (ctx) => {
		const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
		await until(vault, (id) => id !== "", within("the file vault", ctx));
	}, context);
	const seen: unknown[] = [];
	mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
		seen.push((init?.headers as Record<string, string>).Authorization);
		return new Response(JSON.stringify({ transport: { sdp: "answer" } }), { status: 200 });
	});
	const owner = await machineOwner(t, context);
	await (await t.client(owner, context)).root(async (ctx) => {
		const voice = await ctx.get(Voice, {});
		assert.equal((await voice.connect({ sdp: "offer" }, ctx)).kind, "failed", "no key yet");
		assert.deepEqual(await voice.setKey({ key: " sk-secret " }, ctx), { kind: "saved" });
		await until(voice.configured, (configured) => configured, within("configured", ctx));
		assert.deepEqual(await voice.connect({ sdp: "offer" }, ctx), { kind: "connected", sdp: "answer" });
	}, context);
	assert.deepEqual(seen, ["Bearer sk-secret", "Bearer sk-secret"]);
	const stored = await t.host.root(async (ctx) => (await ctx.get(VoiceStore, {})).read({}, ctx), context);
	assert.ok(stored !== null && !stored.includes("sk-secret"));
	await (await t.client(owner, context)).root(async (ctx) => {
		const voice = await ctx.get(Voice, {});
		await voice.setKey({ key: null }, ctx);
		await until(voice.configured, (configured) => !configured, within("removed", ctx));
	}, context);
});

it("refuses everyone but the owner", async () => {
	const ann = await person(t, { name: "Ann" }, context);
	await assert.rejects(
		(await t.client(ann, context)).root(async (ctx) => (await ctx.get(Voice, {})).setKey({ key: "x" }, ctx), context),
	);
});
