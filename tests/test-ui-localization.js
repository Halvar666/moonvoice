/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const root = process.argv[2];

const elements = {};
function element(id) {
  if (!elements[id]) {
    elements[id] = {
      attrs: {},
      setAttribute(name, value) { this.attrs[name] = String(value); },
      getAttribute(name) { return this.attrs[name] || null; }
    };
  }
  return elements[id];
}
const document = {getElementById: element};
const prefBranch = {
  prefHasUserValue: key => key === "extensions.moonvoice.uiLanguage",
  getCharPref: key => "en"
};
const Components = {
  classes: {"@mozilla.org/preferences-service;1": {getService: () => prefBranch}},
  interfaces: {nsIPrefBranch: {}}
};
const sandbox = {document, Components};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(root + "/chrome/content/locale.js", "utf8"), sandbox);
const locale = sandbox.MoonVoiceLocale;

const required = [
  "interface_language","voice_output","auto_voice","language","voice","voice_count",
  "lazy_lists","privacy_notice","future_options","cancel","save","read_page",
  "read_selection","pause_reading","resume_reading","stop_reading","settings",
  "diagnostic_log","context_read_selection","context_read_page","context_stop",
  "context_settings","toolbar_default","toolbar_loading","toolbar_playing",
  "toolbar_paused","toolbar_complete","alert_choose_voice","alert_save_error",
  "alert_load_error","alert_selection_empty","alert_extract_error","alert_split_error",
  "alert_queue_error","diagnostic_title","copy_log"
];
for (const lang of ["en","cs","de","fr","es","it"]) {
  for (const key of required) {
    assert(locale._strings[lang][key], lang + " missing " + key);
  }
}
locale.init();
assert.strictEqual(locale._language, "en");
assert.strictEqual(element("moonvoice-pref-title").getAttribute("value"), "Voice output");
locale.setLanguage("cs");
assert.strictEqual(element("moonvoice-pref-title").getAttribute("value"), "Hlasový výstup");
assert.strictEqual(element("moonvoice-pref-lazy").textContent, "Seznamy jazyků a hlasů se načítají při otevření nabídky.");
assert.strictEqual(element("moonvoice-auto-voice-label").textContent, "Automaticky vybrat hlas podle jazyka stránky");
assert.strictEqual(element("moonvoice-menu-read-page").getAttribute("label"), "Přečíst stránku");
locale.setLanguage("de");
assert.strictEqual(element("moonvoice-pref-title").getAttribute("value"), "Sprachausgabe");
assert.strictEqual(element("moonvoice-cancel").getAttribute("label"), "Abbrechen");
locale.setLanguage("fr-CA");
assert.strictEqual(locale._language, "fr");
assert.strictEqual(locale.format("voice_count", [322,76]), "Voix disponibles : 322 ; langues : 76.");
locale.setLanguage("unknown");
assert.strictEqual(locale._language, "en");
console.log("UI locale dictionaries and switching test: OK");

const overlay = fs.readFileSync(root + "/chrome/content/overlay.xul", "utf8");
assert(overlay.includes('id="moonvoice-ui-language"'));
assert(overlay.includes('id="moonvoice-ui-language"') &&
       overlay.includes('flex="1"') && overlay.includes('value="en"'));
assert(overlay.includes('label="English" value="en"'));
assert(overlay.includes("onUiLanguageChanged('cs', this)"));
assert(overlay.includes("onUiLanguageChanged('de', this)"));
assert(overlay.includes("onUiLanguageChanged('fr', this)"));
assert(!/id="moonvoice-ui-language"[^>]*oncommand=/.test(overlay));
assert(!overlay.includes('min-width: 390px'));
assert(overlay.includes('width: 320px; white-space: pre-wrap;'));
assert(overlay.includes('white-space: pre-wrap'));
assert(overlay.includes('style="width: 320px; white-space: pre-wrap; color: Gray;"'));
assert(!/id="moonvoice-pref-lazy"[^>]*value=/.test(overlay));
assert(!/id="moonvoice-pref-privacy"[^>]*value=/.test(overlay));
assert(!/id="moonvoice-pref-next"[^>]*value=/.test(overlay));
console.log("UI selector layout and popup width constraints test: OK");
