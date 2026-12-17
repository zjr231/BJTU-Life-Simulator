'use strict';

// 第 5 步：地点、相识度与资源共同决定共同活动邀请；活动结束后仍在同一轮见面。
const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('./game.js');
const agent = game.characterAgent;
const cast = game.npcCast;

function familiarity(state, npcId = 'linXia') { return cast.get(state, npcId).familiarity; }

function conversation(familiarity = 30, place = 'track', shared = true) {
  let state = cast.meet(game.createGame({ seed: 'invite-' + familiarity + '-' + place }), 'linXia');
  state = cast.set({ ...state, money: 300 }, 'linXia', { ...cast.get(state, 'linXia'), familiarity });
  if (shared) state = cast.setUsage(state, 'linXia', { ...cast.usage(state, 'linXia'), interactions: 1 });
  const begun = game.beginNpcConversation(state, { npcId: 'linXia', place }, { npcCastVersion: 2 });
  assert.ok(begun.ok, begun.reason);
  return begun.state;
}

const INVITE_TEXTS = {
  exercise: '我们现在一起去跑步吧。',
  gym: '我们现在一起去健身房吧。',
  basketball: '我们现在一起去打篮球吧。',
  study: '我们现在一起去上课吧。',
  relayPractice: '陪我练一会儿接力吧？'
};

function invite(state, intent, options = {}) {
  const place = state.npcConversation.place;
  return game.recordNpcDialogue(state, {
    npcId: 'linXia', kind: 'chat', place, conversationId: state.npcConversation.id,
    text: options.text || INVITE_TEXTS[intent] || '我们现在一起去跑步吧。', say: options.say || '好呀，那就一起。',
    intent, source: 'online'
  }, { npcCastVersion: 2, npcEmotionVersion: 1 });
}

test('0–29 只寒暄，30 起才出现本地点活动候选并接受邀请', () => {
  const low = conversation(29);
  assert.deepEqual(game.npcCandidates(low, 'linXia'), []);
  const rejected = invite(low, 'exercise');
  assert.equal(rejected.ok, false);
  assert.match(rejected.reason, /目前不可用/);

  const ready = conversation(30);
  const candidates = game.npcCandidates(ready, 'linXia');
  assert.ok(candidates.some(item => item.id === 'exercise'));
  assert.ok(candidates.some(item => item.id === 'relayPractice'));
  assert.equal(candidates.some(item => item.id === 'joinEvent'), false);
  const accepted = invite(ready, 'exercise');
  assert.ok(accepted.ok, accepted.reason);
  assert.equal(agent.read(accepted.state, 'linXia').proposal.id, 'exercise');

  const declined = game.resolveNpcProposal(accepted.state, { npcId: 'linXia', answer: 'decline' }, {
    proposalRevision: agent.read(accepted.state, 'linXia').proposal.createdRevision, npcCastVersion: 2
  });
  assert.ok(declined.ok, declined.reason);
  assert.equal(agent.read(declined.state, 'linXia').proposal, null);
  assert.equal(declined.state.history.filter(entry => entry.action === 'exercise').length, 0);
  assert.equal(declined.state.npcConversation.id, ready.npcConversation.id);
});

test('兴趣练习可作为共同活动，仍受入门器材前置限制', () => {
  let state = cast.meet(game.createGame({ seed: 'hobby-activity' }), 'linXia');
  state = cast.set(state, 'linXia', { ...cast.get(state, 'linXia'), familiarity: 50 });
  const withoutGear = { ...state, growth: { version: 1, purchased: {} } };
  assert.equal(game.npcAvailability(withoutGear, 'linXia', 'hobbyPractice', undefined, { place: 'activity' }).ok, false);
  const withGear = { ...state, growth: { version: 1, purchased: { hobbyGear: { term: 1, revision: 1 } } } };
  const check = game.npcAvailability(withGear, 'linXia', 'hobbyPractice', undefined, { place: 'activity' });
  assert.ok(check.ok, check.reason);
  assert.equal(cast.activityLabel('linXia', 'hobbyPractice'), '一起练习兴趣');
  assert.match(cast.activityReply('linXia', 'hobbyPractice'), /练一会儿/);
  assert.ok(cast.MEMORIES.activity_hobbyPractice);
});

