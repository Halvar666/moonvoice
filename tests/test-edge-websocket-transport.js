/* SPDX-License-Identifier: GPL-3.0-only */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const root = process.argv[2];
const source = fs.readFileSync(root + '/chrome/content/edge-tts.js', 'utf8');
const coreSource = fs.readFileSync(root + '/chrome/content/moonvoice.js', 'utf8');

function makeHarness(modeForAttempt) {
  const timers = new Map();
  const channels = [];
  const observers = [];
  let nextTimer = 1;
  let randomCounter = 1;
  let now = 1700000000000;

  const Ci = {
    nsISupports: {}, nsIWebSocketListener: {}, nsIObserver: {}, nsIHttpChannel: {},
    nsIObserverService: {}, nsIScriptSecurityManager: {}, nsIIOService: {},
    nsIRandomGenerator: {}, nsIInterfaceRequestor: {}, nsIDOMWindowUtils: {},
    nsILoadInfo: {SEC_ALLOW_CROSS_ORIGIN_DATA_IS_NULL: 8},
    nsIContentPolicy: {TYPE_WEBSOCKET: 16}, nsIWebSocketChannel: {}
  };
  const observerService = {
    addObserver(observer, topic) { observers.push({observer, topic}); },
    removeObserver(observer, topic) {
      const i = observers.findIndex(x => x.observer === observer && x.topic === topic);
      if (i >= 0) observers.splice(i, 1);
    },
    notify(topic, channel) {
      observers.slice().filter(x => x.topic === topic)
        .forEach(x => x.observer.observe(channel, topic, null));
    }
  };

  function makeChannel() {
    const channel = {
      requestHeaders: {}, responseHeaders: {},
      responseStatus: 0,
      responseStatusText: "",
      loadInfo: null,
      sent: [],
      closed: false,
      QueryInterface() { return this; },
      initLoadInfo(loadingNode, principal, triggeringPrincipal, flags, policyType) {
        this.loadInfo = {loadingNode, principal, triggeringPrincipal, flags, policyType};
      },
      setRequestHeader(name, value) { this.requestHeaders[name.toLowerCase()] = value; },
      getRequestHeader(name) { return this.requestHeaders[name.toLowerCase()] || "(not present)"; },
      getResponseHeader(name) {
        return this.responseHeaders[String(name).toLowerCase()] || "";
      },
      sendMsg(message) {
        this.sent.push(message);
        if (this.autoTurn !== false && this.sent.length % 2 === 0) this.emitTurn();
      },
      close(code, reason) {
        this.closed = true;
        this.closeCode = code;
        this.closeReason = reason;
        if (this.listener && !this.stopCalled) {
          this.stopCalled = true;
          this.listener.onStop(null, 0x804b0002);
        }
      },
      emitTurn() {
        if (!this.listener || this.closed) return;
        this.listener.onMessageAvailable(null, "Path:turn.start\r\n\r\n");
        const header = "Path:audio\r\nContent-Type:audio/mpeg\r\n";
        const bytes = [0, 255, 1, 128, 65, 66, 254];
        let body = "";
        for (const byte of bytes) body += String.fromCharCode(byte);
        const frame = String.fromCharCode((header.length >> 8) & 255, header.length & 255) + header + body;
        this.listener.onBinaryMessageAvailable(null, frame);
        this.listener.onMessageAvailable(null, "Path:turn.end\r\n\r\n");
      },
      completeHandshake(status, mode, autoTurn) {
        const responseMode = mode || {};
        const numericStatus = status === "429" ? 429 : (status === "403" ? 403 :
          (status === "503" ? 503 : (status === "pending" ? 0 : (Number(status) || 101))));
        this.responseStatus = numericStatus;
        this.responseStatusText = numericStatus === 429 ? "Too Many Requests" :
          (numericStatus === 403 ? "Forbidden" : (numericStatus === 503 ? "Service Unavailable" :
          (numericStatus === 101 ? "Switching Protocols" : "Pending")));
        this.responseHeaders = {};
        if (responseMode.retryAfter != null) this.responseHeaders["retry-after"] = String(responseMode.retryAfter);
        if (responseMode.retryAfterMs != null) this.responseHeaders["x-ms-retry-after-ms"] = String(responseMode.retryAfterMs);
        observerService.notify("http-on-examine-response", this);
        if (numericStatus !== 101) {
          this.stopCalled = true;
          this.listener.onStop(null, 0x804b000e);
          return;
        }
        this.autoTurn = autoTurn !== false;
        this.listener.onStart(null);
      },
      asyncOpen(uri, origin, innerWindowID, listener) {
        this.URI = uri;
        this.origin = origin;
        this.innerWindowID = innerWindowID;
        this.listener = listener;
        this.startedAt = now;
        observerService.notify("http-on-modify-request", this);
        const rawMode = modeForAttempt ? modeForAttempt(channels.length - 1, now, channels) : "success";
        const mode = rawMode && typeof rawMode === "object" ? rawMode : {status: rawMode};
        this.autoTurn = mode.autoTurn !== false;
        if (mode.status === "pending") return;
        this.completeHandshake(mode.status || "success", mode, mode.autoTurn);
      }
    };
    return channel;
  }

  const classes = {
    "@mozilla.org/network/protocol;1?name=wss": {
      createInstance() { const c = makeChannel(); channels.push(c); return c; }
    },
    "@mozilla.org/scriptsecuritymanager;1": {
      getService() { return {getSystemPrincipal() { return {kind: "system-principal"}; }}; }
    },
    "@mozilla.org/network/io-service;1": {
      getService() {
        return {newURI(spec) {
          const parsed = new URL(spec);
          return {spec, scheme: parsed.protocol.replace(/:$/, ""), host: parsed.hostname,
            filePath: parsed.pathname, query: parsed.search.replace(/^\?/, "")};
        }};
      }
    },
    "@mozilla.org/security/random-generator;1": {
      createInstance() {
        return {generateRandomBytes(count) {
          const result = new Uint8Array(count);
          for (let i = 0; i < count; i++) result[i] = (randomCounter + i) & 255;
          randomCounter += 17;
          return result;
        }};
      }
    },
    "@mozilla.org/observer-service;1": {getService() { return observerService; }}
  };

  const fakeWindow = {
    addEventListener() {},
    setTimeout(fn, delay) { const id = nextTimer++; timers.set(id, {fn, delay}); return id; },
    clearTimeout(id) { timers.delete(id); },
    QueryInterface() { return {getInterface() { return {currentInnerWindowID: 77}; }}; }
  };
  const sandbox = {
    Components: {classes, interfaces: Ci, results: {NS_ERROR_NO_INTERFACE: new Error("no interface")}},
    window: fakeWindow, Promise, Date, Math, Uint8Array, ArrayBuffer, Blob, URL, setTimeout, clearTimeout
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  vm.runInContext(coreSource, sandbox);
  const engine = sandbox.MoonVoiceEdgeTTS;
  engine._now = function() { return now; };
  const owner = {_runToken: 5, _activeRequests: [], _logLines: [], _log(line) { this._logLines.push(line); }};
  return {
    engine, owner, moonVoice: sandbox.MoonVoice, timers, channels, observers,
    now: function() { return now; },
    advanceTime: function(ms) { now += ms; }
  };
}

function options(overrides) {
  return Object.assign({
    text: 'Hello & <MoonVoice>.',
    voice: {shortName: 'en-US-BrianNeural', name: 'Brian'},
    rate: 0, pitch: 0, volume: 0
  }, overrides || {});
}

async function flush() { await new Promise(resolve => setImmediate(resolve)); }

async function runTimer(state, delay) {
  const entries = Array.from(state.timers.entries()).filter(([, timer]) => timer.delay === delay);
  assert(entries.length >= 1, 'expected a pending ' + delay + ' ms timer');
  const [id, timer] = entries[0];
  state.timers.delete(id);
  state.advanceTime(delay);
  timer.fn();
  await flush();
}

(async function() {
  const base = makeHarness(() => "success");
  const token = base.engine._generateSecMsGecV2(1700000000);
  assert.strictEqual(token,
    '2CD23A2CA0B2595A-F3C846C370E05F9CC83ACC5F995C5F5D87A4D0F14CE8936A0F902E64099E38A2',
    'Sec-MS-GEC v2 fixed test vector must match the verified Probe 0.2.1 algorithm');
  const tokenCached = base.engine._getSecMsGecV2();
  assert.strictEqual(base.engine._getSecMsGecV2(), tokenCached,
    'Sec-MS-GEC v2 must be cached within the same five-minute window');
  base.advanceTime(300000);
  assert.notStrictEqual(base.engine._getSecMsGecV2(), tokenCached,
    'Sec-MS-GEC v2 cache must refresh at the next five-minute window');

  const englishParts = base.engine._voiceParts({shortName: 'en-US-BrianNeural', name: 'Brian'});
  assert.strictEqual(englishParts.locale, 'en-US');
  assert.strictEqual(englishParts.voiceName, 'BrianNeural');
  const regionalParts = base.engine._voiceParts({shortName: 'zh-CN-liaoning-XiaobeiNeural', name: 'Xiaobei'});
  assert.strictEqual(regionalParts.locale, 'zh-CN-liaoning');
  assert.strictEqual(regionalParts.voiceName, 'XiaobeiNeural');

  const request = base.engine.createRequest(base.owner, 0, 5, options());
  base.owner._activeRequests[0] = request;
  const blob = await request.promise;
  assert.strictEqual(blob.type, 'audio/mpeg');
  assert.deepStrictEqual(Array.from(new Uint8Array(await blob.arrayBuffer())), [0, 255, 1, 128, 65, 66, 254]);
  assert.strictEqual(base.channels.length, 1);
  const channel = base.channels[0];
  assert.strictEqual(channel.origin, 'chrome://moonvoice');
  assert.strictEqual(channel.innerWindowID, 77);
  assert.strictEqual(channel.loadInfo.principal.kind, 'system-principal');
  assert.strictEqual(channel.requestHeaders['user-agent'], base.engine.EDGE_USER_AGENT);
  assert.strictEqual(channel.requestHeaders['cache-control'], 'no-cache');
  assert.strictEqual(channel.sent.length, 2);
  assert(channel.sent[0].includes('Path:speech.config'));
  assert(channel.sent[0].includes('audio-24khz-48kbitrate-mono-mp3'));
  assert(channel.sent[1].includes('Path:ssml'));
  assert(channel.sent[1].includes('Microsoft Server Speech Text to Speech Voice (en-US, BrianNeural)'));
  assert(channel.sent[1].includes('Hello &amp; &lt;MoonVoice&gt;.'));
  assert.strictEqual(base.owner._activeRequests[0], null);
  assert.strictEqual(base.observers.length, 0, 'HTTP observers must be removed after the handshake');
  assert.strictEqual(channel.closed, false, 'a successful turn must leave the WebSocket session reusable');
  assert.strictEqual(base.engine._sessions.length, 1, 'successful synthesis should retain one idle session');

  const reusedRequest = base.engine.createRequest(base.owner, 1, 5, options({text: 'Second turn on the same socket.'}));
  base.owner._activeRequests[1] = reusedRequest;
  const reusedBlob = await reusedRequest.promise;
  assert.strictEqual(reusedBlob.type, 'audio/mpeg');
  assert.strictEqual(base.channels.length, 1, 'the second turn must reuse the existing WebSocket');
  assert(base.owner._logLines.some(line => line.includes('DIRECT EDGE SESSION REUSE')));
  assert.strictEqual(channel.sent.length, 4, 'each reused turn must send a fresh speech.config and SSML pair');
  assert(channel.sent[3].includes('Second turn on the same socket.'));
  assert.strictEqual(base.engine._sessions.length, 1);

  const integrated = makeHarness(() => "success");
  const controller = integrated.moonVoice;
  controller._runToken = 5;
  controller._activeRequests = [];
  controller._chunkBlobs = [];
  controller._chunkPromises = [];
  controller._chunks = ["Controller integration test."];
  controller._voice = {shortName: "en-US-BrianNeural", name: "Brian"};
  controller._getIntPref = function() { return 0; };
  controller._log = function(line) { integrated.owner._logLines.push(line); };
  const controllerBlob = await controller._requestChunk(0, 5);
  assert.strictEqual(controllerBlob.type, "audio/mpeg");
  assert.strictEqual(controller._chunkBlobs[0], controllerBlob);
  assert.strictEqual(controller._activeRequests[0], null);
  assert(integrated.owner._logLines.some(line => line.includes("direct XPCOM WebSocket")));
  integrated.engine.closeAllSessions();

  const prefetch = makeHarness(() => "pending");
  const prefetchController = prefetch.moonVoice;
  const prefetchCalls = [];
  prefetchController.stop = function() {};
  prefetchController._getIntPref = function(name, fallback) { return fallback; };
  prefetchController._splitText = function() { return ["first block", "second block"]; };
  prefetchController._attachSourceLifecycleListeners = function() {};
  prefetchController._getBrowser = function() { return null; };
  prefetchController._chooseVoice = function() { return {shortName: "en-US-BrianNeural", name: "Brian"}; };
  prefetchController._setState = function() {};
  prefetchController._log = function(line) { prefetch.owner._logLines.push(line); };
  prefetchController._requestChunk = function(index) {
    prefetchCalls.push(index);
    return new Promise(function() {});
  };
  prefetchController.startQueue("two blocks", "test");
  assert.deepStrictEqual(prefetchCalls, [0, 1],
    'the second block must begin prefetch while the first block is still synthesizing');

  const retry = makeHarness(i => i === 0 ? '503' : 'success');
  const retryRequest = retry.engine.createRequest(retry.owner, 0, 5, options({text: 'retry me'}));
  retry.owner._activeRequests[0] = retryRequest;
  const retryResult = retryRequest.promise;
  await flush();
  assert.strictEqual(retry.channels.length, 1);
  assert(Array.from(retry.timers.values()).some(timer => timer.delay === 1000));
  await runTimer(retry, 1000);
  const retryBlob = await retryResult;
  assert.strictEqual(retry.channels.length, 2, 'HTTP 503 should retry once before success');
  assert.strictEqual(retryBlob.type, 'audio/mpeg');
  assert.strictEqual(retry.owner._activeRequests[0], null);
  assert.strictEqual(retry.observers.length, 0);

  const cache = makeHarness(() => "success");
  const cacheOptions = options({text: "repeat this exact sentence"});
  const cacheFirst = cache.engine.createRequest(cache.owner, 0, 5, cacheOptions);
  cache.owner._activeRequests[0] = cacheFirst;
  const firstCachedBlob = await cacheFirst.promise;
  assert.strictEqual(cache.channels.length, 1);
  assert(cache.engine._audioCacheBytes > 0);
  const cacheSecond = cache.engine.createRequest(cache.owner, 1, 5, cacheOptions);
  cache.owner._activeRequests[1] = cacheSecond;
  const secondCachedBlob = await cacheSecond.promise;
  assert.strictEqual(secondCachedBlob, firstCachedBlob, 'identical synthesis options should reuse the cached Blob');
  assert.strictEqual(cache.channels.length, 1, 'a cache hit must not open another WebSocket');
  assert(cache.owner._logLines.some(line => line.includes("DIRECT EDGE CACHE HIT")));
  assert.notStrictEqual(cache.engine._cacheKey(cache.engine._cacheSignature(cacheOptions)),
    cache.engine._cacheKey(cache.engine._cacheSignature(options({text: "repeat this exact sentence", rate: 10}))),
    'rate must be part of the cache key');

  const singleSession = makeHarness(() => ({status: 'pending'}));
  assert.strictEqual(singleSession.engine.MAX_SESSIONS, 1,
    'the experiment must allow only one live WebSocket session');
  const s0 = singleSession.engine.createRequest(singleSession.owner, 0, 5,
    options({text: 'single-session first'}));
  singleSession.owner._activeRequests[0] = s0;
  const s1 = singleSession.engine.createRequest(singleSession.owner, 1, 5,
    options({text: 'single-session second'}));
  singleSession.owner._activeRequests[1] = s1;
  const s0Result = s0.promise;
  const s1Result = s1.promise;
  await flush();
  assert.strictEqual(singleSession.channels.length, 1,
    'the queued second chunk must not open a second WebSocket');
  singleSession.channels[0].completeHandshake(101, {}, false);
  await flush();
  assert.strictEqual(singleSession.channels.length, 1,
    'the single-session transport must wait for the first turn to finish');
  assert.strictEqual(singleSession.channels[0].sent.length, 2,
    'only the first speech.config/SSML pair may be sent while its turn is active');
  singleSession.channels[0].emitTurn();
  await s0Result;
  await flush();
  assert.strictEqual(singleSession.channels.length, 1,
    'the second chunk must reuse the first WebSocket rather than opening a new one');
  assert.strictEqual(singleSession.channels[0].sent.length, 4,
    'the second turn must send its own speech.config/SSML pair on the same socket');
  singleSession.channels[0].emitTurn();
  await s1Result;
  assert.strictEqual(singleSession.engine._sessions.length, 1);
  assert(singleSession.owner._logLines.some(line => line.includes('DIRECT EDGE SESSION REUSE')));
  singleSession.engine.closeAllSessions();
  assert(singleSession.channels[0].closed, 'closeAllSessions must close the single reusable channel');

  const rateLimited = makeHarness(i => i === 0 ? "429" : "success");
  const rateRequest = rateLimited.engine.createRequest(rateLimited.owner, 0, 5, options({text: "recover after rate limit"}));
  rateLimited.owner._activeRequests[0] = rateRequest;
  const rateResult = rateRequest.promise;
  await flush();
  assert.strictEqual(rateLimited.channels.length, 1);
  assert(Array.from(rateLimited.timers.values()).some(timer => timer.delay === 250),
    'the first 429 should use the Edge-observed quick retry');
  await runTimer(rateLimited, 250);
  const rateBlob = await rateResult;
  assert.strictEqual(rateLimited.channels.length, 2, 'Direct Edge should retry the same chunk quickly');
  assert.strictEqual(rateBlob.type, "audio/mpeg");
  assert.strictEqual(rateLimited.engine._rateLimitStreak, 0, 'successful handshake should clear the rate-limit streak');
  assert(rateLimited.owner._logLines.some(line => line.includes("DIRECT EDGE RATE LIMIT CLEARED")));

  const serialRetry = makeHarness(i => i === 0 ? "429" : "success");
  const earlierChunk = serialRetry.engine.createRequest(serialRetry.owner, 0, 5,
    options({text: "earlier chunk must retry first"}));
  serialRetry.owner._activeRequests[0] = earlierChunk;
  const laterChunk = serialRetry.engine.createRequest(serialRetry.owner, 1, 5,
    options({text: "later chunk must remain queued"}));
  serialRetry.owner._activeRequests[1] = laterChunk;
  const earlierResult = earlierChunk.promise;
  const laterResult = laterChunk.promise;
  await flush();
  assert.strictEqual(serialRetry.channels.length, 1,
    'only the first handshake may be opened before the first result');
  assert(Array.from(serialRetry.timers.values()).some(timer => timer.delay === 250),
    'the first 429 must schedule the quick retry');
  assert.strictEqual(serialRetry.channels.length, 1,
    'a later queued chunk must not leapfrog an earlier chunk during its cooldown');
  await runTimer(serialRetry, 250);
  await Promise.all([earlierResult, laterResult]);
  assert.strictEqual(serialRetry.channels.length, 2,
    'only the rejected handshake and its retry should be created');
  assert.strictEqual(serialRetry.channels[1].sent.length, 4,
    'both chunks must be synthesized sequentially over the one successful session');
  assert(serialRetry.owner._logLines.some(line => line.includes('DIRECT EDGE SESSION REUSE')),
    'the later chunk should reuse the successful retry session');
  serialRetry.engine.closeAllSessions();

  const repeated429 = makeHarness(i => i < 2 ? "429" : "success");
  const repeatedRequest = repeated429.engine.createRequest(repeated429.owner, 0, 5, options({text: "recover after repeated 429"}));
  repeated429.owner._activeRequests[0] = repeatedRequest;
  const repeatedResult = repeatedRequest.promise;
  await flush();
  assert(Array.from(repeated429.timers.values()).some(timer => timer.delay === 250));
  await runTimer(repeated429, 250);
  assert(Array.from(repeated429.timers.values()).some(timer => timer.delay === 22500),
    'the second consecutive 429 should use the Edge-observed longer cooldown');
  await runTimer(repeated429, 22500);
  const repeatedBlob = await repeatedResult;
  assert.strictEqual(repeatedBlob.type, 'audio/mpeg');
  assert.strictEqual(repeated429.channels.length, 3);

  const retryHeader = makeHarness(i => i === 0 ? {status: "429", retryAfter: "5"} : "success");
  const headerRequest = retryHeader.engine.createRequest(retryHeader.owner, 0, 5, options({text: "honor retry-after"}));
  retryHeader.owner._activeRequests[0] = headerRequest;
  const headerResult = headerRequest.promise;
  await flush();
  assert(retryHeader.owner._logLines.some(line => line.includes("DIRECT EDGE RETRY-AFTER | 5000 ms")));
  assert(Array.from(retryHeader.timers.values()).some(timer => timer.delay === 5000),
    'Retry-After must be honored when supplied');
  await runTimer(retryHeader, 5000);
  const headerBlob = await headerResult;
  assert.strictEqual(headerBlob.type, "audio/mpeg");

  const forbidden = makeHarness(() => '403');
  const forbiddenRequest = forbidden.engine.createRequest(forbidden.owner, 0, 5, options());
  forbidden.owner._activeRequests[0] = forbiddenRequest;
  await assert.rejects(forbiddenRequest.promise, /HTTP 403/);
  assert.strictEqual(forbidden.channels.length, 1, 'HTTP 403 must not be retried');
  assert.strictEqual(forbidden.timers.size, 0);
  assert.strictEqual(forbidden.observers.length, 0);

  const pending = makeHarness(() => 'pending');
  const pendingRequest = pending.engine.createRequest(pending.owner, 0, 5, options());
  pending.owner._activeRequests[0] = pendingRequest;
  await flush();
  assert.strictEqual(pending.channels.length, 1);
  pendingRequest.abort();
  await assert.rejects(pendingRequest.promise, /Cancelled/);
  assert.strictEqual(pending.channels[0].closed, true);
  assert.strictEqual(pending.timers.size, 0);
  assert.strictEqual(pending.observers.length, 0);

  const idle = makeHarness(() => "success");
  const idleRequest = idle.engine.createRequest(idle.owner, 0, 5, options({text: "idle expiry"}));
  idle.owner._activeRequests[0] = idleRequest;
  await idleRequest.promise;
  assert.strictEqual(idle.channels[0].closed, false);
  assert(Array.from(idle.timers.values()).some(timer => timer.delay === idle.engine.SESSION_IDLE_TIMEOUT_MS));
  await runTimer(idle, idle.engine.SESSION_IDLE_TIMEOUT_MS);
  assert.strictEqual(idle.channels[0].closed, true, 'unused pooled sessions must close after the idle timeout');
  assert.strictEqual(idle.engine._sessions.length, 0);

  const sequential = makeHarness(() => "success");
  for (let i = 0; i < 14; i++) {
    const next = sequential.engine.createRequest(sequential.owner, i, 5,
      options({text: "unique persistent chunk " + i}));
    sequential.owner._activeRequests[i] = next;
    await next.promise;
  }
  assert.strictEqual(sequential.channels.length, 1,
    'fourteen sequential chunks should reuse one persistent WebSocket session');
  assert.strictEqual(sequential.channels[0].sent.length, 28,
    'fourteen turns should send fourteen speech.config/SSML pairs over the same session');
  assert(sequential.owner._logLines.some(line => line.includes("DIRECT EDGE SYNTHESIS SUCCESS")));
  sequential.engine.closeAllSessions();

  const core = coreSource;
  const overlay = fs.readFileSync(root + '/chrome/content/overlay.xul', 'utf8');
  assert(!/tts\.webextools\.org/i.test(core + source + overlay), 'no proxy endpoint may remain in runtime code');
  assert(!/\bfetch\s*\(|XMLHttpRequest/.test(core + source), 'proxy HTTP transports must be removed');
  assert(overlay.includes('chrome://moonvoice/content/edge-tts.js'));
  assert(!/MIN_REQUEST_INTERVAL_MS|MAX_CONNECTIONS_PER_WINDOW|RATE_LIMIT_DEFAULT_COOLDOWN_MS/.test(source),
    'the old artificial per-connection pacing strategy must be removed');

  console.log('Direct Edge TTS WebSocket synthesis and binary audio assembly test: OK');
  console.log('Persistent WebSocket reuse across multiple SSML turns: OK');
  console.log('Single-session queue, serial prefetch and persistent-session reuse: OK');
  console.log('Sec-MS-GEC v2 verified vector and five-minute token cache: OK');
  console.log('Direct request headers, LoadInfo and observer cleanup: OK');
  console.log('HTTP 503 retry, HTTP 403 no-retry and HTTP 429 Edge-like recovery: OK');
  console.log('Retry-After handling, repeated-429 escalation and strict FIFO retry order: OK');
  console.log('Bounded in-memory MP3 cache and synthesis-key integrity: OK');
  console.log('WebSocket cancellation, idle expiry and session cleanup: OK');
  console.log('Fourteen sequential chunks reuse one WebSocket: OK');
  console.log('No proxy/Fetch/XHR transport regression test: OK');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
