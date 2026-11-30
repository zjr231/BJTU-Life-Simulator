'use strict';

// 第二步：模型可以主动请求检索旧事；检索只使用当前 NPC 的历史，中间结果不写聊天记录。
const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('./game.js');
const agent = game.characterAgent;
const cast = game.npcCast;

const NPC = 'linXia', PLACE = 'track';
const isSelector = rows => rows[0].content.startsWith('为中文NPC检索');
const isLookupFollowup = rows => rows.some(row => row.content.includes('这是本次检索结果'));

function emptyState() {
  let state = cast.meet(game.createGame({ seed: 'semantic-empty' }), NPC);
  state = cast.set(state, NPC, { ...cast.get(state, NPC), familiarity: 50 });
  return game.beginNpcConversation(state, { npcId: NPC, place: PLACE }, { npcCastVersion: 2 }).state;
}

function buildState() {
  let state = cast.meet(game.createGame({ seed: 'semantic-recall' }), NPC);
  state = cast.set(state, NPC, { ...cast.get(state, NPC), familiarity: 50 });
  state = game.beginNpcConversation(state, { npcId: NPC, place: PLACE }, { npcCastVersion: 2 }).state;
  const firstRound = state.npcConversation.id;
  function chat(text, say) {
    const result = game.recordNpcDialogue(state, {
      npcId: NPC, kind: 'chat', place: PLACE, conversationId: state.npcConversation.id,
      text, say, intent: 'none', source: 'online', emotion: '无明显波动'
    }, { npcCastVersion: 2, npcEmotionVersion: 1 });
    assert.ok(result.ok, result.reason);
    state = result.state;
  }
  chat('我明天给你带《活着》。', '好，我等你。');
  const promiseRevision = state.history.at(-1).revision;
  chat('算了，书不用带了。', '行，知道了。');
  state = game.endNpcConversation(state, { conversationId: firstRound, choice: 'leave' }, { npcCastVersion: 2 }).state;
  const begun = game.beginNpcConversation(state, { npcId: NPC, place: PLACE }, { npcCastVersion: 2 });
  return { state: begun.state, promiseRevision };
}

const LOOKUP = {
  kind: 'memory_lookup', subject: '玩家', topic: 'agreement',
  query: '玩家上次答应带的物品，后来是否取消', verbatim: false
};

function request(state, text, fetchFn) {
  return agent.request({
    state, npcId: NPC, text, candidates: game.npcCandidates(state, NPC),
    relay: '/test', fetchFn
  });
}

test('模型请求检索后，游戏带证据发第二次请求并只返回最终台词', async () => {
  const { state } = buildState();
  const calls = [];
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    calls.push(rows);
    if (isSelector(rows)) throw new Error('已有直接依据时不应再挑原话');
    const reply = isLookupFollowup(rows)
      ? JSON.stringify({ say: '你答应过带《活着》，后来又说不用带了。', intent: 'none', emotion: '无明显波动' })
      : JSON.stringify(LOOKUP);
    return { ok: true, json: async () => ({ reply }) };
  };
  const decision = await request(state, '上回我说要带给你的那个，后来还算数不', fetchFn);
  assert.equal(calls.length, 2);
  assert.equal(decision.say, '你答应过带《活着》，后来又说不用带了。');
  assert.equal(decision.intent, 'none');
  assert.equal(decision.source, 'online');
  // 第一次请求没有旧证据；第二次带入承诺与取消两条原话。
  const first = calls[0].map(row => row.content).join('\n');
  const second = calls[1].map(row => row.content).join('\n');
  const instructions = calls[0].filter(row => row.role === 'system').map(row => row.content).join('\n');
  assert.match(instructions, /【首轮判断】/);
  assert.match(instructions, /那个现在还去不.*那份现在还发不/);
  assert.match(instructions, /我刚拿到那张新车票.*直接回答/);
  assert.match(instructions, /对象不明时保留不确定性/);
  // 第一次检索后的判断阶段仍开放续查（提示允许针对缺口再查一次）；关闭检索只在额度用尽后的最终阶段。
  assert.match(second, /这是本次检索结果/);
  assert.match(second, /可再输出一次 memory_lookup/);
  assert.ok(calls.every(rows => rows.length <= 14 && rows.every(row => row.content.length <= 600)));
  assert.doesNotMatch(first, /我明天给你带《活着》/);
  assert.match(second, /我明天给你带《活着》/);
  assert.match(second, /算了，书不用带了/);
  assert.match(second, /不要再输出 memory_lookup|可再输出一次 memory_lookup/);
  // 检索请求本身不能成为台词。
  assert.doesNotMatch(decision.say, /memory_lookup|检索/);
});

