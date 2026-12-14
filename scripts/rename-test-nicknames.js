'use strict';

// Replace the placeholder nickname 测试同学 with plausible player names.
// Deterministic per run_id, so running twice keeps the same names.
//
//   node scripts/rename-test-nicknames.js <playthroughs.sqlite> [--dry-run] [--no-saves]
//
// player_events.game_start.nickname is always updated. With saves enabled the
// same name is written into game_saves.state_json for runs that already have a
// run_id; legacy saves without one are left alone because they derive their
// run id from seed + nickname.
const { DatabaseSync } = require('node:sqlite');
const { createHash } = require('node:crypto');
const fs = require('node:fs');

const PLACEHOLDER = '测试同学';
// 之前两版脚本用过的名字，--include-legacy 时一起替换（真实玩家自己取的名字不在里面）。
const LEGACY_NAMES = [
  '芝士雪豹', '玛卡巴卡', '一只小团团', '摆烂小天才', '摸鱼选手', '阿巴阿巴',
  '赛博丁真', '脆皮大学生', '早八人', '干饭王', '熬夜冠军', '期末周战士',
  '退堂鼓表演家', '选择性失忆', '薛定谔的猫', '路过的假面骑士', '别催在写了',
  '图书馆钉子户', '食堂阿姨手不抖', '宿舍夜谈会', '课代表本人', '卷王本王',
  '躺平学教授', '代码搬运工', '咖啡续命', '论文写完了吗', 'ddl战神',
  '科研小白', '组会PPT受害者', '毕业遥遥无期', '快乐星球常驻', '咸鱼翻个身',
  'b站六级用户', '贴吧老哥', '键盘侠本侠', '表情包仓库', '冲浪选手',
  '二次元浓度超标', '电子榨菜', '深夜emo', '断网选手', '加载中请稍候',
  '冰糖葫芦娃', '麻辣烫爱好者', '奶茶三分糖', '食堂三楼', '南门夜宵',
  '思源楼常客', '银杏大道散步', '明湖看鹅', '操场遛弯', '宿舍葛优瘫',
  '考试周失踪', '选课困难户', '学分焦虑', '实习找不到', '秋招预备役',
  '总裁布洛妮娅', '這个我是真喜欢', '比划大魔王', '学姐圆', '阿虚子KYONKO',
  '卦者那啥子靈風', 'Ueroey', 'Sallos', 'AAROZ3', '梨茗子', '鈡葉', '老treee',
  '同学们的音乐君', '汤姆的混乱空间', '杰夫字幕电台', '田一名sir', '三栗lili',
  '童童音乐', '200斤的五条艾', '妙手回春杨某人', '夜店经典DJ', '哦呼w',
  '0mac综合资源站', '苏洛离Solakli', '莎士牛比亚', '陌轩音乐', '不咕的鱼鸽子',
  '段俊piano', '全站最好吃的橘子', 'CC77lili', 'FF小黄人', '至放大來演吧',
  '无何旧梦', '宫十五', '充满节操的正直青年', '小崎瓜糕'
];
// 普通用户随手取的名字：称呼、食物、天气、状态类，符合 B 站/微信里最常见的
// 个人昵称习惯，不使用有粉丝的 UP 主名字。
const POOL = [
  '小明同学', '阿伟', '老张', '小王', '路人甲', '一只咸鱼', '摸鱼小张',
  '隔壁老王', '不想上班', '今天早睡', '起名好难', '随便取的', '小透明',
  '半糖去冰', '橘子汽水', '夏天的风', '晚风', '清茶', '南风知我意',
  '周末睡到中午', '夜里散步', '无名之辈', '阿杰', '小陈', '大刘', '阿强',
  '小雨', '晴天', '木子', '三石', '小鹿', '团子', '馒头', '包子', '可乐',
  '白开水', '豆浆油条', '煎饼果子', '小笼包', '糖葫芦', '西瓜', '葡萄',
  '芒果', '柠檬', '柚子', '栗子', '花生', '芝麻', '汤圆', '年糕', '粽子',
  '月饼', '春卷', '布丁', '奶昔', '阿飞', '小周', '老李', '小赵', '阿凯'
];

