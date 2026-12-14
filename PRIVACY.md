# Privacy notes

MoonVoice does not operate a speech-synthesis server and does not route text through a third-party TTS proxy.

When direct Edge TTS is used, MoonVoice sends the text selected by the user or extracted from the current page directly over a secure WebSocket connection to:

`wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1`

The request includes the selected Edge Neural voice, rate, pitch and volume settings, plus the protocol metadata required by the Edge Read Aloud-compatible service. A compatible Edge User-Agent value is applied only to this WebSocket request; MoonVoice does not change Pale Moon's global User-Agent. No page text is sent to a MoonVoice-operated server or an intermediate TTS proxy.

This is an unofficial integration with an undocumented Microsoft Edge service endpoint, not an official Microsoft developer API. Microsoft receives the submitted text to generate audio. MoonVoice has not independently verified Microsoft's retention or processing practices for this particular endpoint. Review Microsoft's applicable privacy terms before using the feature.

Do not send passwords, private messages, confidential business information, personal records or other sensitive content through direct Edge TTS.

Successfully synthesized MP3 chunks and their exact synthesis keys (including the text, voice and speech settings) may be retained temporarily in a bounded in-memory LRU cache (maximum 16 MiB / 96 entries) so repeated text with the same voice and settings can be reused without another request. Neither the cached audio nor its synthesis key is written to disk; both are cleared when the browser process exits.

If direct Edge TTS remains unavailable after retries and rate-limit cooldowns, MoonVoice can attempt to continue with the browser's Web Speech API, if supported and usable in the current Pale Moon/OS environment. That fallback is separate from the direct WebSocket request path.