test('明确要求逐字复述时使用游戏保存的原文', async () => {
  const { state, promiseRevision } = buildState();
  const calls = [];
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    calls.push(rows);
    if (isSelector(rows)) {
      const id = promiseRevision + 'p';
      return { ok: true, json: async () => ({ reply: JSON.stringify({ use: [id], quote: id, term: '带《活着》' }) }) };
    }
    const reply = isLookupFollowup(rows)
      ? JSON.stringify({ say: '具体的原话我记不清了。', intent: 'none', emotion: '无明显波动' })
      : JSON.stringify({ ...LOOKUP, verbatim: true, query: '玩家最早答应带什么' });
    return { ok: true, json: async () => ({ reply }) };
  };
  const decision = await request(state, '我最早怎么说的？', fetchFn);
  assert.equal(decision.say, '你当时说：“我明天给你带《活着》。”');
  assert.ok(calls.some(rows => isLookupFollowup(rows) && rows.map(row => row.content).join('\n').includes('我明天给你带《活着》')));
});

test('没有证据时如实说记不清，不编造来源', async () => {
  const state = emptyState();
  const calls = [];
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    calls.push(rows);
    const reply = isLookupFollowup(rows)
      ? JSON.stringify({ say: '这件事我记不清了。', intent: 'none', emotion: '无明显波动' })
      : JSON.stringify({ ...LOOKUP, query: '玩家答应过的一张不存在的唱片' });
    return { ok: true, json: async () => ({ reply }) };
  };
  const decision = await request(state, '那张唱片后来呢？', fetchFn);
  assert.equal(decision.say, '这件事我记不清了。');
  assert.match(calls.find(rows => isLookupFollowup(rows)).map(row => row.content).join('\n'), /本次检索没有找到可引用的记录/);
});

test('第二次请求如果再要求检索就不会显示为台词', async () => {
  const { state } = buildState();
  let calls = 0;
  const fetchFn = async () => {
    calls++;
    return { ok: true, json: async () => ({ reply: JSON.stringify(LOOKUP) }) };
  };
  const decision = await request(state, '上回那件事呢？', fetchFn);
  assert.equal(decision.source, 'unavailable');
  assert.equal(decision.say, '');
  // 1 次初始 + 1 次检索后的判断阶段仍开放续查；重复查询后按无效响应重试 3 次。
  assert.equal(calls, 5);
});

test('第一次检索后有新缺口可续查，到上限才关闭检索', async () => {
  const { state } = buildState();
  const chats = [];
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) return { ok: true, json: async () => ({ reply: '{"use":[]}' }) };
    const finalStage = rows.some(row => row.content.includes('检索机会已用完'));
    chats.push(rows);
    if (finalStage) return { ok: true, json: async () => ({ reply: JSON.stringify({ say: '改到下周三下午三点，原来的周二不用去了。', intent: 'none' }) }) };
    const query = chats.length === 2 ? '玩家上次答应带的物品，后来是否取消' : '带书约定后来有没有改期或取消';
    return { ok: true, json: async () => ({ reply: JSON.stringify({ kind: 'memory_lookup', subject: '玩家', topic: 'agreement', query, verbatim: false }) }) };
  };
  const decision = await request(state, '那本说好要带的书还算数不？', fetchFn);
  assert.equal(decision.say, '改到下周三下午三点，原来的周二不用去了。');
  assert.equal(chats.length, 3, '初始请求 + 第一次检索后判断 + 第二次检索后最终回答');
  const finalJoined = chats[2].map(row => row.content).join('\n');
  assert.match(finalJoined, /检索机会已用完/);
  assert.doesNotMatch(finalJoined, /【首轮判断】/);
  // 最终请求同时可见原约与更正。
  assert.match(finalJoined, /我明天给你带《活着》/);
  assert.match(finalJoined, /算了，书不用带了/);
  const middleJoined = chats[1].map(row => row.content).join('\n');
  assert.doesNotMatch(middleJoined, /检索机会已用完/);
});

