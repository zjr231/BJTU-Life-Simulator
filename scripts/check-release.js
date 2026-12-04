'use strict';

// Checks the static release without npm dependencies or changing Pages settings.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { CATS, appearance, mapMarker, catArchive, catPosePreview } = require('../animals.js');
const { PROFILES } = require('../npc-cast.js');
const root = path.resolve(__dirname, '..');
const scripts = ['config.js', 'courses.js', 'rng.js', 'relationships.js', 'npc-cast.js', 'npc-support.js', 'character-agent.js', 'npc-director.js', 'npc-game.js', 'character-scene.js', 'state-validation.js', 'game.js', 'save.js', 'audio.js', 'sms.js', 'animals.js', 'season.js', 'vendor/planck.min.js', 'basketball.js', 'developer-tools.js', 'developer-panel.js', 'npc-account.js', 'playthrough.js', 'analytics.js', 'app.js'];
const files = new Set(['index.html', 'styles.css', '.nojekyll', 'vendor/planck.LICENSE.txt', 'assets/characters/zhou-ning-casual-v1.png', 'assets/characters/zhou-ning-casual-v1-20261125.webp', 'assets/characters/lin-xia-sports-v1-20261125.webp', 'assets/scenes/campus-afternoon-v1-20261125.webp', 'assets/scenes/library-reading-room-v1.jpg', ...scripts]);
for (const directory of [
  'assets/characters/chen-teacher-formal/folder/',
  'assets/characters/chen-teacher-formal/tea/',
  'assets/characters/chen-teacher-formal/notes/',
  'assets/characters/chen-teacher-formal/arms/',
  'assets/characters/chen-teacher-formal/tablet/',
  'assets/characters/chen-teacher-formal/thumbs-up/',
  'assets/characters/chen-teacher-casual/folder/',
  'assets/characters/chen-teacher-casual/notes/',
  'assets/characters/chen-teacher-casual/briefcase/',
  'assets/characters/chen-teacher-casual/umbrella/',
  'assets/characters/chen-teacher-casual/phone/',
  'assets/characters/chen-teacher-casual/explain/',
  'assets/characters/chen-teacher-casual/thumbs-up/'
]) {
  files.add(directory + 'neutral.webp');
  files.add(directory + 'warm.webp');
}

// These place illustrations are selected from app.js at runtime, so static HTML and CSS scanning cannot find them.
for (const place of ['activity', 'think', 'library', 'hospital', 'gate', 'track', 'auditorium', 'ginkgo', 'yifu', 'dorm', 'hotel']) {
  files.add('assets/places/' + place + '.svg');
}

