/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const root = process.argv[2];
const sandbox = {console, window: {addEventListener: function() {}}};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(root + '/chrome/content/moonvoice.js', 'utf8'), sandbox);
const mv = sandbox.MoonVoice;

function makeText(value, doc) {
  return {
    nodeType: 3,
    nodeValue: value,
    parentNode: null,
    ownerDocument: doc,
    cloneNode() { return makeText(this.nodeValue, doc); }
  };
}
function makeElement(tag, attrs, style, doc) {
  attrs = attrs || {};
  const node = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    childNodes: [],
    parentNode: null,
    ownerDocument: doc,
    _attrs: Object.assign({}, attrs),
    _style: Object.assign({}, style || {}),
    hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this._attrs, name); },
    getAttribute(name) { return this.hasAttribute(name) ? this._attrs[name] : null; },
    setAttribute(name, value) { this._attrs[name] = String(value); },
    appendChild(child) {
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    },
    insertBefore(child, before) {
      const index = before ? this.childNodes.indexOf(before) : -1;
      child.parentNode = this;
      if (index < 0) this.childNodes.push(child);
      else this.childNodes.splice(index, 0, child);
      return child;
    },
    removeChild(child) {
      const index = this.childNodes.indexOf(child);
      if (index >= 0) this.childNodes.splice(index, 1);
      child.parentNode = null;
      return child;
    },
    cloneNode(deep) {
      const copy = makeElement(tag, this._attrs, this._style, doc);
      if (deep) this.childNodes.forEach(child => copy.appendChild(child.cloneNode(true)));
      return copy;
    },
    getBoundingClientRect() { return {left:0, right:900, top:0, bottom:40, width:900, height:40}; }
  };
  Object.defineProperties(node, {
    children: {get() { return this.childNodes.filter(child => child.nodeType === 1); }},
    firstChild: {get() { return this.childNodes[0] || null; }},
    lastChild: {get() { return this.childNodes[this.childNodes.length - 1] || null; }},
    previousSibling: {get() {
      if (!this.parentNode) return null;
      const a = this.parentNode.childNodes, i = a.indexOf(this);
      return i > 0 ? a[i - 1] : null;
    }},
    nextSibling: {get() {
      if (!this.parentNode) return null;
      const a = this.parentNode.childNodes, i = a.indexOf(this);
      return i >= 0 && i + 1 < a.length ? a[i + 1] : null;
    }},
    textContent: {get() { return this.childNodes.map(child => child.nodeType === 3 ? child.nodeValue : child.textContent).join(''); }},
    innerText: {get() {
      const block = /^(BODY|ARTICLE|MAIN|SECTION|DIV|P|UL|OL|LI|DL|DT|DD|TABLE|TBODY|TR|TD|TH|HEADER|FOOTER|ASIDE|H[1-6])$/;
      return this.childNodes.map(child => {
        if (child.nodeType === 3) return child.nodeValue;
        const value = child.innerText;
        return block.test(child.tagName) ? '\n' + value + '\n' : value;
      }).join('').replace(/\n{3,}/g, '\n\n');
    }}
  });
  return node;
}

const doc = {
  createElement(tag) { return makeElement(tag, {}, {}, doc); },
  createTextNode(text) { return makeText(String(text), doc); }
};
const body = makeElement('body', {}, {}, doc);
doc.body = body;
doc.documentElement = makeElement('html', {}, {}, doc);
doc.documentElement.appendChild(body);

function el(parent, tag, attrs, style) {
  const child = makeElement(tag, attrs, style, doc);
  parent.appendChild(child);
  return child;
}
function txt(parent, value) { parent.appendChild(makeText(value, doc)); }

// A conventional header made only of linked list items. No semantic <nav>
// or ARIA marker is present, so the structural walker must ignore it anyway.
const header = el(body, 'header', {class:'topbar'});
const menu = el(header, 'ul');
let item = el(menu, 'li');
let link = el(item, 'a', {href:'/home'}); txt(link, 'Home');
item = el(menu, 'li');
link = el(item, 'a', {href:'/products'}); txt(link, 'Products');
item = el(menu, 'li');
link = el(item, 'a', {href:'/support'}); txt(link, 'Support');