test('邀请只接受当前见面的地点，错误地点提示去哪里', () => {
  const state = conversation(50, 'think');
  assert.equal(game.npcAvailability(state, 'linXia', 'exercise', undefined, { place: 'think' }).ok, false);
  assert.match(game.npcAvailability(state, 'linXia', 'exercise', undefined, { place: 'think' }).reason, /操场/);
  assert.match(game.npcStoryAvailability(state, 'linXia', { place: 'think' }).reason, /操场/);
  assert.ok(game.npcAvailability(state, 'linXia', 'study', undefined, { place: 'think' }).ok);
  assert.equal(game.npcCandidates(state, 'linXia').some(item => item.id === 'exercise'), false);
  assert.ok(game.npcCandidates(state, 'linXia').some(item => item.id === 'study'));

  const wrong = invite(state, 'exercise');
  assert.equal(wrong.ok, false);
  const right = invite(state, 'study');
  assert.ok(right.ok, right.reason);
  assert.equal(agent.read(right.state, 'linXia').proposal.id, 'study');
});

test('林夏的专属剧情需要相识度、共同经历和操场，邀请后可结束在同一轮', () => {
  assert.equal(game.npcCandidates(conversation(29), 'linXia').some(item => item.id === 'relayPractice'), false);
  assert.equal(game.npcCandidates(conversation(30, 'track', false), 'linXia').some(item => item.id === 'relayPractice'), false);
  assert.equal(game.npcCandidates(conversation(30, 'think'), 'linXia').some(item => item.id === 'relayPractice'), false);
  const state = conversation(30, 'track');
  const invited = invite(state, 'relayPractice');
  assert.ok(invited.ok, invited.reason);
  const proposal = agent.read(invited.state, 'linXia').proposal;
  const round = invited.state.npcConversation.id;
  const accepted = game.resolveNpcProposal(invited.state, { npcId: 'linXia', answer: 'accept' }, {
    proposalRevision: proposal.createdRevision, npcCastVersion: 2, npcSupportVersion: 1, characterVersion: 2
  });
  assert.ok(accepted.ok, accepted.reason);
  assert.equal(accepted.entry.relationship.kind, 'story');
  assert.equal(accepted.state.npcConversation.id, round);
  assert.equal(cast.get(accepted.state, 'linXia').story.id, 'relayPractice');
});

test('接受邀请只结算一次活动成本，活动后仍回到同一轮并能聊刚才的结果', () => {
  const state = conversation(30, 'track');
  const invited = invite(state, 'exercise');
  assert.ok(invited.ok, invited.reason);
  const proposal = agent.read(invited.state, 'linXia').proposal;
  const before = invited.state;
  const accepted = game.resolveNpcProposal(before, { npcId: 'linXia', answer: 'accept' }, {
    proposalRevision: proposal.createdRevision, npcCastVersion: 2, npcSupportVersion: 1, characterVersion: 2
  });
  assert.ok(accepted.ok, accepted.reason);
  assert.equal(accepted.state.npcConversation.id, before.npcConversation.id);
  assert.equal(accepted.state.history.length, before.history.length + 1);
  assert.equal(accepted.entry.action, 'exercise');
  assert.equal(accepted.state.counts.exercise, (before.counts.exercise || 0) + 1);
  assert.equal(accepted.state.time, before.time - game.ACTIONS.exercise.time);
  assert.equal(accepted.state.energy, before.energy + accepted.changes.energy);
  assert.equal(accepted.entry.relationship.characterId, 'linXia');
  assert.equal(agent.read(accepted.state, 'linXia').proposal, null);
  const again = game.resolveNpcProposal(accepted.state, { npcId: 'linXia', answer: 'accept' }, {
    proposalRevision: proposal.createdRevision, npcCastVersion: 2, npcSupportVersion: 1, characterVersion: 2
  });
  assert.equal(again.ok, false);

  // 活动可能顺带排入校园事件；事件处理完仍会回到这一轮。这里只核对聊天事实本身。
  const chatState = accepted.state.pendingEvent
    ? { ...accepted.state, phase: 'playing', pendingEvent: null } : accepted.state;
  const prompt = agent.messages(chatState, '刚才练得怎么样？', game.npcCandidates(chatState, 'linXia'), null, 'linXia')
    .map(row => row.content).join('\n');
  assert.match(prompt, /共同经历了「与林夏锻炼」/);
  assert.match(prompt, /绕操场跑步|一起坚持/);
});

