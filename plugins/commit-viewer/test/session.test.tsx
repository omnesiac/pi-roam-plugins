import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { commitsPlugin } from "../plugin.ts";
import { Commits } from "../web.tsx";
import { folder } from "./fixture.ts";

function Open({ session }: { session: SessionId }) {
	const main = useMainConversation(session);
	return main.kind === "ready" ? <Commits conversation={main.main} session={session} /> : <p>{main.kind}</p>;
}
it("opens the session folder through the real Pi Roam server and machine", async () => {
	const ui = await componentPage({ as: "owner" });
	const items = await ui.things.placesIn(ui.pi);
	const machines = await Promise.all(items.map((item) => ui.things.thing(item.thing)));
	const device = machines.find((row) => row?.kind === ThisDevice.name);
	assert(device);
	const session = await ui.things.makeWorkspace({
		workspace: ui.team,
		kind: SessionWorkspace.name,
		name: "Review",
		input: { location: { kind: "folder", location: { machine: device.thing, folder } } },
		by: { kind: "plugin", plugin: commitsPlugin.name },
	});
	ui.render(
		<div style={{ display: "flex", height: 700, width: 500 }}>
			<Open session={session as SessionId} />
		</div>,
	);
	await ui.screen.findByText("hello from Git", {}, { timeout: 10000 });
	await ui.screen.findByRole("button", { name: "Ask Pi" });
	await ui.user.click(ui.screen.getByRole("button", { name: "Refresh from Git" }));
	await ui.screen.findByText("Already up to date");
});