// The old a26 name-based filter remains a secondary safety net.
const customMenu = el(body, 'div', {class:'mainmenu'});
link = el(customMenu, 'a', {href:'/forums'}); txt(link, 'Forums and community menu entry');

const main = el(body, 'main');
const article = el(main, 'article');
const h1 = el(article, 'h1'); txt(h1, 'MoonVoice content extraction test');
const content = el(article, 'div', {class:'article-copy'});
const p1 = el(content, 'p');
txt(p1, 'The first paragraph contains enough ordinary prose to be selected as a real content block. ');
link = el(p1, 'a', {href:'/reference'}); txt(link, 'Inline reference');
txt(p1, ' remains part of the sentence.');
const p2 = el(content, 'p');
txt(p2, 'The second paragraph is also real article content and should be preserved by the extractor.');
el(article, 'aside', {class:'related'}).appendChild(makeText('Related articles should not be read.', doc));
const hidden = el(article, 'div', {class:'hidden-panel'}, {display:'none'});
const hiddenP = el(hidden, 'p'); txt(hiddenP, 'This hidden content must never enter the speech queue.');

const list = el(article, 'ul', {class:'article-list'});
item = el(list, 'li'); txt(item, 'First useful list entry with enough words to be meaningful.');
item = el(list, 'li'); txt(item, 'Second useful list entry with enough words to be meaningful.');

const view = {
  getComputedStyle(node) {
    const s = node._style || {};
    return {
      display: s.display || 'block',
      visibility: s.visibility || 'visible',
      opacity: s.opacity === undefined ? '1' : String(s.opacity),
      position: s.position || 'static',
      cssFloat: s.float || 'none',
      contentVisibility: s.contentVisibility || 'visible',
      getPropertyValue(name) {
        if (name === 'content-visibility') return s.contentVisibility || 'visible';
        if (name === 'float') return s.float || 'none';
        return '';
      }
    };
  }
};

const blocks = mv._findPageTextBlocks(body, 50, view);
assert(blocks.some(block => block.node === content && block.multi),
  'paragraph wrapper should be collected as a multi-block content unit');
assert(blocks.some(block => block.node === list), 'article list should be collected');
assert(!blocks.some(block => block.node === menu), 'link-only navigation list must not be collected');
assert(!blocks.some(block => block.node === customMenu), 'named custom navigation must be excluded');
assert(!blocks.some(block => block.node === hidden), 'CSS-hidden content must be excluded');

const oldBrowser = mv._getBrowser;
const oldLang = mv._getPageLanguage;
const oldLog = mv._log;
const log = [];
mv._getBrowser = () => ({contentDocument:doc, contentWindow:view});
mv._getPageLanguage = () => 'en-US';
mv._log = message => log.push(message);
const extracted = mv._extractPageText();
mv._getBrowser = oldBrowser;
mv._getPageLanguage = oldLang;
mv._log = oldLog;

assert(extracted.includes('MoonVoice content extraction test'), 'preceding heading should be attached');
assert(extracted.includes('first paragraph'), 'first paragraph should be extracted');
assert(extracted.includes('Inline reference'), 'inline link text inside an article paragraph should remain');
assert(extracted.includes('second paragraph'), 'second paragraph should be extracted');
assert(extracted.includes('1. First useful list entry'), 'list items should receive numbering');
assert(extracted.includes('2. Second useful list entry'), 'second list item should receive numbering');
assert(!extracted.includes('Home'), 'header navigation should not be read');
assert(!extracted.includes('Products'), 'header navigation should not be read');
assert(!extracted.includes('Forums and community'), 'custom mainmenu should not be read');
assert(!extracted.includes('Related articles'), 'aside content should not be read');
assert(!extracted.includes('hidden content'), 'hidden content should not be read');
assert(log.some(line => line.indexOf('blocks=') !== -1), 'diagnostics should report content-block count');
assert(log.every(line => !/[á-žÁ-Ž]/.test(line)), 'extraction diagnostic output should be English-only');

console.log('Read Aloud-style structural content extraction test: OK');
