'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { buildUsage, readInput, writeUsageReport, keyEvents } = require('./usage-report.js');

const D0 = Date.UTC(2026, 11, 1, 2, 0, 0);
const D1 = D0 + 24 * 60 * 60 * 1000;
const D7 = D0 + 7 * 24 * 60 * 60 * 1000;
const A = 'a'.repeat(32), B = 'b'.repeat(32), C = 'c'.repeat(32);
let counter = 0;

function row(player, type, at, extra = {}) {
  return {
    id: ++counter,
    event_id: (counter).toString(16).padStart(32, '0'),
    anonymous_player_id: player,
    session_id: 's'.repeat(32),
    run_id: null,
    event_type: type,
    occurred_at: at,
    received_at: at + 500,
    game_version: '0.9.2',
    term: null,
    ...extra
  };
}

function sample() {
  counter = 0;
  return [
    row(A, 'page_open', D0),
    row(A, 'game_start', D0 + 1000, { run_id: '1'.repeat(32) }),
    row(A, 'term_complete', D0 + 2000, { run_id: '1'.repeat(32), term: 1 }),
    row(A, 'game_save', D0 + 3000, { run_id: '1'.repeat(32) }),
    row(A, 'game_save', D0 + 4000, { run_id: '1'.repeat(32) }),
    row(A, 'ending_reached', D0 + 5000, { run_id: '1'.repeat(32) }),
    row(B, 'page_open', D0 + 6000),
    row(B, 'game_start', D0 + 7000, { run_id: '2'.repeat(32) }),
    row(B, 'page_open', D1 + 1000),
    row(B, 'page_open', D7 + 1000),
    row(C, 'page_open', D1 + 2000),
    row(C, 'game_start', D1 + 3000, { run_id: '3'.repeat(32) }),
    row(C, 'term_complete', D1 + 4000, { run_id: '3'.repeat(32), term: 1 }),
    row(C, 'term_complete', D1 + 4500, { run_id: '3'.repeat(32), term: 3 })
  ];
}

test('只统计五类事件，旧版细粒度事件不进入报告', () => {
  const events = sample().concat([
    row(A, 'game_load', D0 + 900),
    row(A, 'event_choice', D0 + 950),
    row(A, 'client_error', D0 + 960),
    row(A, 'asset_error', D0 + 970),
    row(A, 'feedback_submit', D0 + 980)
  ]);
  const report = buildUsage({ events, feedbackTimes: [] });
  assert.equal(report.summary.total_players, 3);
  assert.equal(report.summary.page_opens, 5, '含 A 一次、B 三次、C 一次');
  assert.equal(report.summary.game_starts, 3);
  assert.equal(keyEvents(events).every(event => ['page_open', 'game_start', 'term_complete', 'game_save', 'ending_reached'].includes(event.event_type)), true);
});

test('重复 event_id 与重复 page_open 不重复计人', () => {
  const base = sample();
  const duplicated = base.concat([{ ...base[0] }, { ...base[6] }]);
  const report = buildUsage({ events: duplicated, feedbackTimes: [] });
  assert.equal(report.summary.page_opens, 5);
  assert.equal(report.summary.total_players, 3);
});

test('term_complete 只算第 1 学期', () => {
  const report = buildUsage({ events: sample(), feedbackTimes: [] });
  assert.equal(report.summary.term1_players, 2, 'A 与 C，C 的第 3 学期那条忽略');
  assert.equal(report.daily.reduce((sum, day) => sum + day.term1_completions, 0), 2);
});

test('同一 run 的重复保存只计一次首次保存', () => {
  const report = buildUsage({ events: sample(), feedbackTimes: [] });
  const firstDay = report.daily.find(day => day.date === '2026-12-01');
  assert.equal(firstDay.first_saves, 1, 'A 保存两次只算一次');
  assert.equal(report.daily.reduce((sum, day) => sum + day.first_saves, 0), 1);
});

test('漏斗按玩家顺序累计，转化率与旧口径一致', () => {
  const report = buildUsage({ events: sample(), feedbackTimes: [] });
  assert.deepEqual(report.funnel.map(item => item.players), [3, 3, 2, 1, 1]);
  assert.equal(report.funnel[2].conversion_from_previous, 0.6667);
  assert.equal(report.funnel[3].conversion_from_previous, 0.5);
  assert.equal(report.funnel[4].conversion_from_previous, 1);
  assert.equal(report.funnel[4].conversion_from_first, Number((1 / 3).toFixed(4)));
});

test('留存以首次出现日为 D0 计算 D1、D7', () => {
  const report = buildUsage({ events: sample(), feedbackTimes: [] });
  const cohort = report.retention.find(item => item.cohort_date === '2026-12-01');
  assert.equal(cohort.cohort_players, 2);
  assert.equal(cohort.d1_players, 1);
  assert.equal(cohort.d7_players, 1);
  const all = report.retention.at(-1);
  assert.equal(all.cohort_date, 'ALL');
  assert.equal(all.d1_players, 1);
});

