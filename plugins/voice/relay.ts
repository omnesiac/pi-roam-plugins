// Between the voice and Pi: turns the voice model's delegations into messages for the session's conversation, and the
// conversation's answers into updates for the voice. No browser API here, so tests drive it with plain values.
import type { ConversationView, LiveState } from "@earendil-works/pi-roam/v1/web";
import {
	answerAfter,
	asksToStop,
	heard,
	type Line,
	lastAnswer,
	needsApproval,
	placedAt,
	requestOf,
	speakable,
	VOICE_NOTE,
} from "./dialog.ts";

/** What the relay may do in the conversation, as the person (their own rights apply). */
export type Pi = {
	/** Sends a message; answers why it wasn't sent, or nothing. */
	readonly send: (text: string) => Promise<string | undefined>;
	/** Stops the run; answers why it couldn't, or nothing. */
	readonly stop: () => Promise<string | undefined>;
};

/** An update for the voice: `say` is spoken (paraphrased), `know` only informs later replies. */
export type Update = { readonly kind: "say" | "know"; readonly delegation: string | null; readonly text: string };

/** A request waiting for a press on screen, `said` all of what would be sent. */
export type Approval = { readonly delegation: string; readonly said: string };

type Sent = {
	readonly delegation: string;
	readonly text: string;
	readonly after: number;
	readonly at: number;
	placed?: number;
};

/** How often the voice hears that Pi is still at it. */
const PROGRESS_MS = 20_000;
/** A sent message no run took after this long, with Pi idle, was withdrawn (a Stop on screen). */
const LOST_MS = 20_000;

export class Relay {
	readonly #tell: (update: Update) => void;
	readonly #changed: () => void;
	readonly #now: () => number;
	#pi: Pi | undefined;
	#view: ConversationView | undefined;
	/** Said since the last request. */
	#fresh: readonly Line[] = [];
	#held: { readonly approval: Approval; readonly text: string; readonly lines: readonly Line[] } | undefined;
	#sent: Sent[] = [];
	#sending = 0;
	#noted = false;
	#introduced = false;
	#told = 0;
	#progressAt = 0;

	constructor(tell: (update: Update) => void, changed: () => void, now: () => number = Date.now) {
		this.#tell = tell;
		this.#changed = changed;
		this.#now = now;
	}

	get approval(): Approval | undefined {
		return this.#held?.approval;
	}

	/** Whether Pi runs, or a request is on its way to it. */
	get working(): boolean {
		return this.#running || this.#sending > 0 || this.#sent.length > 0;
	}

