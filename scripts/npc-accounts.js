'use strict';
const { DatabaseSync } = require('node:sqlite');
const { createHash, randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { mkdirSync } = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');

const minute = 60000, day = 1440 * minute;
const callsPerMinute = 5, saturatedMinutesForBan = 15;
const sessionAge = 30 * day;
const hash = value => createHash('sha256').update(value).digest('hex');
const denied = (status, error) => ({ status, error });
const unsigned = () => denied(401, '请登录账号后使用在线对话');
const blocked = () => denied(403, '这个账号的在线对话已暂停');
const limited = () => denied(429, '在线对话额度已用完，请稍后再试');
const invalidCredentials = () => denied(401, '账号或密码错误');
const derivePassword = promisify(scrypt);
const passwordOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const dummySalt = randomBytes(16).toString('hex');
const validUsername = value => typeof value === 'string' && /^[a-zA-Z0-9._-]{3,32}$/.test(value);
const validPassword = value => typeof value === 'string' && value.length >= 12 && value.length <= 128;

function openAccounts(file, clock = Date.now) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS accounts(id INTEGER PRIMARY KEY, code_hash TEXT NOT NULL UNIQUE, banned_until INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS user_credentials(account INTEGER PRIMARY KEY REFERENCES accounts(id), username TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, account INTEGER NOT NULL REFERENCES accounts(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS usage(account INTEGER NOT NULL REFERENCES accounts(id), at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS usage_time ON usage(at);
    CREATE INDEX IF NOT EXISTS usage_account ON usage(account, at);
    CREATE TABLE IF NOT EXISTS audit(account INTEGER NOT NULL REFERENCES accounts(id), at INTEGER NOT NULL, reason TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS audit_account ON audit(account, at);
    CREATE TABLE IF NOT EXISTS auth_attempts(client TEXT NOT NULL, action TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS auth_time ON auth_attempts(at);
    CREATE INDEX IF NOT EXISTS auth_client_action ON auth_attempts(client, action, at);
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
    // Existing anonymous accounts have no registered credentials and cannot authorize model calls.
    const row = query('SELECT a.id,a.banned_until,c.username FROM sessions s JOIN accounts a ON s.account=a.id JOIN user_credentials c ON c.account=a.id WHERE token=? AND expires>?').get(hash(token), clock());
    if (!row) return unsigned();
    return row.banned_until > clock() ? blocked() : { id: row.id, username: row.username };
  }
  function authAttempt(client, username, register) {
    return transaction(() => {
      const now = clock(), key = hash(client);
      query('DELETE FROM auth_attempts WHERE at <= ?').run(now - day);
      const count = (clientKey, action, since) => query('SELECT count(*) AS n FROM auth_attempts WHERE client=? AND action=? AND at>?').get(clientKey, action, since).n;
      const add = (clientKey, action) => query('INSERT INTO auth_attempts VALUES(?,?,?)').run(clientKey, action, now);
      if (register) {
        if (count(key, 'user-register', now - 10 * minute) >= 5 || count(key, 'user-register', now - day) >= 30) return denied(429, '注册过于频繁，请稍后再试');
        add(key, 'user-register');
      } else {
        const userKey = hash(username);
        if (count(key, 'login-ip', now - 10 * minute) >= 30 || count(userKey, 'login-user', now - 10 * minute) >= 10) return denied(429, '登录尝试过于频繁，请稍后再试');
        add(key, 'login-ip');
        add(userKey, 'login-user');
      }
      return null;
    });
  }
  function issueSession(id, username, previousToken) {
    const now = clock();
    query('DELETE FROM sessions WHERE expires <= ?').run(now);
    if (previousToken) query('DELETE FROM sessions WHERE token=?').run(hash(previousToken));
    const token = randomBytes(32).toString('hex');
    query('INSERT INTO sessions VALUES(?,?,?)').run(hash(token), id, now + sessionAge);
    return { id, username, token };
  }
  async function register(username, password, client, previousToken = '') {
    if (!validUsername(username) || !validPassword(password)) return denied(400, '账号须为 3～32 位字母、数字、点、下划线或连字符，密码须为 12～128 个字符');
    username = username.toLowerCase();
    const limit = authAttempt(client, username, true);
    if (limit) return limit;
    const salt = randomBytes(16).toString('hex');
    const passwordHash = (await derivePassword(password, salt, 32, passwordOptions)).toString('hex');
    return transaction(() => {
      if (query('SELECT 1 FROM user_credentials WHERE username=?').get(username)) return denied(409, '账号已存在');
      const id = Number(query('INSERT INTO accounts(code_hash) VALUES(lower(hex(randomblob(32))))').run().lastInsertRowid);
      query('INSERT INTO user_credentials VALUES(?,?,?,?)').run(id, username, salt, passwordHash);
      return issueSession(id, username, previousToken);
    });
  }
  async function login(username, password, client, previousToken = '') {
    if (!validUsername(username) || !validPassword(password)) return invalidCredentials();
    username = username.toLowerCase();
    const limit = authAttempt(client, username, false);
    if (limit) return limit;
    const row = query('SELECT c.account,c.salt,c.password_hash FROM user_credentials c WHERE username=?').get(username);
    const candidate = await derivePassword(password, row?.salt || dummySalt, 32, passwordOptions);
    if (!timingSafeEqual(candidate, row ? Buffer.from(row.password_hash, 'hex') : Buffer.alloc(32)) || !row) return invalidCredentials();
    return transaction(() => {
      const account = query('SELECT banned_until FROM accounts WHERE id=?').get(row.account);
      if (account.banned_until > clock()) return blocked();
      query("DELETE FROM auth_attempts WHERE client=? AND action='login-user'").run(hash(username));
      return issueSession(row.account, username, previousToken);
    });
  }
  function logout(token) {
    if (token) query('DELETE FROM sessions WHERE token=?').run(hash(token));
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
  return { register, login, logout, identify, invalid, reserve,
    moderate: (id, ban) => transaction(() => moderate(id, ban)),
    accounts: () => query('SELECT a.id,c.username,a.banned_until FROM accounts a LEFT JOIN user_credentials c ON c.account=a.id ORDER BY a.id').all(),
    records: id => query('SELECT account,at,reason FROM audit WHERE account=? ORDER BY rowid DESC LIMIT 100').all(id),
    close: () => db.close()
  };
}
module.exports = { openAccounts, sessionAge };
