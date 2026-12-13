/* SPDX-License-Identifier: GPL-3.0-only */
var MoonVoicePrefsPanel = {
  _voices: [],
  _prefs: null,
  _voicesByLanguage: {},
  _languageCounts: {},
  _languagesPopulated: false,
  _voicesPopulatedLanguage: null,
  _selectedVoice: "cs-CZ-AntoninNeural",
  _selectedLanguage: "Czech",
  _savedUiLanguage: "en",
  _selectedUiLanguage: "en",
  _initialized: false,

  _log: function(message) {
    try {
      if (typeof MoonVoice !== "undefined" && MoonVoice._log) {
        MoonVoice._log("Preferences | " + message);
      }
    } catch (e) {}
  },

  init: function() {
    try {
      this._prefs = Components.classes["@mozilla.org/preferences-service;1"]
        .getService(Components.interfaces.nsIPrefBranch);

      if (!this._initialized) {
        this._voices = typeof MoonVoiceVoices !== "undefined" ? MoonVoiceVoices : [];
        this._buildVoiceIndex();
        this._initialized = true;
      }

      this._savedUiLanguage = this._getString("uiLanguage", "en");
      this._selectedUiLanguage = this._savedUiLanguage;
      this._setUiLanguageSelection(this._selectedUiLanguage);
      if (typeof MoonVoiceLocale !== "undefined") {
        MoonVoiceLocale.setLanguage(this._selectedUiLanguage);
      }

      var auto = this._getBool("autoVoice", true);
      var autoCheckbox = document.getElementById("moonvoice-auto-voice");
      autoCheckbox.checked = auto;
      if (auto) autoCheckbox.setAttribute("checked", "true");
      else autoCheckbox.removeAttribute("checked");

      this._selectedVoice = this._getString("voice", "cs-CZ-AntoninNeural");
      var voice = this._findVoice(this._selectedVoice);
      this._selectedLanguage = voice ? voice.language : "Czech";

      var languageList = document.getElementById("moonvoice-language");
      var voiceList = document.getElementById("moonvoice-voice");
      languageList.value = this._selectedLanguage;
      voiceList.value = this._selectedVoice;

      this.updateDisabled();

      this.refreshStatus();
      this._log("initialized | " + this._voices.length + " voices | auto=" + auto +
        " | language=" + this._selectedLanguage + " | voice=" + this._selectedVoice);
    } catch (e) {
      this._log("ERROR | initialization failed: " + e);
      try {
        document.getElementById("moonvoice-pref-status")
          .setAttribute("value", this._uiString("alert_load_error", "Could not load settings: ") + e);
      } catch (e2) {}
    }
  },

  _uiString: function(key, fallback) {
    try {
      if (typeof MoonVoiceLocale !== "undefined") return MoonVoiceLocale.get(key);
    } catch (e) {}
    return fallback || key;
  },

  refreshStatus: function() {
    try {
      var count = this._voices.length + "";
      var languages = Object.keys(this._languageCounts).length + "";
      var value = typeof MoonVoiceLocale !== "undefined" ?
        MoonVoiceLocale.format("voice_count", [count, languages]) :
        ("Available voices: " + count + "; languages: " + languages + ".");
      var status = document.getElementById("moonvoice-pref-status");
      if (status) status.textContent = value;
    } catch (e) {}
  },

  _setUiLanguageSelection: function(language, selectedItem) {
    var list = document.getElementById("moonvoice-ui-language");
    if (!list) return;

    var popup = list.menupopup;
    if (!popup && list.getElementsByTagName) {
      var popups = list.getElementsByTagName("menupopup");
      popup = popups && popups.length ? popups[0] : null;
    }

    var items = popup && popup.getElementsByTagName ?
      popup.getElementsByTagName("menuitem") : [];
    var match = selectedItem || null;
    if (!match) {
      for (var i = 0; i < items.length; i++) {
        if (items[i].getAttribute("value") === language) {
          match = items[i];
          break;
        }
      }
    }

    try {
      if (match) list.selectedItem = match;
      else list.value = language;
    } catch (e) {
      try { list.value = language; } catch (e2) {}
    }
  },

  onUiLanguageChanged: function(language, selectedItem) {
    var list = document.getElementById("moonvoice-ui-language");
    var selected = language || (selectedItem && selectedItem.getAttribute("value")) ||
      (list && list.value) || "en";

    this._selectedUiLanguage = selected;
    this._setUiLanguageSelection(selected, selectedItem);

    if (typeof MoonVoiceLocale !== "undefined") {
      MoonVoiceLocale.setLanguage(selected);
    }
    this._log("interface language changed | " + selected);
  },

  _buildVoiceIndex: function() {
    this._voicesByLanguage = {};
    this._languageCounts = {};
    for (var i = 0; i < this._voices.length; i++) {
      var voice = this._voices[i];
      var language = voice.language;
      if (!this._voicesByLanguage[language]) this._voicesByLanguage[language] = [];
      this._voicesByLanguage[language].push(voice);
      this._languageCounts[language] = (this._languageCounts[language] || 0) + 1;
    }
  },

  _getString: function(name, fallback) {
    try {
      var key = "extensions.moonvoice." + name;
      return this._prefs.prefHasUserValue(key) ? this._prefs.getCharPref(key) : fallback;
    } catch (e) { return fallback; }
  },

  _getBool: function(name, fallback) {
    try {
      var key = "extensions.moonvoice." + name;
      return this._prefs.prefHasUserValue(key) ? this._prefs.getBoolPref(key) : fallback;
    } catch (e) { return fallback; }
  },

  _findVoice: function(id) {
    for (var i = 0; i < this._voices.length; i++) {
      if (this._voices[i].shortName === id) return this._voices[i];
    }
    return null;
  },

  populateLanguages: function() {
    if (this._languagesPopulated) return;
    var list = document.getElementById("moonvoice-language");
    var popup = list.getElementsByTagName("menupopup")[0];
    while (popup.firstChild) popup.removeChild(popup.firstChild);

    var languages = Object.keys(this._languageCounts).sort();
    for (var i = 0; i < languages.length; i++) {
      var language = languages[i];
      var item = document.createElement("menuitem");
      item.setAttribute("label", language + " (" + this._languageCounts[language] + ")");
      item.setAttribute("value", language);
      popup.appendChild(item);
    }
    list.value = this._selectedLanguage;
    this._languagesPopulated = true;
    this._log("language list populated | " + languages.length + " languages");
  },

  populateVoicesForCurrentLanguage: function() {
    var language = document.getElementById("moonvoice-language").value || this._selectedLanguage;
    this.populateVoices(language, this._selectedVoice);
  },

  populateVoices: function(language, preferred) {
    var list = document.getElementById("moonvoice-voice");
    if (this._voicesPopulatedLanguage === language) {
      if (preferred) list.value = preferred;
      return;
    }

    var popup = list.getElementsByTagName("menupopup")[0];
    while (popup.firstChild) popup.removeChild(popup.firstChild);

    var filtered = (this._voicesByLanguage[language] || []).slice(0);
    filtered.sort(function(a, b) {
      var x = a.country + " " + a.name;
      var y = b.country + " " + b.name;
      return x.toLowerCase() < y.toLowerCase() ? -1 :
        (x.toLowerCase() > y.toLowerCase() ? 1 : 0);
    });

    for (var i = 0; i < filtered.length; i++) {
      var item = document.createElement("menuitem");
      item.setAttribute("label", filtered[i].name + " — " + filtered[i].country +
        " (" + filtered[i].shortName + ")");
      item.setAttribute("value", filtered[i].shortName);
      popup.appendChild(item);
    }

    var found = false;
    for (i = 0; i < filtered.length; i++) {
      if (filtered[i].shortName === preferred) {
        list.value = preferred;
        found = true;
        break;
      }
    }
    if (!found && filtered.length) list.value = filtered[0].shortName;
    else if (!filtered.length) list.value = "";

    this._voicesPopulatedLanguage = language;
    this._log("voice list populated | " + language + " | " + filtered.length + " voices");
  },

  onLanguageChanged: function() {
    this._selectedLanguage = document.getElementById("moonvoice-language").value;
    this._selectedVoice = "";
    this._voicesPopulatedLanguage = null;
    this.populateVoices(this._selectedLanguage, "");
  },

  onVoiceChanged: function() {
    this._selectedVoice =
      document.getElementById("moonvoice-voice").value || this._selectedVoice;
  },

  updateDisabled: function() {
    var disabled = document.getElementById("moonvoice-auto-voice").checked;
    var language = document.getElementById("moonvoice-language");
    var voice = document.getElementById("moonvoice-voice");
    language.disabled = disabled;
    voice.disabled = disabled;
    if (disabled) {
      language.setAttribute("disabled", "true");
      voice.setAttribute("disabled", "true");
    } else {
      language.removeAttribute("disabled");
      voice.removeAttribute("disabled");
    }
  },

  saveAndClose: function() {
    if (!this.save()) return;
    var panel = document.getElementById("moonvoice-preferences-panel");
    this._log("saved | autoVoice=" +
      document.getElementById("moonvoice-auto-voice").checked +
      " | voice=" + (document.getElementById("moonvoice-voice").value || this._selectedVoice));
    if (panel) panel.hidePopup();
  },

  save: function() {
    var auto = document.getElementById("moonvoice-auto-voice").checked;
    var selectedVoice =
      document.getElementById("moonvoice-voice").value || this._selectedVoice;

    if (!auto && !selectedVoice) {
      window.alert(this._uiString("alert_choose_voice", "Select a voice or enable automatic voice selection."));
      return false;
    }

    try {
      this._prefs.setBoolPref("extensions.moonvoice.autoVoice", auto);
      if (selectedVoice) this._prefs.setCharPref("extensions.moonvoice.voice", selectedVoice);
      this._prefs.setCharPref("extensions.moonvoice.uiLanguage", this._selectedUiLanguage || "en");
      this._savedUiLanguage = this._selectedUiLanguage || "en";
      return true;
    } catch (e) {
      window.alert(this._uiString("alert_save_error", "Could not save voice settings. ") + e);
      this._log("ERROR | save failed: " + e);
      return false;
    }
  },

  onPopupHidden: function() {
    if (this._selectedUiLanguage !== this._savedUiLanguage) {
      this._selectedUiLanguage = this._savedUiLanguage || "en";
      this._setUiLanguageSelection(this._selectedUiLanguage);
      if (typeof MoonVoiceLocale !== "undefined") {
        MoonVoiceLocale.setLanguage(this._selectedUiLanguage);
      }
    }
  },

  cancel: function() {
    this._log("cancelled");
    this._selectedUiLanguage = this._savedUiLanguage || "en";
    this._setUiLanguageSelection(this._selectedUiLanguage);
    if (typeof MoonVoiceLocale !== "undefined") {
      MoonVoiceLocale.setLanguage(this._selectedUiLanguage);
    }
    var panel = document.getElementById("moonvoice-preferences-panel");
    if (panel) panel.hidePopup();
  }
};
