import {
	ArrowUpwardIcon,
	CallSplitIcon,
	CloseIcon,
	HistoryIcon,
	RefreshIcon,
	SearchIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { Commit, Page, Patch } from "./contract.ts";
import type { Mark } from "./diff.ts";
import { PatchView } from "./patch.tsx";
import s from "./viewer.module.css";

type Result<T> = { kind: "done"; value: T } | { kind: "failed"; error: string };
type Props = {
	page: (offset: number, known: string | undefined, signal: AbortSignal) => Promise<Result<Page>>;
	patch: (hash: string, signal: AbortSignal) => Promise<Result<Patch>>;
	ask?: (text: string) => Promise<Result<unknown> | { kind: "busy" }>;
};
const short = (hash: string) => hash.slice(0, 7);
const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const time = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
function message(c: Commit) {
	const [subject, ...body] = c.message.split("\n");
	return { subject: subject || "(no subject)", body: body.join("\n").trim() };
}
function search(commits: Commit[], q: string) {
	const words = q.trim().toLowerCase().split(/\s+/);
	if (!words[0]) return commits;
	return commits.filter((c) => {
		const text = [c.hash, c.message, c.author, c.paths].join("\n").toLowerCase();
		return words.every((w) => text.includes(w));
	});
}
function CommitPatch({
	hash,
	patch,
	options,
	setOptions,
	mark,
	onMark,
}: {
	hash: string;
	patch: Props["patch"];
	options: { split: boolean; wrap: boolean };
	setOptions: (v: { split: boolean; wrap: boolean }) => void;
	mark?: Mark;
	onMark: (m: Mark) => void;
}) {
	const [result, setResult] = useState<Result<Patch>>();
	const [retry, setRetry] = useState(0);
	const read = useEffectEvent(patch);
	// biome-ignore lint/correctness/useExhaustiveDependencies: Retry deliberately requests the same commit again.
	useEffect(() => {
		const request = new AbortController();
		void read(hash, request.signal).then((out) => {
			if (!request.signal.aborted) setResult(out);
		});
		return () => request.abort();
	}, [hash, retry]);
	if (!result) return <p className={s.meta}>Loading diff…</p>;
	if (result.kind === "failed")
		return (
			<p className={s.warning}>
				{result.error}{" "}
				<button
					type="button"
					onClick={() => {
						setResult(undefined);
						setRetry((n) => n + 1);
					}}
				>
					Retry
				</button>
			</p>
		);
	return <PatchView patch={result.value} options={options} setOptions={setOptions} mark={mark} onMark={onMark} />;
}
export function Viewer({ page, patch, ask }: Props) {
	const [history, setHistory] = useState<Page>();
	const [error, setError] = useState("");
	const [status, setStatus] = useState("");
	const [busy, setBusy] = useState(false);
	const [selected, setSelected] = useState("");
	const [filter, setFilter] = useState("");
	const [drawer, setDrawer] = useState(false);
	const [options, setOptions] = useState({ split: false, wrap: true });
	const [location, setMark] = useState<Mark & { hash: string }>();
	const [repoOnly, setRepoOnly] = useState(false);
	const [question, setQuestion] = useState("");
	const [sending, setSending] = useState(false);
	const [suggest, setSuggest] = useState(false);
	const root = useRef<HTMLDivElement>(null),
		details = useRef<HTMLDivElement>(null),
		list = useRef<HTMLElement>(null),
		find = useRef<HTMLInputElement>(null),
		editor = useRef<HTMLTextAreaElement>(null);
	const pending = useRef<AbortController | null>(null);
	const current = history?.commits.find((c) => c.hash === selected) ?? history?.commits[0];
	const hash = current?.hash;
	const mark = location?.hash === hash ? location : undefined;
	const matches = useMemo(() => search(history?.commits ?? [], filter), [history?.commits, filter]);
	const index = matches.findIndex((c) => c.hash === current?.hash);
	const choose = (c?: Commit) => {
		if (!c) return;
		setSelected(c.hash);
		setDrawer(false);
		setMark(undefined);
		setStatus("");
	};
	const onMark = useCallback(
		(m: Mark) => {
			if (!hash) return;
			setSelected(hash);
			setMark({ ...m, hash });
			setRepoOnly(false);
			editor.current?.focus();
		},
		[hash],
	);
	async function refresh(mode: "auto" | "manual" | "more") {
		if (pending.current) {
			if (mode === "auto") return;
			pending.current.abort();
		}
		const request = new AbortController();
		pending.current = request;
		if (mode !== "auto") setBusy(true);
		const offset = mode === "more" ? (history?.commits.length ?? 0) : 0;
		const result = await page(offset, history?.head, request.signal);
		if (request.signal.aborted) return;
		pending.current = null;
		setBusy(false);
		if (result.kind === "failed") {
			setError(result.error);
			return;
		}
		setError("");
		const next = result.value;
		if (next.unchanged && history) {
			if (next.branch !== history.branch || next.root !== history.root)
				setHistory({ ...history, branch: next.branch, root: next.root });
		} else if (offset && history && next.head === history.head)
			setHistory({ ...next, commits: [...history.commits, ...next.commits] });
		else {
			setHistory(next);
			// While reading a commit, keep it selected; a viewer following the tip follows new commits.
			setSelected((previous) => (next.commits.some((c) => c.hash === previous) ? previous : ""));
		}
		if (mode === "manual") setStatus(next.unchanged ? "Already up to date" : "History refreshed");
	}
	const poll = useEffectEvent(() => {
		if (!document.hidden && root.current?.getClientRects().length) void refresh("auto");
	});
	useEffect(() => {
		poll();
		const timer = setInterval(poll, 20000);
		document.addEventListener("visibilitychange", poll);
		window.addEventListener("focus", poll);
		return () => {
			pending.current?.abort();
			pending.current = null;
			clearInterval(timer);
			document.removeEventListener("visibilitychange", poll);
			window.removeEventListener("focus", poll);
		};
	}, []);
	useEffect(() => {
		if (!status) return;
		const timer = setTimeout(() => setStatus(""), 3800);
		return () => clearTimeout(timer);
	}, [status]);

	useEffect(() => {
		if (hash) {
			details.current?.scrollTo(0, 0);
			list.current?.querySelector("[aria-current=true]")?.scrollIntoView({ block: "nearest" });
		}
	}, [hash]);
	useEffect(() => {
		if (drawer) {
			find.current?.focus();
			find.current?.select();
			list.current?.querySelector("[aria-current=true]")?.scrollIntoView({ block: "nearest" });
		}
	}, [drawer]);
	function pin() {
		if (current && !repoOnly) setSelected(current.hash);
	}
	async function submit() {
		const q = question.trim();
		if (!ask || !q || sending || !history) return;
		const context = [
			`Repository: ${history.root}`,
			!repoOnly && current ? `Commit: ${current.hash}` : "",
			!repoOnly && mark ? `File: ${mark.file}:${mark.line} (${mark.side} change)` : "",
		]
			.filter(Boolean)
			.join("\n");
		const text = `${context}\n\n${q}`;
		setSending(true);
		const result = await ask(text);
		setSending(false);
		if (result.kind === "done") {
			setQuestion("");
			setStatus("Sent to Pi · see chat");
		} else setStatus(result.kind === "failed" ? result.error : "Already sending");
	}
	const keys = useEffectEvent((e: KeyboardEvent) => {
		if (
			e.defaultPrevented ||
			e.ctrlKey ||
			e.metaKey ||
			e.altKey ||
			e.isComposing ||
			!root.current?.contains(e.target as Node)
		)
			return;
		if (e.key === "Escape" && drawer) {
			setDrawer(false);
			return;
		}
		if ((e.target as Element).matches("input, textarea, select")) return;
		if (e.key === "/") {
			e.preventDefault();
			setDrawer(true);
			find.current?.focus();
		}
		if (e.key === "j") choose(matches[index + 1]);
		if (e.key === "k") choose(matches[index - 1]);
	});
	useEffect(() => {
		const node = root.current;
		node?.addEventListener("keydown", keys);
		return () => node?.removeEventListener("keydown", keys);
	}, []);
	const name = history?.root.split(/[\\/]/).at(-1) || "Git";
	const msg = current && message(current);
	const copy = async () => {
		if (!hash) return;
		try {
			await navigator.clipboard.writeText(hash);
			setStatus("Full SHA copied");
		} catch {
			setStatus(hash);
		}
	};
	return (
		<div ref={root} className={s.viewer}>
			<header className={s.header}>
				<HistoryIcon />
				<strong title={history?.root}>{name}</strong>
				{history && (
					<code title={history.branch}>
						<CallSplitIcon />
						{history.branch}
					</code>
				)}
				<span className={s.spacer} />
				<button
					type="button"
					title="Refresh from Git"
					aria-label="Refresh from Git"
					disabled={busy}
					onClick={() => void refresh("manual")}
				>
					<RefreshIcon />
					{busy ? "Reading…" : "Refresh"}
				</button>
			</header>
			{error && (
				<div className={s.warning} role="alert">
					{error}
				</div>
			)}
			{!history ? (
				!error && <p className={s.meta}>Reading Git history…</p>
			) : !current ? (
				<p className={s.meta}>This branch has no commits yet.</p>
			) : (
				<div className={s.layout}>
					{drawer && (
						<button
							type="button"
							className={s.veil}
							aria-label="Dismiss history"
							onClick={() => setDrawer(false)}
						/>
					)}
					<aside className={`${s.aside} ${drawer ? s.open : ""}`}>
						<div className={s.sideTop}>
							<b>History</b>
							<span className={s.badge}>
								{matches.length}
								{history.more ? "+" : ""}
							</span>
							<span className={s.spacer} />
							<button
								type="button"
								className={s.mobile}
								aria-label="Close history"
								onClick={() => setDrawer(false)}
							>
								<CloseIcon />
							</button>
						</div>
						<label className={s.search}>
							<SearchIcon />
							<input
								ref={find}
								type="search"
								placeholder="Message, SHA, author, file…"
								aria-label="Search loaded commits"
								value={filter}
								onChange={(e) => setFilter(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === "Enter") {
										choose(matches[0]);
										find.current?.blur();
									}
								}}
							/>
							<kbd>/</kbd>
						</label>
						<nav className={s.list} ref={list} aria-label="Commit history">
							{matches.map((c) => (
								<button
									type="button"
									className={s.entry}
									aria-current={current.hash === c.hash}
									key={c.hash}
									title={message(c).subject}
									onClick={() => choose(c)}
								>
									<span>{message(c).subject}</span>
									<small>
										<code>{short(c.hash)}</code>
										<span>{c.author}</span>
										<time>{day.format(new Date(c.date))}</time>
									</small>
								</button>
							))}
							{!matches.length && <p className={s.meta}>No matches in loaded history.</p>}
							{history.more && (
								<button className={s.more} type="button" disabled={busy} onClick={() => void refresh("more")}>
									Load older commits
								</button>
							)}
						</nav>
					</aside>
					<div className={s.main}>
						<div className={s.controls}>
							<button type="button" className={s.mobile} onClick={() => setDrawer(true)}>
								<HistoryIcon />
								History
							</button>
							<button type="button" className={s.sha} title={`Copy ${current.hash}`} onClick={() => void copy()}>
								{short(current.hash)} ⧉
							</button>
							<span className={s.spacer} />
							{index >= 0 && (
								<span>
									{index + 1} of {matches.length}
								</span>
							)}
							<button
								type="button"
								aria-label="Newer commit"
								title="Newer (K)"
								disabled={index <= 0}
								onClick={() => choose(matches[index - 1])}
							>
								↑
							</button>
							<button
								type="button"
								aria-label="Older commit"
								title="Older (J)"
								disabled={index + 1 >= matches.length}
								onClick={() => choose(matches[index + 1])}
							>
								↓
							</button>
						</div>
						<div className={s.detail} ref={details}>
							<div className={s.message}>
								<h2>{msg?.subject}</h2>
								{msg?.body && <p>{msg.body}</p>}
								<div className={s.byline}>
									<b>{current.author}</b> ·{" "}
									<time title={current.date}>{time.format(new Date(current.date))}</time>
								</div>
							</div>
							<CommitPatch
								key={current.hash}
								hash={current.hash}
								patch={patch}
								options={options}
								setOptions={setOptions}
								mark={mark}
								onMark={onMark}
							/>
						</div>
						<footer className={s.footer}>
							{ask ? (
								<div className={s.composer}>
									<textarea
										ref={editor}
										disabled={sending}
										rows={question.includes("\n") || question.length > 65 ? 3 : 1}
										maxLength={6000}
										value={question}
										aria-label="Question for Pi"
										placeholder={
											repoOnly
												? "Ask about the codebase…"
												: mark
													? "Ask about this line…"
													: "Ask about this commit or the codebase…"
										}
										onChange={(e) => {
											pin();
											setQuestion(e.target.value);
										}}
										onFocus={() => setSuggest(true)}
										onBlur={() => setSuggest(false)}
										onKeyDown={(e) => {
											if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
												e.preventDefault();
												void submit();
											}
										}}
									/>
									{suggest && !question && !repoOnly && (
										<div className={s.suggestions}>
											{[
												["Explain changes", "How does this change fit into the codebase?"],
												["Review risks", "What regressions could this change introduce?"],
												["Find tests", "Which tests cover this change?"],
											].map(([label, value]) => (
												<button
													key={label}
													type="button"
													onMouseDown={(e) => e.preventDefault()}
													onClick={() => {
														pin();
														setQuestion(value);
														editor.current?.focus();
													}}
												>
													{label}
												</button>
											))}
										</div>
									)}
									<div className={s.actions}>
										<select
											aria-label="Question scope"
											value={repoOnly ? "repo" : "commit"}
											onChange={(e) => {
												setRepoOnly(e.target.value === "repo");
												setMark(undefined);
											}}
										>
											<option value="commit">{short(current.hash)}</option>
											<option value="repo">Codebase only</option>
										</select>
										{mark && (
											<button
												type="button"
												title={`${mark.file}:${mark.line} (${mark.side}) · Remove`}
												onClick={() => setMark(undefined)}
											>
												<span>
													{mark.file.split("/").at(-1)}:{mark.line}
													{mark.side === "before" ? " (old)" : ""}
												</span>{" "}
												×
											</button>
										)}
										<span className={s.spacer} />
										<button
											type="button"
											className={s.ask}
											disabled={sending || !question.trim()}
											onClick={() => void submit()}
										>
											Ask Pi <ArrowUpwardIcon />
										</button>
									</div>
								</div>
							) : null}
							<output className={s.hint}>
								{status ||
									(ask
										? "Replies appear in chat. Click a line number to include it."
										: "Chat access is required to ask Pi.")}
							</output>
						</footer>
					</div>
				</div>
			)}
		</div>
	);
}
