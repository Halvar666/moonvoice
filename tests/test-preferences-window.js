/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const assert = require('assert');
const root = process.argv[2];
const overlay = fs.readFileSync(root + '/chrome/content/overlay.xul', 'utf8');
const core = fs.readFileSync(root + '/chrome/content/moonvoice.js', 'utf8');

assert(/<popupset\s+id="mainPopupSet">/.test(overlay));
assert(/<panel\s+id="moonvoice-preferences-panel"/.test(overlay));
assert(/type="arrow"/.test(overlay));
assert(/orient="vertical"/.test(overlay));
assert(/width="360"/.test(overlay));
assert(/panel\.openPopup\(anchor,\s*position,\s*0,\s*0,\s*false,\s*false\)/.test(core));
assert(/panel\.openPopupAtScreen\(/.test(core));
assert(/Preferences requested/.test(core));
assert(/Preferences menu command received/.test(overlay));
assert(/popupshown/.test(overlay));
assert(/event\.target === this/.test(overlay));
const start = core.indexOf('  openPreferences: function() {');
const end = core.indexOf('\n  },', start);
assert(start >= 0 && end > start, 'openPreferences method missing');
const method = core.slice(start, end);
assert(!/openDialog\(/.test(method), 'Preferences should not open as a top-level window');
assert(/moonvoice-preferences-panel/.test(method));
assert(/mainPopupSet/.test(method));
assert(/setTimeout\(function\(\)/.test(method));
console.log('Native arrow-panel architecture test: OK');
