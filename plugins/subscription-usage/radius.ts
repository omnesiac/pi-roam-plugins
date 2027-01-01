import { awaitWithContext, type Context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { RadiusAccessValue } from "@earendil-works/pi-roam/v1/server/radius";
import { record } from "./quota.ts";

export type Amount = { label: string; used: number; limit: number; resetsAt: number | null };
export type RadiusReading = { windows: Amount[]; note: string | null; observedAt: number | null };
const empty = (note: string): RadiusReading => ({ windows: [], note, observedAt: null });
function epoch(value: unknown) {
	const ms = typeof value === "string" ? Date.parse(value) : NaN;
	return Number.isFinite(ms) ? ms / 1000 : null;
}
function money(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
function amount(label: string, used: unknown, limit: unknown, reset: unknown): Amount[] {
	return money(used) && money(limit) ? [{ label, used, limit, resetsAt: epoch(reset) }] : [];
}
const periods = new Map([
	["five_hours", "5-hour"],
	["day", "Daily"],
	["week", "Weekly"],
	["month", "Monthly"],
]);
export function radiusReading(membership: unknown, usage: unknown, principal: string, now: number): RadiusReading {
	const plan = record(membership),
		budgets = record(usage);
	const windows: Amount[] = [];
	const notes: string[] = [];
	if (plan.ok === true && plan.currency === "USD" && Array.isArray(plan.seats)) {
		const seat = plan.seats.map(record).find((s) => s.principal_id === principal);
		if (seat && plan.membership) {
			windows.push(
				...amount("Seat allowance", seat.used, seat.allowance, record(plan.membership).current_period_end),
			);
			if (!windows.length) notes.push("Seat usage unavailable.");
		} else notes.push("No subscription seat.");
	} else notes.push("Membership unavailable.");
	const overview = record(budgets.overview),
		selection = record(overview.selection);
	if (
		budgets.ok === true &&
		budgets.currency === "USD" &&
		selection.kind === "principal" &&
		selection.principalId === principal &&
		Array.isArray(overview.budgets)
	) {
		const before = windows.length;
		for (const entry of overview.budgets.map(record)) {
			const budget = record(entry.budget);
			if (budget.enabled !== true || !Array.isArray(entry.limits)) continue;
			const name = typeof budget.name === "string" ? budget.name.slice(0, 80) : "Budget";
			for (const limit of entry.limits.map(record)) {
				const period = typeof limit.period === "string" && periods.get(limit.period);
				if (!period) continue;
				const personal = record(limit.perMember),
					shared = record(limit.shared);
				if (personal.kind === "principal")
					windows.push(
						...amount(`${name} · ${period} · Personal`, personal.used, personal.limit, personal.resetAt),
					);
				windows.push(...amount(`${name} · ${period} · Shared`, shared.used, shared.limit, shared.resetAt));
			}
		}
		if (before === windows.length) notes.push("No active budget readings.");
	} else notes.push("Budget usage unavailable.");
	return { windows, note: notes.join(" ") || null, observedAt: windows.length ? now : null };
}

export async function readRadius(
	current: () => RadiusAccessValue | undefined,
	ctx: Context,
	request = fetch,
): Promise<RadiusReading> {
	const unavailable = empty("Radius unavailable. Check the connection in Global → Radius.");
	try {
		const access = current();
		if (!access) return empty("Connect this Pi in Global → Radius to see usage.");
		const { gateway, organization, principal } = access;
		const base = new URL(`/v1/organizations/${encodeURIComponent(organization)}/`, gateway);
		if (base.protocol !== "https:") return unavailable;
		const timeout = AbortSignal.timeout(8000);
		const deadline = withAbortSignal(timeout, ctx);
		const bearer = await awaitWithContext(access.token(deadline), deadline);
		if (!bearer || current() !== access) return unavailable;
		const signal = deadline.abortSignal;
		async function get(path: string) {
			try {
				const response = await request(new URL(path, base), {
					headers: { authorization: `Bearer ${bearer}`, accept: "application/json" },
					redirect: "error",
					signal,
				});
				if (response.ok) return await response.json();
				await response.body?.cancel();
			} catch {
				/* One endpoint may be unavailable without the other. */
			}
			return null;
		}
		const [plan, budgets] = await Promise.all([
			get("billing/membership"),
			get(`budgets/usage?selection=principal&principalId=${encodeURIComponent(principal)}`),
		]);
		return current() === access
			? radiusReading(plan, budgets, principal, Math.floor(Date.now() / 1000))
			: unavailable;
	} catch {
		return unavailable;
	}
}
