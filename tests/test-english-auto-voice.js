/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const root = process.argv[2];

const sandbox = {window: {addEventListener() {}}};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(root + '/chrome/content/voices.js', 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(root + '/chrome/content/moonvoice.js', 'utf8'), sandbox);

const mv = sandbox.MoonVoice;
mv._getBoolPref = () => true;
mv._getStringPref = () => 'cs-CZ-AntoninNeural';

for (const language of ['en-US', 'en-GB', 'en-AU', 'en', 'en-CA']) {
  mv._pageLang = language;
  assert.strictEqual(mv._chooseVoice().shortName, 'en-US-BrianNeural',
    'automatic English voice should be Brian for ' + language);
}

mv._pageLang = 'cs-CZ';
assert.strictEqual(mv._chooseVoice().shortName, 'cs-CZ-AntoninNeural',
  'non-English language selection should remain unchanged');

mv._getBoolPref = () => false;
mv._pageLang = 'en-US';
assert.strictEqual(mv._chooseVoice().shortName, 'cs-CZ-AntoninNeural',
  'manual voice selection should still take precedence');

console.log('English automatic voice selection test: OK');
