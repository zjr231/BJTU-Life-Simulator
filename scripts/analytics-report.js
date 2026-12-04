'use strict';

// Administrator-only raw report. The default, readable report is
// scripts/usage-report.js; this script still emits per-player ids and the
// original fine-grained events, so use it only when debugging.
// Anonymous usage statistics report. Reads player_events from the server
// database or from an exported directory, and writes six CSV files.
// Definitions are fixed by docs/匿名行为统计与隐私说明.md:
//   players   = distinct anonymous_player_id
//   sessions  = distinct session_id
//   runs      = distinct run_id
//   days use Asia/Shanghai (UTC+8), matching how the team reads the data.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const OFFSET = 8 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

const FUNNEL = [
  { step: 1, label: '打开页面', match: event => event.event_type === 'page_open' },
  { step: 2, label: '开始新游戏', match: event => event.event_type === 'game_start' },
  { step: 3, label: '完成第 1 学期', match: event => event.event_type === 'term_complete' && event.term === 1 },
  { step: 4, label: '首次保存', match: event => event.event_type === 'game_save' },
  { step: 5, label: '到达结局', match: event => event.event_type === 'ending_reached' }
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
    return { events: readJsonLines(path.join(resolved, 'player_events.jsonl')) };
  }
  const db = new DatabaseSync(resolved, { readOnly: true });
  try {
    const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='player_events'").get();
    return { events: exists ? db.prepare('SELECT * FROM player_events ORDER BY occurred_at, id').all() : [] };
  } finally { db.close(); }
}

function usable(event) {
  return event && typeof event.event_id === 'string' && typeof event.anonymous_player_id === 'string'
    && typeof event.session_id === 'string' && typeof event.event_type === 'string'
    && Number.isFinite(event.occurred_at);
}

function sortedByTime(events) {
  // Same-millisecond events keep the server insertion order, which matches the
  // order the client enqueued them in.
  return events.slice().sort((a, b) => (a.occurred_at - b.occurred_at)
    || ((Number(a.id) || 0) - (Number(b.id) || 0))
    || String(a.event_id).localeCompare(String(b.event_id)));
}

function playerRows(events) {
  const players = new Map();
  for (const event of events) {
    const id = event.anonymous_player_id;
    const row = players.get(id) || {
      anonymous_player_id: id, first_seen: '', last_seen: '', days_active: new Set(), sessions: new Set(),
      runs: new Set(), events: 0, page_opens: 0, game_starts: 0, saves: 0, endings: 0,
      term_completions: 0, feedbacks: 0, asset_errors: 0, client_errors: 0,
      versions: new Set(), client_types: new Set(), first_day: '', last_day: ''
    };
    row.events += 1;
    row.first_seen = row.first_seen || isoTime(event.occurred_at);
    row.last_seen = isoTime(event.occurred_at);
    row.sessions.add(event.session_id);
    if (event.run_id) row.runs.add(event.run_id);
    const day = dayKey(event.occurred_at);
    row.days_active.add(day);
    row.first_day = row.first_day || day;
    row.last_day = day;
    if (event.game_version) row.versions.add(event.game_version);
    if (event.client_type) row.client_types.add(event.client_type);
    if (event.event_type === 'page_open') row.page_opens += 1;
    else if (event.event_type === 'game_start') row.game_starts += 1;
    else if (event.event_type === 'game_save') row.saves += 1;
    else if (event.event_type === 'ending_reached') row.endings += 1;
    else if (event.event_type === 'term_complete') row.term_completions += 1;
    else if (event.event_type === 'feedback_submit') row.feedbacks += 1;
    else if (event.event_type === 'asset_error') row.asset_errors += 1;
    else if (event.event_type === 'client_error') row.client_errors += 1;
    players.set(id, row);
  }
  return [...players.values()].sort((a, b) => a.first_seen.localeCompare(b.first_seen)).map(row => ({
    anonymous_player_id: row.anonymous_player_id,
    first_seen: row.first_seen,
    last_seen: row.last_seen,
    days_active: row.days_active.size,
    sessions: row.sessions.size,
    runs: row.runs.size,
    events: row.events,
    page_opens: row.page_opens,
    game_starts: row.game_starts,
    saves: row.saves,
    endings: row.endings,
    term_completions: row.term_completions,
    feedbacks: row.feedbacks,
    asset_errors: row.asset_errors,
    client_errors: row.client_errors,
    game_versions: [...row.versions].join('|'),
    client_types: [...row.client_types].join('|')
  }));
}

