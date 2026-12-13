/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const assert = require('assert');
const root = process.argv[2];
const xul = fs.readFileSync(root + '/chrome/content/log.xul', 'utf8');
const css = fs.readFileSync(root + '/chrome/skin/log.css', 'utf8');

assert(xul.includes('chrome://moonvoice/skin/log.css'));
assert(xul.includes('background-color: #ebe9d7'));
assert(css.includes('#moonvoice-log'));
assert(css.includes('background-color: #ebe9d7 !important'));
assert(css.includes('#moonvoice-log .dialog-button-box'));
assert(css.includes('#moonvoice-log-text'));
assert(css.includes('opacity: 1 !important'));

console.log('Diagnostic window opaque background test: OK');
