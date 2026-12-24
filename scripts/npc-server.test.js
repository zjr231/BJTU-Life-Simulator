'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { tmpdir } = require('node:os');
const path = require('node:path');
const game = require('../game.js');
const { createService } = require('./npc-server.js');
const { openAccounts } = require('./npc-accounts.js');
const password = 'test-password-12';

async function fixture(t, apiKey = 'test-only', mockReply) {
  let now = Date.UTC(2026, 10, 25, 8);
  const calls = [];
  const store = openAccounts(':memory:', () => now);
  const server = createService({ store, apiKey, origin: 'https://campus.example', fetchFn: async (url, options) => {
    const request = JSON.parse(options.body);
    calls.push(request);
    const reply = mockReply ? mockReply(request) : request.messages[0].content.includes('长期记忆') ? '{"coreMemory":"记得散步","reflection":"一起散了步","focus":"运动","memories":[]}'
      : request.messages[0].content.includes('对话摘要') ? '我们约好散步。' : '{"say":"一起散步吗？","intent":"none"}';
    return { ok: true, json: async () => ({ choices: [{ message: { content: reply } }] }) };
  } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); store.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (route, body, cookie = '', origin = 'https://campus.example') => fetch(base + '/api/' + route, { method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie, origin }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  async function startAccount(username = 'tester') {
    const res = await post('npc-account/register', { username, password });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('X-BJTU-Auth-Protocol'), '1');
    assert.match(res.headers.get('set-cookie'), /HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/);
    return { ...await res.json(), cookie: res.headers.get('set-cookie').split(';')[0] };
  }
  const state = game.npcCast.meet(game.createGame({ seed: 'npc-api' }), 'linXia');
  const chat = game.characterAgent.chatPayload(state, '你好', [], null, 'linXia');
  const terms = Array.from({ length: 6 }, () => ({ text: '走走？', reply: '好啊。' }));
  const requests = [chat, game.characterAgent.chatPayload(state, '', [], { kind: 'proactive', place: 'track' }, 'linXia'),
    { npcId: 'linXia', kind: 'summary', context: { previous: '', turns: terms } },
    { npcId: 'linXia', kind: 'reflection', context: { term: 1, previousCore: '', previousReflection: '', events: [], memories: [] } }];
  return { store, calls, post, startAccount, chat, requests, advance: ms => { now += ms; } };
}

test('服务端缺少模型密钥时保留账号额度，客户端仍可使用本地回应', async t => {
  const { startAccount, post, chat, calls, store } = await fixture(t, '');
  const { cookie, id } = await startAccount();
  for (let i = 0; i < 7; i++) assert.equal((await post('npc-chat', chat, cookie)).status, 503);
  assert.equal(calls.length, 0);
  assert.deepEqual(store.records(id), []);
});

test('超限请求体返回格式提示，拒绝后可以继续正常聊天', async t => {
  const { startAccount, post, chat, calls } = await fixture(t);
  const { cookie } = await startAccount();
  assert.equal((await post('npc-chat', ' '.repeat(25000), cookie)).status, 400);
  assert.equal((await post('npc-chat', { ...chat, messages: [] }, cookie)).status, 400);
  assert.equal((await post('npc-chat', chat, cookie)).status, 200);
  assert.equal(calls.length, 1);
});

test('同一来源十分钟内最多提交五次注册，注册与登录额度独立', async t => {
  let now = Date.now();
  const store = openAccounts(':memory:', () => now);
  t.after(() => store.close());
  const player = await store.register('player0', password, 'a');
  for (let i = 1; i < 5; i++) assert.ok((await store.register('player' + i, password, 'a')).id);
  assert.equal((await store.register('player5', password, 'a')).status, 429);
  assert.equal((await store.login('player0', password, 'a')).id, player.id);
  assert.ok((await store.register('player5', password, 'b')).id);
  now += 60000 * 10;
  assert.ok((await store.register('player6', password, 'a')).id);
});

test('匿名会话发放关闭，注册与登录签发账号会话，退出及过期后必须重新登录', async t => {
  const { startAccount, post, chat, calls, advance, store } = await fixture(t);
  assert.equal((await post('npc-chat', chat)).status, 401);
  assert.equal((await post('npc-account/session', {})).status, 401);
  assert.equal((await post('npc-account/login', { username: 'tester', password })).status, 401);
  assert.equal((await post('npc-account/session', {}, '', 'https://another.example')).status, 403);
  assert.equal((await post('npc-account/register', { username: 'tester', password }, '', 'https://another.example')).status, 403);
  assert.equal((await post('npc-account/register', { username: 'tester', password: 'short' })).status, 400);
  const account = await startAccount();
  assert.deepEqual(Object.keys(account).sort(), ['cookie', 'id', 'recoveryCode', 'username']);
  assert.equal((await post('npc-account/register', { username: 'TESTER', password })).status, 409);
  assert.equal((await post('npc-account/login', { username: 'tester', password: 'wrong-password-12' })).status, 401);
  assert.equal((await post('npc-chat', chat, account.cookie, 'https://another.example')).status, 403);
  const repeat = await post('npc-account/session', {}, account.cookie);
  assert.deepEqual(await repeat.json(), { id: account.id, username: 'tester' });
  assert.equal(repeat.headers.get('set-cookie'), null);
  const login = await post('npc-account/login', { username: 'TESTER', password }, account.cookie);
  assert.equal(login.status, 200);
  assert.deepEqual(await login.json(), { id: account.id, username: 'tester' });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.notEqual(cookie, account.cookie);
  assert.equal((await post('npc-chat', chat, account.cookie)).status, 401);
  store.moderate(account.id, true);
  assert.equal((await post('npc-account/session', {}, cookie)).status, 403);
  assert.equal((await post('npc-account/login', { username: 'tester', password })).status, 403);
  assert.equal((await post('npc-chat', chat, cookie)).status, 403);
  store.moderate(account.id, false);
  const logout = await post('npc-account/logout', {}, cookie);
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await post('npc-chat', chat, cookie)).status, 401);
  const secondLogin = await post('npc-account/login', { username: 'tester', password });
  assert.equal(secondLogin.status, 200);
  const secondCookie = secondLogin.headers.get('set-cookie').split(';')[0];
  advance(31 * 86400000);
  assert.equal((await post('npc-chat', chat, secondCookie)).status, 401);
  assert.equal((await post('npc-account/session', {}, secondCookie)).status, 401);
  assert.equal(calls.length, 0);
});

