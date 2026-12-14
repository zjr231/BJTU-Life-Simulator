'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { render, renderMeeting, chenTeacherPortrait, chenEmotionPose } = require('./character-scene.js');
const { profile } = require('./npc-cast.js');

function linXiaView(place, emotion) {
  return {
    profile: {
      id: 'linXia', name: '林夏', identity: '北京交通大学学生',
      portrait: 'assets/characters/lin-xia-campus/happy-mild.webp',
      background: 'assets/scenes/campus-afternoon-v1.png',
      description: '', preference: '', strength: ''
    },
    choices: [], messages: [], memories: [], emotion, place,
    chat: true, met: true, familiarity: 10, stage: '初识', status: '心情平静',
    goal: '', location: '校园 · 与林夏', detail: '',
    draft: '', busy: false, inputLocked: false,
    canClose: true, profileOpen: false, historyOpen: false, waiting: false
  };
}
const portrait = (place, emotion) =>
  render(linXiaView(place, emotion)).match(/class="vn-character"><img[^>]* src="([^"]+)"/)[1];

test('周宁按地点换装，未知地点使用默认日常装', () => {
  const view = { ...linXiaView(), profile: profile('zhouNing') };
  const expected = new Map([
    ['library', 'casual'],
    ['ginkgo', 'casual'],
    ['think', 'formal'],
    ['auditorium', 'formal'],
    ['track', 'varsity'],
    ['unknown', 'casual'],
    [undefined, 'casual']
  ]);
  for (const [place, outfit] of expected) {
    const src = render({ ...view, place }).match(/class="vn-character"><img[^>]* src="([^"]+)"/)[1];
    assert.equal(src, 'assets/characters/zhou-ning-' + outfit + '/neutral.webp', String(place));
  }
});

test('余知微按地点换装，未知地点使用默认毛呢大衣', () => {
  const view = { ...linXiaView(), profile: profile('yuZhiwei') };
  const expected = new Map([
    ['gate', 'puffer'],
    ['ginkgo', 'puffer'],
    ['activity', 'jersey'],
    ['library', 'wool-coat'],
    ['think', 'wool-coat'],
    ['yifu', 'wool-coat'],
    ['auditorium', 'wool-coat'],
    ['unknown', 'wool-coat'],
    [undefined, 'wool-coat']
  ]);
  for (const [place, outfit] of expected) {
    const src = render({ ...view, place }).match(/class="vn-character"><img[^>]* src="([^"]+)"/)[1];
    assert.equal(src, 'assets/characters/yu-zhiwei-' + outfit + '/neutral.webp', String(place));
  }
});

test('林夏聊天立绘按地点选择服装，未知地点回退到校园装', () => {
  assert.equal(portrait('track', [['难过', 3]]), 'assets/characters/lin-xia-black-sport/downcast-strong.webp');
  for (const place of ['activity', 'ginkgo', 'auditorium', 'gate']) {
    assert.equal(portrait(place, [['恼火', 2]]), 'assets/characters/lin-xia-denim/annoyed.webp', place);
  }
  for (const place of ['think', 'library', 'yifu']) {
    assert.equal(portrait(place, [['开心', 1]]), 'assets/characters/lin-xia-campus/happy-mild.webp', place);
  }
  for (const place of ['dorm', 'unknown']) {
    assert.equal(portrait(place, undefined), 'assets/characters/lin-xia-campus/neutral.webp', place);
  }
  for (const place of [undefined, null]) {
    assert.equal(portrait(place, undefined), 'assets/characters/lin-xia-campus/happy-mild.webp', String(place));
  }
});

test('林夏非聊天场景同样按地点换装，并保持开心的默认表情', () => {
  const view = linXiaView('ginkgo', [['恼火', 2]]);
  view.chat = false;
  assert.match(render(view),
    /class="vn-character"><img[^>]* src="assets\/characters\/lin-xia-denim\/happy-mild\.webp"/);

  const fallback = linXiaView('ginkgo', [['恼火', 2]]);
  fallback.chat = false;
  fallback.place = undefined;
  assert.match(render(fallback),
    /class="vn-character"><img[^>]* src="assets\/characters\/lin-xia-campus\/happy-mild\.webp"/);
});