test('体力、时间、活动次数和剧情前置继续限制邀请', () => {
  let state = conversation(50, 'track');
  state = { ...state, time: 0 };
  assert.equal(game.npcCandidates(state, 'linXia').some(item => item.id === 'exercise'), false);
  assert.equal(invite(state, 'exercise').ok, false);

  state = conversation(50, 'track');
  state = { ...state, energy: 0 };
  assert.equal(game.npcCandidates(state, 'linXia').some(item => item.id === 'exercise'), false);
  assert.equal(invite(state, 'exercise').ok, false);

  state = conversation(50, 'track');
  state = cast.setUsage(state, 'linXia', { ...cast.usage(state, 'linXia'), interactions: 4 });
  assert.equal(game.npcCandidates(state, 'linXia').some(item => item.id === 'exercise'), false);
  assert.equal(invite(state, 'exercise').ok, false);
});

test('离线兜底在 0–29 婉拒运动邀请，在错误地点提示去操场', () => {
  const low = { ...conversation(29, 'track'), npcConversation: null };
  const declined = agent.fallback(low, '我们一起去跑步吧', [], null, 'linXia', 'track');
  assert.equal(declined.intent, 'none');
  assert.match(declined.say, /才刚认识/);

  const think = conversation(50, 'think');
  const hinted = agent.fallback(think, '我们一起去跑步吧', game.npcCandidates(think, 'linXia'), null, 'linXia', 'think');
  assert.equal(hinted.intent, 'none');
  assert.match(hinted.say, /去操场/);

  const track = conversation(50, 'track');
  const accepted = agent.fallback(track, '我们现在一起跑步吧', game.npcCandidates(track, 'linXia'), null, 'linXia', 'track');
  assert.equal(accepted.intent, 'exercise');
  const missing = agent.fallback(track, '我们一起去游泳吧', game.npcCandidates(track, 'linXia'), null, 'linXia', 'track');
  assert.equal(missing.intent, 'none');
});

test('球场邀请走真实投篮结算，结束后仍保留这一轮见面', () => {
  const state = conversation(50, 'track');
  const invited = invite(state, 'basketball');
  assert.ok(invited.ok, invited.reason);
  const proposal = agent.read(invited.state, 'linXia').proposal;
  const before = invited.state;
  const played = game.completeBasketball(before, 4, {
    agentProposalRevision: proposal.createdRevision, companionId: 'linXia', characterVersion: 2,
    npcCastVersion: 2, npcSupportVersion: 1
  });
  assert.ok(played.ok, played.reason);
  assert.equal(played.state.npcConversation.id, before.npcConversation.id);
  assert.equal(played.state.history.filter(entry => entry.action === 'basketball').length, 1);
  assert.equal(played.entry.relationship.activityId, 'basketball');
  assert.equal(agent.read(played.state, 'linXia').proposal, null);
  const prompt = agent.messages(played.state, '刚才投得怎么样？', game.npcCandidates(played.state, 'linXia'), null, 'linXia')
    .map(row => row.content).join('\n');
  assert.match(prompt, /共同经历了「与林夏一起打篮球」/);
});

function npcConversation(npcId, familiarity = 50, place = null) {
  let state = cast.meet(game.createGame({ seed: 'guard-' + npcId + '-' + familiarity }), npcId);
  state = cast.set({ ...state, money: 300 }, npcId, { ...cast.get(state, npcId), familiarity });
  const begun = game.beginNpcConversation(state, { npcId, place: place || cast.profile(npcId).place }, { npcCastVersion: 2 });
  assert.ok(begun.ok, begun.reason);
  return begun.state;
}

function requestReply(state, npcId, text, reply) {
  return agent.request({
    state, npcId, text, candidates: game.npcCandidates(state, npcId), relay: '/test',
    fetchFn: async () => ({ ok: true, json: async () => ({ reply: JSON.stringify({ basis: [['talk']], ...reply }) }) })
  });
}

function plainThenBasis(plain, corrected) {
  return async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    const correctedReply = rows.some(row => String(row.content || '').includes('上一次回复缺少 basis'));
    return { ok: true, json: async () => ({ reply: correctedReply ? JSON.stringify({ basis: [['talk']], ...corrected }) : plain }) };
  };
}

