/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const assert = require('assert');
const root = process.argv[2];
const css = fs.readFileSync(root + "/chrome/skin/overlay.css", "utf8");
const overlay = fs.readFileSync(root + "/chrome/content/overlay.xul", "utf8");

assert(css.includes('list-style-image: url("chrome://moonvoice/skin/moonvoice-24.png")'));
assert(css.includes('@media (-moz-windows-default-theme)'));
assert(css.includes('list-style-image: url("chrome://moonvoice/skin/moonvoice-16.png")'));
assert(!/\\.toolbarbutton-icon[\\s\\S]*?\\b(?:min-|max-)?(?:width|height)\\s*:/i.test(css));
assert(!overlay.includes('image="chrome://moonvoice/skin/moonvoice-64.png"'));
assert(overlay.includes('id="moonvoice-toolbar-button"'));

for (const size of [16,24,32,48,64]) {
  const b = fs.readFileSync(root + "/chrome/skin/moonvoice-" + size + ".png");
  assert.strictEqual(b.toString("hex", 0, 8), "89504e470d0a1a0a");
  assert.strictEqual(b.readUInt32BE(16), size);
  assert.strictEqual(b.readUInt32BE(20), size);
}
console.log("Native toolbar icon asset selection test: OK");
