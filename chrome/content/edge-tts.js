/* SPDX-License-Identifier: GPL-3.0-only */
/* Direct Microsoft Edge Read Aloud-compatible TTS transport for Pale Moon/UXP. */
var MoonVoiceEdgeTTS = {
  ENDPOINT_BASE: "wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1",
  OCP_APIM_SUBSCRIPTION_KEY: "6A5AA1D4EAFF4E9FB37E23D68491D6F4",
  SEC_MS_GEC_VERSION: "2-159.0.4402.55",
  ORIGIN: "chrome://moonvoice",
  EDGE_USER_AGENT: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0",
  OUTPUT_FORMAT: "audio-24khz-48kbitrate-mono-mp3",
  REQUEST_TIMEOUT_MS: 120000,
  HANDSHAKE_TIMEOUT_MS: 20000,
  MAX_RETRIES: 3,
  RETRY_INITIAL_DELAY_MS: 1000,

  // Experimental single-session mode: reuse one WebSocket for all turns.
  MAX_SESSIONS: 1,
  SESSION_IDLE_TIMEOUT_MS: 30000,
  SESSION_MAX_AGE_MS: 240000,

  // Observed native Edge 159 recovery pattern: a quick retry, then a
  // longer wait after a second consecutive HTTP 429.
  RATE_LIMIT_FIRST_RETRY_MS: 250,
  RATE_LIMIT_BASE_COOLDOWN_MS: 22500,
  RATE_LIMIT_MAX_COOLDOWN_MS: 90000,

  // Small in-memory LRU cache; audio is never written to disk.
  CACHE_MAX_BYTES: 16 * 1024 * 1024,
  CACHE_MAX_ENTRIES: 96,
  _audioCache: {},
  _audioCacheBytes: 0,
  _audioCacheEntries: 0,
  _audioCacheClock: 0,

  _sessions: [],
  _pendingJobs: [],
  _jobSequence: 0,
  _queueTimer: null,
  _dispatching: false,
  _rateLimitStreak: 0,
  _secMsGecCacheBucket: null,
  _secMsGecCacheValue: null,

  _now: function() {
    return Date.now();
  },

  _parseRetryAfter: function(value, now, milliseconds) {
    if (value == null || value === '') return 0;
    var numeric = Number(value);
    if (isFinite(numeric) && numeric >= 0) {
      return milliseconds ? numeric : numeric * 1000;
    }
    if (!milliseconds) {
      var date = Date.parse(value);
      if (isFinite(date) && date > now) return date - now;
    }
    return 0;
  },

  _noteRateLimit: function(owner, index, retryAfterMs) {
    this._rateLimitStreak++;
    var fallback = this._rateLimitStreak === 1 ? this.RATE_LIMIT_FIRST_RETRY_MS :
      Math.min(this.RATE_LIMIT_MAX_COOLDOWN_MS,
        this.RATE_LIMIT_BASE_COOLDOWN_MS * Math.pow(2, this._rateLimitStreak - 2));
    var delay = retryAfterMs > 0 ? Math.max(retryAfterMs, fallback) : fallback;
    this._log(owner, "DIRECT EDGE RATE LIMIT | chunk " + (index + 1) +
      " | cooldown=" + delay + " ms | consecutive=" + this._rateLimitStreak);
    return delay;
  },

  _noteHandshakeSuccess: function(owner, index) {
    if (this._rateLimitStreak) {
      this._log(owner, "DIRECT EDGE RATE LIMIT CLEARED | successful WebSocket handshake on chunk " + (index + 1));
    }
    this._rateLimitStreak = 0;
  },

  _noteSynthesisSuccess: function(owner, index) {
    this._log(owner, "DIRECT EDGE SYNTHESIS SUCCESS | chunk " + (index + 1));
  },

  _getSecMsGecV2: function() {
    var now = this._now();
    var bucket = Math.floor(now / 300000);
    if (this._secMsGecCacheBucket !== bucket || !this._secMsGecCacheValue) {
      this._secMsGecCacheBucket = bucket;
      this._secMsGecCacheValue = this._generateSecMsGecV2(now / 1000);
    }
    return this._secMsGecCacheValue;
  },

  _cacheSignature: function(options) {
    var voice = options.voice && options.voice.shortName ? options.voice.shortName : '';
    return [this.OUTPUT_FORMAT, voice, Number(options.rate) || 0,
      Number(options.pitch) || 0, Number(options.volume) || 0,
      String(options.text || '')].join("\u0000");
  },

  _cacheKey: function(signature) {
    var first = 2166136261;
    var second = 0x9E3779B9;
    for (var i = 0; i < signature.length; i++) {
      var code = signature.charCodeAt(i);
      first = Math.imul(first ^ code, 16777619) >>> 0;
      second = Math.imul(second ^ ((code + i) & 65535), 2246822519) >>> 0;
    }
    return "mv1-" + signature.length + "-" + first.toString(16) + "-" + second.toString(16);
  },

  _getCachedAudio: function(options, owner, index) {
    var signature = this._cacheSignature(options);
    var key = this._cacheKey(signature);
    var entry = this._audioCache[key];
    if (!entry) return null;
    if (entry.signature !== signature) {
      this._removeCacheEntry(key);
      return null;
    }
    entry.lastUsed = ++this._audioCacheClock;
    this._log(owner, "DIRECT EDGE CACHE HIT | chunk " + (index + 1) +
      " | " + entry.size + " bytes | memory cache");
    return entry.blob;
  },

  _removeCacheEntry: function(key) {
    var entry = this._audioCache[key];
    if (!entry) return;
    this._audioCacheBytes = Math.max(0, this._audioCacheBytes - entry.size);
    this._audioCacheEntries = Math.max(0, this._audioCacheEntries - 1);
    delete this._audioCache[key];
  },

  _storeCachedAudio: function(options, blob, owner, index) {
    var size = blob && typeof blob.size === 'number' ? blob.size : 0;
    if (!size || size > this.CACHE_MAX_BYTES) return;
    var signature = this._cacheSignature(options);
    var key = this._cacheKey(signature);
    if (this._audioCache[key]) this._removeCacheEntry(key);

    while (this._audioCacheEntries >= this.CACHE_MAX_ENTRIES ||
           this._audioCacheBytes + size > this.CACHE_MAX_BYTES) {
      var oldestKey = null;
      var oldestUse = Infinity;
      for (var candidate in this._audioCache) {
        if (Object.prototype.hasOwnProperty.call(this._audioCache, candidate) &&
            this._audioCache[candidate].lastUsed < oldestUse) {
          oldestUse = this._audioCache[candidate].lastUsed;
          oldestKey = candidate;
        }
      }
      if (oldestKey === null) break;
      this._removeCacheEntry(oldestKey);
    }

    this._audioCache[key] = {
      signature: signature,
      blob: blob,
      size: size,
      lastUsed: ++this._audioCacheClock
    };
    this._audioCacheBytes += size;
    this._audioCacheEntries++;
    this._log(owner, "DIRECT EDGE CACHE STORE | chunk " + (index + 1) +
      " | " + size + " bytes | entries=" + this._audioCacheEntries +
      " | total=" + this._audioCacheBytes + " bytes");
  },

  _log: function(owner, message) {
    try {
      if (owner && typeof owner._log === "function") owner._log(message);
    } catch (e) {}
  },

  createRequest: function(owner, index, token, options) {
    var self = this;
    var resolvePromise = null;
    var rejectPromise = null;
    var request = {
      promise: null,
      _settled: false,
      _cancelled: false,
      _job: null,
      abort: function() {}
    };

    request.promise = new Promise(function(resolve, reject) {
      resolvePromise = resolve;
      rejectPromise = reject;
    });

    var job = {
      owner: owner,
      index: index,
      token: token,
      options: options,
      request: request,
      order: ++self._jobSequence,
      state: "queued",
      attemptCount: 0,
      nextRetryAt: 0,
      session: null,
      timeoutId: null,
      audioParts: [],
      audioBytes: 0,
      turnEnded: false,
      finish: null
    };
    request._job = job;

    job.finish = function(error, blob) {
      if (request._settled) return;
      request._settled = true;
      if (job.timeoutId !== null) {
        try { window.clearTimeout(job.timeoutId); } catch (e) {}
        job.timeoutId = null;
      }
      self._removePendingJob(job);
      try {
        if (owner && owner._activeRequests && owner._activeRequests[index] === request) {
          owner._activeRequests[index] = null;
        }
      } catch (e2) {}
      if (error) rejectPromise(error);
      else resolvePromise(blob);
    };

    request.abort = function() {
      if (request._settled) return;
      request._cancelled = true;
      self._removePendingJob(job);
      if (job.session) self._dropSession(job.session, 1000, "Cancelled");
      job.finish(new Error("Cancelled"));
      self._dispatchQueue();
    };

    var cachedBlob = self._getCachedAudio(options, owner, index);
    if (cachedBlob) {
      Promise.resolve().then(function() { job.finish(null, cachedBlob); });
    } else {
      self._pendingJobs.push(job);
      Promise.resolve().then(function() { self._dispatchQueue(); });
    }
    return request;
  },

  _removePendingJob: function(job) {
    for (var i = this._pendingJobs.length - 1; i >= 0; i--) {
      if (this._pendingJobs[i] === job) this._pendingJobs.splice(i, 1);
    }
  },

  _nextQueuedJob: function(ignoreRetryTime) {
    var now = this._now();

    // With one transport session, preserve original request order across
    // retries. A later chunk must not open a new connection while an earlier
    // chunk is waiting for its HTTP 429 cooldown to expire.
    if (this.MAX_SESSIONS === 1) {
      var first = null;
      for (var single = 0; single < this._pendingJobs.length; single++) {
        var queued = this._pendingJobs[single];
        if (!queued || queued.request._settled || queued.request._cancelled) continue;
        if (!queued.owner || queued.token !== queued.owner._runToken) {
          this._removePendingJob(queued);
          queued.finish(new Error("Cancelled"));
          single--;
          continue;
        }
        if (!first || queued.order < first.order) first = queued;
      }
      if (!first) return null;
      return ignoreRetryTime || first.nextRetryAt <= now ? first : null;
    }

    for (var i = 0; i < this._pendingJobs.length; i++) {
      var job = this._pendingJobs[i];
      if (!job || job.request._settled || job.request._cancelled) continue;
      if (!job.owner || job.token !== job.owner._runToken) {
        this._removePendingJob(job);
        job.finish(new Error("Cancelled"));
        i--;
        continue;
      }
      if (ignoreRetryTime || job.nextRetryAt <= now) return job;
    }
    return null;
  },

  _liveSessionCount: function() {
    var count = 0;
    for (var i = 0; i < this._sessions.length; i++) {
      if (!this._sessions[i].disposed) count++;
    }
    return count;
  },

  _hasConnectingSession: function() {
    for (var i = 0; i < this._sessions.length; i++) {
      if (!this._sessions[i].disposed && this._sessions[i].state === "connecting") return true;
    }
    return false;
  },

  _findIdleSession: function() {
    var now = this._now();
    var selected = null;
    for (var i = this._sessions.length - 1; i >= 0; i--) {
      var session = this._sessions[i];
      if (!session || session.disposed) continue;
      if (session.state === "idle" && !session.job &&
          now - session.createdAt >= this.SESSION_MAX_AGE_MS) {
        this._dropSession(session, 1000, "Session maximum age reached");
        continue;
      }
      if (session.state === "idle" && !session.job &&
          (!selected || session.lastUsedAt < selected.lastUsedAt)) {
        selected = session;
      }
    }
    return selected;
  },

  _dispatchQueue: function() {
    if (this._dispatching) return;
    this._dispatching = true;
    try {
      while (true) {
        var idleSession = this._findIdleSession();
        if (idleSession) {
          var reusableJob = this._nextQueuedJob(true);
          if (reusableJob) {
            this._removePendingJob(reusableJob);
            idleSession.job = reusableJob;
            reusableJob.session = idleSession;
            this._log(reusableJob.owner, "DIRECT EDGE SESSION REUSE | session=" + idleSession.connectionId +
              " | chunk " + (reusableJob.index + 1));
            this._sendSessionJob(idleSession, reusableJob);
            continue;
          }
        }

        if (this._liveSessionCount() < this.MAX_SESSIONS && !this._hasConnectingSession()) {
          var newJob = this._nextQueuedJob(false);
          if (newJob) {
            this._removePendingJob(newJob);
            this._openSession(newJob);
            continue;
          }
        }
        break;
      }
    } finally {
      this._dispatching = false;
    }
    this._scheduleQueueWake();
  },

  _scheduleQueueWake: function() {
    if (this._queueTimer !== null) {
      try { window.clearTimeout(this._queueTimer); } catch (e) {}
      this._queueTimer = null;
    }
    if (this._liveSessionCount() >= this.MAX_SESSIONS) return;
    var now = this._now();
    var earliest = Infinity;
    for (var i = 0; i < this._pendingJobs.length; i++) {
      var job = this._pendingJobs[i];
      if (job && !job.request._settled && !job.request._cancelled &&
          job.nextRetryAt > now && job.nextRetryAt < earliest) {
        earliest = job.nextRetryAt;
      }
    }
    if (earliest !== Infinity) {
      var self = this;
      this._queueTimer = window.setTimeout(function() {
        self._queueTimer = null;
        self._dispatchQueue();
      }, Math.max(1, earliest - now));
    }
  },

  _openSession: function(job) {
    if (!job || job.request._settled || job.request._cancelled) return;
    if (job.token !== job.owner._runToken) {
      job.finish(new Error("Cancelled"));
      return;
    }
    if (job.attemptCount >= this.MAX_RETRIES + 1) {
      job.finish(job.lastError || new Error("Edge TTS connection retry limit reached."));
      return;
    }

    job.attemptCount++;
    job.state = "connecting";
    var session = {
      owner: job.owner,
      index: job.index,
      job: job,
      state: "connecting",
      createdAt: this._now(),
      lastUsedAt: this._now(),
      connectionId: null,
      uri: null,
      channel: null,
      listener: null,
      observer: null,
      observerService: null,
      observersRegistered: false,
      responseStatus: null,
      retryAfterMs: 0,
      ready: false,
      disposed: false,
      idleTimer: null,
      handshakeTimer: null
    };
    job.session = session;
    this._sessions.push(session);

    var self = this;
    var owner = job.owner;
    var index = job.index;
    session.listener = {
      QueryInterface: function(iid) {
        var Ci = Components.interfaces;
        if (iid.equals(Ci.nsISupports) || iid.equals(Ci.nsIWebSocketListener)) return this;
        throw Components.results.NS_ERROR_NO_INTERFACE;
      },
      onStart: function(context) {
        if (session.disposed) return;
        session.ready = true;
        session.state = "busy";
        if (session.handshakeTimer !== null) {
          try { window.clearTimeout(session.handshakeTimer); } catch (e) {}
          session.handshakeTimer = null;
        }
        self._noteHandshakeSuccess(owner, index);
        self._log(owner, "DIRECT EDGE HANDSHAKE PASS | session=" + session.connectionId +
          " | chunk " + (session.job ? session.job.index + 1 : index + 1) +
          " | attempt=" + (session.job ? session.job.attemptCount : job.attemptCount));
        if (session.job) self._sendSessionJob(session, session.job);
        self._dispatchQueue();
      },
      onMessageAvailable: function(context, message) {
        if (session.disposed) return;
        var parsed = self._parseTextMessage(String(message));
        var path = parsed.headers.path || "(missing)";
        var activeJob = session.job;
        if (!activeJob) {
          self._log(owner, "DIRECT EDGE IDLE RECEIVE | session=" + session.connectionId + " | Path=" + path);
          return;
        }
        if (path === "turn.start") {
          self._log(activeJob.owner, "DIRECT EDGE RECEIVE | chunk " + (activeJob.index + 1) + " | Path=turn.start");
        } else if (path === "response") {
          self._log(activeJob.owner, "DIRECT EDGE RECEIVE | chunk " + (activeJob.index + 1) +
            " | Path=response | body=" + parsed.body.length + " characters");
        } else if (path === "audio.metadata") {
          // Metadata is intentionally not logged per frame to keep diagnostics compact.
        } else if (path === "turn.end") {
          self._log(activeJob.owner, "DIRECT EDGE RECEIVE | chunk " + (activeJob.index + 1) + " | Path=turn.end");
          self._completeSessionJob(session, activeJob);
        } else {
          self._log(activeJob.owner, "DIRECT EDGE RECEIVE | chunk " + (activeJob.index + 1) +
            " | Path=" + path + " | body=" + parsed.body.length + " characters");
        }
      },
      onBinaryMessageAvailable: function(context, message) {
        if (session.disposed) return;
        var activeJob = session.job;
        if (!activeJob) return;
        if (typeof message !== "string" || message.length < 2) {
          self._failSession(session, new Error("Invalid binary WebSocket frame from Edge TTS."), false, 0);
          return;
        }
        var headerLength = ((message.charCodeAt(0) & 255) << 8) |
                           (message.charCodeAt(1) & 255);
        if (headerLength > message.length - 2) {
          self._failSession(session, new Error("Edge TTS binary frame contains an invalid header length."), false, 0);
          return;
        }
        var headerText = message.substring(2, 2 + headerLength);
        var parsed = self._parseTextMessage(headerText);
        var headers = parsed.headers;
        var path = headers.path || "(missing)";
        var contentType = headers["content-type"] || "(none)";
        if (path !== "audio") {
          self._log(activeJob.owner, "DIRECT EDGE BINARY | chunk " + (activeJob.index + 1) + " | Path=" + path);
          return;
        }
        if (contentType !== "audio/mpeg" && contentType !== "(none)") {
          self._failSession(session, new Error("Unexpected Edge TTS audio content type: " + contentType), false, 0);
          return;
        }
        var body = message.substring(2 + headerLength);
        if (!body.length) return;
        var part = new Uint8Array(body.length);
        for (var b = 0; b < body.length; b++) part[b] = message.charCodeAt(2 + headerLength + b) & 255;
        activeJob.audioParts.push(part);
        activeJob.audioBytes += part.length;
        if (activeJob.audioParts.length === 1 || activeJob.audioParts.length % 50 === 0) {
          self._log(activeJob.owner, "DIRECT EDGE AUDIO FRAME | chunk " + (activeJob.index + 1) +
            " | #" + activeJob.audioParts.length + " | " + activeJob.audioBytes + " bytes total");
        }
      },
      onAcknowledge: function(context, size) {
        if (!session.disposed && session.job) {
          self._log(session.job.owner, "DIRECT EDGE ACK | chunk " + (session.job.index + 1) + " | " + size + " bytes");
        }
      },
      onServerClose: function(context, code, reason) {
        if (session.disposed) return;
        self._log(owner, "DIRECT EDGE SERVER CLOSE | session=" + session.connectionId +
          " | code=" + code + " | reason=" + reason);
        if (session.job) {
          self._failSession(session, new Error("Edge TTS closed the WebSocket before the active turn completed."), true, self.RETRY_INITIAL_DELAY_MS);
        } else {
          self._dropSession(session, null, null);
          self._dispatchQueue();
        }
      },
      onStop: function(context, statusCode) {
        if (session.disposed) return;
        if (!session.job) {
          self._dropSession(session, null, null);
          self._dispatchQueue();
          return;
        }
        var activeJob = session.job;
        var status = session.responseStatus;
        var detail = status ? "HTTP " + status :
          "nsresult=0x" + (statusCode >>> 0).toString(16);
        var retryable = status === null || status === 0 || status === 429 ||
          status >= 500 || (status < 400 && session.ready);
        var retryDelay = null;
        if (status === 429) retryDelay = self._noteRateLimit(activeJob.owner, activeJob.index, session.retryAfterMs || 0);
        self._failSession(session,
          new Error("Edge TTS WebSocket stopped before turn.end (" + detail + ")."),
          retryable, retryDelay);
      }
    };

    try {
      session.connectionId = this._randomHex(16);
      var url = this.ENDPOINT_BASE +
        "?Ocp-Apim-Subscription-Key=" + this.OCP_APIM_SUBSCRIPTION_KEY +
        "&Sec-MS-GEC=" + this._getSecMsGecV2() +
        "&Sec-MS-GEC-Version=" + encodeURIComponent(this.SEC_MS_GEC_VERSION) +
        "&ConnectionId=" + session.connectionId;
      var io = Components.classes["@mozilla.org/network/io-service;1"]
        .getService(Components.interfaces.nsIIOService);
      session.uri = io.newURI(url, null, null);
      session.channel = this._createChannel(session.uri);
      this._initLoadInfo(session.channel);
      this._registerSessionObservers(session);
      session.handshakeTimer = window.setTimeout(function() {
        if (!session.disposed && !session.ready) {
          self._failSession(session, new Error("Edge TTS WebSocket handshake timed out."), true, self.RETRY_INITIAL_DELAY_MS);
        }
      }, this.HANDSHAKE_TIMEOUT_MS);
      this._log(owner, "DIRECT EDGE CONNECT | session=" + session.connectionId +
        " | chunk " + (index + 1) + " | attempt=" + job.attemptCount +
        " | active sessions=" + this._liveSessionCount() + "/" + this.MAX_SESSIONS);
      session.channel.asyncOpen(
        session.uri,
        this.ORIGIN,
        this._innerWindowID(),
        session.listener,
        null
      );
    } catch (setupError) {
      this._failSession(session, new Error("Could not open direct Edge TTS WebSocket: " + setupError), true,
        this.RETRY_INITIAL_DELAY_MS * Math.pow(2, job.attemptCount - 1));
    }
  },

  _sendSessionJob: function(session, job) {
    if (!session || session.disposed || !session.ready || !job ||
        job.request._settled || job.request._cancelled || session.job !== job) return;
    if (session.idleTimer !== null) {
      try { window.clearTimeout(session.idleTimer); } catch (e) {}
      session.idleTimer = null;
    }
    session.state = "busy";
    session.lastUsedAt = this._now();
    job.state = "active";
    job.audioParts = [];
    job.audioBytes = 0;
    job.turnEnded = false;
    var self = this;
    job.timeoutId = window.setTimeout(function() {
      if (!session.disposed && session.job === job) {
        self._failSession(session, new Error("Edge TTS timed out on chunk " + (job.index + 1) + "."), true,
          self.RETRY_INITIAL_DELAY_MS * Math.pow(2, Math.max(0, job.attemptCount - 1)));
      }
    }, this.REQUEST_TIMEOUT_MS);

    try {
      var timestamp = this._edgeTimestamp();
      var requestId = this._randomHex(16);
      var config = this._buildSpeechConfig(timestamp);
      var ssml = this._buildSsml(
        requestId,
        timestamp,
        job.options.text,
        job.options.voice,
        job.options.rate,
        job.options.pitch,
        job.options.volume
      );
      this._log(job.owner, "DIRECT EDGE SEND | session=" + session.connectionId +
        " | chunk " + (job.index + 1) + " | Path=speech.config | " + config.length + " characters");
      this._log(job.owner, "DIRECT EDGE SEND | session=" + session.connectionId +
        " | chunk " + (job.index + 1) + " | Path=ssml | RequestId=new | voice=" +
        job.options.voice.shortName + " | text=" + String(job.options.text || "").length + " characters");
      session.channel.sendMsg(config);
      session.channel.sendMsg(ssml);
    } catch (sendError) {
      this._failSession(session, new Error("XPCOM WebSocket sendMsg failed: " + sendError), true,
        this.RETRY_INITIAL_DELAY_MS * Math.pow(2, Math.max(0, job.attemptCount - 1)));
    }
  },

  _completeSessionJob: function(session, job) {
    if (!session || session.disposed || session.job !== job || job.request._settled) return;
    job.turnEnded = true;
    if (!job.audioBytes || !job.audioParts.length) {
      this._failSession(session, new Error("Microsoft Edge TTS returned turn.end without audio."), false, 0);
      return;
    }

    try {
      if (job.timeoutId !== null) {
        try { window.clearTimeout(job.timeoutId); } catch (e) {}
        job.timeoutId = null;
      }
      var bytes = new Uint8Array(job.audioBytes);
      var offset = 0;
      for (var p = 0; p < job.audioParts.length; p++) {
        bytes.set(job.audioParts[p], offset);
        offset += job.audioParts[p].length;
      }
      var blob = new Blob([bytes], {type: "audio/mpeg"});
      this._log(job.owner, "DIRECT EDGE AUDIO | session=" + session.connectionId +
        " | chunk " + (job.index + 1) + " | " + bytes.length + " bytes | " + job.audioParts.length + " frames");
      try {
        this._storeCachedAudio(job.options, blob, job.owner, job.index);
      } catch (cacheError) {
        this._log(job.owner, "DIRECT EDGE CACHE WARNING | " + cacheError);
      }
      this._noteSynthesisSuccess(job.owner, job.index);

      session.job = null;
      session.state = "idle";
      session.lastUsedAt = this._now();
      job.session = null;
      job.finish(null, blob);

      if (session.createdAt + this.SESSION_MAX_AGE_MS <= this._now()) {
        this._dropSession(session, 1000, "Session lifetime reached");
      } else {
        this._armIdleTimer(session);
      }
      this._dispatchQueue();
    } catch (e) {
      this._failSession(session, new Error("Could not assemble Edge TTS audio: " + e), false, 0);
    }
  },

  _retryJob: function(job, error, retryable, retryDelayMs) {
    if (!job || job.request._settled) return;
    if (job.request._cancelled || !job.owner || job.token !== job.owner._runToken) {
      job.finish(new Error("Cancelled"));
      return;
    }
    job.lastError = error;
    if (!retryable || job.attemptCount >= this.MAX_RETRIES + 1) {
      job.finish(error);
      return;
    }
    var delay = typeof retryDelayMs === "number" && retryDelayMs >= 0 ? retryDelayMs :
      this.RETRY_INITIAL_DELAY_MS * Math.pow(2, Math.max(0, job.attemptCount - 1));
    job.state = "queued";
    job.nextRetryAt = this._now() + delay;
    if (this._pendingJobs.indexOf(job) < 0) this._pendingJobs.push(job);
    this._log(job.owner, "DIRECT EDGE RETRY | chunk " + (job.index + 1) +
      " | next connection attempt " + (job.attemptCount + 1) + "/" + (this.MAX_RETRIES + 1) +
      " | waiting " + delay + " ms");
  },

  _failSession: function(session, error, retryable, retryDelayMs) {
    if (!session || session.disposed) return;
    var job = session.job;
    this._dropSession(session, 1000, "Session retired after failed turn");
    if (job && !job.request._settled) this._retryJob(job, error, retryable, retryDelayMs);
    this._dispatchQueue();
  },

  _dropSession: function(session, closeCode, reason) {
    if (!session || session.disposed) return null;
    this._log(session.owner, "DIRECT EDGE SESSION CLOSE | session=" + session.connectionId +
      " | reason=" + (reason || "remote close"));
    session.disposed = true;
    session.state = "closed";
    var job = session.job;
    if (session.idleTimer !== null) {
      try { window.clearTimeout(session.idleTimer); } catch (e) {}
      session.idleTimer = null;
    }
    if (session.handshakeTimer !== null) {
      try { window.clearTimeout(session.handshakeTimer); } catch (e2) {}
      session.handshakeTimer = null;
    }
    if (job && job.timeoutId !== null) {
      try { window.clearTimeout(job.timeoutId); } catch (e3) {}
      job.timeoutId = null;
    }
    if (job) job.session = null;
    session.job = null;
    this._removeSessionObservers(session);
    if (closeCode !== null && session.channel) {
      try { session.channel.close(closeCode, reason || "MoonVoice session closed"); } catch (e4) {}
    }
    session.channel = null;
    for (var i = this._sessions.length - 1; i >= 0; i--) {
      if (this._sessions[i] === session) this._sessions.splice(i, 1);
    }
    return job;
  },

  _armIdleTimer: function(session) {
    if (!session || session.disposed || session.job || session.state !== "idle") return;
    if (session.idleTimer !== null) {
      try { window.clearTimeout(session.idleTimer); } catch (e) {}
    }
    var self = this;
    session.idleTimer = window.setTimeout(function() {
      session.idleTimer = null;
      if (!session.disposed && !session.job && session.state === "idle") {
        self._log(session.owner, "DIRECT EDGE SESSION IDLE CLOSE | session=" + session.connectionId +
          " | idle=" + self.SESSION_IDLE_TIMEOUT_MS + " ms");
        self._dropSession(session, 1000, "Idle timeout");
        self._dispatchQueue();
      }
    }, this.SESSION_IDLE_TIMEOUT_MS);
  },

  closeAllSessions: function(owner, reason) {
    var sessions = this._sessions.slice();
    for (var i = 0; i < sessions.length; i++) {
      var session = sessions[i];
      if (owner && session.owner !== owner) continue;
      var job = this._dropSession(session, 1000, reason || "Queue finished");
      if (job && !job.request._settled) job.finish(new Error("Cancelled"));
    }
    for (var j = this._pendingJobs.length - 1; j >= 0; j--) {
      var pending = this._pendingJobs[j];
      if (!owner || pending.owner === owner) {
        this._pendingJobs.splice(j, 1);
        if (!pending.request._settled) pending.finish(new Error("Cancelled"));
      }
    }
    if (this._queueTimer !== null) {
      try { window.clearTimeout(this._queueTimer); } catch (e) {}
      this._queueTimer = null;
    }
  },

  _registerSessionObservers: function(session) {
    var self = this;
    var Ci = Components.interfaces;
    var observerService = Components.classes["@mozilla.org/observer-service;1"]
      .getService(Ci.nsIObserverService);
    session.observerService = observerService;
    session.observer = {
      QueryInterface: function(iid) {
        if (iid.equals(Ci.nsISupports) || iid.equals(Ci.nsIObserver)) return this;
        throw Components.results.NS_ERROR_NO_INTERFACE;
      },
      observe: function(subject, topic) {
        var httpChannel;
        try { httpChannel = subject.QueryInterface(Ci.nsIHttpChannel); }
        catch (e) { return; }
        try {
          var uri = httpChannel.URI;
          if (!uri || uri.host !== "api.msedgeservices.com" ||
              uri.filePath !== "/tts/cognitiveservices/websocket/v1" ||
              !uri.query || uri.query.indexOf("ConnectionId=" + session.connectionId) === -1) return;
        } catch (e2) { return; }

        if (topic === "http-on-modify-request") {
          try {
            httpChannel.setRequestHeader("User-Agent", self.EDGE_USER_AGENT, false);
            httpChannel.setRequestHeader("Cache-Control", "no-cache", false);
            httpChannel.setRequestHeader("Pragma", "no-cache", false);
            self._log(session.owner, "DIRECT EDGE USER-AGENT | Edge 159 applied to this WebSocket request only");
          } catch (headerError) {
            self._log(session.owner, "DIRECT EDGE HEADER WARNING | " + headerError);
          }
        } else if (topic === "http-on-examine-response") {
          try {
            session.responseStatus = httpChannel.responseStatus;
            if (session.responseStatus === 429) {
              var retryAfter = "";
              var retryAfterMs = "";
              try { retryAfter = httpChannel.getResponseHeader("Retry-After"); } catch (retryAfterError) {}
              try { retryAfterMs = httpChannel.getResponseHeader("X-MS-Retry-After-Ms"); } catch (retryAfterMsError) {}
              var now = self._now();
              session.retryAfterMs = Math.max(
                self._parseRetryAfter(retryAfter, now, false),
                self._parseRetryAfter(retryAfterMs, now, true)
              );
              if (session.retryAfterMs > 0) {
                self._log(session.owner, "DIRECT EDGE RETRY-AFTER | " + session.retryAfterMs + " ms");
              } else {
                self._log(session.owner, "DIRECT EDGE RETRY-AFTER | not provided; using Edge-observed retry schedule");
              }
            }
            self._log(session.owner, "DIRECT EDGE HTTP RESPONSE | session=" + session.connectionId +
              " | status=" + httpChannel.responseStatus + " " + httpChannel.responseStatusText);
          } catch (statusError) {
            self._log(session.owner, "DIRECT EDGE HTTP RESPONSE | status unavailable: " + statusError);
          }
          self._removeSessionObservers(session);
        }
      }
    };
    observerService.addObserver(session.observer, "http-on-modify-request", false);
    try {
      observerService.addObserver(session.observer, "http-on-examine-response", false);
      session.observersRegistered = true;
    } catch (e) {
      try { observerService.removeObserver(session.observer, "http-on-modify-request"); } catch (ignored) {}
      throw e;
    }
  },

  _removeSessionObservers: function(session) {
    if (!session || !session.observersRegistered || !session.observerService || !session.observer) return;
    try { session.observerService.removeObserver(session.observer, "http-on-modify-request"); } catch (e1) {}
    try { session.observerService.removeObserver(session.observer, "http-on-examine-response"); } catch (e2) {}
    session.observersRegistered = false;
  },

  _createChannel: function(uri) {
    if (!uri || uri.scheme !== "wss") throw new Error("Expected a wss URI.");
    var Ci = Components.interfaces;
    var contract = Components.classes["@mozilla.org/network/protocol;1?name=wss"];
    if (!contract) throw new Error("The WSS protocol contract is unavailable.");
    return contract.createInstance(Ci.nsIWebSocketChannel);
  },

  _getSystemPrincipal: function() {
    var Ci = Components.interfaces;
    var ssm = Components.classes["@mozilla.org/scriptsecuritymanager;1"]
      .getService(Ci.nsIScriptSecurityManager);
    var principal = ssm.getSystemPrincipal();
    if (!principal) throw new Error("Could not obtain the system principal.");
    return principal;
  },

  _initLoadInfo: function(channel) {
    var Ci = Components.interfaces;
    if (!Ci.nsILoadInfo || !Ci.nsIContentPolicy || typeof channel.initLoadInfo !== "function") {
      throw new Error("Required LoadInfo interfaces or initLoadInfo() are unavailable.");
    }
    channel.initLoadInfo(
      null,
      this._getSystemPrincipal(),
      null,
      Ci.nsILoadInfo.SEC_ALLOW_CROSS_ORIGIN_DATA_IS_NULL,
      Ci.nsIContentPolicy.TYPE_WEBSOCKET
    );
    if (!channel.loadInfo) throw new Error("WebSocket LoadInfo initialization failed.");
  },

  _innerWindowID: function() {
    try {
      var utils = window.QueryInterface(Components.interfaces.nsIInterfaceRequestor)
        .getInterface(Components.interfaces.nsIDOMWindowUtils);
      if (typeof utils.currentInnerWindowID === "number") return utils.currentInnerWindowID;
    } catch (e) {}
    return 0;
  },

  _randomHex: function(byteCount) {
    var Ci = Components.interfaces;
    var rng = Components.classes["@mozilla.org/security/random-generator;1"]
      .createInstance(Ci.nsIRandomGenerator);
    var bytes = rng.generateRandomBytes(byteCount);
    var out = "";
    for (var i = 0; i < byteCount; i++) {
      var h = (bytes[i] & 255).toString(16);
      out += h.length < 2 ? "0" + h : h;
    }
    return out;
  },

  _mul32: function(a, b) {
    return Math.imul(a, b) >>> 0;
  },

  _add32: function(a, b) {
    return (a + b) >>> 0;
  },

  _rol16: function(value) {
    value = value >>> 0;
    return ((value << 16) | (value >>> 16)) >>> 0;
  },

  _hexLE32: function(value) {
    value = value >>> 0;
    function b(n) {
      var s = (n & 255).toString(16).toUpperCase();
      return s.length < 2 ? "0" + s : s;
    }
    return b(value) + b(value >>> 8) + b(value >>> 16) + b(value >>> 24);
  },

  _sha256DigestV2: function(data) {
    // Microsoft Sec-MS-GEC v2 uses a modified SHA-256 construction.
    // This is a direct JavaScript port of the verified edge-tts implementation.
    var INITIAL = [
      0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A,
      0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19
    ];
    var STATE = [
      0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A,
      0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2
    ];
    var SCHEDULE = [
      0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA,
      0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6,
      0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33,
      0xD258B060, 0x72766564
    ];
    var K = [
      0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5,
      0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
      0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3,
      0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
      0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC,
      0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
      0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7,
      0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
      0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13,
      0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
      0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3,
      0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
      0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5,
      0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
      0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208,
      0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2
    ];
    var BLOCK_K = K.slice(0);
    BLOCK_K[14] = 0xC9DC06A7;

    function rotr(x, n) {
      x = x >>> 0;
      return ((x >>> n) | (x << (32 - n))) >>> 0;
    }
    function sigma0(x) {
      return (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) >>> 0;
    }
    function sigma1(x) {
      return (rotr(x, 17) ^ rotr(x, 19) ^ (x >>> 10)) >>> 0;
    }
    function expand(words, firstWord) {
      for (var i = firstWord; i < 64; i++) {
        var x = words[i - 2] >>> 0;
        var y = words[i - 15] >>> 0;
        words.push((sigma1(x) + words[i - 7] + sigma0(y) +
          words[i - 16]) >>> 0);
      }
    }
    function rounds(state, words, firstRound) {
      var a = state[0] >>> 0;
      var b = state[1] >>> 0;
      var c = state[2] >>> 0;
      var d = state[3] >>> 0;
      var e = state[4] >>> 0;
      var f = state[5] >>> 0;
      var g = state[6] >>> 0;
      var h = state[7] >>> 0;
      var constants = firstRound === 14 ? BLOCK_K : K;

      for (var i = firstRound; i < 64; i++) {
        var big1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
        var choose = ((e & f) ^ (~e & g)) >>> 0;
        var t1 = (h + big1 + choose + constants[i] + words[i]) >>> 0;
        var big0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
        var majority = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
        var t2 = (big0 + majority) >>> 0;

        var nextA = (t1 + t2) >>> 0;
        var nextE = (d + t1) >>> 0;
        h = g; g = f; f = e; e = nextE;
        d = c; c = b; b = a; a = nextA;
      }
      return [a, b, c, d, e, f, g, h];
    }

    if (!data || data.length < 7) {
      throw new Error("Sec-MS-GEC v2 input must contain at least seven bytes.");
    }

    // The first SHA-256 block begins with Microsoft's fixed 57-byte prefix.
    // The first seven token bytes are folded into its final two words.
    var words = [];
    for (var z = 0; z < 14; z++) words.push(0);
    words.push(((data[0] << 16) | (data[1] << 8) | data[2]) >>> 0);
    words.push(((data[3] << 24) | (data[4] << 16) |
      (data[5] << 8) | data[6]) >>> 0);

    for (var wi = 16; wi < 30; wi++) {
      var value = SCHEDULE[wi - 16];
      if (wi - 2 >= 14) {
        var s1 = sigma1(words[wi - 2]);
        value += wi === 16 ? (s1 ^ 0x000B92C0) : s1;
      }
      if (wi - 7 >= 14) value += words[wi - 7];
      if (wi - 15 >= 14) {
        var s0 = sigma0(words[wi - 15]);
        value += wi === 29 ? (s0 ^ 0x059C0B80) : s0;
      }
      words.push(value >>> 0);
    }

    words.push((sigma1(words[28]) + words[23] + sigma0(words[15]) +
      words[14] + 0xC9DC06A7 - K[14]) >>> 0);
    expand(words, 31);

    var working = rounds(STATE, words, 14);
    var state = [];
    for (var si = 0; si < 8; si++) {
      state.push((INITIAL[si] + working[si]) >>> 0);
    }

    // Continue SHA-256 with the remainder of the message and its padding.
    var totalLength = 57 + data.length;
    var padded = data.slice(7);
    padded.push(0x80);
    var zeroCount = ((55 - totalLength) % 64 + 64) % 64;
    for (var pz = 0; pz < zeroCount; pz++) padded.push(0);

    var bitLength = totalLength * 8;
    for (var shift = 56; shift >= 0; shift -= 8) {
      padded.push((Math.floor(bitLength / Math.pow(2, shift)) & 255) >>> 0);
    }

    for (var offset = 0; offset < padded.length; offset += 64) {
      var blockWords = [];
      for (var bw = 0; bw < 16; bw++) {
        var pos = offset + bw * 4;
        blockWords.push(((padded[pos] << 24) |
          (padded[pos + 1] << 16) |
          (padded[pos + 2] << 8) |
          padded[pos + 3]) >>> 0);
      }
      expand(blockWords, 16);
      working = rounds(state, blockWords, 0);
      for (var si2 = 0; si2 < 8; si2++) {
        state[si2] = (state[si2] + working[si2]) >>> 0;
      }
    }

    var digest = [];
    for (var di = 0; di < 8; di++) {
      var v = state[di] >>> 0;
      digest.push((v >>> 24) & 255, (v >>> 16) & 255,
        (v >>> 8) & 255, v & 255);
    }
    return digest;
  },

  _generateSecMsGecV2: function(unixTimestamp) {
    if (typeof Math.imul !== "function") {
      throw new Error("Math.imul is unavailable; cannot calculate Sec-MS-GEC v2.");
    }

    // Keep the floating-point tick conversion identical to edge-tts.
    // Replacing it with integer arithmetic can change the signed input.
    var unixSeconds = typeof unixTimestamp === "number" ?
      unixTimestamp : Date.now() / 1000;
    var ticks = unixSeconds + 11644473600;
    ticks -= ticks % 300;
    ticks *= 1e9 / 100;
    var source = ticks.toFixed(0) + this.OCP_APIM_SUBSCRIPTION_KEY;

    var dataBytes = [];
    for (var d = 0; d < source.length; d++) {
      dataBytes.push(source.charCodeAt(d));
    }

    var digest = this._sha256DigestV2(dataBytes);
    var shaHex = "";
    for (var h = 0; h < digest.length; h++) {
      var hs = digest[h].toString(16).toUpperCase();
      shaHex += hs.length < 2 ? "0" + hs : hs;
    }

    var keyA = (digest[0] | (digest[1] << 8) |
      (digest[2] << 16) | (digest[3] << 24)) >>> 0;
    var keyB = (digest[4] | (digest[5] << 8) |
      (digest[6] << 16) | (digest[7] << 24)) >>> 0;
    keyA = (keyA | 1) >>> 0;
    keyB = (keyB | 1) >>> 0;

    var coefficients = [
      [0xE82E91B1, 0xB32700D0],
      [0x44DE24C6, 0x88DFF51D],
      [0x3BEB65BC, 0x29514038],
      [0xC89C5933, 0xB328CBDF],
      [0x8D1EC211, 0xD405B4D5],
      [0x314EF5D5, 0x26E55F3C],
      [0xE92491B1, 0x607801C6],
      [0xF0A5B9D5, 0x82B2C1FB],
      [0x06064CF3, 0xFA51A3DA],
      [0xDA79FA60, 0x207CC464],
      [0xBED20560, 0x3C3C74F3],
      [0x89F9C9F8, 0xD2D14B61],
      [0x35FA38C6, 0xBB04A2C1],
      [0xCB49E3C6, 0xC5626167]
    ];
    var factor = 0x82893933;
    var adj0 = 0xF2F90B1A;
    var adj1 = 0x0B1A0000;
    var factors = [
      this._mul32(keyA, factor),
      this._mul32(keyB, factor)
    ];
    var terms = [];
    var offsets = [];
    for (var c = 0; c < coefficients.length; c++) {
      terms.push(this._mul32(coefficients[c][0], factors[c % 2]));
      offsets.push(coefficients[c][1] >>> 0);
    }

    var wordsBytes = [0].concat(dataBytes);
    while (wordsBytes.length % 4) wordsBytes.push(0);
    if (((wordsBytes.length / 4) % 2) !== 0) {
      wordsBytes.push(0, 0, 0, 0);
    }
    var words = [];
    for (var w = 0; w < wordsBytes.length; w += 4) {
      words.push((wordsBytes[w] |
        (wordsBytes[w + 1] << 8) |
        (wordsBytes[w + 2] << 16) |
        (wordsBytes[w + 3] << 24)) >>> 0);
    }

    for (var wi2 = 0; wi2 < words.length; wi2++) {
      var word = words[wi2];
      var term = this._mul32(word, wi2 % 2 === 0 ? keyA : keyB);
      var off = this._mul32(this._rol16(word),
        wi2 % 2 === 0 ? 0xEF0569FB : 0xC31713DB);
      if (wi2 === 0) {
        term = this._add32(term, this._mul32(adj0, factors[0]));
        off = this._add32(off, adj1);
      }
      terms.push(term);
      offsets.push(off);
    }

    var swapAcc = 0;
    var swapLast = 0;
    var csState = 0;
    var acc = 0;
    for (var ti = 0; ti < terms.length; ti += 2) {
      var x = terms[ti];
      var y = terms[ti + 1];
      var t = this._rol16(this._add32(offsets[ti], x));
      var q = this._mul32(t, 0x76F50F34);
      var swapTerm = this._add32(this._mul32(this._rol16(q), 0xC3EFEA97), q);
      swapAcc = this._add32(swapAcc, swapTerm);

      t = this._rol16(this._add32(offsets[ti + 1], y));
      q = this._mul32(t, 0x1881CE3C);
      swapLast = this._add32(this._mul32(this._rol16(q), 0x35BD1EC9), q);
      swapAcc = this._add32(swapAcc, swapLast);

      csState = this._add32(this._mul32(csState, keyA), x);
      csState = this._mul32(this._rol16(csState), 0xCF98B111);
      csState = this._mul32(this._rol16(csState), 0x87085B9F);
      csState = this._mul32(this._rol16(csState), 0x12CEB96D);
      csState = this._mul32(this._rol16(csState), 0x257E1D83);
      acc = this._add32(acc, csState);

      t = this._add32(this._mul32(csState, keyB), y);
      t = this._mul32(this._rol16(t), 0xA27416F5);
      t = this._mul32(this._rol16(t), 0xD38396FF);
      t = this._mul32(this._rol16(t), 0x7C932B89);
      csState = this._mul32(this._rol16(t), 0xBFA49F69);
      acc = this._add32(acc, csState);
    }

    var cs64 = this._hexLE32((swapLast ^ csState) >>> 0) +
               this._hexLE32((swapAcc ^ acc) >>> 0);
    return cs64 + "-" + shaHex;
  },

  _pad2: function(value) {
    return value < 10 ? "0" + value : String(value);
  },

  _edgeTimestamp: function() {
    var d = new Date();
    var days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return days[d.getUTCDay()] + " " + months[d.getUTCMonth()] + " " +
      this._pad2(d.getUTCDate()) + " " + d.getUTCFullYear() + " " +
      this._pad2(d.getUTCHours()) + ":" + this._pad2(d.getUTCMinutes()) +
      ":" + this._pad2(d.getUTCSeconds()) +
      " GMT+0000 (Coordinated Universal Time)";
  },

  _escapeXml: function(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&apos;");
  },

  _voiceParts: function(voice) {
    var shortName = String(voice && voice.shortName || "en-US-BrianNeural");
    var displayName = String(voice && voice.name || "").replace(/\s*\([^)]*\)\s*$/, "");
    var marker = displayName ? "-" + displayName : "";
    var splitAt = marker ? shortName.lastIndexOf(marker) : -1;
    if (splitAt > 0) {
      return {
        locale: shortName.substring(0, splitAt),
        voiceName: shortName.substring(splitAt + 1)
      };
    }
    var parts = shortName.split("-");
    return {
      locale: parts.length > 2 ? parts.slice(0, 2).join("-") : "en-US",
      voiceName: parts.length > 2 ? parts.slice(2).join("-") : "BrianNeural"
    };
  },

  _signed: function(value, suffix) {
    value = parseInt(value, 10);
    if (isNaN(value)) value = 0;
    return (value >= 0 ? "+" : "") + value + suffix;
  },

  _buildSpeechConfig: function(timestamp) {
    var payload = {
      context: {
        synthesis: {
          audio: {
            metadataoptions: {
              sentenceBoundaryEnabled: "false",
              wordBoundaryEnabled: "true"
            },
            outputFormat: this.OUTPUT_FORMAT
          }
        }
      }
    };
    return "X-Timestamp:" + timestamp + "\r\n" +
      "Content-Type:application/json; charset=utf-8\r\n" +
      "Path:speech.config\r\n\r\n" + JSON.stringify(payload) + "\r\n";
  },

  _buildSsml: function(requestId, timestamp, text, voice, rate, pitch, volume) {
    var parts = this._voiceParts(voice);
    var voiceIdentifier = "Microsoft Server Speech Text to Speech Voice (" +
      parts.locale + ", " + parts.voiceName + ")";
    var ssml = "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='" +
      this._escapeXml(parts.locale) + "'>" +
      "<voice name='" + this._escapeXml(voiceIdentifier) + "'>" +
      "<prosody pitch='" + this._signed(pitch, "Hz") +
      "' rate='" + this._signed(rate, "%") +
      "' volume='" + this._signed(volume, "%") + "'>" +
      this._escapeXml(text) +
      "</prosody></voice></speak>";
    return "X-RequestId:" + requestId + "\r\n" +
      "Content-Type:application/ssml+xml\r\n" +
      "X-Timestamp:" + timestamp + "Z\r\n" +
      "Path:ssml\r\n\r\n" + ssml;
  },

  _parseTextMessage: function(message) {
    var split = message.indexOf("\r\n\r\n");
    var headerText = split >= 0 ? message.substring(0, split) : message;
    var body = split >= 0 ? message.substring(split + 4) : "";
    var headers = {};
    var lines = headerText.split("\r\n");
    for (var i = 0; i < lines.length; i++) {
      var colon = lines[i].indexOf(":");
      if (colon <= 0) continue;
      headers[lines[i].substring(0, colon).trim().toLowerCase()] =
        lines[i].substring(colon + 1).trim();
    }
    return {headers: headers, body: body};
  }
};
