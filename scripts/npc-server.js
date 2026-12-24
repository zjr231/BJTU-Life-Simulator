'use strict';
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const { openAccounts, sessionAge } = require('./npc-accounts.js');
const { validRequest, modelRequest, validReply, record } = require('./npc-request.js');
const { openPlaythroughs } = require('./playthrough-store.js');
const { openEvents } = require('./event-store.js');
const playthroughPath = '/api/playthroughs';
const eventsPath = '/api/player-events';

const chatPath = '/api/npc-chat';
const sessionPath = '/api/npc-account/session';
const registerPath = '/api/npc-account/register';
const loginPath = '/api/npc-account/login';
const logoutPath = '/api/npc-account/logout';
const recoveryCodePath = '/api/npc-account/recovery-code';
const passwordResetPath = '/api/npc-account/reset-password';
const maxBody = 32 * 1024;
const cookieName = 'bjtu_npc_session';
const empty = record({});
const string = value => typeof value === 'string';
const credentials = record({ username: string, password: string });
const recoveryRequest = record({ password: string });
const resetRequest = record({ username: string, recoveryCode: string, password: string });
const accountHeaders = { 'X-BJTU-NPC-Protocol': '2', 'X-BJTU-Auth-Protocol': '1' };
async function readJson(req, limit = maxBody) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new Error('类型');
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) { req.resume(); throw new Error('长度'); }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new Error('JSON'); }
}

