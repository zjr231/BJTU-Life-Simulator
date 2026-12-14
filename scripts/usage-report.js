'use strict';

// Read-only usage report for the reduced analytics set. It answers one question
// well: is the project still being used, and where do players fall out of the
// first-term funnel. Raw per-player files are opt-in via --raw.
//
//   node scripts/usage-report.js <playthroughs.sqlite|导出目录> [输出目录] [--raw]
//
// Definitions (also written into usage-report.md):
//   player  = distinct anonymous_player_id
//   session = distinct session_id
//   run     = distinct run_id
//   day     = Asia/Shanghai calendar day
//   funnel  = page_open -> game_start -> term_complete(term 1) -> game_save -> ending_reached,
//             first achievement per player, strictly in order
//   retention = player's first day is D0; D1/D7 count a page_open on that calendar day
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const OFFSET = 8 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const KEY_TYPES = new Set(['page_open', 'game_start', 'term_complete', 'game_save', 'ending_reached']);

const FUNNEL_STEPS = [
  { step: 1, name: '打开页面', match: event => event.event_type === 'page_open' },
  { step: 2, name: '开始新游戏', match: event => event.event_type === 'game_start' },
  { step: 3, name: '完成第 1 学期', match: event => event.event_type === 'term_complete' && event.term === 1 },
  { step: 4, name: '首次保存', match: event => event.event_type === 'game_save' },
  { step: 5, name: '到达结局', match: event => event.event_type === 'ending_reached' }
];

function dayKey(milliseconds) {
  return new Date(milliseconds + OFFSET).toISOString().slice(0, 10);
}

function isoTime(milliseconds) {
  return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : '';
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
      events: readJsonLines(path.join(resolved, 'player_events.jsonl')),
      feedbackTimes: readJsonLines(path.join(resolved, 'game_feedback.jsonl')).map(row => Number(row.received_at)).filter(Number.isFinite),
      source: resolved
    };
  }
  const db = new DatabaseSync(resolved, { readOnly: true });
  try {
    const hasEvents = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='player_events'").get();
    const events = hasEvents ? db.prepare('SELECT * FROM player_events ORDER BY occurred_at, id').all() : [];
    const feedbackTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='game_feedback_entries'").get()
      ? 'game_feedback_entries'
      : db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='game_feedback'").get() ? 'game_feedback' : null;
    const feedbackTimes = feedbackTable
      ? db.prepare('SELECT received_at FROM ' + feedbackTable).all().map(row => Number(row.received_at)).filter(Number.isFinite)
      : [];
    return { events, feedbackTimes, source: resolved };
  } finally { db.close(); }
}

// Only the five key event types, and only a first-term completion. Duplicate
// event ids are collapsed so a replayed export cannot double count.
function keyEvents(events) {
  const seen = new Set();
  return events
    .filter(event => event && KEY_TYPES.has(event.event_type) && Number.isFinite(event.occurred_at))
    .filter(event => event.event_type !== 'term_complete' || event.term === 1)
    .filter(event => {
      const id = event.event_id || event.id;
      if (id === undefined || id === null) return true;
      if (seen.has(String(id))) return false;
      seen.add(String(id));
      return true;
    })
    .sort((a, b) => (a.occurred_at - b.occurred_at) || ((Number(a.id) || 0) - (Number(b.id) || 0)));
}

function funnelOf(events) {
  const byPlayer = new Map();
  for (const event of events) {
    const list = byPlayer.get(event.anonymous_player_id) || [];
    list.push(event);
    byPlayer.set(event.anonymous_player_id, list);
  }
  const steps = new Map();
  for (const [player, list] of byPlayer) {
    let step = 0;
    for (const event of list) {
      const next = FUNNEL_STEPS[step];
      if (next && next.match(event)) step += 1;
      if (step === FUNNEL_STEPS.length) break;
    }
    steps.set(player, step);
  }
  const total = byPlayer.size;
  let previous = null;
  return FUNNEL_STEPS.map(entry => {
    const players = [...steps.values()].filter(value => value >= entry.step).length;
    const row = {
      step: entry.step,
      name: entry.name,
      players,
      conversion_from_previous: previous === null ? '' : Number((players / (previous || 1)).toFixed(4)),
      conversion_from_first: Number((players / (total || 1)).toFixed(4))
    };
    previous = players;
    return row;
  });
}

