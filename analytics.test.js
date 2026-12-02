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

test('事件结构包含匿名编号、会话、局编号与学期，非法类型被忽略', () => {
  const client = analytics.create({ storage: memory(), appVersion: '0.9.2', clientType: 'desktop', newId: sequence(), now: () => 1700000000000 });
  const opened = client.track('page_open');
  assert.equal(opened.eventType, 'page_open');
  assert.equal(opened.occurredAt, 1700000000000);
  assert.equal(opened.runId, null);
  assert.equal(opened.term, null);
  assert.equal(opened.gameVersion, '0.9.2');
  assert.equal(opened.clientType, 'desktop');
  client.setRunId('b'.repeat(32));
  const started = client.track('game_start', { term: 1, sceneId: 'map', eventKey: 'opening' });
  assert.equal(started.runId, 'b'.repeat(32));
  assert.equal(started.term, 1);
  assert.equal(started.sceneId, 'map');
  assert.equal(started.eventKey, 'opening');
  assert.equal(client.track('game_start', { term: 42 }).term, null);
  assert.equal(client.track('unknown_type'), null);
  client.setRunId('not-an-id');
  assert.equal(client.track('game_save').runId, null);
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
  assert.equal(attempts.length, 2);
});

test('超长 payload 被截断，不会突破服务端大小限制', () => {
  const client = analytics.create({ storage: memory(), newId: sequence() });
  const event = client.track('client_error', { payload: { message: 'x'.repeat(5000) } });
  assert.equal(event.payload.truncated, true);
  assert.ok(event.payload.bytes > 1800);
});

test('资源错误按地址去重，客户端异常与未处理 Promise 都能记录', () => {
  const listeners = new Map();
  const scope = { addEventListener: (type, handler) => listeners.set(type, handler) };
  const doc = { addEventListener: (type, handler) => listeners.set('doc:' + type, handler) };
  const client = analytics.create({ storage: memory(), newId: sequence() });
  assert.equal(client.installErrors(scope, doc), true);
  const image = { tagName: 'IMG', src: 'assets/scenes/broken.webp' };
  listeners.get('error')({ target: image });
  listeners.get('doc:error')({ target: image });
  assert.equal(client.pending(), 1, '同一张图只记一次');
  listeners.get('error')({ target: scope, message: 'boom', error: { stack: 'stack' }, filename: 'app.js' });
  listeners.get('unhandledrejection')({ reason: { message: 'rejected', stack: 'stack' } });
  assert.equal(client.pending(), 3);
});

test('页面隐藏时用 beacon 把剩余事件一次发出', () => {
  const sent = [];
  const client = analytics.create({ storage: memory(), newId: sequence(), beacon: body => { sent.push(JSON.parse(body)); return true; } });
  client.track('page_open');
  client.track('game_exit');
  assert.equal(client.pageHide(), true);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].map(item => item.eventType), ['page_open', 'game_exit']);
  assert.equal(client.pending(), 0);
});

test('没有队列或没有 beacon 时页面隐藏不报错', () => {
  const client = analytics.create({ storage: memory(), newId: sequence() });
  assert.equal(client.pageHide(), false);
  client.track('page_open');
  assert.equal(client.pageHide(), false);
});
