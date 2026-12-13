/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const assert = require('assert');
const root = process.argv[2];
const manifest = fs.readFileSync(root + '/install.rdf', 'utf8');
const overlay = fs.readFileSync(root + '/chrome/content/overlay.xul', 'utf8');

assert(!/<em:optionsURL>/.test(manifest),
  'the obsolete placeholder options window must not be advertised');
assert(!/<em:optionsType>/.test(manifest),
  'no separate Add-ons Manager options window should be declared');
assert(!fs.existsSync(root + '/chrome/content/preferences.xul'));
assert(!fs.existsSync(root + '/chrome/content/preferences.js'));
assert(overlay.includes('id="moonvoice-preferences-panel"'),
  'the working toolbar preferences panel must remain available');
assert(overlay.includes('MoonVoice.openPreferences()'),
  'the toolbar settings command must remain available');
console.log('Clean add-on options metadata test: OK');
