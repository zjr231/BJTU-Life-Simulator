'use strict';

// 第 4 步：固定人物每条有效回复按情绪标签结算相识度。
const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('./game.js');
const agent = game.characterAgent;
const cast = game.npcCast;

const PLACE = { linXia: 'track', zhouNing: 'library', chenTeacher: 'yifu' };

function met(npcId = 'linXia', familiarity = 10, shared = true) {
  let state = cast.meet(game.createGame({ seed: 'emotion-' + npcId + '-' + familiarity }), npcId);
  state = cast.set(state, npcId, { ...cast.get(state, npcId), familiarity });
  return shared ? cast.setUsage(state, npcId, { ...cast.usage(state, npcId), interactions: 1 }) : state;
}

function conversation(npcId = 'linXia', familiarity = 10, shared = true) {
  const state = met(npcId, familiarity, shared);
  const result = game.beginNpcConversation(state, { npcId, place: PLACE[npcId] }, { npcCastVersion: 2 });
  assert.ok(result.ok, result.reason);
  return result.state;
}

function chat(state, npcId, payload = {}) {
  const place = PLACE[npcId];
  return game.recordNpcDialogue(state, {
    npcId, kind: 'chat', place, conversationId: state.npcConversation.id,
    text: payload.text || '今天过得怎么样？', say: payload.say || '还行，你呢？',
    intent: 'none', source: payload.source || 'online',
    ...(payload.emotion === undefined ? {} : { emotion: payload.emotion })
  }, { npcCastVersion: 2, npcEmotionVersion: 1 });
}

function familiarity(state, npcId = 'linXia') { return cast.get(state, npcId).familiarity; }

test('情绪档位表：低中高三档相识度、正负三级、平静与普通情绪', () => {
  const positive = { 10: [4, 5, 6], 50: [3, 4, 5], 90: [2, 3, 4] };
  const neutral = { 10: 3, 50: 2, 90: 1 };
  for (const value of [10, 50, 90]) {
    for (const label of ['开心', '逗乐', '欣慰', '自豪', '释然', '安心', '感激', '感动', '期待']) {
      for (const level of [1, 2, 3]) {
        assert.equal(agent.emotionFamiliarityDelta(value, [[label, level]]), positive[value][level - 1], label + level);
      }
    }
    for (const label of ['紧张', '担忧', '后怕', '失望', '难过', '遗憾', '懊恼', '委屈', '烦躁', '恼火', '不自在', '内疚', '为难']) {
      for (const level of [1, 2, 3]) {
        assert.equal(agent.emotionFamiliarityDelta(value, [[label, level]]), -level, label + level);
      }
    }
    assert.equal(agent.emotionFamiliarityDelta(value, '无明显波动'), neutral[value]);
    for (const label of ['惊讶', '好奇', '疑惑', '害羞']) {
      assert.equal(agent.emotionFamiliarityDelta(value, [[label, 3]]), neutral[value], label);
    }
    assert.equal(agent.emotionFamiliarityDelta(value, '依据不足'), 0);
    assert.equal(agent.emotionFamiliarityDelta(value, [['词表外', 3]]), 0);
    assert.equal(agent.emotionFamiliarityDelta(value, undefined), 0);
    // 两种情绪取强度较高的一项；强度相同取第一项。
    assert.equal(agent.emotionFamiliarityDelta(value, [['开心', 1], ['难过', 3]]), -3);
    assert.equal(agent.emotionFamiliarityDelta(value, [['开心', 2], ['难过', 2]]), positive[value][1]);
  }
});

test('三位固定人物的在线回复都要求并保存情绪，按主情绪结算', () => {
  for (const npcId of ['linXia', 'zhouNing', 'chenTeacher']) {
    let state = conversation(npcId, 10);
    const prompt = agent.messages(state, '今天怎么样？', [], null, npcId).map(row => row.content).join('\n');
    assert.match(prompt, /写齐 farewell、emotion、say、intent/);
    assert.match(prompt, /emotion 的格式为/);
    for (const [value, emotion] of [[10, [['开心', 3]]], [50, [['担忧', 2]]], [90, '无明显波动']]) {
      let snapshot = state;
      if (familiarity(snapshot, npcId) !== value) {
        snapshot = cast.set(snapshot, npcId, { ...cast.get(snapshot, npcId), familiarity: value });
      }
      const before = familiarity(snapshot, npcId);
      const result = chat(snapshot, npcId, { emotion });
      assert.ok(result.ok, result.reason);
      const expected = agent.emotionFamiliarityDelta(before, emotion);
      assert.equal(familiarity(result.state, npcId), Math.max(0, Math.min(100, before + expected)), npcId + value);
      assert.deepEqual(result.entry.dialogue.emotion, emotion);
      assert.equal(result.entry.command.npcEmotionVersion, 1);
    }
  }
});

test('陈老师立绘情绪在无明显波动时沿用上一轮，有变化才换', () => {
  let state = conversation('chenTeacher', 10);
  assert.equal(agent.latestPortraitEmotion(state, 'chenTeacher'), null);
  let result = chat(state, 'chenTeacher', { emotion: [['温和', 2]] });
  assert.ok(result.ok, result.reason);
  state = result.state;
  assert.deepEqual(agent.latestPortraitEmotion(state, 'chenTeacher'), [['温和', 2]]);
  result = chat(state, 'chenTeacher', { text: '今天天气不错。', emotion: '无明显波动' });
  assert.ok(result.ok, result.reason);
  state = result.state;
  assert.deepEqual(agent.latestPortraitEmotion(state, 'chenTeacher'), [['温和', 2]]);
  result = chat(state, 'chenTeacher', { text: '我有点担心项目进度。', emotion: [['担忧', 1]] });
  assert.ok(result.ok, result.reason);
  state = result.state;
  assert.deepEqual(agent.latestPortraitEmotion(state, 'chenTeacher'), [['担忧', 1]]);
});

