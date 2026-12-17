'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('./game.js');
const cast = game.npcCast;
const emotionCases = require('./qa/yu-zhiwei-emotion-cases.json');

function known(state) { return cast.get(state, 'yuZhiwei'); }

function settlePending(state) {
  while (state.phase === 'eventPending' && state.pendingEvent?.id !== 'yuZhiweiConfession') {
    const event = game.EVENTS[state.pendingEvent.id];
    const choice = event.choices[0];
    const result = game.submitEventChoice(state, choice.id);
    assert.ok(result.ok, result.reason);
    state = result.state;
  }
  return state;
}

const COMPANION = { npcCastVersion: 1, companionId: 'yuZhiwei', characterVersion: 2, npcSupportVersion: 1, relationshipVersion: 1 };

function companionState(seed) {
  const funded = game.chooseBudget(game.createGame({ seed }), { ...game.DEFAULT_BUDGET, clothing: 'minimal', food: 'minimal' });
  assert.ok(funded.ok, funded.reason);
  let state = game.executeAction(funded.state, 'aquariumVolunteer').state;
  state = settlePending(state);
  for (let term = 1; term <= 3; term++) {
    for (const id of ['walk', 'walk', 'walk', 'selfStudy']) {
      const result = game.executeAction(state, id, COMPANION);
      assert.ok(result.ok, result.reason);
      state = settlePending(result.state);
      if (state.pendingEvent?.id === 'yuZhiweiConfession') return state;
    }
    if (term < 3) {
      state = settlePending(game.endTerm(state).state);
      state = settlePending(game.continueGame(state).state);
    }
  }
  return state;
}

function confessionState(seed) {
  let state = companionState(seed);
  if (state.pendingEvent?.id === 'yuZhiweiConfession') return state;
  state = settlePending(game.endTerm(state).state);
  state = settlePending(game.continueGame(state).state);
  for (const id of ['walk', 'walk', 'walk', 'selfStudy']) {
    const result = game.executeAction(state, id, COMPANION);
    assert.ok(result.ok, result.reason);
    state = result.state;
    if (state.pendingEvent?.id === 'yuZhiweiConfession') return state;
    state = settlePending(state);
  }
  assert.fail('未触发余知微告白');
}

