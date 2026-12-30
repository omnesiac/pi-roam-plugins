// Voice on the page: the button beside Send, what waits for a press under the composer, the captions pane, and the page
// hold that ties the call to its session and shows it in the title bar elsewhere.
import { Button, IconButton, Input } from "@earendil-works/elanor-react";
import { defineFacet, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	CloseIcon,
	type Command,
	type ConversationView,
	command,
	ErrorLine,
	pageHold,
	plugin,
	useAction,
	useCommand,
	useHeld,
	useLinks,
	useMe,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import {
	type ComposerButtonProps,
	composerPart,
	SessionParts,
	type SidePartProps,
	sidePart,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { type CallState, call, type Target, useCall } from "./call.ts";
import { Voice } from "./contract.ts";
import { messages } from "./messages.ts";
import { voicePlugin } from "./plugin.ts";
import styles from "./voice.module.css";

const VoicePane = plugin(voicePlugin.name).sidePart<undefined>("pane");

/** Start or end voice in the session around the focus. No default key: people pick one in Keyboard shortcuts. */
const ToggleVoice: Command = { id: voicePlugin.id("toggle"), title: messages.message("toggle"), icon: MicIcon };

const CONFIGURED = ["configured"] as const;
const VIEW = ["view"] as const;
const INFO = ["info"] as const;

function useOwner(): boolean {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}

const isAt = (state: CallState, where: ComposerButtonProps["where"]) =>
	state.target !== undefined &&
	state.target.session === where.session &&
	state.target.conversation === where.conversation;

/** The composers showing the call's own controls: with none on the page, the title bar shows them. */
const shownAt = new Set<object>();
const shownListeners = new Set<() => void>();
function useShown(shown: boolean): void {
	useEffect(() => {
		if (!shown) return;
		const key = {};
		shownAt.add(key);
		for (const each of shownListeners) each();
		return () => {
			shownAt.delete(key);
			for (const each of shownListeners) each();
		};
	}, [shown]);
}
function useShownSomewhere(): boolean {
	const [shown, setShown] = useState(shownAt.size > 0);
	useEffect(() => {
		const read = () => setShown(shownAt.size > 0);
		shownListeners.add(read);
		read();
		return () => void shownListeners.delete(read);
	}, []);
	return shown;
}

/** Beside Send: the owner's, in a session's composer. */
function VoiceButton({ where }: ComposerButtonProps) {
	const owner = useOwner();
	const { session, conversation } = where;
	if (!owner || session === undefined || conversation === undefined) return null;
	return <VoiceControl target={{ session, conversation }} />;
}

function VoiceControl({ target }: { readonly target: Target }) {
	const { t } = useMessages(messages);
	const state = useCall();
	const side = useSessionSide();
	const hold = useHeld(Voice, {}, CONFIGURED);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const here = state.phase !== "idle" && isAt(state, target as ComposerButtonProps["where"]);
	const start =
		held === undefined || state.phase !== "idle"
			? undefined
			: () => {
					if (!held.data.configured) return void side?.open(VoicePane);
					void call.start(target, async (sdp) => {
						const opened = await action.overlap((ctx) => held.plain.connect({ sdp }, ctx));
						if (opened.kind !== "done") return { why: "Pi's server couldn't start the call." };
						return opened.value.kind === "connected" ? { sdp: opened.value.sdp } : { why: opened.value.why };
					});
				};
	useCommand(ToggleVoice, here ? () => call.end() : start);
	useShown(here);
	if (here) return <Controls state={state} />;
	return (
		<IconButton
			aria-label={state.phase === "idle" ? t("start") : t("elsewhere")}
			data-voice-start=""
			disabled={start === undefined}
			hierarchy="tertiary"
			onClick={start}
			title={state.phase === "idle" ? t("start") : t("elsewhere")}
		>
			<MicIcon />
		</IconButton>
	);
}

/** The running call: how it stands, its time, Mute and End. */
function Controls({ state }: { readonly state: CallState }) {
	const { t } = useMessages(messages);
	const status =
		state.phase === "connecting"
			? "connecting"
			: state.phase === "ending"
				? "ending"
				: state.approval !== undefined
					? "needsApproval"
					: state.speaking
						? "speaking"
						: state.muted
							? "muted"
							: state.working
								? "working"
								: "listening";
	return (
		<span className={styles.controls} data-voice-call={status}>
			<span aria-hidden="true" className={styles.dot} />
			<output>{t(status)}</output>
			{state.phase === "live" ? (
				<>
					<Clock from={state.startedAt} />
					<Button
						aria-pressed={state.muted}
						density="compact"
						hierarchy="tertiary"
						onClick={() => call.mute(!state.muted)}
					>
						{state.muted ? t("unmute") : t("mute")}
					</Button>
				</>
			) : null}
			<Button
				data-voice-end=""
				density="compact"
				disabled={state.phase === "ending"}
				hierarchy="secondary"
				onClick={() => call.end()}
			>
				{t("end")}
			</Button>
		</span>
	);
}

function Clock({ from }: { readonly from: number }) {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1_000);
		return () => clearInterval(timer);
	}, []);
	const seconds = Math.max(0, Math.floor((now - from) / 1_000));
	return (
		<span className={styles.clock}>{`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}</span>
	);
}

/** Under the call's composer: a request to approve, and why a call failed or ended. */
function VoiceNotices({ where }: ComposerButtonProps) {
	const { t } = useMessages(messages);
	const state = useCall();
	if (!isAt(state, where)) return null;
	const { approval, notice } = state;
	return (
		<>
			{approval === undefined ? null : (
				<section aria-label={t("needsApproval")} className={styles.approval} data-voice-approval="">
					<span>{t("approval")}</span>
					<p>{approval.said}</p>
					<span className={styles.actions}>
						<Button density="compact" onClick={() => void call.relay?.decide(true)}>
							{t("approve")}
						</Button>
						<Button density="compact" hierarchy="secondary" onClick={() => void call.relay?.decide(false)}>
							{t("discard")}
						</Button>
					</span>
				</section>
			)}
			{notice === undefined ? null : (
				<span className={styles.notice} data-voice-notice="" role="alert">
					{notice}
					<IconButton aria-label={t("dismiss")} hierarchy="tertiary" onClick={() => call.dismiss()}>
						<CloseIcon />
					</IconButton>
				</span>
			)}
		</>
	);
}

/** For the page's life: the call's tie to its conversation, wherever the page is. */
function VoiceHold() {
	const { phase, target } = useCall();
	useEffect(() => () => call.drop(), []);
	return phase === "idle" || target === undefined ? null : <Bridge key={target.conversation} target={target} />;
}

/** Holds the call's conversation as the person, so their own rights decide what the voice may send or stop. */
function Bridge({ target }: { readonly target: Target }) {
	const hold = useHeld(AgentConversation, target, VIEW);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const send = held?.can.send;
	const stop = held?.can.stop;
	useEffect(() => {
		call.relay?.connect(
			send === undefined
				? undefined
				: {
						send: async (text) => {
							const sent = await overlap((ctx) =>
								send.submit({ parts: [text], whenBusy: "steer", requestId: crypto.randomUUID() }, ctx),
							);
							return sent.kind === "failed" ? sent.error : undefined;
						},
						stop: async () => {
							if (stop === undefined) return "you may not stop it in this session.";
							const stopped = await overlap((ctx) => stop.abort(ctx));
							return stopped.kind === "failed" ? stopped.error : undefined;
						},
					},
		);
	}, [send, stop, overlap]);
	// Cast: Durable's view, which the feed sends as `unknown` (`null` until it arrived).
	const view = held?.data.view as ConversationView | null | undefined;
	useEffect(() => {
		if (view !== undefined && view !== null) call.relay?.follow(view);
	}, [view]);
	const shown = useShownSomewhere();
	return shown ? null : <Elsewhere session={target.session} />;
}

/** The call in the title bar, while its composer isn't on the page. */
function Elsewhere({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const state = useCall();
	const links = useLinks();
	const hold = useWorkspace(session, INFO);
	const name = hold.kind === "ready" ? hold.held.data.info.name : t("title");
	return (
		<TitleBarItem id={voicePlugin.id("call")}>
			<span className={styles.bar}>
				<Button
					density="compact"
					hierarchy="tertiary"
					onClick={() => links.open({ kind: "workspace", workspace: session })}
				>
					<span className={styles.name}>{name}</span>
				</Button>
				<Controls state={state} />
			</span>
		</TitleBarItem>
	);
}

/** The pane: this session's captions, and the key. */
function VoicePaneView({ session }: SidePartProps<undefined>) {
	const owner = useOwner();
	const state = useCall();
	const mine = state.target?.session === session;
	const end = useRef<HTMLDivElement>(null);
	const { lines } = state;
	// biome-ignore lint/correctness/useExhaustiveDependencies: each new word scrolls to the newest line.
	useEffect(() => {
		// Never returned: newer browsers answer a promise, which React would call as the cleanup.
		void end.current?.scrollIntoView({ block: "nearest" });
	}, [lines]);
	if (!owner) return <p className={styles.pane}>Only the owner of this Pi can use voice.</p>;
	return (
		<div className={styles.pane}>
			<section aria-label="Captions" className={styles.captions}>
				{mine && lines.length > 0 ? (
					lines.map((line, at) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: lines only grow at the end.
						<p key={at}>
							<strong>{line.who === "you" ? "You" : "Voice"}</strong> {line.text}
						</p>
					))
				) : (
					<p className={styles.quiet}>
						Captions of a call in this session show here. They stay on this page only and are gone after a reload.
					</p>
				)}
				<div ref={end} />
			</section>
			<KeySettings />
		</div>
	);
}

/** The owner's OpenAI key: saved or replaced, never shown. */
function KeySettings() {
	const hold = useHeld(Voice, {}, CONFIGURED);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const [key, setKey] = useState("");
	const [why, setWhy] = useState<string>();
	if (held === undefined) return null;
	const { configured } = held.data;
	const save = async (next: string | null) => {
		setWhy(undefined);
		const saved = await action.run((ctx) => held.plain.setKey({ key: next }, ctx));
		if (saved.kind !== "done") return;
		if (saved.value.kind === "failed") setWhy(saved.value.why);
		else setKey("");
	};
	return (
		<form
			className={styles.key}
			onSubmit={(event) => {
				event.preventDefault();
				if (key.trim() !== "") void save(key);
			}}
		>
			<label htmlFor="voice-openai-key">OpenAI API key {configured ? "(saved)" : ""}</label>
			<Input
				autoComplete="off"
				id="voice-openai-key"
				onValueChange={(value: string) => setKey(value)}
				placeholder={configured ? "Paste a new key to replace it" : "sk-…"}
				type="password"
				value={key}
			/>
			<span className={styles.actions}>
				<Button density="compact" disabled={key.trim() === ""} pending={action.pending} type="submit">
					Save
				</Button>
				{configured ? (
					<Button density="compact" hierarchy="secondary" onClick={() => void save(null)}>
						Remove
					</Button>
				) : null}
			</span>
			<ErrorLine text={why ?? action.error} />
			<p className={styles.quiet}>
				Calls use GPT-Live and are billed to this key's project for as long as they are open, separately from a
				ChatGPT plan. During a call, OpenAI gets your audio and summaries of Pi's answers in the session.
			</p>
		</form>
	);
}

function MicIcon() {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height="1em"
			stroke="currentColor"
			strokeWidth="1.8"
			viewBox="0 0 24 24"
			width="1em"
		>
			<rect height="11" rx="3" width="6" x="9" y="3" />
			<path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" strokeLinecap="round" />
		</svg>
	);
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	command(self, ToggleVoice);
	composerPart(self, { slot: "controls", part: voicePlugin.id("button"), component: VoiceButton });
	composerPart(self, { slot: "below", part: voicePlugin.id("notices"), component: VoiceNotices });
	self.contribute(SessionParts, [
		sidePart({ token: VoicePane, title: messages.message("title"), icon: MicIcon, component: VoicePaneView }),
	]);
	pageHold(self, VoiceHold);
});
