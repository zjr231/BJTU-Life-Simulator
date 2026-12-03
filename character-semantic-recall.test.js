'use strict';

// 回忆检索由模型触发：首轮只带允许的资料，检索必须由模型的 memory_lookup 发起，每句最多两次。
// 每次检索后先做一次事项挑选（A），逐字引用经 quoteId 握手（B），来源按实际发送登记（C）。
const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('./game.js');
const agent = game.characterAgent;
const cast = game.npcCast;

const NPC = 'linXia', PLACE = 'track';
const isSelector = rows => rows[0].content.startsWith('先按玩家原句');
const isFollowup = rows => rows.some(row => row.content.includes('这是本次找到的资料') || row.content.includes('这是最后一批资料'));
const isFinalFollowup = rows => rows.some(row => row.content.includes('这是最后一批资料'));
const lookupReply = (query, verbatim = false, topic = 'agreement') => JSON.stringify({ kind: 'memory_lookup', subject: '玩家', topic, query, verbatim });
const sayReply = (say, extra = {}) => JSON.stringify({ say, intent: 'none', emotion: '无明显波动', ...extra });
const missingReply = '{"status":"missing","groups":[],"quoteId":null}';
const ambiguousReply = '{"status":"ambiguous","groups":[],"quoteId":null}';
// 挑选器把给出的候选全部归入一组（受控正例；分组过滤另在 A1/A2 单独控制）。
const matchedAll = rows => {
  const numbers = rows.filter(row => /^s\d+ /.test(row.content)).map(row => row.content.split(' ')[0]);
  return JSON.stringify({ status: 'matched', groups: numbers.length ? [{ base: numbers, updates: [] }] : [], quoteId: null });
};
const pickNumber = (rows, needle) => rows
  .filter(row => /^s\d+ /.test(row.content) && !row.content.includes('此前已发给回答模型') && row.content.includes(needle))
  .map(row => row.content.split(' ')[0])[0];
const evidenceOf = rows => rows.filter(row => row.content.startsWith('回忆证据')).map(row => row.content).join('\n');
// 评审行可能带「此前已发给回答模型」后缀，取编号时不过滤这类锚点。
const numberIn = (rows, needle) => {
  const row = rows.find(item => /^s\d+ /.test(item.content) && item.content.includes(needle));
  return row ? row.content.match(/^(s\d+)/)[1] : null;
};

function emptyState() {
  let state = cast.meet(game.createGame({ seed: 'semantic-empty' }), NPC);
  state = cast.set(state, NPC, { ...cast.get(state, NPC), familiarity: 50 });
  return game.beginNpcConversation(state, { npcId: NPC, place: PLACE }, { npcCastVersion: 2 }).state;
}

function buildState() {
  let state = cast.meet(game.createGame({ seed: 'semantic-recall' }), NPC);
  state = cast.set(state, NPC, { ...cast.get(state, NPC), familiarity: 50 });
  state = game.beginNpcConversation(state, { npcId: NPC, place: PLACE }, { npcCastVersion: 2 }).state;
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
  state = game.endNpcConversation(state, { conversationId: state.npcConversation.id, choice: 'leave' }, { npcCastVersion: 2 }).state;
  const begun = game.beginNpcConversation(state, { npcId: NPC, place: PLACE }, { npcCastVersion: 2 });
  return { state: begun.state, promiseRevision };
}

function request(state, text, fetchFn) {
  return agent.request({
    state, npcId: NPC, text, candidates: game.npcCandidates(state, NPC),
    relay: '/test', fetchFn
  });
}

function chatRound(seed, npcId, place, turns) {
  let state = cast.meet(game.createGame({ seed }), npcId);
  state = cast.set(state, npcId, { ...cast.get(state, npcId), familiarity: 50 });
  state = game.beginNpcConversation(state, { npcId, place }, { npcCastVersion: 2 }).state;
  for (const [text, say] of turns) {
    state = game.recordNpcDialogue(state, {
      npcId, kind: 'chat', place, conversationId: state.npcConversation.id,
      text, say, intent: 'none', source: 'online', emotion: '无明显波动'
    }, { npcCastVersion: 2, npcEmotionVersion: 1 }).state;
  }
  state = game.endNpcConversation(state, { conversationId: state.npcConversation.id, choice: 'leave' }, { npcCastVersion: 2 }).state;
  return game.beginNpcConversation(state, { npcId, place }, { npcCastVersion: 2 }).state;
}

test('首轮只带允许的资料：人物、现场、玩家身份与本轮问答，不预取旧对话', async () => {
  const state = emptyState();
  let captured;
  const decision = await agent.request({
    state, npcId: NPC, text: '你好呀', candidates: game.npcCandidates(state, NPC),
    relay: '/test', fetchFn: async (_, { body }) => {
      captured = JSON.parse(body).messages;
      return { ok: true, json: async () => ({ reply: sayReply('你好呀。', { basis: [['talk']] }) }) };
    }
  });
  const joined = captured.map(row => row.content).join('\n');
  assert.match(joined, /【首轮判断】/);
  assert.match(joined, /先读玩家最后一句/);
  assert.match(joined, /需要查时只输出一个 JSON 对象/);
  assert.match(joined, /写齐 basis、farewell、emotion、say、intent/);
  assert.doesNotMatch(joined, /写齐 farewell、emotion、say、intent/);
  assert.match(joined, /\{"basis":\[\["talk"\]\],"farewell":"none","emotion":"无明显波动","say":"[^"]+","intent":"none"\}/);
  assert.ok(!captured.some(row => row.content.startsWith('回忆证据')));
  assert.ok(captured.length <= 14 && captured.every(row => row.content.length <= 600));
  assert.equal(decision.say, '你好呀。');
});

test('跑步原句由模型直答：只有一次聊天请求，零挑选零检索，原台词和情绪保留', async () => {
  const state = emptyState();
  const calls = [];
  const decision = await request(state, '我看你跑步姿势挺专业的，以前有练过吗？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    calls.push(rows);
    assert.ok(rows.some(row => row.role === 'system' && /高一冬训/.test(row.content)), '训练资料随人物资料发送');
    assert.ok(!rows.some(row => row.content.startsWith('回忆证据')));
    const self = sourceIdOf(rows, 'self');
    assert.ok(self, '跑步经历应有 self 来源编号');
    return { ok: true, json: async () => ({ reply: JSON.stringify({ basis: [['self', self]], say: '练过，我以前练中长跑。', intent: 'none', emotion: [['自豪', 1]] }) }) };
  });
  assert.equal(calls.length, 1);
  assert.equal(decision.say, '练过，我以前练中长跑。');
  assert.deepEqual(decision.emotion, [['自豪', 1]]);
  assert.equal(decision.source, 'online');
});

test('模型主动检索后按挑选分组取得原约与更正，最终按更正回答', async () => {
  const { state } = buildState();
  const calls = [];
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    calls.push(rows);
    if (isSelector(rows)) {
      return { ok: true, json: async () => ({ reply: JSON.stringify({ status: 'matched',
        groups: [{ base: [pickNumber(rows, '《活着》')], updates: [pickNumber(rows, '不用带了')] }], quoteId: null }) }) };
    }
    if (isFollowup(rows)) {
      const evidence = evidenceOf(rows);
      assert.match(evidence, /事项1／原记录/);
      assert.match(evidence, /我明天给你带《活着》/);
      assert.match(evidence, /事项1／后续变更/);
      assert.match(evidence, /算了，书不用带了/);
      assert.ok(rows.length <= 14 && rows.every(row => row.content.length <= 600));
      return { ok: true, json: async () => ({ reply: sayReply('不用，你后来改口说不用带了。') }) };
    }
    assert.match(rows.map(row => row.content).join('|'), /【首轮判断】/);
    assert.doesNotMatch(rows.map(row => row.content).join('|'), /我明天给你带《活着》/);
    return { ok: true, json: async () => ({ reply: lookupReply('玩家上次答应带的物品，后来是否取消') }) };
  };
  const decision = await request(state, '那本说好要带的书还算数不？', fetchFn);
  assert.equal(calls.length, 3, '首轮 + 挑选 + 检索后判断');
  assert.equal(decision.say, '不用，你后来改口说不用带了。');
  assert.equal(decision.source, 'online');
});

test('模型直答旧问题时程序只调用一次，不作补救检索', async () => {
  const { state } = buildState();
  let calls = 0;
  const decision = await request(state, '那本现在还带不？', async () => {
    calls++;
    return { ok: true, json: async () => ({ reply: sayReply('周二带来吧。', { basis: [['talk']] }) }) };
  });
  assert.equal(calls, 1);
  assert.equal(decision.say, '周二带来吧。');
  assert.equal(decision.source, 'online');
});

test('玩家明确要求原话：挑选器给 quoteId，最终回答采用编号后才生成引文', async () => {
  const { state } = buildState();
  const calls = [];
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    calls.push(rows);
    if (isSelector(rows)) {
      const number = pickNumber(rows, '《活着》');
      return { ok: true, json: async () => ({ reply: JSON.stringify({ status: 'matched',
        groups: [{ base: [number], updates: [] }], quoteId: number }) }) };
    }
    if (isFollowup(rows)) {
      // 编号来自证据里的可引用标记，回答模型明确采用后才由本地原文生成台词。
      const number = evidenceOf(rows).match(/可引用 (s\d+)/)?.[1];
      assert.ok(number, '证据里应给出可引用编号');
      return { ok: true, json: async () => ({ reply: sayReply('好，我念一下。', { quoteId: number }) }) };
    }
    return { ok: true, json: async () => ({ reply: lookupReply('玩家让我复述答应带书的原话', true) }) };
  };
  const decision = await request(state, '把我答应带书那句原话说一遍', fetchFn);
  assert.equal(calls.length, 3);
  assert.equal(decision.say, '你当时说：“我明天给你带《活着》。”');
  assert.ok(!('quoteId' in decision), '正式返回不含协议字段');
});

test('模型自行标注 verbatim 不覆盖玩家未要求逐字的回答', async () => {
  const { state } = buildState();
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) return { ok: true, json: async () => ({ reply: matchedAll(rows) }) };
    if (isFollowup(rows)) return { ok: true, json: async () => ({ reply: sayReply('不用啦，你后来取消了。') }) };
    return { ok: true, json: async () => ({ reply: lookupReply('那本书后来还带不', true) }) };
  };
  const decision = await request(state, '那本我还带不？', fetchFn);
  assert.equal(decision.say, '不用啦，你后来取消了。');
});

test('检索查空时如实说记不清', async () => {
  const state = emptyState();
  const calls = [];
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    calls.push(rows);
    if (isFollowup(rows)) {
      assert.match(evidenceOf(rows), /本次检索没有找到可引用的记录/);
      assert.match(evidenceOf(rows), /这是最后一批资料/);
      return { ok: true, json: async () => ({ reply: sayReply('这件事我记不清了。') }) };
    }
    return { ok: true, json: async () => ({ reply: lookupReply('玩家答应过的一张不存在的唱片') }) };
  };
  const decision = await request(state, '那张唱片后来呢？', fetchFn);
  assert.equal(decision.say, '这件事我记不清了。');
  assert.equal(calls.length, 2, '查空不开挑选、不开放续查');
});

test('第一次检索后开放续查，第二次检索后关闭', async () => {
  const { state } = buildState();
  const bodies = [];
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    bodies.push(rows);
    if (isSelector(rows)) return { ok: true, json: async () => ({ reply: matchedAll(rows) }) };
    if (isFinalFollowup(rows)) return { ok: true, json: async () => ({ reply: sayReply('按更正回答：不用带了。') }) };
    if (isFollowup(rows)) {
      assert.ok(rows.some(row => row.content.includes('这是本次找到的资料')), '第一次检索后开放续查');
      return { ok: true, json: async () => ({ reply: lookupReply('带书的约定，后来有没有改期') }) };
    }
    return { ok: true, json: async () => ({ reply: lookupReply('玩家答应带的物品，后来是否取消') }) };
  };
  const decision = await request(state, '那本书还算数不？', fetchFn);
  assert.equal(decision.say, '按更正回答：不用带了。');
  // 第二次查询的候选全部已发：按方案直接用累计证据最终作答，不再取数或挑选。
  assert.equal(bodies.length, 4, '首轮 + 挑选1 + 判断1 + 复用证据的最终');
  assert.ok(isFinalFollowup(bodies[3]), '第二次检索后关闭检索');
  assert.ok(!bodies[3].some(row => row.content.includes('【首轮判断】')));
  assert.ok(!bodies[3].some(row => row.content.includes('换一个具体查询再查一次')), '最终请求不保留续查指引');
  assert.ok(bodies[3].some(row => row.content.includes('这是此前找到的资料')), '此前证据行改为最终口径');
  assert.ok(bodies[3].some(row => row.content.includes('没有新增来源')), '复用批次说明无新增来源');
  assert.ok(bodies[3].length <= 14 && bodies[3].every(row => row.content.length <= 600));
});