test('海洋馆志愿首访在南门触发初见，并建立余知微关系', () => {
  let state = game.createGame({ seed: 'yu-meet' });
  assert.equal(known(state), null);
  assert.equal(game.npcContact(state, 'yuZhiwei', 'gate'), null);
  assert.equal(game.ACTIONS.aquariumVolunteer.title, '志愿活动');
  assert.equal(game.ACTIONS.aquariumVolunteer.firstTitle, '海洋馆志愿');
  assert.equal(game.ACTIONS.aquariumVolunteer.repeatTitle, '常规志愿');
  assert.equal(game.EVENTS.aquariumVolunteerMeet.choices.length, 1);
  assert.equal(game.EVENTS.aquariumVolunteerMeet.choices[0].id, 'join');
  assert.match(game.npcCast.profile('yuZhiwei').firstChat, /第一次来海洋馆/);
  const persona = game.npcCast.profile('yuZhiwei').persona;
  assert.match(persona.personality.join('\n'), /腹有诗书气自华/);
  assert.match(persona.personality.join('\n'), /不要解析成翻页/);
  assert.match(persona.relationshipGuidance['初识'], /像普通同届同学/);
  assert.match(persona.relationshipGuidance['熟络'], /俏皮/);
  assert.match(persona.relationshipGuidance['相知'], /俏皮/);
  assert.ok(emotionCases.length >= 8);
  assert.ok(emotionCases.every(item => item.id && item.expected && Array.isArray(item.expected.main)));
  assert.ok(persona.memories.length >= 9);
  assert.match(persona.delegationHabit, /你想怎么安排/);
  assert.ok(persona.memories.some(memory => memory.private && /秋游/.test(memory.private.opening)));  assert.match(cast.dialogue(state, 'yuZhiwei', 'likes'), /小说|练硬笔/);
  assert.match(cast.profile('yuZhiwei').greetings['熟络'], /来啦/);
  assert.equal(cast.activityLabel('yuZhiwei', 'clubWork'), '一起忙志愿活动');
  assert.ok(cast.profile('yuZhiwei').activities.includes('study'));
  assert.ok(cast.profile('yuZhiwei').contactPlaces.includes('think'));
  assert.equal(cast.activityLabel('yuZhiwei', 'applyClub'), '一起逛社团招新');
  assert.match(cast.activityReply('yuZhiwei', 'projectWork'), /表达和分工/);

  const action = game.executeAction(state, 'aquariumVolunteer');
  assert.ok(action.ok, action.reason);
  assert.equal(action.entry.title, '海洋馆志愿');
  state = action.state;
  assert.equal(state.pendingEvent?.id, 'aquariumVolunteerMeet');

  const submitted = game.submitEventChoice(state, 'join');
  assert.ok(submitted.ok, submitted.reason);
  state = submitted.state;
  const person = known(state);
  assert.ok(person);
  assert.equal(person.familiarity, 14);
  assert.deepEqual(person.memories, ['metAtAquarium']);
  assert.equal(game.npcContact(state, 'yuZhiwei', 'gate'), 'chat');
  assert.equal(game.npcContact(state, 'yuZhiwei', 'library'), 'chat');
  assert.equal(game.npcContact(state, 'yuZhiwei', 'think'), 'chat');
  assert.equal(game.npcContact(state, 'yuZhiwei', 'auditorium'), 'chat');
  assert.equal(game.npcContact(state, 'yuZhiwei', 'yifu'), 'chat');
  assert.equal(game.npcContact(state, 'yuZhiwei', 'track'), null);
  const prompt = game.characterAgent.messages(state, '嗯嗯嗯', [], null, 'yuZhiwei').map(row => row.content).join('\n');
  assert.match(prompt, /不要把小回应解释成比喻/);
  assert.match(prompt, /日常说话自然、具体、直接/);
  const briefPrompt = game.characterAgent.messages(state, '你平时有什么爱好？', [], null, 'yuZhiwei').map(row => row.content).join('\n');
  assert.match(briefPrompt, /偏爱人物关系写得细/);
  assert.doesNotMatch(briefPrompt, /人物表/);
  state.relationships.people.yuZhiwei.familiarity = 70;
  const familiarPrompt = game.characterAgent.messages(state, '今天有点累', [], null, 'yuZhiwei').map(row => row.content).join('\n');
  assert.match(familiarPrompt, /熟络阶段/);
  assert.match(familiarPrompt, /明显更轻快、更阳光/);
  assert.equal(cast.dialogue(state, 'yuZhiwei'), '来啦，今天怎么样？先坐会儿再说。');
  const hobbyPrompt = game.characterAgent.messages(state, '你平时看什么小说？', [], null, 'yuZhiwei').map(row => row.content).join('\n');
  assert.match(hobbyPrompt, /余知微自己的往事/);
  assert.doesNotMatch(hobbyPrompt, /林夏自己的往事/);
  assert.match(hobbyPrompt, /人物表/);
  const academicPrompt = game.characterAgent.messages(state, '你专业课学什么？', [], null, 'yuZhiwei').map(row => row.content).join('\n');
  assert.match(academicPrompt, /采访写作/);
  const friendPrompt = game.characterAgent.messages(state, '沈妍是谁？', [], null, 'yuZhiwei').map(row => row.content).join('\n');
  assert.match(friendPrompt, /沈妍/);
  assert.doesNotMatch(friendPrompt, /林夏自己的往事/);
  const delegationPrompt = game.characterAgent.messages(state, '你替我替她答应吧', [], null, 'yuZhiwei').map(row => row.content).join('\n');
  assert.match(delegationPrompt, /你想怎么安排/);
  const privatePrompt = game.characterAgent.messages(state, '你以前弄丢过报名表吗？', [], null, 'yuZhiwei').map(row => row.content).join('\n');
  assert.match(privatePrompt, /余知微自己的往事/);
  assert.match(privatePrompt, /具体经过/);
  state.relationships.people.yuZhiwei.familiarity = 100;
  const closePrompt = game.characterAgent.messages(state, '今天有点累', [], null, 'yuZhiwei').map(row => row.content).join('\n');
  assert.match(closePrompt, /亲近阶段/);
  assert.match(closePrompt, /语气亲近、明亮/);
  const privateClosePrompt = game.characterAgent.messages(state, '你以前弄丢过报名表吗？', [], null, 'yuZhiwei').map(row => row.content).join('\n');
  assert.match(privateClosePrompt, /高一秋游前/);
  assert.match(privateClosePrompt, /余知微自己的往事/);
  assert.doesNotMatch(privateClosePrompt, /林夏自己的往事/);
  const withoutContext = game.characterAgent.messages(state, '后来呢？', [], null, 'yuZhiwei').map(row => row.content).join('\n');
  assert.doesNotMatch(withoutContext, /后来那个同学没有去成秋游/);
  const withHistory = { ...state, history: [...state.history, { revision: state.revision + 1, dialogue: { npcId: 'yuZhiwei', kind: 'chat', text: '你以前弄丢过报名表吗？', say: '高一秋游前，我负责收全班报名表。' } }] };
  const followPrompt = game.characterAgent.messages(withHistory, '后来呢？', [], null, 'yuZhiwei').map(row => row.content).join('\n');
  assert.match(followPrompt, /后来那个同学没有去成秋游/);
});

