# MoonVoice 1.0.0b3a3 – persistent Edge TTS sessions

Development build for Pale Moon 35.x. Speech text is sent directly to Microsoft; no third-party proxy is used.

## Changed

- Reuses up to two persistent Microsoft Edge TTS WebSocket sessions instead of opening and closing a new connection for every text block.
- Each synthesis turn sends a fresh `speech.config` and SSML pair with a new RequestId; the WebSocket session and ConnectionId are retained.
- Keeps successful sessions available for the next prefetched block. Idle sessions close after 30 seconds, after four minutes of age, or when reading is stopped/completed.
- Removes the artificial 17-second connection pacing and rolling four-connections-per-minute limit.
- Uses an Edge-observed HTTP 429 recovery pattern: a quick retry after the first consecutive rejection, followed by a longer cooldown after a second consecutive rejection and progressive backoff thereafter.
- Honors `Retry-After` and `X-MS-Retry-After-Ms` when supplied. Existing open sessions are not blocked by a cooldown for new handshakes.
- Reuses the Sec-MS-GEC v2 token within its five-minute time window.
- Ensures pooled sessions are closed on stop, completion, failure and fallback.

## Retained

- Direct XPCOM WebSocket transport to the Microsoft endpoint; no third-party proxy.
- MoonVoice Origin (`chrome://moonvoice`) and per-request User-Agent override; Pale Moon's global User-Agent is unchanged.
- 322 voice entries, SSML controls, MP3 assembly, one-block prefetch, pause/resume/stop, Web Speech API fallback and the bounded in-memory MP3 cache.

## Test status

Automated regression tests cover persistent session reuse, a maximum of two concurrent sessions, repeated SSML turns on one socket, HTTP 429 retry escalation, `Retry-After`, session expiry, cancellation, cache reuse and the existing UI/playback behavior. A live test in Pale Moon is still required to validate the new persistent-session behavior against Microsoft's service.