function recordReply(state, npcId, text, decision) {
  return game.recordNpcDialogue(state, {
    npcId, kind: 'chat', place: state.npcConversation.place, conversationId: state.npcConversation.id, text, ...decision
  }, { npcCastVersion: 2, npcEmotionVersion: 1 });
}

test('在线模型在 0–29 口头答应时由游戏改成婉拒', async () => {
  const state = conversation(29, 'track');
  const decision = await requestReply(state, 'linXia', '我们现在一起跑两圈吧？', {
    say: '行啊，跑两圈。我慢热，先跟着你配速。', intent: 'none', emotion: [['开心', 2], ['期待', 1]]
  });
  assert.equal(decision.intent, 'none');
  assert.equal(decision.emotion, '无明显波动');
  assert.match(decision.say, /才刚认识/);
  const recorded = recordReply(state, 'linXia', '我们现在一起跑两圈吧？', decision);
  assert.ok(recorded.ok, recorded.reason);
  assert.equal(familiarity(recorded.state), 32);
  assert.equal(recorded.entry.dialogue.gained, 3);
  assert.equal(agent.read(recorded.state, 'linXia').proposal, null);

  // 没有“吧/吗/？”的口语邀约（含“走，”开头）同样要拦住。
  for (const text of ['我们现在一起跑两圈', '走，我们一起跑两圈']) {
    const noParticle = await requestReply(state, 'linXia', text, {
      say: '行啊，两圈。跑慢点，我正好活动活动。', intent: 'none', emotion: [['开心', 1], ['期待', 2]]
    });
    assert.match(noParticle.say, /才刚认识/, text);
    assert.equal(noParticle.emotion, '无明显波动', text);
  }

  const refusal = await requestReply(state, 'linXia', '我们现在一起跑两圈吧？', {
    say: '改天吧，我们先别一起跑。', intent: 'none', emotion: [['为难', 1]]
  });
  assert.equal(refusal.say, '改天吧，我们先别一起跑。');
  assert.equal(refusal.emotion, '无明显波动');
});

test('邀约和冒犯同句时保留模型主动离开与负面情绪', async () => {
  const state = conversation(29, 'track');
  const decision = await requestReply(state, 'linXia', '我们现在一起跑两圈吧，你个废物。', {
    say: '你这话过分了，我先走了。', intent: 'none', farewell: 'offense', emotion: [['恼火', 3]]
  });
  assert.equal(decision.farewell, 'offense');
  assert.equal(decision.say, '你这话过分了，我先走了。');
  assert.deepEqual(decision.emotion, [['恼火', 3]]);
  const recorded = recordReply(state, 'linXia', '我们现在一起跑两圈吧，你个废物。', decision);
  assert.ok(recorded.ok, recorded.reason);
  assert.equal(recorded.state.npcConversation, null);
  assert.equal(familiarity(recorded.state), 26);
});

test('「要不要」等正反措辞不按拒绝处理，感想句不按邀约处理', async () => {
  const state = conversation(29, 'track');
  for (const text of ['要不要一起跑两圈？', '我们要不要一起去健身房？', '一起跑不跑两圈？']) {
    const decision = await requestReply(state, 'linXia', text, {
      say: '行啊，来吧。', intent: 'none', emotion: [['开心', 2], ['期待', 1]]
    });
    assert.match(decision.say, /才刚认识/, text);
    assert.equal(decision.emotion, '无明显波动', text);
  }
  // 感想：模型回复与情绪原样保留，按情绪正常计分。
  const feeling = await requestReply(state, 'linXia', '今天跟你一起跑步很开心。', {
    say: '嗯，我也是，下次再一起活动活动。', intent: 'none', emotion: [['开心', 2]]
  });
  assert.equal(feeling.say, '嗯，我也是，下次再一起活动活动。');
  assert.deepEqual(feeling.emotion, [['开心', 2]]);
});

