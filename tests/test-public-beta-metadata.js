/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const assert = require('assert');
const root = process.argv[2];

const manifest = fs.readFileSync(root + '/install.rdf', 'utf8');
const core = fs.readFileSync(root + '/chrome/content/moonvoice.js', 'utf8');
const readme = fs.readFileSync(root + '/README.md', 'utf8');
const changelog = fs.readFileSync(root + '/CHANGELOG.md', 'utf8');
const release = fs.readFileSync(root + '/release-notes-1.0.0b2.md', 'utf8');
const overlay = fs.readFileSync(root + '/chrome/content/overlay.xul', 'utf8');
const privacy = fs.readFileSync(root + '/PRIVACY.md', 'utf8');
const build = fs.readFileSync(root + '/tools/build.py', 'utf8');

assert(manifest.includes('<em:version>1.0.0b2</em:version>'));
assert(core.includes('VERSION: "1.0.0b2"'));
assert(readme.includes('Public beta:** 1.0.0b2'));
assert(changelog.includes('## 1.0.0b2 – Edge TTS retry handling'));
assert(release.includes('# MoonVoice 1.0.0b2 – Edge TTS reliability update'));
assert(release.includes('two additional times'));
assert(release.includes('1 second and 2 seconds'));
assert(!/tts\.webextools\.org/i.test(release),
  'the unofficial service endpoint must not be named in public release notes');
assert(overlay.includes('label="Diagnostic log…"'));
assert(overlay.includes('MoonVoice.openLog()'));
assert(readme.includes('Diagnostic log'));
assert(privacy.includes('https://tts.webextools.com/tts'),
  'the privacy documentation must retain the concrete endpoint disclosure');
assert(build.includes('f"release-notes-{version}.md"'),
  'the build script must package release notes matching the add-on version');

console.log('Public beta release metadata and disclosure test: OK');
