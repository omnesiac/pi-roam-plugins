import assert from "node:assert/strict";
import { test } from "node:test";
import { claudeReading, codexWindows } from "../quota.ts";

test("Codex keeps both quota windows without duplicating the legacy bucket", () => {
	const rateLimits = {
		primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 3000 },
		secondary: { usedPercent: 9, windowDurationMins: 10080 },
	};
	assert.deepEqual(codexWindows({ rateLimits, rateLimitsByLimitId: { codex: rateLimits } }), [
		{ label: "Codex · 5-hour", used: 25, resetsAt: 3000 },
		{ label: "Codex · 7-day", used: 9, resetsAt: null },
	]);
});
test("Codex falls back to the single bucket and rejects malformed readings", () => {
	assert.equal(
		codexWindows({ rateLimitsByLimitId: { bad: {} }, rateLimits: { primary: { usedPercent: 0 } } }).length,
		1,
	);
	assert.deepEqual(codexWindows({ rateLimits: { primary: { usedPercent: -1 } } }), []);
});
test("Claude preserves zero usage but drops expired windows and rejects future snapshots", () => {
	const snapshot = {
		observedAt: 100,
		rate_limits: {
			five_hour: { used_percentage: 12, resets_at: 200 },
			seven_day: { used_percentage: 0, resets_at: 500 },
		},
	};
	assert.deepEqual(claudeReading(snapshot, 200).windows, [{ label: "7-day", used: 0, resetsAt: 500 }]);
	assert.equal(claudeReading(snapshot, 99).observedAt, null);
});
