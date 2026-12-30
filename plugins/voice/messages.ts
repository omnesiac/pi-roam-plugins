import { voicePlugin } from "./plugin.ts";

export const messages = voicePlugin.messages({
	en: {
		title: "Voice",
		toggle: "Start or end voice",
		start: "Start voice",
		elsewhere: "Voice is on in another session",
		connecting: "Connecting…",
		listening: "Listening",
		speaking: "Speaking",
		working: "Pi is working",
		muted: "Muted",
		ending: "Ending…",
		mute: "Mute",
		unmute: "Unmute",
		end: "End",
		approve: "Send to Pi",
		discard: "Discard",
		approval: "Heard this. Send it to Pi?",
		needsApproval: "Needs approval",
		dismiss: "Dismiss",
	},
});
