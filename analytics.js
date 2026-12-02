(function (root) {
  'use strict';

  // Anonymous usage analytics. Nothing here may block the game: every entry
  // point swallows its own errors and the queue is capped, so a failing or
  // unconfigured endpoint costs at most a lost sample.
  const STORAGE_KEY = 'bjtu-life:analytics:player';
  const EVENT_TYPES = [
    'page_open', 'game_start', 'game_load', 'game_save', 'game_exit',
    'term_start', 'term_complete', 'event_trigger', 'event_choice',
    'npc_dialogue_start', 'npc_dialogue_complete', 'ending_reached',
    'feedback_submit', 'asset_error', 'client_error'
  ];
  const MAX_QUEUE = 200;
  const MAX_PAYLOAD = 1800;
  const MAX_URL = 300;

  function hexId() {
    const bytes = new Uint8Array(16);
    const crypto = root.crypto;
    if (crypto && typeof crypto.getRandomValues === 'function') crypto.getRandomValues(bytes);
    else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function newId() {
    const crypto = root.crypto;
    if (crypto && typeof crypto.randomUUID === 'function') {
      try { return String(crypto.randomUUID()).toLowerCase(); } catch (_) {}
    }
    return hexId();
  }

  function validId(value) {
    return typeof value === 'string' && (/^[a-f0-9]{32}$/.test(value)
      || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value));
  }

  function text(value, limit) {
    if (value === undefined || value === null) return '';
    return String(value).slice(0, limit);
  }

  // Keep one event comfortably under the server's 2 KiB payload ceiling.
  function clip(value) {
    if (value === undefined || value === null) return null;
    let serialised;
    try { serialised = JSON.stringify(value); } catch (_) { return null; }
    if (serialised === undefined) return null;
    if (serialised.length <= MAX_PAYLOAD) return value;
    return { truncated: true, bytes: serialised.length };
  }

  function create(options = {}) {
    const settings = options || {};
    const storage = settings.storage;
    const send = typeof settings.send === 'function' ? settings.send : null;
    const beacon = typeof settings.beacon === 'function' ? settings.beacon : null;
    const now = typeof settings.now === 'function' ? settings.now : () => Date.now();
    const makeId = typeof settings.newId === 'function' ? settings.newId : newId;
    const appVersion = text(settings.appVersion, 64);
    const clientType = text(settings.clientType, 32);
    const batchSize = Number.isInteger(settings.batchSize) && settings.batchSize > 0 ? Math.min(settings.batchSize, 20) : 20;
    const flushDelay = Number.isFinite(settings.flushDelay) && settings.flushDelay >= 1000 ? settings.flushDelay : 10000;

    function readPlayer() {
      try {
        const stored = storage?.getItem(STORAGE_KEY);
        if (validId(stored)) return stored;
      } catch (_) {}
      const created = makeId();
      try { storage?.setItem(STORAGE_KEY, created); } catch (_) {}
      return created;
    }

    const playerId = readPlayer();
    const sessionId = makeId();
    let runId = null;
    let lastStamp = 0;
    let queue = [];
    let sending = false;
    let again = false;
    let retryTimer = null;
    let flushTimer = null;
    const seenAssets = new Set();

    function scheduleRetry() {
      if (retryTimer !== null || typeof root.setTimeout !== 'function') return;
      retryTimer = root.setTimeout(() => { retryTimer = null; flush(); }, 30000);
      if (retryTimer && typeof retryTimer.unref === 'function') retryTimer.unref();
    }

    function scheduleFlush() {
      if (flushTimer !== null || typeof root.setInterval !== 'function') return;
      flushTimer = root.setInterval(() => { if (queue.length) flush(); }, flushDelay);
      if (typeof flushTimer === 'object' && flushTimer && typeof flushTimer.unref === 'function') flushTimer.unref();
    }

    function flush() {
      if (sending) { again = true; return Promise.resolve(); }
      if (!send || !queue.length) return Promise.resolve();
      sending = true;
      const batch = queue.slice(0, batchSize);
      let result;
      try { result = send(JSON.stringify(batch), batch.length); }
      catch (_) { result = null; }
      return Promise.resolve(result).then(response => {
        const ok = response === true || (response && (response.ok === true || response.status === 200));
        if (ok) queue = queue.slice(batch.length);
        else scheduleRetry();
        return ok;
      }, () => { scheduleRetry(); return false; }).then(ok => {
        sending = false;
        // Only drain again after a success; a failing endpoint must not spin.
        if (again) { again = false; if (queue.length) flush(); }
        else if (ok && queue.length >= batchSize) flush();
        return ok;
      });
    }

    function push(event) {
      queue.push(event);
      if (queue.length > MAX_QUEUE) queue = queue.slice(queue.length - MAX_QUEUE);
      if (queue.length >= batchSize) flush();
    }

    function track(type, detail = {}) {
      if (!EVENT_TYPES.includes(type)) return null;
      const data = detail && typeof detail === 'object' ? detail : {};
      const term = Number.isInteger(data.term) && data.term >= 1 && data.term <= 8 ? data.term : null;
      // Keep timestamps strictly increasing so events queued in the same
      // millisecond still replay in the order they happened.
      const stamp = Math.max(now(), lastStamp + 1);
      lastStamp = stamp;
      const event = {
        eventId: makeId(),
        anonymousPlayerId: playerId,
        sessionId,
        runId: runId || null,
        eventType: type,
        occurredAt: stamp,
        gameVersion: appVersion || null,
        clientType: clientType || null,
        term,
        sceneId: data.sceneId ? text(data.sceneId, 64) : null,
        eventKey: data.eventKey ? text(data.eventKey, 96) : null,
        payload: clip(data.payload)
      };
      try { push(event); } catch (_) {}
      return event;
    }

    function assetError(element) {
      const url = element?.currentSrc || element?.src || element?.href || '';
      if (!url) return;
      const key = String(url).slice(0, MAX_URL);
      if (seenAssets.has(key) || seenAssets.size >= 50) return;
      seenAssets.add(key);
      track('asset_error', {
        sceneId: text(element?.dataset?.scene || '', 64) || null,
        payload: { tag: text(element?.tagName || '', 16).toLowerCase() || 'unknown', url: key }
      });
    }

    function installErrors(scope = root, doc = root?.document) {
      if (!scope || typeof scope.addEventListener !== 'function') return false;
      scope.addEventListener('error', event => {
        try {
          const target = event?.target;
          if (target && target !== scope && target.tagName) { assetError(target); return; }
          const error = event?.error;
          track('client_error', {
            payload: {
              message: text(event?.message || error?.message, 300),
              stack: text(error?.stack, 600),
              source: text(event?.filename, 200)
            }
          });
        } catch (_) {}
      }, true);
      if (typeof doc?.addEventListener === 'function') {
        // Capture resource failures that some browsers do not surface on window.
        doc.addEventListener('error', event => {
          try {
            const target = event?.target;
            if (target && target !== doc && target.tagName) assetError(target);
          } catch (_) {}
        }, true);
      }
      scope.addEventListener('unhandledrejection', event => {
        try {
          const reason = event?.reason;
          track('client_error', {
            payload: {
              message: text(reason?.message || reason, 300),
              stack: text(reason?.stack, 600),
              kind: 'unhandledrejection'
            }
          });
        } catch (_) {}
      });
      return true;
    }

    function pageHide() {
      if (!beacon || !queue.length) return false;
      let sent = false;
      while (queue.length) {
        const batch = queue.splice(0, batchSize);
        try { beacon(JSON.stringify(batch), batch.length); sent = true; }
        catch (_) { break; }
      }
      return sent;
    }

    function setRunId(id) { runId = validId(id) ? id : null; }
    function pending() { return queue.length; }

    scheduleFlush();
    return { playerId, sessionId, track, flush, pageHide, setRunId, pending, installErrors, EVENT_TYPES };
  }

  const api = { create, newId, validId, EVENT_TYPES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CampusAnalytics = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
