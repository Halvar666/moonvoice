# MoonVoice 1.0.0b3a4 – single-session transport experiment

Experimental comparison build for Pale Moon 35.x. Speech text is sent directly to Microsoft's Edge TTS endpoint; no third-party proxy is used.

## Changed

- Limits the Direct Edge transport to one live persistent XPCOM WebSocket session.
- Sends successive `speech.config` + SSML turns sequentially over the same connection, retaining a fresh RequestId for each turn and the same ConnectionId for the session.
- Keeps the existing one-block look-ahead behavior: the next chunk is queued while the current chunk is being synthesized or played, but it waits for the current WebSocket turn to finish before being sent.
- Preserves original chunk order across retries. If an earlier chunk receives HTTP 429, later chunks cannot open another connection while that retry is cooling down.
- Retains the b3a3 retry timings, `Retry-After` / `X-MS-Retry-After-Ms` handling, four-minute session age limit, 30-second idle timeout and Sec-MS-GEC v2 five-minute cache.

## Unchanged

- Direct Microsoft Edge TTS WebSocket transport; no third-party proxy.
- MoonVoice Origin (`chrome://moonvoice`) and per-request User-Agent override.
- 322 voice entries, 76 languages, SSML controls, MP3 assembly, pause/resume/stop, Web Speech API fallback and bounded in-memory MP3 cache.
- Existing playback queue and audio prefetch behavior.

## Test purpose

This is an A/B experiment against b3a3's two-session pool. Compare long Czech reading runs for:

- total WebSocket handshakes and HTTP 429 responses;
- time to first audio;
- inter-chunk playback gaps;
- whether the single connection is periodically replaced at its four-minute age limit;
- recovery when a handshake receives one or more HTTP 429 responses.

Automated tests validate single-session enforcement, sequential SSML turns, FIFO retry ordering, retry escalation, cache reuse, cancellation and session cleanup. Live compatibility and performance still require testing in Pale Moon.
