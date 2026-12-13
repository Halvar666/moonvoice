/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const assert = require('assert');
const root = process.argv[2];
const core = fs.readFileSync(root + '/chrome/content/moonvoice.js', 'utf8');
const manifest = fs.readFileSync(root + '/install.rdf', 'utf8');
const version = manifest.match(/<em:version>([^<]+)<\/em:version>/)[1];

assert(core.includes('VERSION: "' + version + '"'), 'Build version constant must match install.rdf');
assert(/"MoonVoice "\s*\+\s*this\.VERSION\s*\+\s*" initialized"/.test(core),
  'Initialization log must use the current build version');
assert(!/MoonVoice 0\.1\.0a7 initialized/.test(core),
  'Obsolete a7 initialization label must be removed');

assert(/addEventListener\("TabClose",\s*this\._tabCloseHandler,\s*false\)/.test(core),
  'Browser tab close listener must be registered');
assert(/removeEventListener\("TabClose",\s*this\._tabCloseHandler,\s*false\)/.test(core),
  'Browser tab close listener must be removed on shutdown');
assert(/addEventListener\("pagehide",\s*this\._sourcePageHideHandler,\s*false\)/.test(core),
  'Source document pagehide listener must be attached');
assert(/removeEventListener\("pagehide",\s*this\._sourcePageHideHandler,\s*false\)/.test(core),
  'Source document pagehide listener must be detached');

const attachStart = core.indexOf('  _attachSourceLifecycleListeners: function(browser) {');
const attachEnd = core.indexOf('\n  },', attachStart);
assert(attachStart >= 0 && attachEnd > attachStart, 'Source lifecycle attach method missing');
const attach = core.slice(attachStart, attachEnd);
assert(/self\.stop\(\)/.test(attach), 'pagehide must stop the current queue');

const closeStart = core.indexOf('  _onTabClose: function(event) {');
const closeEnd = core.indexOf('\n  },', closeStart);
assert(closeStart >= 0 && closeEnd > closeStart, 'TabClose handler missing');
const closeHandler = core.slice(closeStart, closeEnd);
assert(/closedBrowser === this\._sourceBrowser/.test(closeHandler),
  'Only closing the source tab should stop playback');
assert(/this\.stop\(\)/.test(closeHandler), 'Closing source tab must stop playback');

const toolbarStart = core.indexOf('  onToolbarCommand: function() {');
const toolbarEnd = core.indexOf('\n  },', toolbarStart);
const toolbar = core.slice(toolbarStart, toolbarEnd);
assert(/this\._running\)\s*this\.togglePause\(\)/.test(toolbar),
  'Toolbar pause/resume behavior must remain unchanged');

for (const method of ['_finishQueue', '_failQueue', 'stop']) {
  const start = core.indexOf('  ' + method + ': function(');
  const end = core.indexOf('\n  },', start);
  assert(start >= 0 && end > start, method + ' method missing');
  assert(/_detachSourceLifecycleListeners\(\)/.test(core.slice(start, end)),
    method + ' must detach page lifecycle listeners');
}
console.log('Source page lifecycle test: OK');
