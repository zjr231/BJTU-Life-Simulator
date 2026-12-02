'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

// New writes are limited to the five events that prove the project is still in
// use. Older fine-grained events remain in the table as historical rows and are
// simply ignored by the usage report.
const EVENT_TYPES = new Set([
  'page_open', 'game_start', 'term_complete', 'game_save', 'ending_reached'
]);
const MAX_BATCH = 20;
const MAX_SKEW = 7 * 24 * 60 * 60 * 1000;
const ID_PATTERN = /^(?:[a-f0-9]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

function isId(value) {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

function shortText(value, limit) {
  return typeof value === 'string' && value.length > 0 && value.length <= limit;
}

// Returns the normalised row or null when any field is out of contract.
function normalise(event, now, skew = MAX_SKEW) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) return null;
  if (!EVENT_TYPES.has(event.eventType)) return null;
  if (!isId(event.eventId) || !isId(event.anonymousPlayerId) || !isId(event.sessionId)) return null;
  if (event.runId !== undefined && event.runId !== null && !isId(event.runId)) return null;
  if (!Number.isSafeInteger(event.occurredAt) || Math.abs(now - event.occurredAt) > skew) return null;
  if (event.gameVersion !== undefined && event.gameVersion !== null && !shortText(event.gameVersion, 64)) return null;
  // term is kept only to enforce "first term only" for term_complete.
  if (event.eventType === 'term_complete') {
    if (event.term !== 1) return null;
  } else if (event.term !== undefined && event.term !== null) {
    return null;
  }
  const term = event.eventType === 'term_complete' ? 1 : null;
  // Player-chosen nickname, only attached to the start of a run.
  let nickname = null;
  if (event.nickname !== undefined && event.nickname !== null) {
    if (event.eventType !== 'game_start') return null;
    const value = typeof event.nickname === 'string' ? event.nickname.trim() : '';
    if (!value || value.length > 24 || /[\u0000-\u001f]/.test(value)) return null;
    nickname = value;
  }
  return {
    eventId: event.eventId,
    anonymousPlayerId: event.anonymousPlayerId,
    sessionId: event.sessionId,
    runId: event.runId || null,
    eventType: event.eventType,
    occurredAt: event.occurredAt,
    gameVersion: event.gameVersion || null,
    term,
    nickname
  };
}

function openEvents(file, options = {}) {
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
      ip_hash TEXT,
      nickname TEXT
    );
    CREATE INDEX IF NOT EXISTS player_events_player ON player_events(anonymous_player_id, occurred_at);
    CREATE INDEX IF NOT EXISTS player_events_type_time ON player_events(event_type, occurred_at);
    CREATE INDEX IF NOT EXISTS player_events_run ON player_events(run_id);
    CREATE INDEX IF NOT EXISTS player_events_received ON player_events(received_at);
  `);
  // Databases created before the nickname column existed get it added in place.
  if (!db.prepare('PRAGMA table_info(player_events)').all().some(column => column.name === 'nickname')) {
    db.exec('ALTER TABLE player_events ADD COLUMN nickname TEXT');
  }
  const insert = db.prepare(`
    INSERT INTO player_events (
      event_id, anonymous_player_id, session_id, run_id, event_type, occurred_at,
      received_at, game_version, client_type, term, scene_id, event_key, payload_json, ip_hash, nickname
    ) VALUES (?,?,?,?,?,?,?,?,NULL,?,NULL,NULL,NULL,NULL,?)
    ON CONFLICT(event_id) DO NOTHING
  `);
  const countForPrune = db.prepare('SELECT COUNT(*) AS total FROM player_events WHERE occurred_at < ?');
  const deleteBefore = db.prepare('DELETE FROM player_events WHERE occurred_at < ?');

  function record(input) {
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
    let accepted = 0, duplicates = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of rows) {
        const result = insert.run(
          row.eventId, row.anonymousPlayerId, row.sessionId, row.runId, row.eventType,
          row.occurredAt, stamp, row.gameVersion, row.term, row.nickname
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

  return { record, prune, size, close: () => db.close(), EVENT_TYPES, MAX_BATCH };
}

module.exports = { openEvents, EVENT_TYPES, MAX_BATCH, isId };
