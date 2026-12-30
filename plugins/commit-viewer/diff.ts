export type FileDiff = {
	path: string;
	old: string;
	mode: string;
	info: string;
	lines: string[];
	plus: number;
	minus: number;
};
export type Mark = { file: string; side: "before" | "after"; line: number };

function parseFile(raw: string): FileDiff {
	const start = raw.indexOf("\n@@ "),
		meta = (start < 0 ? raw : raw.slice(0, start)).split("\n");
	const m = meta[0].match(/^diff --git a\/(.*?) b\/(.*)$/);
	const field = (prefix: string) =>
		meta
			.find((s) => s.startsWith(prefix))
			?.slice(prefix.length)
			.replace(/\t$/, "");
	const renamed = field("rename to ");
	const path = renamed ?? field("+++ b/") ?? m?.[2] ?? meta[0].slice(11);
	const old = field("rename from ") ?? field("--- a/") ?? m?.[1] ?? path;
	const mode = field("new file mode ") ? "A" : field("deleted file mode ") ? "D" : renamed ? "R" : "M";
	const lines =
		start === -1
			? []
			: raw
					.slice(start + 1)
					.replace(/\n$/, "")
					.split("\n");
	let plus = 0,
		minus = 0;
	for (const line of lines) {
		if (line[0] === "+") plus++;
		if (line[0] === "-") minus++;
	}
	const info = meta
		.slice(1)
		.filter((s) => /^(Binary files |old mode |new mode |similarity index |new file mode |deleted file mode )/.test(s))
		.join("\n");
	return { path, old, mode, lines, info, plus, minus };
}
export function parsePatch(text: string) {
	const files = text
		.split(/(?=^diff --git )/m)
		.filter((s) => s.startsWith("diff --git "))
		.map(parseFile);
	// Type changes (for example regular file to symbolic link) arrive in two patches.
	for (let i = files.length - 1; i > 0; i--) {
		const a = files[i - 1],
			b = files[i];
		if (a.path === b.path && a.mode === "D" && b.mode === "A") {
			a.mode = "M";
			a.info = `${a.info.replace("deleted file mode", "old mode")}\n${b.info.replace("new file mode", "new mode")}`;
			a.lines = a.lines.concat(b.lines);
			a.plus += b.plus;
			a.minus += b.minus;
			files.splice(i, 1);
		}
	}
	return files;
}
export type Line = { sign: string; text: string; left?: number; right?: number; index: number; note?: string };
export type Row =
	| { type: "hunk" | "meta"; text: string; index: number }
	| { type: "single"; line: Line; index: number }
	| { type: "pair"; before?: Line; after?: Line; index: number };
export function records(lines: string[], split: boolean) {
	const rows: Row[] = [];
	let old = 0,
		next = 0;
	const removed: Line[] = [],
		added: Line[] = [];
	function flush() {
		for (let k = 0; k < Math.max(removed.length, added.length); k++) {
			const before = removed[k],
				after = added[k];
			rows.push({ type: "pair", before, after, index: (before ?? after).index });
		}
		removed.length = added.length = 0;
	}
	for (const [index, line] of lines.entries()) {
		const sign = line[0],
			h = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
		if (h) {
			flush();
			old = +h[1];
			next = +h[2];
			rows.push({ type: "hunk", text: line, index });
			continue;
		}
		if (!["+", "-", " "].includes(sign)) {
			const last = added.at(-1) ?? removed.at(-1);
			if (split && last) last.note = line;
			else rows.push({ type: "meta", text: line, index });
			continue;
		}
		const r = {
			sign,
			text: line.slice(1),
			left: sign === "+" ? undefined : old++,
			right: sign === "-" ? undefined : next++,
			index,
		};
		if (!split) {
			rows.push({ type: "single", line: r, index });
			continue;
		}
		if (sign === " ") {
			flush();
			rows.push({ type: "pair", before: r, after: r, index });
		} else if (sign === "-") {
			if (added.length) flush();
			removed.push(r);
		} else added.push(r);
	}
	flush();
	return rows;
}
