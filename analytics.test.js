'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const analytics = require('./analytics.js');

function memory() {
  const map = new Map();
  return {
    map,
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); }
  };
}

function sequence() {
  let count = 0;
  return () => (++count).toString(16).padStart(32, '0');
}

const settle = () => new Promise(resolve => setImmediate(resolve));

test('匿名玩家编号持久化，每次打开生成新的会话编号', () => {
  const storage = memory();
  const ids = sequence();
  const first = analytics.create({ storage, newId: ids });
  const second = analytics.create({ storage, newId: ids });
  assert.match(first.playerId, /^[0-9a-f]{32}$/);
  assert.equal(second.playerId, first.playerId);
  assert.notEqual(second.sessionId, first.sessionId);
  assert.equal(storage.map.get('bjtu-life:analytics:player'), first.playerId);
});

test('localStorage 不可用时不抛错，只用页面内临时编号', () => {
  const denied = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); }
  };
  const ids = sequence();
  const first = analytics.create({ storage: denied, newId: ids });
  const second = analytics.create({ storage: denied, newId: ids });
  assert.ok(analytics.validId(first.playerId));
  assert.ok(analytics.validId(first.sessionId));
  assert.notEqual(first.playerId, second.playerId);
  assert.equal(first.track('page_open').anonymousPlayerId, first.playerId);
});

test('只接受五类事件，事件只带最小字段', () => {
  const client = analytics.create({ storage: memory(), appVersion: '0.9.2', newId: sequence(), now: () => 1700000000000 });
  const opened = client.track('page_open');
  assert.deepEqual(Object.keys(opened).sort(),
    ['anonymousPlayerId', 'eventId', 'eventType', 'gameVersion', 'occurredAt', 'runId', 'sessionId']);
  assert.equal(opened.occurredAt, 1700000000000);
  assert.equal(opened.runId, null);
  assert.equal(opened.gameVersion, '0.9.2');

  client.setRunId('b'.repeat(32));
  assert.equal(client.track('game_start').runId, 'b'.repeat(32));
  assert.equal(client.track('game_save').runId, 'b'.repeat(32));

  const named = analytics.create({ storage: memory(), newId: sequence() });
  named.setRunId('c'.repeat(32));
  named.setNickname('  小明  ');
  assert.equal(named.track('game_start').nickname, '小明');
  assert.equal(named.track('game_save').nickname, undefined, '昵称只随开局上报');

  const done = client.track('term_complete', { term: 1 });
  assert.equal(done.term, 1);
  assert.equal(client.track('term_complete', { term: 2 }), null);
  assert.equal(client.track('term_complete'), null);

  for (const retired of ['game_load', 'game_exit', 'term_start', 'event_trigger', 'event_choice',
    'npc_dialogue_start', 'npc_dialogue_complete', 'feedback_submit', 'asset_error', 'client_error']) {
    assert.equal(client.track(retired), null, retired + ' 不再上报');
  }
});

test('达到批量上限自动发送，发送失败保留队列并可重试成功', async () => {
  const attempts = [];
  let healthy = false;
  const client = analytics.create({
    storage: memory(), batchSize: 2, newId: sequence(),
    send: async body => { attempts.push(JSON.parse(body)); return healthy; }
  });
  client.track('page_open');
  client.track('game_start');
  await settle();
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].length, 2);
  assert.equal(client.pending(), 2, '发送失败时事件留在队列');
  healthy = true;
  await client.flush();
  await settle();
  assert.equal(client.pending(), 0);
});

test('同一 run 的重复保存只上报一次', () => {
  const client = analytics.create({ storage: memory(), newId: sequence() });
  client.setRunId('c'.repeat(32));
  assert.ok(client.trackOnce('save:' + 'c'.repeat(32), 'game_save'));
  assert.equal(client.trackOnce('save:' + 'c'.repeat(32), 'game_save'), null);
  assert.equal(client.pending(), 1);
  client.setRunId('d'.repeat(32));
  assert.ok(client.trackOnce('save:' + 'd'.repeat(32), 'game_save'));
  assert.equal(client.pending(), 2);
});

test('页面隐藏时用 beacon 把剩余事件一次发出', () => {
  const sent = [];
  const client = analytics.create({ storage: memory(), newId: sequence(), beacon: body => { sent.push(JSON.parse(body)); return true; } });
  client.track('page_open');
  client.track('game_start');
  assert.equal(client.pageHide(), true);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].map(item => item.eventType), ['page_open', 'game_start']);
  assert.equal(client.pending(), 0);
});

test('没有队列或没有 beacon 时页面隐藏不报错，接口失败也不抛出', async () => {
  const client = analytics.create({ storage: memory(), newId: sequence() });
  assert.equal(client.pageHide(), false);
  client.track('page_open');
  assert.equal(client.pageHide(), false);

  const broken = analytics.create({
    storage: memory(), newId: sequence(), batchSize: 1,
    send: () => { throw new Error('offline'); }
  });
  assert.doesNotThrow(() => broken.track('page_open'));
  await settle();
  assert.equal(broken.pending(), 1);
});
