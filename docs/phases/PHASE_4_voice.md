# Phase 4: Voice (speech to text, text to speech, TTS proxy)

**Backend spec to read** (`docs/Constellation_Civic_Backend_Spec_v1_1.md`): lines 205-212 (data protection), 1031-1048 (degraded mode).
**Skills:** none.

Read `progress.md`. The sphere's visuals come in phase 5; here use a simple mic button and text state labels.

## Speech to text
- `SpeechRecognition` / `webkitSpeechRecognition`, `lang` `en-IN`, `hi-IN` or `mr-IN`, interim results. Only the text is sent to the backend.
- A `useSpeechRecognition` hook with typed errors: unsupported, permission denied, no speech, network, aborted, audio capture.
- Ask for the mic only after a tap. Unsupported browser: hide the mic, say so, typing keeps working.
- Restart carefully after unexpected ends, with a limit and no duplicated text (known on Android).
- After about 1.5 s of silence show the transcript with "Send" and "Edit", auto send 3 s later; any touch or key cancels. Never auto send with switch scanning or larger text on.
- Once, before first use: the browser may send your voice to its provider to turn it into text.

## Conversation loop (a state machine)
`idle, listening, review, sending, thinking, speaking, paused, error`
- Stop recognition before any audio plays. Tapping while speaking stops audio and listens.
- Reopen the mic automatically only when the reply `state` is `awaiting_clarification`.
- At `awaiting_confirmation` wait for a button press.
- "Spoken replies" switch and a "Repeat" button.

## Text to speech
`speak(text, language, { sensitive })` with stop and events.
- `VITE_TTS_PROVIDER=dev`: browser `speechSynthesis` only, proxy never called.
- `prod`: Sarvam through the proxy first; on any non 2xx (402, 429, 403, 422, 5xx), network error, 6 s timeout or playback failure, silently say the same text with the browser voice. After 402, 403 or 429 stay on the browser voice for 5 minutes.
- Browser voices: wait for `voiceschanged`; exact `mr-IN`, `hi-IN`, `en-IN`; Marathi falls back to a `hi-IN` voice; English to any `en`; otherwise text only with a note.
- Split long text at `. ? ! ।`.
- Always browser voice for confirmation summaries and sealed complaints. Never send the person's transcript to the proxy.

## TTS proxy: `POST /api/tts` (frontend project, not the backend)
- Body `{ text (1 to 2500), language: "en"|"mr"|"hi" }`, returns mp3.
- Calls `POST https://api.sarvam.ai/text-to-speech` with header `api-subscription-key`, `target_language_code`, model `bulbul:v3`, speaker from env (start with `priya`), mp3 output; decode the base64 audio. Check field names against current Sarvam docs.
- Check the caller: forward the session cookie to the backend `GET /v1/auth/me`, require role citizen. Same origin only, 20 requests per minute per session, daily character cap (shared store or host limiter). Never log text or audio.
- Server only env: `SARVAM_API_KEY` (no `VITE_` prefix), `SARVAM_TTS_MODEL`, `SARVAM_TTS_SPEAKER`, `TTS_DAILY_CHAR_CAP`, `API_INTERNAL_URL`, `APP_ORIGIN`.

## Also
The confirmation card's "Read it to me" button now works.

## Acceptance
- [ ] Voice filing works in en, mr, hi on Android Chrome (state if you could not test on a device)
- [ ] Tests: fallback on 402, 429, 5xx, timeout; dev mode never calls the proxy; unsupported browser
- [ ] The API key is absent from the client bundle
