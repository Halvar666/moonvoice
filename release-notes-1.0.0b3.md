# MoonVoice 1.0.0b3 – Direct Edge TTS and persistent single-session transport

MoonVoice 1.0.0b3 is a beta release for Pale Moon. This release replaces the previous third-party HTTP TTS proxy with a direct Microsoft Edge TTS WebSocket transport and introduces a persistent single-session design.

## Highlights

- Sends speech text directly to Microsoft's Edge TTS WebSocket endpoint; no MoonVoice server or third-party TTS proxy is involved.
- Uses the Edge Read Aloud-compatible WebSocket handshake, Sec-MS-GEC v2 token generation, `speech.config` and SSML messages, and MP3 audio-frame assembly.
- Reuses one live persistent XPCOM WebSocket session for successive speech turns, retaining the session ConnectionId and creating a fresh RequestId for each turn.
- Keeps one-block look-ahead prefetch and preserves FIFO chunk order while retrying failed requests.
- Recovers from HTTP 429 with a short initial retry and progressively longer cooldowns after repeated rejection; honors `Retry-After` and `X-MS-Retry-After-Ms` when supplied.
- Rotates sessions after the configured maximum age and closes idle or no-longer-needed sessions.
- Includes a bounded in-memory MP3 LRU cache (maximum 16 MiB / 96 entries). Audio and cache keys are not persisted to disk.
- Retains 322 voice entries covering 76 languages and six interface languages.
- Includes page and selection reading, automatic or manual voice selection, pause/resume/stop, diagnostic logging and Web Speech API fallback when available.

## Compatibility

The manifest targets Pale Moon 32.1.0 through 35.x. Development and release testing has focused on Pale Moon 35.x. Other versions and operating systems may require additional testing.

## Privacy

Speech text is sent directly to Microsoft's undocumented Edge TTS endpoint. This is an unofficial integration, not an official Microsoft developer API, and the endpoint may change independently of MoonVoice. Do not send passwords, private messages, confidential documents or other sensitive content. See `PRIVACY.md` for details.

## Feedback and bug reports

Feedback from real-world use is welcome. When reporting a problem, include the Pale Moon version, operating system, whether the issue occurs with selected text or a full page, the selected voice or automatic voice mode, and relevant entries from **Diagnostic log**. Review diagnostic logs before sharing them.
