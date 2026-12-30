// The page's one voice call: microphone, WebRTC to GPT-Live and its events. It lives outside every component, so it goes
// on while the person moves around; the page hold ends it when the page or the plugin goes.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useSyncExternalStore } from "react";
import { heard, type Line } from "./dialog.ts";
import { type Approval, Relay, type Update } from "./relay.ts";

export type Target = { readonly session: SessionId; readonly conversation: ConversationKey };

export type CallState = {
	readonly phase: "idle" | "connecting" | "live" | "ending";
	/** Where the call's requests go; the last call's while idle. */
	readonly target: Target | undefined;
	readonly startedAt: number;
	readonly muted: boolean;
	readonly speaking: boolean;
	readonly working: boolean;
	readonly approval: Approval | undefined;
	/** The whole call's words, kept until the next call. */
	readonly lines: readonly Line[];
	/** Why the last call failed or ended by itself. */
	readonly notice: string | undefined;
};

/** Opens the call for the page's offer: the answer, or why not. */
export type Connect = (sdp: string) => Promise<{ readonly sdp: string } | { readonly why: string }>;

const IDLE: CallState = {
	phase: "idle",
	target: undefined,
	startedAt: 0,
	muted: false,
	speaking: false,
	working: false,
	approval: undefined,
	lines: [],
	notice: undefined,
};

/** Calls are billed while open: a silent one ends by itself, later while Pi works. */
const QUIET_MS = 5 * 60_000;
const QUIET_WORKING_MS = 30 * 60_000;
const CONNECT_MS = 30_000;
const CLOSE_MS = 5_000;
/** A delegation may come before its last words: wait for this much quiet, at most this long. */
const SETTLED_MS = 600;
const SETTLE_MAX_MS = 2_500;
const LINES_MAX = 500;

const CLOSED: Readonly<Record<string, string>> = {
	expired: "The call reached OpenAI's time limit.",
	content: "OpenAI's safety filter ended the call.",
	connection_lost: "The connection to OpenAI was lost.",
};

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** One call's devices and connection. */
type Wire = {
	readonly peer: RTCPeerConnection;
	readonly events: RTCDataChannel;
	readonly audio: HTMLAudioElement;
	mic: MediaStream | undefined;
	/** `say` updates by event id, to shorten one refused for its length. */
	readonly said: Map<string, Update>;
	timer: ReturnType<typeof setInterval> | undefined;
	quietFrom: number;
	heardAt: number;
	spokeAt: number;
};

class VoiceCall {
	#state = IDLE;
	readonly #listeners = new Set<() => void>();
	#line: Wire | undefined;
	relay: Relay | undefined;

