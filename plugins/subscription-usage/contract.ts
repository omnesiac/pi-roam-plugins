import { arr, method, nul, num, obj, Server, str, union } from "@earendil-works/pi-roam/v1";
import { subscriptionUsagePlugin } from "./plugin.ts";

export const UsageApp = subscriptionUsagePlugin.app("app");

const Window = obj({ label: str(), used: num(), resetsAt: union([num(), nul()]) });
const Reading = obj({ observedAt: union([num(), nul()]), windows: arr(Window), note: union([str(), nul()]) });

export const Usage = subscriptionUsagePlugin.remote("usage", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		read: method(
			obj({}),
			obj({
				codex: Reading,
				claude: Reading,
				radius: obj({
					observedAt: union([num(), nul()]),
					note: union([str(), nul()]),
					windows: arr(obj({ label: str(), used: num(), limit: num(), resetsAt: union([num(), nul()]) })),
				}),
			}),
		),
	},
});
