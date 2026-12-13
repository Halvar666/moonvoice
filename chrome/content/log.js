/* SPDX-License-Identifier: GPL-3.0-only */
var MoonVoiceLog = {
  init: function() {
    try { if (typeof MoonVoiceLocale !== "undefined") MoonVoiceLocale.init(); } catch (e) {}
    var value = window.arguments && window.arguments.length ? String(window.arguments[0] || "") : "";
    document.getElementById("moonvoice-log-text").value = value;
  },
  copy: function() {
    try {
      var helper = Components.classes["@mozilla.org/widget/clipboardhelper;1"]
        .getService(Components.interfaces.nsIClipboardHelper);
      helper.copyString(document.getElementById("moonvoice-log-text").value);
    } catch (e) { Components.utils.reportError("MoonVoice: clipboard error: " + e); }
  }
};