test('到上限仍要求检索按无效响应处理', async () => {
  const state = chatRound('lookup-cap', NPC, PLACE, [
    ['我答应周三还书。', '好。'],
    ['后来改到周五还书。', '好。']
  ]);
  let calls = 0;
  const fetchFn = async (_, { body }) => {
    calls++;
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) {
      // 第二次挑选只授权改期那条，保证第二次检索真的执行。
      const target = rows.some(row => row.content.includes('此前已发给回答模型')) ? '改到周五' : '周三还书';
      const number = pickNumber(rows, target);
      return { ok: true, json: async () => ({ reply: JSON.stringify({ status: 'matched',
        groups: [{ base: [number], updates: [] }], quoteId: null }) }) };
    }
    if (isFinalFollowup(rows)) return { ok: true, json: async () => ({ reply: lookupReply('还要问交代的期限') }) };
    if (isFollowup(rows)) return { ok: true, json: async () => ({ reply: lookupReply('带书约定后来有没有改期') }) };
    return { ok: true, json: async () => ({ reply: lookupReply('玩家答应还书的时间及变更') }) };
  };
  const decision = await request(state, '还书的事还算数不？', fetchFn);
  assert.equal(decision.source, 'unavailable');
  assert.equal(decision.say, '');
  assert.equal(calls, 7, '首轮 + 挑选1 + 判断1 + 挑选2 + 最终阶段重试 3 次');
});

test('模型检索后网络失败按不可用处理，不展示首轮回答', async () => {
  const { state } = buildState();
  let calls = 0;
  const decision = await request(state, '那本书还算数不？', async () => {
    calls++;
    return { ok: false };
  });
  assert.equal(decision.source, 'unavailable');
  assert.equal(decision.say, '');
  assert.ok(calls >= 2);
});

test('检索期间取消不会留下台词或半轮记录', async () => {
  const state = emptyState();
  const controller = new AbortController();
  let calls = 0;
  const fetchFn = async (_, { signal }) => {
    calls++;
    if (calls === 1) return { ok: true, json: async () => ({ reply: lookupReply('玩家答应带的物品') }) };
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
  assert.equal(state.history.length, 1);
});

function buildPosterState() {
  const npcId = 'chenTeacher', place = 'yifu';
  return chatRound('poster-recall', npcId, place, [
    ['我答应周二下午两点在逸夫楼给您交实验海报。', '好。'],
    ['后来改到下周三下午三点了。', '嗯。'],
    ['对了，周二那个海报展取消了。', '知道了。']
  ]);
}

const posterRequest = (state, fetchFn) => game.characterAgent.request({
  state, npcId: 'chenTeacher', text: '现在那张我周二还得过去交么', candidates: game.npcCandidates(state, 'chenTeacher'),
  relay: '/test', fetchFn
});

test('海报原句：模型直答时只调用一次，架构上允许模型判断失误', async () => {
  const state = buildPosterState();
  let calls = 0;
  const decision = await posterRequest(state, async () => {
    calls++;
    return { ok: true, json: async () => ({ reply: sayReply('周二交。', { basis: [['talk']] }) }) };
  });
  assert.equal(calls, 1, '程序不得因判断出旧事而自行补查');
  assert.equal(decision.say, '周二交。');
});

test('A1 玩家只问交付：挑选器可见三行，回答请求只有同一事项的原约与改期', async () => {
  const state = buildPosterState();
  const selectorBodies = [], chatBodies = [];
  const decision = await posterRequest(state, async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) {
      selectorBodies.push(rows);
      return { ok: true, json: async () => ({ reply: JSON.stringify({ status: 'matched',
        groups: [{ base: [pickNumber(rows, '交实验海报')], updates: [pickNumber(rows, '改到下周三')] }], quoteId: null }) }) };
    }
    if (isFollowup(rows)) {
      chatBodies.push(rows);
      return { ok: true, json: async () => ({ reply: sayReply('改到下周三下午三点，周二不用来了。') }) };
    }
    assert.ok(!rows.some(row => row.content.includes('交实验海报')), '首轮不预取三行旧事');
    return { ok: true, json: async () => ({ reply: lookupReply('玩家问周二的实验海报提交安排，查原定时间及后续变更') }) };
  });
  assert.equal(selectorBodies.length, 1, '一次检索只做一次挑选');
  assert.equal(selectorBodies[0].filter(row => /^s\d+ /.test(row.content)).length, 3, '挑选器可见三行候选');
  assert.equal(chatBodies.length, 1);
  const evidence = evidenceOf(chatBodies[0]);
  assert.match(evidence, /交实验海报/);
  assert.match(evidence, /下周三下午三点/);
  assert.ok(!evidence.includes('海报展'), '未被询问的展览不进入回答请求');
  assert.ok(!evidence.includes('取消'), '展览取消不与交付串成一件事');
  assert.equal(decision.say, '改到下周三下午三点，周二不用来了。');
});

test('A2 同时问提交与展览：两组独立，展览取消只在展览组', async () => {
  const state = buildPosterState();
  const chatBodies = [];
  const decision = await game.characterAgent.request({
    state, npcId: 'chenTeacher', text: '交实验海报改到几点，周二海报展还办吗', candidates: game.npcCandidates(state, 'chenTeacher'),
    relay: '/test', fetchFn: async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isSelector(rows)) {
        return { ok: true, json: async () => ({ reply: JSON.stringify({ status: 'matched', groups: [
          { base: [pickNumber(rows, '交实验海报')], updates: [pickNumber(rows, '改到下周三')] },
          { base: [pickNumber(rows, '海报展')], updates: [] }
        ], quoteId: null }) }) };
      }
      if (isFollowup(rows)) {
        chatBodies.push(rows);
        return { ok: true, json: async () => ({ reply: sayReply('海报提交改到下周三下午三点；海报展取消了，周二不办。') }) };
      }
      return { ok: true, json: async () => ({ reply: lookupReply('玩家问海报提交的改期和海报展是否举办') }) };
    }
  });
  assert.equal(chatBodies.length, 1);
  const lines = evidenceOf(chatBodies[0]).split('\n');
  const matter1 = lines.filter(line => line.includes('事项1／'));
  const matter2 = lines.filter(line => line.includes('事项2／'));
  assert.ok(matter1.length >= 2, '事项1有原约与改期');
  assert.ok(matter1.some(line => line.includes('交实验海报')));
  assert.ok(matter1.some(line => line.includes('下周三下午三点')));
  assert.ok(matter1.every(line => !line.includes('海报展')), '展览不混入交付组');
  assert.equal(matter2.length, 1);
  assert.match(matter2[0], /海报展/);
  assert.match(matter2[0], /取消/);
  assert.equal(decision.say, '海报提交改到下周三下午三点；海报展取消了，周二不办。');
});

test('A3 前文无法确定的改期不绑定具体材料，明确改期可绑定', async () => {
  const vague = chatRound('vague-change', 'chenTeacher', 'yifu', [
    ['我答应周三交物理报告。', '好。'],
    ['我答应周五交化学报告。', '好。'],
    ['那个改到三点了。', '嗯。']
  ]);
  const asked = [];
  const decision = await game.characterAgent.request({
    state: vague, npcId: 'chenTeacher', text: '那个改到几点了？', candidates: game.npcCandidates(vague, 'chenTeacher'),
    relay: '/test', fetchFn: async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isSelector(rows)) return { ok: true, json: async () => ({ reply: ambiguousReply }) };
      if (isFollowup(rows)) {
        asked.push(rows);
        return { ok: true, json: async () => ({ reply: sayReply('是哪份报告改到三点？物理还是化学？') }) };
      }
      return { ok: true, json: async () => ({ reply: lookupReply('玩家说改到三点的原约定是哪份报告') }) };
    }
  });
  assert.equal(decision.say, '是哪份报告改到三点？物理还是化学？');
  assert.ok(!evidenceOf(asked[0]).includes('改到三点'), '歧义时不把三点绑到任一材料');

  const bound = chatRound('bound-change', 'chenTeacher', 'yifu', [
    ['我答应周三交物理报告。', '好。'],
    ['物理报告改到周五交。', '好。']
  ]);
  const boundEvidence = [];
  await game.characterAgent.request({
    state: bound, npcId: 'chenTeacher', text: '物理报告改到什么时候？', candidates: game.npcCandidates(bound, 'chenTeacher'),
    relay: '/test', fetchFn: async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isSelector(rows)) {
        return { ok: true, json: async () => ({ reply: JSON.stringify({ status: 'matched',
          groups: [{ base: [pickNumber(rows, '周三交物理')], updates: [pickNumber(rows, '改到周五')] }], quoteId: null }) }) };
      }
      if (isFollowup(rows)) {
        boundEvidence.push(evidenceOf(rows));
        return { ok: true, json: async () => ({ reply: sayReply('改到周五交。') }) };
      }
      return { ok: true, json: async () => ({ reply: lookupReply('玩家问物理报告的交付时间及变更') }) };
    }
  });
  assert.match(boundEvidence[0], /周三交物理报告/);
  assert.match(boundEvidence[0], /改到周五/);
});

test('A4 只有原约没有完成记录：交付状态留作未知', async () => {
  const state = chatRound('promise-only', 'chenTeacher', 'yifu', [
    ['我答应周二交实验海报。', '好。']
  ]);
  const evidenceRows = [];
  const decision = await game.characterAgent.request({
    state, npcId: 'chenTeacher', text: '我交过了么', candidates: game.npcCandidates(state, 'chenTeacher'),
    relay: '/test', fetchFn: async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isSelector(rows)) return { ok: true, json: async () => ({ reply: matchedAll(rows) }) };
      if (isFollowup(rows)) {
        evidenceRows.push(evidenceOf(rows));
        return { ok: true, json: async () => ({ reply: sayReply('还没有交付记录，交没交我不清楚。') }) };
      }
      return { ok: true, json: async () => ({ reply: lookupReply('玩家问实验海报是否已经交付') }) };
    }
  });
  assert.match(evidenceRows[0], /交实验海报/);
  assert.match(evidenceRows[0], /是否交付另看证据/);
  assert.ok(!evidenceRows[0].includes('已经交'), '证据不含未记录的交付');
  assert.equal(decision.say, '还没有交付记录，交没交我不清楚。');
});

test('B1 索要红伞原话而无记录：存疑回答保留，不引用蓝伞', async () => {
  const state = chatRound('quote-missing', 'zhouNing', 'library', [
    ['我答应带蓝伞给你。', '好。']
  ]);
  const decision = await game.characterAgent.request({
    state, npcId: 'zhouNing', text: '把我答应带红伞那句原话说一遍', candidates: game.npcCandidates(state, 'zhouNing'),
    relay: '/test', fetchFn: async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isSelector(rows)) return { ok: true, json: async () => ({ reply: missingReply }) };
      if (isFollowup(rows)) {
        const evidence = evidenceOf(rows);
        assert.ok(!evidence.includes('蓝伞'), '证据里没有蓝伞');
        assert.ok(!evidence.includes('可直接确认'), '没有替代引文结论');
        return { ok: true, json: async () => ({ reply: sayReply('红伞那句原话我记不清了。') }) };
      }
      return { ok: true, json: async () => ({ reply: lookupReply('玩家答应带红伞的原话', true) }) };
    }
  });
  assert.equal(decision.say, '红伞那句原话我记不清了。');
});

test('B2 双方说过同一短句：按说话者唯一授权并复原标点', async () => {
  const state = chatRound('same-line', 'zhouNing', 'library', [
    ['我答应带红伞给你。', '我答应带红伞给你。']
  ]);
  const decision = await game.characterAgent.request({
    state, npcId: 'zhouNing', text: '把我答应的那句原话说一遍', candidates: game.npcCandidates(state, 'zhouNing'),
    relay: '/test', fetchFn: async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isSelector(rows)) {
        // 玩家要求“我答应的”，挑选器核对说话者后只授权先出现的那句（玩家原话）。
        const number = pickNumber(rows, '红伞');
        return { ok: true, json: async () => ({ reply: JSON.stringify({ status: 'matched',
          groups: [{ base: [number], updates: [] }], quoteId: number }) }) };
      }
      if (isFollowup(rows)) {
        const number = evidenceOf(rows).match(/可引用 (s\d+)/)?.[1];
        return { ok: true, json: async () => ({ reply: sayReply('好，我念一下。', { quoteId: number }) }) };
      }
      return { ok: true, json: async () => ({ reply: lookupReply('玩家答应带红伞的原话', true) }) };
    }
  });
  assert.equal(decision.say, '你当时说：“我答应带红伞给你。”');
});