test('林夏初见场景按地点换装，地点缺失时回退到场景自带立绘', () => {
  const profile = linXiaView('track').profile;
  const scene = {
    portrait: 'assets/characters/lin-xia-black-sport-happy-2-v2.webp',
    ask: '', arrival: '', returnOptions: []
  };
  const atTrack = renderMeeting({ scene, step: 'return', profile, returned: {}, background: '', place: 'track' });
  assert.match(atTrack, /class="npc-meet-portrait"[^>]* src="assets\/characters\/lin-xia-black-sport\/happy-mild\.webp"/);

  const noPlace = renderMeeting({ scene, step: 'return', profile, returned: {}, background: '' });
  assert.match(noPlace, /class="npc-meet-portrait"[^>]* src="assets\/characters\/lin-xia-black-sport-happy-2-v2\.webp"/);
});

test('陈老师按真实情绪切换到对应姿势，未知情绪回平静', () => {
  const base = 'assets/characters/chen-teacher-';
  assert.equal(chenTeacherPortrait('yifu', [['专注', 2]]), base + 'formal/focus.webp');
  assert.equal(chenTeacherPortrait('yifu', [['赞许', 2]]), base + 'formal/approve.webp');
  assert.equal(chenTeacherPortrait('think', [['失望', 3]]), base + 'formal/serious.webp');
  assert.equal(chenTeacherPortrait('library', [['温和', 1]]), base + 'casual/gentle.webp');
  assert.equal(chenTeacherPortrait('gate', [['紧张', 2]]), base + 'casual/worried.webp');
  assert.equal(chenTeacherPortrait('auditorium', [['温和', 1]]), base + 'formal/gentle.webp');
  assert.equal(chenTeacherPortrait('activity', [['思索', 1]]), base + 'vest/thinking.webp');
  assert.equal(chenTeacherPortrait('yifu', [['为难', 1], ['开心', 3]]), base + 'formal/happy.webp');
  assert.equal(chenTeacherPortrait('yifu', null), base + 'formal/calm.webp');
  assert.equal(chenTeacherPortrait('unknown', [['好奇', 1]]), base + 'formal/curious.webp');
  assert.equal(chenEmotionPose([['无明显波动', 2]]), null);
});

test('陈老师情绪标签只显示组合，不带强度档位', () => {
  const view = { ...linXiaView('yifu', [['温和', 2], ['欣慰', 1]]), profile: profile('chenTeacher') };
  const html = render(view);
  assert.match(html, /此刻：温和、欣慰/);
  assert.doesNotMatch(html, /温和·明显/);
  const lin = render(linXiaView('library', [['开心', 2]]));
  assert.match(lin, /此刻：开心·明显/);
});

test('陈老师无新情绪时沿用上一张立绘', () => {
  const view = {
    ...linXiaView('yifu', '无明显波动'),
    profile: profile('chenTeacher'),
    portraitEmotion: [['温和', 2]]
  };
  assert.match(render(view), /src="assets\/characters\/chen-teacher-formal\/gentle\.webp"/);
  assert.match(render({ ...view, portraitEmotion: null }), /src="assets\/characters\/chen-teacher-formal\/calm\.webp"/);
});

test('陈老师六个地点都可联系，礼堂穿正装', () => {
  const p = profile('chenTeacher');
  assert.deepEqual(p.contactPlaces, ['yifu', 'think', 'library', 'auditorium', 'gate', 'activity']);
  assert.equal(p.portraitsByPlace.auditorium, 'assets/characters/chen-teacher-formal/calm.webp');
  assert.equal(chenTeacherPortrait('auditorium', [['专注', 1]]), 'assets/characters/chen-teacher-formal/focus.webp');
  assert.equal(chenTeacherPortrait('think', [['专注', 1]]), 'assets/characters/chen-teacher-formal/focus.webp');
});
