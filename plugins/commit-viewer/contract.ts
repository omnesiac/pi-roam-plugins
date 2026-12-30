import { arr, bool, int, method, obj, opt, Server, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { commitsPlugin } from "./plugin.ts";

const Commit = obj({ hash: str(), author: str(), date: str(), message: str(), paths: str() });
export type Commit = Static<typeof Commit>;
const Page = obj({ root: str(), branch: str(), head: str(), unchanged: bool(), more: bool(), commits: arr(Commit) });
export type Page = Static<typeof Page>;
const Patch = obj({ text: str(), cut: bool() });
export type Patch = Static<typeof Patch>;
export const History = commitsPlugin.remote("history", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		page: method(
			obj({ at: LocationInput, offset: int({ min: 0, max: 10000000 }), known: opt(str({ max: 64 })) }),
			Page,
		),
		patch: method(obj({ at: LocationInput, hash: str({ min: 40, max: 64 }) }), Patch),
	},
});
