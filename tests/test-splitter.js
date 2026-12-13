/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const source = fs.readFileSync(__dirname + '/../chrome/content/moonvoice.js', 'utf8');
const sandbox = {
  window: { addEventListener() {}, setTimeout },
  document: {},
  navigator: { userAgent: 'MoonVoice splitter test' },
  Components: { classes: {}, interfaces: {}, utils: { reportError() {} } },
  Promise, Array, Object, String, Math, Date, RegExp, Error, Blob,
  URL, XMLHttpRequest: function() {}
};
vm.runInNewContext(source, sandbox, {filename: 'moonvoice.js'});
const mv = sandbox.MoonVoice;
const text = (
  'V sobotu ráno se město probouzelo pomalu. Na náměstí právě otevírala malá pekárna, ' +
  'z kavárny se linula vůně čerstvě mleté kávy a první tramvaj projela ulicí téměř prázdnou. ' +
  'U kašny uklízel pracovník technických služeb spadané listí. Po nočním dešti se dlažební ' +
  'kostky leskly a ve vzduchu byl cítit chladný začátek podzimu.\n\n' +
  'Nedaleko centra stojí stará městská knihovna. Její budova byla postavena před více než ' +
  'sto dvaceti lety a dodnes si zachovala původní kamenné schodiště, vysoká okna i zdobené ' +
  'zábradlí. Uvnitř je však všechno přizpůsobeno současným návštěvníkům. Kromě knih zde ' +
  'najdeme studovnu, počítačovou učebnu a malý sál, ve kterém se pravidelně konají přednášky.\n\n' +
  'Dnešní program začíná v deset hodin dopoledne. Historik představí proměny města mezi ' +
  'lety 1890 a 2020 a ukáže několik dosud nepublikovaných fotografií. Po přednášce bude ' +
  'následovat diskuse, během níž mohou návštěvníci položit otázky nebo doplnit vlastní ' +
  'vzpomínky. Vstup je zdarma a rezervace míst není nutná. Organizátoři doporučují přijít ' +
  'alespoň patnáct minut před začátkem. '
).repeat(2);
const chunks = mv._splitText(text, 300);
assert(chunks.length > 1, 'text must split');
assert(chunks.every(x => x.length > 0), 'no empty chunks');
assert(chunks.every(x => x.length <= 300), 'all chunks must fit target size');
const norm = s => s.replace(/\s+/g, '');
assert.strictEqual(norm(chunks.join('')), norm(text), 'splitter must preserve all non-whitespace characters');
console.log(JSON.stringify({inputChars:text.length, chunks:chunks.length, sizes:chunks.map(x=>x.length), max:Math.max(...chunks.map(x=>x.length))}, null, 2));
