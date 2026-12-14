# Changelog

## 1.0.0b3 – direct Edge TTS and persistent single-session transport

- Replaces the former third-party HTTP TTS proxy with a direct XPCOM WebSocket connection to Microsoft's Edge TTS endpoint.
- Implements the Edge Read Aloud-compatible handshake, Sec-MS-GEC v2 token generation, speech.config and SSML message flow, and MP3 audio-frame assembly.
- Reuses one persistent WebSocket session for sequential synthesis turns, with one-block look-ahead prefetch and FIFO ordering across retries.
- Adds adaptive recovery from HTTP 429 responses, honors server retry headers when supplied, and rotates sessions after the configured maximum age.
- Adds a bounded in-memory MP3 LRU cache; cached audio and synthesis keys are not written to disk.
- Retains 322 voice entries across 76 languages, six interface languages, automatic or manual voice selection, pause/resume/stop, diagnostic logging and Web Speech API fallback.
- Updates privacy and third-party notices to document direct transmission to Microsoft's undocumented Edge TTS endpoint.

## 1.0.0b3a4 – single-session transport experiment

- Adds an experimental transport variant limited to one live persistent XPCOM WebSocket session.
- Serializes all synthesis turns over the same connection while retaining the controller's one-block look-ahead queue, so the next chunk is queued before playback needs it.
- Preserves original chunk order across retries; when the earliest chunk is waiting for an HTTP 429 cooldown, later chunks cannot open a new connection ahead of it.
- Keeps the existing Edge-observed 429 retry schedule, response-header handling, session idle/max-age limits, Sec-MS-GEC v2 cache and MP3 LRU cache unchanged.
- This build is intended to compare handshake count, HTTP 429 frequency, first-audio latency and inter-chunk gaps against b3a3's two-session pool.

## 1.0.0b3a3 – persistent Edge TTS sessions and native retry behavior

- Replaced one-WebSocket-per-chunk transport with a reusable pool of up to two persistent XPCOM WebSocket sessions.
- Sends a fresh `speech.config` and SSML pair for each turn while retaining the session ConnectionId and channel.
- Keeps successful sessions open for reuse; idle sessions close after 30 seconds, at four minutes of age, or when the queue stops/completes.
- Removed the artificial 17-second connection interval and four-connections-per-minute ceiling.
- Matches the retry pattern observed in native Edge 159: approximately 250 ms after the first consecutive HTTP 429, then approximately 22.5 seconds after the second, with progressive backoff thereafter.
- Honors `Retry-After` and `X-MS-Retry-After-Ms` when provided. An already-open session can still serve queued work during a new-connection cooldown.
- Caches the Sec-MS-GEC v2 token per five-minute time window and refreshes it for new sessions.
- Closes pooled sessions on stop, queue completion, queue failure and Web Speech API fallback.
- Retains the bounded in-memory MP3 LRU cache and existing playback/prefetch behavior.


## 1.0.0b3a2 – adaptive Edge TTS request control and memory cache

- Added conservative connection pacing (17-second minimum interval and a rolling four-connections-per-minute ceiling) to reduce repeated HTTP 429 responses.
- Added adaptive cooldown after HTTP 429, honoring `Retry-After` and `X-MS-Retry-After-Ms` when supplied; otherwise uses a 60-second exponential cooldown.
- Keeps the Direct Edge engine active while rate-limited and retries the current chunk before invoking Web Speech API fallback.
- Added a bounded 16 MiB / 96-entry in-memory LRU cache for successfully synthesized MP3 chunks; cache hits do not open a WebSocket connection.
- Cache keys include voice, text, rate, pitch, volume and output format. Audio is not written to disk.
- Added regression coverage for request pacing, rate-limit recovery, response retry headers and memory-cache reuse.

## 1.0.0b3a1 – direct Edge TTS WebSocket integration

- Replaced the external HTTP proxy transport with a direct XPCOM WebSocket connection to the Microsoft Edge TTS endpoint.
- Integrated the verified Edge Read Aloud-compatible handshake, Sec-MS-GEC v2 token generation, speech.config and SSML messages.
- Added binary WebSocket audio-frame assembly into MP3 chunks for the existing playback queue.
- Kept chunk prefetch, pause/resume/stop and Web Speech API fallback.
- Added bounded retries for transient connection and server failures; HTTP 4xx handshake failures are not retried.
- Removed the former proxy, Fetch API and XMLHttpRequest transport implementation.
- Updated privacy disclosure and third-party notices for direct Microsoft endpoint use.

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