function dailyOf(events, firstDay, feedbackTimes) {
  const days = new Map();
  function bucket(day) {
    if (!days.has(day)) {
      days.set(day, { date: day, players: new Set(), page_opens: 0, game_starts: 0, term1_completions: 0, endings: 0, feedbacks: 0 });
    }
    return days.get(day);
  }
  // A run's first save is counted once, on the day it happened.
  const firstSaveDay = new Map();
  for (const event of events) {
    if (event.event_type !== 'game_save') continue;
    const run = event.run_id || event.event_id || String(event.id);
    if (!firstSaveDay.has(run)) firstSaveDay.set(run, dayKey(event.occurred_at));
  }
  for (const event of events) {
    const row = bucket(dayKey(event.occurred_at));
    row.players.add(event.anonymous_player_id);
    if (event.event_type === 'page_open') row.page_opens += 1;
    else if (event.event_type === 'game_start') row.game_starts += 1;
    else if (event.event_type === 'term_complete') row.term1_completions += 1;
    else if (event.event_type === 'ending_reached') row.endings += 1;
  }
  for (const time of feedbackTimes) bucket(dayKey(time)).feedbacks += 1;
  for (const day of firstSaveDay.values()) bucket(day).first_saves = (bucket(day).first_saves || 0) + 1;
  const newPlayers = new Map();
  for (const day of firstDay.values()) newPlayers.set(day, (newPlayers.get(day) || 0) + 1);
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).map(row => ({
    date: row.date,
    active_players: row.players.size,
    new_players: newPlayers.get(row.date) || 0,
    page_opens: row.page_opens,
    game_starts: row.game_starts,
    term1_completions: row.term1_completions,
    first_saves: row.first_saves || 0,
    endings: row.endings,
    feedbacks: row.feedbacks
  }));
}

function retentionOf(events, firstDay) {
  const cohorts = new Map();
  for (const day of firstDay.values()) {
    const row = cohorts.get(day) || { date: day, players: 0, d1: 0, d7: 0 };
    row.players += 1;
    cohorts.set(day, row);
  }
  const seen = new Set();
  for (const event of events) {
    if (event.event_type !== 'page_open') continue;
    const player = event.anonymous_player_id;
    const cohort = firstDay.get(player);
    if (!cohort) continue;
    const day = dayKey(event.occurred_at);
    const gap = Math.round((Date.parse(day) - Date.parse(cohort)) / DAY);
    if (gap !== 1 && gap !== 7) continue;
    const key = cohort + ':' + player + ':' + gap;
    if (seen.has(key)) continue;
    seen.add(key);
    const row = cohorts.get(cohort);
    if (gap === 1) row.d1 += 1; else row.d7 += 1;
  }
  const latest = events.length ? dayKey(events.reduce((max, event) => Math.max(max, event.occurred_at), 0)) : '';
  const rows = [...cohorts.values()].sort((a, b) => a.date.localeCompare(b.date)).map(row => ({
    cohort_date: row.date,
    cohort_players: row.players,
    d1_players: row.d1,
    d1_rate: Number((row.d1 / (row.players || 1)).toFixed(4)),
    d7_players: row.d7,
    d7_rate: Number((row.d7 / (row.players || 1)).toFixed(4)),
    cohort_age_days: latest ? Math.round((Date.parse(latest) - Date.parse(row.date)) / DAY) : ''
  }));
  const total = rows.reduce((sum, row) => sum + row.cohort_players, 0);
  const d1 = rows.reduce((sum, row) => sum + row.d1_players, 0);
  const d7 = rows.reduce((sum, row) => sum + row.d7_players, 0);
  rows.push({
    cohort_date: 'ALL', cohort_players: total, d1_players: d1, d1_rate: Number((d1 / (total || 1)).toFixed(4)),
    d7_players: d7, d7_rate: Number((d7 / (total || 1)).toFixed(4)), cohort_age_days: ''
  });
  return rows;
}