function localReference(reference, from) {
  if (!reference || /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(reference)) return;
  if (reference.startsWith('/')) throw new Error('资源必须使用相对路径以支持 Pages 子目录：' + reference);
  const relative = path.posix.normalize(path.posix.join(path.posix.dirname(from), reference.split(/[?#]/)[0]));
  if (relative.startsWith('../')) throw new Error('资源超出发布目录：' + reference);
  files.add(relative);
}

async function main() {
  const args = process.argv.slice(2);
  const listFiles = args.length === 1 && args[0] === '--files';
  const checkOnline = args.length === 2 && args[0] === '--url';
  if (args.length && !listFiles && !checkOnline) throw new Error('用法：node scripts/check-release.js [--files | --url https://站点/项目/]');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  for (const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/g)) localReference(match[1], 'index.html');
  for (const match of css.matchAll(/url\(\s*["']?([^\s"')]+)["']?\s*\)/g)) localReference(match[1], 'styles.css');
  for (const { atlas } of [...Object.values(CATS), appearance('goose')]) localReference(atlas, 'index.html');
  localReference('assets/campus-map-20261124.webp', 'index.html');
  localReference('assets/animals/cat-map-20261124.webp', 'index.html');
  for (const catId of Object.keys(CATS)) {
    const marker = mapMarker('cat', catId);
    localReference(marker.atlas, 'index.html');
  }
  for (const profile of Object.values(PROFILES)) {
    localReference(profile.portrait, 'index.html');
    for (const portrait of Object.values(profile.portraitsByPlace || {})) {
      localReference(portrait, 'index.html');
    }
  }
  const campusPortraits = 'assets/characters/lin-xia-campus/';
  files.add('assets/characters/lin-xia-black-sport-happy-2-v2.webp');
  files.add(campusPortraits + 'neutral.webp');
  for (const pose of ['happy', 'relieved', 'confused', 'worried', 'downcast', 'annoyed', 'shy']) {
    files.add(campusPortraits + pose + '-mild.webp');
    files.add(campusPortraits + pose + '.webp');
    files.add(campusPortraits + pose + '-strong.webp');
  }
  for (const directory of ['assets/characters/lin-xia-black-sport/', 'assets/characters/lin-xia-denim/']) {
    files.add(directory + 'neutral.webp');
    for (const pose of ['happy', 'relieved', 'confused', 'worried', 'downcast', 'annoyed', 'shy']) {
      files.add(directory + pose + '-mild.webp');
      files.add(directory + pose + '.webp');
      files.add(directory + pose + '-strong.webp');
    }
  }
  for (const catId of Object.keys(CATS)) {
    for (const photo of catArchive(catId).photos) localReference(photo, 'index.html');
    for (const pose of ['lying', 'standing', 'special']) {
      const portrait = catPosePreview(catId, pose);
      if (portrait) localReference(portrait.asset, 'index.html');
    }
  }
  const loaded = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/g)].map(match => match[1].split(/[?#]/)[0]);
  if (JSON.stringify(loaded) !== JSON.stringify(scripts)) throw new Error('运行脚本的加载顺序与接口约定不一致');
  if ([...html.matchAll(/<script\b[^>]*\bsrc=["'][^"']+["'][^>]*>/g)].some(match => !/\bdefer(?:\s|>|=)/.test(match[0]))) {
    throw new Error('运行脚本必须使用 defer 并行下载');
  }
  if (!/id="startContinue"[^>]*\bdisabled\b/.test(html)) throw new Error('无存档时应默认禁用继续游戏');
  for (const file of files) {
    let directory = root;
    for (const segment of file.split('/')) {
      if (!fs.readdirSync(directory).includes(segment)) throw new Error('资源缺失或大小写不一致：' + file);
      directory = path.join(directory, segment);
    }
    if (!fs.statSync(directory).isFile()) throw new Error('资源不是文件：' + file);
    if (file.endsWith('.js')) new vm.Script(fs.readFileSync(directory, 'utf8'), { filename: file });
  }
  if (listFiles) {
    console.log(JSON.stringify([...files].sort()));
    return;
  }
  console.log('本地发布检查通过：' + files.size + ' 个文件，资源路径、大小写和脚本语法/顺序正确。');
  if (checkOnline) {
    const base = new URL(args[1]);
    if (!['https:', 'http:'].includes(base.protocol) || base.search || base.hash) throw new Error('请提供无查询参数的 HTTP/HTTPS 站点目录地址');
    if (!base.pathname.endsWith('/')) base.pathname += '/';
    for (const file of files) {
      // .nojekyll controls hosting; it need not be served as a public resource.
      if (file === '.nojekyll') continue;
      const response = await fetch(new URL(file, base), { signal: AbortSignal.timeout(15000), cache: 'no-store' });
      if (!response.ok) throw new Error('线上资源不可用：' + file + ' HTTP ' + response.status);
      const remote = Buffer.from(await response.arrayBuffer());
      const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
      if (digest(remote) !== digest(fs.readFileSync(path.join(root, file)))) throw new Error('线上文件与本地待验收版本不一致：' + file);
    }
    console.log('线上资源检查通过：所有公开运行文件与当前本地版本逐字节一致；交互和读档仍需浏览器验收。');
  }
}
main().catch(error => { console.error('发布检查失败：' + error.message); process.exitCode = 1; });
