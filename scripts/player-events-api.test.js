'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createService } = require('./npc-server.js');
const { openAccounts } = require('./npc-accounts.js');
const { openEvents } = require('./event-store.js');

let sequence = 0;
const hex = () => (++sequence).toString(16).padStart(32, '0');

function sample(overrides = {}) {
  return {
    eventId: hex(),
    anonymousPlayerId: 'a'.repeat(32),
    sessionId: 'b'.repeat(32),
    runId: null,
    eventType: 'page_open',
    occurredAt: Date.now(),
    gameVersion: '0.9.2',
    ...overrides
  };
}

async function fixture(t, { withEvents = true } = {}) {
  const store = openAccounts(':memory:');
  const events = withEvents ? openEvents(':memory:') : null;
  const server = createService({ store, events, origin: 'https://campus.example' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); store.close(); events?.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (body, origin = 'https://campus.example') => fetch(base + '/api/player-events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
  return { events, post, base };
}

test('五类事件单条与批量上报都计数，重复 event_id 幂等', async t => {
  const { events, post } = await fixture(t);
  const single = await post(sample());
  assert.equal(single.status, 200);
  assert.deepEqual(await single.json(), { ok: true, accepted: 1, duplicates: 0 });

  const batch = [
    sample({ eventType: 'game_start' }),
    sample({ eventType: 'term_complete', term: 1 }),
    sample({ eventType: 'game_save' }),
    sample({ eventType: 'ending_reached' })
  ];
  assert.deepEqual(await (await post(batch)).json(), { ok: true, accepted: 4, duplicates: 0 });
  assert.deepEqual(await (await post(batch)).json(), { ok: true, accepted: 0, duplicates: 4 });
  assert.equal(events.size(), 5);
});

test('旧版细粒度事件、非第 1 学期和超长 payload 都被拒绝', async t => {
  const { events, post } = await fixture(t);
  assert.equal((await post(sample({ eventType: 'npc_dialogue_start' }))).status, 400);
  assert.equal((await post(sample({ eventType: 'client_error' }))).status, 400);
  assert.equal((await post(sample({ eventType: 'term_complete', term: 2 }))).status, 400);
  assert.equal((await post(sample({ occurredAt: Date.now() - 30 * 24 * 60 * 60 * 1000 }))).status, 400);
  assert.equal((await post('{"broken"')).status, 400);
  assert.equal((await post('x'.repeat(70000))).status, 413);
  assert.equal((await post(sample(), 'https://attacker.example')).status, 403);
  assert.equal(events.size(), 0);
});

test('事件接口按分钟限流，超限返回 429', async t => {
  const { post } = await fixture(t);
  for (let index = 0; index < 60; index += 1) {
    assert.equal((await post(sample())).status, 200, '第 ' + (index + 1) + ' 次');
  }
  assert.equal((await post(sample())).status, 429);
});

test('统计服务未启动时返回 503，GET 请求返回 405', async t => {
  const { post, base } = await fixture(t, { withEvents: false });
  assert.equal((await post(sample())).status, 503);
  assert.equal((await fetch(base + '/api/player-events')).status, 405);
});
