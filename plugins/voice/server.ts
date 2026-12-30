// The voice object, for the Pi's owner alone: calls are billed to the owner's OpenAI project.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { type Sealed, Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { Voice } from "./contract.ts";
import { checkKey, openCall } from "./openai.ts";
import { serveStore, VoiceStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	host.serve(
		Voice,
		(_params, _principal, _admitted, self) => {
			const store = self.get(VoiceStore, {});
			const secrets = self.get(Secrets, {});
			return {
				configured: store.configured,
				setKey: async ({ key }, ctx) => {
					if (key === null) {
						await store.write({ sealed: null }, ctx);
						return { kind: "saved" } as const;
					}
					const trimmed = key.trim();
					if (!/^[\x21-\x7e]+$/.test(trimmed))
						return { kind: "failed", why: "That doesn't look like an OpenAI API key." } as const;
					const refused = await checkKey(trimmed);
					if (refused !== undefined) return refused;
					const value = new TextEncoder().encode(trimmed);
					try {
						await store.write({ sealed: JSON.stringify(await secrets.seal({ value }, ctx)) }, ctx);
					} finally {
						value.fill(0);
					}
					return { kind: "saved" } as const;
				},
				connect: async ({ sdp }, ctx) => {
					const sealed = await store.read({}, ctx);
					if (sealed === null)
						return { kind: "failed", why: "Add an OpenAI API key in the Voice pane first." } as const;
					let value: Uint8Array;
					try {
						// Cast: written by `setKey` alone; `unseal` checks it against its schema.
						value = await secrets.unseal({ sealed: JSON.parse(sealed) as Sealed }, ctx);
					} catch {
						return {
							kind: "failed",
							why: "The saved API key can't be opened on this Pi. Add it again in the Voice pane.",
						} as const;
					}
					try {
						return await openCall(new TextDecoder().decode(value), sdp);
					} finally {
						value.fill(0);
					}
				},
			};
		},
		{ admit: admitOwner },
	);
});
