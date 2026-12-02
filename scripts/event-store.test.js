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
    clientType: 'desktop',
    term: null,
    sceneId: null,
    eventKey: null,
    payload: { path: '/' },
    ...overrides
  };
}

test('事件写入 player_events，重复 event_id 幂等且只保留一条', () => {
  const file = database();
  const store = openEvents(file, { now: () => NOON });
  try {
    const first = event();
    assert.deepEqual(store.record(first), { ok: true, accepted: 1, duplicates: 0 });
    assert.deepEqual(store.record(first), { ok: true, accepted: 0, duplicates: 1 });
    assert.equal(store.size(), 1);
  } finally { store.close(); }
});

test('单条与批量上报都接受，超过 20 条拒绝', () => {
  const store = openEvents(database(), { now: () => NOON });
  try {
    assert.equal(store.record(event()).accepted, 1);
    const batch = Array.from({ length: 20 }, () => event());
    assert.deepEqual(store.record(batch), { ok: true, accepted: 20, duplicates: 0 });
    assert.equal(store.size(), 21);
    const tooMany = Array.from({ length: 21 }, () => event());
    assert.equal(store.record(tooMany).status, 400);
    assert.equal(store.size(), 21);
  } finally { store.close(); }
});

test('非法事件类型、编号格式、时间偏差和超长 payload 都被拒绝', () => {
  const store = openEvents(database(), { now: () => NOON });
  try {
    assert.equal(store.record(event({ eventType: 'nope' })).status, 400);
    assert.equal(store.record(event({ eventId: 'short' })).status, 400);
    assert.equal(store.record(event({ anonymousPlayerId: '../../etc/passwd' })).status, 400);
    assert.equal(store.record(event({ runId: 'xy' })).status, 400);
    assert.equal(store.record(event({ occurredAt: NOON - 8 * 24 * 60 * 60 * 1000 })).status, 400);
    assert.equal(store.record(event({ term: 9 })).status, 400);
    assert.equal(store.record(event({ payload: { text: 'x'.repeat(4000) } })).status, 400);
    assert.equal(store.record([]).status, 400);
    assert.equal(store.size(), 0);
  } finally { store.close(); }
});

test('可选字段留空也能写入，payload 序列化后存为 JSON 文本', () => {
  const file = database();
  const store = openEvents(file, { now: () => NOON });
  try {
    assert.equal(store.record(event({ runId: null, payload: null, gameVersion: null, clientType: null })).accepted, 1);
  } finally { store.close(); }
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const row = db.prepare('SELECT * FROM player_events').get();
    assert.equal(row.payload_json, null);
    assert.equal(row.run_id, null);
    assert.equal(row.received_at, NOON);
    assert.equal(row.ip_hash, null);
  } finally { db.close(); }
});

test('IP 只保存按日加盐的 HMAC，密钥缺失时留空', () => {
  const withoutKey = openEvents(database(), { now: () => NOON });
  assert.equal(withoutKey.hashIp('203.0.113.7'), null);
  withoutKey.close();

  let clock = NOON;
  const store = openEvents(database(), { ipKey: 'server-secret', now: () => clock });
  try {
    const first = store.hashIp('203.0.113.7');
    assert.match(first, /^[0-9a-f]{64}$/);
    assert.equal(store.hashIp('203.0.113.7'), first, '同一天同一地址稳定');
    assert.notEqual(store.hashIp('203.0.113.8'), first);
    clock = NOON + 24 * 60 * 60 * 1000;
    assert.notEqual(store.hashIp('203.0.113.7'), first, '跨天换盐');
    assert.equal(store.hashIp(''), null);
  } finally { store.close(); }
});

test('清理只删除超过保留期的原始事件，支持干跑', () => {
  const year = 365 * 24 * 60 * 60 * 1000;
  const store = openEvents(database(), { now: () => NOON, skew: year });
  try {
    store.record(event({ occurredAt: NOON - 200 * 24 * 60 * 60 * 1000 }));
    store.record(event({ occurredAt: NOON - 10 * 24 * 60 * 60 * 1000 }));
    assert.equal(store.size(), 2);
    const dry = store.prune(120, { dryRun: true });
    assert.equal(dry.matched, 1);
    assert.equal(dry.removed, 0);
    assert.equal(store.size(), 2);
    const real = store.prune(120);
    assert.equal(real.removed, 1);
    assert.equal(store.size(), 1);
    assert.throws(() => store.prune(0), /保留天数/);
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
  assert.equal(result.dryRun, false);
});
