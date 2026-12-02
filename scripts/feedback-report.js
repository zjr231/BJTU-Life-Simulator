'use strict';

// Read-only view of the player feedback text. The usage report deliberately
// contains only aggregates, so feedback is exported separately.
//
//   node scripts/feedback-report.js <playthroughs.sqlite|导出目录> [输出目录]
//
// Output: feedback.csv (one row per entry) and feedback.md (readable list).
// The nickname comes from the game_start event of the same run_id; runs that
// started before nickname collection show an empty name.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const OFFSET = 8 * 60 * 60 * 1000;

function isoTime(milliseconds) {
  return Number.isFinite(milliseconds)
    ? new Date(milliseconds + OFFSET).toISOString().replace('T', ' ').slice(0, 19)
    : '';
}

function csvCell(value) {
  if (value === undefined || value === null) return '';
  const text = String(value);
  return /[",\n\r]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function toCsv(rows, columns) {
  return [columns.join(','), ...rows.map(row => columns.map(key => csvCell(row[key])).join(','))].join('\n') + '\n';
}

function readJsonLines(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line));
}

function readInput(input) {
  const resolved = path.resolve(input);
  if (fs.statSync(resolved).isDirectory()) {
    return {
      feedback: readJsonLines(path.join(resolved, 'game_feedback.jsonl')),
      events: readJsonLines(path.join(resolved, 'player_events.jsonl'))
    };
  }
  const db = new DatabaseSync(resolved, { readOnly: true });
  try {
    const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='game_feedback_entries'").get()
      ? 'game_feedback_entries'
      : db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='game_feedback'").get() ? 'game_feedback' : null;
    const feedback = table ? db.prepare('SELECT * FROM ' + table + ' ORDER BY received_at, id').all() : [];
    const events = db.prepare("SELECT run_id, nickname, occurred_at FROM player_events WHERE event_type='game_start' ORDER BY occurred_at").all();
    return { feedback, events };
  } finally { db.close(); }
}

function buildFeedback({ feedback = [], events = [] } = {}) {
  const names = new Map();
  for (const event of events) {
    if (event.event_type !== 'game_start' || !event.nickname || !event.run_id) continue;
    if (!names.has(event.run_id)) names.set(event.run_id, event.nickname);
  }
  return feedback
    .filter(row => row && typeof row.suggestion === 'string')
    .sort((a, b) => (Number(a.received_at) || 0) - (Number(b.received_at) || 0))
    .map(row => ({
      id: row.id ?? '',
      received_at: isoTime(Number(row.received_at)),
      source: row.source || 'legacy',
      run_id: row.run_id || '',
      nickname: names.get(row.run_id) || '',
      suggestion: row.suggestion.trim()
    }));
}

function buildPlayers(events = []) {
  // Every game start, including runs from before nicknames were collected.
  const byRun = new Map();
  for (const event of events) {
    if (event.event_type !== 'game_start' || !event.run_id) continue;
    if (!byRun.has(event.run_id)) {
      byRun.set(event.run_id, {
        occurred_at: isoTime(event.occurred_at),
        nickname: event.nickname || '',
        run_id: event.run_id,
        anonymous_player_id: event.anonymous_player_id || ''
      });
    }
  }
  return [...byRun.values()].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
}

function renderMarkdown(rows, players, generatedAt) {
  const lines = [
    '# 玩家反馈',
    '',
    `- 生成时间：${isoTime(Date.parse(generatedAt))} 北京时间`,
    `- 反馈条数：${rows.length}`,
    ''
  ];
  if (!rows.length) {
    lines.push('暂无反馈。');
  } else {
    for (const row of rows) {
      const name = row.nickname || '未留昵称';
      lines.push(`## ${row.received_at} · ${name} · ${row.source}`);
      lines.push('');
      lines.push(row.suggestion.replace(/\r?\n/g, ' '));
      lines.push('');
    }
  }
  lines.push(`## 全部开局记录（${players.length} 条）`);
  lines.push('');
  if (!players.length) {
    lines.push('暂无开局记录。');
  } else {
    lines.push('| 时间 | 昵称 | 局编号 |');
    lines.push('| --- | --- | --- |');
    for (const player of players) {
      lines.push(`| ${player.occurred_at} | ${player.nickname || '未留昵称'} | ${player.run_id.slice(0, 8)} |`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

function writeFeedback(rows, players, directory, generatedAt = new Date().toISOString()) {
  const out = path.resolve(directory);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'feedback.csv'),
    toCsv(rows, ['id', 'received_at', 'source', 'run_id', 'nickname', 'suggestion']), 'utf8');
  fs.writeFileSync(path.join(out, 'players.csv'),
    toCsv(players, ['occurred_at', 'nickname', 'run_id', 'anonymous_player_id']), 'utf8');
  fs.writeFileSync(path.join(out, 'feedback.md'), renderMarkdown(rows, players, generatedAt), 'utf8');
  return out;
}

if (require.main === module) {
  const [input, output = 'feedback-output'] = process.argv.slice(2);
  if (!input) throw new Error('用法：node scripts/feedback-report.js <playthroughs.sqlite|导出目录> [输出目录]');
  const data = readInput(input);
  const rows = buildFeedback(data);
  const players = buildPlayers(data.events);
  console.log(writeFeedback(rows, players, output));
  console.log(JSON.stringify({ feedback: rows.length, named: rows.filter(row => row.nickname).length, players: players.length }, null, 2));
}

module.exports = { buildFeedback, buildPlayers, readInput, writeFeedback };
