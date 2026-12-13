/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const assert = require('assert');
const root = process.argv[2];
const core = fs.readFileSync(root + '/chrome/content/moonvoice.js', 'utf8');
const manifest = fs.readFileSync(root + '/install.rdf', 'utf8');
const version = manifest.match(/<em:version>([^<]+)<\/em:version>/)[1];
const start = core.indexOf('    this._attachSourceLifecycleListeners(activeBrowser);');
const assign = core.indexOf('    this._queueSource = source || "unknown";', start);
assert(start >= 0 && assign > start,
  'Queue source must be assigned after attach because attach resets the old value');
assert(core.includes('VERSION: "' + version + '"'), 'Build version must match install.rdf');
console.log('Source label ordering test: OK');
