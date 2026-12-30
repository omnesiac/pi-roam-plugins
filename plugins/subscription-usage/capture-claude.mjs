import { randomUUID } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.argv[2] === "--settings") {
	const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
	const command = `${quote(process.execPath)} ${quote(fileURLToPath(import.meta.url))}`;
	process.stdout.write(JSON.stringify({ statusLine: { type: "command", command } }));
} else {
	// Status-line JSON also contains unrelated session data. Save only quota numbers.
	let data = "";
	process.stdin.setEncoding("utf8");
	for await (const chunk of process.stdin) {
		data += chunk;
		if (data.length > 1024 * 1024) process.exit(1);
	}
	const source = JSON.parse(data)?.rate_limits;
	const limits = {};
	for (const [key, label] of [
		["five_hour", "5h"],
		["seven_day", "7d"],
	]) {
		const w = source?.[key];
		if (!Number.isFinite(w?.used_percentage) || w.used_percentage < 0 || w.used_percentage > 100) continue;
		const reset = Number.isFinite(w.resets_at) && w.resets_at > 0 ? w.resets_at : null;
		limits[key] = { used_percentage: w.used_percentage, resets_at: reset };
		process.stdout.write(`${label}: ${w.used_percentage.toFixed(0)}% used  `);
	}
	process.stdout.write("\n");
	if (Object.keys(limits).length) {
		const folder = join(homedir(), ".claude");
		const file = join(folder, "pi-subscription-usage.json");
		const tmp = `${file}.${randomUUID()}.tmp`;
		mkdirSync(folder, { recursive: true, mode: 0o700 });
		try {
			writeFileSync(tmp, JSON.stringify({ observedAt: Math.floor(Date.now() / 1000), rate_limits: limits }), {
				flag: "wx",
				mode: 0o600,
			});
			renameSync(tmp, file);
		} finally {
			rmSync(tmp, { force: true });
		}
	}
}