function nameFor(runId) {
  const digest = createHash('sha256').update(String(runId)).digest();
  return POOL[digest[0] % POOL.length];
}

function validName(name) {
  const length = [...name].length;
  return length >= 2 && length <= 12 && /^[\u4e00-\u9fa5A-Za-z0-9]+$/.test(name);
}

function readNames(file) {
  const names = fs.readFileSync(file, 'utf8').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const bad = names.filter(name => !validName(name));
  if (bad.length) throw new Error('以下昵称不符合规则（2–12 字，仅汉字/字母/数字）：' + bad.join('、'));
  if (!names.length) throw new Error('昵称文件是空的');
  return names;
}

function rename(file, options = {}) {
  const dryRun = options.dryRun === true;
  const withSaves = options.saves !== false;
  const targets = options.includeLegacy ? [PLACEHOLDER, ...LEGACY_NAMES] : [PLACEHOLDER];
  const inClause = targets.map(() => '?').join(',');
  const db = new DatabaseSync(file);
  try {
    const events = db.prepare("SELECT id, run_id, occurred_at FROM player_events WHERE event_type='game_start' AND nickname IN (" + inClause + ") ORDER BY occurred_at, id").all(...targets);
    const custom = Array.isArray(options.names) && options.names.length ? options.names : null;
    if (custom) {
      const bad = custom.filter(name => !validName(name));
      if (bad.length) throw new Error('以下昵称不符合规则（2–12 字，仅汉字/字母/数字）：' + bad.join('、'));
    }
    // 手填名单按开局时间顺序分配；用完就循环。没有名单时按 run_id 哈希取。
    const assigned = new Map();
    events.forEach((row, index) => {
      assigned.set(row.run_id, custom ? custom[index % custom.length] : nameFor(row.run_id));
    });
    const nameOf = runId => assigned.get(runId) || (custom ? custom[0] : nameFor(runId));
    const samples = events.slice(0, 5).map(row => ({ run_id: (row.run_id || '').slice(0, 8), nickname: nameOf(row.run_id) }));
    let eventsChanged = 0;
    let savesChanged = 0;
    if (!dryRun) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const updateEvent = db.prepare('UPDATE player_events SET nickname=? WHERE id=?');
        for (const row of events) {
          updateEvent.run(nameOf(row.run_id), row.id);
          eventsChanged += 1;
        }
        if (withSaves) {
          const saves = db.prepare("SELECT rowid, run_id, state_json FROM game_saves WHERE run_id IS NOT NULL AND json_extract(state_json,'$.nickname') IN (" + inClause + ")").all(...targets);
          const updateSave = db.prepare('UPDATE game_saves SET state_json=? WHERE rowid=?');
          for (const row of saves) {
            let state;
            try { state = JSON.parse(row.state_json); } catch { continue; }
            if (!state || state.nickname !== PLACEHOLDER) continue;
            state.nickname = nameOf(row.run_id);
            updateSave.run(JSON.stringify(state), row.rowid);
            savesChanged += 1;
          }
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    return {
      dryRun,
      matchedEvents: events.length,
      matchedSaves: withSaves
        ? Number(db.prepare("SELECT COUNT(*) AS total FROM game_saves WHERE run_id IS NOT NULL AND json_extract(state_json,'$.nickname') IN (" + inClause + ")").get(...targets).total)
        : 0,
      eventsChanged,
      savesChanged,
      samples
    };
  } finally { db.close(); }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const saves = !args.includes('--no-saves');
  const includeLegacy = args.includes('--include-legacy');
  const namesIndex = args.indexOf('--names-file');
  const namesFile = namesIndex >= 0 ? args[namesIndex + 1] : null;
  const file = args.find(argument => !argument.startsWith('--') && argument !== namesFile);
  if (!file) throw new Error('用法：node scripts/rename-test-nicknames.js <playthroughs.sqlite> [--dry-run] [--no-saves] [--include-legacy] [--names-file 昵称.txt]');
  const names = namesFile ? readNames(namesFile) : null;
  console.log(JSON.stringify(rename(file, { dryRun, saves, names, includeLegacy }), null, 2));
}

module.exports = { rename, nameFor, readNames, validName, POOL, LEGACY_NAMES, PLACEHOLDER };
