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
const invalidRecoveryCode = () => denied(401, '账号或恢复码无效');
const derivePassword = promisify(scrypt);
const passwordOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const dummySalt = randomBytes(16).toString('hex');
const validUsername = value => typeof value === 'string' && /^[a-zA-Z0-9._-]{3,32}$/.test(value);
const validPassword = value => typeof value === 'string' && value.length >= 12 && value.length <= 128;
const recoveryAlphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const recoveryPattern = /^[0-9A-HJKMNP-TV-Z]{24}$/;

async function passwordMatches(password, credentials) {
  const candidate = await derivePassword(password, credentials?.salt || dummySalt, 32, passwordOptions);
  const expected = credentials ? Buffer.from(credentials.password_hash, 'hex') : Buffer.alloc(32);
  return timingSafeEqual(candidate, expected) && !!credentials;
}

function openAccounts(file, clock = Date.now) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS accounts(id INTEGER PRIMARY KEY, code_hash TEXT NOT NULL UNIQUE, banned_until INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS user_credentials(account INTEGER PRIMARY KEY REFERENCES accounts(id), username TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS recovery_codes(account INTEGER PRIMARY KEY REFERENCES user_credentials(account), code_hash TEXT NOT NULL);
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
  function authAttempt(client, username, action) {
    return transaction(() => {
      const now = clock(), key = hash(client);
      query('DELETE FROM auth_attempts WHERE at <= ?').run(now - day);
      const count = (clientKey, action, since) => query('SELECT count(*) AS n FROM auth_attempts WHERE client=? AND action=? AND at>?').get(clientKey, action, since).n;
      const add = (clientKey, action) => query('INSERT INTO auth_attempts VALUES(?,?,?)').run(clientKey, action, now);
      if (action === 'register') {
        if (count(key, 'user-register', now - 10 * minute) >= 5 || count(key, 'user-register', now - day) >= 30) return denied(429, '注册过于频繁，请稍后再试');
        add(key, 'user-register');
      } else {
        const userKey = hash(username);
        const ipAction = action + '-ip', userAction = action + '-user';
        if (count(key, ipAction, now - 10 * minute) >= 30 || count(userKey, userAction, now - 10 * minute) >= 10) {
          return denied(429, action === 'recover' ? '重置尝试过于频繁，请稍后再试' : '登录尝试过于频繁，请稍后再试');
        }
        add(key, ipAction);
        add(userKey, userAction);
      }
      return null;
    });
  }
  function issueRecoveryCode(id) {
    const code = Array.from(randomBytes(24), byte => recoveryAlphabet[byte & 31]).join('');
    query('INSERT INTO recovery_codes VALUES(?,?) ON CONFLICT(account) DO UPDATE SET code_hash=excluded.code_hash').run(id, hash(code));
    return code.match(/.{4}/g).join('-');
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
    const limit = authAttempt(client, username, 'register');
    if (limit) return limit;
    const salt = randomBytes(16).toString('hex');
    const passwordHash = (await derivePassword(password, salt, 32, passwordOptions)).toString('hex');
    return transaction(() => {
      if (query('SELECT 1 FROM user_credentials WHERE username=?').get(username)) return denied(409, '账号已存在');
      const id = Number(query('INSERT INTO accounts(code_hash) VALUES(lower(hex(randomblob(32))))').run().lastInsertRowid);
      query('INSERT INTO user_credentials VALUES(?,?,?,?)').run(id, username, salt, passwordHash);
      return { ...issueSession(id, username, previousToken), recoveryCode: issueRecoveryCode(id) };
    });
  }
  async function login(username, password, client, previousToken = '') {
    if (!validUsername(username) || !validPassword(password)) return invalidCredentials();
    username = username.toLowerCase();
    const limit = authAttempt(client, username, 'login');
    if (limit) return limit;
    const row = query('SELECT c.account,c.salt,c.password_hash FROM user_credentials c WHERE username=?').get(username);
    if (!await passwordMatches(password, row)) return invalidCredentials();
    return transaction(() => {
      const account = query('SELECT a.banned_until FROM accounts a JOIN user_credentials c ON c.account=a.id WHERE a.id=? AND c.password_hash=?').get(row.account, row.password_hash);
      if (!account) return invalidCredentials();
      if (account.banned_until > clock()) return blocked();
      query("DELETE FROM auth_attempts WHERE client=? AND action='login-user'").run(hash(username));
      return issueSession(row.account, username, previousToken);
    });
  }
  async function replaceRecoveryCode(token, password, client) {
    const account = identify(token);
    if (account.error) return account;
    if (!validPassword(password)) return invalidCredentials();
    const limit = authAttempt(client, account.username, 'login');
    if (limit) return limit;
    const credentials = query('SELECT c.salt,c.password_hash,r.code_hash FROM user_credentials c LEFT JOIN recovery_codes r ON r.account=c.account WHERE c.account=?').get(account.id);
    if (!await passwordMatches(password, credentials)) return invalidCredentials();
    return transaction(() => {
      const current = identify(token);
      if (current.error) return current;
      const previousHash = query('SELECT code_hash FROM recovery_codes WHERE account=?').get(account.id)?.code_hash ?? null;
      if (previousHash !== credentials.code_hash) return denied(409, '恢复码已更新，请重新生成');
      query("DELETE FROM auth_attempts WHERE client=? AND action='login-user'").run(hash(account.username));
      return { username: account.username, recoveryCode: issueRecoveryCode(account.id) };
    });
  }
  async function resetPassword(username, recoveryCode, password, client) {
    if (!validPassword(password)) return denied(400, '新密码须为 12～128 个字符');
    if (!validUsername(username) || typeof recoveryCode !== 'string' || recoveryCode.length > 80) return invalidRecoveryCode();
    const code = recoveryCode.replace(/[\s-]/g, '').toUpperCase();
    if (!recoveryPattern.test(code)) return invalidRecoveryCode();
    username = username.toLowerCase();
    const limit = authAttempt(client, username, 'recover');
    if (limit) return limit;
    const codeHash = hash(code);
    const row = query('SELECT c.account,r.code_hash FROM user_credentials c JOIN recovery_codes r ON r.account=c.account WHERE c.username=?').get(username);
    const expected = row ? Buffer.from(row.code_hash, 'hex') : Buffer.alloc(32);
    if (!timingSafeEqual(Buffer.from(codeHash, 'hex'), expected) || !row) return invalidRecoveryCode();
    const salt = randomBytes(16).toString('hex');
    const passwordHash = (await derivePassword(password, salt, 32, passwordOptions)).toString('hex');
    return transaction(() => {
      const used = query('DELETE FROM recovery_codes WHERE account=? AND code_hash=?').run(row.account, codeHash);
      if (!used.changes) return invalidRecoveryCode();
      query('UPDATE user_credentials SET salt=?,password_hash=? WHERE account=?').run(salt, passwordHash, row.account);
      query('DELETE FROM sessions WHERE account=?').run(row.account);
      query("DELETE FROM auth_attempts WHERE client=? AND action IN ('login-user','recover-user')").run(hash(username));
      return { ok: true };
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
  return { register, login, logout, identify, invalid, reserve, replaceRecoveryCode, resetPassword,
    moderate: (id, ban) => transaction(() => moderate(id, ban)),
    accounts: () => query('SELECT a.id,c.username,a.banned_until FROM accounts a LEFT JOIN user_credentials c ON c.account=a.id ORDER BY a.id').all(),
    records: id => query('SELECT account,at,reason FROM audit WHERE account=? ORDER BY rowid DESC LIMIT 100').all(id),
    close: () => db.close()
  };
}
module.exports = { openAccounts, sessionAge };
