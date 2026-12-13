/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const assert = require('assert');
const root = process.argv[2];
const overlay = fs.readFileSync(root + '/chrome/content/overlay.xul', 'utf8');
const prefs = fs.readFileSync(root + '/chrome/content/popup-preferences.js', 'utf8');

assert(/src="chrome:\/\/moonvoice\/content\/popup-preferences\.js"/.test(overlay));
assert(/id="moonvoice-preferences-panel"[\s\S]*?type="arrow"/.test(overlay));
for (const id of ['moonvoice-ui-language', 'moonvoice-auto-voice', 'moonvoice-language', 'moonvoice-voice',
                  'moonvoice-pref-status', 'moonvoice-cancel', 'moonvoice-save']) {
  assert(overlay.includes('id="' + id + '"'), 'Missing popup control: ' + id);
}
assert(/MoonVoicePrefsPanel\.init\(\)/.test(overlay));
assert(/populateLanguages\(\)/.test(overlay));
assert(/populateVoicesForCurrentLanguage\(\)/.test(overlay));
assert(/panel\.hidePopup\(\)/.test(prefs));
assert(/setBoolPref\("extensions\.moonvoice\.autoVoice"/.test(prefs));
assert(/setCharPref\("extensions\.moonvoice\.voice"/.test(prefs));
assert(/this\._languagesPopulated/.test(prefs));
assert(/this\._voicesPopulatedLanguage/.test(prefs));
console.log('Functional voice-settings popup structure test: OK');
