'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { buildReport, readInput, writeReport, dayKey } = require('./analytics-report.js');

const D0 = Date.UTC(2026, 11, 1, 2, 0, 0);        // 2026-12-01 10:00 Asia/Shanghai
const D1 = D0 + 24 * 60 * 60 * 1000;
const D2 = D0 + 2 * 24 * 60 * 60 * 1000;
const D7 = D0 + 7 * 24 * 60 * 60 * 1000;
const A = 'a'.repeat(32), B = 'b'.repeat(32), C = 'c'.repeat(32);

let counter = 0;
function row(player, session, type, at, extra = {}) {
  return {
    event_id: (++counter).toString(16).padStart(32, '0'),
    anonymous_player_id: player,
    session_id: session,
    run_id: null,
    event_type: type,
    occurred_at: at,
    received_at: at + 1000,
    game_version: '0.9.2',
    client_type: 'desktop',
    term: null,
    scene_id: null,
    event_key: null,
    payload_json: null,
    ...extra
  };
}

function sample() {
  counter = 0;
  return [
    row(A, 's'.repeat(32), 'page_open', D0),
    row(A, 's'.repeat(32), 'game_start', D0 + 60000, { run_id: '1'.repeat(32), term: 1 }),
    row(A, 's'.repeat(32), 'term_complete', D0 + 3600000, { run_id: '1'.repeat(32), term: 1 }),
    row(A, 's'.repeat(32), 'game_save', D0 + 5400000, { run_id: '1'.repeat(32), term: 1 }),
    row(A, 's'.repeat(32), 'ending_reached', D2, { run_id: '1'.repeat(32), event_key: 'normal' }),
    row(B, 't'.repeat(32), 'page_open', D0 + 7200000),
    row(B, 't'.repeat(32), 'game_start', D0 + 7260000, { run_id: '2'.repeat(32), term: 1 }),
    row(B, 'u'.repeat(32), 'page_open', D1 + 3600000),
    row(B, 'v'.repeat(32), 'page_open', D7 + 3600000),
    row(C, 'w'.repeat(32), 'page_open', D1 + 7200000)
  ];
}

test('统计口径：独立玩家按匿名编号、访问按会话、局数按 run_id', () => {
  const report = buildReport({ events: sample() });
  assert.equal(report.players.length, 3);
  assert.equal(report.sessions.length, 5);
  assert.equal(report.manifest.runs, 2);
  assert.equal(report.manifest.events, 10);
  const a = report.players.find(item => item.anonymous_player_id === A);
  assert.equal(a.sessions, 1);
  assert.equal(a.runs, 1);
  assert.equal(a.endings, 1);
  assert.equal(a.days_active, 2);
});

test('漏斗按首次达成的先后顺序累计', () => {
  const report = buildReport({ events: sample() });
  assert.deepEqual(report.funnel.map(item => item.players), [3, 2, 1, 1, 1]);
  assert.equal(report.funnel[2].conversion_from_previous, 0.5);
  assert.equal(report.funnel[4].conversion_from_first, Number((1 / 3).toFixed(4)));
  assert.equal(report.funnel[0].conversion_from_previous, '');
});

test('留存以首次出现日为 D0，按当天 page_open 计 D1/D7', () => {
  const report = buildReport({ events: sample() });
  const first = report.retention.find(item => item.cohort_date === dayKey(D0));
  assert.equal(first.cohort_players, 2);
  assert.equal(first.d1_players, 1);
  assert.equal(first.d7_players, 1);
  const all = report.retention.at(-1);
  assert.equal(all.cohort_date, 'ALL');
  assert.equal(all.cohort_players, 3);
  assert.equal(all.d1_players, 1);
  assert.equal(all.d7_players, 1);
});

test('按上海日期汇总，新增玩家只在首次出现当天计一次', () => {
  const report = buildReport({ events: sample() });
  const first = report.daily[0];
  assert.equal(first.date, '2026-12-01');
  assert.equal(first.active_players, 2);
  assert.equal(first.new_players, 2);
  assert.equal(first.game_starts, 2);
  assert.equal(first.term_completions, 1);
  const second = report.daily.find(item => item.date === '2026-12-02');
  assert.equal(second.new_players, 1, 'C 在 12-02 首次出现');
});

test('无事件或残缺记录时输出空表而不报错', () => {
  const empty = buildReport({ events: [] });
  assert.equal(empty.players.length, 0);
  assert.deepEqual(empty.funnel.map(item => item.players), [0, 0, 0, 0, 0]);
  const partial = buildReport({ events: [{ event_id: 'x', anonymous_player_id: A }] });
  assert.equal(partial.manifest.events, 0);
  assert.equal(partial.manifest.skipped_events, 1);
});

test('报告写出六个 CSV 与分析清单', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bjtu-analytics-'));
  const out = writeReport(buildReport({ events: sample() }), directory);
  for (const name of ['players.csv', 'sessions.csv', 'events.csv', 'daily-summary.csv', 'funnel.csv', 'retention.csv']) {
    const file = path.join(out, name);
    assert.ok(fs.existsSync(file), name);
    assert.ok(fs.readFileSync(file, 'utf8').split('\n')[0].includes(','), name + ' 有表头');
  }
  const funnel = fs.readFileSync(path.join(out, 'funnel.csv'), 'utf8');
  assert.match(funnel, /打开页面/);
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'analytics-manifest.json'), 'utf8'));
  assert.equal(manifest.players, 3);
});

test('可以从数据库或导出目录读取事件，缺少表时返回空', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bjtu-analytics-input-'));
  const database = path.join(directory, 'playthroughs.sqlite');
  const db = new DatabaseSync(database);
  db.exec(`CREATE TABLE player_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, anonymous_player_id TEXT NOT NULL,
    session_id TEXT NOT NULL, run_id TEXT, event_type TEXT NOT NULL, occurred_at INTEGER NOT NULL,
    received_at INTEGER NOT NULL, game_version TEXT, client_type TEXT, term INTEGER, scene_id TEXT,
    event_key TEXT, payload_json TEXT, ip_hash TEXT)`);
  const insert = db.prepare('INSERT INTO player_events (event_id, anonymous_player_id, session_id, run_id, event_type, occurred_at, received_at, game_version, client_type, term, scene_id, event_key, payload_json, ip_hash) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  for (const event of sample()) {
    insert.run(event.event_id, event.anonymous_player_id, event.session_id, event.run_id, event.event_type,
      event.occurred_at, event.received_at, event.game_version, event.client_type, event.term,
      event.scene_id, event.event_key, event.payload_json, null);
  }
  db.close();
  assert.equal(readInput(database).events.length, 10);

  const emptyDatabase = path.join(directory, 'empty.sqlite');
  const empty = new DatabaseSync(emptyDatabase);
  empty.exec('CREATE TABLE game_saves (run_id TEXT PRIMARY KEY)');
  empty.close();
  assert.deepEqual(readInput(emptyDatabase).events, []);

  const exportDir = path.join(directory, 'export');
  fs.mkdirSync(exportDir);
  fs.writeFileSync(path.join(exportDir, 'player_events.jsonl'), sample().map(item => JSON.stringify(item)).join('\n'));
  assert.equal(readInput(exportDir).events.length, 10);
});
