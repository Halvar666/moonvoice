/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const assert = require('assert');
const root = process.argv[2];
const overlay = fs.readFileSync(root + '/chrome/content/overlay.xul', 'utf8');
const core = fs.readFileSync(root + '/chrome/content/moonvoice.js', 'utf8');

assert(/<panel\s+id="moonvoice-preferences-panel"[\s\S]*?width="360"/.test(overlay));
assert(overlay.includes('style="width: 310px; white-space: pre-wrap;"'));
assert(overlay.includes('width: 320px; white-space: pre-wrap;'));
assert(!overlay.includes('width: 360px; white-space: pre-wrap;'));
assert(core.includes('rect.left + 380 > window.innerWidth - 12'));
assert(core.includes('window.outerWidth - 380'));
console.log('Compact popup layout and placement test: OK');
