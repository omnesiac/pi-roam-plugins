import assert from "node:assert/strict";
import { test } from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { radiusReading, readRadius } from "../radius.ts";

const end = "2030-01-01T00:00:00Z";
const plan = {
	ok: true,
	currency: "USD",
	membership: { current_period_end: end },
	seats: [
		{ principal_id: "other", allowance: 200, used: 100 },
		{ principal_id: "me", allowance: 50, used: 12.25 },
	],
};
const limit = {
	period: "five_hours",
	perMember: { kind: "principal", used: 0, limit: 10, resetAt: end },
	shared: { used: 52, limit: 50, resetAt: null },
};
const overview = {
	selection: { kind: "principal", principalId: "me" },
	budgets: [
		{ budget: { enabled: true, name: "Team" }, limits: [limit] },
		{ budget: { enabled: false, name: "Paused" }, limits: [limit] },
	],
};
const budgets = { ok: true, currency: "USD", overview };
const access = {
	gateway: "https://example.invalid",
	organization: "team",
	principal: "me",
	token: async () => "fixture",
};
test("projects only the connected seat and enabled personal and shared limits, preserving zero and overage", () => {
	assert.deepEqual(radiusReading(plan, budgets, "me", 10), {
		observedAt: 10,
		note: null,
		windows: [
			{ label: "Seat allowance", used: 12.25, limit: 50, resetsAt: 1893456000 },
			{ label: "Team · 5-hour · Personal", used: 0, limit: 10, resetsAt: 1893456000 },
			{ label: "Team · 5-hour · Shared", used: 52, limit: 50, resetsAt: null },
		],
	});
});
test("rejects other principals, averages, missing usage and wrong currencies", () => {
	assert.deepEqual(radiusReading(plan, budgets, "missing", 10).windows, []);
	assert.deepEqual(
		radiusReading(
			{ ...plan, currency: "EUR" },
			{ ...budgets, overview: { ...overview, selection: { kind: "average" } } },
			"me",
			10,
		).windows,
		[],
	);
	assert.deepEqual(
		radiusReading({ ...plan, seats: [{ principal_id: "me", allowance: 10 }] }, null, "me", 10).windows,
		[],
	);
});
test("authenticated GETs target the connected principal and membership denial does not hide budgets", async () => {
	const paths: string[] = [];
	const result = await readRadius(
		() => access,
		BACKGROUND_CONTEXT,
		async (url, options) => {
			paths.push(String(url));
			assert.equal(options?.redirect, "error");
			assert.equal(new Headers(options?.headers).get("authorization"), "Bearer fixture");
			return String(url).endsWith("membership") ? new Response("private", { status: 403 }) : Response.json(budgets);
		},
	);
	assert.deepEqual(paths, [
		"https://example.invalid/v1/organizations/team/billing/membership",
		"https://example.invalid/v1/organizations/team/budgets/usage?selection=principal&principalId=me",
	]);
	assert.equal(result.windows.length, 2);
	assert.equal(result.note, "Membership unavailable.");
});
test("no requests without Radius or after sign-out during token refresh", async () => {
	let calls = 0;
	const request = async () => {
		calls++;
		return Response.json(plan);
	};
	let connected = true;
	const signingOut = {
		...access,
		token: async () => {
			connected = false;
			return "fixture";
		},
	};
	for (const current of [
		() => undefined,
		() => (connected ? signingOut : undefined),
		() => ({
			...access,
			token: async () => {
				throw Error("private");
			},
		}),
	]) {
		const reading = await readRadius(current, BACKGROUND_CONTEXT, request);
		assert.deepEqual(reading.windows, []);
		assert.doesNotMatch(JSON.stringify(reading), /private/);
	}
	assert.equal(calls, 0);
});