test('负向情绪会降低相识度并保留 0–100 边界，本地回复按普通交流结算', () => {
  let state = conversation('linXia', 1);
  let result = chat(state, 'linXia', { emotion: [['烦躁', 3]] });
  assert.ok(result.ok, result.reason);
  assert.equal(familiarity(result.state), 0);

  state = conversation('linXia', 99);
  result = chat(state, 'linXia', { emotion: [['开心', 3]] });
  assert.ok(result.ok, result.reason);
  assert.equal(familiarity(result.state), 100);

  // 正式轮次里离线不会生成本地台词，本地结算只作为规则函数的兜底口径。
  assert.equal(agent.emotionFamiliarityDelta(30, undefined, 'local'), 2);
  assert.equal(agent.emotionFamiliarityDelta(10, [['恼火', 3]], 'local'), 3);
});

test('接近上下限时记录和提示只写实际变化', () => {
  for (const { before, emotion, after, gained } of [
    { before: 99, emotion: [['开心', 3]], after: 100, gained: 1 },
    { before: 1, emotion: [['烦躁', 3]], after: 0, gained: -1 },
    { before: 100, emotion: [['开心', 3]], after: 100, gained: 0 },
    { before: 0, emotion: [['烦躁', 3]], after: 0, gained: 0 }
  ]) {
    const state = conversation('linXia', before);
    const result = chat(state, 'linXia', { emotion });
    assert.ok(result.ok, result.reason);
    assert.equal(familiarity(result.state), after, before + '→' + after);
    assert.equal(result.entry.dialogue.gained, gained, before + '→' + after);
    assert.equal(result.entry.dialogue.gained, familiarity(result.state) - before);
  }
});

test('依据不足、词表外和缺少标签不计分，重试成功只结算一次', async () => {
  let state = conversation('linXia', 30);
  for (const [payload, expected] of [
    [{ emotion: '依据不足' }, 30],
    [{ emotion: [['词表外', 3]] }, 30],
    [{}, 30],
    [{ emotion: [['开心', 4]] }, 30],
    [{ emotion: [['害羞', 2]] }, 32],
    [{ emotion: [['开心', 1], ['难过', 3]] }, 27]
  ]) {
    const result = chat(state, 'linXia', payload);
    assert.ok(result.ok, result.reason);
    assert.equal(familiarity(result.state), expected, JSON.stringify(payload));
  }

  state = conversation('linXia', 30);
  let calls = 0;
  const decision = await agent.request({
    state, npcId: 'linXia', text: '你好呀。', candidates: game.npcCandidates(state, 'linXia'),
    relay: '/test',
    fetchFn: async () => {
      calls++;
      if (calls < 3) return { ok: false, json: async () => ({ reply: '' }) };
      return { ok: true, json: async () => ({ reply: JSON.stringify({ basis: [['talk']], emotion: [['开心', 2]], say: '今天心情不错。', intent: 'none' }) }) };
    }
  });
  assert.equal(calls, 3);
  assert.deepEqual(decision.emotion, [['开心', 2]]);
  const before = familiarity(state);
  const recorded = chat(state, 'linXia', decision);
  assert.ok(recorded.ok, recorded.reason);
  assert.equal(recorded.state.history.length, state.history.length + 1);
  assert.equal(familiarity(recorded.state), before + agent.emotionFamiliarityDelta(before, decision.emotion));
});

test('情绪结算可随存档校验和完整重放', () => {
  const npcId = 'zhouNing', profile = cast.profile(npcId);
  let state = game.createGame({ seed: 'emotion-replay' });
  let result = game.recordNpcDialogue(state, {
    npcId, kind: 'meet', place: 'library', text: '', say: profile.firstGreeting, intent: 'none', source: 'local'
  }, { npcCastVersion: 2 });
  assert.ok(result.ok, result.reason);
  const begun = game.beginNpcConversation(result.state, { npcId, place: 'library' }, { npcCastVersion: 2 });
  assert.ok(begun.ok, begun.reason);
  state = begun.state;
  for (const [text, emotion] of [
    ['今天挺顺利。', [['开心', 2]]],
    ['不过有点累。', [['担忧', 1]]],
    ['明天继续。', [['期待', 3]]],
    ['我先走了。', '无明显波动']
  ]) {
    result = chat(state, npcId, { text, emotion });
    assert.ok(result.ok, result.reason);
    state = result.state;
  }
  const check = game.validateState(state);
  assert.equal(check.ok, true, check.reason);
  const replay = game.replay({
    nickname: state.nickname, seed: state.rng.seed,
    commands: state.history.map(entry => ({ ...entry.command, commandId: entry.commandId }))
  });
  assert.ok(replay.ok, replay.reason);
  assert.deepEqual(replay.state, state);
});

test('旧版聊天命令继续按新话题加 2 点重放，不写入情绪结算版本', () => {
  const state = met('linXia', 10);
  const legacy = game.recordNpcDialogue(state, {
    npcId: 'linXia', kind: 'chat', text: '我很喜欢跑步。', say: '我也是。', intent: 'none', source: 'online'
  });
  assert.ok(legacy.ok, legacy.reason);
  assert.equal(legacy.entry.command.npcEmotionVersion, undefined);
  assert.equal(legacy.entry.dialogue.gained, 2);
  assert.equal(familiarity(legacy.state), 12);
  assert.equal(cast.usage(legacy.state, 'linXia').talkGrowth, 2);
});