test('重复查询不再执行检索，按无效响应收尾', async () => {
  const { state } = buildState();
  const bodies = new Set();
  let calls = 0;
  const fetchFn = async (_, { body }) => {
    calls++;
    bodies.add(body);
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) return { ok: true, json: async () => ({ reply: '{"use":[]}' }) };
    if (isLookupFollowup(rows)) {
      const query = bodies.size === 2 ? '那份材料后来改到什么时候交' : '那份 材料后来改到什么时候交？';
      return { ok: true, json: async () => ({ reply: JSON.stringify({ kind: 'memory_lookup', subject: '玩家', topic: 'agreement', query, verbatim: false }) }) };
    }
    return { ok: true, json: async () => ({ reply: JSON.stringify({ kind: 'memory_lookup', subject: '玩家', topic: 'agreement', query: '那份材料后来改到什么时候交', verbatim: false }) }) };
  };
  const decision = await request(state, '那份材料后来还要交吗？', fetchFn);
  assert.equal(decision.source, 'unavailable');
  assert.equal(decision.say, '');
  // 重复查询按同一查询重建最终请求（带关闭提示、不计新额度）；模型仍要求检索时按无效响应重试。
  assert.equal(bodies.size, 3);
  assert.equal(calls, 5);
});

test('查询去重忽略空格和问号，保留对象名称中的字母 s', async () => {
  const { state, promiseRevision } = buildState();
  for (const [query, expectedSelectors] of [['ssid那条 消息？', 0], ['sid 那条消息', 1]]) {
    let selectors = 0;
    const stages = [];
    const decision = await request(state, '那条消息最初是啥？', async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isSelector(rows)) {
        selectors++;
        return { ok: true, json: async () => ({ reply: JSON.stringify({ quote: promiseRevision + 'p' }) }) };
      }
      const final = rows.some(row => row.content.includes('检索机会已用完'));
      stages.push(final);
      const reply = final ? { say: '那次你答应带书。', intent: 'none' }
        : isLookupFollowup(rows) ? { ...LOOKUP, query, verbatim: true }
          : { ...LOOKUP, query: 'ssid 那条消息' };
      return { ok: true, json: async () => ({ reply: JSON.stringify(reply) }) };
    });
    assert.deepEqual(stages, [false, false, true], query);
    assert.equal(selectors, expectedSelectors, query);
    assert.equal(decision.source, 'online', query);
  }
});

test('首轮只找到原约时，游戏兜底补查后续记录', async () => {
  const { state } = buildState();
  const calls = [];
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    calls.push(rows);
    if (isSelector(rows)) return { ok: true, json: async () => ({ reply: '{"use":[]}' }) };
    const reply = isLookupFollowup(rows)
      ? JSON.stringify({ say: '不用，你后来改说不用带了。', intent: 'none' })
      : JSON.stringify({ say: '带吧。', intent: 'none' });
    return { ok: true, json: async () => ({ reply }) };
  };
  const decision = await request(state, '那张说好要带的书还算数不？', fetchFn);
  assert.equal(decision.say, '不用，你后来改说不用带了。');
  assert.equal(calls.length, 2, '模型首轮未检索时，游戏按不足的预取证据兜底补查一次');
  const evidence = calls[1].map(row => row.content).join('\n');
  assert.match(evidence, /我明天给你带《活着》/);
  assert.match(evidence, /算了，书不用带了/);
});

