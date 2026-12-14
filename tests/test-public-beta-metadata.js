/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const assert = require('assert');
const root = process.argv[2];

const manifest = fs.readFileSync(root + '/install.rdf', 'utf8');
const core = fs.readFileSync(root + '/chrome/content/moonvoice.js', 'utf8');
const readme = fs.readFileSync(root + '/README.md', 'utf8');
const changelog = fs.readFileSync(root + '/CHANGELOG.md', 'utf8');
const release = fs.readFileSync(root + '/release-notes-1.0.0b3.md', 'utf8');
const overlay = fs.readFileSync(root + '/chrome/content/overlay.xul', 'utf8');
const privacy = fs.readFileSync(root + '/PRIVACY.md', 'utf8');
const notices = fs.readFileSync(root + '/THIRD-PARTY-NOTICES.txt', 'utf8');
const build = fs.readFileSync(root + '/tools/build.py', 'utf8');
const edge = fs.readFileSync(root + '/chrome/content/edge-tts.js', 'utf8');

assert(manifest.includes('<em:version>1.0.0b3</em:version>'));
assert(core.includes('VERSION: "1.0.0b3"'));
assert(readme.includes('Public beta:** 1.0.0b3'));
assert(changelog.includes('## 1.0.0b3 – direct Edge TTS and persistent single-session transport'));
assert(release.includes('# MoonVoice 1.0.0b3 – Direct Edge TTS and persistent single-session transport'));
assert(edge.includes('MAX_SESSIONS: 1'), 'the public build must enforce one live session');
assert(edge.includes('if (this.MAX_SESSIONS === 1)'), 'single-session mode must preserve FIFO retry order');
assert(release.includes('one live persistent XPCOM WebSocket session'));
assert(release.includes('HTTP 429'));
assert(release.includes('322 voice entries covering 76 languages'));
assert(release.includes('third-party TTS proxy'));
assert(release.includes('Do not send passwords'));
assert(!/tts\.webextools\.org/i.test(core + edge + overlay + readme + privacy + notices + release),
  'the former third-party proxy must not be referenced by the current build');
assert(overlay.includes('chrome://moonvoice/content/edge-tts.js'));
assert(overlay.includes('label="Diagnostic log…"'));
assert(overlay.includes('MoonVoice.openLog()'));
assert(readme.includes('Diagnostic log'));
assert(privacy.includes('wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1'));
assert(privacy.includes('does not route text through a third-party TTS proxy'));
assert(notices.includes('rany2/edge-tts'));
assert(notices.includes('LGPL-3.0'));
assert(build.includes('f"release-notes-{version}.md"'),
  'the build script must package release notes matching the add-on version');
assert(build.includes('licenses/LGPL-3.0.txt'));

console.log('Public beta metadata and direct Edge TTS privacy disclosure test: OK');
