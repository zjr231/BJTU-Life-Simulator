'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { render, renderMeeting } = require('./character-scene.js');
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
