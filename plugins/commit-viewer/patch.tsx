import { ViewColumn2Icon } from "@earendil-works/pi-roam/v1/web";
import { memo, useMemo, useRef, useState } from "react";
import type { Patch } from "./contract.ts";
import { type FileDiff, type Line, type Mark, parsePatch, records } from "./diff.ts";
import s from "./viewer.module.css";

type Options = { split: boolean; wrap: boolean };
type Selection = { mark?: Mark; onMark: (mark: Mark) => void };
function Totals({ plus, minus }: { plus: number; minus: number }) {
	return (
		<span className={s.totals}>
			<span className={s.plus}>+{plus}</span>
			<span className={s.minus}>−{minus}</span>
		</span>
	);
}
const Lines = memo(function Lines({ file, split, mark, onMark }: { file: FileDiff; split: boolean } & Selection) {
	const [limit, setLimit] = useState(500);
	const rows = useMemo(() => records(file.lines, split), [file, split]);
	function cell(r?: Line, side?: Mark["side"]) {
		if (!r) return <div className={s.blank} />;
		const selected =
			mark && (!side || side === mark.side) && mark.line === (mark.side === "before" ? r.left : r.right);
		function number(which: Mark["side"], line?: number) {
			if (line === undefined) return <span />;
			const target = { file: which === "before" ? file.old : file.path, line, side: which };
			const label = `Ask about line ${line} (${which})`;
			return (
				<button type="button" className={s.number} title={label} aria-label={label} onClick={() => onMark(target)}>
					{line}
				</button>
			);
		}
		return (
			<div
				className={`${s.line} ${r.sign === "+" ? s.add : r.sign === "-" ? s.del : ""} ${selected ? s.selected : ""}`}
			>
				{side !== "after" && number("before", r.left)}
				{side !== "before" && number("after", r.right)}
				<span className={s.symbol}>{r.sign}</span>
				<span>
					{r.text}
					{r.note && <small>{r.note}</small>}
				</span>
			</div>
		);
	}
	return (
		<>
			<div className={s.scroll}>
				<div className={s.patch}>
					{split && (
						<div className={`${s.pair} ${s.labels}`}>
							<span>Before</span>
							<span>After</span>
						</div>
					)}
					{rows.slice(0, limit).map((r) => {
						switch (r.type) {
							case "single":
								return <div key={r.index}>{cell(r.line)}</div>;
							case "pair":
								return (
									<div key={r.index} className={s.pair}>
										{cell(r.before, "before")}
										{cell(r.after, "after")}
									</div>
								);
							default:
								return (
									<div key={r.index} className={r.type === "hunk" ? s.hunk : s.meta}>
										{r.text}
									</div>
								);
						}
					})}
				</div>
			</div>
			{rows.length > limit && (
				<button type="button" className={s.more} onClick={() => setLimit(limit + 500)}>
					Show more · {rows.length - limit} rows remaining
				</button>
			)}
		</>
	);
});
export function PatchView({
	patch,
	options,
	setOptions,
	mark,
	onMark,
}: { patch: Patch; options: Options; setOptions: (options: Options) => void } & Selection) {
	const files = useMemo(() => parsePatch(patch.text), [patch.text]);
	const [expanded, setExpanded] = useState(
		() => new Set(files.flatMap((f, i) => (i < 12 && f.lines.length <= 500 ? [i] : []))),
	);
	const container = useRef<HTMLDivElement>(null);
	const { split, wrap } = options;
	function toggle(index: number, open: boolean) {
		const next = new Set(expanded);
		if (open) next.add(index);
		else next.delete(index);
		setExpanded(next);
	}
	return (
		<>
			{patch.cut && (
				<p className={s.warning}>
					Large diff: only the first 1.5M characters are shown. Counts cover visible changes only.
				</p>
			)}
			<div className={s.toolbar}>
				<select
					value=""
					aria-label="Jump to file"
					onChange={(e) => {
						const i = Number(e.target.value);
						toggle(i, true);
						requestAnimationFrame(() => container.current?.children[i]?.scrollIntoView({ block: "start" }));
					}}
				>
					<option value="" disabled>
						{files.length} {files.length === 1 ? "file" : "files"} changed
					</option>
					{files.map((f, i) => (
						<option key={f.path} value={i}>
							{f.path}
						</option>
					))}
				</select>
				<Totals plus={files.reduce((n, f) => n + f.plus, 0)} minus={files.reduce((n, f) => n + f.minus, 0)} />
				<span className={s.spacer} />
				<button
					type="button"
					title="Side-by-side diff"
					aria-label="Side-by-side diff"
					aria-pressed={split}
					onClick={() => setOptions({ ...options, split: !split })}
				>
					<ViewColumn2Icon />
				</button>
				<button
					type="button"
					title="Wrap lines"
					aria-label="Wrap lines"
					aria-pressed={wrap}
					onClick={() => setOptions({ ...options, wrap: !wrap })}
				>
					↩
				</button>
				<button type="button" onClick={() => setExpanded(expanded.size ? new Set() : new Set(files.keys()))}>
					{expanded.size ? "Fold" : "Unfold"}
				</button>
			</div>
			<div ref={container} className={`${s.files} ${split ? s.split : ""} ${wrap ? s.wrap : ""}`}>
				{!files.length && !patch.cut && <p className={s.meta}>No files changed.</p>}
				{files.map((f, i) => {
					const open = expanded.has(i);
					return (
						<section key={f.path} className={s.file}>
							<button type="button" aria-expanded={open} className={s.summary} onClick={() => toggle(i, !open)}>
								<span>{open ? "⌄" : "›"}</span>
								<b className={f.mode === "A" ? s.plus : f.mode === "D" ? s.minus : s.badge}>{f.mode}</b>
								<code>{f.mode === "R" ? `${f.old} → ${f.path}` : f.path}</code>
								<span className={s.spacer} />
								<Totals plus={f.plus} minus={f.minus} />
							</button>
							{open && (
								<>
									{f.info && <div className={s.meta}>{f.info}</div>}
									{f.lines.length > 0 && (
										<Lines
											file={f}
											split={split}
											mark={
												mark && (mark.side === "before" ? f.old : f.path) === mark?.file ? mark : undefined
											}
											onMark={onMark}
										/>
									)}
								</>
							)}
						</section>
					);
				})}
			</div>
		</>
	);
}