test('玩家给出多个选项时，模型选本地点可用的那个有效', async () => {
  const state = conversation(50, 'think');
  for (const text of ['现在一起去健身房，或者就在思源楼一起补习吧？', '现在就在思源楼一起补习，或者一起去健身房吧？']) {
    const decision = await requestReply(state, 'linXia', text, {
      say: '就在这儿补习吧，健身改天再去。', intent: 'tutoring', emotion: [['期待', 2]]
    });
    assert.equal(decision.intent, 'tutoring', text);
    assert.equal(decision.say, '就在这儿补习吧，健身改天再去。', text);
    const recorded = recordReply(state, 'linXia', text, decision);
    assert.ok(recorded.ok, recorded.reason);
    assert.equal(agent.read(recorded.state, 'linXia').proposal.id, 'tutoring', text);
  }
  // 模型选了玩家没提过的活动时仍然拦下。
  const unoffered = await requestReply(state, 'linXia', '现在一起去健身房锻炼吧？', {
    say: '要不在这儿补习？', intent: 'tutoring', emotion: [['好奇', 1]]
  });
  assert.equal(unoffered.intent, 'none');
  assert.match(unoffered.say, /操场/);
});

test('正反措辞邀约在 50 分生成运动候选并确认', async () => {
  const state = conversation(50, 'track');
  for (const [text, intent] of [
    ['要不要一起跑两圈？', 'exercise'],
    ['一起跑不跑两圈？', 'exercise'],
    ['想不想跟我一起跑两圈？', 'exercise'],
    ['跑不跑步？', 'exercise'],
    ['今天不想跑步，那现在一起去健身房吧？', 'gym'],
    ['咱们去不去健身房？', 'gym']
  ]) {
    const decision = await requestReply(state, 'linXia', text, {
      say: '行，一起。', intent, emotion: [['期待', 1]]
    });
    assert.equal(decision.intent, intent, text + ' => ' + decision.intent);
    const recorded = recordReply(state, 'linXia', text, decision);
    assert.ok(recorded.ok, recorded.reason);
    assert.equal(agent.read(recorded.state, 'linXia').proposal.id, intent, text);
  }
});

test('模型擅自填玩家没提的活动时不生成确认', async () => {
  // 普通问句 + 擅自填的候选：守卫与规则层都拒绝。
  const library = npcConversation('zhouNing', 50, 'library');
  const nosy = await requestReply(library, 'zhouNing', '今天图书馆人多吗？', {
    say: '还好，靠窗有位子。', intent: 'selfStudy', emotion: [['安心', 1]]
  });
  assert.equal(nosy.intent, 'none');
  assert.equal(nosy.say, '还好，靠窗有位子。');
  const recorded = recordReply(library, 'zhouNing', '今天图书馆人多吗？', nosy);
  assert.ok(recorded.ok, recorded.reason);
  assert.equal(agent.read(recorded.state, 'zhouNing').proposal, null);

  // 游戏没这项活动时，模型改提的自习降级为普通台词，不立约。
  const swim = conversation(50, 'track');
  const substituted = await requestReply(swim, 'linXia', '现在一起去游泳馆游泳吧？', {
    say: '游泳去不了，要不一起自习？', intent: 'selfStudy', emotion: [['为难', 1]]
  });
  assert.equal(substituted.intent, 'none');
  assert.equal(substituted.say, '游泳去不了，要不一起自习？');
  const swimRecorded = recordReply(swim, 'linXia', '现在一起去游泳馆游泳吧？', substituted);
  assert.ok(swimRecorded.ok, swimRecorded.reason);
  assert.equal(agent.read(swimRecorded.state, 'linXia').proposal, null);

  // 玩家约健身房、模型偷换成跑步：只保留台词，不弹确认。
  const swapped = await requestReply(conversation(50, 'track'), 'linXia', '现在一起去健身房锻炼吧？', {
    say: '跑步也行，一起吧。', intent: 'exercise', emotion: [['开心', 1]]
  });
  assert.equal(swapped.intent, 'none');
});

