'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { openEvents } = require('./event-store.js');

const NOON = Date.UTC(2026, 11, 2, 12, 0, 0);
let sequence = 0;
const hex = () => (++sequence).toString(16).padStart(32, '0');

function database() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bjtu-events-'));
  return path.join(directory, 'playthroughs.sqlite');
}

function event(overrides = {}) {
  return {
    eventId: hex(),
    anonymousPlayerId: 'a'.repeat(32),
    sessionId: 'b'.repeat(32),
    runId: null,
    eventType: 'page_open',
    occurredAt: NOON,
    gameVersion: '0.9.2',
    ...overrides
  };
}

test('五类关键事件写入 player_events，重复 event_id 幂等', () => {
  const store = openEvents(database(), { now: () => NOON });
  try {
    for (const type of ['page_open', 'game_start', 'game_save', 'ending_reached']) {
      assert.equal(store.record(event({ eventType: type })).accepted, 1, type);
    }
    assert.equal(store.record(event({ eventType: 'term_complete', term: 1 })).accepted, 1);
    const duplicate = event();
    assert.deepEqual(store.record(duplicate), { ok: true, accepted: 1, duplicates: 0 });
    assert.deepEqual(store.record(duplicate), { ok: true, accepted: 0, duplicates: 1 });
    assert.equal(store.size(), 6);
  } finally { store.close(); }
});

test('旧版细粒度事件类型不再接受', () => {
  const store = openEvents(database(), { now: () => NOON });
  try {
    for (const type of ['game_load', 'game_exit', 'term_start', 'event_trigger', 'event_choice',
      'npc_dialogue_start', 'npc_dialogue_complete', 'feedback_submit', 'asset_error', 'client_error']) {
      assert.equal(store.record(event({ eventType: type })).status, 400, type);
    }
    assert.equal(store.size(), 0);
  } finally { store.close(); }
});

test('term_complete 只接受第 1 学期', () => {
  const store = openEvents(database(), { now: () => NOON });
  try {
    assert.equal(store.record(event({ eventType: 'term_complete', term: 1 })).accepted, 1);
    assert.equal(store.record(event({ eventType: 'term_complete', term: 2 })).status, 400);
    assert.equal(store.record(event({ eventType: 'term_complete' })).status, 400);
    assert.equal(store.record(event({ eventType: 'page_open', term: 1 })).status, 400);
    assert.equal(store.size(), 1);
  } finally { store.close(); }
});

test('新记录不写 scene/event_key/payload/client_type/ip_hash', () => {
  const file = database();
  const store = openEvents(file, { now: () => NOON });
  try {
    assert.equal(store.record(event({
      eventType: 'game_start',
      sceneId: 'library', eventKey: 'military1', payload: { a: 1 }, clientType: 'mobile'
    })).accepted, 1);
  } finally { store.close(); }
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const row = db.prepare('SELECT * FROM player_events').get();
    assert.equal(row.scene_id, null);
    assert.equal(row.event_key, null);
    assert.equal(row.payload_json, null);
    assert.equal(row.client_type, null);
    assert.equal(row.ip_hash, null);
    assert.equal(row.term, null);
    assert.equal(row.game_version, '0.9.2');
  } finally { db.close(); }
});

test('非法编号、时间偏差、批量和请求体都被拒绝', () => {
  const store = openEvents(database(), { now: () => NOON });
  try {
    assert.equal(store.record(event({ eventId: 'short' })).status, 400);
    assert.equal(store.record(event({ anonymousPlayerId: '../../etc/passwd' })).status, 400);
    assert.equal(store.record(event({ runId: 'xy' })).status, 400);
    assert.equal(store.record(event({ occurredAt: NOON - 8 * 24 * 60 * 60 * 1000 })).status, 400);
    assert.equal(store.record([]).status, 400);
    assert.equal(store.record(Array.from({ length: 21 }, () => event())).status, 400);
    assert.equal(store.record(Array.from({ length: 20 }, () => event())).accepted, 20);
  } finally { store.close(); }
});

test('清理只删除过期原始事件，支持干跑', () => {
  const year = 365 * 24 * 60 * 60 * 1000;
  const store = openEvents(database(), { now: () => NOON, skew: year });
  try {
    store.record(event({ occurredAt: NOON - 200 * 24 * 60 * 60 * 1000 }));
    store.record(event({ occurredAt: NOON - 10 * 24 * 60 * 60 * 1000 }));
    assert.equal(store.size(), 2);
    assert.equal(store.prune(120, { dryRun: true }).matched, 1);
    assert.equal(store.size(), 2);
    assert.equal(store.prune(120).removed, 1);
    assert.equal(store.size(), 1);
    assert.throws(() => store.prune(0), /保留天数/);
  } finally { store.close(); }
});

test('昵称只随 game_start 记录，长度和内容受限', () => {
  const file = database();
  const store = openEvents(file, { now: () => NOON });
  try {
    assert.equal(store.record(event({ eventType: 'game_start', nickname: '  小明  ' })).accepted, 1);
    assert.equal(store.record(event({ eventType: 'game_save', nickname: '小明' })).status, 400);
    assert.equal(store.record(event({ eventType: 'game_start', nickname: 'x'.repeat(25) })).status, 400);
    assert.equal(store.record(event({ eventType: 'game_start', nickname: '  ' })).status, 400);
    assert.equal(store.record(event({ eventType: 'game_start', nickname: 'a\u0000b' })).status, 400);
  } finally { store.close(); }
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db.prepare('SELECT nickname FROM player_events').all();
    assert.deepEqual(rows.map(row => row.nickname), ['小明']);
  } finally { db.close(); }
});

test('旧库没有 nickname 列时自动补列', () => {
  const file = database();
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE player_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, anonymous_player_id TEXT NOT NULL,
    session_id TEXT NOT NULL, run_id TEXT, event_type TEXT NOT NULL, occurred_at INTEGER NOT NULL,
    received_at INTEGER NOT NULL, game_version TEXT, client_type TEXT, term INTEGER, scene_id TEXT,
    event_key TEXT, payload_json TEXT, ip_hash TEXT);`);
  db.close();
  const store = openEvents(file, { now: () => NOON });
  try {
    assert.equal(store.record(event({ eventType: 'game_start', nickname: '小红' })).accepted, 1);
  } finally { store.close(); }
});

test('旧库没有 player_events 表时打开即建表', () => {
  const file = database();
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE game_saves (run_id TEXT PRIMARY KEY)');
  db.close();
  const store = openEvents(file, { now: () => NOON });
  try {
    assert.equal(store.record(event()).accepted, 1);
  } finally { store.close(); }
});

test('清理脚本按保留天数删除，参数有范围校验', () => {
  const { main, parseArguments } = require('./prune-events.js');
  assert.throws(() => parseArguments([]), /用法/);
  assert.throws(() => parseArguments(['db.sqlite', '--days', '10']), /保留天数/);
  assert.deepEqual(parseArguments(['db.sqlite', '--days=90', '--dry-run']), { file: 'db.sqlite', days: 90, dryRun: true });

  const file = database();
  const realNow = Date.now();
  const store = openEvents(file, { now: () => realNow, skew: 400 * 24 * 60 * 60 * 1000 });
  store.record(event({ occurredAt: realNow - 200 * 24 * 60 * 60 * 1000 }));
  store.record(event({ occurredAt: realNow }));
  store.close();
  const result = main([file, '--days', '120']);
  assert.equal(result.removed, 1);
  assert.equal(result.remaining, 1);
});