function buildUsage({ events = [], feedbackTimes = [], now = Date.now() } = {}) {
  const keyed = keyEvents(events);
  const firstDay = new Map();
  for (const event of keyed) {
    if (!firstDay.has(event.anonymous_player_id)) firstDay.set(event.anonymous_player_id, dayKey(event.occurred_at));
  }
  const lastEvent = keyed.reduce((max, event) => Math.max(max, event.occurred_at), 0);
  const activeSince = window => new Set(keyed
    .filter(event => event.occurred_at >= now - window)
    .map(event => event.anonymous_player_id)).size;
  const count = type => keyed.filter(event => event.event_type === type).length;
  const latestVersion = keyed.filter(event => event.game_version).at(-1)?.game_version || '';
  const players = new Set(keyed.map(event => event.anonymous_player_id));
  const funnel = funnelOf(keyed);
  const retention = retentionOf(keyed, firstDay);
  const daily = dailyOf(keyed, firstDay, feedbackTimes);
  const all = retention.at(-1);
  return {
    summary: {
      generated_at: new Date(now).toISOString(),
      data_through: isoTime(lastEvent),
      total_players: players.size,
      active_players_7d: activeSince(7 * DAY),
      active_players_30d: activeSince(30 * DAY),
      page_opens: count('page_open'),
      game_starts: count('game_start'),
      term1_players: funnel[2].players,
      first_save_players: funnel[3].players,
      ending_players: funnel[4].players,
      feedbacks: feedbackTimes.length,
      last_used_at: isoTime(lastEvent),
      latest_version: latestVersion,
      latest_version_players: latestVersion
        ? new Set(keyed.filter(event => event.game_version === latestVersion).map(event => event.anonymous_player_id)).size
        : 0,
      d1_rate: all?.d1_rate ?? 0,
      d7_rate: all?.d7_rate ?? 0
    },
    funnel,
    retention,
    daily
  };
}

function markdownRows(rows, columns) {
  const header = '| ' + columns.join(' | ') + ' |';
  const divider = '| ' + columns.map(() => '---').join(' | ') + ' |';
  return [header, divider, ...rows.map(row => '| ' + columns.map(key => (row[key] ?? '')).join(' | ') + ' |')].join('\n');
}

function renderMarkdown(report) {
  const s = report.summary;
  return [
    '# 项目使用报告',
    '',
    `- 统计截至：${s.data_through ? s.data_through.replace('T', ' ').slice(0, 19) + ' UTC' : '暂无数据'}`,
    `- 生成时间：${s.generated_at.replace('T', ' ').slice(0, 19)} UTC`,
    '',
    '## 总览',
    '',
    markdownRows([{
      累计匿名玩家: s.total_players,
      近7天活跃: s.active_players_7d,
      近30天活跃: s.active_players_30d,
      page_open: s.page_opens,
      game_start: s.game_starts,
      完成第1学期人数: s.term1_players,
      首次保存人数: s.first_save_players,
      到达结局人数: s.ending_players,
      反馈条数: s.feedbacks,
      最近一次使用: s.last_used_at ? s.last_used_at.replace('T', ' ').slice(0, 19) + ' UTC' : '暂无'
    }], ['累计匿名玩家', '近7天活跃', '近30天活跃', 'page_open', 'game_start', '完成第1学期人数', '首次保存人数', '到达结局人数', '反馈条数', '最近一次使用']),
    '',
    `当前版本：${s.latest_version || '未知'}，使用该版本的玩家 ${s.latest_version_players} 人。`,
    '',
    '## 漏斗',
    '',
    markdownRows(report.funnel, ['step', 'name', 'players', 'conversion_from_previous', 'conversion_from_first']),
    '',
    '## 留存',
    '',
    markdownRows(report.retention, ['cohort_date', 'cohort_players', 'd1_players', 'd1_rate', 'd7_players', 'd7_rate']),
    '',
    '## 口径',
    '',
    '- 独立玩家按 `anonymous_player_id` 去重，清除浏览器数据会生成新编号，人数不等于真实人数。',
    '- 漏斗五步：`page_open` → `game_start` → `term_complete`（仅第 1 学期）→ `game_save` → `ending_reached`，按玩家首次按序达成统计。',
    '- 漏斗之外，`first_saves` 按 `run_id` 去重，同一局多次保存只算一次。',
    '- 留存以玩家首次出现日为 D0，看 D1、D7 是否有 `page_open`。',
    '- 日期按 `Asia/Shanghai` 自然日归属；反馈条数取自 `game_feedback_entries`。',
    '- 旧版细粒度事件仍保留在库中，但不参与本报告。',
    ''
  ].join('\n');
}