test('余知微的初见只触发一次，之后按普通 NPC 接触', () => {
  let state = game.createGame({ seed: 'yu-meet-once' });
  state = game.executeAction(state, 'aquariumVolunteer').state;
  state = game.submitEventChoice(state, 'join').state;
  const repeat = game.executeAction(state, 'aquariumVolunteer');
  assert.ok(repeat.ok, repeat.reason);
  assert.equal(repeat.entry.title, '常规志愿');
  state = repeat.state;
  assert.equal(state.eventHistory.filter(entry => entry.event === 'aquariumVolunteerMeet').length, 1);
  assert.deepEqual(known(state).memories, ['metAtAquarium']);
  assert.equal(game.npcContact(state, 'yuZhiwei', 'gate'), 'chat');
});

test('余知微的海洋馆换班剧情需要活动中心、共同经历和相识度，结算后可重放', () => {
  let state = game.createGame({ seed: 'yu-story' });
  state = game.executeAction(state, 'aquariumVolunteer').state;
  state = game.submitEventChoice(state, 'join').state;
  state = settlePending(game.executeAction(state, 'walk', COMPANION).state);
  state = settlePending(game.executeAction(state, 'walk', COMPANION).state);
  assert.equal(known(state).familiarity, 38);
  assert.equal(game.npcStoryAvailability(state, 'yuZhiwei', { place: 'gate' }).ok, false);
  assert.equal(game.npcStoryAvailability(state, 'yuZhiwei', { place: 'activity' }).ok, true);
  const plan = game.characterAgent.invitePlan(state, 'yuZhiwei', '现在一起去活动中心把换班名单理一遍吧。');
  assert.equal(plan.inviting, true);
  assert.equal(plan.invited.includes('volunteerHandover'), true);
  const result = game.runNpcStory(state, { npcId: 'yuZhiwei', choice: 'prepare' }, { commandId: 'yu-story-1', npcSupportVersion: 1 });
  assert.ok(result.ok, result.reason);
  assert.match(result.entry.title, /海洋馆志愿的临时换班/);
  assert.equal(known(result.state).story.id, 'volunteerHandover');
  assert.equal(known(result.state).memories.includes('story_volunteerHandover'), true);
  assert.equal(game.npcStoryAvailability(result.state, 'yuZhiwei', { place: 'activity' }).ok, false);
  assert.equal(game.validateState(result.state).ok, true);
});

