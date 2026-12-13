/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const root = process.argv[2];

const sandbox = {console, window: {addEventListener: function() {}}};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(root + '/chrome/content/moonvoice.js', 'utf8'), sandbox);
const mv = sandbox.MoonVoice;

function node(tag, attrs, style) {
  attrs = attrs || {};
  return {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    hasAttribute: name => Object.prototype.hasOwnProperty.call(attrs, name),
    getAttribute: name => Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null
  };
}
function viewFor(style) {
  return {getComputedStyle: () => ({
    display: style.display || 'block',
    visibility: style.visibility || 'visible',
    opacity: style.opacity === undefined ? '1' : style.opacity,
    contentVisibility: style.contentVisibility || 'visible',
    getPropertyValue: name => name === 'content-visibility' ? (style.contentVisibility || 'visible') : ''
  })};
}
const visible = viewFor({});
assert.strictEqual(mv._pageNodeExclusionReason(node('article', {class:'article-body'}), visible), '');
assert.strictEqual(mv._pageNodeExclusionReason(node('p', {}), visible), '');
assert.strictEqual(mv._pageNodeExclusionReason(node('ul', {}), visible), '');

assert.strictEqual(mv._pageNodeExclusionReason(node('div', {class:'dropdown-menu'}), visible), 'menu');
assert.strictEqual(mv._pageNodeExclusionReason(node('ul', {class:'sub-menu'}), visible), 'menu');
assert.strictEqual(mv._pageNodeExclusionReason(node('div', {class:'mega-menu'}), visible), 'menu');
assert.strictEqual(mv._pageNodeExclusionReason(node('div', {role:'menu'}), visible), 'menu');
assert.strictEqual(mv._pageNodeExclusionReason(node('div', {role:'navigation'}), visible), 'menu');
assert.strictEqual(mv._pageNodeExclusionReason(node('div', {hidden:''}), visible), 'hidden');
assert.strictEqual(mv._pageNodeExclusionReason(node('div', {'aria-hidden':'true'}), visible), 'hidden');
assert.strictEqual(mv._pageNodeExclusionReason(node('div', {}), viewFor({display:'none'})), 'hidden-css');
assert.strictEqual(mv._pageNodeExclusionReason(node('div', {}), viewFor({visibility:'hidden'})), 'hidden-css');
assert.strictEqual(mv._pageNodeExclusionReason(node('div', {}), viewFor({opacity:'0'})), 'hidden-css');

assert.strictEqual(mv._pageNodeExclusionReason(node('nav', {}), visible), 'element');
assert.strictEqual(mv._pageNodeExclusionReason(node('button', {}), visible), 'element');
assert.strictEqual(mv._pageNodeExclusionReason(node('div', {class:'article-menu-section'}), visible), '');


function treeNode(tag, attrs, style, text) {
  attrs = attrs || {};
  const n = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    childNodes: [],
    text: text || '',
    _style: style || {},
    parentNode: null,
    hasAttribute: name => Object.prototype.hasOwnProperty.call(attrs, name),
    getAttribute: name => Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null,
    appendChild(child) { child.parentNode = this; this.childNodes.push(child); return child; },
    removeChild(child) {
      const index = this.childNodes.indexOf(child);
      if (index >= 0) this.childNodes.splice(index, 1);
      child.parentNode = null;
      return child;
    },
    cloneNode(deep) {
      const copy = treeNode(tag, Object.assign({}, attrs), Object.assign({}, this._style), this.text);
      if (deep) this.childNodes.forEach(child => copy.appendChild(child.cloneNode(true)));
      return copy;
    }
  };
  return n;
}
const sourceTree = treeNode('body', {});
const article = sourceTree.appendChild(treeNode('article', {class:'article-body'}));
article.appendChild(treeNode('p', {}, {}, 'Main article paragraph'));
article.appendChild(treeNode('ul', {}, {}, 'Ordinary article list'));
article.appendChild(treeNode('div', {class:'submenu'}, {}, 'Hidden submenu link'));
article.appendChild(treeNode('div', {}, {display:'none'}, 'CSS-hidden dropdown'));
sourceTree.appendChild(treeNode('div', {class:'dropdown-menu'}, {}, 'Top-level dropdown'));

const cloneTree = sourceTree.cloneNode(true);
const treeView = {
  getComputedStyle: element => ({
    display: element._style.display || 'block',
    visibility: element._style.visibility || 'visible',
    opacity: element._style.opacity === undefined ? '1' : element._style.opacity,
    contentVisibility: element._style.contentVisibility || 'visible',
    getPropertyValue: () => ''
  })
};
const stats = mv._newExtractionStats();
mv._removePageNoise(sourceTree, cloneTree, treeView, stats);
assert.strictEqual(cloneTree.childNodes.length, 1, 'top-level dropdown must be removed');
assert.strictEqual(cloneTree.childNodes[0].childNodes.length, 2,
  'ordinary paragraph and list should remain; submenu and CSS-hidden child should be removed');
assert.strictEqual(stats.menus, 2, 'two menu containers should be counted');
assert.strictEqual(stats.hidden, 1, 'one CSS-hidden child should be counted');

console.log('Page extraction filtering rules and recursive cleanup test: OK');
