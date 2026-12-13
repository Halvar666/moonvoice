/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const root = process.argv[2];
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(root + '/chrome/content/voices.js', 'utf8'), sandbox);
const voices = sandbox.MoonVoiceVoices;
assert.strictEqual(voices.length, 322, 'voice catalogue count changed');
const ids = voices.map(v => v.shortName);
assert.strictEqual(new Set(ids).size, ids.length, 'voice IDs must be unique');
assert(ids.includes('en-US-BrianNeural'), 'default English voice Brian is missing');
assert.strictEqual(new Set(voices.map(v => v.language)).size, 76,
  'language catalogue count changed');
console.log('Voice catalogue integrity test: OK');