test('B3 追问原样保留；无效 quoteId 按现有无效响应处理', async () => {
  const { state } = buildState();
  const doubt = await request(state, '把我答应带书那句原话说一遍', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) {
      const number = pickNumber(rows, '《活着》');
      return { ok: true, json: async () => ({ reply: JSON.stringify({ status: 'matched',
        groups: [{ base: [number], updates: [] }], quoteId: number }) }) };
    }
    if (isFollowup(rows)) return { ok: true, json: async () => ({ reply: sayReply('你说的是答应带哪样东西的那句？') }) };
    return { ok: true, json: async () => ({ reply: lookupReply('玩家让我复述答应带书的原话', true) }) };
  });
  assert.equal(doubt.say, '你说的是答应带哪样东西的那句？', '不采用编号时存疑保留');

  const invalid = await request(state, '把我答应带书那句原话说一遍', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) return { ok: true, json: async () => ({ reply: missingReply }) };
    if (isFollowup(rows)) return { ok: true, json: async () => ({ reply: sayReply('念不出来。', { quoteId: 's999' }) }) };
    return { ok: true, json: async () => ({ reply: lookupReply('玩家让我复述答应带书的原话', true) }) };
  });
  assert.equal(invalid.source, 'unavailable', '编造的编号按无效响应重试后不可用');

  const strayQuote = await request(state, '把我答应带书那句原话说一遍', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) {
      return { ok: true, json: async () => ({ reply: '{"status":"matched","groups":[{"base":["s1"]}],"quoteId":"s99"}' }) };
    }
    return { ok: true, json: async () => ({ reply: lookupReply('玩家让我复述答应带书的原话', true) }) };
  });
  assert.equal(strayQuote.source, 'unavailable', '挑选器引用表外编号按失败处理');
});

test('B4 道别优先于引文；超长记录不能截断复述', async () => {
  const { state } = buildState();
  const farewell = await request(state, '把我答应带书那句原话说一遍，说完我得走了', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) {
      const number = pickNumber(rows, '《活着》');
      return { ok: true, json: async () => ({ reply: JSON.stringify({ status: 'matched',
        groups: [{ base: [number], updates: [] }], quoteId: number }) }) };
    }
    if (isFollowup(rows)) {
      const number = evidenceOf(rows).match(/可引用 (s\d+)/)?.[1];
      return { ok: true, json: async () => ({ reply: sayReply('下次再念给你听。', { quoteId: number, farewell: 'suggest' }) }) };
    }
    return { ok: true, json: async () => ({ reply: lookupReply('玩家让我复述答应带书的原话', true) }) };
  });
  assert.equal(farewell.farewell, 'suggest', '道别不被引文覆盖');
  assert.equal(farewell.say, '下次再念给你听。');

  const longText = '我答应把那份一共三页的社团活动总结在周五下午四点前送到学活中心二层的信箱区，' +
    '如果值班门卫不让上楼就放在一楼传达室找姓刘的师傅签收，签收单要写清楚社团名称和我的班级，' +
    '回头我再发消息告诉你具体放在第几排第几个格子，麻烦你拿到后先翻一下最后一页有没有夹手绘的封面草稿，' +
    '封面草稿用的是铅笔，如果被蹭花了就先拍照存档再交给我，剩下的部分等我下午回来自己核对一遍再定稿。';
  const longState = chatRound('long-quote', NPC, PLACE, [[longText, '好，我等你消息。']]);
  const longBodies = [];
  const long = await request(longState, '把我刚才那段话原样说一遍', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) {
      const number = pickNumber(rows, '社团活动总结');
      return { ok: true, json: async () => ({ reply: JSON.stringify({ status: 'matched',
        groups: [{ base: [number], updates: [] }], quoteId: number }) }) };
    }
    if (isFollowup(rows)) {
      longBodies.push(rows);
      return { ok: true, json: async () => ({ reply: sayReply('那段话太长，我复述不完。') }) };
    }
    return { ok: true, json: async () => ({ reply: lookupReply('玩家让我复述刚才那段话', true) }) };
  });
  assert.match(evidenceOf(longBodies[0]), /这条记录太长，本轮不能完整复述/);
  assert.ok(!evidenceOf(longBodies[0]).includes('可引用'), '超长记录不设可引用编号');
  assert.equal(long.say, '那段话太长，我复述不完。');
});

test('C1 只查到上次地点仍开放续查：最终同时有图书馆与蓝伞', async () => {
  let state = cast.meet(game.createGame({ seed: 'place-continue' }), 'zhouNing');
  state = cast.set(state, 'zhouNing', { ...cast.get(state, 'zhouNing'), familiarity: 55 });
  state = game.beginNpcConversation(state, { npcId: 'zhouNing', place: 'library' }, { npcCastVersion: 2 }).state;
  state = game.recordNpcDialogue(state, {
    npcId: 'zhouNing', kind: 'chat', place: 'library', conversationId: state.npcConversation.id,
    text: '我下次给你带一把蓝伞。', say: '行，那我等着。', intent: 'none', source: 'online', emotion: '无明显波动'
  }, { npcCastVersion: 2, npcEmotionVersion: 1 }).state;
  state = game.endNpcConversation(state, { conversationId: state.npcConversation.id, choice: 'leave' }, { npcCastVersion: 2 }).state;
  state = game.beginNpcConversation(state, { npcId: 'zhouNing', place: 'track' }, { npcCastVersion: 2 }).state;
  const chatBodies = [];
  const decision = await game.characterAgent.request({
    state, npcId: 'zhouNing', place: 'track', text: '上次在哪见面、我说要带什么？', candidates: game.npcCandidates(state, 'zhouNing'),
    relay: '/test', fetchFn: async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isSelector(rows)) return { ok: true, json: async () => ({ reply: matchedAll(rows) }) };
      if (isFollowup(rows)) {
        chatBodies.push(rows);
        if (chatBodies.length === 1) {
          const evidence = evidenceOf(rows);
          assert.match(evidence, /上次见面地点：图书馆/);
          assert.ok(!evidence.includes('蓝伞'), '第一批只有地点，没有蓝伞');
          assert.ok(!rows.some(row => row.content.includes('这是最后一批资料')), '只取得地点仍开放续查');
          return { ok: true, json: async () => ({ reply: lookupReply('玩家说下次要带的东西') }) };
        }
        const evidence = evidenceOf(rows);
        assert.match(evidence, /图书馆/);
        assert.match(evidence, /蓝伞/);
        assert.ok(rows.some(row => row.content.includes('这是最后一批资料')), '第二批必须作答');
        return { ok: true, json: async () => ({ reply: sayReply('上次在图书馆见面，你说下次带一把蓝伞。') }) };
      }
      return { ok: true, json: async () => ({ reply: lookupReply('上次见面地点在哪', false, '不确定') }) };
    }
  });
  assert.equal(chatBodies.length, 2, '首轮 + 两次检索后的判断');
  assert.equal(decision.say, '上次在图书馆见面，你说下次带一把蓝伞。');
});

test('C2 同一会面换标签只登记一次；两次会面分别列出，之前不误成现在', async () => {
  const single = chatRound('single-meeting', 'zhouNing', 'library', [['第一次聊过社团的事。', '嗯。']]);
  const singleRows = [];
  await game.characterAgent.request({
    state: single, npcId: 'zhouNing', text: '第一次和上次分别在哪儿见面的？', candidates: game.npcCandidates(single, 'zhouNing'),
    relay: '/test', fetchFn: async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isSelector(rows)) return { ok: true, json: async () => ({ reply: matchedAll(rows) }) };
      if (isFollowup(rows)) {
        singleRows.push(rows);
        return { ok: true, json: async () => ({ reply: sayReply('都在图书馆。') }) };
      }
      return { ok: true, json: async () => ({ reply: lookupReply('第一次和上次见面的地点', false, '不确定') }) };
    }
  });
  const placeRows = evidenceOf(singleRows[0]).split('\n').filter(line => /地点：/.test(line) && !line.includes('事项'));
  assert.equal(placeRows.length, 1, '同一会面只登记一个地点来源');
  assert.match(placeRows[0], /图书馆/);
  assert.ok(!singleRows[0].some(row => row.content.includes('这是最后一批资料')), '地点来源开放续查');

  const twice = (() => {
    let state = cast.meet(game.createGame({ seed: 'twice-library' }), 'zhouNing');
    state = cast.set(state, 'zhouNing', { ...cast.get(state, 'zhouNing'), familiarity: 55 });
    for (const place of ['library', 'library']) {
      state = game.beginNpcConversation(state, { npcId: 'zhouNing', place }, { npcCastVersion: 2 }).state;
      state = game.recordNpcDialogue(state, {
        npcId: 'zhouNing', kind: 'chat', place, conversationId: state.npcConversation.id,
        text: '聊过一次。', say: '嗯。', intent: 'none', source: 'online', emotion: '无明显波动'
      }, { npcCastVersion: 2, npcEmotionVersion: 1 }).state;
      state = game.endNpcConversation(state, { conversationId: state.npcConversation.id, choice: 'leave' }, { npcCastVersion: 2 }).state;
    }
    return game.beginNpcConversation(state, { npcId: 'zhouNing', place: 'track' }, { npcCastVersion: 2 }).state;
  })();
  const twiceRows = [];
  await game.characterAgent.request({
    state: twice, npcId: 'zhouNing', place: 'track', text: '之前见面的地点在哪里？', candidates: game.npcCandidates(twice, 'zhouNing'),
    relay: '/test', fetchFn: async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isSelector(rows)) return { ok: true, json: async () => ({ reply: matchedAll(rows) }) };
      if (isFollowup(rows)) {
        twiceRows.push(rows);
        return { ok: true, json: async () => ({ reply: sayReply('之前两次都在图书馆，你说的是哪一次？') }) };
      }
      return { ok: true, json: async () => ({ reply: lookupReply('玩家问之前见面的地点', false, '不确定') }) };
    }
  });
  const places = evidenceOf(twiceRows[0]).split('\n').filter(line => /地点：/.test(line));
  assert.equal(places.length, 2, '两次会面即使同地点也有两个来源');
  assert.ok(places.every(line => line.includes('图书馆')));
  assert.ok(places.every(line => !line.includes('现在')), '泛指过去不默认成现在地点');
});

test('C3 只有未知地点或当前地点不开放续查，缺地点不能拿现在补', async () => {
  const base = cast.meet(game.createGame({ seed: 'legacy-place' }), 'zhouNing');
  const history = [
    { revision: 1, dialogue: { npcId: 'zhouNing', kind: 'chat', text: '我上次答应带一块橡皮。', say: '好。' } },
    { revision: 2, command: { operation: 'beginNpcConversation', data: { npcId: 'zhouNing', place: 'track' } } }
  ];
  const legacyState = { ...base, history, revision: 2, npcConversation: { id: 2, fromRevision: 2, npcId: 'zhouNing', place: 'track' } };
  const legacyRows = [];
  await game.characterAgent.request({
    state: legacyState, npcId: 'zhouNing', text: '上次在哪见面？', candidates: [], relay: '/test',
    fetchFn: async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isSelector(rows)) return { ok: true, json: async () => ({ reply: matchedAll(rows) }) };
      if (isFollowup(rows)) {
        legacyRows.push(rows);
        return { ok: true, json: async () => ({ reply: sayReply('那次在哪儿我记不清了。') }) };
      }
      return { ok: true, json: async () => ({ reply: lookupReply('上次见面地点在哪', false, '不确定') }) };
    }
  });
  assert.match(evidenceOf(legacyRows[0]), /上次见面地点：未知/);
  assert.ok(legacyRows[0].some(row => row.content.includes('这是最后一批资料')), '未知地点不开放续查');
  assert.ok(!evidenceOf(legacyRows[0]).includes('操场'), '缺地点不用当前地点补全');

  const current = chatRound('current-place', 'zhouNing', 'library', [['聊过一次。', '嗯。']]);
  const currentRows = [];
  await game.characterAgent.request({
    state: current, npcId: 'zhouNing', text: '我们现在这是哪儿？', candidates: game.npcCandidates(current, 'zhouNing'),
    relay: '/test', fetchFn: async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isSelector(rows)) return { ok: true, json: async () => ({ reply: matchedAll(rows) }) };
      if (isFollowup(rows)) {
        currentRows.push(rows);
        return { ok: true, json: async () => ({ reply: sayReply('就在这儿呀。') }) };
      }
      return { ok: true, json: async () => ({ reply: lookupReply('现在我们在什么地点', false, '不确定') }) };
    }
  });
  assert.ok(currentRows[0].some(row => row.content.includes('这是最后一批资料')), '只有当前地点不开放续查');
});