test('相识度足够时玩家可以表白，关系进入交往且可通过整局重放校验', () => {
  let state = companionState('yu-confess');
  assert.ok(known(state).familiarity >= 80);
  assert.equal(game.validateState(state).ok, true);
  const check = game.npcRomanceAvailability(state, 'yuZhiwei');
  assert.equal(check.ok, true);
  const result = game.confessNpc(state, { npcId: 'yuZhiwei', line: '我想和你一起把以后的志愿活动都安排好。' }, { commandId: 'yu-confess-1' });
  assert.ok(result.ok, result.reason);
  state = result.state;
  assert.equal(known(state).romance.status, 'dating');
  assert.equal(known(state).romance.initiator, 'player');
  assert.equal(known(state).memories.includes('romance_yuZhiwei'), true);
  assert.equal(game.npcRomanceAvailability(state, 'yuZhiwei').ok, false);
  assert.equal(game.validateState(state).ok, true);
  const datingPrompt = game.characterAgent.messages(state, '今天怎么样？', [], null, 'yuZhiwei').map(row => row.content).join('\n');
  assert.match(datingPrompt, /你们已经在交往/);
  assert.match(datingPrompt, /想一起吃饭/);
  assert.equal(cast.dialogue(state, 'yuZhiwei'), '你来啦。今天忙完没有？我正好想和你说会儿话。');
  const timed = { ...state, time: 12, pendingEvent: null };
  const dated = game.executeAction(timed, 'rest');
  assert.ok(dated.ok, dated.reason);
  assert.equal(dated.state.pendingEvent?.id, 'yuZhiweiDate');
  const dateResult = game.submitEventChoice(dated.state, 'walk');
  assert.ok(dateResult.ok, dateResult.reason);
  assert.equal(dateResult.state.eventHistory.some(entry => entry.event === 'yuZhiweiDate'), true);
});

test('满相识度由余知微主动告白，接受后进入交往且可通过整局重放校验', () => {
  let state = confessionState('yu-confession-event');
  assert.equal(known(state).familiarity, 100);
  assert.equal(state.pendingEvent?.id, 'yuZhiweiConfession');
  assert.equal(game.validateState(state).ok, true);
  const result = game.submitEventChoice(state, 'accept');
  assert.ok(result.ok, result.reason);
  state = result.state;
  assert.equal(known(state).romance.status, 'dating');
  assert.equal(known(state).romance.initiator, 'npc');
  assert.equal(game.validateState(state).ok, true);
});

test('拒绝余知微告白会降低相识度，之后仍可重新触发', () => {
  let state = confessionState('yu-decline');
  const familiarity = known(state).familiarity;
  let result = game.submitEventChoice(state, 'decline');
  assert.ok(result.ok, result.reason);
  state = result.state;
  assert.equal(known(state).familiarity, familiarity - 20);
  assert.equal(known(state).romance, undefined);
  assert.equal(known(state).memories.includes('yuZhiweiDeclined'), true);
  assert.equal(game.validateState(state).ok, true);
  for (let term = 0; term < 2 && state.pendingEvent?.id !== 'yuZhiweiConfession'; term++) {
    state = settlePending(game.endTerm(state).state);
    state = settlePending(game.continueGame(state).state);
    for (const id of ['walk', 'walk', 'walk', 'selfStudy']) {
      result = game.executeAction(state, id, COMPANION);
      assert.ok(result.ok, result.reason);
      state = result.state;
      if (state.pendingEvent?.id === 'yuZhiweiConfession') break;
      state = settlePending(state);
    }
  }
  assert.equal(state.pendingEvent?.id, 'yuZhiweiConfession');
  assert.equal(game.validateState(state).ok, true);
});

test('余知微复用兴趣练习时显示专属文案，并保留器材前置', () => {
  let state = game.createGame({ seed: 'yu-hobby' });
  state = game.executeAction(state, 'aquariumVolunteer').state;
  state = game.submitEventChoice(state, 'join').state;
  state = cast.set(state, 'yuZhiwei', { ...known(state), familiarity: 50 });
  const withGear = { ...state, growth: { version: 1, purchased: { hobbyGear: { term: 1, revision: 1 } } } };
  const check = game.npcAvailability(withGear, 'yuZhiwei', 'hobbyPractice', undefined, { place: 'activity' });
  assert.ok(check.ok, check.reason);
  assert.equal(cast.activityLabel('yuZhiwei', 'hobbyPractice'), '一起练字');
  assert.match(cast.activityReply('yuZhiwei', 'hobbyPractice'), /字帖/);
  assert.equal(game.npcAvailability({ ...state, growth: { version: 1, purchased: {} } }, 'yuZhiwei', 'hobbyPractice', undefined, { place: 'activity' }).ok, false);
});
