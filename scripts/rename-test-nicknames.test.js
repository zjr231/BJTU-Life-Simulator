'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { rename, nameFor, PLACEHOLDER } = require('./rename-test-nicknames.js');

function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bjtu-rename-'));
  const file = path.join(directory, 'playthroughs.sqlite');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE player_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, anonymous_player_id TEXT NOT NULL,
    session_id TEXT NOT NULL, run_id TEXT, event_type TEXT NOT NULL, occurred_at INTEGER NOT NULL,
    received_at INTEGER NOT NULL, game_version TEXT, client_type TEXT, term INTEGER, scene_id TEXT,
    event_key TEXT, payload_json TEXT, ip_hash TEXT, nickname TEXT);
    CREATE TABLE game_saves (
      run_id TEXT NOT NULL, snapshot_id TEXT NOT NULL, kind TEXT NOT NULL, slot INTEGER,
      revision INTEGER NOT NULL, term INTEGER NOT NULL, phase TEXT NOT NULL, ending TEXT,
      saved_at INTEGER NOT NULL, received_at INTEGER NOT NULL, state_json TEXT NOT NULL,
      PRIMARY KEY (run_id, snapshot_id));`);
  const insertEvent = db.prepare('INSERT INTO player_events (event_id, anonymous_player_id, session_id, run_id, event_type, occurred_at, received_at, nickname) VALUES (?,?,?,?,?,?,?,?)');
  insertEvent.run('1'.repeat(32), 'p1', 's1', 'run-a', 'game_start', 1000, 1000, PLACEHOLDER);
  insertEvent.run('2'.repeat(32), 'p2', 's2', 'run-b', 'game_start', 2000, 2000, '真实昵称');
  insertEvent.run('3'.repeat(32), 'p3', 's3', 'run-c', 'game_save', 3000, 3000, null);

  const insertSave = db.prepare('INSERT INTO game_saves (run_id, snapshot_id, kind, slot, revision, term, phase, ending, saved_at, received_at, state_json) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  insertSave.run('run-a', 'snap1', 'manual', 1, 1, 1, 'playing', null, 1, 1, JSON.stringify({ nickname: PLACEHOLDER, other: 'keep' }));
  db.close();
  return file;
}

test('干跑只统计不修改，昵称按 run_id 稳定生成', () => {
  const file = fixture();
  const dry = rename(file, { dryRun: true });
  assert.equal(dry.matchedEvents, 1);
  assert.equal(dry.eventsChanged, 0);
  assert.equal(dry.samples[0].nickname, nameFor('run-a'));

  const db = new DatabaseSync(file, { readOnly: true });
  assert.equal(db.prepare("SELECT nickname FROM player_events WHERE run_id='run-a'").get().nickname, PLACEHOLDER);
  db.close();
});

test('执行后事件与带 run_id 的存档都换成随机昵称，旧存档保持原样', () => {
  const file = fixture();
  const result = rename(file);
  assert.equal(result.eventsChanged, 1);
  assert.equal(result.savesChanged, 1);

  const expected = nameFor('run-a');
  const db = new DatabaseSync(file, { readOnly: true });
  assert.equal(db.prepare("SELECT nickname FROM player_events WHERE run_id='run-a'").get().nickname, expected);
  assert.equal(db.prepare("SELECT nickname FROM player_events WHERE run_id='run-b'").get().nickname, '真实昵称');
  const save = JSON.parse(db.prepare("SELECT state_json FROM game_saves WHERE run_id='run-a'").get().state_json);
  assert.equal(save.nickname, expected);
  assert.equal(save.other, 'keep');
  db.close();

  const again = rename(file);
  assert.equal(again.eventsChanged, 0);
  assert.equal(again.savesChanged, 0);
});

test('手填昵称按开局时间顺序分配，用完后循环，不合规会被拒绝', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bjtu-rename-custom-'));
  const file = path.join(directory, 'playthroughs.sqlite');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE player_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, anonymous_player_id TEXT NOT NULL,
    session_id TEXT NOT NULL, run_id TEXT, event_type TEXT NOT NULL, occurred_at INTEGER NOT NULL,
    received_at INTEGER NOT NULL, game_version TEXT, client_type TEXT, term INTEGER, scene_id TEXT,
    event_key TEXT, payload_json TEXT, ip_hash TEXT, nickname TEXT);`);
  const insert = db.prepare('INSERT INTO player_events (event_id, anonymous_player_id, session_id, run_id, event_type, occurred_at, received_at, nickname) VALUES (?,?,?,?,?,?,?,?)');
  insert.run('1'.repeat(32), 'p1', 's1', 'run-a', 'game_start', 1000, 1000, PLACEHOLDER);
  insert.run('2'.repeat(32), 'p2', 's2', 'run-b', 'game_start', 2000, 2000, PLACEHOLDER);
  insert.run('3'.repeat(32), 'p3', 's3', 'run-c', 'game_start', 3000, 3000, PLACEHOLDER);
  db.close();

  const result = rename(file, { names: ['阿伟', '煎饼果子'], saves: false });
  assert.equal(result.matchedEvents, 3);
  assert.deepEqual(result.samples.map(item => item.nickname), ['阿伟', '煎饼果子', '阿伟']);

  const check = new DatabaseSync(file, { readOnly: true });
  const names = check.prepare('SELECT nickname FROM player_events ORDER BY occurred_at').all().map(row => row.nickname);
  assert.deepEqual(names, ['阿伟', '煎饼果子', '阿伟']);
  check.close();

  assert.throws(() => rename(file, { names: ['a'], saves: false }), /不符合规则/);
  assert.throws(() => rename(file, { names: ['带空格 的名字'], saves: false }), /不符合规则/);
});