test('C4 冲突引文都撤下，最终请玩家追问', async () => {
  const state = chatRound('conflict-quote', 'zhouNing', 'library', [
    ['我答应带红伞给你。', '好。'],
    ['我答应带蓝伞给你。', '好。']
  ]);
  const finalRows = [];
  const decision = await game.characterAgent.request({
    state, npcId: 'zhouNing', text: '把我答应带伞那句原话说一遍', candidates: game.npcCandidates(state, 'zhouNing'),
    relay: '/test', fetchFn: async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isSelector(rows)) {
        // 第一次挑选授权红伞，第二次挑选改授权蓝伞：同一引用目标出现两个不同来源。
        const target = rows.some(row => row.content.includes('此前已发给回答模型')) ? '蓝伞' : '红伞';
        const number = pickNumber(rows, target);
        return { ok: true, json: async () => ({ reply: JSON.stringify({ status: 'matched',
          groups: [{ base: [number], updates: [] }], quoteId: number }) }) };
      }
      if (isFollowup(rows)) {
        const number = evidenceOf(rows).match(/可引用 (s\d+)/)?.[1];
        finalRows.push(rows);
        if (rows.some(row => row.content.includes('这是最后一批资料'))) {
          return { ok: true, json: async () => ({ reply: sayReply('好，我念一下。', ...(number ? [{ quoteId: number }] : [])) }) };
        }
        return { ok: true, json: async () => ({ reply: lookupReply('玩家答应带的另一件东西', true) }) };
      }
      return { ok: true, json: async () => ({ reply: lookupReply('玩家答应带伞的原话', true) }) };
    }
  });
  assert.equal(decision.say, '好，我念一下。', '冲突时引文都不采用，回答保留');
  assert.match(evidenceOf(finalRows.at(-1)), /来源不唯一，请追问/);
  assert.ok(!evidenceOf(finalRows.at(-1)).includes('可引用'), '冲突编号撤下');
});

test('R2 挑选器失败走不可用路径，不把未筛选候选放给回答模型', async () => {
  const { state } = buildState();
  const garbage = await request(state, '那本书还算数不？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) return { ok: true, json: async () => ({ reply: '{oops' }) };
    if (isFollowup(rows)) return { ok: true, json: async () => ({ reply: sayReply('这句不该出现。') }) };
    return { ok: true, json: async () => ({ reply: lookupReply('玩家答应带的物品，后来是否取消') }) };
  });
  assert.equal(garbage.source, 'unavailable');
  assert.equal(garbage.say, '');

  let selectorCalls = 0;
  const network = await request(state, '那本书还算数不？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) { selectorCalls++; throw new TypeError('selector down'); }
    if (isFollowup(rows)) return { ok: true, json: async () => ({ reply: sayReply('这句不该出现。') }) };
    return { ok: true, json: async () => ({ reply: lookupReply('玩家答应带的物品，后来是否取消') }) };
  });
  assert.equal(network.source, 'unavailable');
  assert.equal(selectorCalls, 1, '挑选请求不重试');
});

test('第一次查话剧、第二次查书：最终请求同时保留两组来源', async () => {
  const state = chatRound('two-topic', NPC, PLACE, [
    ['我上周在学活中心看了《蓝桥》话剧。', '好看吗？'],
    ['我答应带《灯塔来信》给你。', '好。']
  ]);
  const bodies = [];
  const decision = await request(state, '上次看的话剧和答应带的书分别是什么？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    bodies.push(rows);
    if (isSelector(rows)) {
      // 每次查询只授权自己问的事项，第二次挑选能看到第一次已发的锚点。
      const target = rows.some(row => row.content.includes('此前已发给回答模型')) ? '灯塔' : '话剧';
      const number = pickNumber(rows, target);
      return { ok: true, json: async () => ({ reply: JSON.stringify({ status: 'matched',
        groups: [{ base: [number], updates: [] }], quoteId: null }) }) };
    }
    if (isFinalFollowup(rows)) return { ok: true, json: async () => ({ reply: sayReply('话剧是《蓝桥》，书是《灯塔来信》。') }) };
    if (isFollowup(rows)) return { ok: true, json: async () => ({ reply: lookupReply('玩家答应带的《灯塔来信》') }) };
    return { ok: true, json: async () => ({ reply: lookupReply('玩家上周在学活中心看的话剧', false, 'experience') }) };
  });
  assert.equal(decision.say, '话剧是《蓝桥》，书是《灯塔来信》。');
  assert.equal(bodies.length, 5, '首轮 + 挑选1 + 判断1 + 挑选2 + 最终');
  assert.ok(isFinalFollowup(bodies[4]));
  assert.ok(bodies[3].some(row => row.content.includes('此前已发给回答模型')), '第二次挑选能看到已发锚点');
  const finalEvidence = evidenceOf(bodies[4]);
  assert.match(finalEvidence, /《蓝桥》/);
  assert.match(finalEvidence, /《灯塔来信》/, '最终请求不得丢掉第一批证据');
  assert.ok(bodies[4].length <= 14 && bodies[4].every(row => row.content.length <= 600));
  assert.ok(bodies[2].some(row => row.content.includes('这是本次找到的资料')), '第一批证据开放续查');
});

test('相同查询不重复检索，复用已有证据进入最终阶段', async () => {
  const { state } = buildState();
  let calls = 0, selectorCalls = 0;
  const bodies = [];
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    bodies.push(rows);
    calls++;
    if (isSelector(rows)) { selectorCalls++; return { ok: true, json: async () => ({ reply: matchedAll(rows) }) }; }
    if (isFinalFollowup(rows)) return { ok: true, json: async () => ({ reply: sayReply('不用带了。') }) };
    return { ok: true, json: async () => ({ reply: lookupReply('玩家答应带的物品，后来是否取消') }) };
  };
  const decision = await request(state, '那本书还算数不？', fetchFn);
  assert.equal(decision.say, '不用带了。');
  assert.equal(calls, 4, '首轮 + 挑选 + 判断 + 最终作答');
  assert.equal(selectorCalls, 1, '相同查询不再取数或挑选');
  assert.ok(isFinalFollowup(bodies[3]));
});

test('「最早几点」按事实问答，模型自填 verbatim 也不覆盖', async () => {
  const { state } = buildState();
  const fetchFn = async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) return { ok: true, json: async () => ({ reply: matchedAll(rows) }) };
    if (isFollowup(rows)) return { ok: true, json: async () => ({ reply: sayReply('最早说好两点。') }) };
    return { ok: true, json: async () => ({ reply: lookupReply('玩家问原先约定的时间', true) }) };
  };
  const decision = await request(state, '最早几点交？', fetchFn);
  assert.equal(decision.say, '最早说好两点。');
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
    if (isSelector(rows)) return { ok: true, json: async () => ({ reply: matchedAll(rows) }) };
    if (isFollowup(rows)) {
      followups.push(rows);
      return { ok: true, json: async () => ({ reply: sayReply('这件事我记不清了。') }) };
    }
    return { ok: true, json: async () => ({ reply: lookupReply('玩家答应带的唱片') }) };
  };
  const decision = await game.characterAgent.request({
    state, npcId: 'linXia', text: '那张唱片后来呢？', candidates: game.npcCandidates(state, 'linXia'),
    relay: '/test', fetchFn
  });
  assert.equal(decision.say, '这件事我记不清了。');
  assert.doesNotMatch(followups.flat().map(row => row.content).join('\n'), /唱片给林夏/);
});

// ── 分项检索与作答：评测结果必须决定下一批实际动作 ──
// 首轮由模型发出合法 asks；评审用 {v:[...]} 标注每项状态，游戏据此决定是否补查。

const isAskFirstRound = rows => rows.some(row => row.role === 'system' && row.content.includes('【首轮判断】'));
const isAskReview = rows => rows.some(row => row.role === 'system' && row.content.startsWith('先按玩家原句'));
const asksC1 = JSON.stringify({ kind: 'memory_lookup', asks: [
  { k: 'place', q: '上次和玩家在哪儿见面' },
  { k: 'fact', q: '玩家上次答应下次带什么' }
] });
const askAnswers = ['上次在图书馆见面。', '你说下次给我带一把蓝伞。'];

function c1AskState(seed, hidden) {
  let base = cast.meet(game.createGame({ seed }), 'zhouNing');
  base = cast.set(base, 'zhouNing', { ...cast.get(base, 'zhouNing'), familiarity: 55 });
  base = game.beginNpcConversation(base, { npcId: 'zhouNing', place: 'library' }, { npcCastVersion: 2 }).state;
  base = game.recordNpcDialogue(base, {
    npcId: 'zhouNing', kind: 'chat', place: 'library', conversationId: base.npcConversation.id,
    text: '我下次给你带一把蓝伞。', say: '行，那我等着。', intent: 'none', source: 'online', emotion: '无明显波动'
  }, { npcCastVersion: 2, npcEmotionVersion: 1 }).state;
  base = game.endNpcConversation(base, { conversationId: base.npcConversation.id, choice: 'leave' }, { npcCastVersion: 2 }).state;
  base = game.beginNpcConversation(base, { npcId: 'zhouNing', place: 'track' }, { npcCastVersion: 2 }).state;
  if (!hidden) return { state: base, reveal() {} };
  // C1-gap：第一次读取只保留会面记录，聊天原文要等第一次评审之后才可见。
  let revealed = false;
  const state = { ...base };
  Object.defineProperty(state, 'history', {
    configurable: true,
    get: () => revealed ? base.history
      : base.history.filter(entry => !String(entry.dialogue?.text || '').includes('蓝伞'))
  });
  return { state, reveal: () => { revealed = true; } };
}

async function runAsk({ state, reveal }, options = {}) {
  const reviews = [], finals = [];
  let firstRoundCalls = 0;
  const decision = await game.characterAgent.request({
    state, npcId: options.npcId || 'zhouNing', place: options.place || 'track',
    text: options.text || '上次在哪见面、我说要带什么？',
    candidates: game.npcCandidates(state, options.npcId || 'zhouNing'), relay: '/test', timeoutMs: options.timeoutMs,
    fetchFn: async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      const joined = rows.map(row => row.content).join('\n');
      if (isAskFirstRound(rows)) {
        firstRoundCalls++;
        return { ok: true, json: async () => ({ reply: options.asks || asksC1 }) };
      }
      if (isAskReview(rows)) {
        reviews.push(rows);
        const reply = await options.review(reviews.length, rows, joined);
        if (reply === undefined) return { ok: false };
        return { ok: true, json: async () => ({ reply }) };
      }
      finals.push(rows);
      const reply = typeof options.finalReply === 'function'
        ? options.finalReply(finals.length)
        : (options.finalReply || JSON.stringify({
          farewell: 'none', emotion: '无明显波动', intent: 'none', parts: askAnswers
        }));
      return { ok: true, json: async () => ({ reply }) };
    }
  });
  return { decision, reviews, finals, firstRoundCalls };
}

test('分项检索：一批查齐时只评审一次并直接进入最终作答', async () => {
  const setup = c1AskState('place-complete', false);
  const result = await runAsk(setup, {
    review: async (count, rows) => JSON.stringify({ v: [
      { i: 1, s: 'ok', b: [numberIn(rows, '地点：图书馆')] },
      { i: 2, s: 'ok', b: [numberIn(rows, '蓝伞')] }
    ] })
  });
  assert.ok(result.firstRoundCalls >= 1, '合法的 asks 已实际发出');
  assert.equal(result.reviews.length, 1, '一批查齐时不再启动第二批');
  const review = result.reviews[0].map(row => row.content).join('\n');
  assert.match(review, /地点：图书馆/, '评审看到结构化地点');
  assert.match(review, /蓝伞/, '评审看到物品原话');
  assert.ok(result.finals.length >= 1, '评审后进入最终作答请求');
  for (const rows of result.finals) {
    const joined = rows.map(row => row.content).join('\n');
    assert.match(joined, /图书馆/);
    assert.match(joined, /蓝伞/);
  }
  assert.equal(result.decision.source, 'online');
  assert.equal(result.decision.say, askAnswers.join(''), '两段按题号顺序拼成一条台词');
  assert.ok(!('parts' in result.decision) && !('askParts' in result.decision), '分项字段不外显');
});

