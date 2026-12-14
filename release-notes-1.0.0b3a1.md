# MoonVoice 1.0.0b3a1 – direct Edge TTS WebSocket integration

This development build replaces the former proxy-based transport with a direct Microsoft Edge TTS WebSocket connection.

## Changes

- Connect directly to the Edge Read Aloud-compatible WebSocket endpoint using Pale Moon's XPCOM `nsIWebSocketChannel`.
- Integrate the verified Sec-MS-GEC v2 token, speech.config and SSML request format.
- Assemble returned binary audio frames into MP3 chunks for the existing queue and playback system.
- Preserve background prefetch, pause/resume/stop and Web Speech API fallback.
- Retry transient network and server failures up to two additional times; do not retry HTTP 4xx handshake failures.
- Remove the old third-party HTTP proxy, Fetch API and XMLHttpRequest transport code.
- Update privacy and third-party notices to describe direct endpoint communication.

## Privacy

Text is sent directly to Microsoft's Edge TTS endpoint over WebSocket. No third-party TTS proxy is used. This is an unofficial integration with an undocumented service endpoint, not an official Microsoft developer API. Review `PRIVACY.md` before testing and do not send sensitive content.

## Compatibility and testing

The manifest targets Pale Moon 32.1.0 through 35.x. This development build has passed automated protocol, token, retry, cancellation and regression tests, but still requires live testing in Pale Moon with longer multilingual text and normal queue playback.

## Reporting problems

Please include:

- Pale Moon version and operating system;
- whether the issue occurs with selected text, a full page or both;
- the selected interface language and voice mode;
- relevant entries from **Diagnostic log** (review the log before sharing it);
- whether the issue is reproducible in a clean browser profile.

## Release status

Development build for direct WebSocket integration testing; not yet a replacement for the public beta release.