test('中转只回纯文本答应时按本地点候选恢复确认', async () => {
  const state = conversation(50, 'track');
  const decision = await agent.request({
    state, npcId: 'linXia', text: '一起跑不跑两圈？', candidates: game.npcCandidates(state, 'linXia'),
    relay: '/test', fetchFn: plainThenBasis('这话听着就来劲，跑！', { say: '这话听着就来劲，跑！', intent: 'none' })
  });
  assert.equal(decision.intent, 'exercise');
  const recorded = recordReply(state, 'linXia', '一起跑不跑两圈？', decision);
  assert.ok(recorded.ok, recorded.reason);
  assert.equal(agent.read(recorded.state, 'linXia').proposal.id, 'exercise');

  // 拒绝式纯文本不恢复 intent。
  const declined = await agent.request({
    state, npcId: 'linXia', text: '一起跑不跑两圈？', candidates: game.npcCandidates(state, 'linXia'),
    relay: '/test', fetchFn: plainThenBasis('今天先不了，改天吧。', { say: '今天先不了，改天吧。', intent: 'none' })
  });
  assert.equal(declined.intent, 'none');

  // 异地邀约的纯文本答应不会恢复 intent，只指向正确地点。
  const wrongPlace = await agent.request({
    state: conversation(50, 'think'), npcId: 'linXia', text: '一起跑不跑两圈？',
    candidates: game.npcCandidates(conversation(50, 'think'), 'linXia'),
    relay: '/test', fetchFn: plainThenBasis('行啊，跑！', { say: '行啊，跑！', intent: 'none' })
  });
  assert.equal(wrongPlace.intent, 'none');
  assert.match(wrongPlace.say, /操场/);
});

test('纯文本恢复从严：反问、评价与婉拒不生成确认', async () => {
  const state = conversation(50, 'track');
  const text = '一起跑不跑两圈？';
  const cases = [
    '我腿有点疼，跑步还是免了吧。一起坐会儿？',
    '你想和我一起怎么跑？',
    '操场的跑道看起来挺好。',
    '跑两圈也太累了，我今天只想坐会儿。',
    '你先去吧。'
  ];
  for (const reply of cases) {
    const decision = await agent.request({
      state, npcId: 'linXia', text, candidates: game.npcCandidates(state, 'linXia'),
      relay: '/test', fetchFn: plainThenBasis(reply, { say: reply, intent: 'none' })
    });
    assert.equal(decision.intent, 'none', reply);
    assert.equal(decision.say, reply);
  }
  // JSON 漏填 intent 与显式 none 同权，答应台词仍可恢复。
  const missing = await agent.request({
    state, npcId: 'linXia', text: '一起跑不跑两圈？', candidates: game.npcCandidates(state, 'linXia'),
    relay: '/test', fetchFn: plainThenBasis('{"say":"行，跑两圈吧。"}', { say: '行，跑两圈吧。', intent: 'none' })
  });
  assert.equal(missing.intent, 'exercise');
});

test('多项邀约时按台词提及的活动恢复，不猜第一项', async () => {
  const state = conversation(50, 'track');
  const text = '现在一起去健身房锻炼，或者跑两圈？';
  const decision = await requestReply(state, 'linXia', text, {
    say: '行，跑两圈吧。', intent: 'none', emotion: [['期待', 1]]
  });
  assert.equal(decision.intent, 'exercise');
  // 台词没提任何一项时不猜。
  const vague = await requestReply(state, 'linXia', text, { say: '好啊。', intent: 'none' });
  assert.equal(vague.intent, 'none');
  // 整句短应答且可用候选唯一时仍恢复。
  const single = await requestReply(conversation(50, 'track'), 'linXia', '要不要一起跑两圈？', {
    say: '没问题！', intent: 'none'
  });
  assert.equal(single.intent, 'exercise');
});

test('多项邀约不会用唯一可用选项替代未选定或异地的活动', async () => {
  const state = conversation(50, 'think');
  for (const text of [
    '现在一起去健身房，或者就在思源楼一起补习吧？',
    '现在就在思源楼一起补习，或者一起去健身房吧？'
  ]) {
    const remote = await requestReply(state, 'linXia', text, { say: '行，去健身房，走！', intent: 'none' });
    assert.equal(remote.intent, 'none');
    assert.match(remote.say, /操场/);

    const ambiguous = await requestReply(state, 'linXia', text, { say: '没问题！', intent: 'none' });
    assert.equal(ambiguous.intent, 'none');
    assert.equal(ambiguous.say, '没问题！');

    const local = await requestReply(state, 'linXia', text, { say: '行，就在这儿补习吧。', intent: 'none' });
    assert.equal(local.intent, 'tutoring');
  }
});

