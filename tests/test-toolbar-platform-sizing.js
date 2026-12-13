/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const assert = require('assert');
const root = process.argv[2];
const css = fs.readFileSync(root + '/chrome/skin/overlay.css', 'utf8');

assert(css.includes('@media (-moz-windows-default-theme)'));
assert(css.includes('moonvoice-16.png'));
assert(css.includes('moonvoice-24.png'));
assert(!css.includes('@media (-moz-platform: windows)'));
assert(!/\\.toolbarbutton-icon[\\s\\S]*?\\b(?:min-|max-)?(?:width|height)\\s*:/i.test(css));

console.log('Windows default-theme icon asset selection test: OK');
