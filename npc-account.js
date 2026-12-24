'use strict';
const CampusNpcAccount = (() => {
  const base = '/api/npc-account/';
  let account = null, checking = null, revision = 0, pausedUntil = 0, reason = '';

  function accept(response, data) {
    return response.headers.get('X-BJTU-NPC-Protocol') === '2'
      && response.headers.get('X-BJTU-Auth-Protocol') === '1'
      && Number.isSafeInteger(data?.id) && typeof data.username === 'string';
  }
  function clear() {
    account = null;
    pausedUntil = 0;
    reason = '';
  }
  function note(status) {
    if (status === 401) { clear(); revision++; return; }
    if (status === 403 || status === 429 || status === 503) {
      reason = status === 403 ? '在线对话已暂停' : status === 429 ? '在线对话暂时达到限额' : '在线对话暂时不可用';
      pausedUntil = Date.now() + 60000;
    }
  }
  async function send(route, body) {
    const options = { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(8000) };
    if (body !== undefined) {
      options.headers = { 'Content-Type': 'application/json' };
      options.body = JSON.stringify(body);
    }
    const response = await fetch(base + route, options);
    return { response, data: await response.json().catch(() => null) };
  }
  function restore() {
    if (checking) return checking;
    const started = revision;
    checking = send('session').then(({ response, data }) => {
      if (started !== revision) return account;
      if (response.ok && accept(response, data)) account = data;
      else clear();
      return account;
    }).catch(() => {
      if (started === revision) clear();
      return account;
    }).finally(() => { checking = null; });
    return checking;
  }
  async function authenticate(route, username, password) {
    const started = ++revision;
    try {
      const { response, data } = await send(route, { username, password });
      if (started !== revision) return { ok: false, error: '账号操作已取消' };
      if (!response.ok) return { ok: false, error: data?.error || '账号服务暂时不可用' };
      if (!accept(response, data)) return { ok: false, error: '站点的账号服务尚未更新' };
      clear();
      account = { id: data.id, username: data.username };
      return { ok: true, account, recoveryCode: data.recoveryCode };
    } catch {
      return { ok: false, error: '无法连接账号服务，可继续使用游客模式' };
    }
  }
  async function recovery(route, body) {
    const started = ++revision;
    try {
      const { response, data } = await send(route, body);
      if (started !== revision) return { ok: false, error: '账号操作已取消' };
      if (!response.ok) return { ok: false, error: data?.error || '密码恢复服务暂时不可用' };
      if (response.headers.get('X-BJTU-Auth-Protocol') !== '1') return { ok: false, error: '站点的账号服务尚未更新' };
      if (route === 'reset-password' && data?.ok === true) { clear(); return { ok: true }; }
      if (route === 'recovery-code' && typeof data?.recoveryCode === 'string' && typeof data.username === 'string') {
        return { ok: true, username: data.username, recoveryCode: data.recoveryCode };
      }
      return { ok: false, error: '密码恢复服务暂时不可用' };
    } catch {
      return { ok: false, error: '无法连接账号服务，请稍后再试' };
    }
  }
  async function logout() {
    const started = ++revision;
    try {
      const { response, data } = await send('logout', {});
      if (started !== revision) return { ok: false, error: '账号操作已取消' };
      if (!response.ok || !data?.ok || response.headers.get('X-BJTU-Auth-Protocol') !== '1') return { ok: false, error: data?.error || '退出登录失败，请重试' };
      clear();
      return { ok: true };
    } catch {
      return { ok: false, error: '无法连接账号服务，请重试退出' };
    }
  }
  async function request(url, options) {
    if (!account) throw Object.assign(new Error('请登录账号后使用在线对话'), { status: 401 });
    options.signal?.throwIfAborted();
    const started = revision;
    const response = await fetch(url, { ...options, credentials: 'same-origin' });
    if (started === revision && !response.ok) note(response.status);
    return response;
  }
  return {
    restore, account: () => account, login: (username, password) => authenticate('login', username, password),
    register: (username, password) => authenticate('register', username, password), logout, request,
    replaceRecoveryCode: password => recovery('recovery-code', { password }),
    resetPassword: (username, recoveryCode, password) => recovery('reset-password', { username, recoveryCode, password }),
    enterGuest: () => { revision++; clear(); },
    available: () => !!account && Date.now() >= pausedUntil,
    unavailableReason: () => !account ? '游客模式仅使用本地对话，请登录后使用在线 NPC' : Date.now() < pausedUntil ? reason : ''
  };
})();