	get #running(): boolean {
		return this.#live?.run !== undefined;
	}

	get #live(): LiveState | undefined {
		return this.#view?.docs["pi.live"] as LiveState | undefined;
	}

	connect(pi: Pi | undefined): void {
		this.#pi = pi;
	}

	hear(who: Line["who"], delta: string): void {
		this.#fresh = heard(this.#fresh, who, delta);
	}

	/** The voice handed over what was said since the last request. */
	async delegate(delegation: string): Promise<void> {
		// A request still waiting for approval was never sent: what was said since corrects or adds to it.
		const lines = [...(this.#held?.lines ?? []), ...this.#fresh];
		const spoke = this.#fresh.some(({ who, text }) => who === "you" && /[\p{L}\p{N}]/u.test(text));
		if (!spoke) {
			if (this.#held !== undefined) this.#sayWaiting(delegation);
			else if (this.working) this.#know("Pi already has this request and is working on it.", delegation);
			else this.#say("The request wasn't heard clearly. Ask the user to say it again.", delegation);
			return;
		}
		const newest = requestOf(this.#fresh)!;
		this.#fresh = [];
		if (asksToStop(newest.said)) {
			this.#held = undefined;
			this.#changed();
			return this.#stop(delegation);
		}
		const request = requestOf(lines)!;
		if (needsApproval(lines.flatMap(({ who, text }) => (who === "you" ? [text] : [])).join(" "))) {
			this.#held = { approval: { delegation, said: request.text }, text: request.text, lines };
			this.#changed();
			this.#sayWaiting(delegation);
			return;
		}
		this.#held = undefined;
		await this.#send(delegation, request.text);
	}

	/** The person's press on the waiting request. */
	async decide(approved: boolean): Promise<void> {
		const held = this.#held;
		if (held === undefined) return;
		this.#held = undefined;
		this.#changed();
		if (approved) await this.#send(held.approval.delegation, held.text);
		else this.#know("The user discarded that request on screen. Nothing was sent to Pi.", held.approval.delegation);
	}

	/** Tells the voice where the session stands, once: when the call is live and the conversation is there. */
	introduce(): void {
		if (this.#introduced || this.#view === undefined) return;
		this.#introduced = true;
		const answer = lastAnswer(this.#view.entries);
		const state = this.#running ? "Pi is working on something now." : "Pi is idle.";
		this.#know(
			answer === undefined ? state : `${state} Its latest answer in this session: ${speakable(answer.text)}`,
		);
	}

	/** The conversation moved. */
	follow(view: ConversationView): void {
		const first = this.#view === undefined;
		this.#view = view;
		if (first) this.#told = lastAnswer(view.entries)?.id ?? 0;
		this.#settle();
		this.#changed();
	}

	/** Every few seconds: progress for the voice, and requests that got lost. */
	tick(): void {
		const now = this.#now();
		const lost = this.#sent.filter(({ placed, at }) => placed === undefined && !this.#running && now - at > LOST_MS);
		if (lost.length > 0) {
			this.#sent = this.#sent.filter((each) => !lost.includes(each));
			this.#say("Pi didn't take that request; it may have been withdrawn.", lost.at(-1)!.delegation);
			this.#changed();
		}
		const turns = this.#live?.run?.turns;
		const current = this.#sent.at(-1);
		if (turns === undefined || current === undefined || now - Math.max(this.#progressAt, current.at) < PROGRESS_MS)
			return;
		this.#progressAt = now;
		this.#know(`Pi is still working (${turns} steps so far). No result yet.`, current.delegation);
	}

	/** Requests whose answer is there, or whose run ended without one. */
	#settle(): void {
		const view = this.#view!;
		const done = new Map<number, { delegation: string; text: string }>();
		let failed: string | undefined;
		this.#sent = this.#sent.filter((sent) => {
			sent.placed ??= placedAt(view.entries, sent.after, sent.text);
			if (sent.placed === undefined) return true;
			const answer = answerAfter(view.entries, sent.placed);
			// Requests one answer covers are told once, for the last of them.
			if (answer !== undefined) done.set(answer.id, { delegation: sent.delegation, text: answer.text });
			else if (!this.#running) failed = sent.delegation;
			else return true;
			return false;
		});
		for (const { delegation, text } of done.values()) this.#say(`Pi's answer: ${speakable(text)}`, delegation);
		if (failed !== undefined)
			this.#say(
				this.#live?.runFailure?.reason === "aborted"
					? "Pi was stopped before it answered."
					: "Pi ended without an answer because of an error. The details are on screen.",
				failed,
			);
		// What a typed message brought: the voice knows it, and says it only when asked.
		const newest = lastAnswer(view.entries);
		if (newest === undefined || newest.id <= this.#told) return;
		this.#told = newest.id;
		if (!done.has(newest.id) && this.#introduced)
			this.#know(`Pi answered a typed message: ${speakable(newest.text)}`);
	}

	async #send(delegation: string, request: string): Promise<void> {
		const pi = this.#pi;
		if (pi === undefined) return this.#say("The request couldn't be sent: the session isn't available.", delegation);
		const text = this.#noted ? request : `${request}\n\n${VOICE_NOTE}`;
		const after = this.#view?.entries.at(-1)?.id ?? 0;
		this.#sending += 1;
		this.#changed();
		const refused = await pi.send(text).finally(() => {
			this.#sending -= 1;
		});
		if (refused === undefined) {
			this.#noted = true;
			this.#sent.push({ delegation, text, after, at: this.#now() });
			// The conversation may have moved past it while the send was answered.
			if (this.#view !== undefined) this.#settle();
		} else this.#say(`The request couldn't be sent to Pi: ${refused}`, delegation);
		this.#changed();
	}

	async #stop(delegation: string): Promise<void> {
		if (!this.working) return this.#say("Pi isn't working on anything right now.", delegation);
		const pi = this.#pi;
		if (pi === undefined) return this.#say("Pi couldn't be stopped: the session isn't available.", delegation);
		const before = this.#sent;
		this.#sent = [];
		const refused = await pi.stop();
		if (refused === undefined) this.#say("Pi has stopped. Changes it already made are still there.", delegation);
		else {
			this.#sent = [...before, ...this.#sent];
			this.#say(`Pi couldn't be stopped: ${refused}`, delegation);
		}
		this.#changed();
	}

	#sayWaiting(delegation: string): void {
		this.#say(
			"This request hasn't been sent. It could be hard to undo, so the user must approve it on screen.",
			delegation,
		);
	}

	#say(text: string, delegation: string | null = null): void {
		this.#tell({ kind: "say", delegation, text });
	}

	#know(text: string, delegation: string | null = null): void {
		this.#tell({ kind: "know", delegation, text });
	}
}
