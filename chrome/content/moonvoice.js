/* SPDX-License-Identifier: GPL-3.0-only */
var MoonVoice = {
  VERSION: "1.0.0b2",
  ENDPOINT: "https://tts.webextools.com/tts",
  MAX_RETRIES: 2,
  RETRY_INITIAL_DELAY_MS: 1000,
  _button: null,
  _contextMenu: null,
  _audio: null,
  _state: "stopped",
  _engine: "edge",
  _running: false,
  _paused: false,
  _runToken: 0,
  _chunks: [],
  _chunkPromises: [],
  _chunkBlobs: [],
  _activeRequests: [],
  _objectURL: null,
  _currentIndex: -1,
  _waitingBlob: null,
  _previousEndedAt: 0,
  _queueStartedAt: 0,
  _currentPlaybackStartedAt: 0,
  _completedChunks: 0,
  _sourceText: "",
  _pageLang: "",
  _voice: null,
  _synth: null,
  _contentWindow: null,
  _fallbackIndex: -1,
  _fallbackWaiting: false,
  _logLines: [],
  _maxLogLines: 600,
  _preferencesWindow: null,
  _sourceBrowser: null,
  _sourceWindow: null,
  _sourcePageHideEventTarget: null,
  _sourcePageHideHandler: null,
  _queueSource: "",
  _tabContainer: null,
  _tabCloseHandler: null,

  init: function() {
    this._button = document.getElementById("moonvoice-toolbar-button");
    this._contextMenu = document.getElementById("contentAreaContextMenu");
    this._audio = document.createElementNS("http://www.w3.org/1999/xhtml", "audio");
    this._audio.setAttribute("preload", "auto");
    this._audio.style.display = "none";
    document.documentElement.appendChild(this._audio);
    if (this._contextMenu) this._contextMenu.addEventListener("popupshowing", this._onContextMenuShowing, false);
    this._registerTabCloseListener();
    this._log("MoonVoice " + this.VERSION + " initialized");
    this._log("User-Agent | " + navigator.userAgent);
    this._log("Endpoint | " + this.ENDPOINT);
    this._log("Voice catalogue | " + (typeof MoonVoiceVoices !== "undefined" ? MoonVoiceVoices.length : 0) + " voices");
    this._log("Engine | Edge TTS; Web Speech API fallback");
    try {
      if (typeof MoonVoiceLocale !== "undefined") MoonVoiceLocale.init();
    } catch (localeError) {
      this._log("WARNING | UI localization initialization failed: " + localeError);
    }
    this._setState(this._state || "stopped");
  },

  shutdown: function() {
    if (this._contextMenu) this._contextMenu.removeEventListener("popupshowing", this._onContextMenuShowing, false);
    this._unregisterTabCloseListener();
    this.stop(false);
    try { if (this._audio && this._audio.parentNode) this._audio.parentNode.removeChild(this._audio); } catch (e) {}
    this._log("SHUTDOWN | playback stopped and audio element removed");
  },

  _registerTabCloseListener: function() {
    try {
      var container = gBrowser && gBrowser.tabContainer;
      if (!container) {
        this._log("WARNING | tab close listener unavailable");
        return;
      }
      this._tabContainer = container;
      var self = this;
      this._tabCloseHandler = function(event) { self._onTabClose(event); };
      container.addEventListener("TabClose", this._tabCloseHandler, false);
      this._log("Lifecycle | TabClose listener registered");
    } catch (e) {
      this._tabContainer = null;
      this._tabCloseHandler = null;
      this._log("WARNING | could not register TabClose listener: " + e);
    }
  },

  _unregisterTabCloseListener: function() {
    try {
      if (this._tabContainer && this._tabCloseHandler) {
        this._tabContainer.removeEventListener("TabClose", this._tabCloseHandler, false);
      }
    } catch (e) {}
    this._tabContainer = null;
    this._tabCloseHandler = null;
  },

  _onTabClose: function(event) {
    if (!this._running || !this._sourceBrowser) return;
    var tab = event && event.target;
    var closedBrowser = null;
    try { closedBrowser = tab && tab.linkedBrowser; } catch (e) {}
    if (!closedBrowser) {
      try {
        if (tab && gBrowser && gBrowser.getBrowserForTab) closedBrowser = gBrowser.getBrowserForTab(tab);
      } catch (e2) {}
    }
    if (closedBrowser && closedBrowser === this._sourceBrowser) {
      this._log("SOURCE TAB CLOSE | active source tab closed; stopping playback");
      this.stop();
    }
  },

  _attachSourceLifecycleListeners: function(browser) {
    this._detachSourceLifecycleListeners();
    this._sourceBrowser = browser || null;
    var sourceWindow = null;
    try { sourceWindow = browser ? browser.contentWindow : null; } catch (e) {}
    this._sourceWindow = sourceWindow;
    this._contentWindow = sourceWindow;
    if (!sourceWindow || !sourceWindow.addEventListener) {
      this._log("WARNING | source page lifecycle listener unavailable");
      return;
    }
    var self = this;
    this._sourcePageHideEventTarget = sourceWindow;
    this._sourcePageHideHandler = function(event) {
      if (self._sourceWindow !== sourceWindow || !self._running) return;
      self._log("SOURCE PAGEHIDE | source=" + (self._queueSource || "unknown") +
        " | persisted=" + !!(event && event.persisted) + " | stopping playback");
      self.stop();
    };
    try {
      sourceWindow.addEventListener("pagehide", this._sourcePageHideHandler, false);
      this._log("Lifecycle | source pagehide listener attached");
    } catch (e2) {
      this._sourcePageHideEventTarget = null;
      this._sourcePageHideHandler = null;
      this._log("WARNING | could not attach source pagehide listener: " + e2);
    }
  },

  _detachSourceLifecycleListeners: function() {
    try {
      if (this._sourcePageHideEventTarget && this._sourcePageHideHandler) {
        this._sourcePageHideEventTarget.removeEventListener("pagehide", this._sourcePageHideHandler, false);
      }
    } catch (e) {}
    this._sourcePageHideEventTarget = null;
    this._sourcePageHideHandler = null;
    this._sourceWindow = null;
    this._sourceBrowser = null;
    this._queueSource = "";
  },

  _prefBranch: function() {
    return Components.classes["@mozilla.org/preferences-service;1"].getService(Components.interfaces.nsIPrefBranch);
  },
  _getIntPref: function(name, fallback) {
    try {
      var prefs = this._prefBranch();
      var key = "extensions.moonvoice." + name;
      return prefs.prefHasUserValue(key) ? prefs.getIntPref(key) : fallback;
    } catch (e) { return fallback; }
  },
  _getBoolPref: function(name, fallback) {
    try {
      var prefs = this._prefBranch();
      var key = "extensions.moonvoice." + name;
      return prefs.prefHasUserValue(key) ? prefs.getBoolPref(key) : fallback;
    } catch (e) { return fallback; }
  },
  _getStringPref: function(name, fallback) {
    try {
      var prefs = this._prefBranch();
      var key = "extensions.moonvoice." + name;
      return prefs.prefHasUserValue(key) ? prefs.getCharPref(key) : fallback;
    } catch (e) { return fallback; }
  },

  _log: function(message) {
    var line = "[" + new Date().toLocaleTimeString() + "] " + message;
    this._logLines.push(line);
    if (this._logLines.length > this._maxLogLines) this._logLines.shift();
    try { Components.utils.reportError("MoonVoice: " + message); } catch (e) {}
  },
  openLog: function() {
    window.openDialog("chrome://moonvoice/content/log.xul", "moonvoice-log", "chrome,dialog,resizable,centerscreen,width=780,height=520", this._logLines.join("\n"));
  },
  openPreferences: function() {
    var self = this;
    this._log("Preferences requested");
    // A toolbar menu item invokes this while its parent popup is closing.
    // Defer opening so the new panel is not dismissed with the old menu.
    window.setTimeout(function() {
      var panel = document.getElementById("moonvoice-preferences-panel");
      var anchor = document.getElementById("moonvoice-toolbar-button");
      var popupset = document.getElementById("mainPopupSet");
      self._log("Preferences lookup | panel=" + !!panel +
        " | mainPopupSet=" + !!popupset + " | anchor=" + !!anchor);
      if (!panel) {
        self._log("ERROR | preferences panel not found in browser document");
        return;
      }
      try {
        if (panel.state === "open" || panel.state === "showing") {
          self._log("Preferences panel already open; hiding it");
          panel.hidePopup();
          return;
        }

        if (anchor && anchor.getBoundingClientRect) {
          var rect = anchor.getBoundingClientRect();
          if (rect && rect.width > 0 && rect.height > 0) {
            // Rendered panel width is approximately 380px including padding.
            // Align its right edge when the toolbar is too close to the viewport edge.
            var position = (rect.left + 380 > window.innerWidth - 12) ?
              "after_end" : "after_start";
            self._log("Opening preferences panel anchored to toolbar | " + position);
            panel.openPopup(anchor, position, 0, 0, false, false);
            self._log("openPopup returned | state=" + panel.state);
            if (panel.state === "open" || panel.state === "showing") return;
          } else {
            self._log("Toolbar anchor has no visible bounds; using screen fallback");
          }
        } else {
          self._log("Toolbar anchor unavailable; using screen fallback");
        }

        panel.openPopupAtScreen(
          window.screenX + Math.max(12, Math.floor((window.outerWidth - 380) / 2)),
          window.screenY + 90,
          false
        );
        self._log("openPopupAtScreen returned | state=" + panel.state);
      } catch (e) {
        self._log("ERROR | preferences popup failed: " + e);
        try {
          panel.openPopupAtScreen(
            window.screenX + Math.max(12, Math.floor((window.outerWidth - 380) / 2)),
            window.screenY + 90,
            false
          );
          self._log("Screen fallback returned | state=" + panel.state);
        } catch (e2) {
          self._log("ERROR | preferences screen fallback failed: " + e2);
        }
      }
    }, 50);
  },

  _getBrowser: function() {
    try { return gBrowser.selectedBrowser; }
    catch (e) { this._log("ERROR | selected browser unavailable: " + e); return null; }
  },
  _getPageLanguage: function(doc, contentWindow) {
    var lang = "";
    try { lang = doc.documentElement.lang || doc.documentElement.getAttribute("xml:lang") || ""; } catch (e) {}
    if (!lang) {
      try {
        var meta = doc.querySelector('meta[http-equiv="content-language"], meta[name="language"]');
        if (meta) lang = meta.getAttribute("content") || "";
      } catch (e2) {}
    }
    if (!lang) {
      try { lang = contentWindow.navigator.language || contentWindow.navigator.userLanguage || ""; } catch (e3) {}
    }
    return String(lang || "en-US").replace(/_/g, "-").split(",")[0].trim();
  },
  _getSelection: function() {
    var browser = this._getBrowser();
    if (!browser) return "";
    try {
      var doc = browser.contentDocument;
      var active = doc.activeElement;
      if (active && typeof active.selectionStart === "number" && typeof active.selectionEnd === "number" && active.selectionEnd > active.selectionStart) {
        return active.value.substring(active.selectionStart, active.selectionEnd).trim();
      }
    } catch (e1) {}
    try {
      var focusedWindow = document.commandDispatcher.focusedWindow;
      if (focusedWindow && focusedWindow !== window && focusedWindow.getSelection) {
        var focusedSelection = focusedWindow.getSelection();
        if (focusedSelection && focusedSelection.toString().trim()) return focusedSelection.toString().trim();
      }
    } catch (e2) {}
    try {
      var selection = browser.contentWindow.getSelection();
      return selection ? selection.toString().trim() : "";
    } catch (e3) {
      this._log("WARNING | selection read failed: " + e3);
    }
    return "";
  },

  _visibleText: function(node) {
    if (!node) return "";
    try { if (typeof node.innerText === "string") return node.innerText; } catch (e) {}
    try { return node.textContent || ""; } catch (e2) { return ""; }
  },

  _pageNodeExclusionReason: function(node, view) {
    if (!node || node.nodeType !== 1) return "";

    var tag = String(node.tagName || "").toLowerCase();
    var excludedTags = " script style noscript svg canvas iframe nav footer aside form button select textarea input dialog menu video audio object embed template sup ";
    if (excludedTags.indexOf(" " + tag + " ") !== -1) return "element";

    var role = "";
    try { role = String(node.getAttribute("role") || "").toLowerCase(); } catch (e1) {}
    var excludedRoles = " navigation banner contentinfo complementary toolbar menu menubar menuitem menuitemcheckbox menuitemradio tablist ";
    if (excludedRoles.indexOf(" " + role + " ") !== -1) return "menu";

    try {
      if (node.hasAttribute("hidden") || node.hasAttribute("inert")) return "hidden";
      if (String(node.getAttribute("aria-hidden") || "").toLowerCase() === "true") return "hidden";
      if (node.hasAttribute("popover")) return "menu";
    } catch (e2) {}

    var id = "";
    var className = "";
    try { id = String(node.getAttribute("id") || ""); } catch (e3) {}
    try { className = String(node.getAttribute("class") || ""); } catch (e4) {}
    var identifiers = id + " " + className;

    // Keep a small safety net for custom navigation widgets. The primary
    // selection mechanism below is structural, not a growing list of names.
    var menuPattern = /(^|[\s_-])(main[-_]?menu|primary[-_]?menu|top[-_]?menu|site[-_]?menu|global[-_]?menu|header[-_]?menu|submenus?|sub[-_]?nav|subnav|dropdown(?:[-_][a-z0-9]+)*|mega[-_]?menu|nav[-_]?menu|navigation|flyout|popover|context[-_]?menu|menu[-_]?items?)([\s_-]|$)/i;
    if (menuPattern.test(identifiers)) return "menu";

    var genericMenuToken = /(^|[\s_-])menu([\s_-]|$)/i.test(identifiers);
    if (genericMenuToken &&
        (tag === "ul" || tag === "ol" || role === "menu" || role === "menubar" ||
         node.hasAttribute("aria-haspopup") || node.hasAttribute("aria-expanded") ||
         node.hasAttribute("data-menu"))) {
      return "menu";
    }

    try {
      var hasPopup = String(node.getAttribute("aria-haspopup") || "").toLowerCase();
      if (hasPopup && hasPopup !== "false") return "menu";
      var toggle = String(node.getAttribute("data-toggle") ||
                          node.getAttribute("data-bs-toggle") || "").toLowerCase();
      if (toggle === "dropdown" || toggle === "popover") return "menu";
      var dataState = String(node.getAttribute("data-state") || "").toLowerCase();
      if (dataState === "closed" &&
          (menuPattern.test(identifiers) || genericMenuToken || role === "menu")) {
        return "hidden";
      }
    } catch (e5) {}

    // Hidden and floating UI is evaluated in the live document. Detached
    // clones do not retain the page's computed visibility state.
    try {
      if (view && view.getComputedStyle) {
        var style = view.getComputedStyle(node, null);
        if (style) {
          var display = String(style.display || "").toLowerCase();
          var visibility = String(style.visibility || "").toLowerCase();
          var opacity = parseFloat(style.opacity);
          var contentVisibility = String(
            style.contentVisibility || (style.getPropertyValue ?
              style.getPropertyValue("content-visibility") : "") || ""
          ).toLowerCase();
          var floatValue = String(style.cssFloat || style.float ||
            (style.getPropertyValue ? style.getPropertyValue("float") : "") || "").toLowerCase();
          var position = String(style.position || "").toLowerCase();
          if (display === "none" || visibility === "hidden" || visibility === "collapse" ||
              (!isNaN(opacity) && opacity === 0) || contentVisibility === "hidden") {
            return "hidden-css";
          }
          if (floatValue === "right" || position === "fixed") return "layout";
        }
      }
    } catch (e6) {}

    return "";
  },

  _pageIsVisible: function(node, view) {
    if (!node || node.nodeType !== 1) return false;
    if (this._pageNodeExclusionReason(node, view)) return false;
    try {
      if (node.getBoundingClientRect) {
        var rect = node.getBoundingClientRect();
        // Ignore elements placed entirely to the left of the page viewport,
        // but retain content below the fold for normal full-page reading.
        if (rect && typeof rect.right === "number" && rect.right <= 0) return false;
      }
    } catch (e) {}
    return true;
  },

  _pageIsHeading: function(node) {
    return !!(node && node.nodeType === 1 && /^h[1-6]$/i.test(String(node.tagName || "")));
  },

  _pageSkipTraversal: function(node, view) {
    if (!node || node.nodeType !== 1) return true;
    var tag = String(node.tagName || "").toLowerCase();
    if (/^h[1-6]$/.test(tag) || tag === "p") return true;
    if (tag === "a") {
      try { if (node.hasAttribute("href")) return true; } catch (e) {}
    }
    return !!this._pageNodeExclusionReason(node, view);
  },

  _pageHasDirectText: function(node) {
    if (!node || !node.childNodes) return false;
    for (var i = 0; i < node.childNodes.length; i++) {
      var child = node.childNodes[i];
      if (child && child.nodeType === 3 && String(child.nodeValue || "").trim().length >= 3) return true;
    }
    return false;
  },

  _pageHasDirectParagraph: function(node, threshold, view) {
    if (!node || !node.childNodes) return false;
    for (var i = 0; i < node.childNodes.length; i++) {
      var child = node.childNodes[i];
      if (!child || child.nodeType !== 1 || String(child.tagName || "").toLowerCase() !== "p") continue;
      if (this._pageIsVisible(child, view) && this._visibleText(child).trim().length >= threshold) return true;
    }
    return false;
  },

  _pageContainsTextBlock: function(node, threshold, view) {
    if (!node || node.nodeType !== 1 || !this._pageIsVisible(node, view)) return false;
    var tag = String(node.tagName || "").toLowerCase();
    if (tag === "dl") return true;
    if (tag === "ul" || tag === "ol") {
      var listItems = node.children || [];
      for (var li = 0; li < listItems.length; li++) {
        if (this._pageHasDirectText(listItems[li]) ||
            this._pageHasDirectParagraph(listItems[li], threshold, view) ||
            this._pageContainsTextBlock(listItems[li], threshold, view)) return true;
      }
      return false;
    }
    if (tag === "tbody") {
      var rows = node.children || [];
      for (var r = 0; r < rows.length; r++) {
        if (this._pageHasDirectText(rows[r]) ||
            this._pageHasDirectParagraph(rows[r], threshold, view) ||
            this._pageContainsTextBlock(rows[r], threshold, view)) return true;
      }
      return false;
    }
    if (this._pageHasDirectText(node) && this._visibleText(node).trim().length >= threshold) return true;
    if (this._pageHasDirectParagraph(node, threshold, view)) return true;
    var children = node.children || [];
    for (var i = 0; i < children.length; i++) {
      if (this._pageSkipTraversal(children[i], view)) continue;
      if (this._pageContainsTextBlock(children[i], threshold, view)) return true;
    }
    return false;
  },

  _findPageTextBlocks: function(root, threshold, view) {
    var self = this;
    var blocks = [];
    function addBlock(node, multi, ownerView) {
      blocks.push({node: node, multi: !!multi, view: ownerView || view});
    }
    function walk(node, ownerView) {
      if (!node || node.nodeType !== 1) return;
      var tag = String(node.tagName || "").toLowerCase();

      // Same-origin frames are separate document roots. Cross-origin frames
      // are intentionally ignored when the browser denies access.
      if (tag === "frame" || tag === "iframe") {
        try {
          if (node.hasAttribute("hidden") ||
              String(node.getAttribute("aria-hidden") || "").toLowerCase() === "true") return;
          if (ownerView && ownerView.getComputedStyle) {
            var frameStyle = ownerView.getComputedStyle(node, null);
            var frameOpacity = parseFloat(frameStyle && frameStyle.opacity);
            if (frameStyle && (String(frameStyle.display || "").toLowerCase() === "none" ||
                String(frameStyle.visibility || "").toLowerCase() === "hidden" ||
                (!isNaN(frameOpacity) && frameOpacity === 0))) return;
          }
          var frameDoc = node.contentDocument;
          if (frameDoc && frameDoc.body) {
            var frameView = node.contentWindow || frameDoc.defaultView || ownerView;
            walk(frameDoc.body, frameView);
          }
        } catch (frameError) {}
        return;
      }
      if (!self._pageIsVisible(node, ownerView)) return;

      if (tag === "dl") {
        addBlock(node, false, ownerView);
        return;
      }
      if (tag === "ul" || tag === "ol") {
        var items = node.children || [];
        var hasPlainItems = false;
        var hasParagraphItems = false;
        var hasNestedContent = false;
        for (var li = 0; li < items.length; li++) {
          if (self._pageHasDirectText(items[li])) hasPlainItems = true;
          else if (self._pageHasDirectParagraph(items[li], threshold, ownerView)) hasParagraphItems = true;
          else if (self._pageContainsTextBlock(items[li], threshold, ownerView)) hasNestedContent = true;
        }
        if (hasPlainItems) addBlock(node, false, ownerView);
        else if (hasParagraphItems || hasNestedContent) addBlock(node, true, ownerView);
        return;
      }
      if (tag === "tbody") {
        var rows = node.children || [];
        var firstRowCells = rows.length && rows[0].children ? rows[0].children.length : 0;
        if (rows.length > 3 || firstRowCells > 3) {
          var containsContent = false;
          for (var r = 0; r < rows.length; r++) {
            if (self._pageContainsTextBlock(rows[r], threshold, ownerView)) { containsContent = true; break; }
          }
          if (containsContent) addBlock(node, true, ownerView);
        } else {
          for (r = 0; r < rows.length; r++) walk(rows[r], ownerView);
        }
        return;
      }

      if (self._pageHasDirectText(node) && self._visibleText(node).trim().length >= threshold) {
        addBlock(node, false, ownerView);
        return;
      }
      if (self._pageHasDirectParagraph(node, threshold, ownerView)) {
        addBlock(node, true, ownerView);
        return;
      }

      var children = node.children || [];
      for (var i = 0; i < children.length; i++) {
        if (!self._pageSkipTraversal(children[i], ownerView)) walk(children[i], ownerView);
      }

      // Open shadow roots are traversed when available. Their contents are
      // collected as independent blocks; closed roots remain inaccessible.
      try {
        if (node.shadowRoot && node.shadowRoot.children) {
          var shadowChildren = node.shadowRoot.children;
          for (i = 0; i < shadowChildren.length; i++) {
            if (!self._pageSkipTraversal(shadowChildren[i], ownerView)) walk(shadowChildren[i], ownerView);
          }
        }
      } catch (shadowError) {}
    }
    walk(root, view);
    return blocks.filter(function(block) {
      return self._pageIsVisible(block.node, block.view);
    });
  },

  _pageTrimOutlierBlocks: function(blocks) {
    if (!blocks || blocks.length < 4) return blocks || [];
    var lengths = blocks.map(function(block) { return this._visibleText(block.node).trim().length; }, this);
    function Distribution() { this.count = 0; this.mean = 0; this.m2 = 0; }
    Distribution.prototype.add = function(value) {
      var delta = value - this.mean;
      this.mean += delta / ++this.count;
      this.m2 += delta * (value - this.mean);
    };
    Distribution.prototype.isOutlier = function(value) {
      if (!this.count) return false;
      return value > this.mean + 2 * Math.sqrt(this.m2 / this.count);
    };

    var head = 0;
    var tail = blocks.length;
    var dist = new Distribution();
    for (var i = 0; i < lengths.length && head === 0; i++) {
      if (i >= 3 && dist.isOutlier(lengths[i])) head = i;
      else dist.add(lengths[i]);
    }
    dist = new Distribution();
    for (i = lengths.length - 1; i >= 0 && tail === blocks.length; i--) {
      if (i < lengths.length - 3 && dist.isOutlier(lengths[i])) tail = i + 1;
      else dist.add(lengths[i]);
    }
    return (head || tail < blocks.length) ? blocks.slice(head, tail) : blocks;
  },

  _pageFirstHeadingOrParagraph: function(root, view) {
    var stack = [];
    var children = root && root.children ? root.children : [];
    for (var i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    while (stack.length) {
      var node = stack.pop();
      if (!node || node.nodeType !== 1 || !this._pageIsVisible(node, view)) continue;
      if (this._pageIsHeading(node) || String(node.tagName || "").toLowerCase() === "p") return node;
      if (this._pageSkipTraversal(node, view)) continue;
      var nested = node.children || [];
      for (i = nested.length - 1; i >= 0; i--) stack.push(nested[i]);
    }
    return null;
  },

  _pageHeadingLevel: function(node) {
    var match = node && /^H([1-6])$/i.exec(String(node.tagName || ""));
    return match ? Number(match[1]) : 100;
  },

  _pagePreviousNode: function(node, skipChildren) {
    if (!node || (node.nodeType === 1 && String(node.tagName || "").toLowerCase() === "body")) return null;
    if (node.nodeType === 1 && !skipChildren && node.lastChild) return node.lastChild;
    if (node.previousSibling) return node.previousSibling;
    if (node.parentNode) return this._pagePreviousNode(node.parentNode, true);
    return null;
  },

  _pageFindHeadingsFor: function(block, previousBlock, view) {
    var result = [];
    var first = this._pageFirstHeadingOrParagraph(block.node, view);
    var currentLevel = this._pageHeadingLevel(first);
    var node = this._pagePreviousNode(block.node, true);
    while (node && node !== previousBlock) {
      var ignore = node.nodeType === 1 && !!this._pageNodeExclusionReason(node, view);
      if (!ignore && node.nodeType === 1 && this._pageIsVisible(node, view)) {
        var level = this._pageHeadingLevel(node);
        if (level < currentLevel) {
          result.push({node: node, multi: false, view: view});
          currentLevel = level;
        }
      }
      node = this._pagePreviousNode(node, ignore);
    }
    result.reverse();
    return result;
  },

  _pageContentChildren: function(block, threshold, view) {
    var result = [];
    var children = block && block.childNodes ? block.childNodes : [];
    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      if (!child || child.nodeType !== 1 || !this._pageIsVisible(child, view)) continue;
      var tag = String(child.tagName || "").toLowerCase();
      if (this._pageIsHeading(child)) {
        if (this._visibleText(child).trim()) result.push(child);
      } else if (tag === "p") {
        if (this._visibleText(child).trim().length >= threshold) result.push(child);
      } else if (this._pageContainsTextBlock(child, threshold, view)) {
        result.push(child);
      }
    }
    return result;
  },

  _pageAddListNumbering: function(root) {
    var self = this;
    function visit(node) {
      if (!node || node.nodeType !== 1) return;
      var tag = String(node.tagName || "").toLowerCase();
      if (tag === "ul" || tag === "ol") {
        var items = node.children || [];
        for (var i = 0; i < items.length; i++) {
          var item = items[i];
          if (!item || String(item.tagName || "").toLowerCase() !== "li") continue;
          var text = self._visibleText(item).trim();
          if (text && !/^[(]?(\d|[a-zA-Z][).])/.test(text)) {
            try {
              var doc = item.ownerDocument || root.ownerDocument;
              var span = doc.createElement("span");
              span.appendChild(doc.createTextNode((i + 1) + ". "));
              item.insertBefore(span, item.firstChild);
            } catch (e) {}
          }
        }
      }
      var children = node.children || [];
      for (var j = 0; j < children.length; j++) visit(children[j]);
    }
    visit(root);
  },

  _pageExtractElementText: function(sourceNode, view, stats) {
    if (!sourceNode || !sourceNode.cloneNode) return "";
    var clone;
    try { clone = sourceNode.cloneNode(true); } catch (e) { return ""; }
    this._removePageNoise(sourceNode, clone, view, stats);
    this._pageAddListNumbering(clone);
    var text = this._visibleText(clone);
    return String(text || "")
      .replace(/\u00a0/g, " ")
      .replace(/(\w)(\s*?\r?\n)/g, "$1.$2")
      .trim();
  },

  _pageExtractBlockTexts: function(block, threshold, stats) {
    var view = block.view;
    var result = [];
    if (block.multi) {
      var children = this._pageContentChildren(block.node, threshold, view);
      var parentTag = String(block.node.tagName || "").toLowerCase();
      for (var i = 0; i < children.length; i++) {
        var text = this._pageExtractElementText(children[i], view, stats);
        if (parentTag === "ul" || parentTag === "ol") {
          var childTag = String(children[i].tagName || "").toLowerCase();
          if (childTag === "li" && text && !/^[(]?(\d|[a-zA-Z][).])/.test(text)) text = (i + 1) + ". " + text;
        }
        if (text) result.push(text);
      }
    } else {
      var whole = this._pageExtractElementText(block.node, view, stats);
      var parts = whole.split(/(?:\s*\r?\n\s*){2,}/);
      for (var j = 0; j < parts.length; j++) if (parts[j].trim()) result.push(parts[j].trim());
    }
    return result;
  },

  _removePageNoise: function(sourceNode, cloneNode, view, stats) {
    if (!sourceNode || !cloneNode) return;
    var sourceChildren = sourceNode.childNodes;
    var cloneChildren = cloneNode.childNodes;

    // Walk the original and clone in parallel. This preserves inline links
    // inside selected paragraphs while removing hidden and interface nodes.
    for (var i = sourceChildren.length - 1; i >= 0; i--) {
      var sourceChild = sourceChildren[i];
      var cloneChild = cloneChildren[i];
      if (!sourceChild || !cloneChild || sourceChild.nodeType !== 1) continue;

      var reason = this._pageNodeExclusionReason(sourceChild, view);
      if (reason) {
        try {
          cloneNode.removeChild(cloneChild);
          stats.removed++;
          if (reason === "menu") stats.menus++;
          else if (reason === "hidden" || reason === "hidden-css") stats.hidden++;
          else stats.elements++;
          if (stats.details && stats.details.length < 8) {
            var detailTag = String(sourceChild.tagName || "element").toLowerCase();
            var detailId = "";
            var detailClass = "";
            try { detailId = sourceChild.getAttribute("id") || ""; } catch (e2) {}
            try { detailClass = sourceChild.getAttribute("class") || ""; } catch (e3) {}
            var detail = detailTag;
            if (detailId) detail += "#" + String(detailId).replace(/\s+/g, " ");
            if (detailClass) detail += "." + String(detailClass).replace(/\s+/g, ".");
            stats.details.push(detail);
          }
        } catch (e) {}
        continue;
      }

      this._removePageNoise(sourceChild, cloneChild, view, stats);
    }
  },

  _newExtractionStats: function() {
    return {removed: 0, menus: 0, hidden: 0, elements: 0, details: []};
  },

  _extractPageText: function() {
    var browser = this._getBrowser();
    if (!browser) {
      var noBrowserError = new Error("Není dostupný aktivní panel.");
      noBrowserError.diagnosticMessage = "No active browser tab is available.";
      throw noBrowserError;
    }
    var doc;
    try { doc = browser.contentDocument; } catch (e) {
      var accessError = new Error("Nelze přistoupit k obsahu stránky: " + e);
      accessError.diagnosticMessage = "Unable to access page content.";
      throw accessError;
    }
    if (!doc || !doc.body) {
      var pageNotReadyError = new Error("Stránka ještě není načtená nebo nemá textový obsah.");
      pageNotReadyError.diagnosticMessage = "The page has not loaded yet or contains no readable content.";
      throw pageNotReadyError;
    }

    var view = null;
    try { view = browser.contentWindow || doc.defaultView; } catch (e0) {}
    var threshold = 50;
    var blocks = this._findPageTextBlocks(doc.body, threshold, view);
    var countChars = 0;
    for (var i = 0; i < blocks.length; i++) countChars += this._visibleText(blocks[i].node).trim().length;

    if (countChars < 1000) {
      threshold = 3;
      blocks = this._findPageTextBlocks(doc.body, threshold, view);
      blocks = this._pageTrimOutlierBlocks(blocks);
    }

    var stats = this._newExtractionStats();
    var output = [];
    var headingCount = 0;
    for (i = 0; i < blocks.length; i++) {
      var previousBlock = i > 0 ? blocks[i - 1].node : null;
      var headings = this._pageFindHeadingsFor(blocks[i], previousBlock, blocks[i].view);
      for (var h = 0; h < headings.length; h++) {
        var headingText = this._pageExtractElementText(headings[h].node, headings[h].view, stats);
        if (headingText) { output.push(headingText); headingCount++; }
      }
      var blockTexts = this._pageExtractBlockTexts(blocks[i], threshold, stats);
      for (var t = 0; t < blockTexts.length; t++) output.push(blockTexts[t]);
    }

    var text = output.join("\n\n")
      .replace(/\u00a0/g, " ")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (!text) {
      var noReadableTextError = new Error("Na stránce nebyl nalezen žádný čitelný text.");
      noReadableTextError.diagnosticMessage = "No readable text was found on the page.";
      throw noReadableTextError;
    }

    this._pageLang = this._getPageLanguage(doc, browser.contentWindow);
    this._log("EXTRACT | " + text.length + " characters | page language=" + this._pageLang +
      " | blocks=" + blocks.length + " | headings=" + headingCount +
      " | threshold=" + threshold + " | root=body");
    this._log("EXTRACT FILTER | removed=" + stats.removed +
      " elements | menus=" + stats.menus + " | hidden=" + stats.hidden +
      " | other=" + stats.elements +
      (stats.details && stats.details.length ? " | elements=" + stats.details.join(", ") : ""));
    return text;
  },

  _chooseVoice: function() {
    var voices = typeof MoonVoiceVoices !== "undefined" ? MoonVoiceVoices : [];
    var auto = this._getBoolPref("autoVoice", true);
    var selected = this._getStringPref("voice", "cs-CZ-AntoninNeural");
    if (!auto) {
      for (var i = 0; i < voices.length; i++) if (voices[i].shortName === selected) return voices[i];
    }
    var lang = String(this._pageLang || "en-US").toLowerCase().replace(/_/g, "-");
    var base = lang.split("-")[0];
    var exact = [];
    var broad = [];
    for (i = 0; i < voices.length; i++) {
      var code = voices[i].shortName.toLowerCase();
      if (code.indexOf(lang + "-") === 0 || code === lang) exact.push(voices[i]);
      else if (code.indexOf(base + "-") === 0) broad.push(voices[i]);
    }
    if (base === "en") {
      for (i = 0; i < voices.length; i++) {
        if (voices[i].shortName === "en-US-BrianNeural") return voices[i];
      }
    }
    if (exact.length) return exact[0];
    if (broad.length) return broad[0];
    for (i = 0; i < voices.length; i++) if (voices[i].shortName === "en-US-BrianNeural") return voices[i];
    return voices.length ? voices[0] : {name: "Brian", country: "United States", language: "English", shortName: "en-US-BrianNeural"};
  },

  readSelection: function() {
    var text = this._getSelection();
    if (!text) {
      window.alert(this._uiString("alert_selection_empty", "Select some text first."));
      return;
    }
    var browser = this._getBrowser();
    try { this._pageLang = this._getPageLanguage(browser.contentDocument, browser.contentWindow); } catch (e) { this._pageLang = "en-US"; }
    this.startQueue(text, "selection");
  },
  readPage: function() {
    try { this.startQueue(this._extractPageText(), "page"); }
    catch (e) { window.alert(this._uiString("alert_extract_error", "MoonVoice: ") + e.message); this._log("EXTRACT ERROR | " + (e && e.diagnosticMessage ? e.diagnosticMessage : e.message)); }
  },
  readSelectionOrPage: function() {
    var text = this._getSelection();
    if (text) {
      var browser = this._getBrowser();
      try { this._pageLang = this._getPageLanguage(browser.contentDocument, browser.contentWindow); } catch (e) { this._pageLang = "en-US"; }
      this.startQueue(text, "selection");
    } else {
      this.readPage();
    }
  },

  _splitSentences: function(text) {
    var result = [];
    var start = 0;
    var i = 0;
    var abbreviations = {
      "dr":1,"prof":1,"ing":1,"mgr":1,"bc":1,"např":1,"tj":1,"atd":1,"apod":1,"č":1,"str":1,"obr":1,"sv":1,"ul":1,"čp":1,"fa":1,"spol":1,
      "mr":1,"mrs":1,"ms":1,"sr":1,"jr":1,"st":1,"e.g":1,"i.e":1,"etc":1,"vs":1,"no":1,"nr":1,
      "bzw":1,"usw":1,"z.b":1,"d.h":1,"mme":1,"mlle":1,"p.ex":1,"sig":1,"sig.ra":1,"dott":1
    };
    while (i < text.length) {
      var ch = text.charAt(i);
      if (ch !== "." && ch !== "!" && ch !== "?") { i++; continue; }
      if (ch === ".") {
        var before = i > 0 ? text.charAt(i - 1) : "";
        var after = i + 1 < text.length ? text.charAt(i + 1) : "";
        if (/\d/.test(before) && /\d/.test(after)) { i++; continue; }
        var prefix = text.slice(start, i).match(/(?:^|\s)([^\s]+)$/);
        var word = prefix ? prefix[1].replace(/[^\p{L}\.]/gu, "").toLowerCase().replace(/\.$/, "") : "";
        if (abbreviations[word]) { i++; continue; }
      }
      var end = i + 1;
      while (end < text.length && /[.!?]/.test(text.charAt(end))) end++;
      while (end < text.length && /[\"'»”’\)\]]/.test(text.charAt(end))) end++;
      if (end === text.length || /\s/.test(text.charAt(end))) {
        while (end < text.length && /\s/.test(text.charAt(end))) end++;
        var sentence = text.slice(start, end);
        if (sentence) result.push(sentence);
        start = end;
        i = end;
      } else i++;
    }
    if (start < text.length) result.push(text.slice(start));
    return result;
  },
  _splitAtWords: function(text, limit) {
    var tokens = text.match(/\S+\s*|\s+/g) || [text];
    var result = [];
    var pending = "";
    function flush() { if (pending) result.push(pending); pending = ""; }
    for (var i = 0; i < tokens.length; i++) {
      var token = tokens[i];
      if (token.length > limit) {
        flush();
        var points = Array.from(token);
        var part = "";
        for (var j = 0; j < points.length; j++) {
          if (part.length + points[j].length > limit) { result.push(part); part = ""; }
          part += points[j];
        }
        if (part) pending = part;
      } else if (pending.length + token.length > limit) { flush(); pending = token; }
      else pending += token;
    }
    flush();
    return result;
  },
  _splitLongSentence: function(sentence, limit) {
    var phrases = sentence.split(/([,;:]\s+|[—–]\s+)/);
    var parts = [];
    for (var i = 0; i < phrases.length; i += 2) {
      var phrase = phrases[i] || "";
      if (i + 1 < phrases.length) phrase += phrases[i + 1] || "";
      if (!phrase) continue;
      if (phrase.length <= limit) parts.push(phrase);
      else parts = parts.concat(this._splitAtWords(phrase, limit));
    }
    var result = [];
    var pending = "";
    for (i = 0; i < parts.length; i++) {
      if (pending.length + parts[i].length > limit) {
        if (pending.trim()) result.push(pending.trim());
        pending = "";
      }
      pending += parts[i];
    }
    if (pending.trim()) result.push(pending.trim());
    return result;
  },
  _splitText: function(input, limit) {
    var normalized = String(input || "").replace(/\r\n?/g, "\n").trim();
    if (!normalized) return [];
    var result = [];
    var pending = "";
    var sentences = this._splitSentences(normalized);
    function flush() { var v = pending.trim(); if (v) result.push(v); pending = ""; }
    for (var i = 0; i < sentences.length; i++) {
      var sentence = sentences[i];
      if (sentence.length <= limit) {
        if (pending.length + sentence.length > limit) flush();
        pending += sentence;
      } else {
        flush();
        result = result.concat(this._splitLongSentence(sentence, limit));
      }
    }
    flush();
    return result;
  },

  startQueue: function(text, source) {
    if (!text || !String(text).replace(/\s/g, "")) return;
    this.stop(false);
    var token = ++this._runToken;
    var limit = this._getIntPref("chunkSize", 300);
    this._chunks = this._splitText(text, limit);
    if (!this._chunks.length) { window.alert(this._uiString("alert_split_error", "MoonVoice: The text could not be split into reading blocks.")); return; }
    this._chunkPromises = [];
    this._chunkBlobs = [];
    this._activeRequests = [];
    this._currentIndex = -1;
    this._waitingBlob = null;
    this._previousEndedAt = 0;
    this._completedChunks = 0;
    this._queueStartedAt = Date.now();
    this._sourceText = text;
    var activeBrowser = null;
    try { activeBrowser = this._getBrowser(); } catch (e) {}
    this._attachSourceLifecycleListeners(activeBrowser);
    this._queueSource = source || "unknown";
    this._running = true;
    this._paused = false;
    this._engine = "edge";
    this._voice = this._chooseVoice();
    this._log("QUEUE START | source=" + source + " | " + text.length + " characters | " + this._chunks.length + " chunks | target=" + limit + " characters");
    this._log("BLOCK SIZES | " + this._chunks.map(function(x) { return x.length; }).join(", "));
    this._log("VOICE | " + this._voice.shortName + " | language=" + this._pageLang + " | rate=" + this._getIntPref("rate",0) + "% | pitch=" + this._getIntPref("pitch",0) + "Hz | volume=" + this._getIntPref("volume",0) + "%");
    this._setState("loading", "Načítám první blok…");
    var self = this;
    this._requestChunk(0, token).then(function(blob) {
      if (token !== self._runToken) return;
      self._startAudio(0, blob, token);
    }).catch(function(err) {
      if (token === self._runToken) self._fallbackFrom(0, err, token);
    });
  },

  _requestChunk: function(index, token) {
    var self = this;
    if (token !== this._runToken) return Promise.reject(new Error("Cancelled"));
    if (this._chunkBlobs[index]) return Promise.resolve(this._chunkBlobs[index]);
    if (this._chunkPromises[index]) return this._chunkPromises[index];

    var text = this._chunks[index];
    var rate = this._getIntPref("rate", 0);
    var pitch = this._getIntPref("pitch", 0);
    var volume = this._getIntPref("volume", 0);
    function signed(value, suffix) { return (value >= 0 ? "+" : "") + value + suffix; }

    var payload = JSON.stringify({
      text: text,
      voice: this._voice.shortName,
      rate: signed(rate, "%"),
      pitch: signed(pitch, "Hz"),
      volume: signed(volume, "%")
    });

    var fetchFunction = null;
    try {
      if (window && typeof window.fetch === "function") fetchFunction = window.fetch;
    } catch (e) {}
    if (!fetchFunction) {
      try { if (typeof fetch === "function") fetchFunction = fetch; } catch (e2) {}
    }

    self._log("REQUEST | chunk " + (index + 1) + "/" + self._chunks.length +
      " | " + text.length + " characters");
    self._log("REQUEST TRANSPORT | " + (fetchFunction ? "Fetch API" : "XMLHttpRequest fallback") +
      " | payload=" + payload.length + " characters");

    this._chunkPromises[index] = new Promise(function(resolve, reject) {
      function decodeErrorBody(buffer) {
        try {
          var bytes = new Uint8Array(buffer);
          if (typeof TextDecoder !== "undefined") {
            return new TextDecoder("utf-8").decode(bytes).replace(/\s+/g, " ").slice(0, 240);
          }
          var value = "";
          for (var i = 0; i < Math.min(bytes.length, 240); i++) {
            value += String.fromCharCode(bytes[i]);
          }
          return value.replace(/\s+/g, " ");
        } catch (e) { return ""; }
      }

      function send(attempt) {
        if (token !== self._runToken) {
          reject(new Error("Cancelled"));
          return;
        }

        var attemptStarted = Date.now();
        var settled = false;
        var timeoutId = null;
        var controller = null;
        var xhr = null;

        var activeHandle = {
          abort: function() {
            try {
              if (timeoutId !== null) window.clearTimeout(timeoutId);
            } catch (e) {}
            try {
              if (controller) controller.abort();
              else if (xhr) xhr.abort();
            } catch (e2) {}
          }
        };
        self._activeRequests[index] = activeHandle;

        function clearTimer() {
          if (timeoutId !== null) {
            try { window.clearTimeout(timeoutId); } catch (e) {}
            timeoutId = null;
          }
        }

        function clearActive() {
          if (self._activeRequests[index] === activeHandle) {
            self._activeRequests[index] = null;
          }
        }

        function fail(err, retryable) {
          if (settled) return;
          settled = true;
          clearTimer();
          clearActive();

          if (token !== self._runToken) {
            reject(new Error("Cancelled"));
            return;
          }

          if (retryable && attempt < self.MAX_RETRIES) {
            var nextAttempt = attempt + 1;
            var retryDelay = self.RETRY_INITIAL_DELAY_MS * Math.pow(2, attempt);
            var retryTimer = null;
            var retryHandle = {
              abort: function() {
                if (retryTimer !== null) {
                  try { window.clearTimeout(retryTimer); } catch (e) {}
                  retryTimer = null;
                }
                if (self._activeRequests[index] === retryHandle) {
                  self._activeRequests[index] = null;
                }
                reject(new Error("Cancelled"));
              }
            };
            self._activeRequests[index] = retryHandle;
            self._log("RETRY | chunk " + (index + 1) +
              " | attempt " + (nextAttempt + 1) + "/" + (self.MAX_RETRIES + 1) +
              " | waiting " + retryDelay + " ms");
            try {
              retryTimer = window.setTimeout(function() {
                retryTimer = null;
                if (self._activeRequests[index] === retryHandle) {
                  self._activeRequests[index] = null;
                }
                if (token !== self._runToken) {
                  reject(new Error("Cancelled"));
                  return;
                }
                send(nextAttempt);
              }, retryDelay);
            } catch (timerError) {
              if (self._activeRequests[index] === retryHandle) {
                self._activeRequests[index] = null;
              }
              reject(err);
            }
          } else {
            reject(err);
          }
        }

        function acceptAudio(buffer, contentType, elapsed) {
          if (settled) return;
          if (token !== self._runToken) {
            settled = true;
            clearTimer();
            clearActive();
            reject(new Error("Cancelled"));
            return;
          }

          var bytes = buffer ? buffer.byteLength : 0;
          self._log("DATA | chunk " + (index + 1) + " | " + bytes +
            " B | attempt " + (attempt + 1) + " | " + elapsed + " ms");

          if (!bytes) {
            fail(new Error("Server returned an empty response for chunk " +
              (index + 1)), false);
            return;
          }

          settled = true;
          clearTimer();
          clearActive();

          if (contentType && contentType.toLowerCase().indexOf("audio/") !== 0) {
            self._log("WARNING | unexpected Content-Type: " + contentType);
          }

          var blob = new Blob([buffer], {type: contentType || "audio/mpeg"});
          self._chunkBlobs[index] = blob;
          resolve(blob);
        }

        function rejectHttp(status, statusText, contentType, buffer, elapsed) {
          self._log("HTTP | chunk " + (index + 1) + " | " +
            status + " " + (statusText || "") + " | attempt " + (attempt + 1));
          var detail = decodeErrorBody(buffer);
          if (detail) self._log("SERVER ERROR | " + detail);
          var message = "HTTP " + status +
            (statusText ? " " + statusText : "") +
            (detail ? " | " + detail : "");
          fail(new Error(message), status === 429 || status >= 500);
        }

        timeoutId = window.setTimeout(function() {
          try {
            if (controller) controller.abort();
            else if (xhr) xhr.abort();
          } catch (e) {}
          fail(new Error("Timeout on chunk " + (index + 1)), true);
        }, 120000);

        if (fetchFunction) {
          try {
            var AbortControllerClass = null;
            try {
              if (typeof window.AbortController === "function") {
                AbortControllerClass = window.AbortController;
              }
            } catch (e3) {}
            if (!AbortControllerClass) {
              try {
                if (typeof AbortController === "function") {
                  AbortControllerClass = AbortController;
                }
              } catch (e4) {}
            }
            if (AbortControllerClass) controller = new AbortControllerClass();

            var requestOptions = {
              method: "POST",
              headers: {"Content-Type": "application/json"},
              body: payload
            };
            if (controller) requestOptions.signal = controller.signal;

            var fetchResult = fetchFunction.call(window, self.ENDPOINT, requestOptions);
            Promise.resolve(fetchResult).then(function(response) {
              if (!response || typeof response.arrayBuffer !== "function") {
                throw new Error("Fetch API returned an invalid response.");
              }
              return response.arrayBuffer().then(function(buffer) {
                if (settled) return;
                var elapsed = Date.now() - attemptStarted;
                var status = response.status || 0;
                var statusText = response.statusText || "";
                var contentType = "";
                try {
                  contentType = response.headers && response.headers.get ?
                    (response.headers.get("Content-Type") || "") : "";
                } catch (e5) {}

                if (status < 200 || status >= 300) {
                  rejectHttp(status, statusText, contentType, buffer, elapsed);
                  return;
                }

                self._log("HTTP | chunk " + (index + 1) + " | " +
                  status + " " + statusText + " | attempt " + (attempt + 1));
                acceptAudio(buffer, contentType, elapsed);
              });
            }).catch(function(err) {
              if (settled) return;
              if (token !== self._runToken) {
                settled = true;
                clearTimer();
                clearActive();
                reject(new Error("Cancelled"));
                return;
              }
              fail(err, true);
            });
          } catch (fetchError) {
            fail(fetchError, true);
          }
          return;
        }

        // Compatibility fallback for older Goanna builds without Fetch API.
        try {
          xhr = new XMLHttpRequest();
          activeHandle.abort = function() {
            try { if (timeoutId !== null) window.clearTimeout(timeoutId); } catch (e) {}
            try { xhr.abort(); } catch (e2) {}
          };
          xhr.open("POST", self.ENDPOINT, true);
          xhr.responseType = "arraybuffer";
          xhr.timeout = 120000;
          xhr.setRequestHeader("Content-Type", "application/json");

          xhr.onload = function() {
            if (settled) return;
            var elapsed = Date.now() - attemptStarted;
            var contentType = "";
            try { contentType = xhr.getResponseHeader("Content-Type") || ""; } catch (e) {}
            var buffer = xhr.response || new ArrayBuffer(0);
            if (xhr.status < 200 || xhr.status >= 300) {
              rejectHttp(xhr.status, xhr.statusText, contentType, buffer, elapsed);
              return;
            }
            self._log("HTTP | chunk " + (index + 1) + " | " +
              xhr.status + " " + xhr.statusText + " | attempt " + (attempt + 1));
            acceptAudio(buffer, contentType, elapsed);
          };
          xhr.onerror = function() {
            fail(new Error("Network or CORS error on chunk " +
              (index + 1)), true);
          };
          xhr.ontimeout = function() {
            fail(new Error("Timeout on chunk " + (index + 1)), true);
          };
          xhr.onabort = function() {
            if (token !== self._runToken) fail(new Error("Cancelled"), false);
            else fail(new Error("Request cancelled"), false);
          };
          xhr.send(payload);
        } catch (xhrError) {
          fail(xhrError, true);
        }
      }

      send(0);
    });

    return this._chunkPromises[index];
  },

  _startAudio: function(index, blob, token) {
    if (token !== this._runToken || !this._running) return;
    if (this._paused) {
      this._waitingBlob = {index: index, blob: blob, token: token};
      this._currentIndex = index;
      this._setState("paused", "Pozastaveno – další blok připraven");
      return;
    }
    this._waitingBlob = null;
    this._currentIndex = index;
    this._revokeObjectURL();
    try {
      this._objectURL = URL.createObjectURL(blob);
      this._audio.src = this._objectURL;
      var self = this;
      this._audio.onplaying = function() {
        if (token !== self._runToken) return;
        self._currentPlaybackStartedAt = Date.now();
        if (index === 0) self._log("PLAY | first audio after " + (self._currentPlaybackStartedAt - self._queueStartedAt) + " ms from queue start");
        else if (self._previousEndedAt) {
          self._log("GAP | between chunks " + index + " and " + (index + 1) + " | " + (self._currentPlaybackStartedAt - self._previousEndedAt) + " ms");
          self._previousEndedAt = 0;
        }
        self._setState("playing", "Přehrává se blok " + (index + 1) + "/" + self._chunks.length);
        self._log("PLAY | chunk " + (index + 1) + "/" + self._chunks.length);
      };
      this._audio.onended = function() {
        if (token !== self._runToken) return;
        var endedAt = Date.now();
        self._completedChunks++;
        self._log("END | chunk " + (index + 1) + "/" + self._chunks.length + " | playback " + (self._currentPlaybackStartedAt ? endedAt - self._currentPlaybackStartedAt : 0) + " ms");
        self._previousEndedAt = endedAt;
        self._chunkBlobs[index] = null;
        self._chunkPromises[index] = null;
        self._revokeObjectURL();
        if (index + 1 >= self._chunks.length) { self._finishQueue(token); return; }
        self._setState("loading", "Připravuji blok " + (index + 2) + "/" + self._chunks.length);
        self._requestChunk(index + 1, token).then(function(nextBlob) {
          if (token === self._runToken) self._startAudio(index + 1, nextBlob, token);
        }).catch(function(err) {
          if (token === self._runToken) self._fallbackFrom(index + 1, err, token);
        });
      };
      this._audio.onerror = function() {
        if (token === self._runToken) self._fallbackFrom(index, new Error("HTML audio error " + (self._audio.error ? self._audio.error.code : "unknown")), token);
      };
      var playResult = this._audio.play();
      if (playResult && typeof playResult.then === "function") {
        playResult.then(function(){}, function(err) {
          if (token === self._runToken) self._fallbackFrom(index, new Error("audio.play() rejected: " + err), token);
        });
      }
      if (index + 1 < this._chunks.length) this._requestChunk(index + 1, token).catch(function(){});
    } catch (e) { this._fallbackFrom(index, e, token); }
  },

  _fallbackFrom: function(index, error, token) {
    if (token !== this._runToken || !this._running) return;
    this._log("EDGE TTS ERROR | " + (error && error.message ? error.message : error));
    if (!this._getBoolPref("fallback", true)) { this._failQueue(error, token); return; }
    var contentWindow = this._contentWindow;
    if (!contentWindow) {
      var browser = this._getBrowser();
      try { contentWindow = browser && browser.contentWindow; } catch (e) {}
    }
    var synth = null;
    var Utterance = null;
    try {
      synth = contentWindow && contentWindow.speechSynthesis;
      Utterance = contentWindow && contentWindow.SpeechSynthesisUtterance;
      if ((!synth || !Utterance) && contentWindow && contentWindow.wrappedJSObject) {
        synth = synth || contentWindow.wrappedJSObject.speechSynthesis;
        Utterance = Utterance || contentWindow.wrappedJSObject.SpeechSynthesisUtterance;
      }
    } catch (e2) {}
    if (!synth || !Utterance) { this._failQueue(new Error("Edge TTS is unavailable and Web Speech API is not available in this tab."), token); return; }

    this._abortRequests(index);
    try { this._audio.pause(); this._audio.removeAttribute("src"); this._audio.load(); } catch (e3) {}
    this._revokeObjectURL();
    this._engine = "webspeech";
    this._synth = synth;
    this._fallbackIndex = index;
    this._log("FALLBACK | Web Speech API | resuming from chunk " + (index + 1));
    try { synth.cancel(); } catch (e4) {}
    if (this._paused) {
      this._fallbackWaiting = true;
      this._setState("paused", "Záložní hlas připraven – pozastaveno");
    } else {
      this._fallbackWaiting = false;
      this._setState("playing", "Záložní systémový hlas");
      this._speakFallbackChunk(token, Utterance);
    }
  },
  _speakFallbackChunk: function(token, Utterance) {
    if (token !== this._runToken || !this._running || this._engine !== "webspeech") return;
    if (this._fallbackIndex >= this._chunks.length) { this._finishQueue(token); return; }
    var contentWindow = this._contentWindow;
    var utterance;
    try {
      utterance = new Utterance(this._chunks[this._fallbackIndex]);
      utterance.lang = this._voice ? this._voice.shortName.split("-").slice(0,2).join("-") : (this._pageLang || "en-US");
      utterance.rate = Math.max(0.5, Math.min(2.0, Math.pow(2, this._getIntPref("rate",0) / 50)));
      utterance.pitch = Math.max(0.5, Math.min(2.0, Math.pow(2, this._getIntPref("pitch",0) / 50)));
      utterance.volume = Math.max(0, Math.min(1, 1 + this._getIntPref("volume",0) / 100));
      var voices = this._synth.getVoices();
      var base = utterance.lang.toLowerCase().split("-")[0];
      for (var i = 0; i < voices.length; i++) {
        if ((voices[i].lang || "").toLowerCase().indexOf(base) === 0) { utterance.voice = voices[i]; break; }
      }
      var self = this;
      var fallbackIndex = this._fallbackIndex;
      utterance.onstart = function() {
        if (token === self._runToken) self._log("FALLBACK PLAY | chunk " + (fallbackIndex + 1) + "/" + self._chunks.length);
      };
      utterance.onend = function() {
        if (token !== self._runToken || !self._running) return;
        self._fallbackIndex++;
        self._completedChunks++;
        self._speakFallbackChunk(token, Utterance);
      };
      utterance.onerror = function(event) {
        if (token === self._runToken) self._failQueue(new Error("Web Speech API: " + (event && event.error ? event.error : "unknown")), token);
      };
      this._synth.speak(utterance);
    } catch (e) { this._failQueue(e, token); }
  },

  _finishQueue: function(token) {
    if (token !== this._runToken) return;
    this._running = false;
    this._paused = false;
    this._waitingBlob = null;
    this._detachSourceLifecycleListeners();
    var total = Date.now() - this._queueStartedAt;
    this._log("COMPLETE | " + this._completedChunks + " chunks | total " + total + " ms | engine=" + this._engine);
    this._cleanupAudio();
    this._chunkBlobs = [];
    this._chunkPromises = [];
    this._activeRequests = [];
    this._chunks = [];
    this._sourceText = "";
    this._currentIndex = -1;
    this._contentWindow = null;
    this._fallbackWaiting = false;
    this._synth = null;
    this._engine = "edge";
    this._fallbackIndex = -1;
    this._setState("stopped", "complete");
  },
  _failQueue: function(error, token) {
    if (token !== this._runToken || !this._running) return;
    this._log("QUEUE ERROR | " + (error && error.message ? error.message : error));
    this._running = false;
    this._paused = false;
    this._detachSourceLifecycleListeners();
    this._abortRequests(-1);
    this._cleanupAudio();
    try { if (this._synth) this._synth.cancel(); } catch (e) {}
    this._synth = null;
    this._contentWindow = null;
    this._fallbackWaiting = false;
    this._chunks = [];
    this._chunkBlobs = [];
    this._chunkPromises = [];
    this._activeRequests = [];
    this._sourceText = "";
    this._currentIndex = -1;
    this._setState("stopped", "Čtení přerušeno chybou");
    window.alert(this._uiString("alert_queue_error", "MoonVoice: Reading could not be completed. See the diagnostic log for details."));
  },
  _abortRequests: function(fromIndex) {
    for (var i = 0; i < this._activeRequests.length; i++) {
      if (this._activeRequests[i] && (fromIndex == null || fromIndex < 0 || i >= fromIndex)) {
        try { this._activeRequests[i].abort(); } catch (e) {}
        this._activeRequests[i] = null;
      }
    }
  },
  _revokeObjectURL: function() {
    if (this._objectURL) {
      try { URL.revokeObjectURL(this._objectURL); } catch (e) {}
      this._objectURL = null;
    }
  },
  _cleanupAudio: function() {
    try { this._audio.pause(); this._audio.removeAttribute("src"); this._audio.load(); } catch (e) {}
    this._revokeObjectURL();
  },
  stop: function(writeLog) {
    this._runToken++;
    this._running = false;
    this._paused = false;
    this._waitingBlob = null;
    this._detachSourceLifecycleListeners();
    this._abortRequests(-1);
    this._cleanupAudio();
    try { if (this._synth) this._synth.cancel(); } catch (e) {}
    this._synth = null;
    this._contentWindow = null;
    this._engine = "edge";
    this._chunks = [];
    this._chunkPromises = [];
    this._chunkBlobs = [];
    this._activeRequests = [];
    this._currentIndex = -1;
    this._fallbackIndex = -1;
    this._fallbackWaiting = false;
    this._contentWindow = null;
    this._sourceText = "";
    if (writeLog !== false) this._log("STOP | reading and active requests stopped");
    this._setState("stopped", "Zastaveno");
  },
  pause: function() {
    if (!this._running || this._paused) return;
    this._paused = true;
    try {
      if (this._engine === "webspeech" && this._synth) this._synth.pause();
      else this._audio.pause();
    } catch (e) {}
    this._setState("paused", "Pozastaveno");
    this._log("PAUSE | playback paused; prefetch continues");
  },
  resume: function() {
    if (!this._running || !this._paused) return;
    this._paused = false;
    this._log("RESUME | playback resumed");
    if (this._waitingBlob) {
      var waiting = this._waitingBlob;
      this._waitingBlob = null;
      this._startAudio(waiting.index, waiting.blob, waiting.token);
    } else if (this._engine === "webspeech" && this._synth) {
      if (this._fallbackWaiting) {
        this._fallbackWaiting = false;
        this._setState("playing", "Záložní systémový hlas");
        var token = this._runToken;
        var Utterance = null;
        try { Utterance = this._contentWindow && this._contentWindow.SpeechSynthesisUtterance; } catch (e) {}
        if (!Utterance && this._contentWindow && this._contentWindow.wrappedJSObject) Utterance = this._contentWindow.wrappedJSObject.SpeechSynthesisUtterance;
        if (Utterance) this._speakFallbackChunk(token, Utterance);
        else this._failQueue(new Error("SpeechSynthesisUtterance is unavailable."), token);
      } else {
        try { this._synth.resume(); } catch (e) {}
        this._setState("playing", "Pokračuje systémový hlas");
      }
    } else {
      try {
        var result = this._audio.play();
        if (result && typeof result.then === "function") result.catch(function(){});
      } catch (e2) {}
      this._setState("playing", "Pokračuje přehrávání");
    }
  },
  togglePause: function() {
    if (!this._running) return;
    if (this._paused) this.resume(); else this.pause();
  },
  onToolbarCommand: function() {
    if (this._running) this.togglePause();
    else this.readSelectionOrPage();
  },
  _uiString: function(key, fallback) {
    try {
      if (typeof MoonVoiceLocale !== "undefined") return MoonVoiceLocale.get(key);
    } catch (e) {}
    return fallback || key;
  },
  _setState: function(state, message) {
    this._state = state;
    if (this._button) {
      var label = "MoonVoice";
      var tip = this._uiString("toolbar_default", "MoonVoice – read the page or selection");
      if (state === "loading") {
        label = "MoonVoice …";
        tip = this._uiString("toolbar_loading", "MoonVoice – loading");
      } else if (state === "playing") {
        label = "MoonVoice ‖";
        tip = this._uiString("toolbar_playing", "MoonVoice – pause reading");
      } else if (state === "paused") {
        label = "MoonVoice ▶";
        tip = this._uiString("toolbar_paused", "MoonVoice – resume reading");
      } else if (state === "stopped" && message === "complete") {
        label = "MoonVoice ✓";
        tip = this._uiString("toolbar_complete", "MoonVoice – reading completed");
      }
      this._button.setAttribute("label", label);
      this._button.setAttribute("tooltiptext", tip);
    }
  },
  _onToolbarMenuShowing: function() {
    var selectionItem = document.getElementById("moonvoice-menu-read-selection");
    var pauseItem = document.getElementById("moonvoice-menu-pause");
    var stopItem = document.getElementById("moonvoice-menu-stop");
    if (selectionItem) selectionItem.disabled = !this._getSelection();
    if (pauseItem) {
      pauseItem.disabled = !this._running;
      pauseItem.setAttribute("label", this._uiString(
        this._paused ? "resume_reading" : "pause_reading",
        this._paused ? "Resume reading" : "Pause reading"
      ));
    }
    if (stopItem) stopItem.disabled = !this._running;
  },
  _onContextMenuShowing: function() {
    var selectionItem = document.getElementById("moonvoice-context-read-selection");
    var stopItem = document.getElementById("moonvoice-context-stop");
    if (selectionItem) selectionItem.disabled = !MoonVoice._getSelection();
    if (stopItem) stopItem.disabled = !MoonVoice._running;
  }
};

window.addEventListener("load", function() { MoonVoice.init(); }, false);
window.addEventListener("unload", function() { MoonVoice.shutdown(); }, false);
