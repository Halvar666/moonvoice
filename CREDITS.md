# Credits and attribution

- **MoonVoice application code:** Halvar666.
- **MoonVoice icon artwork:** source artwork supplied by the project author; the toolbar PNG size variants are derived from that artwork.
- **Voice catalogue:** the bundled voice identifiers, display names, languages and regions in `chrome/content/voices.js` were derived from the user-provided *MS Edge TTS Text to Speech* extension, version 1.4.0. That catalogue data is separately marked MPL-2.0. See `THIRD-PARTY-NOTICES.txt` and `licenses/MPL-2.0.txt`.
- **Sec-MS-GEC v2 token algorithm:** the JavaScript implementation in `chrome/content/edge-tts.js` is a port of the verified algorithm used by [`rany2/edge-tts`](https://github.com/rany2/edge-tts). The upstream project is licensed under LGPL-3.0; see `THIRD-PARTY-NOTICES.txt` and `licenses/LGPL-3.0.txt`.
- **Protocol reference:** the Edge Read Aloud-compatible WebSocket message flow was verified using the standalone MoonVoice XPCOM WebSocket Probe 0.2.1.
- **Architecture reference:** Read Aloud 1.86.1 was studied as a reference for article extraction, text chunking and playback prefetch. No Read Aloud source file is included in MoonVoice.