test('升级旧数据库后，已有游客凭证不能得到在线对话权限，注册密码仅保存盐和哈希', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bjtu-auth-'));
  const file = path.join(dir, 'accounts.sqlite');
  const now = Date.now();
  const original = openAccounts(file, () => now);
  original.close();
  const db = new DatabaseSync(file);
  const legacyToken = 'old-guest-cookie';
  db.prepare('INSERT INTO accounts(id,code_hash) VALUES(?,?)').run(1, 'guest-hash');
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(legacyToken).digest('hex'), 1, now + 86400000);
  db.close();
  const store = openAccounts(file, () => now);
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  assert.equal(store.identify(legacyToken).status, 401);
  assert.equal(store.reserve(legacyToken).status, 401);
  const account = await store.register('tester', password, 'a', legacyToken);
  assert.notEqual(account.id, 1);
  assert.equal(store.identify(account.token).id, account.id);
  const read = new DatabaseSync(file);
  try {
    const saved = read.prepare('SELECT salt,password_hash FROM user_credentials WHERE account=?').get(account.id);
    assert.match(saved.salt, /^[a-f0-9]{32}$/);
    assert.match(saved.password_hash, /^[a-f0-9]{64}$/);
    assert.notEqual(saved.password_hash, password);
    assert.equal(read.prepare('SELECT count(*) AS n FROM sessions WHERE account=1').get().n, 0);
  } finally { read.close(); }
});

test('重新登录及多次签发会话共享同一账号的模型额度和封禁', async t => {
  const { startAccount, post, chat, calls, store } = await fixture(t);
  const account = await startAccount();
  for (let i = 0; i < 5; i++) assert.equal((await post('npc-chat', chat, account.cookie)).status, 200);
  const login = await post('npc-account/login', { username: account.username, password });
  assert.equal(login.status, 200);
  const anotherCookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await login.json()).id, account.id);
  assert.equal((await post('npc-chat', chat, anotherCookie)).status, 429);
  assert.equal(calls.length, 5);
  store.moderate(account.id, true);
  assert.equal((await post('npc-chat', chat, anotherCookie)).status, 403);
});

