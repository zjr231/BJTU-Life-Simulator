'use strict';
const { DatabaseSync } = require('node:sqlite');
const { createHmac } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const EVENT_TYPES = new Set([
  'page_open', 'game_start', 'game_load', 'game_save', 'game_exit',
  'term_start', 'term_complete', 'event_trigger', 'event_choice',
  'npc_dialogue_start', 'npc_dialogue_complete', 'ending_reached',
  'feedback_submit', 'asset_error', 'client_error'
]);
const MAX_BATCH = 20;
const MAX_PAYLOAD = 2000;
const MAX_SKEW = 7 * 24 * 60 * 60 * 1000;
const ID_PATTERN = /^(?:[a-f0-9]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

function isId(value) {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

function shortText(value, limit) {
  return typeof value === 'string' && value.length > 0 && value.length <= limit;
}

function payloadOf(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) return false;
  let text;
  try { text = JSON.stringify(value); } catch (_) { return false; }
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > MAX_PAYLOAD) return false;
  return text;
}

// Returns the normalised row or null when any field is out of contract.
function normalise(event, now, skew = MAX_SKEW) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) return null;
  if (!EVENT_TYPES.has(event.eventType)) return null;
  if (!isId(event.eventId) || !isId(event.anonymousPlayerId) || !isId(event.sessionId)) return null;
  if (event.runId !== undefined && event.runId !== null && !isId(event.runId)) return null;
  if (!Number.isSafeInteger(event.occurredAt) || Math.abs(now - event.occurredAt) > skew) return null;
  if (event.gameVersion !== undefined && event.gameVersion !== null && !shortText(event.gameVersion, 64)) return null;
  if (event.clientType !== undefined && event.clientType !== null && !shortText(event.clientType, 32)) return null;
  if (event.term !== undefined && event.term !== null
    && (!Number.isInteger(event.term) || event.term < 1 || event.term > 8)) return null;
  if (event.sceneId !== undefined && event.sceneId !== null && !shortText(event.sceneId, 64)) return null;
  if (event.eventKey !== undefined && event.eventKey !== null && !shortText(event.eventKey, 96)) return null;
  const payload = payloadOf(event.payload);
  if (payload === false) return null;
  return {
    eventId: event.eventId,
    anonymousPlayerId: event.anonymousPlayerId,
    sessionId: event.sessionId,
    runId: event.runId || null,
    eventType: event.eventType,
    occurredAt: event.occurredAt,
    gameVersion: event.gameVersion || null,
    clientType: event.clientType || null,
    term: event.term ?? null,
    sceneId: event.sceneId || null,
    eventKey: event.eventKey || null,
    payload
  };
}

function openEvents(file, options = {}) {
  const ipKey = typeof options.ipKey === 'string' ? options.ipKey : '';
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const skew = Number.isSafeInteger(options.skew) && options.skew > 0 ? options.skew : MAX_SKEW;
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS player_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT NOT NULL UNIQUE,
      anonymous_player_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      run_id TEXT,
      event_type TEXT NOT NULL,
      occurred_at INTEGER NOT NULL,
      received_at INTEGER NOT NULL,
      game_version TEXT,
      client_type TEXT,
      term INTEGER,
      scene_id TEXT,
      event_key TEXT,
      payload_json TEXT,
      ip_hash TEXT
    );
    CREATE INDEX IF NOT EXISTS player_events_player ON player_events(anonymous_player_id, occurred_at);
    CREATE INDEX IF NOT EXISTS player_events_type_time ON player_events(event_type, occurred_at);
    CREATE INDEX IF NOT EXISTS player_events_run ON player_events(run_id);
    CREATE INDEX IF NOT EXISTS player_events_received ON player_events(received_at);
  `);
  const insert = db.prepare(`
    INSERT INTO player_events (
      event_id, anonymous_player_id, session_id, run_id, event_type, occurred_at,
      received_at, game_version, client_type, term, scene_id, event_key, payload_json, ip_hash
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(event_id) DO NOTHING
  `);
  const countForPrune = db.prepare('SELECT COUNT(*) AS total FROM player_events WHERE occurred_at < ?');
  const deleteBefore = db.prepare('DELETE FROM player_events WHERE occurred_at < ?');

  function hashIp(ip) {
    if (!ipKey || typeof ip !== 'string' || !ip) return null;
    // A per-day salt keeps yesterday's hash from being linkable to today's.
    const day = new Date(now()).toISOString().slice(0, 10);
    return createHmac('sha256', ipKey).update(day + '|' + ip).digest('hex');
  }

  function record(input, context = {}) {
    const batch = Array.isArray(input) ? input : [input];
    if (!batch.length) return { status: 400, error: '事件格式有误' };
    if (batch.length > MAX_BATCH) return { status: 400, error: '事件数量超出上限' };
    const stamp = now();
    const rows = [];
    for (const event of batch) {
      const row = normalise(event, stamp, skew);
      if (!row) return { status: 400, error: '事件格式有误' };
      rows.push(row);
    }
    const ipHash = context.ipHash === undefined ? null : context.ipHash;
    let accepted = 0, duplicates = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of rows) {
        const result = insert.run(
          row.eventId, row.anonymousPlayerId, row.sessionId, row.runId, row.eventType,
          row.occurredAt, stamp, row.gameVersion, row.clientType, row.term,
          row.sceneId, row.eventKey, row.payload, ipHash
        );
        if (result.changes) accepted += 1;
        else duplicates += 1;
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return { ok: true, accepted, duplicates };
  }

  function prune(days, options = {}) {
    if (!Number.isInteger(days) || days < 1 || days > 3650) throw new Error('保留天数必须是 1 到 3650 的整数');
    const cutoff = now() - days * 24 * 60 * 60 * 1000;
    const total = Number(countForPrune.get(cutoff).total);
    if (options.dryRun) return { removed: 0, matched: total, cutoff, dryRun: true };
    const result = deleteBefore.run(cutoff);
    return { removed: Number(result.changes), matched: total, cutoff, dryRun: false };
  }

  function size() {
    return Number(db.prepare('SELECT COUNT(*) AS total FROM player_events').get().total);
  }

  return { record, prune, size, hashIp, close: () => db.close(), EVENT_TYPES, MAX_BATCH };
}

module.exports = { openEvents, EVENT_TYPES, MAX_BATCH, MAX_PAYLOAD, isId };
