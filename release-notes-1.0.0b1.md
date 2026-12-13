# MoonVoice 1.0.0b1 – first public beta

MoonVoice is a multilingual text-to-speech add-on for Pale Moon. This is the first beta release intended for public testing.

## Features

- Read selected text or the readable content of the current page.
- Automatically select a voice based on the page language, or choose a voice manually.
- 322 voice entries covering 76 languages.
- Six interface languages: English, Czech, German, French, Spanish and Italian.
- Pause, resume and stop playback.
- Background audio prefetch to reduce pauses between speech segments.
- Web Speech API fallback when the primary speech service fails and the browser provides usable speech synthesis.
- Toolbar menu and page context-menu commands.
- Diagnostic log retained for troubleshooting and bug reports.
- Diagnostic log messages are in English, regardless of the selected interface language.

## Compatibility

The add-on manifest targets Pale Moon 32.1.0 through 35.x. Development and release testing has focused on Pale Moon 35.x on Linux and Windows. Other versions and environments may require additional testing.

## Privacy

The primary speech-synthesis engine sends the text being read to an external service. Do not use it for passwords, private messages, confidential documents or other sensitive content. See `PRIVACY.md` in the source package for details about external processing and the available fallback.

## Reporting problems

Please include:

- Pale Moon version and operating system;
- whether the issue occurs with selected text, a full page or both;
- the selected interface language and voice mode;
- relevant entries from **Diagnostic log** (review the log before sharing it);
- whether the issue is reproducible in a clean browser profile.

## Release status

This is a beta release. Please report reproducible problems and compatibility issues. The diagnostic log is intentionally included in this beta to help investigate reports.
