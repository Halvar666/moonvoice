# MoonVoice 1.0.0b2 – Edge TTS reliability update

This beta update improves recovery from temporary speech-service failures.

## Changes

- Retry temporary failed synthesis requests up to two additional times (three attempts in total).
- Use exponential backoff with delays of 1 second and 2 seconds.
- Cancel pending retry timers when the user stops reading or the source tab closes.
- Preserve the existing Web Speech API fallback after all retry attempts fail.
- Do not retry successful responses or replay audio that has already been returned.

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

This is a beta update. Please report reproducible problems and compatibility issues.
