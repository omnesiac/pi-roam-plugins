// The voice plugin's one server object: the owner's OpenAI key (kept sealed, never sent back) and opening a call.
import { bool, lit, method, nul, obj, Server, str, union } from "@earendil-works/pi-roam/v1";
import { voicePlugin } from "./plugin.ts";

/** How a server call ended: `why` is a sentence for the owner, never holding the key. */
const Failed = obj({ kind: lit("failed"), why: str() });

export const Voice = voicePlugin.remote("voice", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	/** Whether a key is saved. */
	state: { configured: bool() },
	methods: {
		/** Checks and saves the key; `null` removes it. */
		setKey: method(
			obj({ key: union([str({ min: 1, max: 500 }), nul()]) }),
			union([obj({ kind: lit("saved") }), Failed]),
		),
		/** Opens a call for the page's WebRTC offer. */
		connect: method(
			obj({ sdp: str({ min: 1, max: 200_000 }) }),
			union([obj({ kind: lit("connected"), sdp: str() }), Failed]),
		),
	},
});
