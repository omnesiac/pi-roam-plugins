import { type Admission, allow, type Ctx, defineFacet, deny, forbidden, invalid } from "@earendil-works/pi-roam/v1";
import type { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { callerOfPrincipal, givesTo, placedFolder, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { placeReachNow } from "@earendil-works/pi-roam/v1/server/files";
import { History } from "./contract.ts";
import { type Run, readPage, readPatch, runner } from "./git.ts";
import { messages } from "./messages.ts";

const present: Admission<Record<string, never>> = allow({});
const absent = deny("Not in this session", messages.message("denied"));
export default defineFacet((host) => {
	host.serve(
		History,
		({ session }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal),
				things = self.get(Things, {}),
				connections = self.registry(MachineConnections);
			async function query<T>(at: LocationInput, ctx: Ctx, read: (run: Run) => Promise<T>) {
				const access = await placeReachNow(things, { workspace: session, machine: at.machine }, caller, ctx);
				if (access.kind !== "use") throw forbidden("Machine Use required", { message: messages.message("denied") });
				const machine = await reachMachine(things, connections.value, session, at.machine, ctx);
				try {
					if (!machine) throw new Error("The session machine is unavailable.");
					const folder = await placedFolder(machine.env, at.folder, ctx);
					if (!folder.ok) throw new Error("The session folder is unavailable.");
					return await read(runner(machine.env, folder.value, ctx));
				} catch (error) {
					ctx.abortSignal?.throwIfAborted();
					const reason = error instanceof Error ? error.message : "Git failed.";
					throw invalid("args", reason, { message: messages.message("problem", reason) });
				}
			}
			return {
				page: ({ at, offset, known }, ctx) => query(at, ctx, (run) => readPage(run, offset, known)),
				patch: ({ at, hash }, ctx) => query(at, ctx, (run) => readPatch(run, hash)),
			};
		},
		{
			admit: ({ session }, principal, self) => {
				const access = givesTo(self, session, callerOfPrincipal(principal));
				return self.derive([access], ([given]) =>
					principal.kind === "person" && Object.hasOwn(given, session) ? present : absent,
				);
			},
		},
	);
});
