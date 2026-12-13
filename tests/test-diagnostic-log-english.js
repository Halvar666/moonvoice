/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const assert = require('assert');
const root = process.argv[2];

const core = fs.readFileSync(root + '/chrome/content/moonvoice.js', 'utf8');
const prefs = fs.readFileSync(root + '/chrome/content/popup-preferences.js', 'utf8');

function collectLogCalls(source) {
  const calls = [];
  const pattern = /(?:this|self|MoonVoice)\._log\(([\s\S]*?)\);/g;
  let match;
  while ((match = pattern.exec(source)) !== null) calls.push(match[1]);
  return calls.join('\n');
}

const logSource = collectLogCalls(core) + '\n' + collectLogCalls(prefs);
const czechLogFragments = [
  'znaků', 'bloků', 'pokus ', 'prvků', 'odstraněno',
  'skryté', 'jazyk stránky', 'přehrávání', 'pokračování',
  'celkem ', 'první zvuk', 'nečekaný', 'zrušen',
  'odmítnuto', 'při bloku'
];

for (const fragment of czechLogFragments) {
  assert(!logSource.includes(fragment),
    'Diagnostic log strings must be English; found: ' + fragment);
}

assert(core.includes('"EXTRACT | " + text.length + " characters | page language="'));
assert(core.includes('"QUEUE START | source=" + source + " | " + text.length + " characters'));
assert(core.includes('"REQUEST | chunk "'));
assert(core.includes('"COMPLETE | " + this._completedChunks + " chunks | total "'));
assert(core.includes('"PAUSE | playback paused; prefetch continues"'));
assert(core.includes('"RESUME | playback resumed"'));

const diagnosticMessages = Array.from(
  core.matchAll(/diagnosticMessage\s*=\s*"([^"]+)"/g),
  match => match[1]
);
assert.strictEqual(diagnosticMessages.length, 4,
  'Page extraction errors should provide English diagnostic messages');
for (const message of diagnosticMessages) {
  assert(!/[^\x00-\x7F]/.test(message),
    'Diagnostic error messages must be English ASCII text');
}
assert(core.includes('e && e.diagnosticMessage ? e.diagnosticMessage : e.message'),
  'Extraction errors should log their English diagnostic message');

console.log('Diagnostic log English-only test: OK');
