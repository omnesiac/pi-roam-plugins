import { defineFacet, Translations, uuidv7, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, HistoryIcon, NotAvailable, plugin, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { type SessionPartProps, SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { History } from "./contract.ts";
import { messages } from "./messages.ts";
import { Viewer } from "./viewer.tsx";

const token = plugin("jsonp.commits").sidePart<undefined>("commits");
const nothing = [] as const;
export function Commits({ session, conversation }: SessionPartProps) {
	const location = useConversationLocation(session, conversation);
	const history = useHeld(History, { session }, nothing);
	const feed = useHeld(AgentConversation, { session, conversation }, nothing);
	const sender = feed.kind === "ready" ? feed.held.can.send : undefined;
	const send = useAction(feed.kind === "ready" ? feed.held : undefined);
	const read = useAction(history.kind === "ready" ? history.held : undefined);
	if (location.kind === "failed") return <ErrorLine text={location.error} />;
	if (history.kind === "failed") return <ErrorLine text={history.error} />;
	if (location.kind === "unavailable" || history.kind === "unavailable") return <NotAvailable />;
	if (location.kind !== "ready" || history.kind !== "ready") return <p>Opening commit history…</p>;
	const at = location.chosen;
	if (!at) return <p>Choose a working folder for this conversation to view commits.</p>;
	const api = history.held.plain;
	return (
		<Viewer
			key={JSON.stringify([session, conversation, at.machine, at.folder])}
			page={(offset, known, signal) =>
				read.overlap((ctx) => api.page({ at, offset, known }, withAbortSignal(signal, ctx)))
			}
			patch={(hash, signal) => read.overlap((ctx) => api.patch({ at, hash }, withAbortSignal(signal, ctx)))}
			ask={
				sender
					? (text) =>
							send.run((ctx) =>
								sender.submit({ parts: [text], whenBusy: "followUp", to: "agent", requestId: uuidv7() }, ctx),
							)
					: undefined
			}
		/>
	);
}
export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(SessionParts, [
		sidePart({ token, title: messages.message("title"), icon: HistoryIcon, component: Commits, keepMounted: true }),
	]);
});
