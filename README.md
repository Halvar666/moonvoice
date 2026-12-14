# MoonVoice

**Multilingual text-to-speech for Pale Moon.**

MoonVoice reads selected text or the readable content of the current page. It uses a direct Microsoft Edge Read Aloud-compatible WebSocket connection for speech synthesis and can fall back to the browser's Web Speech API when available.

> **Public beta:** 1.0.0b3. Feedback and bug reports are welcome. Please include the relevant diagnostic log when reporting reproducible problems.

## Features

- Read selected text or the current page.
- Automatic voice selection based on the page language, or manual selection from the voice catalogue.
- 322 voice entries covering 76 languages.
- English automatic voice selection defaults to `en-US-BrianNeural`.
- Text is split into manageable blocks and synthesized with background prefetch to reduce pauses.
- Direct Edge Read Aloud-compatible WebSocket transport; no third-party TTS proxy.
- Reuses one persistent WebSocket session for successive synthesis turns, with new request IDs for each SSML message. Later chunks are queued immediately but synthesized sequentially on that session.
- Recovers from HTTP 429 with a short first retry and progressively longer cooldowns after repeated rejection; server retry headers are honored when available. Existing open sessions remain usable during a handshake cooldown.
- Pause, resume and stop controls.
- Web Speech API fallback when direct Edge TTS fails and the browser provides a usable speech synthesis implementation.
- Toolbar menu and page context-menu commands.
- Localized interface: English, Czech, German, French, Spanish and Italian.
- Diagnostic log for troubleshooting.

## Compatibility

The add-on manifest currently targets Pale Moon 32.1.0 through 35.x. It is developed and tested against Pale Moon 35.x. Other versions and operating systems need additional user testing.

The direct transport uses the XPCOM `nsIWebSocketChannel` interface available in Pale Moon/UXP. The Microsoft Edge Read Aloud protocol is not a documented public API and may change independently of MoonVoice releases.

## Installation

1. Download the MoonVoice XPI release asset.
2. Open the XPI in Pale Moon, or drag it into the browser window.
3. Confirm installation and restart the browser if requested.
4. If the toolbar button is not visible, use **Customize Toolbar** to add MoonVoice.

## Use

- Click the main part of the MoonVoice toolbar button to start reading the current selection, or the page when no text is selected.
- Open the button's arrow menu for **Read page**, **Read selected text**, **Pause/Resume**, **Stop**, **MoonVoice settings** and **Diagnostic log**.
- The page context menu also contains reading, stop and settings commands.
- In settings, choose the interface language and either enable automatic voice selection or select a voice manually.

Settings are opened from the MoonVoice toolbar arrow menu. The separate Add-ons Manager options window from an earlier development stage was a nonfunctional placeholder and has been removed; no working settings have been removed.

The language and voice lists are populated when their menus are opened, rather than when the browser starts.

## Privacy and external service

When direct Edge TTS is used, MoonVoice sends the text being read directly over a secure WebSocket connection to Microsoft's Edge TTS endpoint:

`wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1`

There is no MoonVoice-operated server or third-party TTS proxy in this request path. The request also includes the selected voice, speech parameters and Edge Read Aloud protocol metadata. The Edge-compatible User-Agent override is limited to this WebSocket request; Pale Moon's global User-Agent is not changed.

This is an unofficial integration with an undocumented service endpoint, not an official Microsoft developer API. Microsoft receives the text for synthesis. Review Microsoft's applicable privacy terms before using the feature, and do not send passwords, private messages, confidential documents or other sensitive content.

Successfully synthesized MP3 chunks and their exact synthesis keys (including the text, voice and speech settings) may be retained temporarily in a bounded in-memory LRU cache (maximum 16 MiB / 96 entries) so repeated text with the same voice and settings can be reused without another request. Neither the cached audio nor its synthesis key is written to disk; both are cleared when the browser process exits.

Idle WebSocket sessions are closed after 30 seconds, after four minutes of session age, when reading stops, or when the queue completes. If direct Edge TTS remains unavailable after retries and rate-limit cooldowns, MoonVoice may use the browser's Web Speech API fallback when available. That fallback depends on the voices and speech synthesis support provided by the user's browser and operating system.

## Diagnostics and bug reports

The **Diagnostic log** command opens the current session log. It is useful when reporting a problem with extraction, WebSocket requests or playback. Review the log before sharing it and remove any information you do not want to disclose. The log may contain page-language information, voice identifiers, request timing and text lengths; it is not intended to include the full page text or authentication tokens.

For a useful bug report, include:

- Pale Moon version and operating system;
- whether the problem occurs with selected text, a full page or both;
- the selected interface language and voice mode (automatic or manual);
- the relevant diagnostic log entries;
- whether the issue is reproducible in a clean browser profile.

## Build and tests

See [BUILDING.md](BUILDING.md) for the reproducible build and regression-test workflow.

## Licensing

MoonVoice's application code is licensed under **GPL-3.0-only**; see [COPYING](COPYING). The direct Edge TTS token-generation code is a JavaScript port of the LGPL-3.0-licensed algorithm used by `rany2/edge-tts`; see [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt) and [licenses/LGPL-3.0.txt](licenses/LGPL-3.0.txt). The bundled voice catalogue data is separately identified as **MPL-2.0**; see [licenses/MPL-2.0.txt](licenses/MPL-2.0.txt).