test('在线守卫不误改普通聊天、疑问句和时间状语', async () => {
  const state = conversation(29, 'track');
  for (const [text, reply] of [
    ['你好，今天这儿挺清静。', { say: '嗯，今天人不多。', intent: 'none', emotion: [['安心', 1]] }],
    ['咋啦，想约我一起？', { say: '本来还想约你练练接棒。', intent: 'none' }],
    ['你平时喜欢看电影吗？', { say: '电影得挑部咱俩都想看的。', intent: 'none' }],
    ['我们一起上课的时候你坐哪儿？', { say: '我一般坐后排。', intent: 'none' }],
    ['我们可以一起去吃饭呀', { say: '我正想找个地方吃饭，你想吃什么？', intent: 'none' }],
    ['我们约好了一起自习的', { say: '嗯，是说过。', intent: 'none' }]
  ]) {
    const decision = await requestReply(state, 'linXia', text, reply);
    assert.equal(decision.say, reply.say, text);
    assert.deepEqual(decision.emotion, reply.emotion, text);
  }
});

test('玩家拒绝邀约时不改写模型的正常回应', async () => {
  const state = conversation(29, 'track');
  const decline = await requestReply(state, 'linXia', '我不想一起跑两圈，行吗？', {
    say: '行啊，不想跑就不跑，操场又不规定必须跑。', intent: 'none', emotion: [['释然', 1]]
  });
  assert.equal(decline.say, '行啊，不想跑就不跑，操场又不规定必须跑。');
  assert.deepEqual(decline.emotion, [['释然', 1]]);
  const vague = await requestReply(state, 'linXia', '有空一起跑两圈呀', {
    say: '好啊，有空的时候喊我。', intent: 'none', emotion: [['开心', 1]]
  });
  assert.equal(vague.say, '好啊，有空的时候喊我。');
  assert.deepEqual(vague.emotion, [['开心', 1]]);
});

test('在线回复在错误地点补上正确地点，不生成邀请', async () => {
  for (const value of [50, 80]) {
    const state = conversation(value, 'think');
    const decision = await requestReply(state, 'linXia', '现在一起去健身房锻炼吧？', {
      say: '健身房我倒是想去，不过这会儿我人在思源楼。', intent: 'none', emotion: [['不自在', 1]]
    });
    assert.equal(decision.intent, 'none');
    assert.match(decision.say, /操场/);
    assert.ok(decision.say.length <= 180);
  }
  // 没有“吧/？”的口语邀约同样要补地点；模型先答应时整句改成“这里去不了”。
  const noParticle = await requestReply(conversation(50, 'think'), 'linXia', '现在一起去健身房锻炼', {
    say: '行，我们过去吧。', intent: 'none', emotion: [['开心', 1]]
  });
  assert.match(noParticle.say, /操场/);
  assert.match(noParticle.say, /去不了/);
  assert.doesNotMatch(noParticle.say, /行，我们过去吧/);
  assert.equal(noParticle.emotion, '无明显波动');
  // 模型提了正确地点但仍答应现在过去时，同样整句改写。
  const mentionedAgree = await requestReply(conversation(50, 'think'), 'linXia', '现在一起去健身房锻炼吧？', {
    say: '健身房在操场，我们过去吧。', intent: 'none', emotion: [['开心', 2]]
  });
  assert.match(mentionedAgree.say, /去不了/);
  assert.doesNotMatch(mentionedAgree.say, /我们过去吧/);
  assert.equal(mentionedAgree.emotion, '无明显波动');
  const zhou = npcConversation('zhouNing', 50, 'think');
  const library = await requestReply(zhou, 'zhouNing', '我们现在一起去图书馆自习吧？', {
    say: '我现在在思源楼这边，过去有点绕。', intent: 'none', emotion: [['为难', 1]]
  });
  assert.match(library.say, /图书馆/);
  const libraryAgree = await requestReply(zhou, 'zhouNing', '我们现在一起去图书馆自习吧？', {
    say: '行，那我们过去吧。', intent: 'none', emotion: [['开心', 2]]
  });
  assert.match(libraryAgree.say, /图书馆/);
  assert.match(libraryAgree.say, /去不了/);
  assert.doesNotMatch(libraryAgree.say, /行，那我们过去吧/);
});

