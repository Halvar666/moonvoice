# MoonVoice 1.0.0b3a2 – adaptive Direct Edge TTS stability

This development build improves the stability of direct Microsoft Edge TTS during longer reading sessions.

## Changes

- Pace WebSocket connections with a 17-second minimum interval and a rolling limit of four connection starts per minute. This is a conservative client-side heuristic based on observed HTTP 429 behavior, not a claim about Microsoft's published quota.
- Honor `Retry-After` and `X-MS-Retry-After-Ms` response headers when Microsoft supplies them.
- If a 429 response has no usable retry header, apply a 60-second cooldown with exponential backoff for repeated rate-limit responses.
- Keep the Direct Edge engine active during the cooldown and retry the affected chunk before switching to Web Speech API.
- Add a bounded in-memory LRU cache (16 MiB / 96 entries) for successful MP3 chunks. Repeated text with the same voice and synthesis settings can be reused without a new WebSocket request.
- Audio cache contents remain in memory only and are not written to disk.

## Privacy

Text is sent directly to Microsoft's Edge TTS endpoint. No third-party TTS proxy is used. Successfully synthesized audio may be retained temporarily in a bounded in-memory cache for reuse during the current browser session; it is not persisted to disk. This is an unofficial integration with an undocumented service endpoint, not an official Microsoft developer API. Review `PRIVACY.md` before testing and do not send sensitive content.

## Testing

Automated tests cover direct WebSocket synthesis, request pacing, rate-limit cooldown and recovery, response retry headers, memory-cache reuse, cancellation and regression checks. Live testing in Pale Moon is still required to establish whether the conservative pacing reduces HTTP 429 responses under normal network conditions.

## Release status

Development build for stability testing; not yet a replacement for the public beta release.
