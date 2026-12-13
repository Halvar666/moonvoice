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
      timers.set(id, {fn, delay});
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

function response(status, statusText, body, contentType) {
  const bytes = typeof body === 'string' ? Buffer.from(body, 'utf8') : Buffer.from(body);
  const data = Uint8Array.from(bytes);
  return {
    status,
    statusText,
    headers: {get: name => name.toLowerCase() === 'content-type' ? contentType : null},
    arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
  };
}

function flushAsync() {
  return new Promise(resolve => setImmediate(resolve));
}

async function runTimer(state, delay) {
  const matches = Array.from(state.timers.entries()).filter(([, timer]) => timer.delay === delay);
  assert.strictEqual(matches.length, 1, 'expected exactly one pending ' + delay + ' ms timer');
  const [id, timer] = matches[0];
  state.timers.delete(id);
  timer.fn();
  await flushAsync();
}

(async function() {
  let captured = null;
  const fetchSuccess = async (url, options) => {
    captured = {url, options};
    return response(200, 'OK', [1,2,3,4], 'audio/mpeg');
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

  // A transient WebSocket 1006 error should recover on the third attempt.
  let recoveryAttempts = 0;
  const recoverAfterTwoFailures = async () => {
    recoveryAttempts++;
    if (recoveryAttempts < 3) {
      return response(500, 'Internal Server Error',
        '{"error":"Socket closed early (code 1006, reason: WebSocket disconnected without sending Close frame.)"}',
        'application/json');
    }
    return response(200, 'OK', [5,4,3,2,1], 'audio/mpeg');
  };
  const second = load(recoverAfterTwoFailures);
  const recoveredPromise = second.mv._requestChunk(0, 7);
  await flushAsync();
  assert.strictEqual(recoveryAttempts, 1);
  await runTimer(second, 1000);
  assert.strictEqual(recoveryAttempts, 2);
  await runTimer(second, 2000);
  const recoveredBlob = await recoveredPromise;
  assert.strictEqual(recoveredBlob.size, 5);
  assert.strictEqual(recoveryAttempts, 3, 'two additional retries should allow three total attempts');
  assert(second.mv._testLog.some(x => x.includes('RETRY | chunk 1 | attempt 2/3 | waiting 1000 ms')));
  assert(second.mv._testLog.some(x => x.includes('RETRY | chunk 1 | attempt 3/3 | waiting 2000 ms')));
  assert.strictEqual(second.mv._activeRequests[0], null);

  // Persistent server failures stop after three attempts and reject to fallback.
  let failedAttempts = 0;
  const persistentFailure = async () => {
    failedAttempts++;
    return response(500, 'Internal Server Error',
      '{"error":"Socket closed early (code 1006)"}', 'application/json');
  };
  const third = load(persistentFailure);
  const failedPromise = third.mv._requestChunk(0, 7);
  const failedResult = failedPromise.then(
    value => ({value}),
    error => ({error})
  );
  await flushAsync();
  await runTimer(third, 1000);
  await runTimer(third, 2000);
  const failure = await failedResult;
  assert(failure.error && /HTTP 500/.test(failure.error.message));
  assert.strictEqual(failedAttempts, 3, 'persistent HTTP 500 should stop after three total attempts');
  assert(third.mv._testLog.some(x => x.includes('SERVER ERROR |')));
  assert.strictEqual(third.mv._activeRequests[0], null);

  // Stopping during a backoff period cancels the retry timer and pending request.
  let cancelledAttempts = 0;
  const cancel = load(async () => {
    cancelledAttempts++;
    return response(500, 'Internal Server Error', 'temporary failure', 'text/plain');
  });
  const cancelledPromise = cancel.mv._requestChunk(0, 7);
  await flushAsync();
  assert(Array.from(cancel.timers.values()).some(timer => timer.delay === 1000));
  cancel.mv._runToken++;
  cancel.mv._abortRequests(-1);
  await assert.rejects(cancelledPromise, /Cancelled/);
  assert.strictEqual(cancel.timers.size, 0, 'stop should clear pending retry timers');
  await flushAsync();
  assert.strictEqual(cancelledAttempts, 1, 'cancelled retry must not send another request');

  // Non-retryable client errors should fail immediately.
  let clientErrorAttempts = 0;
  const clientError = load(async () => {
    clientErrorAttempts++;
    return response(400, 'Bad Request', 'invalid request', 'text/plain');
  });
  await assert.rejects(clientError.mv._requestChunk(0, 7), /HTTP 400/);
  assert.strictEqual(clientErrorAttempts, 1, 'HTTP 400 must not be retried');
  assert.strictEqual(clientError.timers.size, 0);

  // The old XHR transport remains available if Fetch is missing.
  const source = fs.readFileSync(root + '/chrome/content/moonvoice.js', 'utf8');
  assert(source.includes('XMLHttpRequest fallback'));
  assert(source.includes('xhr.send(payload)'));
  assert(source.includes('MAX_RETRIES: 2'));
  assert(source.includes('RETRY_INITIAL_DELAY_MS: 1000'));

  console.log('Edge Fetch transport request/response test: OK');
  console.log('Edge transient 1006 retry/backoff recovery test: OK');
  console.log('Edge persistent failure limit and fallback handoff test: OK');
  console.log('Retry cancellation and non-retryable HTTP test: OK');
  console.log('XHR compatibility fallback presence test: OK');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