function rawTables(events) {
  const players = new Map();
  const sessions = new Map();
  for (const event of events) {
    const player = players.get(event.anonymous_player_id) || {
      anonymous_player_id: event.anonymous_player_id, first_seen: isoTime(event.occurred_at), last_seen: '',
      events: 0, sessions: new Set(), runs: new Set()
    };
    player.events += 1;
    player.last_seen = isoTime(event.occurred_at);
    player.sessions.add(event.session_id);
    if (event.run_id) player.runs.add(event.run_id);
    players.set(event.anonymous_player_id, player);

    const session = sessions.get(event.session_id) || {
      session_id: event.session_id, anonymous_player_id: event.anonymous_player_id,
      started_at: isoTime(event.occurred_at), last_at: '', events: 0
    };
    session.events += 1;
    session.last_at = isoTime(event.occurred_at);
    sessions.set(event.session_id, session);
  }
  return {
    players: [...players.values()].map(row => ({
      anonymous_player_id: row.anonymous_player_id, first_seen: row.first_seen, last_seen: row.last_seen,
      events: row.events, sessions: row.sessions.size, runs: row.runs.size
    })),
    sessions: [...sessions.values()],
    events: events.map(event => ({
      event_id: event.event_id, anonymous_player_id: event.anonymous_player_id, session_id: event.session_id,
      run_id: event.run_id || '', event_type: event.event_type, occurred_at: isoTime(event.occurred_at),
      occurred_date: dayKey(event.occurred_at), term: event.term ?? '', game_version: event.game_version || '',
      nickname: event.nickname || ''
    }))
  };
}

function writeUsageReport(report, directory, { raw = false, events = [] } = {}) {
  const out = path.resolve(directory);
  fs.mkdirSync(out, { recursive: true });
  const files = {
    'usage-report.md': renderMarkdown(report),
    'usage-summary.csv': toCsv([report.summary], ['generated_at', 'data_through', 'total_players', 'active_players_7d',
      'active_players_30d', 'page_opens', 'game_starts', 'term1_players', 'first_save_players', 'ending_players',
      'feedbacks', 'last_used_at', 'latest_version', 'latest_version_players', 'd1_rate', 'd7_rate']),
    'usage-daily.csv': toCsv(report.daily, ['date', 'active_players', 'new_players', 'page_opens', 'game_starts',
      'term1_completions', 'first_saves', 'endings', 'feedbacks']),
    'usage-funnel.csv': toCsv(report.funnel, ['step', 'name', 'players', 'conversion_from_previous', 'conversion_from_first']),
    'usage-retention.csv': toCsv(report.retention, ['cohort_date', 'cohort_players', 'd1_players', 'd1_rate', 'd7_players', 'd7_rate', 'cohort_age_days']),
    'usage-report.json': JSON.stringify({
      generated_at: report.summary.generated_at,
      data_through: report.summary.data_through,
      summary: report.summary,
      funnel: report.funnel,
      retention: report.retention,
      daily: report.daily
    }, null, 2) + '\n'
  };
  if (raw) {
    const tables = rawTables(events);
    files['players.csv'] = toCsv(tables.players, ['anonymous_player_id', 'first_seen', 'last_seen', 'events', 'sessions', 'runs']);
    files['sessions.csv'] = toCsv(tables.sessions, ['session_id', 'anonymous_player_id', 'started_at', 'last_at', 'events']);
    files['events.csv'] = toCsv(tables.events, ['event_id', 'anonymous_player_id', 'session_id', 'run_id', 'event_type',
      'occurred_at', 'occurred_date', 'term', 'game_version', 'nickname']);
  }
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(out, name), content, 'utf8');
  return out;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const raw = args.includes('--raw');
  const positional = args.filter(argument => argument !== '--raw');
  const [input, output = 'usage-output'] = positional;
  if (!input) throw new Error('用法：node scripts/usage-report.js <playthroughs.sqlite|导出目录> [输出目录] [--raw]');
  const data = readInput(input);
  const report = buildUsage({ events: data.events, feedbackTimes: data.feedbackTimes });
  console.log(writeUsageReport(report, output, { raw, events: keyEvents(data.events) }));
  console.log(JSON.stringify(report.summary, null, 2));
}

module.exports = { buildUsage, readInput, writeUsageReport, keyEvents, dayKey };