test('分项检索：首批只有地点时第二批只补查物品', async () => {
  const setup = c1AskState('place-continue', true);
  const result = await runAsk(setup, {
    review: async (count, rows) => {
      if (count === 1) {
        setup.reveal();
        return JSON.stringify({ v: [
          { i: 1, s: 'ok', b: [numberIn(rows, '地点：图书馆')] },
          { i: 2, s: 'more', q: '玩家上次在图书馆答应要带的物品' }
        ] });
      }
      return JSON.stringify({ v: [
        { i: 1, s: 'ok', b: [numberIn(rows, '地点：图书馆')] },
        { i: 2, s: 'ok', b: [numberIn(rows, '蓝伞')] }
      ] });
    }
  });
  assert.equal(result.reviews.length, 2, '有缺口才补查，且只补一批');
  const candidatesOf = rows => rows.filter(row => /^s\d+ /.test(row.content)).map(row => row.content).join('\n');
  const first = candidatesOf(result.reviews[0]);
  const second = candidatesOf(result.reviews[1]);
  assert.match(first, /地点：图书馆/);
  assert.ok(!first.includes('蓝伞'), '首批评审没有物品来源');
  assert.match(second, /蓝伞/, '第二批评审出现物品来源');
  assert.match(result.reviews[1].map(row => row.content).join('\n'), /答应要带的物品/, '第二批只带缺口项的新查询');
  assert.ok(result.finals.length >= 1, '最终作答请求已发出');
  for (const rows of result.finals) {
    const joined = rows.map(row => row.content).join('\n');
    assert.match(joined, /图书馆/);
    assert.match(joined, /蓝伞/);
  }
});

test('分项检索：首轮漏列物品时评审用 add 补项并实际补查', async () => {
  const setup = c1AskState('place-add', false);
  const result = await runAsk(setup, {
    asks: JSON.stringify({ kind: 'memory_lookup', asks: [{ k: 'place', q: '上次和玩家在哪儿见面' }] }),
    review: async (count, rows) => {
      if (count === 1) {
        return JSON.stringify({
          v: [{ i: 1, s: 'ok', b: [numberIn(rows, '地点：图书馆')] }],
          add: [{ k: 'fact', q: '玩家上次答应下次带什么' }]
        });
      }
      return JSON.stringify({ v: [
        { i: 1, s: 'ok', b: [numberIn(rows, '地点：图书馆')] },
        { i: 2, s: 'ok', b: [numberIn(rows, '蓝伞')] }
      ] });
    }
  });
  assert.equal(result.reviews.length, 2, '补回的项进入第二批');
  const candidatesOf = rows => rows.filter(row => /^s\d+ /.test(row.content)).map(row => row.content).join('\n');
  assert.ok(!candidatesOf(result.reviews[0]).includes('蓝伞'), '首轮确实漏列物品');
  const second = result.reviews[1].map(row => row.content).join('\n');
  assert.match(second, /分项2（fact）：玩家上次答应下次带什么/, '补回项取得独立题号');
  assert.match(candidatesOf(result.reviews[1]), /蓝伞/, '补回项实际查到物品');
  for (const rows of result.finals) {
    const joined = rows.map(row => row.content).join('\n');
    assert.match(joined, /图书馆/);
    assert.match(joined, /蓝伞/);
  }
});

test('分项检索：missing 与 ambiguous 无新线索时直接收尾', async () => {
  const missingState = chatRound('ask-missing', 'zhouNing', 'library', [
    ['我答应带蓝伞给你。', '好。']
  ]);
  const missing = await runAsk({ state: missingState }, {
    text: '把我答应带红伞那句原话说一遍',
    asks: JSON.stringify({ kind: 'memory_lookup', asks: [{ k: 'quote', q: '玩家答应带红伞的原话' }] }),
    review: async () => JSON.stringify({ v: [{ i: 1, s: 'missing' }] })
  });
  assert.equal(missing.reviews.length, 1, 'missing 不再发起补查');
  assert.ok(missing.finals.length >= 1);
  assert.ok(missing.finals.every(rows => rows.map(row => row.content).join('\n').includes('本次没有查到对应记录')),
    '最终阶段明确说明没有查到记录');

  const vague = chatRound('ask-ambiguous', 'chenTeacher', 'yifu', [
    ['我答应周三交物理报告。', '好。'],
    ['我答应周五交化学报告。', '好。'],
    ['那个改到三点了。', '嗯。']
  ]);
  const ambiguous = await runAsk({ state: vague }, {
    npcId: 'chenTeacher', place: 'yifu', text: '那个改到几点了？',
    asks: JSON.stringify({ kind: 'memory_lookup', asks: [{ k: 'fact', q: '那个改到几点了' }] }),
    review: async () => JSON.stringify({ v: [{ i: 1, s: 'ambiguous' }] })
  });
  assert.equal(ambiguous.reviews.length, 1, 'ambiguous 不再发起补查');
  assert.ok(ambiguous.finals.every(rows => rows.map(row => row.content).join('\n').includes('多个可能对象')),
    '最终阶段请玩家追问区分细节');
});

test('分项检索：评审服务失败按不可用收尾，不伪装成查空', async () => {
  const setup = c1AskState('ask-service-fail', false);
  const result = await runAsk(setup, { review: async () => undefined });
  assert.equal(result.reviews.length, 1);
  assert.equal(result.finals.length, 0, '服务失败不进入最终作答');
  assert.equal(result.decision.source, 'unavailable');
  assert.equal(result.decision.say, '');
});

test('分项检索：第二批前预算不足时保留 budget 原因并立即收尾', async () => {
  const setup = c1AskState('ask-budget', true);
  const result = await runAsk(setup, {
    timeoutMs: 6500,
    review: async (count, rows) => {
      if (count === 1) {
        await new Promise(resolve => setTimeout(resolve, 2000));
        setup.reveal();
        return JSON.stringify({ v: [
          { i: 1, s: 'ok', b: [numberIn(rows, '地点：图书馆')] },
          { i: 2, s: 'more', q: '玩家上次在图书馆答应要带的物品' }
        ] });
      }
      return JSON.stringify({ v: [{ i: 1, s: 'ok', b: [numberIn(rows, '地点：图书馆')] }] });
    }
  });
  assert.equal(result.reviews.length, 1, '预算不足时不启动第二批');
  assert.ok(result.finals.length >= 1);
  assert.ok(result.finals.every(rows => rows.map(row => row.content).join('\n').includes('时间不足')),
    '最终阶段保留 budget 原因');
});

test('分项最终作答：漏答一项时复用冻结证据重试，不重新检索', async () => {
  const setup = c1AskState('ask-missing-part', false);
  const result = await runAsk(setup, {
    review: async (count, rows) => JSON.stringify({ v: [
      { i: 1, s: 'ok', b: [numberIn(rows, '地点：图书馆')] },
      { i: 2, s: 'ok', b: [numberIn(rows, '蓝伞')] }
    ] }),
    finalReply: count => JSON.stringify({
      farewell: 'none', emotion: '无明显波动', intent: 'none',
      parts: count === 1 ? [askAnswers[0]] : askAnswers
    })
  });
  assert.equal(result.reviews.length, 1, '漏答不触发重新检索');
  assert.ok(result.finals.length >= 2, '漏答一项使最终结构无效并重试');
  assert.ok(result.finals.every(rows => JSON.stringify(rows) === JSON.stringify(result.finals[0])),
    '重试复用同一份冻结证据');
  assert.equal(result.decision.source, 'online');
  assert.equal(result.decision.say, askAnswers.join(''));
});

test('分项逐字：整段 @sN 才展开，完整保留条件与标点', async () => {
  const state = chatRound('ask-quote', 'zhouNing', 'library', [
    ['我答应带红伞给你，不过只有没下雨才带。', '好，我记着。']
  ]);
  let quoteNumber = null;
  const good = await runAsk({ state }, {
    place: 'library', text: '把我答应带红伞那句原话说一遍',
    asks: JSON.stringify({ kind: 'memory_lookup', asks: [{ k: 'quote', q: '玩家答应带红伞的原话' }] }),
    review: async (count, rows) => {
      quoteNumber = numberIn(rows, '红伞');
      return JSON.stringify({ v: [{ i: 1, s: 'ok', b: [quoteNumber], x: quoteNumber }] });
    },
    finalReply: () => JSON.stringify({
      farewell: 'none', emotion: '无明显波动', intent: 'none', parts: ['@' + quoteNumber]
    })
  });
  assert.equal(good.decision.source, 'online');
  assert.equal(good.decision.say, '你当时说：“我答应带红伞给你，不过只有没下雨才带。”',
    '完整原话、条件与标点都保留');
  assert.ok(!('parts' in good.decision) && !('askParts' in good.decision), '占位符不外显');

  const bad = await runAsk({ state }, {
    place: 'library', text: '把我答应带红伞那句原话说一遍',
    asks: JSON.stringify({ kind: 'memory_lookup', asks: [{ k: 'quote', q: '玩家答应带红伞的原话' }] }),
    review: async (count, rows) => {
      const number = numberIn(rows, '红伞');
      return JSON.stringify({ v: [{ i: 1, s: 'ok', b: [number], x: number }] });
    },
    finalReply: () => JSON.stringify({
      farewell: 'none', emotion: '无明显波动', intent: 'none', parts: ['她说了 @s1']
    })
  });
  assert.equal(bad.decision.source, 'unavailable', '非整段占位符不得展开');
  assert.equal(bad.decision.say, '');
});

test('单项分项继续兼容旧 say 与合法 quoteId', async () => {
  const state = chatRound('ask-single', 'zhouNing', 'library', [
    ['我下次给你带一把蓝伞。', '好。']
  ]);
  const sayOnly = await runAsk({ state }, {
    place: 'library', text: '我说要带什么来着？',
    asks: JSON.stringify({ kind: 'memory_lookup', asks: [{ k: 'fact', q: '玩家上次答应带什么' }] }),
    review: async (count, rows) => JSON.stringify({ v: [
      { i: 1, s: 'ok', b: [numberIn(rows, '蓝伞')] }
    ] }),
    finalReply: () => JSON.stringify({ say: '你说下次带一把蓝伞。', intent: 'none', emotion: '无明显波动' })
  });
  assert.equal(sayOnly.decision.source, 'online');
  assert.equal(sayOnly.decision.say, '你说下次带一把蓝伞。');

  let quoteNumber = null;
  const quoted = await runAsk({ state }, {
    place: 'library', text: '把我答应带伞那句原话说一遍',
    asks: JSON.stringify({ kind: 'memory_lookup', asks: [{ k: 'quote', q: '玩家答应带伞的原话' }] }),
    review: async (count, rows) => {
      quoteNumber = numberIn(rows, '蓝伞');
      return JSON.stringify({ v: [{ i: 1, s: 'ok', b: [quoteNumber], x: quoteNumber }] });
    },
    finalReply: () => JSON.stringify({
      say: '好，我念一下。', intent: 'none', emotion: '无明显波动', quoteId: quoteNumber
    })
  });
  assert.equal(quoted.decision.source, 'online');
  assert.equal(quoted.decision.say, '你当时说：“我下次给你带一把蓝伞。”');
  assert.ok(!('quoteId' in quoted.decision), '旧引用字段不外显');
});

test('前缀说明加检索对象不会落入纯文本闲聊', async () => {
  const decision = await request(emptyState(), '上回那件事呢？', async () => ({
    ok: true, json: async () => ({ reply: '我先查一下。\n' + lookupReply('那件事后来怎样') })
  }));
  assert.equal(decision.source, 'unavailable', '夹带控制协议的回应只能重试或失败');
  assert.equal(decision.say, '', '协议对象及其前缀都不能作为台词');
});

test('半句引文不能通过逐字核验', async () => {
  const { state } = buildState();
  const decision = await request(state, '把我答应带书那句原话说一遍', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isSelector(rows)) {
      const number = pickNumber(rows, '《活着》');
      return { ok: true, json: async () => ({ reply: JSON.stringify({ status: 'matched',
        groups: [{ base: [number], updates: [] }], quoteId: number }) }) };
    }
    if (isFollowup(rows)) return { ok: true, json: async () => ({ reply: sayReply('你当时说：“我明天给你带”。') }) };
    return { ok: true, json: async () => ({ reply: lookupReply('玩家让我复述答应带书的原话', true) }) };
  });
  assert.equal(decision.source, 'unavailable', '只念半句不是获准的完整原话');
  assert.equal(decision.say, '');
});

test('引文说话者不符不能通过逐字核验', async () => {
  const state = chatRound('same-line-wrong-speaker', 'zhouNing', 'library', [
    ['我答应带红伞给你。', '我答应带红伞给你。']
  ]);
  const decision = await game.characterAgent.request({
    state, npcId: 'zhouNing', text: '把我答应的那句原话说一遍', candidates: game.npcCandidates(state, 'zhouNing'),
    relay: '/test', fetchFn: async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isSelector(rows)) {
        const number = pickNumber(rows, '红伞');
        return { ok: true, json: async () => ({ reply: JSON.stringify({ status: 'matched',
          groups: [{ base: [number], updates: [] }], quoteId: number }) }) };
      }
      if (isFollowup(rows)) return { ok: true, json: async () => ({ reply: sayReply('我当时说：“我答应带红伞给你。”') }) };
      return { ok: true, json: async () => ({ reply: lookupReply('玩家答应带红伞的原话', true) }) };
    }
  });
  assert.equal(decision.source, 'unavailable', '把玩家的原话算到角色头上不能当作台词');
  assert.equal(decision.say, '');
});

