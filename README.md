# MoonVoice

**Multilingual text-to-speech for Pale Moon.**

MoonVoice reads selected text or the readable content of the current page. It uses the MS Edge TTS-compatible service for speech synthesis and can fall back to the browser's Web Speech API when available.

> **Public beta:** 1.0.0b2. This is the second public beta release. Feedback and bug reports are welcome; please include the relevant diagnostic log when reporting reproducible problems.

## Features

- Read selected text or the current page.
- Automatic voice selection based on the page language, or manual selection from the voice catalogue.
- 322 voice entries covering 76 languages.
- English automatic voice selection defaults to `en-US-BrianNeural`.
- Text is split into manageable blocks and synthesized with background prefetch to reduce pauses.
- Temporary Edge TTS request failures are retried up to two additional times with exponential backoff before fallback.
- Pause, resume and stop controls.
- Web Speech API fallback when Edge TTS fails and the browser provides a usable speech synthesis implementation.
- Toolbar menu and page context-menu commands.
- Localized interface: English, Czech, German, French, Spanish and Italian.
- Diagnostic log for troubleshooting.

## Compatibility

The add-on manifest currently targets Pale Moon 32.1.0 through 35.x. It is developed and tested against Pale Moon 35.x. Other versions and operating systems need additional user testing.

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

When Edge TTS is used, the text being read is sent to the external service `https://tts.webextools.com/tts`. This service is not operated by the MoonVoice author. Its operator, privacy practices, retention policy, usage limits and service continuity have not been independently verified. **Do not use Edge TTS for passwords, private messages, confidential documents or other sensitive content.**

If Edge TTS fails, MoonVoice may use the browser's Web Speech API fallback when available. That fallback depends on the voices and speech synthesis support provided by the user's browser and operating system.

## Diagnostics and bug reports

The **Diagnostic log** command opens the current session log. It is useful when reporting a problem with extraction, network requests or playback. Review the log before sharing it and remove any information you do not want to disclose. The log may contain page-language information, voice identifiers, request timing and text lengths; it is not intended to include the full page text.

For a useful bug report, include:

- Pale Moon version and operating system;
- whether the problem occurs with selected text, a full page or both;
- the selected interface language and voice mode (automatic or manual);
- the relevant diagnostic log entries;
- whether the issue is reproducible in a clean browser profile.

## Build and tests

See [BUILDING.md](BUILDING.md) for the reproducible build and regression-test workflow.

## Licensing

MoonVoice's original application code is licensed under **GPL-3.0-only**; see [COPYING](COPYING). The bundled voice catalogue data is separately identified as **MPL-2.0**; see [licenses/MPL-2.0.txt](licenses/MPL-2.0.txt) and [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).