test('模型改提本地点的其他活动时同样不生成邀请', async () => {
  const zhou = npcConversation('zhouNing', 50, 'think');
  const countered = await requestReply(zhou, 'zhouNing', '我们现在一起去图书馆自习吧？', {
    say: '图书馆啊，可以。不过思源楼这边现在方便些，要不先补习？', intent: 'tutoring', emotion: [['好奇', 1], ['释然', 1]]
  });
  assert.equal(countered.intent, 'none');
  assert.match(countered.say, /图书馆/);
  assert.match(countered.say, /去不了/);
  const recorded = recordReply(zhou, 'zhouNing', '我们现在一起去图书馆自习吧？', countered);
  assert.ok(recorded.ok, recorded.reason);
  assert.equal(agent.read(recorded.state, 'zhouNing').proposal, null);
  // 之后玩家明确改约补习时，模型的选择才有效。
  const followUp = await requestReply(recorded.state, 'zhouNing', '那我们现在一起补习吧？', {
    say: '好，就在这儿补习。', intent: 'tutoring', emotion: [['期待', 1]]
  });
  assert.equal(followUp.intent, 'tutoring');
});

test('同一地点的在线邀请不改写，已有地点提示不重复', async () => {
  const track = conversation(50, 'track');
  const accepted = await requestReply(track, 'linXia', '我们现在一起跑步吧？', {
    say: '行啊，一起跑两圈。', intent: 'exercise', emotion: [['期待', 2]]
  });
  assert.equal(accepted.intent, 'exercise');
  assert.equal(accepted.say, '行啊，一起跑两圈。');

  const think = conversation(50, 'think');
  const mentioned = await requestReply(think, 'linXia', '现在一起去健身房锻炼吧？', {
    say: '健身房在操场，今天先不去了。', intent: 'none'
  });
  assert.equal(mentioned.say, '健身房在操场，今天先不去了。');

  const long = await requestReply(think, 'linXia', '现在一起去健身房锻炼吧？', { say: '啊'.repeat(170), intent: 'none' });
  assert.ok(long.say.length <= 180);
  assert.match(long.say, /操场/);
});

test('专属剧情邀请同样受低相识度和地点约束', async () => {
  const low = await requestReply(conversation(29, 'track'), 'linXia', '陪我练一会儿接力吧？', {
    say: '行，我带你跑。', intent: 'none', emotion: [['开心', 2]]
  });
  assert.match(low.say, /才刚认识/);
  const wrong = await requestReply(conversation(50, 'think'), 'linXia', '陪我练一会儿接力吧？', {
    say: '接力我倒是想练。', intent: 'none'
  });
  assert.match(wrong.say, /操场/);
});

test('邀请门槛按发起时的相识度判断，同一句情绪结算不撤回邀请', () => {
  const state = conversation(30, 'track');
  const result = game.recordNpcDialogue(state, {
    npcId: 'linXia', kind: 'chat', place: 'track', conversationId: state.npcConversation.id,
    text: '我们现在一起跑步吧', say: '行，陪你跑两圈。', intent: 'exercise', source: 'online', emotion: [['烦躁', 3]]
  }, { npcCastVersion: 2, npcEmotionVersion: 1 });
  assert.ok(result.ok, result.reason);
  assert.equal(familiarity(result.state), 27);
  assert.equal(agent.read(result.state, 'linXia').proposal.id, 'exercise');
  const accepted = game.resolveNpcProposal(result.state, { npcId: 'linXia', answer: 'accept' }, {
    proposalRevision: agent.read(result.state, 'linXia').proposal.createdRevision,
    npcCastVersion: 2, npcSupportVersion: 1, characterVersion: 2
  });
  assert.ok(accepted.ok, accepted.reason);
});

test('邀请提示写进模型上下文：不足30婉拒，名单外只说地点', () => {
  const low = conversation(29);
  const lowPrompt = agent.messages(low, '我们一起去跑步吧', game.npcCandidates(low, 'linXia'), null, 'linXia').map(row => row.content).join('\n');
  assert.match(lowPrompt, /正式邀请候选：无，请使用 none/);
  assert.match(lowPrompt, /相识度不足30时婉拒/);

  const ready = conversation(50, 'think');
  const rows = agent.messages(ready, '我们一起去跑步吧', game.npcCandidates(ready, 'linXia'), null, 'linXia').map(row => row.content).join('\n');
  assert.match(rows, /正式邀请候选：.*study/);
  assert.doesNotMatch(rows, /正式邀请候选：.*exercise/);
  assert.match(rows, /名单外的活动不填 intent，只说明该去哪个地点/);
  assert.match(rows, /本轮活动只在思源楼进行/);
});
