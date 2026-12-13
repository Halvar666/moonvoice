# Privacy notes

MoonVoice does not provide its own speech-synthesis server.

When the Edge TTS engine is used, MoonVoice sends the text selected by the user or extracted from the current page to:

`https://tts.webextools.com/tts`

The request also includes the selected voice identifier and speech parameters. The service returns synthesized audio. The service is operated independently of the MoonVoice project. Its operator, privacy practices, retention policy, request limits and long-term availability have not been independently verified by the project author.

Do not send passwords, private messages, confidential business information, personal records or other sensitive content through Edge TTS.

If an Edge TTS request fails, MoonVoice can attempt to continue with the browser's Web Speech API, if supported and usable in the current Pale Moon/OS environment. That fallback is separate from the external Edge TTS request path.
