'use strict';

// Deletes raw analytics events older than the retention window. Player saves and
// feedback live in other tables and are never touched by this command.
const { openEvents } = require('./event-store.js');

const DEFAULT_DAYS = 120;
const MIN_DAYS = 30;
const MAX_DAYS = 3650;

function parseArguments(argv) {
  const options = { file: '', days: DEFAULT_DAYS, dryRun: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--dry-run') options.dryRun = true;
    else if (argument === '--days') options.days = Number(argv[++index]);
    else if (argument.startsWith('--days=')) options.days = Number(argument.slice('--days='.length));
    else if (argument.startsWith('--')) throw new Error('未知参数：' + argument);
    else if (!options.file) options.file = argument;
    else throw new Error('只能指定一个数据库文件');
  }
  if (!options.file) throw new Error('用法：node scripts/prune-events.js <playthroughs.sqlite> [--days 120] [--dry-run]');
  if (!Number.isInteger(options.days) || options.days < MIN_DAYS || options.days > MAX_DAYS) {
    throw new Error('保留天数必须是 ' + MIN_DAYS + ' 到 ' + MAX_DAYS + ' 的整数');
  }
  return options;
}

function main(argv) {
  const options = parseArguments(argv);
  const store = openEvents(options.file);
  try {
    const result = store.prune(options.days, { dryRun: options.dryRun });
    return {
      database: options.file,
      days: options.days,
      dryRun: result.dryRun,
      matched: result.matched,
      removed: result.removed,
      cutoff: new Date(result.cutoff).toISOString(),
      remaining: store.size()
    };
  } finally { store.close(); }
}

if (require.main === module) {
  try { console.log(JSON.stringify(main(process.argv.slice(2)), null, 2)); }
  catch (error) { console.error('清理失败：' + error.message); process.exitCode = 1; }
}

module.exports = { parseArguments, main, DEFAULT_DAYS };
