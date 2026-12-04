'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { migrate, vacuum } = require('./migrate-events.js');

function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bjtu-migrate-'));
  const file = path.join(directory, 'playthroughs.sqlite');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE player_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, anonymous_player_id TEXT NOT NULL,
    session_id TEXT NOT NULL, run_id TEXT, event_type TEXT NOT NULL, occurred_at INTEGER NOT NULL,
    received_at INTEGER NOT NULL, game_version TEXT, client_type TEXT, term INTEGER, scene_id TEXT,
    event_key TEXT, payload_json TEXT, ip_hash TEXT);`);
  const insert = db.prepare(`INSERT INTO player_events
    (event_id, anonymous_player_id, session_id, run_id, event_type, occurred_at, received_at, game_version,
     client_type, term, scene_id, event_key, payload_json, ip_hash)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const base = ['a'.repeat(32), 's'.repeat(32), 'r'.repeat(32)];
  insert.run('1'.repeat(32), ...base, 'page_open', 1000, 1100, '0.9.2', 'desktop', null, 'library', 'military1', '{"a":1}', 'hash');
  insert.run('2'.repeat(32), ...base, 'game_load', 2000, 2100, '0.9.2', null, null, null, null, null, null);
  insert.run('3'.repeat(32), ...base, 'term_complete', 3000, 3100, '0.9.2', null, 1, null, null, null, null);
  insert.run('4'.repeat(32), ...base, 'term_complete', 4000, 4100, '0.9.2', null, 3, null, null, null, null);
  insert.run('5'.repeat(32), ...base, 'game_save', 5000, 5100, '0.9.2', 'mobile', null, 'dorm', null, '{"b":2}', null);
  db.close();
  return file;
}

test('迁移只保留五类事件并清空旧字段，支持干跑', () => {
  const file = fixture();
  const dry = migrate(file, { dryRun: true });
  assert.deepEqual(dry.before, { total: 5, legacyTypes: 1, otherTerms: 1, legacyFields: 2 });
  assert.equal(dry.removed, 0);
  assert.deepEqual(dry.after, dry.before);

  const result = migrate(file);
  assert.equal(result.removed, 2);
  assert.equal(result.cleared, 2);
  assert.deepEqual(result.after, { total: 3, legacyTypes: 0, otherTerms: 0, legacyFields: 0 });

  const db = new DatabaseSync(file, { readOnly: true });
  const rows = db.prepare('SELECT event_type, term, scene_id, event_key, payload_json, client_type, ip_hash, occurred_at, game_version FROM player_events ORDER BY id').all();
  db.close();
  assert.deepEqual(rows.map(row => row.event_type), ['page_open', 'term_complete', 'game_save']);
  assert.equal(rows[1].term, 1);
  for (const row of rows) {
    assert.equal(row.scene_id, null);
    assert.equal(row.event_key, null);
    assert.equal(row.payload_json, null);
    assert.equal(row.client_type, null);
    assert.equal(row.ip_hash, null);
  }
  assert.equal(rows[0].occurred_at, 1000, '关键事件的时间与其他字段保持不变');
  assert.equal(rows[0].game_version, '0.9.2');
});

test('重复执行不会继续删除数据', () => {
  const file = fixture();
  migrate(file);
  const again = migrate(file);
  assert.equal(again.removed, 0);
  assert.equal(again.cleared, 0);
  assert.equal(again.after.total, 3);
  assert.doesNotThrow(() => vacuum(file));
});
