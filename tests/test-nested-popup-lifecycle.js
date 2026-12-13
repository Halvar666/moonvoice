/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const assert = require('assert');
const root = process.argv[2];
const overlay = fs.readFileSync(root + '/chrome/content/overlay.xul', 'utf8');

const panelStart = overlay.indexOf('<panel id="moonvoice-preferences-panel"');
const panelEnd = overlay.indexOf('</panel>', panelStart);
assert(panelStart >= 0 && panelEnd > panelStart, 'preferences panel markup missing');
const panel = overlay.slice(panelStart, panelEnd);

assert(/onpopupshowing="if \(event\.target === this\)[\s\S]*MoonVoicePrefsPanel\.init\(\)/.test(panel),
  'panel init must only run for its own popupshowing event');
assert(/onpopupshown="if \(event\.target === this\)/.test(panel),
  'panel popupshown log must ignore nested popup events');
assert(/onpopuphidden="if \(event\.target === this\)[\s\S]*MoonVoicePrefsPanel\.onPopupHidden\(\)/.test(panel),
  'panel rollback must only run when the settings panel itself closes');

assert(/<menupopup onpopupshowing="MoonVoicePrefsPanel\.populateLanguages\(\);"/.test(panel),
  'language popup lazy loading must remain enabled');
assert(/<menupopup onpopupshowing="MoonVoicePrefsPanel\.populateVoicesForCurrentLanguage\(\);"/.test(panel),
  'voice popup lazy loading must remain enabled');

console.log('Nested popup lifecycle isolation test: OK');