test('当前话题不触发旧事检索', async () => {
  const { state } = buildState();
  for (const text of ['我刚买了那本书，你想看看吗？', '我现在还带着那本新书，你想看看吗？',
    '我刚买了那本书，现在还要带去教室么？', '我现在手里拿着那本新书，你还要看看吗？']) {
    const calls = [];
    const decision = await request(state, text, async (_, { body }) => {
      calls.push(JSON.parse(body).messages);
      return { ok: true, json: async () => ({ reply: JSON.stringify({ say: '想看，带来看看呗。', intent: 'none' }) }) };
    });
    assert.equal(calls.length, 1, text);
    assert.ok(!calls[0].some(row => /带《活着》/.test(row.content)), text);
    assert.equal(decision.say, '想看，带来看看呗。');
  }
});

test('询问旧约定现在是否还要履行时带入取消记录', async () => {
  const { state } = buildState();
  for (const text of ['那本现在还带不？', '那本现在还用带吗？', '那本现在还要不要带',
    '现在那本我还得过去带么']) {
    const calls = [];
    const decision = await request(state, text, async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      calls.push(rows);
      const say = isLookupFollowup(rows) ? '不用，你后来取消了。' : '带来吧。';
      return { ok: true, json: async () => ({ reply: JSON.stringify({ say, intent: 'none' }) }) };
    });
    assert.equal(calls.length, 2, text);
    assert.ok(isLookupFollowup(calls[1]), text);
    const evidence = calls[1].map(row => row.content).join('\n');
    assert.match(evidence, /我明天给你带《活着》/);
    assert.match(evidence, /算了，书不用带了/);
    assert.equal(decision.say, '不用，你后来取消了。');
  }
});

test('相近记录会标注证据并让角色按记不清回答', async () => {
  const { state } = buildState();
  const followups = [];
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) return { ok: true, json: async () => ({ reply: '{"use":[]}' }) };
    if (isLookupFollowup(rows)) {
      followups.push(rows);
      return { ok: true, json: async () => ({ reply: JSON.stringify({ say: '唱片的事我记不清了。', intent: 'none' }) }) };
    }
    return { ok: true, json: async () => ({ reply: JSON.stringify({ ...LOOKUP, query: '玩家之前答应给你的唱片' }) }) };
  };
  const decision = await request(state, '我之前答应给你的唱片还带不？', fetchFn);
  assert.equal(decision.say, '唱片的事我记不清了。');
  assert.equal(followups.length, 1);
  const joined = followups[0].map(row => row.content).join('\n');
  assert.match(joined, /相近但不是同一件事/);
  assert.match(joined, /我明天给你带《活着》/);
});

test('模型自行标注 verbatim 不覆盖回答，道别台词优先保留', async () => {
  const { state } = buildState();
  const followups = [];
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) return { ok: true, json: async () => ({ reply: '{"use":[]}' }) };
    if (isLookupFollowup(rows)) {
      followups.push(rows);
      return { ok: true, json: async () => ({ reply: JSON.stringify({ say: '不用啦，你后来取消了。', intent: 'none' }) }) };
    }
    return { ok: true, json: async () => ({ reply: JSON.stringify({ ...LOOKUP, verbatim: true, query: '那本书' }) }) };
  };
  const normal = await request(state, '那本我还带不？', fetchFn);
  assert.equal(normal.say, '不用啦，你后来取消了。');

  const farewellFollowups = [];
  const farewellFetch = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) return { ok: true, json: async () => ({ reply: '{"use":[]}' }) };
    if (isLookupFollowup(rows)) {
      farewellFollowups.push(rows);
      return { ok: true, json: async () => ({ reply: JSON.stringify({ say: '先这样，我去跑步了。', intent: 'none', farewell: 'suggest' }) }) };
    }
    return { ok: true, json: async () => ({ reply: JSON.stringify({ ...LOOKUP, verbatim: true, query: '那本书' }) }) };
  };
  const farewell = await request(state, '那本我还带不？', farewellFetch);
  assert.equal(farewell.say, '先这样，我去跑步了。');
  assert.equal(farewell.farewell, 'suggest');
  assert.equal(farewell.intent, 'none');
});