test('近 7 天与近 30 天活跃按截止时间计算', () => {
  const events = sample();
  const now = D7 + 2 * 24 * 60 * 60 * 1000;
  const report = buildUsage({ events, feedbackTimes: [], now });
  assert.equal(report.summary.active_players_7d, 1, '只有 B 在 D7 出现过');
  assert.equal(report.summary.active_players_30d, 3);
});

test('空数据生成零值且可读的报告', () => {
  const report = buildUsage({ events: [], feedbackTimes: [] });
  assert.equal(report.summary.total_players, 0);
  assert.equal(report.summary.page_opens, 0);
  assert.deepEqual(report.funnel.map(item => item.players), [0, 0, 0, 0, 0]);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bjtu-usage-empty-'));
  const out = writeUsageReport(report, directory);
  const markdown = fs.readFileSync(path.join(out, 'usage-report.md'), 'utf8');
  assert.match(markdown, /项目使用报告/);
  assert.match(markdown, /累计匿名玩家/);
  const json = JSON.parse(fs.readFileSync(path.join(out, 'usage-report.json'), 'utf8'));
  assert.equal(json.summary.total_players, 0);
});

test('报告只写汇总文件，JSON 不含玩家编号', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bjtu-usage-'));
  const report = buildUsage({ events: sample(), feedbackTimes: [D0 + 100] });
  const out = writeUsageReport(report, directory);
  const files = fs.readdirSync(out).sort();
  assert.deepEqual(files, ['usage-daily.csv', 'usage-funnel.csv', 'usage-report.json', 'usage-report.md',
    'usage-retention.csv', 'usage-summary.csv']);
  const json = fs.readFileSync(path.join(out, 'usage-report.json'), 'utf8');
  assert.equal(json.includes(A), false);
  assert.equal(json.includes('event_id'), false);
  assert.equal(JSON.parse(json).summary.feedbacks, 1);
  const summary = fs.readFileSync(path.join(out, 'usage-summary.csv'), 'utf8').trim().split('\n');
  assert.equal(summary.length, 2, '一行表头一行数据');
});

test('--raw 模式才生成玩家、会话与事件明细', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bjtu-usage-raw-'));
  const report = buildUsage({ events: sample(), feedbackTimes: [] });
  const out = writeUsageReport(report, directory, { raw: true, events: keyEvents(sample()) });
  for (const name of ['players.csv', 'sessions.csv', 'events.csv']) {
    assert.ok(fs.existsSync(path.join(out, name)), name);
  }
  const eventsCsv = fs.readFileSync(path.join(out, 'events.csv'), 'utf8').split('\n')[0];
  assert.match(eventsCsv, /nickname/);
  assert.equal(fs.readFileSync(path.join(out, 'usage-report.json'), 'utf8').includes('nickname'), false);
});

test('从数据库读取时，反馈条数来自 game_feedback_entries', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bjtu-usage-db-'));
  const file = path.join(directory, 'playthroughs.sqlite');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE player_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, anonymous_player_id TEXT NOT NULL,
    session_id TEXT NOT NULL, run_id TEXT, event_type TEXT NOT NULL, occurred_at INTEGER NOT NULL,
    received_at INTEGER NOT NULL, game_version TEXT, client_type TEXT, term INTEGER, scene_id TEXT,
    event_key TEXT, payload_json TEXT, ip_hash TEXT);
    CREATE TABLE game_feedback_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL, snapshot_id TEXT NOT NULL,
      source TEXT NOT NULL, suggestion TEXT NOT NULL, received_at INTEGER NOT NULL);`);
  const insert = db.prepare('INSERT INTO player_events (event_id, anonymous_player_id, session_id, run_id, event_type, occurred_at, received_at, game_version, term) VALUES (?,?,?,?,?,?,?,?,?)');
  for (const event of sample()) {
    insert.run(event.event_id, event.anonymous_player_id, event.session_id, event.run_id,
      event.event_type, event.occurred_at, event.received_at, event.game_version, event.term);
  }
  db.prepare("INSERT INTO game_feedback_entries (run_id, snapshot_id, source, suggestion, received_at) VALUES ('r1','s1','exit','x',?)").run(D0 + 1000);
  db.prepare("INSERT INTO game_feedback_entries (run_id, snapshot_id, source, suggestion, received_at) VALUES ('r2','s2','term2','y',?)").run(D1 + 1000);
  db.close();

  const data = readInput(file);
  const report = buildUsage({ events: data.events, feedbackTimes: data.feedbackTimes });
  assert.equal(report.summary.feedbacks, 2);
  assert.equal(report.daily.find(day => day.date === '2026-12-01').feedbacks, 1);
});

test('缺少 player_events 表的旧库返回空报告', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bjtu-usage-legacy-'));
  const file = path.join(directory, 'legacy.sqlite');
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE game_saves (run_id TEXT PRIMARY KEY)');
  db.close();
  const data = readInput(file);
  assert.deepEqual(data.events, []);
  const report = buildUsage({ events: data.events, feedbackTimes: data.feedbackTimes });
  assert.equal(report.summary.total_players, 0);
});
