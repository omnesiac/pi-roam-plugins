export type QuotaWindow = { label: string; used: number; resetsAt: number | null };
export type Reading = { observedAt: number | null; windows: QuotaWindow[]; note: string | null };
export const unavailable = (note: string): Reading => ({ observedAt: null, windows: [], note });

export function record(value: unknown): Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function windowData(label: string, used: unknown, resetsAt: unknown): QuotaWindow[] {
	if (typeof used !== "number" || !Number.isFinite(used) || used < 0 || used > 100) return [];
	return [
		{
			label,
			used,
			resetsAt:
				typeof resetsAt === "number" && Number.isFinite(resetsAt) && resetsAt > 0 && resetsAt <= 253402300799
					? resetsAt
					: null,
		},
	];
}

export function codexWindows(value: unknown): QuotaWindow[] {
	const result = record(value);
	const buckets = Object.entries(record(result.rateLimitsByLimitId));
	const windows = (buckets.length === 0 ? [["Codex", result.rateLimits] as const] : buckets)
		.slice(0, 20)
		.flatMap(([id, value]) => {
			const bucket = record(value);
			const name =
				typeof bucket.limitName === "string" && bucket.limitName ? bucket.limitName : id === "codex" ? "Codex" : id;
			return ["primary", "secondary"].flatMap((key) => {
				const w = record(bucket[key]);
				const mins = w.windowDurationMins;
				const length =
					typeof mins === "number" && mins > 0 && mins <= 525600
						? mins % 1440 === 0
							? `${mins / 1440}-day`
							: mins % 60 === 0
								? `${mins / 60}-hour`
								: `${mins}-minute`
						: key;
				return windowData(`${name.slice(0, 80)} · ${length}`, w.usedPercent, w.resetsAt);
			});
		});
	return windows.length === 0 && buckets.length > 0 ? codexWindows({ rateLimits: result.rateLimits }) : windows;
}

export function claudeReading(value: unknown, now: number): Reading {
	const snapshot = record(value);
	const seen = snapshot.observedAt;
	if (typeof seen !== "number" || !Number.isFinite(seen) || seen <= 0 || seen > now)
		return unavailable(
			"No Claude snapshot yet. Open a Claude Code session with the capture enabled and send a message.",
		);
	const limits = record(snapshot.rate_limits);
	const windows = (
		[
			["five_hour", "5-hour"],
			["seven_day", "7-day"],
		] as const
	).flatMap(([key, label]) => {
		const w = record(limits[key]);
		return windowData(label, w.used_percentage, w.resets_at).filter(
			(window) => window.resetsAt === null || window.resetsAt > now,
		);
	});
	return {
		observedAt: seen,
		windows,
		note: windows.length
			? null
			: "No current window in the last snapshot. Send a message in Claude Code to update it.",
	};
}