function sessionRows(events) {
  const sessions = new Map();
  for (const event of events) {
    const row = sessions.get(event.session_id) || {
      session_id: event.session_id, player: event.anonymous_player_id,
      started_at: isoTime(event.occurred_at), last_at: '', events: 0, page_opens: 0,
      runs: new Set(), endings: 0, first_at: event.occurred_at, last_ms: event.occurred_at,
      client_types: new Set()
    };
    row.events += 1;
    if (event.event_type === 'page_open') row.page_opens += 1;
    if (event.event_type === 'ending_reached') row.endings += 1;
    if (event.run_id) row.runs.add(event.run_id);
    if (event.client_type) row.client_types.add(event.client_type);
    if (event.occurred_at < row.first_at) { row.first_at = event.occurred_at; row.started_at = isoTime(event.occurred_at); }
    if (event.occurred_at >= row.last_ms) { row.last_ms = event.occurred_at; row.last_at = isoTime(event.occurred_at); }
    sessions.set(event.session_id, row);
  }
  return [...sessions.values()].sort((a, b) => a.started_at.localeCompare(b.started_at)).map(row => ({
    session_id: row.session_id,
    anonymous_player_id: row.player,
    started_at: row.started_at,
    last_at: row.last_at,
    duration_minutes: Math.round((row.last_ms - row.first_at) / 60000),
    events: row.events,
    page_opens: row.page_opens,
    runs: row.runs.size,
    endings: row.endings,
    client_types: [...row.client_types].join('|')
  }));
}

function eventRows(events) {
  return events.map(event => ({
    event_id: event.event_id,
    anonymous_player_id: event.anonymous_player_id,
    session_id: event.session_id,
    run_id: event.run_id || '',
    event_type: event.event_type,
    occurred_at: isoTime(event.occurred_at),
    occurred_date: dayKey(event.occurred_at),
    term: event.term ?? '',
    scene_id: event.scene_id || '',
    event_key: event.event_key || '',
    game_version: event.game_version || '',
    client_type: event.client_type || '',
    payload_json: event.payload_json || '',
    received_at: isoTime(event.received_at)
  }));
}

function dailyRows(events, players) {
  const firstDay = new Map(players.map(row => [row.anonymous_player_id, dayKey(Date.parse(row.first_seen))]));
  const days = new Map();
  for (const event of events) {
    const day = dayKey(event.occurred_at);
    const row = days.get(day) || {
      date: day, players: new Set(), sessions: new Set(), events: 0, page_opens: 0,
      game_starts: 0, saves: 0, term_completions: 0, endings: 0, asset_errors: 0, client_errors: 0, new_players: 0
    };
    row.events += 1;
    row.players.add(event.anonymous_player_id);
    row.sessions.add(event.session_id);
    if (event.event_type === 'page_open') row.page_opens += 1;
    else if (event.event_type === 'game_start') row.game_starts += 1;
    else if (event.event_type === 'game_save') row.saves += 1;
    else if (event.event_type === 'term_complete') row.term_completions += 1;
    else if (event.event_type === 'ending_reached') row.endings += 1;
    else if (event.event_type === 'asset_error') row.asset_errors += 1;
    else if (event.event_type === 'client_error') row.client_errors += 1;
    days.set(day, row);
  }
  for (const [, day] of firstDay) {
    const row = days.get(day);
    if (row) row.new_players += 1;
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).map(row => ({
    date: row.date,
    active_players: row.players.size,
    new_players: row.new_players,
    sessions: row.sessions.size,
    events: row.events,
    page_opens: row.page_opens,
    game_starts: row.game_starts,
    game_saves: row.saves,
    term_completions: row.term_completions,
    endings: row.endings,
    asset_errors: row.asset_errors,
    client_errors: row.client_errors
  }));
}

function funnelRows(events, players) {
  const byPlayer = new Map();
  for (const event of sortedByTime(events)) {
    const list = byPlayer.get(event.anonymous_player_id) || [];
    list.push(event);
    byPlayer.set(event.anonymous_player_id, list);
  }
  const steps = new Map();
  for (const [player, list] of byPlayer) {
    let step = 0;
    for (const event of list) {
      const next = FUNNEL[step];
      if (next && next.match(event)) step += 1;
      if (step === FUNNEL.length) break;
    }
    steps.set(player, step);
  }
  const top = players.length || 1;
  let previous = null;
  return FUNNEL.map(entry => {
    const count = [...steps.values()].filter(value => value >= entry.step).length;
    const row = {
      step: entry.step,
      name: entry.label,
      players: count,
      conversion_from_previous: previous === null ? '' : Number((count / (previous || 1)).toFixed(4)),
      conversion_from_first: Number((count / top).toFixed(4))
    };
    previous = count;
    return row;
  });
}

