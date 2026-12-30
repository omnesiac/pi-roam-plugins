import { arr, method, nul, num, obj, Server, str, union } from "@earendil-works/pi-roam/v1";
import { subscriptionUsagePlugin } from "./plugin.ts";

export const UsageApp = subscriptionUsagePlugin.app("app");

const Window = obj({ label: str(), used: num(), resetsAt: union([num(), nul()]) });
const Reading = obj({ observedAt: union([num(), nul()]), windows: arr(Window), note: union([str(), nul()]) });

export const Usage = subscriptionUsagePlugin.remote("usage", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { read: method(obj({}), obj({ codex: Reading, claude: Reading })) },
});
