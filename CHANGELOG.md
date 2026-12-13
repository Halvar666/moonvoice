# Changelog

## 1.0.0b2 – Edge TTS retry handling

- Improved resilience to temporary speech-service failures with up to two additional retries per text chunk.
- Added exponential retry delays of 1 and 2 seconds before falling back to the Web Speech API.
- Retry timers are cancelled when reading is stopped, preventing delayed requests after cancellation.
- Successful audio chunks are never requested again; retries apply only to failed requests that returned no audio.
- Updated release metadata to 1.0.0b2.

## 1.0.0b1 – first public beta

- First public beta release of MoonVoice for Pale Moon, based on the verified 0.1.0a38 clean build.
- Includes reading of selected text and readable page content, with automatic or manual voice selection.
- Bundles 322 voice entries covering 76 languages.
- Provides six interface languages: English, Czech, German, French, Spanish and Italian.
- Includes pause, resume and stop controls, background audio prefetch, and Web Speech API fallback when available.
- Retains the diagnostic log for troubleshooting and user bug reports.
- Standardizes diagnostic log messages in English, regardless of the selected interface language.
- No intentional changes to runtime behavior from the tested 0.1.0a38 build.


## 0.1.0a38 – clean build

- Rebuilt the source tree and XPI from an explicit runtime file list.
- Added a reproducible build script and automated package verification.
- Removed the obsolete placeholder preferences window and its unused script. The Add-ons Manager no longer advertises that incomplete window; settings remain available from the MoonVoice toolbar menu.
- Removed obsolete localization mappings and strings belonging only to the retired preferences window.
- Added SPDX license identifiers to project source files and the separately licensed voice catalogue.
- Added project documentation for installation, use, privacy, credits and building.
- No changes to the verified reading, extraction, TTS transport, playback, fallback or toolbar behavior.

## 0.1.0a37

- Reduced the settings popup width and adjusted its positioning for Windows.
- Changed automatic English voice selection to `en-US-BrianNeural`.

## Earlier alpha builds

Earlier alpha builds introduced the toolbar and context-menu controls, structural page-text extraction, selected-text reading, Edge TTS synthesis, chunking and prefetch, pause/resume/stop, Web Speech API fallback, diagnostic logging, six interface languages and theme-aware toolbar icon sizing.