test('同一账号的密码尝试额度跨来源生效', async t => {
  let now = Date.now();
  const store = openAccounts(':memory:', () => now);
  t.after(() => store.close());
  const account = await store.register('tester', password, 'registration');
  for (let i = 0; i < 10; i++) assert.equal((await store.login('tester', 'wrong-password-12', 'ip' + i)).status, 401);
  assert.equal((await store.login('tester', password, 'other')).status, 429);
  now += 60000 * 10;
  assert.equal((await store.login('tester', password, 'other')).id, account.id);
});

test('恢复码仅在生成时返回，重置一次后撤销该账号的所有会话', async t => {
  const { startAccount, post, chat, calls } = await fixture(t);
  const original = await startAccount();
  assert.match(original.recoveryCode, /^(?:[A-Z0-9]{4}-){5}[A-Z0-9]{4}$/);
  assert.equal((await post('npc-account/recovery-code', { password })).status, 401);
  const login = await post('npc-account/login', { username: original.username, password });
  assert.deepEqual(await login.json(), { id: original.id, username: original.username });
  const anotherCookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await post('npc-account/recovery-code', { password: 'a-wrong-password' }, original.cookie)).status, 401);
  const replacement = await post('npc-account/recovery-code', { password }, original.cookie);
  assert.equal(replacement.status, 200);
  assert.match(replacement.headers.get('cache-control'), /no-store/);
  const { recoveryCode } = await replacement.json();
  assert.notEqual(recoveryCode, original.recoveryCode);
  const reset = { username: original.username, recoveryCode: original.recoveryCode, password: 'new-test-password-12' };
  assert.equal((await post('npc-account/reset-password', reset)).status, 401);
  reset.recoveryCode = recoveryCode.toLowerCase().replaceAll('-', ' ');
  const attempts = await Promise.all([post('npc-account/reset-password', reset), post('npc-account/reset-password', reset)]);
  assert.deepEqual(attempts.map(res => res.status).sort(), [200, 401]);
  assert.ok(attempts.every(res => !res.headers.has('set-cookie')));
  assert.equal((await post('npc-chat', chat, original.cookie)).status, 401);
  assert.equal((await post('npc-chat', chat, anotherCookie)).status, 401);
  assert.equal((await post('npc-account/login', { username: original.username, password })).status, 401);
  const relogin = await post('npc-account/login', { username: original.username, password: reset.password });
  assert.equal(relogin.status, 200);
  assert.equal((await relogin.json()).id, original.id);
  assert.equal(calls.length, 0);
});

test('无恢复码表的旧账号升级后可生成恢复码，数据库仅保存哈希', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bjtu-recovery-'));
  const file = path.join(dir, 'accounts.sqlite');
  const original = openAccounts(file);
  const account = await original.register('existing', password, 'test');
  original.close();
  const legacy = new DatabaseSync(file);
  legacy.exec('DROP TABLE recovery_codes');
  legacy.close();
  const upgraded = openAccounts(file);
  t.after(() => { upgraded.close(); rmSync(dir, { recursive: true, force: true }); });
  assert.equal(upgraded.identify(account.token).id, account.id);
  const replacement = await upgraded.replaceRecoveryCode(account.token, password, 'test');
  assert.match(replacement.recoveryCode, /^(?:[A-Z0-9]{4}-){5}[A-Z0-9]{4}$/);
  const db = new DatabaseSync(file);
  try {
    const savedHash = db.prepare('SELECT code_hash FROM recovery_codes WHERE account=?').get(account.id).code_hash;
    assert.equal(savedHash, createHash('sha256').update(replacement.recoveryCode.replaceAll('-', '')).digest('hex'));
  } finally { db.close(); }
});

