'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildFeedback, buildPlayers, writeFeedback } = require('./feedback-report.js');

const T = Date.UTC(2026, 11, 2, 10, 0, 0);

function feedback(overrides = {}) {
  return {
    id: 1, received_at: T, source: 'settings', run_id: 'r1',
    suggestion: '  校医院卡死了  ', ...overrides
  };
}

function start(overrides = {}) {
  return {
    event_type: 'game_start', run_id: 'r1', nickname: '小明',
    anonymous_player_id: 'p1', occurred_at: T - 1000, ...overrides
  };
}

test('反馈按时间排序并去掉首尾空格，昵称按 run_id 关联', () => {
  const rows = buildFeedback({
    feedback: [
      feedback({ id: 2, received_at: T + 5000, run_id: 'r2', suggestion: '第二条' }),
      feedback({ id: 1 })
    ],
    events: [start(), start({ run_id: 'r2', nickname: '小红' })]
  });
  assert.deepEqual(rows.map(row => row.id), [1, 2]);
  assert.equal(rows[0].suggestion, '校医院卡死了');
  assert.equal(rows[0].nickname, '小明');
  assert.equal(rows[1].nickname, '小红');
});

test('没有开局事件或昵称为空时显示为空', () => {
  const rows = buildFeedback({ feedback: [feedback()], events: [] });
  assert.equal(rows[0].nickname, '');
  const players = buildPlayers([start({ nickname: '' }), { event_type: 'game_save', run_id: 'r1' }]);
  assert.equal(players.length, 1, '没有昵称的开局也算一条记录');
  assert.equal(players[0].nickname, '');
});

test('同一局多次开局只取第一条昵称，玩家列表按时间倒序', () => {
  const players = buildPlayers([
    start({ occurred_at: T - 3000, nickname: '旧名字' }),
    start({ occurred_at: T - 1000, nickname: '新名字' }),
    start({ run_id: 'r2', occurred_at: T, nickname: '小红' })
  ]);
  assert.equal(players.length, 2);
  assert.equal(players[0].nickname, '小红');
  assert.equal(players[1].nickname, '旧名字');
});

test('生成三个文件，CSV 能正确转义逗号、引号和换行', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bjtu-feedback-'));
  const rows = buildFeedback({
    feedback: [feedback({ suggestion: '带,逗号和"引号"\n换行' })],
    events: [start()]
  });
  const players = buildPlayers([start()]);
  const out = writeFeedback(rows, players, directory, new Date(T).toISOString());
  for (const name of ['feedback.csv', 'feedback.md', 'players.csv']) {
    assert.ok(fs.existsSync(path.join(out, name)), name);
  }
  const csv = fs.readFileSync(path.join(out, 'feedback.csv'), 'utf8');
  assert.match(csv, /"带,逗号和""引号""/);
  const markdown = fs.readFileSync(path.join(out, 'feedback.md'), 'utf8');
  assert.match(markdown, /小明/);
  assert.match(markdown, /全部开局记录/);
});

test('开局记录全部列出，不截断，也不漏掉没有昵称的老记录', () => {
  const events = [];
  for (let index = 0; index < 40; index += 1) {
    events.push(start({ run_id: 'run' + index, nickname: index < 10 ? '' : '玩家' + index, occurred_at: T + index * 1000 }));
  }
  const players = buildPlayers(events);
  assert.equal(players.length, 40);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bjtu-feedback-all-'));
  const out = writeFeedback([], players, directory);
  const markdown = fs.readFileSync(path.join(out, 'feedback.md'), 'utf8');
  assert.match(markdown, /全部开局记录（40 条）/);
  assert.match(markdown, /未留昵称/);
  assert.equal((markdown.match(/^\| 2026-/gm) || []).length, 40);
});

test('空反馈也能生成可读报告', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bjtu-feedback-empty-'));
  const out = writeFeedback([], [], directory);
  const markdown = fs.readFileSync(path.join(out, 'feedback.md'), 'utf8');
  assert.match(markdown, /暂无反馈/);
  assert.match(markdown, /暂无开局记录/);
});
