'use strict';
const CampusNpcAccount = (() => {
  let ready = false, opening = null, pausedUntil = 0, reason = '';
  function note(status) {
    if (status === 403 || status === 429 || status === 503 || status === 401) {
      reason = status === 403 ? '在线对话已暂停' : status === 429 ? '在线对话暂时达到限额'
        : status === 401 ? '浏览器未能保持对话会话' : '在线对话暂时不可用';
      pausedUntil = Date.now() + 60000;
    }
  }
  function unavailable(message) {
    ready = false;
    reason = message;
    pausedUntil = Date.now() + 60000;
    return Object.assign(new Error(message), { status: 503 });
  }
  function missingRoute(status) {
    return status === 404 || status === 405 || status === 501;
  }
  async function startSession() {
    let response;
    try {
      response = await fetch('/api/npc-account/session', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: '{}', signal: AbortSignal.timeout(6000)
      });
    } catch {
      throw unavailable('无法连接站点的对话服务');
    }
    if (missingRoute(response.status)) throw unavailable('当前站点未提供对话服务');
    if (!response.ok) {
      note(response.status);
      throw Object.assign(new Error('NPC session unavailable'), { status: response.status });
    }
    const account = await response.json().catch(() => null);
    if (!Number.isSafeInteger(account?.id)) throw unavailable('当前站点未提供对话服务');
    // 旧服务器会把新版数据当成违规请求。发送玩家台词前先确认接口版本。
    if (response.headers.get('X-BJTU-NPC-Protocol') !== '2') throw unavailable('站点的对话服务尚未更新');
    ready = true;
  }
  function ensureSession() {
    if (!opening) {
      const locks = navigator.locks;
      opening = (locks ? locks.request('bjtu-npc-session', startSession) : startSession())
        .finally(() => { opening = null; });
    }
    return opening;
  }
  async function request(url, options) {
    const wasReady = ready;
    if (!wasReady) await ensureSession();
    options.signal?.throwIfAborted();
    let response = await fetch(url, options);
    if (response.status === 401 && wasReady) {
      ready = false;
      await ensureSession();
      options.signal?.throwIfAborted();
      response = await fetch(url, options);
    }
    if (response.status === 401) ready = false;
    if (missingRoute(response.status)) throw unavailable('当前站点未提供对话服务');
    if (!response.ok) note(response.status);
    return response;
  }
  return { request, available: (interactive = false) => (interactive || ready) && Date.now() >= pausedUntil,
    unavailableReason: () => Date.now() < pausedUntil ? reason : '' };
})();
