import { spawn } from "node:child_process";
import { lstat, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { admitOwner, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { RadiusAccess } from "@earendil-works/pi-roam/v1/server/radius";
import { Usage } from "./contract.ts";
import { claudeReading, codexWindows, type Reading, record, unavailable } from "./quota.ts";
import { readRadius } from "./radius.ts";

const now = () => Math.floor(Date.now() / 1000);
let pending: Promise<Reading> | undefined;
let recent: Reading | undefined;
let checkedAt = 0;

function refreshCodex(): Promise<Reading> {
	return new Promise((resolve) => {
		const home = homedir();
		const path = [
			process.env.PATH,
			join(home, ".local/share/mise/installs/codex/latest/bin"),
			join(home, ".local/bin"),
			"/opt/homebrew/bin",
			"/usr/local/bin",
		]
			.filter(Boolean)
			.join(":");
		const child = spawn("codex", ["app-server", "--listen", "stdio://"], {
			cwd: home,
			env: { ...process.env, PATH: path },
			stdio: ["pipe", "pipe", "ignore"],
		});
		const lines = createInterface({ input: child.stdout });
		let settled = false;
		let bytes = 0;
		const timer = setTimeout(() => finish(unavailable("Codex did not respond in time. Try Refresh again.")), 12000);
		function finish(reading: Reading) {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			lines.close();
			child.stdin.destroy();
			child.kill("SIGKILL");
			resolve(reading);
		}
		const send = (value: unknown) => child.stdin.write(`${JSON.stringify(value)}\n`);
		const failed = () =>
			finish(unavailable("Could not read Codex limits. Check that the local Codex CLI is signed into ChatGPT."));
		child.on("error", (error: NodeJS.ErrnoException) =>
			finish(
				unavailable(
					error.code === "ENOENT"
						? "Codex CLI was not found on this Pi’s machine."
						: "Could not start the local Codex CLI.",
				),
			),
		);
		child.stdin.on("error", failed);
		child.stdout.on("error", failed);
		child.stdout.on("data", (chunk: Buffer) => {
			bytes += chunk.length;
			if (bytes > 512 * 1024) failed();
		});
		child.on("close", failed);
		lines.on("line", (line) => {
			if (settled || line.length > 256 * 1024) return;
			let msg: Record<string, unknown>;
			try {
				msg = record(JSON.parse(line));
			} catch {
				return;
			}
			if (msg.id === 1 && msg.result) {
				send({ method: "initialized", params: {} });
				send({ id: 2, method: "account/rateLimits/read" });
			} else if (msg.id === 2 && msg.result) {
				const windows = codexWindows(msg.result);
				finish({
					observedAt: now(),
					windows,
					note: windows.length
						? null
						: "Codex returned no subscription quota windows. Check that it is signed into ChatGPT rather than an API key.",
				});
			} else if ((msg.id === 1 || msg.id === 2) && msg.error) failed();
		});
		send({
			id: 1,
			method: "initialize",
			params: { clientInfo: { name: "pi_subscription_usage", title: "Pi Subscription Usage", version: "0.1.0" } },
		});
	});
}

function readCodex(): Promise<Reading> {
	if (pending) return pending;
	if (recent && Date.now() - checkedAt < 3000) return Promise.resolve(recent);
	pending = refreshCodex()
		.then((result) => {
			recent = result;
			checkedAt = Date.now();
			return result;
		})
		.finally(() => {
			pending = undefined;
		});
	return pending;
}

async function readClaude(): Promise<Reading> {
	const file = join(homedir(), ".claude", "pi-subscription-usage.json");
	try {
		const info = await lstat(file);
		if (!info.isFile() || info.size > 8192) return unavailable("Invalid Claude snapshot.");
		return claudeReading(JSON.parse(await readFile(file, "utf8")), now());
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "ENOENT"
			? claudeReading(null, now())
			: unavailable("Could not read the local Claude snapshot.");
	}
}

export async function readUsage() {
	const [codex, claude] = await Promise.all([readCodex(), readClaude()]);
	return { codex, claude };
}

export default defineFacet((host) => {
	host.serve(
		Usage,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			// An optional provider must not block construction of the local usage service.
			const current = () => runtime.value.host.usableRegistry(RadiusAccess)?.value;
			return {
				async read(_, ctx) {
					const [local, radius] = await Promise.all([readUsage(), readRadius(current, ctx)]);
					return { ...local, radius };
				},
			};
		},
		{ admit: admitOwner },
	);
});
