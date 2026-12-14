'use strict';

// One-off, explicit migration that trims historical player_events to the reduced
// schema. It is never run automatically: deleting old rows is irreversible, so
// the operator decides when to apply it.
//
//   node scripts/migrate-events.js <playthroughs.sqlite> [--dry-run] [--vacuum]
//
// What it does, in one transaction:
//   1. delete events outside the five usage types
//   2. delete term_complete rows that are not term 1
//   3. clear scene_id, event_key, payload_json, client_type and ip_hash
// Rows for the five key events, including event_id, player, session, run,
// occurred_at, received_at, game_version and term, are kept unchanged.
const { DatabaseSync } = require('node:sqlite');

const KEY_TYPES = ['page_open', 'game_start', 'term_complete', 'game_save', 'ending_reached'];
const KEY_LIST = KEY_TYPES.map(type => "'" + type + "'").join(',');
const LEGACY_COLUMNS = ['scene_id', 'event_key', 'payload_json', 'client_type', 'ip_hash'];

function snapshot(db) {
  const one = sql => Number(db.prepare(sql).get().total);
  return {
    total: one('SELECT COUNT(*) AS total FROM player_events'),
    legacyTypes: one('SELECT COUNT(*) AS total FROM player_events WHERE event_type NOT IN (' + KEY_LIST + ')'),
    otherTerms: one("SELECT COUNT(*) AS total FROM player_events WHERE event_type = 'term_complete' AND term IS NOT 1"),
    legacyFields: one('SELECT COUNT(*) AS total FROM player_events WHERE '
      + LEGACY_COLUMNS.map(column => column + ' IS NOT NULL').join(' OR '))
  };
}

function migrate(file, options = {}) {
  const dryRun = options.dryRun === true;
  const db = new DatabaseSync(file);
  try {
    const before = snapshot(db);
    let removed = 0;
    let cleared = 0;
    if (!dryRun) {
      db.exec('BEGIN IMMEDIATE');
      try {
        removed += Number(db.prepare('DELETE FROM player_events WHERE event_type NOT IN (' + KEY_LIST + ')').run().changes);
        removed += Number(db.prepare("DELETE FROM player_events WHERE event_type = 'term_complete' AND term IS NOT 1").run().changes);
        cleared = Number(db.prepare('UPDATE player_events SET '
          + LEGACY_COLUMNS.map(column => column + ' = NULL').join(', ')
          + ' WHERE ' + LEGACY_COLUMNS.map(column => column + ' IS NOT NULL').join(' OR ')).run().changes);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    const after = dryRun ? before : snapshot(db);
    return { file, dryRun, before, after, removed, cleared };
  } finally { db.close(); }
}

function vacuum(file) {
  const db = new DatabaseSync(file);
  try { db.exec('VACUUM'); } finally { db.close(); }
}

function parseArguments(argv) {
  const options = { file: '', dryRun: false, vacuum: false };
  for (const argument of argv) {
    if (argument === '--dry-run') options.dryRun = true;
    else if (argument === '--vacuum') options.vacuum = true;
    else if (argument.startsWith('--')) throw new Error('未知参数：' + argument);
    else if (!options.file) options.file = argument;
    else throw new Error('只能指定一个数据库文件');
  }
  if (!options.file) throw new Error('用法：node scripts/migrate-events.js <playthroughs.sqlite> [--dry-run] [--vacuum]');
  return options;
}

if (require.main === module) {
  try {
    const options = parseArguments(process.argv.slice(2));
    const result = migrate(options.file, { dryRun: options.dryRun });
    if (!options.dryRun && options.vacuum) {
      vacuum(options.file);
      result.vacuumed = true;
    }
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error('迁移失败：' + error.message);
    process.exitCode = 1;
  }
}

module.exports = { migrate, vacuum, parseArguments, KEY_TYPES, LEGACY_COLUMNS };