function createService({ store, playthroughs, events, apiKey, origin, fetchFn = fetch, trustProxy = false, servePage }) {
  const originUrl = origin && new URL(origin);
  const secure = originUrl?.protocol === 'https:' ? '; Secure' : '';
  function cookie(token) {
    return cookieName + '=' + token + '; Path=/api/; HttpOnly; SameSite=Strict; Max-Age=' + (token ? sessionAge / 1000 : 0) + secure;
  }
  const uploadCounts = new Map();
  let uploadWindowEnds = 0;
  function allowUpload(client) {
    if (Date.now() >= uploadWindowEnds) { uploadCounts.clear(); uploadWindowEnds = Date.now() + 60000; }
    const count = uploadCounts.get(client) || 0;
    if (count >= 120) return false;
    uploadCounts.set(client, count + 1);
    return true;
  }
  // Analytics batches are fire-and-forget; keep a separate budget so a noisy
  // tab cannot starve NPC chat or save uploads.
  const eventCounts = new Map();
  let eventWindowEnds = 0;
  function allowEvents(client) {
    if (Date.now() >= eventWindowEnds) { eventCounts.clear(); eventWindowEnds = Date.now() + 60000; }
    const count = eventCounts.get(client) || 0;
    if (count >= 60) return false;
    eventCounts.set(client, count + 1);
    return true;
  }
  async function handle(req, res) {
    function send(status, data, extra = {}) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
      res.end(JSON.stringify(data));
    }
    const reject = result => send(result.status, { error: result.error });
    const token = (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1) || '';
    const url = req.url;
    if (servePage && !url.startsWith('/api/')) return servePage(req, res);
    if (![chatPath, sessionPath, registerPath, loginPath, logoutPath, recoveryCodePath, passwordResetPath, playthroughPath, eventsPath].includes(url)) return send(404, { error: '未知接口' });
    const readSession = url === sessionPath && req.method === 'GET';
    if (!readSession && req.method !== 'POST') return send(405, { error: '请求方式不正确' });
    if (!originUrl && !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host || '')) return send(403, { error: '请配置游戏站点地址' });
    const expectedOrigin = originUrl?.origin || 'http://' + req.headers.host;
    if (req.headers.origin && req.headers.origin !== expectedOrigin || req.headers['sec-fetch-site'] === 'cross-site') return send(403, { error: '请从游戏站点访问' });
    const client = trustProxy && req.headers['x-real-ip'] || req.socket.remoteAddress;
    if (url === playthroughPath) {
      if (!playthroughs) return send(503, { error: '存档服务尚未启动' });
      if (!allowUpload(client)) return send(429, { error: '请稍后重试' });
      let capture;
      try { capture = await readJson(req, 2 * 1024 * 1024); }
      catch (error) { return send(error.message === '长度' ? 413 : 400, { error: '存档请求大小或格式有误' }); }
      const result = playthroughs.record(capture);
      return result.error ? reject(result) : send(200, { ok: true });
    }
    if (url === eventsPath) {
      if (!events) return send(503, { error: '统计服务尚未启动' });
      if (!allowEvents(client)) return send(429, { error: '请稍后重试' });
      let body;
      try { body = await readJson(req, 64 * 1024); }
      catch (error) { return send(error.message === '长度' ? 413 : 400, { error: '统计请求大小或格式有误' }); }
      const result = events.record(body);
      if (result.error) return send(result.status || 400, { error: result.error });
      return send(200, { ok: true, accepted: result.accepted, duplicates: result.duplicates });
    }
    if (readSession || url === chatPath) {
      const account = store.identify(token);
      if (account.error) return reject(account);
      if (readSession) return send(200, account, accountHeaders);
    }
    let body;
    try { body = await readJson(req); }
    catch (error) { return url === chatPath ? reject(store.invalid(token, ['类型','长度'].includes(error.message) ? error.message : 'JSON')) : send(400, { error: '无效的账号请求' }); }
    if (url === sessionPath) {
      if (!empty(body)) return send(400, { error: '无效的会话请求' });
      const result = store.identify(token);
      if (result.error) return reject(result);
      return send(200, result, accountHeaders);
    }
    if (url === registerPath || url === loginPath) {
      if (!credentials(body)) return send(400, { error: '请输入账号和密码' });
      const authenticate = url === registerPath ? store.register : store.login;
      const result = await authenticate(body.username, body.password, client, token);
      if (result.error) return reject(result);
      const { id, username, recoveryCode } = result;
      return send(200, { id, username, recoveryCode }, { ...accountHeaders, 'Set-Cookie': cookie(result.token) });
    }
    if (url === recoveryCodePath) {
      if (!recoveryRequest(body)) return send(400, { error: '请输入当前密码' });
      const result = await store.replaceRecoveryCode(token, body.password, client);
      return result.error ? reject(result) : send(200, result, accountHeaders);
    }
    if (url === passwordResetPath) {
      if (!resetRequest(body)) return send(400, { error: '请输入账号、恢复码和新密码' });
      const result = await store.resetPassword(body.username, body.recoveryCode, body.password, client);
      return result.error ? reject(result) : send(200, result, accountHeaders);
    }
    if (url === logoutPath) {
      if (!empty(body)) return send(400, { error: '无效的退出请求' });
      store.logout(token);
      return send(200, { ok: true }, { ...accountHeaders, 'Set-Cookie': cookie('') });
    }
    if (!validRequest(body)) return reject(store.invalid(token, '字段'));
    if (!apiKey) return send(503, { error: '在线对话尚未配置' });
    const reserved = store.reserve(token);
    if (reserved.error) return reject(reserved);
    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once('close', abort);
    try {
      const upstream = await fetchFn('https://api.deepseek.com/chat/completions', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
        body: JSON.stringify(modelRequest(body)), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)])
      });
      if ([401, 402, 403, 429].includes(upstream.status)) return send(503, { error: '在线模型暂时不可用' });
      if (!upstream.ok) throw new Error('upstream');
      const choice = (await upstream.json()).choices?.[0];
      const reply = choice?.message?.content;
      if ((choice?.finish_reason && choice.finish_reason !== 'stop') || !validReply(body, reply)) return send(502, { error: '回复格式有误', code: 'invalid-reply' });
      return send(200, { reply });
    } catch {
      if (!controller.signal.aborted) return send(502, { error: '在线人物暂时无法回复' });
    } finally {
      res.removeListener('close', abort);
    }
  }
  return http.createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (req, res) => {
    handle(req, res).catch(() => { if (!res.headersSent) res.writeHead(500, { 'Cache-Control': 'no-store' }); res.end(); });
  });
}

if (require.main === module) {
  const accountFile = process.env.NPC_DB || path.join(os.homedir(), '.bjtu-life', 'npc.sqlite');
  const store = openAccounts(accountFile);
  const [command = 'serve', id] = process.argv.slice(2);
  if (command === 'serve') {
    const database = path.join(path.dirname(accountFile), 'playthroughs.sqlite');
    const playthroughs = openPlaythroughs(database);
    const events = openEvents(database);
    const server = createService({ store, playthroughs, events, apiKey: process.env.DEEPSEEK_API_KEY, origin: process.env.NPC_ORIGIN, trustProxy: process.env.NPC_TRUST_PROXY === '1' });
    server.listen(Number(process.env.NPC_PORT || 8080), '127.0.0.1', () => console.log('NPC API listening on', server.address().port));
  } else {
    try {
      if (command === 'accounts') console.table(store.accounts());
      else if (!/^[1-9]\d*$/.test(id || '')) throw new Error('用法：accounts | records ID | ban ID | unban ID');
      else if (command === 'records') console.table(store.records(Number(id)));
      else if (['ban', 'unban'].includes(command)) store.moderate(Number(id), command === 'ban');
      else throw new Error('未知账号管理命令');
    } finally { store.close(); }
  }
}
module.exports = { createService };