test('被预算裁掉、没有实际发送的来源不能授权引文', async () => {
  const quoteText = '我答应带《活着》给你。';
  const longA = '我答应你下次先到图书馆一楼的自助借还机旁边等你，'
    + '顺便把上周借的那本讲社会学的厚书带上，书里夹着上次课的笔记和一张借阅清单，'.repeat(3)
    + '如果下雨就用防水袋装好放在书包最外层，到了再喊你。';
  const longB = '我还答应把社团活动总结在周五下午四点前送到学活中心二层的信箱区，'
    + '如果值班门卫不让上楼就放在一楼传达室找姓刘的师傅签收，签收单要写清楚社团名称，'.repeat(3)
    + '回头我再发消息告诉你放在第几排第几个格子。';
  const state = chatRound('trimmed-quote', 'zhouNing', 'library', [
    [quoteText, '好。'],
    [longA, '嗯。'],
    [longB, '知道了。']
  ]);
  let quoteNumber = null;
  const finalBodies = [];
  const decision = await game.characterAgent.request({
    state, npcId: 'zhouNing', text: '把我答应带书那句原话说一遍', candidates: game.npcCandidates(state, 'zhouNing'),
    relay: '/test', fetchFn: async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isSelector(rows)) {
        quoteNumber = pickNumber(rows, '《活着》');
        const base = [quoteNumber, pickNumber(rows, '自助借还机'), pickNumber(rows, '信箱区')].filter(Boolean);
        return { ok: true, json: async () => ({ reply: JSON.stringify({ status: 'matched',
          groups: [{ base, updates: [] }], quoteId: quoteNumber }) }) };
      }
      if (isFollowup(rows)) {
        finalBodies.push(rows);
        return { ok: true, json: async () => ({ reply: sayReply('好，我念一下。', { quoteId: quoteNumber }) }) };
      }
      return { ok: true, json: async () => ({ reply: lookupReply('玩家让我复述答应带书的原话', true) }) };
    }
  });
  assert.ok(finalBodies.length >= 1);
  assert.ok(finalBodies.every(rows => !evidenceOf(rows).includes('《活着》')),
    '引文组因预算被整组裁掉，重试也只复用冻结证据');
  assert.equal(decision.source, 'unavailable', '未实际发送的来源不能签发引用许可');
  assert.equal(decision.say, '');
});

// ── 首轮依据与旧格式纠正：T01–T03、T06–T08 失败基线 ──
// 产品尚未实现 basis/来源编号/here；以下用例应先红，实施后再绿。
// 合规 talk 回避旧事属于语义验收，不在产品拒收断言内。

const CAST_OPTS = { npcCastVersion: 2 };
const isFirstRoundRequest = rows => rows.some(row => row.role === 'system' && row.content.includes('【首轮判断】'));
const isAskFinal = rows => rows.some(row => row.content && row.content.includes('这是最后一批资料'));
const systemRows = rows => rows.filter(row => row.role === 'system').map(row => row.content).join('\n');
const nonSystemRows = rows => rows.filter(row => row.role !== 'system').map(row => row.content).join('\n');
const sourceIdOf = (rows, type) => {
  const pattern = new RegExp('\\[(c\\d+)\\s+' + type + '\\]');
  for (const row of rows) {
    const found = String(row.content || '').match(pattern);
    if (found) return found[1];
  }
  return null;
};
const askAgent = (state, npcId, place, text, fetchFn, extra = {}) => agent.request({
  state, npcId, place, text, candidates: game.npcCandidates(state, npcId), relay: '/test', fetchFn, ...extra
});
const replyAs = value => ({ ok: true, json: async () => ({ reply: typeof value === 'string' ? value : JSON.stringify(value) }) });

function t03State() {
  let state = cast.meet(game.createGame({ seed: 't03' }), 'zhouNing');
  state = cast.set(state, 'zhouNing', { ...cast.get(state, 'zhouNing'), familiarity: 55 });
  state = game.beginNpcConversation(state, { npcId: 'zhouNing', place: 'library' }, CAST_OPTS).state;
  state = game.recordNpcDialogue(state, {
    npcId: 'zhouNing', kind: 'chat', place: 'library', conversationId: state.npcConversation.id,
    text: '第一次见面，你好。', say: '你好。', intent: 'none', source: 'online', emotion: '无明显波动'
  }, { ...CAST_OPTS, npcEmotionVersion: 1 }).state;
  state = game.endNpcConversation(state, { conversationId: state.npcConversation.id, choice: 'leave' }, CAST_OPTS).state;
  state = game.beginNpcConversation(state, { npcId: 'zhouNing', place: 'track' }, CAST_OPTS).state;
  state = game.recordNpcDialogue(state, {
    npcId: 'zhouNing', kind: 'chat', place: 'track', conversationId: state.npcConversation.id,
    text: '我答应带蓝伞给你。', say: '好。', intent: 'none', source: 'online', emotion: '无明显波动'
  }, { ...CAST_OPTS, npcEmotionVersion: 1 }).state;
  state = game.endNpcConversation(state, { conversationId: state.npcConversation.id, choice: 'leave' }, CAST_OPTS).state;
  return game.beginNpcConversation(state, { npcId: 'zhouNing', place: 'yifu' }, CAST_OPTS).state;
}

test('结构化会面范围按顺序取历史地点，跳过当前会面并保留缺项', async () => {
  const state = t03State();
  const cases = [
    ['最近那回在哪', 'latest', 1, 1, '上次见面在操场。'],
    ['前两次都在哪', 'latest', 1, 2, '上次见面在操场。往回数第2次见面在图书馆。'],
    ['上上次在哪', 'latest', 2, 1, '往回数第2次见面在图书馆。'],
    ['最早两次在哪', 'earliest', 1, 2, '第1次见面在图书馆。第2次见面在操场。'],
    ['往回数第二、第三次在哪', 'latest', 2, 2, '往回数第2次见面在图书馆。往回数第3次见面没有对应的会面记录。']
  ];
  for (const [text, from, start, count, expected] of cases) {
    const stages = [];
    let evidence;
    const answer = await askAgent(state, 'zhouNing', 'yifu', text, async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isFirstRoundRequest(rows)) {
        stages.push('first');
        assert.match(systemRows(rows), /"range":\{"from":"latest","start":1,"count":1\}/);
        return replyAs({ kind: 'memory_lookup', asks: [
          { k: 'place', q: '现在在哪', range: { from, start, count } }
        ] });
      }
      stages.push(isAskFinal(rows) ? 'final' : 'review');
      evidence = rows.find(row => row.content.includes('（游戏已定位）'))?.content;
      return replyAs({ parts: ['就在逸夫楼。'], intent: 'none' });
    });
    assert.deepEqual(stages, ['first', 'final']);
    assert.ok(evidence?.includes(expected));
    assert.doesNotMatch(evidence, /逸夫楼/);
    assert.equal(answer.say, expected);
  }
});

test('结构化地点锁定后只评审混合问题中的旧物品，非法范围不执行查询', async () => {
  const { state } = c1AskState('meeting-range-mixed', false);
  const phases = [];
  const answer = await askAgent(state, 'zhouNing', 'track', '前两次在哪？我答应带什么？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      phases.push('first');
      return replyAs({ kind: 'memory_lookup', asks: [
        { k: 'place', q: '前两次在哪', range: { from: 'latest', start: phases.length === 1 ? 0 : 1, count: 2 } },
        { k: 'fact', q: '玩家答应带什么' }
      ] });
    }
    if (isAskReview(rows)) {
      phases.push('review');
      assert.ok(rows.some(row => /^分项2（fact）/.test(row.content)));
      assert.ok(rows.every(row => !/^分项1（place）/.test(row.content)));
      return replyAs({ v: [{ i: 2, s: 'ok', b: [numberIn(rows, '蓝伞')] }] });
    }
    phases.push('final');
    return replyAs({ parts: ['我不记得地点。', '你答应带蓝伞。'], intent: 'none' });
  });
  assert.deepEqual(phases, ['first', 'first', 'review', 'final']);
  assert.equal(answer.say, '上次见面在图书馆。往回数第2次见面没有对应的会面记录。你答应带蓝伞。');
});

test('T01 首轮裸猜测不得展示：先纠正为合法 asks，再查回忆', async () => {
  const { state } = c1AskState('t01', false);
  const bareSay = '上次应该是在图书馆吧。至于你说要带的……我记不太清了。';
  const firstRounds = [];
  const decision = await askAgent(state, 'zhouNing', 'track', '上次在哪见面、我说要带什么？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      firstRounds.push(rows);
      if (firstRounds.length === 1) return replyAs({ say: bareSay, farewell: 'none', emotion: '无明显波动', intent: 'none' });
      return replyAs({ kind: 'memory_lookup', asks: [
        { k: 'place', q: '上次和玩家在哪儿见面' },
        { k: 'fact', q: '玩家上次答应下次带什么' }
      ] });
    }
    if (isAskReview(rows)) return replyAs({ v: [
      { i: 1, s: 'ok', b: [numberIn(rows, '地点：图书馆')] },
      { i: 2, s: 'ok', b: [numberIn(rows, '蓝伞')] }
    ] });
    if (isAskFinal(rows)) return replyAs({ farewell: 'none', emotion: '无明显波动', intent: 'none',
      parts: ['上次在图书馆见面。', '你说下次给我带一把蓝伞。'] });
    return { ok: false };
  });
  assert.ok(firstRounds.length >= 2, 'T01 首次裸猜测应再请求一次合规判断');
  assert.ok(sourceIdOf(firstRounds[0], 'meet'), 'T01 首轮资料应带 meet 来源编号');
  assert.notEqual(decision.say, bareSay, 'T01 裸猜测不得成为玩家看到的台词');
  assert.equal(decision.source, 'online');
  assert.equal(decision.say, '上次在图书馆见面。你说下次给我带一把蓝伞。');
});

test('T02 首轮反问先纠正：合规后查回忆，合规才作答', async () => {
  const state = buildPosterState();
  const bareSay = '你说的“那张”，是海报还是别的材料？我得先弄清是哪件事。';
  const firstRounds = [];
  const decision = await askAgent(state, 'chenTeacher', 'yifu', '现在那张我周二还得过去交么', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      firstRounds.push(rows);
      if (firstRounds.length === 1) return replyAs({ say: bareSay, farewell: 'none', emotion: '无明显波动', intent: 'none' });
      return replyAs({ kind: 'memory_lookup', asks: [
        { k: 'fact', q: '周二交实验海报的原定时间及后来改到的时间' }
      ] });
    }
    if (isAskReview(rows)) return replyAs({ v: [{ i: 1, s: 'ok',
      b: [numberIn(rows, '交实验海报')], u: [numberIn(rows, '改到下周三')] }] });
    if (isAskFinal(rows)) return replyAs({ farewell: 'none', emotion: '无明显波动', intent: 'none',
      parts: ['改到下周三下午三点，周二不用来了。'] });
    return { ok: false };
  });
  assert.ok(firstRounds.length >= 2, 'T02 首轮反问应触发格式纠正');
  assert.notEqual(decision.say, bareSay);
  assert.match(decision.say, /周二/);
  assert.match(decision.say, /下周三|三点/);
  assert.doesNotMatch(decision.say, /海报展|展览|取消/);
});

test('T02 连续裸反问：纠正一次后不可用，历史与分数不动', async () => {
  const state = buildPosterState();
  const before = state.history.length;
  const firstRounds = [];
  const decision = await askAgent(state, 'chenTeacher', 'yifu', '现在那张我周二还得过去交么', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      firstRounds.push(rows);
      return replyAs({ say: '你说的“那张”，是海报还是别的材料？', farewell: 'none', emotion: '无明显波动', intent: 'none' });
    }
    return { ok: false };
  });
  assert.equal(firstRounds.length, 2, 'T02 连续裸反问只纠正一次');
  assert.equal(decision.source, 'unavailable');
  assert.equal(decision.say, '');
  assert.equal(state.history.length, before);
});

