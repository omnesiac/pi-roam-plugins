import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, GroupIcon, homePath, useAction, useHeld, useMe } from "@earendil-works/pi-roam/v1/web";
import { type HomeTileProps, homePart, type PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { Usage, UsageApp } from "./contract.ts";
import { subscriptionUsagePlugin } from "./plugin.ts";
import type { Reading } from "./quota.ts";
import styles from "./usage.module.css";

const title = "Subscription Usage";
const messages = subscriptionUsagePlugin.messages({ en: { title } });
const glyph: PixelGlyph = {
	columns: 5,
	cells: [
		[3, 0, "cyan"],
		[4, 0, "cyan"],
		[2, 2, "yellow"],
		[3, 2, "yellow"],
		[4, 2, "yellow"],
		[0, 4, "coral"],
		[1, 4, "coral"],
		[2, 4, "coral"],
		[3, 4, "coral"],
		[4, 4, "coral"],
	],
};

function Tile({ onTile }: HomeTileProps) {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	useLayoutEffect(() => {
		onTile(owner ? { title, glyph, path: homePath([], UsageApp) } : null);
	}, [onTile, owner]);
	return null;
}

function App() {
	const me = useMe();
	return me?.kind === "person" && me.owner ? (
		<Dashboard />
	) : (
		<main className={styles.page}>
			<h1>{title}</h1>
			<p>Only the owner of this Pi can see subscription usage.</p>
		</main>
	);
}

const NO_READ = [] as const;

function Dashboard() {
	const hold = useHeld(Usage, {}, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { run, error } = useAction(held);
	const [data, setData] = useState<{ codex: Reading; claude: Reading }>();
	const [busy, setBusy] = useState(false);
	const refresh = useCallback(async () => {
		if (!held) return;
		setBusy(true);
		try {
			const result = await run((ctx) => held.plain.read({}, ctx));
			if (result.kind === "done") setData(result.value);
		} finally {
			setBusy(false);
		}
	}, [held, run]);
	useEffect(() => {
		void refresh();
	}, [refresh]);
	return (
		<main className={styles.page}>
			<header className={styles.header}>
				<div>
					<p className={styles.eyebrow}>ACCOUNT LIMITS</p>
					<h1>{title}</h1>
					<p>Subscription quotas from the provider CLIs on this Pi’s machine.</p>
				</div>
				<button type="button" disabled={busy || !held} onClick={() => void refresh()}>
					{busy ? "Refreshing…" : "Refresh"}
				</button>
			</header>
			{error ? <p role="alert">Refresh failed. Previously loaded readings are unchanged.</p> : null}
			{!held && hold.kind !== "loading" ? (
				<p>Usage service isn’t available. Check that the plugin is loaded.</p>
			) : null}
			<div className={styles.grid} aria-busy={busy}>
				<Card
					title="ChatGPT Pro · Codex"
					mode="On demand"
					reading={data?.codex}
					url="https://chatgpt.com/codex/settings/usage"
				/>
				<Card
					title="Claude Max"
					mode="Last-seen snapshot"
					reading={data?.claude}
					url="https://claude.ai/settings/usage"
				/>
			</div>
			<p className={styles.hint}>
				Codex uses the local CLI sign-in. Refresh reads the latest saved Claude snapshot; it doesn’t send a Claude
				message.
			</p>
		</main>
	);
}

function formatTime(epoch: number) {
	return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(epoch * 1000);
}

function Card({
	title,
	mode,
	reading,
	url,
}: {
	title: string;
	mode: string;
	reading: Reading | undefined;
	url: string;
}) {
	return (
		<section className={styles.card}>
			<p className={styles.eyebrow}>{mode}</p>
			<h2>{title}</h2>
			{reading?.windows.length ? (
				<ul className={styles.windows}>
					{reading.windows.map((window, index) => {
						const expired = window.resetsAt !== null && window.resetsAt <= Date.now() / 1000;
						return (
							<li key={`${index}:${window.label}`}>
								<div className={styles.row}>
									<strong>{window.label}</strong>
									<span>{expired ? "Expired" : `${Number(window.used.toFixed(1))}% used`}</span>
								</div>
								{!expired && <progress aria-label={`${window.label} used`} max={100} value={window.used} />}
								{window.resetsAt !== null && (
									<small>
										{expired ? "Window ended" : "Resets"} {formatTime(window.resetsAt)}
									</small>
								)}
							</li>
						);
					})}
				</ul>
			) : (
				<p>{reading?.note ?? (reading ? "No quota windows available." : "No reading yet.")}</p>
			)}
			<footer>
				{reading?.observedAt != null && <small>Last updated {formatTime(reading.observedAt)}</small>}
				<a href={url} target="_blank" rel="noreferrer">
					Open provider dashboard ↗
				</a>
			</footer>
		</section>
	);
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, { id: UsageApp, title: messages.message("title"), icon: GroupIcon, component: App, listed: false });
	homePart(self, { slot: "tile", part: subscriptionUsagePlugin.id("tile"), component: Tile });
});
