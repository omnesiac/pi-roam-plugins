# Voice

Talk with a session's agent: a full duplex voice call from the composer. GPT-Live handles listening, speaking and
interruptions; the session's own agent does the work, so requests and answers are in the chat as usual.

## For people

- **Set up (the Pi's owner only):** press the microphone beside Send. The Voice pane opens; save an OpenAI API key whose
  project has access to `gpt-live-1.2`. A ChatGPT plan doesn't cover it: calls are billed to that project while open.
- **Start:** press the microphone again and allow it in the browser, or run "Start or end voice" from Cmd+K (give it a
  key in Keyboard shortcuts). The page must be on localhost or HTTPS.
- **During a call:** Mute and End are beside Send, or in the title bar while another place shows. What you ask Pi appears
  as your message, marked 🎙️. Small talk stays in the Voice pane's captions, which a reload clears.
- **Risky words** ("delete", "push", "deploy", ...): the request waits under the composer for Send to Pi or Discard.
  This is a word check on what was heard, not a permission system: Pi can still decide to do such things itself.
- **"Stop working"** stops Pi's run. "Stop talking", or talking over it, only quiets the voice.
- **Ending:** a call ends after 5 minutes of silence, 30 while Pi works. Pi's work goes on after a call; a reload drops
  the call.

## What goes where

OpenAI gets the microphone's audio (nothing while muted) and shortened answers of Pi's in the session, also to typed
messages while the call runs. The key is sealed with the Pi's vault key, never sent to a page. `store` is off.

## How it works

`call.ts` holds the page's one WebRTC call; `relay.ts` turns delegations into messages and answers into updates;
`dialog.ts` has the text rules; `web.tsx` draws it and holds the conversation as the person, so their own rights
decide what is sent or stopped; `server.ts` keeps the key and exchanges the connection offer.