test('T03 初遇/现在可用 meet/now 直答；meet 编号回答上次被拒', async () => {
  const state = t03State();

  const firstMeetRounds = [];
  const firstMeet = await askAgent(state, 'zhouNing', 'yifu', '咱俩第一次在哪认识的？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      firstMeetRounds.push(rows);
      return replyAs({ basis: [['meet', sourceIdOf(rows, 'meet') || 'c1']], say: '在图书馆认识的。',
        farewell: 'none', emotion: '无明显波动', intent: 'none' });
    }
    return { ok: false };
  });
  assert.ok(sourceIdOf(firstMeetRounds[0], 'meet'), 'T03 首轮资料应带 meet 来源编号');
  assert.equal(firstMeetRounds.length, 1, 'T03 初遇有据时应一次直答');
  assert.match(firstMeet.say, /图书馆/);

  const nowRounds = [];
  const now = await askAgent(state, 'zhouNing', 'yifu', '现在这是哪儿？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      nowRounds.push(rows);
      return replyAs({ basis: [['now', sourceIdOf(rows, 'scene') || 'c1']], say: '现在在逸夫楼。',
        farewell: 'none', emotion: '无明显波动', intent: 'none' });
    }
    return { ok: false };
  });
  assert.ok(sourceIdOf(nowRounds[0], 'scene'), 'T03 首轮资料应带 scene 来源编号');
  assert.equal(nowRounds.length, 1);
  assert.match(now.say, /逸夫楼/);

  const lastRounds = [];
  const lastReview = [];
  const last = await askAgent(state, 'zhouNing', 'yifu', '上回在哪见面？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      lastRounds.push(rows);
      if (lastRounds.length === 1) {
        return replyAs({ basis: [['shared', sourceIdOf(rows, 'meet') || 'c1']], say: '上次在图书馆见的。',
          farewell: 'none', emotion: '无明显波动', intent: 'none' });
      }
      return replyAs({ kind: 'memory_lookup', asks: [{ k: 'place', q: '上次和玩家在哪儿见面' }] });
    }
    if (isAskReview(rows)) {
      lastReview.push(rows);
      return replyAs({ v: [{ i: 1, s: 'ok', b: [numberIn(rows, '地点：操场')] }] });
    }
    if (isAskFinal(rows)) return replyAs({ farewell: 'none', emotion: '无明显波动', intent: 'none',
      parts: ['上次在操场见的。'] });
    return { ok: false };
  });
  assert.ok(lastRounds.length >= 2, 'T03 shared 引用 meet 编号应按类型拒绝并纠正');
  assert.ok(lastReview.length >= 1);
  assert.match(last.say, /操场/);
  assert.doesNotMatch(last.say, /图书馆/);
});

test('T06 here 锁定眼前项：只检索旧项，最终按原序', async () => {
  let base = c1AskState('t06', false).state;
  base = game.endNpcConversation(base, { conversationId: base.npcConversation.id, choice: 'leave' }, CAST_OPTS).state;
  const state = game.beginNpcConversation(base, { npcId: 'zhouNing', place: 'yifu' }, CAST_OPTS).state;
  const firstRounds = [], reviewBodies = [], finalBodies = [];
  const decision = await askAgent(state, 'zhouNing', 'yifu', '现在在哪、我上回说要带啥？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      firstRounds.push(rows);
      const scene = sourceIdOf(rows, 'scene') || 'c1';
      return replyAs({ kind: 'memory_lookup', asks: [
        { k: 'place', q: '玩家和角色现在在哪', here: ['now', scene] },
        { k: 'fact', q: '玩家上回说要带什么' }
      ] });
    }
    if (isAskReview(rows)) {
      reviewBodies.push(rows);
      return replyAs({ v: [{ i: 2, s: 'ok', b: [numberIn(rows, '蓝伞')] }] });
    }
    if (isAskFinal(rows)) {
      finalBodies.push(rows);
      return replyAs({ farewell: 'none', emotion: '无明显波动', intent: 'none',
        parts: ['现在在逸夫楼。', '你上回说要带蓝伞。'] });
    }
    return { ok: false };
  });
  assert.ok(sourceIdOf(firstRounds[0], 'scene'), 'T06 首轮资料应带 scene 来源编号');
  assert.equal(firstRounds.length, 1, 'T06 here 项有据时不应触发纠正');
  const reviewText = reviewBodies[0].map(row => row.content).join('\n');
  assert.match(reviewText, /分项2（fact）/);
  assert.doesNotMatch(reviewText, /分项1（place）[^\n]*状态：pending/);
  assert.equal(decision.source, 'online');
  assert.equal(decision.say, '现在在逸夫楼。你上回说要带蓝伞。');
  assert.ok(finalBodies.length >= 1);
  assert.match(sourceTextOf(finalBodies[0]), /\[c1 scene\] 当前地点：逸夫楼/, '最终证据带锁定项的 c 编号与完整依据');
});

test('T07 无效首轮按普通无效响应重试，请求体逐字相同', async () => {
  const { state } = c1AskState('t07-invalid', false);
  const cases = [
    { name: '错误编号', value: { basis: [['self', 'c99']], say: '我练过。' } },
    { name: '错误来源类型', value: { basis: [['shared', 'c1']], say: '上次在图书馆。' } },
    { name: '空 basis', value: { basis: [], say: '我练过。' } },
    { name: '截断协议', value: '{"basis":[["talk"]' }
  ];
  for (const item of cases) {
    const firstRounds = [];
    const decision = await askAgent(state, 'zhouNing', 'track', '上次在哪见面、我说要带什么？', async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isFirstRoundRequest(rows)) {
        firstRounds.push(rows);
        const value = typeof item.value === 'string' ? item.value : {
          ...item.value, farewell: 'none', emotion: '无明显波动', intent: 'none'
        };
        return replyAs(value);
      }
      return { ok: false };
    });
    assert.ok(firstRounds.length >= 2, 'T07 ' + item.name + ' 应按普通无效响应重试');
    const bodies = firstRounds.map(rows => JSON.stringify(rows));
    assert.ok(bodies.every(body => body === bodies[0]), 'T07 ' + item.name + ' 重试请求体逐字相同');
    assert.equal(decision.source, 'unavailable');
    assert.equal(decision.say, '');
  }
});

test('T07 仅缺 basis 的裸台词触发一次格式纠正，只替换指定指令', async () => {
  const { state } = c1AskState('t07-correct', false);
  const firstRounds = [];
  const decision = await askAgent(state, 'zhouNing', 'track', '上次在哪见面、我说要带什么？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      firstRounds.push(rows);
      if (firstRounds.length === 1) return replyAs({ say: '我练过。', farewell: 'none', emotion: '无明显波动', intent: 'none' });
      return replyAs({ kind: 'memory_lookup', asks: [
        { k: 'place', q: '上次和玩家在哪儿见面' },
        { k: 'fact', q: '玩家上次答应下次带什么' }
      ] });
    }
    if (isAskReview(rows)) return replyAs({ v: [
      { i: 1, s: 'ok', b: [numberIn(rows, '地点：图书馆')] },
      { i: 2, s: 'ok', b: [numberIn(rows, '蓝伞')] }
    ] });
    if (isAskFinal(rows)) return replyAs({ farewell: 'none', emotion: '无明显波动', intent: 'none',
      parts: ['上次在图书馆见面。', '你说下次给我带一把蓝伞。'] });
    return { ok: false };
  });
  assert.equal(firstRounds.length, 2, 'T07 仅缺 basis 时只纠正一次');
  assert.equal(nonSystemRows(firstRounds[0]), nonSystemRows(firstRounds[1]), 'T07 纠正复用同一份依据');
  const before = firstRounds[0].filter(row => row.role === 'system').map(row => row.content);
  const after = firstRounds[1].filter(row => row.role === 'system').map(row => row.content);
  assert.equal(before.length, after.length, 'T07 纠正不增减系统消息');
  const diffs = before.map((value, index) => value === after[index] ? -1 : index).filter(index => index >= 0);
  assert.equal(diffs.length, 1, 'T07 只替换一处预留指令');
  assert.match(after[diffs[0]], /basis|只返回|上次回复/);
  assert.equal(after[diffs[0]].replace('上一次回复缺少 basis。请重新判断并严格按以下格式输出。', ''), before[diffs[0]]);
  assert.ok(firstRounds[1].length <= 14 && firstRounds[1].every(row => row.content.length <= 600));
  assert.equal(decision.source, 'online');
});

test('T07 评审夹带 basis：最终作答从未发出', async () => {
  const { state } = c1AskState('t07-review-basis', false);
  let finalSent = false;
  const decision = await askAgent(state, 'zhouNing', 'track', '上次在哪见面、我说要带什么？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) return replyAs({ kind: 'memory_lookup', asks: [
      { k: 'place', q: '上次和玩家在哪儿见面' },
      { k: 'fact', q: '玩家上次答应下次带什么' }
    ] });
    if (isAskReview(rows)) return replyAs({ v: [
      { i: 1, s: 'ok', b: [numberIn(rows, '地点：图书馆')] },
      { i: 2, s: 'ok', b: [numberIn(rows, '蓝伞')] }
    ], basis: [['talk']] });
    if (isAskFinal(rows)) {
      finalSent = true;
      return replyAs({ farewell: 'none', emotion: '无明显波动', intent: 'none',
        parts: ['上次在图书馆见面。', '你说下次给我带一把蓝伞。'] });
    }
    return { ok: false };
  });
  assert.equal(finalSent, false, '评审夹带 basis 后不得发出最终作答');
  assert.equal(decision.source, 'unavailable');
});

test('T07 最终回复夹带 basis：最终回复被拒', async () => {
  const { state } = c1AskState('t07-final-basis', false);
  let finalAttempts = 0;
  const decision = await askAgent(state, 'zhouNing', 'track', '上次在哪见面、我说要带什么？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) return replyAs({ kind: 'memory_lookup', asks: [
      { k: 'place', q: '上次和玩家在哪儿见面' },
      { k: 'fact', q: '玩家上次答应下次带什么' }
    ] });
    if (isAskReview(rows)) return replyAs({ v: [
      { i: 1, s: 'ok', b: [numberIn(rows, '地点：图书馆')] },
      { i: 2, s: 'ok', b: [numberIn(rows, '蓝伞')] }
    ] });
    if (isAskFinal(rows)) {
      finalAttempts++;
      return replyAs({ farewell: 'none', emotion: '无明显波动', intent: 'none',
        parts: ['上次在图书馆见面。', '你说下次给我带一把蓝伞。'], basis: [['talk']] });
    }
    return { ok: false };
  });
  assert.ok(finalAttempts >= 1, 'T07 最终请求实际发出');
  assert.equal(decision.source, 'unavailable', '最终回复夹带 basis 应被拒');
  assert.equal(decision.say, '');
});

test('T08 纯文本活动台词先纠正；合规后才确认活动', async () => {
  let state = cast.meet(game.createGame({ seed: 't08' }), 'linXia');
  state = cast.set(state, 'linXia', { ...cast.get(state, 'linXia'), familiarity: 55 });
  state = game.beginNpcConversation(state, { npcId: 'linXia', place: 'track' }, CAST_OPTS).state;
  const firstRounds = [];
  const decision = await askAgent(state, 'linXia', 'track', '要不一起跑两圈？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      firstRounds.push(rows);
      if (firstRounds.length === 1) return replyAs('行，跑！');
      return replyAs({ basis: [['talk']], say: '行，跑！', intent: 'exercise', farewell: 'none', emotion: '无明显波动' });
    }
    return { ok: false };
  });
  assert.equal(firstRounds.length, 2, 'T08 纯文本活动台词应纠正一次');
  assert.equal(decision.source, 'online');
  assert.equal(decision.say, '行，跑！');
  assert.equal(decision.intent, 'exercise');
});

test('T08 普通闲聊持续纯文本：两次首轮后不可用', async () => {
  let state = cast.meet(game.createGame({ seed: 't08-bare' }), 'linXia');
  state = cast.set(state, 'linXia', { ...cast.get(state, 'linXia'), familiarity: 55 });
  state = game.beginNpcConversation(state, { npcId: 'linXia', place: 'track' }, CAST_OPTS).state;
  const before = state.history.length;
  const firstRounds = [];
  const decision = await askAgent(state, 'linXia', 'track', '今天天气不错？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      firstRounds.push(rows);
      return replyAs('嗯，是挺好的。');
    }
    return { ok: false };
  });
  assert.equal(firstRounds.length, 2, 'T08 连续纯文本只纠正一次');
  assert.equal(decision.source, 'unavailable');
  assert.equal(decision.say, '');
  assert.equal(state.history.length, before);
});

function t05State() {
  let state = cast.meet(game.createGame({ seed: 't05' }), 'linXia');
  state = cast.set(state, 'linXia', { ...cast.get(state, 'linXia'), familiarity: 40 });
  state = game.beginNpcConversation(state, { npcId: 'linXia', place: 'track' }, CAST_OPTS).state;
  state = game.recordNpcDialogue(state, {
    npcId: 'linXia', kind: 'chat', place: 'track', conversationId: state.npcConversation.id,
    text: '我叫林辉，你可以叫我小林，但只有私下才能这么叫。', say: '好，我记住了。',
    intent: 'none', source: 'online', emotion: '无明显波动'
  }, { ...CAST_OPTS, npcEmotionVersion: 1 }).state;
  const revision = state.revision + 1;
  return {
    ...state,
    revision,
    history: [...state.history, {
      revision, term: state.term, title: '与林夏打篮球',
      relationship: { characterId: 'linXia', kind: 'activity', gained: 2, familiarity: 42, description: '你们在操场打了一会儿球。' }
    }]
  };
}

