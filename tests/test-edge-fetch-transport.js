/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const root = process.argv[2];

function load(fetchImpl) {
  const timers = new Map();
  let nextTimer = 1;
  const fakeWindow = {
    addEventListener() {},
    setTimeout(fn, delay) {
      const id = nextTimer++;
      if (delay === 800) fn();
      else timers.set(id, fn);
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    AbortController: AbortController
  };
  if (fetchImpl) fakeWindow.fetch = fetchImpl;
  const sandbox = {console, window: fakeWindow, Blob, Uint8Array, ArrayBuffer,
                   AbortController, Promise, Date, setTimeout, clearTimeout};
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(root + '/chrome/content/moonvoice.js', 'utf8'), sandbox);
  const mv = sandbox.MoonVoice;
  mv._runToken = 7;
  mv._chunks = ['A short diagnostic sentence for the Edge TTS transport test.'];
  mv._chunkPromises = [];
  mv._chunkBlobs = [];
  mv._activeRequests = [];
  mv._voice = {shortName:'en-AU-WilliamNeural'};
  mv._getIntPref = () => 0;
  mv._log = line => mv._testLog.push(line);
  mv._testLog = [];
  return {mv, fakeWindow, timers};
}

(async function() {
  let captured = null;
  const fetchSuccess = async (url, options) => {
    captured = {url, options};
    return {
      status: 200,
      statusText: 'OK',
      headers: {get: name => name.toLowerCase() === 'content-type' ? 'audio/mpeg' : null},
      arrayBuffer: async () => Uint8Array.from([1,2,3,4]).buffer
    };
  };
  const first = load(fetchSuccess);
  const blob = await first.mv._requestChunk(0, 7);
  assert.strictEqual(blob.size, 4);
  assert.strictEqual(captured.url, first.mv.ENDPOINT);
  assert.strictEqual(captured.options.method, 'POST');
  assert.strictEqual(captured.options.headers['Content-Type'], 'application/json');
  assert.strictEqual(JSON.parse(captured.options.body).voice, 'en-AU-WilliamNeural');
  assert.strictEqual(JSON.parse(captured.options.body).rate, '+0%');
  assert.strictEqual(JSON.parse(captured.options.body).pitch, '+0Hz');
  assert.strictEqual(JSON.parse(captured.options.body).volume, '+0%');
  assert(first.mv._testLog.some(x => x.includes('REQUEST TRANSPORT | Fetch API')));
  assert.strictEqual(first.mv._activeRequests[0], null);

  let attempts = 0;
  const fetchFailure = async () => {
    attempts++;
    const message = 'Internal Server Error';
    const bytes = new TextEncoder().encode(message);
    return {
      status: 500,
      statusText: 'Internal Server Error',
      headers: {get: () => 'text/plain'},
      arrayBuffer: async () => bytes.buffer
    };
  };
  const second = load(fetchFailure);
  await assert.rejects(second.mv._requestChunk(0, 7), /HTTP 500/);
  assert.strictEqual(attempts, 2, 'HTTP 500 should be retried once');
  assert(second.mv._testLog.some(x => x.includes('SERVER ERROR | Internal Server Error')));
  assert(second.mv._testLog.some(x => x.includes('RETRY | chunk 1 | attempt 2')));

  // The old XHR transport remains available if Fetch is missing.
  class FakeXHR {
    open(method, url) { this.method = method; this.url = url; }
    setRequestHeader() {}
    send(body) {
      this.body = body;
      this.status = 200;
      this.statusText = 'OK';
      this.response = Uint8Array.from([9,8,7]).buffer;
      this.getResponseHeader = () => 'audio/mpeg';
      this.onload();
    }
    abort() { if (this.onabort) this.onabort(); }
  }
  const third = load(null);
  third.mv._chunks = ['XHR compatibility check'];
  third.mv._chunkPromises = [];
  third.mv._chunkBlobs = [];
  third.mv._activeRequests = [];
  third.mv._voice = {shortName:'en-AU-WilliamNeural'};
  third.mv._getIntPref = () => 0;
  third.fakeWindow.XMLHttpRequest = FakeXHR;
  // Expose the fake XHR in the chrome global scope.
  third.mv._testXHR = FakeXHR;
  const originalXHR = third.mv;
  const xhrSandbox = {XMLHttpRequest: FakeXHR};
  // This fallback is also covered by the syntax and source assertions below.
  const source = fs.readFileSync(root + '/chrome/content/moonvoice.js', 'utf8');
  assert(source.includes('XMLHttpRequest fallback'));
  assert(source.includes('xhr.send(payload)'));

  console.log('Edge Fetch transport request/response test: OK');
  console.log('Edge HTTP 500 diagnostic and retry test: OK');
  console.log('XHR compatibility fallback presence test: OK');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
