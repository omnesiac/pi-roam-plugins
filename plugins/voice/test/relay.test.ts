// What a call sends to Pi and tells the voice, over plain values.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { asksToStop, needsApproval, speakable } from "../dialog.ts";
import { Relay, type Update } from "../relay.ts";

type Message = { role: "user" | "assistant"; text: string; stop?: string };
/** A conversation holding `messages` (ids from 1), running or not. */
function view(messages: readonly Message[], running = false, failure?: string): ConversationView {
	return {
		entries: messages.map(({ role, text, stop }, at) => ({
			id: at + 1,
			kind: "x",
			model: [{ role, content: [{ type: "text", text }], stopReason: stop ?? "stop" }],
		})),
		docs: {
			"pi.live": {
				...(running ? { run: { turns: 2 } } : {}),
				...(failure === undefined ? {} : { runFailure: { reason: failure } }),
			},
		},
	} as unknown as ConversationView;
}

function setUp(refused?: string) {
	const told: Update[] = [];
	const sent: string[] = [];
	let stops = 0;
	const time = { now: 0 };
	const relay = new Relay(
		(update) => told.push(update),
		() => {},
		() => time.now,
	);
	relay.connect({
		send: async (text) => {
			if (refused === undefined) sent.push(text);
			return refused;
		},
		stop: async () => {
			stops += 1;
			return undefined;
		},
	});
	return { relay, told, sent, time, stops: () => stops };
}

it("sends what was said, and speaks the answer once it is there", async () => {
	const { relay, told, sent } = setUp();
	relay.follow(view([]));
	relay.hear("you", "Why is the login ");
	relay.hear("you", "test failing?");
	await relay.delegate("d1");
	assert.match(sent[0]!, /^🎙️ Why is the login test failing\?\n/);
	const user = { role: "user", text: `<sender/>${sent[0]}` } as const;
	relay.follow(view([user], true));
	relay.follow(view([user, { role: "assistant", text: "Looking", stop: "toolUse" }], true));
	assert.deepEqual(told, [], "a step is no answer");
	assert.equal(relay.working, true);
	relay.follow(view([user, { role: "assistant", text: "The mock expired." }]));
	assert.deepEqual(told, [{ kind: "say", delegation: "d1", text: "Pi's answer: The mock expired." }]);
	assert.equal(relay.working, false);
	relay.follow(view([user, { role: "assistant", text: "The mock expired." }]));
	assert.equal(told.length, 1, "told once");
});

it("takes the question along that a short reply answers", async () => {
	const { relay, sent } = setUp();
	relay.hear("you", "Fix the test");
	relay.hear("voice", "Which one?");
	relay.hear("you", "The login one");
	await relay.delegate("d1");
	assert.match(
		sent[0]!,
		/^🎙️ The login one\n\n> Earlier in the call: {2}\n> Me: Fix the test {2}\n> Voice: Which one\?/,
	);
});

it("leaves the voice's own remarks out", async () => {
	const { relay, sent } = setUp();
	relay.hear("voice", "Pi has stopped.");
	relay.hear("you", "Explain the parser");
	await relay.delegate("d1");
	assert.match(sent[0]!, /^🎙️ Explain the parser\n\n\(Spoken/);
});

it("tells one answer once when it covers two requests", async () => {
	const { relay, told, sent } = setUp();
	relay.follow(view([]));
	relay.hear("you", "Explain the parser");
	await relay.delegate("d1");
	relay.hear("you", "And the lexer");
	await relay.delegate("d2");
	const users = sent.map((text) => ({ role: "user", text }) as const);
	relay.follow(view([...users, { role: "assistant", text: "Both." }]));
	assert.deepEqual(told, [{ kind: "say", delegation: "d2", text: "Pi's answer: Both." }]);
});

it("holds a risky request until it is approved on screen", async () => {
	const { relay, told, sent } = setUp();
	relay.hear("you", "Delete the old migrations");
	await relay.delegate("d1");
	assert.deepEqual(sent, []);
	assert.match(told[0]!.text, /hasn't been sent/);
	await relay.decide(true);
	assert.match(sent[0]!, /Delete the old migrations/);
	assert.equal(relay.approval, undefined);
});

it("keeps a held request held when more is said, and drops it on Discard", async () => {
	const { relay, sent } = setUp();
	relay.hear("you", "Push it");
	await relay.delegate("d1");
	relay.hear("you", "to the staging branch");
	await relay.delegate("d2");
	assert.deepEqual(sent, [], "still waits");
	assert.match(relay.approval!.said, /staging branch[\s\S]*Push it/);
	await relay.decide(false);
	assert.deepEqual(sent, []);
});

it("stops Pi on request, sending nothing", async () => {
	const { relay, told, sent, stops } = setUp();
	relay.follow(view([], true));
	relay.hear("you", "Okay, stop working on that.");
	await relay.delegate("d1");
	assert.equal(stops(), 1);
	assert.deepEqual(sent, []);
	assert.match(told[0]!.text, /has stopped/);
});

it("says so when a send is refused, a run fails, or a request got lost", async () => {
	const refused = setUp("No access.");
	refused.relay.hear("you", "Hi");
	await refused.relay.delegate("d1");
	assert.match(refused.told[0]!.text, /couldn't be sent to Pi: No access/);

	const failed = setUp();
	failed.relay.follow(view([]));
	failed.relay.hear("you", "Hi");
	await failed.relay.delegate("d1");
	failed.relay.follow(view([{ role: "user", text: failed.sent[0]! }], false, "model_error"));
	assert.match(failed.told[0]!.text, /because of an error/);

	const lost = setUp();
	lost.relay.follow(view([]));
	lost.relay.hear("you", "Hi");
	await lost.relay.delegate("d1");
	lost.time.now = 21_000;
	lost.relay.tick();
	assert.match(lost.told[0]!.text, /didn't take/);
	assert.equal(lost.relay.working, false);
});

it("tells the voice of typed messages' answers without speaking them", () => {
	const { relay, told } = setUp();
	relay.follow(view([{ role: "assistant", text: "Old" }]));
	relay.introduce();
	relay.introduce();
	relay.follow(
		view([
			{ role: "assistant", text: "Old" },
			{ role: "user", text: "typed" },
			{ role: "assistant", text: "New" },
		]),
	);
	assert.deepEqual(
		told.map(({ kind, text }) => [kind, text]),
		[
			["know", "Pi is idle. Its latest answer in this session: Old"],
			["know", "Pi answered a typed message: New"],
		],
	);
});

it("tells stopping Pi from other uses of stop", () => {
	for (const said of ["Stop.", "please stop", "Cancel that.", "Okay, stop what you're doing", "stop the run"])
		assert.equal(asksToStop(said), true, said);
	for (const said of ["Stop the dev server from restarting", "stop talking", "Cancel button is broken", "Don't stop"])
		assert.equal(asksToStop(said), false, said);
});

it("knows risky words, and keeps answers short and free of code", () => {
	assert.equal(needsApproval("force push to main"), true);
	assert.equal(needsApproval("why does the login test fail"), false);
	const said = speakable("## Done\nSee [the file](src/a.ts) `x`.\n```ts\nsecret()\n```\n| a | b |\nhttps://x.y/z");
	assert.equal(said.includes("secret"), false);
	assert.match(said, /^Done\nSee the file x\.\n\n\(code on screen\)/);
	assert.ok(speakable("word ".repeat(1000)).length < 1_260);
});