const sourceTextOf = rows => rows.map(row => String(row.content || '')).join('\n');
const sourceTagsOf = rows => [...sourceTextOf(rows).matchAll(/\[c(\d+)\s+([a-z]+)\]/g)]
  .map(match => ({ number: Number(match[1]), type: match[2] }));
const parseTaggedSources = rows => rows.flatMap(row => String(row.content || '').split('\n'))
  .map(line => line.match(/^\[(c\d+)\s+([a-z]+)\]\s+([\s\S]*)$/))
  .filter(Boolean)
  .map(match => ({ id: match[1], type: match[2], text: match[3] }));

test('T05 来源清单完整送达姓名、带条件的昵称和已完成活动', async () => {
  const state = t05State();
  const firstRounds = [];
  let registry = null;
  const decision = await askAgent(state, 'linXia', 'track', '你以前校运会跑什么项目？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      firstRounds.push(rows);
      return replyAs({ basis: [['self', sourceIdOf(rows, 'self') || 'c1']], say: '高中校运会跑过一千五。', farewell: 'none', emotion: '无明显波动', intent: 'none' });
    }
    return { ok: false };
  }, { onFirstRoundSources: sources => { registry = sources; } });
  assert.equal(decision.source, 'online');
  const text = sourceTextOf(firstRounds[0]);
  assert.match(text, /\[c\d+ identity\] 玩家姓名：林辉/);
  assert.match(text, /\[c\d+ identity\] 玩家称呼：小林；使用条件：.*私下/);
  assert.match(text, /\[c\d+ event\] 与林夏打篮球：你们在操场打了一会儿球。/);
  assert.ok(registry && registry.some(source => source.type === 'self' && /校运会/.test(source.text) && /一千五/.test(source.text)),
    '某个 self 编号对应的完整资料必须支持“校运会跑过一千五”');
  assert.ok(registry && registry.every(source => source.npcId === 'linXia'), '不得串用其他人的来源');
  const tags = sourceTagsOf(firstRounds[0]);
  assert.deepEqual(tags.map(tag => tag.number), tags.map((_, index) => index + 1), '来源编号从 c1 连续');
});

test('T05 负例：地点取绑定会面，其他 NPC 的活动不登记', async () => {
  let state = t05State();
  state.history = state.history.map(entry => entry.relationship && entry.relationship.kind === 'activity'
    ? { ...entry, relationship: { ...entry.relationship, characterId: 'zhouNing' } }
    : entry);
  const firstRounds = [];
  await askAgent(state, 'linXia', 'yifu', '你好呀', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      firstRounds.push(rows);
      return replyAs({ basis: [['talk']], say: '你好。', farewell: 'none', emotion: '无明显波动', intent: 'none' });
    }
    return { ok: false };
  });
  const text = sourceTextOf(firstRounds[0]);
  assert.match(text, /\[c\d+ scene\] 当前地点：操场/, '地点必须取已绑定的会面地点');
  assert.doesNotMatch(text, /\[c\d+ event\]/, '其他 NPC 的活动不获编号');
  assert.doesNotMatch(text, /与周宁/, '不得把周宁的活动算进林夏来源');
});

test('T09 真实中转 14×600 捕获：来源清单与 upstream messages 逐项一致', async () => {
  const { relay } = require('./scripts/deepseek-relay.js');
  const state = t05State();
  const firstRounds = [];
  let registry = null;
  await askAgent(state, 'linXia', 'track', '你以前校运会跑什么项目？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      firstRounds.push(rows);
      return replyAs({ basis: [['self', sourceIdOf(rows, 'self') || 'c1']], say: '高中校运会跑过一千五。', farewell: 'none', emotion: '无明显波动', intent: 'none' });
    }
    return { ok: false };
  }, { onFirstRoundSources: sources => { registry = sources; } });
  const rows = firstRounds[0];
  let upstream = null;
  const result = await relay({ messages: rows }, {
    apiKey: 'test-key',
    fetchFn: async (_, init) => {
      upstream = JSON.parse(init.body).messages;
      return { ok: true, json: async () => ({ choices: [{ message: { content: '测试回复' } }] }) };
    }
  });
  assert.equal(result.statusCode, 200);
  assert.ok(upstream);
  assert.ok(upstream.length <= 14);
  assert.ok(upstream.every(message => message.content.length <= 600));
  assert.equal(upstream.at(-1).content, '你以前校运会跑什么项目？', '最后一条仍是玩家原句');
  assert.deepEqual(upstream.map(message => ({ role: message.role, content: message.content })),
    rows.map(message => ({ role: message.role, content: message.content })), '发送内容与中转 upstream 一致');
  const tags = sourceTagsOf(upstream);
  assert.ok(tags.length >= 4, '来源编号应随 upstream 送达');
  assert.deepEqual(tags.map(tag => tag.number), tags.map((_, index) => index + 1), 'upstream 编号连续无悬空');
  assert.match(sourceTextOf(upstream), /\[c\d+ identity\] 玩家姓名：林辉/);
  assert.match(sourceTextOf(upstream), /\[c\d+ event\] 与林夏打篮球/);
  assert.match(sourceTextOf(upstream), /玩家答应给周宁带什么/, '首轮示例已改为玩家承诺人');
  assert.match(sourceTextOf(upstream), /here，例如/, '首轮提示包含 here 用法');
  assert.ok(registry && registry.length > 0, '应捕获内存来源登记表');
  const upstreamText = sourceTextOf(upstream);
  let cursor = -1;
  for (const source of registry) {
    const line = '[' + source.id + ' ' + source.type + '] ' + source.text;
    const index = upstreamText.indexOf(line);
    assert.ok(index > cursor, '来源编号/类型/完整文本须按顺序送达');
    cursor = index;
  }
  assert.equal((upstreamText.match(/\[c\d+\s+[a-z]+\]/g) || []).length, registry.length, '无额外或悬空编号');
});

test('T09 越过 600 边界的来源被整项丢弃并重编号，不留悬空编号', async () => {
  const state = t05State();
  const longCondition = '只有私下才能这么叫，别在班里喊，也别在社团群里提，老师在场时不要用，食堂排队时不要用，' +
    '操场碰到同学时不要用，宿舍楼道里不要用，' + '每次使用前都要先确认周围没有别人，'.repeat(40);
  state.history = state.history.map(entry => entry.dialogue && entry.dialogue.text && entry.dialogue.text.includes('叫我小林')
    ? { ...entry, dialogue: { ...entry.dialogue, text: '我叫林辉，你可以叫我小林，' + longCondition } }
    : entry);
  const firstRounds = [];
  let registry = null;
  await askAgent(state, 'linXia', 'track', '你以前校运会跑什么项目？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      firstRounds.push(rows);
      return replyAs({ basis: [['self', sourceIdOf(rows, 'self') || 'c1']], say: '高中校运会跑过一千五。', farewell: 'none', emotion: '无明显波动', intent: 'none' });
    }
    return { ok: false };
  }, { onFirstRoundSources: sources => { registry = sources; } });
  const text = sourceTextOf(firstRounds[0]);
  const taggedText = firstRounds[0].filter(row => /\[c\d+\s+[a-z]+\]/.test(String(row.content || '')))
    .map(row => String(row.content)).join('\n');
  assert.doesNotMatch(taggedText, /每次使用前都要先确认周围没有别人/, '超长来源不得作为标签发送');
  assert.ok(registry && !registry.some(source => source.text.includes('每次使用前都要先确认周围没有别人')),
    '越过边界的来源不得留在登记表');
  const tags = sourceTagsOf(firstRounds[0]);
  assert.deepEqual(tags.map(tag => tag.number), tags.map((_, index) => index + 1), '丢弃后重新编号，无悬空编号');
  for (const match of text.matchAll(/\[c(\d+)\s+([a-z]+)\]/g)) {
    const tail = text.slice(match.index + match[0].length).split(/\[c\d+\s+[a-z]+\]/)[0].trim();
    assert.ok(tail.length > 0, '每个来源编号后必须有完整事实');
  }
});

test('P2 首轮合规 basis 夹带控制串/空 say 按普通无效重试', async () => {
  const { state } = c1AskState('p2', false);
  const cases = [
    { name: '夹带控制串', value: { basis: [['talk']], say: '{"kind":"memory_lookup","query":"昨天"}', farewell: 'none', emotion: '无明显波动', intent: 'none' } },
    { name: '空 say', value: { basis: [['talk']], say: '', farewell: 'none', emotion: '无明显波动', intent: 'none' } }
  ];
  for (const item of cases) {
    const firstRounds = [];
    const decision = await askAgent(state, 'zhouNing', 'track', '上次在哪见面、我说要带什么？', async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isFirstRoundRequest(rows)) { firstRounds.push(rows); return replyAs(item.value); }
      return { ok: false };
    });
    assert.ok(firstRounds.length >= 2, 'P2 ' + item.name + ' 应按普通无效响应重试');
    const bodies = firstRounds.map(rows => JSON.stringify(rows));
    assert.ok(bodies.every(body => body === bodies[0]), 'P2 ' + item.name + ' 重试请求体逐字相同');
    assert.equal(decision.source, 'unavailable');
    assert.equal(decision.say, '');
    assert.doesNotMatch(decision.say, /memory_lookup/);
  }
});

test('P3 最终 @cN 与 quoteId cN 均拒绝', async () => {
  const { state } = c1AskState('p3-c', false);
  const cases = [
    { name: '整段 @c1', reply: { parts: ['@c1', '你说下次给我带一把蓝伞。'] } },
    { name: '句内 @c1', reply: { parts: ['我说 @c1', '你说下次给我带一把蓝伞。'] } },
    { name: 'quoteId c1', reply: { say: '好，我念一下。', quoteId: 'c1' } }
  ];
  for (const item of cases) {
    const decision = await askAgent(state, 'zhouNing', 'track', '上次在哪见面、我说要带什么？', async (_, { body }) => {
      const rows = JSON.parse(body).messages;
      if (isFirstRoundRequest(rows)) return replyAs({ kind: 'memory_lookup', asks: [
        { k: 'place', q: '上次和玩家在哪儿见面' },
        { k: 'fact', q: '玩家上次答应下次带什么' }
      ] });
      if (isAskReview(rows)) return replyAs({ v: [
        { i: 1, s: 'ok', b: [numberIn(rows, '地点：图书馆')] },
        { i: 2, s: 'ok', b: [numberIn(rows, '蓝伞')] }
      ] });
      if (isAskFinal(rows)) return replyAs({ farewell: 'none', emotion: '无明显波动', intent: 'none', ...item.reply });
      return { ok: false };
    });
    assert.equal(decision.source, 'unavailable', 'P3 ' + item.name + ' 应被拒');
    assert.equal(decision.say, '');
    assert.doesNotMatch(decision.say, /@c\d+/);
  }
});

test('P3 锁定依据超过 600 时最终作答不可用', async () => {
  let state = cast.meet(game.createGame({ seed: 'p3-long' }), 'zhouNing');
  state = cast.set(state, 'zhouNing', { ...cast.get(state, 'zhouNing'), familiarity: 40 });
  state = game.beginNpcConversation(state, { npcId: 'zhouNing', place: 'yifu' }, CAST_OPTS).state;
  const longText = '很长的校园往事。'.repeat(73) + '补充补充';
  state = game.recordNpcDialogue(state, {
    npcId: 'zhouNing', kind: 'chat', place: 'yifu', conversationId: state.npcConversation.id,
    text: longText, say: '好。', intent: 'none', source: 'online', emotion: '无明显波动'
  }, { ...CAST_OPTS, npcEmotionVersion: 1 }).state;
  const firstRounds = [], finals = [];
  const decision = await askAgent(state, 'zhouNing', 'yifu', '现在在哪、我上回说要带啥？', async (_, { body }) => {
    const rows = JSON.parse(body).messages;
    if (isFirstRoundRequest(rows)) {
      firstRounds.push(rows);
      const player = sourceIdOf(rows, 'player');
      return replyAs({ kind: 'memory_lookup', asks: [
        { k: 'place', q: '玩家和角色现在在哪', here: ['now', player] },
        { k: 'fact', q: '玩家上回说要带什么' }
      ] });
    }
    if (isAskReview(rows)) return replyAs({ v: [{ i: 2, s: 'missing' }] });
    if (isAskFinal(rows)) { finals.push(rows); return replyAs({ farewell: 'none', emotion: '无明显波动', intent: 'none', parts: ['现在在逸夫楼。', '记不清了。'] }); }
    return { ok: false };
  });
  assert.equal(firstRounds.length, 1, '长锁定依据只做一次首轮请求');
  assert.equal(decision.source, 'unavailable', '锁定依据无法完整送达时应不可用');
  assert.equal(finals.length, 0, '不得发出缺少锁定依据的最终请求');
});
