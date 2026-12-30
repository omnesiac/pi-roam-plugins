// The OpenAI key, sealed with the Pi's vault key (`Secrets.seal`): only ciphertext is stored, and only the server reads it.
import {
	bool,
	eq,
	type FacetHost,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	query,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { voicePlugin } from "./plugin.ts";

export const VoiceStore = voicePlugin.local("store", {
	version: 1,
	params: {},
	members: {
		configured: bool(),
		/** The sealed key as JSON; `null` while none is saved. */
		read: method(obj({}), union([str(), nul()])),
		write: method(obj({ sealed: union([str(), nul()]) })),
	},
});

const Keys = voicePlugin.table("keys", { version: 1, columns: { slot: str(), sealed: str() }, key: ["slot"] });
const SLOT = "openai";

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(VoiceStore, (_params, self) => {
		const keys = self.table(Keys);
		const mine = query(Keys).where((row) => eq(row.slot, SLOT));
		return {
			configured: self.derive([self.query(keys, mine, 1)], ([rows]) => rows.length > 0),
			read: (_args, ctx) => self.tx(async (tx) => (await tx.get(keys, { slot: SLOT }))?.sealed ?? null, ctx),
			write: ({ sealed }, ctx) =>
				self.tx(async (tx) => {
					if (sealed === null) tx.delete(keys, { slot: SLOT });
					else tx.put(keys, { slot: SLOT, sealed });
					return null;
				}, ctx),
		};
	});
}