	readonly subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => void this.#listeners.delete(listener);
	};
	readonly state = (): CallState => this.#state;

	#set(next: Partial<CallState>): void {
		if (Object.entries(next).every(([key, value]) => this.#state[key as keyof CallState] === value)) return;
		this.#state = { ...this.#state, ...next };
		for (const listener of this.#listeners) listener();
	}

	dismiss(): void {
		this.#set({ notice: undefined });
	}

	async start(target: Target, connect: Connect): Promise<void> {
		if (this.#state.phase !== "idle") return;
		if (
			!globalThis.isSecureContext ||
			navigator.mediaDevices === undefined ||
			typeof RTCPeerConnection === "undefined"
		) {
			this.#set({ target, notice: "The microphone needs a secure page: open Pi on localhost or over HTTPS." });
			return;
		}
		const peer = new RTCPeerConnection();
		const line: Wire = {
			peer,
			// Before the offer, so it carries the channel.
			events: peer.createDataChannel("oai-events"),
			audio: new Audio(),
			mic: undefined,
			said: new Map(),
			timer: undefined,
			quietFrom: Date.now(),
			heardAt: 0,
			spokeAt: 0,
		};
		this.#line = line;
		const relay = new Relay(
			(update) => this.#update(line, update),
			() => this.#line === line && this.#set({ approval: relay.approval, working: relay.working }),
		);
		this.relay = relay;
		this.#set({ ...IDLE, phase: "connecting", target });
		line.audio.autoplay = true;
		peer.addEventListener("track", ({ track }) => {
			line.audio.srcObject = new MediaStream([track]);
			line.audio.play().catch(() => {
				if (this.#line === line)
					this.#set({ notice: "The browser blocked sound. End the call and start it again." });
			});
		});
		peer.addEventListener("connectionstatechange", () => {
			if (peer.connectionState === "failed") this.#finish(line, "The connection to OpenAI was lost.");
		});
		line.events.addEventListener("message", ({ data }) => this.#event(line, relay, data));
		line.events.addEventListener("close", () =>
			this.#finish(line, this.#state.phase === "ending" ? undefined : "The call was disconnected."),
		);
		const late = setTimeout(() => {
			if (this.#state.phase === "connecting") this.#finish(line, "The call took too long to connect.");
		}, CONNECT_MS);
		try {
			const mic = await navigator.mediaDevices.getUserMedia({
				audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
			});
			// Ended while the browser asked for the microphone.
			if (this.#line !== line) {
				for (const track of mic.getTracks()) track.stop();
				return;
			}
			line.mic = mic;
			for (const track of mic.getAudioTracks()) {
				track.addEventListener("ended", () => this.#finish(line, "The microphone was disconnected."));
				peer.addTrack(track, mic);
			}
			await peer.setLocalDescription(await peer.createOffer());
			await gathered(peer);
			if (this.#line !== line) return;
			const answer = await connect(peer.localDescription!.sdp);
			if (this.#line !== line) return;
			if ("why" in answer) return this.#finish(line, answer.why);
			await peer.setRemoteDescription({ type: "answer", sdp: answer.sdp });
		} catch (error) {
			this.#finish(line, whyNot(error));
		} finally {
			// The call is live by its `session.started`, which may come after this.
			if (this.#line !== line) clearTimeout(late);
		}
	}

	mute(muted: boolean): void {
		// On the device, so nothing said while muted leaves the page.
		for (const track of this.#line?.mic?.getAudioTracks() ?? []) track.enabled = !muted;
		this.#set({ muted });
	}

	/** Ends the call; Pi's work goes on. */
	end(notice?: string): void {
		const line = this.#line;
		if (line === undefined || this.#state.phase === "ending") return;
		if (this.#state.phase !== "live" || line.events.readyState !== "open") {
			this.#finish(line, notice);
			return;
		}
		// Silent at once both ways; the connection stays a moment for OpenAI's own close.
		for (const track of line.mic?.getTracks() ?? []) track.stop();
		line.audio.muted = true;
		this.#set({ phase: "ending", notice });
		line.events.send(JSON.stringify({ type: "session.close" }));
		setTimeout(() => this.#finish(line, notice), CLOSE_MS);
	}

	/** Ends the call at once (the page's hold goes). */
	drop(): void {
		if (this.#line !== undefined) this.#finish(this.#line, undefined);
	}

	#finish(line: Wire, notice: string | undefined): void {
		if (this.#line !== line) return;
		this.#line = undefined;
		this.relay = undefined;
		clearInterval(line.timer);
		for (const track of line.mic?.getTracks() ?? []) track.stop();
		line.audio.srcObject = null;
		line.events.close();
		line.peer.close();
		const { target, lines } = this.#state;
		this.#set({ ...IDLE, target, lines, notice: notice ?? this.#state.notice });
	}

	#event(line: Wire, relay: Relay, data: unknown): void {
		if (this.#line !== line || typeof data !== "string") return;
		let event: LiveEvent;
		try {
			event = JSON.parse(data) as LiveEvent;
		} catch {
			return;
		}
		const now = Date.now();
		switch (event.type) {
			case "session.started":
				if (this.#state.phase !== "connecting") return;
				line.quietFrom = now;
				line.timer = setInterval(() => this.#tick(line, relay), 1_000);
				this.#set({ phase: "live", startedAt: now });
				relay.introduce();
				return;
			case "session.input_transcript.delta":
			case "session.output_transcript.delta": {
				if (typeof event.delta !== "string") return;
				const who = event.type === "session.input_transcript.delta" ? "you" : "voice";
				line.quietFrom = now;
				if (who === "you") line.heardAt = now;
				else line.spokeAt = now;
				relay.hear(who, event.delta);
				const lines = heard(this.#state.lines, who, event.delta).slice(-LINES_MAX);
				this.#set(who === "voice" ? { lines, speaking: true } : { lines });
				return;
			}
			case "session.delegation.created":
				if (typeof event.delegation?.id === "string") void this.#delegated(line, relay, event.delegation.id);
				return;
			case "session.closed":
				this.#finish(line, CLOSED[event.reason ?? ""]);
				return;
			case "error": {
				const refused = line.said.get(event.error?.client_event_id ?? "");
				// Scripts whose characters are whole tokens can pass the length limit: say a shorter one.
				if (refused !== undefined && refused.text.length > 350)
					this.#update(line, { ...refused, text: `${refused.text.slice(0, 300)}… (the rest is on screen)` });
				else if (this.#state.phase === "connecting") this.#finish(line, "OpenAI couldn't start the call.");
				else console.warn("voice: OpenAI reported an error", event.error?.code);
				return;
			}
		}
	}

	async #delegated(line: Wire, relay: Relay, delegation: string): Promise<void> {
		const from = Date.now();
		while (Date.now() - Math.max(line.heardAt, from) < SETTLED_MS && Date.now() - from < SETTLE_MAX_MS)
			await pause(100);
		if (this.#line === line && this.#state.phase === "live") await relay.delegate(delegation);
	}

	#tick(line: Wire, relay: Relay): void {
		const now = Date.now();
		relay.introduce();
		relay.tick();
		this.#set({ speaking: now - line.spokeAt < 1_500 });
		if (now - line.quietFrom > (relay.working ? QUIET_WORKING_MS : QUIET_MS))
			this.end("The call ended by itself after a long silence.");
	}

	#update(line: Wire, update: Update): void {
		if (this.#line !== line || this.#state.phase !== "live" || line.events.readyState !== "open") return;
		const id = crypto.randomUUID();
		if (update.kind === "say") line.said.set(id, update);
		line.events.send(
			JSON.stringify({
				type: update.kind === "say" ? "session.commentary.append" : "session.thinking.append",
				event_id: id,
				delegation_id: update.delegation,
				content: update.text,
			}),
		);
	}
}

/** What the call reads of GPT-Live's events; every field is checked before use. */
type LiveEvent = {
	readonly type?: string;
	readonly delta?: unknown;
	readonly delegation?: { readonly id?: unknown };
	readonly reason?: string;
	readonly error?: { readonly code?: string; readonly client_event_id?: string };
};

/** Waits for the peer's network candidates, a few seconds at most: the ones found by then usually do. */
async function gathered(peer: RTCPeerConnection): Promise<void> {
	if (peer.iceGatheringState === "complete") return;
	await Promise.race([
		new Promise<void>((resolve) =>
			peer.addEventListener("icegatheringstatechange", () => peer.iceGatheringState === "complete" && resolve()),
		),
		pause(5_000),
	]);
}

function whyNot(error: unknown): string {
	const name = error instanceof DOMException ? error.name : "";
	if (name === "NotAllowedError") return "The browser blocked the microphone. Allow it for this page and try again.";
	if (name === "NotFoundError") return "No microphone was found.";
	if (name === "NotReadableError") return "Another app is using the microphone.";
	return "The call couldn't start.";
}

/** The page's call. */
export const call = new VoiceCall();

export function useCall(): CallState {
	return useSyncExternalStore(call.subscribe, call.state);
}
