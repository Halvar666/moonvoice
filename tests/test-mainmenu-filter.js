/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const root = process.argv[2];
const sandbox = {console, window: {addEventListener: function() {}}};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(root + '/chrome/content/moonvoice.js', 'utf8'), sandbox);
const mv = sandbox.MoonVoice;

function node(tag, attrs) {
  attrs = attrs || {};
  return {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    childNodes: [],
    hasAttribute: name => Object.prototype.hasOwnProperty.call(attrs, name),
    getAttribute: name => Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null,
    appendChild(child) { this.childNodes.push(child); return child; },
    removeChild(child) {
      const i = this.childNodes.indexOf(child);
      if (i >= 0) this.childNodes.splice(i, 1);
      return child;
    }
  };
}
const view = {getComputedStyle: () => ({
  display: 'block', visibility: 'visible', opacity: '1',
  contentVisibility: 'visible', getPropertyValue: () => ''
})};

for (const className of ['mainmenu', 'main-menu', 'main_menu',
                         'primary-menu', 'topmenu', 'site-menu',
                         'global-menu', 'header-menu']) {
  assert.strictEqual(
    mv._pageNodeExclusionReason(node('div', {class: className}), view),
    'menu',
    className + ' should be recognized as a navigation root'
  );
}
assert.strictEqual(
  mv._pageNodeExclusionReason(node('div', {class:'main-content'}), view),
  '',
  'ordinary main content must remain'
);

const parent = node('body');
const mainMenu = node('div', {class:'mainmenu'});
mainMenu.appendChild(node('a', {}));
parent.appendChild(mainMenu);
const clone = node('body');
const cloneMenu = node('div', {class:'mainmenu'});
cloneMenu.appendChild(node('a', {}));
clone.appendChild(cloneMenu);
const stats = mv._newExtractionStats();
mv._removePageNoise(parent, clone, view, stats);
assert.strictEqual(clone.childNodes.length, 0, 'mainmenu root and its submenu tree should be removed');
assert.strictEqual(stats.menus, 1);
assert.deepStrictEqual(Array.from(stats.details), ['div.mainmenu']);

console.log('Mainmenu filtering and diagnostics test: OK');