function retentionRows(events, players) {
  const firstDay = new Map(players.map(row => [row.anonymous_player_id, dayKey(Date.parse(row.first_seen))]));
  const cohorts = new Map();
  for (const [player, day] of firstDay) {
    const row = cohorts.get(day) || { date: day, players: 0, d1: 0, d7: 0 };
    row.players += 1;
    cohorts.set(day, row);
  }
  const seen = new Set();
  for (const event of events) {
    if (event.event_type !== 'page_open') continue;
    const day = dayKey(event.occurred_at);
    const cohort = firstDay.get(event.anonymous_player_id);
    if (!cohort) continue;
    if (day === cohort) continue;
    const gap = Math.round((Date.parse(day) - Date.parse(cohort)) / DAY);
    if (gap !== 1 && gap !== 7) continue;
    const key = cohort + ':' + event.anonymous_player_id + ':' + gap;
    if (seen.has(key)) continue;
    seen.add(key);
    const row = cohorts.get(cohort);
    if (!row) continue;
    if (gap === 1) row.d1 += 1; else row.d7 += 1;
  }
  const latestMs = events.reduce((max, event) => Math.max(max, event.occurred_at), 0);
  const latest = latestMs ? dayKey(latestMs) : '';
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
  rows.push({ cohort_date: 'ALL', cohort_players: total, d1_players: d1, d1_rate: Number((d1 / (total || 1)).toFixed(4)),
    d7_players: d7, d7_rate: Number((d7 / (total || 1)).toFixed(4)), cohort_age_days: '' });
  return rows;
}

function buildReport({ events = [] } = {}) {
  const usableEvents = sortedByTime(events.filter(usable));
  const players = playerRows(usableEvents);
  const sessions = sessionRows(usableEvents);
  const funnel = funnelRows(usableEvents, players);
  const retention = retentionRows(usableEvents, players);
  return {
    players,
    sessions,
    events: eventRows(usableEvents),
    daily: dailyRows(usableEvents, players),
    funnel,
    retention,
    manifest: {
      generated_at: new Date().toISOString(),
      players: players.length,
      sessions: sessions.length,
      events: usableEvents.length,
      skipped_events: events.length - usableEvents.length,
      runs: new Set(usableEvents.map(event => event.run_id).filter(Boolean)).size,
      funnel_top: funnel[0]?.players ?? 0,
      funnel_bottom: funnel[funnel.length - 1]?.players ?? 0,
      definitions: {
        player: 'distinct anonymous_player_id',
        session: 'distinct session_id',
        run: 'distinct run_id',
        day: 'Asia/Shanghai calendar day',
        funnel: 'page_open -> game_start -> term_complete(term 1) -> game_save -> ending_reached, first achievement per player',
        retention: 'player first day = D0, D1/D7 counted from page_open on that calendar day'
      }
    }
  };
}

function writeReport(report, directory) {
  const out = path.resolve(directory);
  fs.mkdirSync(out, { recursive: true });
  const files = {
    'players.csv': toCsv(report.players, ['anonymous_player_id', 'first_seen', 'last_seen', 'days_active', 'sessions', 'runs', 'events', 'page_opens', 'game_starts', 'saves', 'endings', 'term_completions', 'feedbacks', 'asset_errors', 'client_errors', 'game_versions', 'client_types']),
    'sessions.csv': toCsv(report.sessions, ['session_id', 'anonymous_player_id', 'started_at', 'last_at', 'duration_minutes', 'events', 'page_opens', 'runs', 'endings', 'client_types']),
    'events.csv': toCsv(report.events, ['event_id', 'anonymous_player_id', 'session_id', 'run_id', 'event_type', 'occurred_at', 'occurred_date', 'term', 'scene_id', 'event_key', 'game_version', 'client_type', 'payload_json', 'received_at']),
    'daily-summary.csv': toCsv(report.daily, ['date', 'active_players', 'new_players', 'sessions', 'events', 'page_opens', 'game_starts', 'game_saves', 'term_completions', 'endings', 'asset_errors', 'client_errors']),
    'funnel.csv': toCsv(report.funnel, ['step', 'name', 'players', 'conversion_from_previous', 'conversion_from_first']),
    'retention.csv': toCsv(report.retention, ['cohort_date', 'cohort_players', 'd1_players', 'd1_rate', 'd7_players', 'd7_rate', 'cohort_age_days']),
    'analytics-manifest.json': JSON.stringify(report.manifest, null, 2) + '\n'
  };
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(out, name), content, 'utf8');
  return out;
}

if (require.main === module) {
  const [input, output = 'analysis-output/analytics'] = process.argv.slice(2);
  if (!input) throw new Error('用法：node scripts/analytics-report.js <playthroughs.sqlite|导出目录> [输出目录]');
  const report = buildReport(readInput(input));
  console.log(writeReport(report, output));
  console.log(JSON.stringify(report.manifest, null, 2));
}

module.exports = { buildReport, readInput, writeReport, dayKey };
