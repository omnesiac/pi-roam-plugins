// What a call says and what of it goes to Pi: pure functions over the transcript and the conversation's entries.
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";

/** One stretch of one speaker's words. */
export type Line = { readonly who: "you" | "voice"; readonly text: string };

/** `lines` with `delta` added to its speaker's last line, or as a new line once the other one spoke. */
export function heard(lines: readonly Line[], who: Line["who"], delta: string): readonly Line[] {
	const last = lines.at(-1);
	return last?.who === who
		? [...lines.slice(0, -1), { who, text: last.text + delta }]
		: [...lines, { who, text: delta }];
}

/** How many earlier lines a request takes along, so "the second one" keeps its question. */
const EARLIER = 6;
export const MARK = "🎙️";

/** The request in `lines` (everything said since the last one): its last user words, what led to them quoted under it. */
export function requestOf(lines: readonly Line[]): { readonly said: string; readonly text: string } | undefined {
	const spoken = lines.map(({ who, text }) => ({ who, text: text.trim() })).filter(({ text }) => text !== "");
	const at = spoken.findLastIndex(({ who }) => who === "you");
	const last = spoken[at];
	if (last === undefined) return undefined;
	// The voice's own remarks say nothing Pi needs; its questions do, as the user's words may answer them.
	const earlier = spoken
		.slice(0, at)
		.filter(({ who, text }) => who === "you" || text.includes("?"))
		.slice(-EARLIER);
	const quoted = earlier.map(({ who, text }) => `> ${who === "you" ? "Me" : "Voice"}: ${text.replaceAll("\n", " ")}`);
	return {
		said: last.text,
		text: [
			`${MARK} ${last.text}`,
			...(quoted.length > 0 ? ["", ["> Earlier in the call:", ...quoted].join("  \n")] : []),
		].join("\n"),
	};
}

/** Said once per call, under its first request. */
export const VOICE_NOTE =
	"(Spoken and transcribed, so words may be wrong. Ask before anything destructive or hard to undo. Start answers with a short summary that works read aloud.)";

/** Whether the words ask Pi to stop working, and nothing else. */
export function asksToStop(said: string): boolean {
	const words = said
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s']/gu, " ")
		.replace(/\s+/g, " ")
		.trim();
	return /^((ok|okay|please|hey|pi|no|wait|actually) )*(stop|cancel|abort|halt)( (pi|it|that|this|now|working|work|everything|the|current|run|task|request|please|on|what|you're|you|are|doing))*$/.test(
		words,
	);
}

/** Whether a misheard version of these words could do lasting harm: such a request waits for a press on screen. */
export function needsApproval(text: string): boolean {
	return /\b(delet|remov|drop|wip(e|ing)|eras|reset|discard|overwrit|truncat|destroy|purg|uninstall|kill|rm\b|revert|roll(ing)? ?back|force|push|merg|rebas|deploy|publish|releas|ship\b|shipping|email|pay\b|purchas|buy\b|transfer|production\b)/i.test(
		text,
	);
}

/** An answer for the ear: no code, tables or link targets, and short enough for one update (500 tokens). */
export function speakable(text: string, max = 1_200): string {
	const plain = text
		.replace(/```[\s\S]*?(```|$)/g, "\n(code on screen)\n")
		.replace(/^\s*\|.*\|\s*$/gm, "")
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/https?:\/\/\S+/g, "(link on screen)")
		.replace(/^#{1,6}\s+/gm, "")
		.replace(/\*\*|__|`/g, "")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
	return plain.length <= max ? plain : `${plain.slice(0, max).replace(/\s+\S*$/, "")}… (the rest is on screen)`;
}

function textOf(entry: EntryRecord, role: "user" | "assistant"): string | undefined {
	const message = entry.model?.[0];
	if (message?.role !== role) return undefined;
	if (typeof message.content === "string") return message.content;
	return message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
}

/** `entry`'s words where it is an answer that ended its run. */
export function answerOf(entry: EntryRecord): string | undefined {
	const message = entry.model?.[0];
	if (message?.role !== "assistant" || message.stopReason !== "stop") return undefined;
	const text = textOf(entry, "assistant")?.trim();
	return text === "" ? undefined : text;
}

/** The entry that took a sent request: the first user message after `after` holding its text. */
export function placedAt(entries: readonly EntryRecord[], after: number, text: string): number | undefined {
	return entries.find((entry) => entry.id > after && textOf(entry, "user")?.includes(text) === true)?.id;
}

/** The first answer after entry `after`: with it, a request placed there is done. */
export function answerAfter(
	entries: readonly EntryRecord[],
	after: number,
): { readonly id: number; readonly text: string } | undefined {
	for (const entry of entries) {
		const text = entry.id > after ? answerOf(entry) : undefined;
		if (text !== undefined) return { id: entry.id, text };
	}
	return undefined;
}

/** The newest answer in `entries`. */
export function lastAnswer(
	entries: readonly EntryRecord[],
): { readonly id: number; readonly text: string } | undefined {
	const entry = entries.findLast((each) => answerOf(each) !== undefined);
	return entry === undefined ? undefined : { id: entry.id, text: answerOf(entry)! };
}
