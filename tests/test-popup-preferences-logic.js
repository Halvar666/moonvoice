/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const root = process.argv[2];

class FakeElement {
  constructor(id) {
    this.id = id;
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this.attributes = {};
    this.children = [];
    this.popup = null;
    this.parentNode = null;
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) this.children.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  get firstChild() { return this.children.length ? this.children[0] : null; }
  getElementsByTagName(name) { return name === 'menupopup' ? [this.popup] : []; }
  hidePopup() { this.hidden = true; }
}
const elements = {};
for (const id of ['moonvoice-ui-language','moonvoice-auto-voice','moonvoice-language','moonvoice-voice',
                  'moonvoice-pref-status','moonvoice-preferences-panel']) {
  elements[id] = new FakeElement(id);
}
elements['moonvoice-language'].popup = new FakeElement('language-popup');
elements['moonvoice-voice'].popup = new FakeElement('voice-popup');

const values = {
  'extensions.moonvoice.autoVoice': true,
  'extensions.moonvoice.voice': 'cs-CZ-AntoninNeural',
  'extensions.moonvoice.uiLanguage': 'en'
};
const pref = {
  prefHasUserValue: key => Object.prototype.hasOwnProperty.call(values, key),
  getBoolPref: key => values[key],
  getCharPref: key => values[key],
  setBoolPref: (key, value) => { values[key] = value; },
  setCharPref: (key, value) => { values[key] = value; }
};
const errors = [];
const sandbox = {
  Components: {
    classes: {'@mozilla.org/preferences-service;1': {getService: () => pref}},
    interfaces: {nsIPrefBranch: {}}
  },
  document: {
    getElementById: id => elements[id] || null,
    createElement: tag => new FakeElement(tag)
  },
  window: {alert: message => { throw new Error(message); }},
  MoonVoice: {_log: message => errors.push(message)},
  MoonVoiceLocale: {
    active: 'en',
    setLanguage(value) { this.active = value; },
    format(key, values) { return 'Available voices: ' + values[0] + '; languages: ' + values[1] + '.'; },
    get(key) { return key; }
  },
  console
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(root + '/chrome/content/voices.js', 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(root + '/chrome/content/popup-preferences.js', 'utf8'), sandbox);

const prefs = sandbox.MoonVoicePrefsPanel;
prefs.init();
assert.strictEqual(elements['moonvoice-auto-voice'].checked, true);
assert.strictEqual(elements['moonvoice-ui-language'].value, 'en');
assert.strictEqual(sandbox.MoonVoiceLocale.active, 'en');
assert.strictEqual(elements['moonvoice-language'].value, 'Czech');
assert.strictEqual(elements['moonvoice-voice'].value, 'cs-CZ-AntoninNeural');
assert.strictEqual(elements['moonvoice-language'].disabled, true);
assert.strictEqual(elements['moonvoice-voice'].disabled, true);

prefs.populateLanguages();
assert(elements['moonvoice-language'].popup.children.length > 1);
prefs.populateVoicesForCurrentLanguage();
assert(elements['moonvoice-voice'].popup.children.length > 0);

elements['moonvoice-ui-language'].value = 'de';
prefs.onUiLanguageChanged();
assert.strictEqual(sandbox.MoonVoiceLocale.active, 'de');
elements['moonvoice-auto-voice'].checked = false;
prefs.updateDisabled();
assert.strictEqual(elements['moonvoice-language'].disabled, false);
assert.strictEqual(elements['moonvoice-voice'].disabled, false);

elements['moonvoice-language'].value = 'English';
prefs.onLanguageChanged();
assert(elements['moonvoice-voice'].popup.children.length > 0);
elements['moonvoice-voice'].value = 'en-US-AnaNeural';
prefs.onVoiceChanged();
assert.strictEqual(prefs.save(), true);
assert.strictEqual(values['extensions.moonvoice.autoVoice'], false);
assert.strictEqual(values['extensions.moonvoice.voice'], 'en-US-AnaNeural');
assert.strictEqual(values['extensions.moonvoice.uiLanguage'], 'de');

elements['moonvoice-ui-language'].value = 'fr';
prefs.onUiLanguageChanged();
assert.strictEqual(sandbox.MoonVoiceLocale.active, 'fr');

prefs.cancel();
assert.strictEqual(elements['moonvoice-preferences-panel'].hidden, true);
assert.strictEqual(elements['moonvoice-ui-language'].value, 'de');
assert.strictEqual(sandbox.MoonVoiceLocale.active, 'de');
console.log('Popup voice preference logic test: OK');
