// The requests to OpenAI: client delegation, nothing stored, and refusals that never hold the key.
import assert from "node:assert/strict";
import { it } from "node:test";
import { checkKey, openCall } from "../openai.ts";

const answering = (status: number, body: unknown, seen: [string, RequestInit | undefined][] = []) =>
	(async (url: string, init?: RequestInit) => {
		seen.push([url, init]);
		return new Response(JSON.stringify(body), { status });
	}) as unknown as typeof fetch;

it("opens a call in client delegation and answers its SDP", async () => {
	const seen: [string, RequestInit | undefined][] = [];
	const opened = await openCall(
		"sk-1",
		"offer",
		answering(201, { transport: { type: "webrtc", sdp: "answer" } }, seen),
	);
	assert.deepEqual(opened, { kind: "connected", sdp: "answer" });
	assert.equal(seen[0]![0], "https://api.openai.com/v1/live/sessions");
	const body = JSON.parse(seen[0]![1]!.body as string);
	assert.deepEqual(body.transport, { type: "webrtc", sdp: "offer" });
	assert.deepEqual(body.session.delegation, { type: "client" });
	assert.equal(body.session.store, false);
});

it("says why a call or key was refused, without the key or OpenAI's words", async () => {
	const leaky = { error: { message: "Incorrect API key provided: sk-secret", code: "invalid_api_key" } };
	for (const refused of [
		await openCall("sk-secret", "offer", answering(401, leaky)),
		await checkKey("sk-secret", answering(401, leaky)),
	]) {
		assert.equal(refused?.kind, "failed");
		assert.doesNotMatch(JSON.stringify(refused), /sk-secret/);
	}
	assert.equal(await checkKey("k", answering(403, {})), undefined, "a restricted key may still open calls");
	assert.equal((await openCall("k", "offer", answering(201, {}))).kind, "failed");
});

it("names the cause: credit, a missing permission, a refused field", async () => {
	const why = async (status: number, error: object) => {
		const opened = await openCall("k", "offer", answering(status, { error }));
		return opened.kind === "failed" ? opened.why : "";
	};
	assert.match(await why(429, { code: "credit_balance_exhausted" }), /no API credit/);
	assert.match(
		await why(401, { message: "Missing scopes: api.live.write. Check it.", type: "invalid_request_error" }),
		/lacks a permission: api\.live\.write\. /,
	);
	assert.match(
		await why(400, { code: "unknown_parameter", param: "session.store" }),
		/400, unknown_parameter, session\.store/,
	);
	assert.doesNotMatch(await why(400, { code: "sk-secret" }), /sk-secret/);
});