test('聊天、主动邀请、摘要、反思均由服务端组装，且共用滚动分钟额度', async t => {
  const { startAccount, post, calls, requests, chat, advance } = await fixture(t);
  const { cookie } = await startAccount();
  for (const body of requests) {
    const result = await post('npc-chat', body, cookie);
    assert.equal(result.status, 200, JSON.stringify(body));
    assert.ok((await result.json()).reply);
    assert.deepEqual(calls.at(-1).messages.map(row => row.role), ['system', 'user']);
    assert.match(calls.at(-1).messages[0].content, /林夏/);
  }
  const responses = await Promise.all([1, 2, 3].map(() => post('npc-chat', chat, cookie)));
  assert.deepEqual(responses.map(res => res.status).sort(), [200, 429, 429]);
  assert.equal(calls.length, 5);
  advance(60000);
  assert.equal((await post('npc-chat', chat, cookie)).status, 200);
});

test('余知微在线首轮、回忆评审和多项答复使用同源接口和相同额度', async t => {
  const line = '我负责核对志愿名单。';
  const { startAccount, post, calls, store, chat } = await fixture(t, 'test-only', request => {
    const task = request.messages[0].content;
    if (task.includes('按玩家的问题挑选')) return '{"status":"missing","groups":[]}';
    if (task.includes('按给定分项核对')) return '{"v":[{"i":1,"s":"missing"}]}';
    if (task.includes('顺序输出 2 项')) return '{"parts":["上次在南门见面。","具体是哪本书，我记不清了。"],"intent":"none"}';
    if (task.includes('只能邀请给出的活动')) return JSON.stringify({ say: line, intent: 'none' });
    return JSON.stringify({ basis: [['talk']], say: line, intent: 'none', farewell: 'none' });
  });
  const account = await startAccount();
  const npcId = 'yuZhiwei';
  const state = game.npcCast.meet(game.createGame({ seed: 'yu-npc-transport' }), npcId);
  const round = game.beginNpcConversation(state, { npcId, place: 'gate' });
  assert.ok(round.ok, round.reason);
  const decision = await game.characterAgent.request({
    state: round.state, npcId, place: 'gate', text: '今天志愿活动忙吗？', candidates: [], relay: '/api/npc-chat',
    fetchFn: (_, { body }) => post('npc-chat', body, account.cookie)
  });
  assert.equal(decision.source, 'online');
  assert.equal(decision.say, line);
  const messages = [{ role: 'system', content: '从已知资料作答。' }, { role: 'user', content: '上次在哪里见面？' }];
  assert.equal((await post('npc-chat', { version: 2, npcId, kind: 'recallSelection', messages }, account.cookie)).status, 200);
  assert.equal((await post('npc-chat', { version: 2, npcId, kind: 'recallReview', messages }, account.cookie)).status, 200);
  assert.equal((await post('npc-chat', { version: 2, npcId, kind: 'chat', messages, candidates: [],
    allowFarewell: true, allowLookup: false, parts: 2 }, account.cookie)).status, 200);
  assert.equal((await post('npc-chat', chat, account.cookie)).status, 200);
  assert.equal((await post('npc-chat', chat, account.cookie)).status, 429);
  assert.equal(calls.length, 5);
  assert.match(calls[0].messages[0].content, /余知微/);
  assert.equal(store.records(account.id).length, 0);
});

test('三次格式错误触发临时封禁，正常聊天和额度耗尽不计违规；管理员可查看、解封、封禁', async t => {
  const { startAccount, post, store, calls, chat, advance } = await fixture(t);
  const { id, cookie } = await startAccount();
  assert.equal((await post('npc-chat', { ...chat, text: '可以换个话题吗？' }, cookie)).status, 200);
  assert.equal(store.records(id).length, 0);
  for (const [body, expected] of [[{ messages: [] }, 400], [ { ...chat, npcId: 'unknown' }, 400 ], ['{', 403]]) {
    assert.equal((await post('npc-chat', body, cookie)).status, expected);
  }
  assert.equal((await post('npc-chat', chat, cookie)).status, 403);
  assert.equal(store.records(id).filter(row => row.reason.startsWith('格式错误')).length, 3);
  advance(15 * 60000);
  assert.equal((await post('npc-chat', chat, cookie)).status, 200);
  store.moderate(id, true);
  assert.equal((await post('npc-chat', chat, cookie)).status, 403);
  store.moderate(id, false);
  assert.equal((await post('npc-chat', { ...chat, context: { ...chat.context, turns: [{}] } }, cookie)).status, 400);
  assert.equal((await post('npc-chat', chat, cookie)).status, 200);
  assert.equal(calls.length, 3);
});

