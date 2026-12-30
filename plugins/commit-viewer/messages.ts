import { commitsPlugin } from "./plugin.ts";
export const messages = commitsPlugin.messages({
	en: {
		title: "Commits",
		denied: "You need access to this session and Use on its machine.",
		problem: (reason: string) => `Commit viewer: ${reason}`,
	},
	de: {
		title: "Commits",
		denied: "Zugriff auf die Sitzung und Nutzung der Maschine erforderlich.",
		problem: (reason: string) => `Commits: ${reason}`,
	},
});
