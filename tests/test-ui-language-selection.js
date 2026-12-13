/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const root = process.argv[2];

const items = ["en","cs","de","fr","es","it"].map(code => ({
  code,
  getAttribute(name) { return name === "value" ? this.code : null; }
}));
const popup = {
  getElementsByTagName(name) { return name === "menuitem" ? items : []; }
};
const list = {
  value: "en",
  selectedItem: items[0],
  menupopup: popup,
  getElementsByTagName(name) { return name === "menupopup" ? [popup] : []; }
};
const elements = {"moonvoice-ui-language": list};
const document = {getElementById(id) { return elements[id] || null; }};
const applied = [];
const logs = [];
const sandbox = {
  document,
  MoonVoiceLocale: {setLanguage(language) { applied.push(language); }},
  MoonVoice: {_log(message) { logs.push(message); }}
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(root + "/chrome/content/popup-preferences.js", "utf8"), sandbox);
const prefs = sandbox.MoonVoicePrefsPanel;

for (let i = 0; i < items.length; i++) {
  prefs.onUiLanguageChanged(items[i].code, items[i]);
  assert.strictEqual(prefs._selectedUiLanguage, items[i].code);
  assert.strictEqual(list.selectedItem, items[i]);
  assert.strictEqual(applied[i], items[i].code);
}

prefs._savedUiLanguage = "cs";
prefs._selectedUiLanguage = "fr";
list.selectedItem = items[3];
prefs.onPopupHidden();
assert.strictEqual(prefs._selectedUiLanguage, "cs");
assert.strictEqual(list.selectedItem, items[1]);
assert.strictEqual(applied[applied.length - 1], "cs");

console.log("Direct UI language menuitem selection test: OK");