test('兜底检索失败时不放行首轮旧答案', async () => {
  const { state } = buildState();
  let calls = 0;
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    calls++;
    if (rows.some(row => row.content.includes('这是本次检索结果'))) return { ok: false };
    return { ok: true, json: async () => ({ reply: JSON.stringify({ say: '按原计划周二两点交。', intent: 'none' }) }) };
  };
  const decision = await request(state, '那张说好要带的书还算数不？', fetchFn);
  assert.equal(decision.source, 'unavailable');
  assert.equal(decision.say, '');
  assert.ok(calls >= 2, '应尝试过兜底检索');
});

test('检索期间取消不会留下台词或半轮记录', async () => {
  const state = emptyState();
  const controller = new AbortController();
  let calls = 0;
  const fetchFn = async (_, { signal }) => {
    calls++;
    if (calls === 1) return { ok: true, json: async () => ({ reply: JSON.stringify(LOOKUP) }) };
    controller.abort();
    if (signal.aborted) throw Error('abort');
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('abort')), { once: true }));
  };
  const decision = await agent.request({
    state, npcId: NPC, text: '那张唱片后来呢？', candidates: game.npcCandidates(state, NPC),
    relay: '/test', fetchFn, signal: controller.signal
  });
  assert.equal(decision.source, 'unavailable');
  assert.equal(decision.say, '');
  assert.equal(calls, 2);
  assert.equal(state.history.length, 1, '只有开场命令，没有写入检索或台词');
});

test('检索只在当前 NPC 的历史内进行，不串用其他人的记忆', async () => {
  let state = cast.meet(cast.meet(game.createGame({ seed: 'semantic-scope' }), 'zhouNing'), 'linXia');
  state = cast.set(state, 'zhouNing', { ...cast.get(state, 'zhouNing'), familiarity: 50 });
  state = game.beginNpcConversation(state, { npcId: 'zhouNing', place: 'library' }, { npcCastVersion: 2 }).state;
  const first = state.npcConversation.id;
  state = game.recordNpcDialogue(state, {
    npcId: 'zhouNing', kind: 'chat', place: 'library', conversationId: first,
    text: '我答应带一张唱片给林夏。', say: '知道了。', intent: 'none', source: 'online', emotion: '无明显波动'
  }, { npcCastVersion: 2, npcEmotionVersion: 1 }).state;
  state = game.endNpcConversation(state, { conversationId: first, choice: 'leave' }, { npcCastVersion: 2 }).state;
  state = game.beginNpcConversation(state, { npcId: 'linXia', place: 'track' }, { npcCastVersion: 2 }).state;
  const followups = [];
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) return { ok: true, json: async () => ({ reply: '{"use":[]}' }) };
    if (isLookupFollowup(rows)) {
      followups.push(rows);
      return { ok: true, json: async () => ({ reply: JSON.stringify({ say: '这件事我记不清了。', intent: 'none' }) }) };
    }
    return { ok: true, json: async () => ({ reply: JSON.stringify({ ...LOOKUP, query: '玩家答应带的唱片' }) }) };
  };
  const decision = await game.characterAgent.request({
    state, npcId: 'linXia', text: '那张唱片后来呢？', candidates: game.npcCandidates(state, 'linXia'),
    relay: '/test', fetchFn
  });
  assert.equal(decision.say, '这件事我记不清了。');
  assert.doesNotMatch(followups.flat().map(row => row.content).join('\n'), /唱片给林夏/);
});
