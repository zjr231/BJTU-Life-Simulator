'use strict';
const { DatabaseSync } = require('node:sqlite');
const { createHash, randomBytes } = require('node:crypto');
const { mkdirSync } = require('node:fs');
const path = require('node:path');

const minute = 60000, day = 1440 * minute;
const callsPerMinute = 5, saturatedMinutesForBan = 15;
const sessionAge = 30 * day;
const hash = value => createHash('sha256').update(value).digest('hex');
const denied = (status, error) => ({ status, error });
const unsigned = () => denied(401, '对话会话已过期');
const blocked = () => denied(403, '这个账号的在线对话已暂停');
const limited = () => denied(429, '在线对话额度已用完，请稍后再试');

function openAccounts(file, clock = Date.now) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS accounts(id INTEGER PRIMARY KEY, code_hash TEXT NOT NULL UNIQUE, banned_until INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, account INTEGER NOT NULL REFERENCES accounts(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS usage(account INTEGER NOT NULL REFERENCES accounts(id), at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS usage_time ON usage(at);
    CREATE INDEX IF NOT EXISTS usage_account ON usage(account, at);
    CREATE TABLE IF NOT EXISTS audit(account INTEGER NOT NULL REFERENCES accounts(id), at INTEGER NOT NULL, reason TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS audit_account ON audit(account, at);
    CREATE TABLE IF NOT EXISTS auth_attempts(client TEXT NOT NULL, action TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS auth_time ON auth_attempts(at);
  `);
  const query = sql => db.prepare(sql);
  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = action(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function log(id, reason) { query('INSERT INTO audit VALUES(?,?,?)').run(id, clock(), reason); }
  function identify(token) {
    if (!token) return unsigned();
    const row = query('SELECT a.id,a.banned_until FROM sessions s JOIN accounts a ON s.account=a.id WHERE token=? AND expires>?').get(hash(token), clock());
    if (!row) return unsigned();
    return row.banned_until > clock() ? blocked() : { id: row.id };
  }
  function guestSession(token, client) {
    return transaction(() => {
      const current = identify(token);
      if (current.status !== 401) return current;
      const now = clock(), key = hash(client);
      query('DELETE FROM auth_attempts WHERE at <= ?').run(now - day);
      query('DELETE FROM sessions WHERE expires <= ?').run(now);
      const hits = query("SELECT count(*) AS n FROM auth_attempts WHERE client=? AND action='register' AND at>?").get(key, now - 10 * minute).n;
      if (hits >= 30) return denied(429, '新建对话身份过于频繁，请稍后再试');
      query("INSERT INTO auth_attempts VALUES(?,'register',?)").run(key, now);
      // Keep the original account schema and IDs so existing sessions, bans and usage remain valid.
      const id = Number(query('INSERT INTO accounts(code_hash) VALUES(lower(hex(randomblob(32))))').run().lastInsertRowid);
      const fresh = randomBytes(32).toString('hex');
      query('INSERT INTO sessions VALUES(?,?,?)').run(hash(fresh), id, now + sessionAge);
      return { id, token: fresh };
    });
  }
  function moderate(id, ban) {
    const changed = query('UPDATE accounts SET banned_until=? WHERE id=?').run(ban ? Number.MAX_SAFE_INTEGER : 0, id).changes;
    if (!changed) throw new Error('没有这个账号');
    log(id, ban ? '管理员封禁' : '管理员解封');
  }
  function invalid(token, reason) {
    return transaction(() => {
      const account = identify(token);
      if (account.error) return account;
      log(account.id, '格式错误/' + reason);
      const strikes = query("SELECT count(*) AS n FROM audit WHERE account=? AND at>? AND reason LIKE '格式错误/%' AND rowid>coalesce((SELECT max(rowid) FROM audit WHERE account=? AND reason='管理员解封'),0)").get(account.id, clock() - 10 * minute, account.id).n;
      if (strikes < 3) return denied(400, 'NPC 请求格式有误');
      query('UPDATE accounts SET banned_until=? WHERE id=?').run(clock() + 15 * minute, account.id);
      log(account.id, '连续格式错误，暂停15分钟');
      return blocked();
    });
  }
  function reserve(token) {
    return transaction(() => {
      const account = identify(token);
      if (account.error) return account;
      const now = clock();
      // 限流使用滚动 60 秒，连续满额按钟表分钟分组，留足最近 15 组。
      const firstMinute = Math.floor(now / minute) * minute - (saturatedMinutesForBan - 1) * minute;
      query('DELETE FROM usage WHERE at < ?').run(firstMinute);
      const count = query('SELECT count(*) AS n FROM usage WHERE account=? AND at>?').get(account.id, now - minute).n;
      if (count >= callsPerMinute) return limited();
      query('INSERT INTO usage VALUES(?,?)').run(account.id, now);
      if (count + 1 === callsPerMinute) {
        const fullMinutes = query(`
          SELECT count(*) AS n FROM (
            SELECT 1 FROM usage WHERE account=? AND at BETWEEN ? AND ?
              AND at>coalesce((SELECT max(at) FROM audit WHERE account=? AND reason='管理员解封'), -1)
            GROUP BY CAST(at / ? AS INTEGER) HAVING count(*)>=?
          )
        `).get(account.id, firstMinute, now, account.id, minute, callsPerMinute).n;
        if (fullMinutes === saturatedMinutesForBan) {
          query('UPDATE accounts SET banned_until=? WHERE id=?').run(now + day, account.id);
          log(account.id, '连续15分钟用满在线对话额度，暂停24小时');
        }
      }
      return account;
    });
  }
  return { guestSession, identify, invalid, reserve,
    moderate: (id, ban) => transaction(() => moderate(id, ban)),
    accounts: () => query('SELECT id,banned_until FROM accounts ORDER BY id').all(),
    records: id => query('SELECT account,at,reason FROM audit WHERE account=? ORDER BY rowid DESC LIMIT 100').all(id),
    close: () => db.close()
  };
}
module.exports = { openAccounts, sessionAge };