test('超过旧版每日限额仍可继续，重开数据库后继续累计连续满额分钟', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bjtu-npc-'));
  const file = path.join(dir, 'accounts.sqlite');
  let now = Date.UTC(2026, 10, 25, 15, 30), store = openAccounts(file, () => now);
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const players = [];
  for (let i = 0; i < 25; i++) players.push(await store.register('player' + i, password, 'player' + i));
  for (let minute = 0; minute < 5; minute++) {
    for (const player of players) for (let n = 0; n < 5; n++) assert.equal(store.reserve(player.token).id, player.id);
    now += 60000;
  }
  const [player, other] = players;
  for (let minute = 5; minute < 14; minute++) {
    for (let n = 0; n < 5; n++) assert.equal(store.reserve(player.token).id, player.id);
    now += 60000;
  }
  store.close(); store = openAccounts(file, () => now);
  assert.deepEqual(store.identify(player.token), { id: player.id, username: 'player0' });
  for (let n = 0; n < 5; n++) assert.equal(store.reserve(player.token).id, player.id);
  store.close(); store = openAccounts(file, () => now);
  assert.equal(store.reserve(player.token).status, 403);
  assert.equal(store.reserve(other.token).id, other.id);
});

test('北京时间午夜前的请求仍占用滚动分钟额度', async t => {
  let now = Date.UTC(2026, 10, 25, 15, 59, 30);
  const store = openAccounts(':memory:', () => now);
  t.after(() => store.close());
  const player = await store.register('player', password, 'player');
  for (let n = 0; n < 5; n++) assert.equal(store.reserve(player.token).id, player.id);
  assert.equal(store.reserve(player.token).status, 429);
  now += 30000;
  assert.equal(store.reserve(player.token).status, 429);
  now += 30000;
  assert.equal(store.reserve(player.token).id, player.id);
  assert.equal(store.records(player.id).length, 0);
});

test('连续 15 分钟用完额度后，NPC 接口封禁该账号 24 小时', async t => {
  const { startAccount, post, chat, calls, store, advance } = await fixture(t);
  const { id, cookie } = await startAccount();
  for (let minute = 0; minute < 15; minute++) {
    for (let n = 0; n < 5; n++) {
      assert.equal((await post('npc-chat', chat, cookie)).status, 200);
      if (n < 4) advance(100);
    }
    if (minute < 14) {
      assert.equal((await post('npc-chat', chat, cookie)).status, 429);
      advance(59600);
    }
  }
  assert.equal((await post('npc-chat', chat, cookie)).status, 403);
  assert.equal((await post('npc-account/session', {}, cookie)).status, 403);
  assert.equal(calls.length, 75);
  assert.deepEqual(store.records(id).map(record => record.reason), ['连续15分钟用满在线对话额度，暂停24小时']);
  advance(86400000 - 1);
  assert.equal((await post('npc-chat', chat, cookie)).status, 403);
  advance(1);
  assert.equal((await post('npc-chat', chat, cookie)).status, 200);
  assert.equal(calls.length, 76);
});

test('未用满的分钟打断连续计数，管理员解封后重新累计', async t => {
  let now = Date.UTC(2026, 10, 25, 8);
  const store = openAccounts(':memory:', () => now);
  t.after(() => store.close());
  const player = await store.register('player', password, 'player');
  for (let minute = 0; minute < 29; minute++) {
    for (let n = 0; n < (minute === 14 ? 4 : 5); n++) assert.equal(store.reserve(player.token).id, player.id);
    now += 60000;
  }
  assert.equal(store.records(player.id).length, 0);
  for (let n = 0; n < 5; n++) assert.equal(store.reserve(player.token).id, player.id);
  assert.equal(store.reserve(player.token).status, 403);
  store.moderate(player.id, false);
  assert.equal(store.reserve(player.token).status, 429);
  now += 60000;
  for (let n = 0; n < 5; n++) assert.equal(store.reserve(player.token).id, player.id);
  assert.equal(store.reserve(player.token).status, 429);
});
