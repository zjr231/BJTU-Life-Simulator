(function (root) {
  'use strict';
  const config = typeof module !== 'undefined' && module.exports ? require('./config.js') : root.CampusConfig;
  const random = typeof module !== 'undefined' && module.exports ? require('./rng.js') : root.CampusRandom;
  const courses = typeof module !== 'undefined' && module.exports ? require('./courses.js') : root.CampusCourses;
  const relationships = typeof module !== 'undefined' && module.exports ? require('./relationships.js') : root.CampusRelationships;
  const characterAgent = typeof module !== 'undefined' && module.exports ? require('./character-agent.js') : root.CampusCharacterAgent;
  const npcCast = typeof module !== 'undefined' && module.exports ? require('./npc-cast.js') : root.CampusNpcCast;
  const npcGame = typeof module !== 'undefined' && module.exports ? require('./npc-game.js') : root.CampusNpcGame;
  const npcSupport = typeof module !== 'undefined' && module.exports ? require('./npc-support.js') : root.CampusNpcSupport;
  const { RULES, FAMILIES, ACTION_EXTRAS, GROWTH_NODES, GROWTH_DIMENSIONS, BUDGET_DIMENSIONS, DEFAULT_BUDGET, BUDGET_CONFIG_VERSION, FITNESS_TIERS, BASKETBALL, TERM_NAMES, BACKGROUNDS, PLACES, ACTIONS, ACTION_INVESTMENTS, EVENTS, EVENT_INVESTMENTS, LEGACY_INVESTMENTS, ENDINGS, TERMINAL_ENDINGS, RANDOM_POOL, CAMPUS_SCHEDULE, RANDOM_CONTEXTS, AI_CHAT, NPC_CHAT, ADVISORIES, RESUME, COMPANIES, POSITIONS } = config;
  const { COURSES, SUBJECTS, QUESTIONS, LEGACY_QUESTIONS, courseById, coursesForTerm, generateExam, generateLibraryStudy, ratingFor, gradeFor } = courses;
  const { LIBRARY_STUDY } = config;
  const CHAIN_NAMES = { project: '项目', club: '社团', internship: '实习' };
  const REQUIREMENT_LABELS = { project: '项目', contest: '竞赛', internship: '前段实习', club: '社团' };
  // 多段实习的间隔：上一段结束后再等几个学期才能申下一段。
  // 取 1（下一学期即可再申）：事件按学期去重，同一学期无法再弹一次实习邀请；
  // 且一学期做完两段实习在时间上也不现实。
  const REAPPLY_GAP = 1;
  const TIER_LABELS = { 1: 'T1 起步', 2: 'T2 进阶', 3: 'T3 顶配' };
  const own = (object, key) => typeof key === 'string' && Object.hasOwn(object, key);
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const clamp = (value, max) => Math.max(0, Math.min(max, value));
  const selectedCoursesOf = (state) => Array.isArray(state.selectedCourses) ? state.selectedCourses : [];
  // Health actions are exempt from fitness-tier scaling; sickness is derived from fitness.
  const HEALTH_ACTIONS = new Set(['exercise', 'gym', 'teamSport', 'soloSport', 'basketball', 'walk', 'rest', 'checkup', 'sickVisit', 'treatment']);
  const ILLNESS_REASON = '身体不适，先去校医院就诊';
  const SICK_LEAVE_ID = 'sickLeave';
  const REWARD_KEYS = ['preparation', 'social', 'mood', 'fitness', 'furtherStudy', 'jobPreparation'];
  const COST_KEYS = ['energy', 'fitnessCost'];
  function familyForSeed(seed) {
    // A separate stream keeps college, courses and existing event RNG unchanged.
    const roll = random.draw(random.create(String(seed) + ':family-budget-v1')).number * FAMILIES.reduce((sum, item) => sum + item.weight, 0);
    let total = 0;
    return FAMILIES.find(item => (total += item.weight) > roll) || FAMILIES.at(-1);
  }
  const PREVIOUS_ALLOWANCES = Object.freeze({ tight: 5200, ordinary: 6000, comfortable: 8000, affluent: 10000 });
  // 保留普通组合优先级，资金不足时依次试极简衣着、极简饮食、两项极简。
  function openingBudget(available) {
    const choices = [
      DEFAULT_BUDGET,
      { ...DEFAULT_BUDGET, clothing: 'minimal' },
      { ...DEFAULT_BUDGET, food: 'minimal' },
      { ...DEFAULT_BUDGET, clothing: 'minimal', food: 'minimal' }
    ];
    for (const choice of choices) {
      const plan = budgetPlan(choice);
      if (plan.costs.total <= available) return plan;
    }
    throw new Error('开学资金不足以预留最低生活预算');
  }
  function startEconomyTerm(state, replayGrants) {
    let economy = state.economy || { version: 2, familyId: familyForSeed(state.rng.seed).id, startTerm: state.term, grants: [] };
    if (economy.grants.some(item => item.term === state.term)) return state;
    if (economy.version === 1) economy = { ...economy, version: 2 };
    const family = FAMILIES.find(item => item.id === economy.familyId);
    // 只在历史重放时使用已发放的旧金额，正常进入下一学期按当前配置拨款。
    const historical = replayGrants?.find(grant => grant.term === state.term);
    const allowance = historical?.allowance === PREVIOUS_ALLOWANCES[family.id] ? historical.allowance : family.termAllowance;
    const defaultPlan = openingBudget(state.money + allowance);
    const livingCost = defaultPlan.costs.total;
    const debtPaid = Math.min(state.cardDebt || 0, Math.max(0, allowance - livingCost));
    const grant = {
      term: state.term, openingMoney: state.money, allowance, livingCost, debtPaid,
      moneyAfter: state.money + allowance - livingCost - debtPaid,
      budget: { ...defaultPlan.selection }, budgetCosts: { ...defaultPlan.costs },
      budgetEffects: { mood: 0, social: 0, energy: 0, fitness: 0 },
      budgetModifiers: { restMultiplier: 1, dormMood: 0, dormSocial: 0 },
      budgetDelta: 0, budgetChosen: false, budgetConfig: BUDGET_CONFIG_VERSION
    };
    return { ...state, money: grant.moneyAfter, cardDebt: (state.cardDebt || 0) - debtPaid, economy: { ...economy, grants: [...economy.grants, grant] } };
  }
  function budgetFor(state) {
    if (!state.economy) return null;
    return { family: FAMILIES.find(item => item.id === state.economy.familyId), grant: state.economy.grants.find(item => item.term === state.term) };
  }
  function budgetPlan(selection) {
    if (!selection || typeof selection !== 'object' || Array.isArray(selection)) return null;
    const keys = Object.keys(BUDGET_DIMENSIONS);
    if (Object.keys(selection).length !== keys.length) return null;
    const items = {};
    const costs = {};
    const effects = { mood: 0, social: 0, energy: 0, fitness: 0 };
    let total = 0;
    for (const key of keys) {
      const dimension = BUDGET_DIMENSIONS[key];
      const tierId = selection[key];
      if (typeof tierId !== 'string') return null;
      const tier = dimension.tiers.find(item => item.id === tierId);
      if (!tier) return null;
      items[key] = tier;
      costs[key] = tier.cost;
      total += tier.cost;
      for (const [attribute, amount] of Object.entries(tier.effects || {})) {
        if (!own(effects, attribute)) return null;
        effects[attribute] += amount;
      }
    }
    costs.total = total;
    const housing = items.housing;
    return {
      selection: { ...selection }, items, costs, effects,
      modifiers: { restMultiplier: housing.restMultiplier || 1, dormMood: housing.dormMood || 0, dormSocial: housing.dormSocial || 0 },
      housing
    };
  }
  function currentGrant(state) {
    return state.economy?.grants.find(grant => grant.term === state.term) || null;
  }
  function activeBudget(state) {
    const grant = currentGrant(state);
    return grant && grant.budget && grant.budgetChosen === true ? budgetPlan(grant.budget) : null;
  }
  function housingFor(state) {
    const plan = activeBudget(state);
    return plan ? plan.housing : null;
  }
  function applyDormEventBonus(state, eventId, effect) {
    const plan = activeBudget(state);
    if (!plan || !BUDGET_DIMENSIONS.housing.dormEvents.includes(eventId)) return effect;
    const adjusted = { ...effect };
    if ((adjusted.mood || 0) > 0) adjusted.mood += plan.modifiers.dormMood;
    if ((adjusted.social || 0) > 0) adjusted.social += plan.modifiers.dormSocial;
    return adjusted;
  }
  function applyHousingActionEffect(state, id, effect) {
    const plan = activeBudget(state);
    if (!plan || id !== 'chat') return effect;
    const adjusted = { ...effect };
    if ((adjusted.social || 0) > 0) adjusted.social += plan.modifiers.dormSocial;
    if ((adjusted.mood || 0) > 0) adjusted.mood += plan.modifiers.dormMood;
    return adjusted;
  }
  function placeFor(state, key) {
    if (!own(PLACES, key)) return null;
    const place = { ...PLACES[key] };
    if (key === 'dorm') {
      const housing = housingFor(state);
      if (housing && housing.placeDescription) place.description = housing.placeDescription;
    }
    return place;
  }
  function placeDescription(state, key) {
    const place = placeFor(state, key);
    return place ? place.description : '';
  }
  function fitnessTier(stateOrValue) {
    const value = typeof stateOrValue === 'number' ? stateOrValue : stateOrValue.fitness;
    return FITNESS_TIERS.find((tier, index) => value >= tier.min && (!FITNESS_TIERS[index + 1] || value < FITNESS_TIERS[index + 1].min)) || FITNESS_TIERS[0];
  }
  function isSick(state) { return fitnessTier(state).id === 'sick'; }
  function fitnessAdjustedEffect(state, effect, actionId = null) {
    const adjusted = { ...effect };
    if (adjusted.emergencyMoney) adjusted.money = Math.min(adjusted.money || 0, state.money);
    const tier = fitnessTier(state);
    if (tier.id === 'sick' || (actionId && HEALTH_ACTIONS.has(actionId))) return adjusted;
    for (const key of REWARD_KEYS) if ((adjusted[key] || 0) > 0) adjusted[key] = Math.round(adjusted[key] * tier.reward);
    for (const key of COST_KEYS) if ((adjusted[key] || 0) > 0) adjusted[key] = Math.round(adjusted[key] * tier.cost);
    return adjusted;
  }
  function validateNickname(value) {
    // 按主流游戏昵称规则：2～12 个字符，只能使用汉字、字母、数字与 · - _，不能全是数字或符号。
    if (typeof value !== 'string' || !value.trim()) return { ok: false, reason: '先填一个昵称吧' };
    const name = value.trim();
    if ([...name].length < 2 || [...name].length > 12) return { ok: false, reason: '昵称需要 2～12 个字符' };
    if (/[\u0000-\u001f\u007f]/.test(name)) return { ok: false, reason: '昵称不能包含控制字符' };
    if (!/^[\p{L}\p{M}\p{Nd}·\-_ ]+$/u.test(name)) return { ok: false, reason: '昵称只能使用汉字、字母、数字和 · - _' };
    if (/^[\p{Nd}]+$/u.test(name)) return { ok: false, reason: '昵称不能全是数字' };
    if (/^[\p{P}\p{S} ]+$/u.test(name)) return { ok: false, reason: '昵称不能全是符号' };
    return { ok: true, value: name };
  }
  function createGame(options = {}) {
    const nickname = validateNickname(options.nickname === undefined ? '北交同学' : options.nickname);
    if (!nickname.ok) throw new Error(nickname.reason);
    const seed = String(options.seed === undefined ? 'campus-default' : options.seed);
    if (!seed.length || seed.length > 64) throw new Error('测试种子长度应为 1～64 个字符');
    const first = random.draw(random.create(seed));
    const background = BACKGROUNDS[Math.floor(first.number * BACKGROUNDS.length)];
    const second = random.draw(first.rng);
    const chains = {};
    for (const id of Object.keys(CHAIN_NAMES)) chains[id] = { status: 'idle', progress: 0, startedTerm: 0, deadline: 0, nextEligibleTerm: 1, reviewAfter: 0 };
    const state = {
      version: RULES.version, rulesVersion: RULES.version, saveFormatVersion: RULES.saveFormatVersion, appVersion: RULES.appVersion,
      nickname: nickname.value, background: { id: background.id, college: background.college, major: background.majors[Math.floor(second.number * background.majors.length)] }, rng: second.rng,
      term: 1, phase: 'playing', revision: 0, processedCommands: [], time: RULES.time, energy: RULES.energy, money: RULES.initialMoney,
      social: RULES.initialSocial, fitness: RULES.initialFitness, mood: RULES.initialMood, preparation: 0, furtherStudy: 0, jobPreparation: 0,
      counts: {}, courses: [], selectedCourses: [], exam: null, history: [], summary: null, pendingEvent: null, eventQueue: [], eventFlags: {}, eventHistory: [], experiences: [], chains, endingOptions: null, result: null, npcChats: {}
    };
    return options.legacyEconomy ? state : startEconomyTerm({ ...state, money: 0 }, options.replayGrants);
  }
  function getAction(state, id, sickVisitVersion = 1) {
    if (!own(ACTIONS, id)) return null;
    const action = { ...ACTIONS[id] };
    if (id === 'sickVisit' && sickVisitVersion === 0) {
      delete action.fitness;
      action.fitnessCost = 1;
    }
    const background = BACKGROUNDS.find((item) => item.id === state.background.id);
    if (background && background.action === id) {
      action.energy = Math.max(0, action.energy - (background.energyDiscount || 0));
      action.preparation = (action.preparation || 0) + (background.preparationBonus || 0);
      action.social = (action.social || 0) + (background.socialBonus || 0);
      action.backgroundBonus = background.bonus;
    }
    // 岗位体能偏移：仅实习投入且当前链挂了带 costs 的岗位时生效（如运维 +2/次）。
    if (id === 'internshipWork' && own(POSITIONS, state.chains?.internship?.positionId || '')) {
      const positionCosts = POSITIONS[state.chains.internship.positionId].costs;
      if (positionCosts && positionCosts.fitness) action.fitnessCost = (action.fitnessCost || 0) + positionCosts.fitness;
    }
    if (Array.isArray(action.incomeByAverage)) {
      const average = averageGrade(state);
      const tier = action.incomeByAverage.find(item => average >= item.min);
      action.income = tier ? tier.income : 0;
    }
    return action;
  }
  function averageGrade(state) { return state.courses.length ? state.courses.reduce((sum, item) => sum + item.grade, 0) / state.courses.length : 0; }
  function economySummary(state) {
    const grant = currentGrant(state);
    let earned = 0;
    let spent = 0;
    for (const entry of state.history) {
      if (entry.term !== state.term || entry.command?.operation === 'chooseBudget') continue;
      const delta = entry.changes?.money || 0;
      if (delta > 0) earned += delta;
      else if (delta < 0) spent += -delta;
      earned += entry.cardDebtPaid || 0;
    }
    const allowance = grant?.allowance || 0;
    const budget = grant?.livingCost || 0;
    return {
      term: state.term, opening: grant?.openingMoney || 0, allowance, budget, earned, spent,
      net: allowance - budget + earned - spent, balance: state.money, debt: state.cardDebt || 0
    };
  }
  function economyTag(state) {
    const earnedTotal = state.history.reduce((sum, entry) => {
      if (entry.command?.operation === 'chooseBudget') return sum;
      return sum + Math.max(0, entry.changes?.money || 0) + (entry.cardDebtPaid || 0);
    }, 0);
    if ((state.cardDebt || 0) > 0) return { id: 'debt', label: '待还清' };
    if (earnedTotal >= 8000) return { id: 'independent', label: '经济独立' };
    if (state.term >= 6 && state.money < 500) return { id: 'paycheck', label: '月光' };
    return { id: 'steady', label: '收支平稳' };
  }
  function basketballReward(hits) {
    let tier = BASKETBALL.rewards[0];
    for (const item of BASKETBALL.rewards) if (hits >= item.minHits) tier = item;
    return { ...tier, hits, score: hits * BASKETBALL.pointsPerHit };
  }
  function previewChanges(state, effect) {
    const fitnessBase = state.fitness + (effect.fitness || 0) - (effect.fitnessCost || 0);
    const fitnessTarget = effect.fitnessFloor === undefined ? fitnessBase : Math.max(fitnessBase, effect.fitnessFloor);
    const changes = {
      time: effect.time ? -effect.time : 0, energy: clamp(state.energy - (effect.energy || 0) + (effect.recovery || 0), 100) - state.energy,
      money: (effect.income || 0) - (effect.money || 0) - Math.min(state.cardDebt || 0, effect.income || 0), preparation: clamp(state.preparation + (effect.preparation || 0), 100) - state.preparation,
      social: clamp(state.social + (effect.social || 0), 100) - state.social, fitness: clamp(fitnessTarget, 100) - state.fitness,
      mood: clamp(state.mood + (effect.mood || 0), 100) - state.mood,
      furtherStudy: clamp(state.furtherStudy + (effect.furtherStudy || 0), 100) - state.furtherStudy,
      jobPreparation: clamp(state.jobPreparation + (effect.jobPreparation || 0), 100) - state.jobPreparation
    };
    for (const key of REWARD_KEYS) changes[key] = npcSupport.round(changes[key]);
    return changes;
  }
  function resourceCheck(state, effect) {
    for (const [key, label] of [['time', '时间'], ['energy', '精力'], ['money', '钱包']]) {
      if (state[key] < (effect[key] || 0)) return { ok: false, reason: label + '不够：需要 ' + effect[key] + '，现在剩 ' + state[key] };
    }
    if ((effect.fitnessCost || 0) > state.fitness) return { ok: false, reason: '体能不够：需要 ' + effect.fitnessCost + '，现在剩 ' + state.fitness };
    if (effect.minFitness && state.fitness < effect.minFitness) return { ok: false, reason: '体能需要达到 ' + effect.minFitness };
    return { ok: true, reason: '' };
  }
  function getActionInvestment(state, id, legacyClassroom = false) {
    if (!own(ACTION_INVESTMENTS, id)) return null;
    const original = !state.economy && ['work', 'internshipWork'].includes(id) ? LEGACY_INVESTMENTS.actions[id] : ACTION_INVESTMENTS[id];
    const profile = { ...original, rewards: { ...original.rewards }, tiers: original.tiers.map(tier => ({ ...tier })) };
    // 旧课堂命令以 30 记录高档投入。只在重放和校验旧记录时恢复原档位。
    if (id === 'study' && legacyClassroom) {
      const deep = profile.tiers.find(tier => tier.id === 'deep');
      profile.max = deep.amount = 30;
      delete deep.curveAmount;
      delete deep.rewardMultiplier;
    }
    if (!state.economy) delete profile.fixedIncome;
    // 岗位化实习内容：三档按钮名与日薪按岗位显示（三期）；无岗位的旧链保持通用文案与默认日薪。
    const position = id === 'internshipWork' && own(POSITIONS, state.chains?.internship?.positionId || '') ? POSITIONS[state.chains.internship.positionId] : null;
    if (position) profile.tiers = profile.tiers.map((tier, index) => ({ ...tier, label: position.workPlans[index], income: position.wages[index] }));
    const action = getAction(state, id);
    const discount = original.resource === 'energy' ? ACTIONS[id].energy - action.energy : 0;
    if (discount) {
      for (const key of ['min', 'max', 'default', 'h']) profile[key] = Math.max(1, profile[key] - discount);
      profile.timeEffortOffset = discount;
      for (const tier of profile.tiers) tier.amount = Math.max(1, tier.amount - discount);
    }
    for (const key of Object.keys(profile.rewards)) profile.rewards[key] += 3 * ((action[key] || 0) - (ACTIONS[id][key] || 0));
    const plan = activeBudget(state);
    if (plan && id === 'rest') {
      profile.rewards.recovery *= plan.modifiers.restMultiplier;
      profile.rewards.fitness *= plan.modifiers.restMultiplier;
    }
    return profile;
  }
  function previewActionInvestment(state, id, requestedAmount, sickVisitVersion = 1, legacyClassroom = false) {
    const profile = getActionInvestment(state, id, legacyClassroom);
    if (!profile) return null;
    const amount = requestedAmount === undefined ? profile.default : requestedAmount;
    const check = investmentCheck(profile, amount);
    if (!check.ok) return check;
    const curve = investmentCurve(profile, amount);
    const adjusted = fitnessAdjustedEffect(state, investmentEffect(getAction(state, id, sickVisitVersion), profile, amount, curve.mean, curve.q), id);
    const effect = id === 'chat' ? applyHousingActionEffect(state, id, adjusted) : adjusted;
    return { ok: true, amount, effect: applyGrowthEffect(state, id, effect), level: investmentLevel(profile, amount) };
  }
  // 养成加成的收益键；recovery 在 previewChanges 中映射为精力恢复，账目里记作 energy。
  const GROWTH_BONUS_KEYS = ['energy', 'mood', 'fitness', 'social', 'preparation', 'furtherStudy', 'jobPreparation'];
  const GROWTH_ENTRY_KEYS = ['energy', 'mood'];
  function isActionEntry(entry) {
    return own(ACTIONS, entry.action) && ['executeAction', 'submitLibraryStudy', 'completeBasketball', 'resolveNpcProposal', 'resolveZhouNingProposal'].includes(entry.command.operation);
  }
  function growthActionUses(state, actions, purchased, term) {
    return state.history.filter(entry => isActionEntry(entry) && actions.includes(entry.action)
      && (!purchased || entry.revision > purchased.revision) && (term === undefined || entry.term === term)).length;
  }
  function growthActionCount(state, actionId, purchased, term) {
    return growthActionUses(state, [actionId], purchased, term);
  }
  function growthRests(state, purchased, term) {
    return growthActionCount(state, 'rest', purchased, term);
  }
  function growthRequirements(state, id) {
    if (!own(GROWTH_NODES, id)) return [];
    const prereq = GROWTH_NODES[id].prereq || {};
    return [
      ...(prereq.minTerm ? [{ type: 'term', label: '第 ' + prereq.minTerm + ' 学期开始开放', current: state?.term || 0, target: prereq.minTerm }] : []),
      ...(prereq.nodes || []).map(nodeId => ({ type: 'node', id: nodeId, label: '持有' + GROWTH_NODES[nodeId].title, current: state?.growth?.purchased[nodeId] ? 1 : 0, target: 1 })),
      ...Object.entries(prereq.actionCounts || {}).map(([actionId, target]) => ({ type: 'action', id: actionId, label: '累计' + (actionId === 'rest' ? '休息' : ACTIONS[actionId].title), current: state ? growthActionCount(state, actionId) : 0, target }))
    ].map(item => ({ ...item, met: item.current >= item.target }));
  }
  function nodeTermStartBonuses(node) {
    const bonuses = {};
    for (const item of node.effects) {
      if (item.kind !== 'termStart') continue;
      for (const [key, amount] of Object.entries(item.bonuses)) bonuses[key] = (bonuses[key] || 0) + amount;
    }
    return bonuses;
  }
  function growthAvailability(state, id) {
    if (!own(GROWTH_NODES, id)) return { ok: false, reason: '未知养成节点' };
    if (!state) return { ok: false, reason: '入学后可以开始校园养成' };
    if (state.growth?.purchased[id]) return { ok: false, reason: '本局已经拥有，无需重复购买' };
    if (state.phase !== 'playing') return { ok: false, reason: '请先完成当前事件、考试或学期结算' };
    if (isSick(state)) return { ok: false, reason: ILLNESS_REASON };
    const grant = currentGrant(state);
    if (grant?.budget && !grant.budgetChosen) return { ok: false, reason: '请先确认本学期生活预算' };
    const node = GROWTH_NODES[id];
    if (node.effects.some(item => item.kind === 'termStart') && state.term === RULES.terms) return { ok: false, reason: '已是最后一学期，没有后续开学收益' };
    const missing = growthRequirements(state, id).find(item => !item.met);
    if (missing) {
      if (missing.type === 'term') return { ok: false, reason: missing.label };
      if (missing.type === 'node') return { ok: false, reason: '需要先' + missing.label };
      return { ok: false, reason: '需要累计完成 ' + missing.target + ' 次' + missing.label.slice(2) + '（当前 ' + missing.current + ' 次）' };
    }
    if (state.money < node.price) return { ok: false, reason: '余额不足，还差 ' + (node.price - state.money) + ' 元' };
    return { ok: true };
  }
  function growthStatus(state) {
    const purchased = state?.growth?.purchased || {};
    const nodes = Object.values(GROWTH_NODES).map(node => {
      const record = purchased[node.id] || null;
      const check = growthAvailability(state, node.id);
      const perTermItems = node.effects.filter(item => item.kind === 'action' && item.perTerm);
      const restItem = node.effects.find(item => item.kind === 'action' && item.actions.includes('rest'));
      const openingBonuses = nodeTermStartBonuses(node);
      // 兼容字段：requiredRests / openingEnergy / restsPerTerm / remainingRests 供旧界面与既有测试使用。
      return { ...node, purchased: record, available: check.ok, reason: check.reason || '', requirements: growthRequirements(state, node.id),
        requiredRests: node.prereq?.actionCounts?.rest, openingEnergy: openingBonuses.energy,
        restsPerTerm: restItem?.perTerm,
        remainingUses: perTermItems.length && record ? Math.min(...perTermItems.map(item => Math.max(0, item.perTerm - growthActionUses(state, item.actions, record, state.term)))) : null,
        remainingRests: restItem && record && restItem.perTerm ? Math.max(0, restItem.perTerm - growthActionCount(state, 'rest', record, state.term)) : null };
    });
    return { nodes, ownedCount: nodes.filter(node => node.purchased).length,
      totalSpent: nodes.filter(node => node.purchased).reduce((sum, node) => sum + node.price, 0),
      restCount: state ? growthRests(state) : 0 };
  }
  function applyGrowthEffect(state, id, effect) {
    const purchased = state.growth?.purchased;
    if (!purchased) return effect;
    const adjusted = { ...effect };
    for (const node of Object.values(GROWTH_NODES)) {
      const record = purchased[node.id];
      if (!record) continue;
      for (const item of node.effects) {
        if (item.kind !== 'action' || !item.actions.includes(id)) continue;
        if (item.perTerm !== undefined && growthActionUses(state, item.actions, record, state.term) >= item.perTerm) continue;
        for (const [key, amount] of Object.entries(item.bonuses)) adjusted[key] = (adjusted[key] || 0) + amount;
      }
    }
    return adjusted;
  }
  function purchaseGrowth(state, id, options = {}) {
    const command = commandCheck(state, options, 'purchaseGrowth:' + id);
    if (!command.ok) return command;
    const check = growthAvailability(state, id);
    if (!check.ok) return { ...check, state };
    const node = GROWTH_NODES[id];
    const changes = { money: -node.price };
    const growth = { version: 1, purchased: { ...(state.growth?.purchased || {}), [id]: { term: state.term, revision: state.revision + 1 } } };
    return commit(state, { ...state, money: state.money - node.price, growth }, { operation: 'purchaseGrowth', id },
      { action: 'purchaseGrowth', title: '添置' + node.title, changes }, command.commandId);
  }
  function availability(state, id, requestedAmount, positionId, legacyStudyLimit = false, sickVisitVersion = 1, legacyClassroom = false) {
    if (!own(ACTIONS, id)) return { ok: false, reason: '未知行动' };
    if (activeMilitary(state)) return { ok: false, reason: '请先完成军训汇演，再安排其他行动' };
    if (state.phase === 'eventPending') return { ok: false, reason: '请先处理当前事件' };
    if (state.phase !== 'playing') return { ok: false, reason: '现在这个阶段还不能行动' };
    const baseAction = getAction(state, id, sickVisitVersion);
    if (isSick(state) && id !== 'treatment') return { ok: false, reason: ILLNESS_REASON };
    if (baseAction.requiresGrowth && !state.growth?.purchased[baseAction.requiresGrowth]) return { ok: false, reason: '请先在校园养成中购买' + GROWTH_NODES[baseAction.requiresGrowth].title };
    if (baseAction.experience && state.experiences.some(item => item.type === baseAction.experience)) return { ok: false, reason: '本局已经完成' + baseAction.experienceTitle + '，可在简历中查看' };
    if (baseAction.requiresExperience && !state.experiences.some(item => item.type === baseAction.requiresExperience)) return { ok: false, reason: '需要先完成' + (baseAction.requiresExperienceTitle || '相关经历') };
    if (baseAction.oncePerRun && state.history.some(entry => entry.command?.operation === 'executeAction' && entry.command.id === id)) return { ok: false, reason: '本局已经领取过这项收入' };
    if (baseAction.sickOnly && !isSick(state)) return { ok: false, reason: '现在身体没有不适，不需要就诊' };
    const profile = getActionInvestment(state, id);
    if (!profile && requestedAmount !== undefined) return { ok: false, reason: '这个行动不需要设置投入' };
    const preview = profile && previewActionInvestment(state, id, requestedAmount, sickVisitVersion, legacyClassroom);
    if (preview && !preview.ok) return preview;
    const action = preview ? preview.effect : fitnessAdjustedEffect(state, baseAction, id);
    if (action.minTerm && state.term < action.minTerm) return { ok: false, reason: '第 ' + action.minTerm + ' 学期开始开放' };
    if (action.maxTerm && state.term > action.maxTerm) return { ok: false, reason: '这一轮的申请时间已经过了' };
    if (action.autumnOnly && state.term % 2 === 0) return { ok: false, reason: '社团招新在秋季学期开放' };
    const limit = id === 'selfStudy' && legacyStudyLimit ? LIBRARY_STUDY.legacyLimit : action.limit;
    if (limit && (state.counts[id] || 0) >= limit) return { ok: false, reason: '这学期已经安排满这么多次了' };
    if (action.minPreparation && state.preparation < action.minPreparation) return { ok: false, reason: '本学期学习进度需要达到 ' + action.minPreparation };
    if (action.minAverage && averageGrade(state) < action.minAverage) return { ok: false, reason: '已结算平均成绩需要达到 ' + action.minAverage };
    if (action.chain) {
      const chain = state.chains[action.chain];
      if (action.kind === 'apply') {
        // 多段实习：completed 后隔一学年可再申（nextEligibleTerm 只服务 idle/deferred 路径）。
        const reapply = action.chain === 'internship' && chain.status === 'completed'
          && state.term >= lastExperienceTerm(state, 'internship') + REAPPLY_GAP;
        if (!['idle', 'deferred'].includes(chain.status) && !reapply) {
          // 实习完成后的重复申请给出台阶提示（精确到可再申的学期），而不是笼统的"这条事件链已完成"。
          if (action.chain === 'internship' && chain.status === 'completed') {
            if (positionId !== undefined) return positionAvailability(state, positionId);
            return { ok: false, reason: '第 ' + (lastExperienceTerm(state, 'internship') + REAPPLY_GAP) + ' 学期可再次申请下一段实习' };
          }
          return { ok: false, reason: chain.status === 'completed' ? '这条事件链已完成' : '当前不能再次申请' };
        }
        if (reapply && state.term > action.maxTerm) return { ok: false, reason: '这一轮的申请时间已经过了' };
        if (!reapply && state.term < chain.nextEligibleTerm) return { ok: false, reason: '第 ' + chain.nextEligibleTerm + ' 学期可再次申请' };
      }
      if (action.kind === 'work' && chain.status !== 'active') return { ok: false, reason: '请先申请并接受邀请' };
      // 实习按累计投入判定，达标后仍可继续投入（拿日薪，每学期 limit 2 管阀门）；项目/社团仍是两次投入。
      if (action.kind === 'work' && action.chain !== 'internship' && chain.progress >= 2) return { ok: false, reason: '两次投入都完成了，等成果确认' };
    }
    if (action.kind === 'apply' && id === 'applyInternship' && positionId !== undefined) {
      const position = positionAvailability(state, positionId);
      if (!position.ok) return position;
    }
    if (action.preparation && !action.chain && state.preparation >= 100) return { ok: false, reason: '本学期学习进度已满' };
    const check = resourceCheck(state, action);
    if (!check.ok) return check;
    if (!action.chain && !action.minigame && !action.experience && !action.growthProgress && !Object.values(previewChanges(state, action)).some((value) => value > 0)) return { ok: false, reason: '这项行动的收益已经到头了' };
    return { ok: true, reason: '' };
  }
  function getActionExtra(id) {
    return Object.values(ACTION_EXTRAS).find(extra => extra.actions.includes(id)) || null;
  }
  function extraBonuses(state, changes, extra) {
    return Object.fromEntries(Object.entries(extra.bonuses).map(([key, amount]) => [key, npcSupport.round(Math.max(0, Math.min(amount, 100 - state[key] - changes[key])))]));
  }
  function actionExtraAvailability(state, id, investment, extraId, sickVisitVersion = 1, legacyClassroom = false) {
    const baseCheck = availability(state, id, investment, undefined, false, sickVisitVersion, legacyClassroom);
    if (!baseCheck.ok) return baseCheck;
    const extra = getActionExtra(id);
    if (!extra || extraId !== extra.id) return { ok: false, reason: '这个行动没有这项可选消费' };
    const used = state.history.filter(entry => entry.term === state.term && entry.extra?.id === extra.id && entry.extra.price > 0).length;
    if (used >= extra.limit) return { ok: false, reason: extra.title + '本学期已购买 ' + extra.limit + ' 次' };
    const effect = previewActionInvestment(state, id, investment, sickVisitVersion, legacyClassroom)?.effect || fitnessAdjustedEffect(state, getAction(state, id, sickVisitVersion), id);
    const check = resourceCheck(state, { ...effect, money: (effect.money || 0) + extra.price });
    if (!check.ok) return check;
    const bonuses = extraBonuses(state, previewChanges(state, effect), extra);
    if (!Object.values(bonuses).some(amount => amount > 0)) return { ok: false, reason: '本次预计已达到属性上限，无需额外购买' };
    return { ok: true, reason: '', extra, used };
  }
  function applyChanges(state, changes, effect = {}) {
    const next = { ...state };
    for (const [key, value] of Object.entries(changes)) next[key] = REWARD_KEYS.includes(key) ? npcSupport.round(next[key] + value) : next[key] + value;
    const debtPaid = Math.min(state.cardDebt || 0, effect.income || 0);
    if (debtPaid) next.cardDebt = state.cardDebt - debtPaid;
    return next;
  }
  function instanceFor(state, id) { return { id, term: state.term, instanceId: (EVENTS[id].chain || 'daily') + ':' + id + ':' + state.term }; }
  function activeMilitary(state) {
    return ['playing', 'eventPending'].includes(state.phase)
      && state.eventHistory.some(entry => entry.term === state.term && entry.event === 'military1' && ['join', 'tug', 'choir'].includes(entry.choice))
      && !state.eventHistory.some(entry => entry.term === state.term && entry.event === 'military2');
  }
  function resumeRequiredEvents(state) {
    return activeMilitary(state) ? attachEvents(state, 'restore') : state;
  }
  function getTermStage(state) {
    const elapsed = RULES.time - state.time;
    return elapsed <= 4 ? '学期初' : elapsed < 9 ? '学期中' : '学期末';
  }
  function attachEvents(state, triggerAction, relationshipTrigger = false) {
    if (!['playing', 'eventPending'].includes(state.phase)) return state;
    if (activeMilitary(state)) {
      const followup = instanceFor(state, 'military2');
      const waiting = [...(state.pendingEvent ? [state.pendingEvent] : []), ...state.eventQueue]
        .filter(item => !['military1', 'military2'].includes(item.id) && !state.eventFlags[item.instanceId]);
      return { ...state, phase: 'eventPending', pendingEvent: followup,
        eventQueue: waiting.filter((item, index) => waiting.findIndex(other => other.instanceId === item.instanceId) === index) };
    }
    // Old saves can contain several optional campus events queued by one action.
    // Keep the visible event and required chain/condition events; reschedule the
    // not-yet-shown optional events on a later action in their valid time window.
    let next = { ...state, eventQueue: state.eventQueue.filter(item => !own(CAMPUS_SCHEDULE, item.id) && !RANDOM_POOL.includes(item.id)) };
    const enqueue = (id) => {
      const instance = instanceFor(next, id);
      if (!next.eventFlags[instance.instanceId] && next.pendingEvent?.instanceId !== instance.instanceId && !next.eventQueue.some((item) => item.instanceId === instance.instanceId)) next.eventQueue.push(instance);
    };
    const did = (event, choice, termsAgo) => next.eventHistory.some((entry) => entry.event === event && (choice === undefined || entry.choice === choice) && (termsAgo === undefined || entry.term === next.term - termsAgo));
    const lastEventIndex = (event, choice) => {
      for (let index = next.eventHistory.length - 1; index >= 0; index--) {
        const entry = next.eventHistory[index];
        if (entry.event === event && (choice === undefined || entry.choice === choice)) return index;
      }
      return -1;
    };
    const lastPocket = lastEventIndex('card', 'pocket');
    const lastTrace = lastEventIndex('cardTrace');
    const tracePending = next.pendingEvent?.id === 'cardTrace' || next.eventQueue.some((item) => item.id === 'cardTrace');
    if (lastPocket > lastTrace && !tracePending && (triggerAction === 'newTerm' || next.term === 8)) enqueue('cardTrace');
    const isAction = own(ACTIONS, triggerAction);
    const countsForSchedule = entry => ['executeAction', 'submitLibraryStudy'].includes(entry.command.operation);
    const termActions = next.history.filter(entry => countsForSchedule(entry) && entry.term === next.term).length + (isAction ? 1 : 0);
    const elapsed = RULES.time - next.time;
    const season = next.term % 2 === 1 ? 'autumn' : 'spring';
    const inWindow = rule => (!rule.terms || rule.terms.includes(next.term)) && (!rule.season || rule.season === season)
      && elapsed >= (rule.minElapsed || 0) && elapsed <= (rule.maxElapsed ?? RULES.time);
    const actionsAfter = eventId => {
      let count = isAction ? 1 : 0;
      for (let index = next.history.length - 1; index >= 0; index--) {
        const entry = next.history[index];
        if (entry.term !== next.term) continue;
        if (entry.command.operation === 'submitEventChoice' && entry.event === eventId) return count;
        if (countsForSchedule(entry)) count++;
      }
      return 0;
    };
    // Only new commands opt into the first-self-study encounter; historical
    // commands must retain their original event order and RNG consumption.
    if (relationshipTrigger && triggerAction === 'selfStudy' && !relationships.read(next).introSeen) {
      next = { ...next, relationships: { ...relationships.read(next), introSeen: true } };
      enqueue('zhouNingMeet');
    }
    if (isAction && triggerAction === 'aquariumVolunteer' && !npcCast.get(next, 'yuZhiwei') && !did('aquariumVolunteerMeet')) enqueue('aquariumVolunteerMeet');
    const yuZhiwei = npcCast.get(next, 'yuZhiwei');
    if (isAction && yuZhiwei && yuZhiwei.familiarity >= 100 && !yuZhiwei.romance) enqueue('yuZhiweiConfession');
    if (isAction && yuZhiwei?.romance?.status === 'dating' && !did('yuZhiweiDate')) enqueue('yuZhiweiDate');
    if (next.mood < RULES.lowMood) enqueue('roommateCare');
    for (const [id, chain] of Object.entries(next.chains)) {
      if (triggerAction === 'apply' + id[0].toUpperCase() + id.slice(1)) enqueue(id + 'Offer');
      // 实习：累计投入达到岗位门槛时弹「十字路口」（只弹一次，continue 后 milestoneSeen 挡住）。
      if (id === 'internship') {
        if (next.chains.internship.status === 'active' && !chain.milestoneSeen && internshipRequirementMet(next)) enqueue('internshipMilestone');
      } else if (chain.status === 'active' && chain.progress === 2 && next.term >= chain.reviewAfter && (id === 'club' || next.term > chain.startedTerm)) {
        enqueue(id + 'Review');
      }
    }
    if (next.term >= 2 && next.courses.length && next.courses.at(-1).term === next.term - 1 && !next.courses.at(-1).passed) enqueue('retake');
    // Choosing an event option never starts another optional campus event.
    // Required low-mood/fitness and player-requested project/club/internship
    // events retain their existing queue and priority behaviour.
    if ((isAction || triggerAction === 'newTerm') && !next.pendingEvent && !next.eventQueue.length) {
      const eligible = Object.keys(CAMPUS_SCHEDULE).filter(id => {
        const rule = CAMPUS_SCHEDULE[id];
        return inWindow(rule) && (isAction || id === 'ticket2') && (!rule.actions || rule.actions.includes(triggerAction)) && termActions >= (rule.minActions || 0)
          && !did(id, undefined, 0) && (!rule.unless || !did(rule.unless)) && (!rule.flag || next.eventFlags[rule.flag])
          && (!rule.after || did(...rule.after)) && (!rule.actionGap || actionsAfter(rule.after[0]) >= rule.actionGap);
      }).sort((a, b) => EVENTS[a].priority - EVENTS[b].priority);
      if (eligible.length) enqueue(eligible[0]);
    }
    const rollKey = 'randomCampusRoll:' + next.term;
    const pool = isAction ? RANDOM_POOL.filter(id => RANDOM_CONTEXTS[id].actions.includes(triggerAction) && inWindow(RANDOM_CONTEXTS[id])) : [];
    if (pool.length && !next.pendingEvent && !next.eventQueue.length && !next.eventFlags[rollKey]) {
      const rolled = random.draw(next.rng);
      next = { ...next, rng: rolled.rng, eventFlags: { ...next.eventFlags, [rollKey]: true } };
      if (rolled.number < 0.35) {
        enqueue(pool[Math.min(pool.length - 1, Math.floor((rolled.number / 0.35) * pool.length))]);
      }
    }
    next.eventQueue.sort((a, b) => EVENTS[a.id].priority - EVENTS[b.id].priority || a.instanceId.localeCompare(b.instanceId));
    if (!next.pendingEvent && next.eventQueue.length) next = { ...next, pendingEvent: next.eventQueue[0], eventQueue: next.eventQueue.slice(1) };
    next.phase = next.pendingEvent ? 'eventPending' : 'playing';
    return next;
  }
  function commandCheck(state, options, operation) {
    const commandId = options.commandId === undefined ? 'rule:' + (state.revision + 1) + ':' + operation : options.commandId;
    if (typeof commandId !== 'string' || !commandId.length || commandId.length > 128) return { ok: false, reason: '无效的操作编号', state };
    if (state.processedCommands.includes(commandId)) return { ok: false, reason: '这次操作已经提交', state };
    if (options.expectedRevision !== undefined && options.expectedRevision !== state.revision) return { ok: false, reason: '状态已更新，请刷新当前操作面板', state };
    if (operation !== 'finishLibraryStudy' && pendingLibraryStudy(state)) return { ok: false, reason: '请先结束本次自习回顾', state };
    return { ok: true, commandId };
  }
  function stateBrief(state) { return { term: state.term, phase: state.phase, time: state.time, energy: state.energy, money: state.money, preparation: state.preparation, pendingEvent: state.pendingEvent?.instanceId || null, rngCalls: state.rng.calls }; }
  function commit(state, next, command, entry, commandId) {
    const revision = state.revision + 1;
    const log = { ...entry, term: state.term, revision, commandId, command, before: stateBrief(state), after: stateBrief(next) };
    let committed = { ...next, appVersion: RULES.appVersion, revision, processedCommands: [...state.processedCommands, commandId], history: [...state.history, log] };
    if (command.operation === 'finishLibraryStudy' || command.npcCastVersion === 1 && ['executeAction', 'completeBasketball', 'submitEventChoice', 'runNpcStory', 'resolveNpcProposal'].includes(command.operation)) committed = api.planNpcDirector(committed);
    return { ok: true, state: committed, changes: entry.changes, summary: next.summary, entry: log };
  }
  function executeAction(state, id, options = {}) {
    const command = commandCheck(state, options, 'action:' + id);
    if (!command.ok) return command;
    const multi = [1, 2].includes(options.npcCastVersion);
    if (options.npcCastVersion !== undefined && ![0,1,2].includes(options.npcCastVersion)) return { ok:false, reason:'人物调度版本无效', state };
    const characterVersion = options.characterVersion || 0;
    const supportVersion = options.npcSupportVersion ?? 0;
    const sickVisitVersion = options.sickVisitVersion ?? 1;
    const legacyClassroom = id === 'study' && options.legacyClassroom === true;
    const npcOptions = { place: options.invitePlace, legacyStudyLimit: options.legacyStudyLimit, sickVisitVersion, legacyClassroom };
    if (id === 'sickVisit' && ![0, 1].includes(sickVisitVersion)) return { ok: false, reason: '开药规则版本无效', state };
    if (![0, 1].includes(supportVersion)) return { ok: false, reason: '人物辅助规则版本无效', state };
    if (![0, 2].includes(characterVersion)) return { ok: false, reason: '人物同行规则版本无效', state };
    const check = multi && options.companionId ? api.npcAvailability(state, options.companionId, id, options.investment, npcOptions)
      : options.companionId === 'zhouNing' && characterVersion === 2 ? companionAvailability(state, id, options.investment, options.legacyStudyLimit, sickVisitVersion, legacyClassroom)
      : availability(state, id, options.investment, options.positionId, options.legacyStudyLimit, sickVisitVersion, legacyClassroom);
    if (!check.ok) return { ...check, state };
    const relationshipVersion = options.relationshipVersion ?? (multi || options.companionId ? 1 : 0);
    if (![0, 1].includes(relationshipVersion)) return { ok: false, reason: '人物关系规则版本无效', state };
    const companion = options.companionId;
    if (companion !== undefined) {
      if (multi ? !npcCast.get(state, companion) || characterVersion !== 2 || supportVersion !== 1 : companion !== 'zhouNing' || relationshipVersion !== 1 || (characterVersion !== 2 && id !== 'selfStudy')) return { ok: false, reason: '这个同行安排不可用', state };
      const together = multi ? api.npcAvailability(state, companion, id, options.investment, npcOptions) : characterVersion === 2 ? companionAvailability(state, id, options.investment, options.legacyStudyLimit, sickVisitVersion, legacyClassroom) : zhouNingAvailability(state, 'study', options.investment, 0, options.legacyStudyLimit);
      if (!together.ok) return { ...together, state };
    }
    if (getAction(state, id).minigame) return { ok: false, reason: '这项行动需要先完成小游戏', state };
    if (id === 'applyInternship' && !own(POSITIONS, options.positionId || '')) return { ok: false, reason: '请先在岗位库中选择一个岗位', state };
    let extra;
    if (options.extra !== undefined) {
      const extraCheck = actionExtraAvailability(state, id, options.investment, options.extra, sickVisitVersion, legacyClassroom);
      if (!extraCheck.ok) return { ...extraCheck, state };
      extra = extraCheck.extra;
    }
    const profile = getActionInvestment(state, id, legacyClassroom);
    let action = getAction(state, id, sickVisitVersion);
    let rng = state.rng;
    let investment;
    let support;
    if (profile) {
      const preview = previewActionInvestment(state, id, options.investment, sickVisitVersion, legacyClassroom);
      const curve = investmentCurve(profile, preview.amount);
      const drawn = random.draw(state.rng);
      rng = drawn.rng;
      const factor = curve.factor(drawn.number);
      action = investmentEffect(action, profile, preview.amount, factor, curve.q);
      if (!supportVersion && companion && characterVersion === 2) for (const [key, value] of Object.entries(relationships.activityBonus(state, id))) action[key] = (action[key] || 0) + value;
      else if (!supportVersion && companion) action.preparation = (action.preparation || 0) + relationships.studyBonus(relationships.read(state).zhouNing.familiarity);
      const rawAction = action;
      action = fitnessAdjustedEffect(state, action, id);
      if (supportVersion) ({ effect: action, support } = npcSupport.resolve(state, action, fitnessAdjustedEffect({ ...state, fitness: 50 }, rawAction, id), id, multi ? companion || false : !!companion));
      investment = describeInvestment(profile, preview, factor, curve.mean, action);
    } else {
      if (!supportVersion && companion && characterVersion === 2) for (const [key, value] of Object.entries(relationships.activityBonus(state, id))) action[key] = (action[key] || 0) + value;
      const rawAction = action;
      action = fitnessAdjustedEffect(state, action, id);
      if (supportVersion) ({ effect: action, support } = npcSupport.resolve(state, action, fitnessAdjustedEffect({ ...state, fitness: 50 }, rawAction, id), id, multi ? companion || false : !!companion));
    }
    if (id === 'chat') action = applyHousingActionEffect(state, id, action);
    const baseChanges = previewChanges(state, action);
    action = applyGrowthEffect(state, id, action);
    const changes = previewChanges(state, action);
    // energy/mood 两键恒输出（既有测试钉死形状），其余键仅在有加成时出现。
    const growthBonuses = { energy: changes.energy - baseChanges.energy, mood: npcSupport.round(changes.mood - baseChanges.mood) };
    for (const key of GROWTH_BONUS_KEYS.slice(2)) if (npcSupport.round(changes[key] - baseChanges[key])) growthBonuses[key] = npcSupport.round(changes[key] - baseChanges[key]);
    let extraRecord;
    if (extra) {
      // Apply a small absolute bonus after fitness scaling; never amplify it again.
      const bonuses = extraBonuses(state, changes, extra);
      const purchased = Object.values(bonuses).some(amount => amount > 0);
      const price = purchased ? extra.price : 0;
      changes.money -= price;
      for (const [key, amount] of Object.entries(bonuses)) changes[key] += amount;
      extraRecord = { id: extra.id, title: extra.title, price, bonuses, skipped: !purchased };
    }
    let next = { ...applyChanges(state, changes, action), rng, counts: { ...state.counts, [id]: (state.counts[id] || 0) + 1 } };
    let relationship;
    if (companion && multi) {
      next.relationships = npcCast.accompanied(state,companion,id,action.place,characterAgent.read(state,companion)).relationships;
      relationship = npcCast.record(state, next, companion, id);
    } else if (companion) {
      next.relationships = characterVersion === 2 ? relationships.accompanied(state, id, action.place) : relationships.studied(state);
      if (characterVersion === 2) next = rememberAgentActivity(state, next, id);
      const before = relationships.read(state).zhouNing;
      const after = next.relationships.zhouNing;
      relationship = { characterId: 'zhouNing', kind: 'study', gained: after.familiarity - before.familiarity, familiarity: after.familiarity,
        bonus: relationships.studyBonus(before.familiarity), description: before.familiarity >= 60 ? '你们轮流讲题，周宁把遗漏的步骤补在笔记旁。' : before.familiarity >= 30 ? '周宁把整理好的笔记摊开，与你核对彼此的理解。' : '你们在同一张桌子旁坐下，遇到不懂的地方就轻声讨论。' };
      if (characterVersion === 2) relationship = relationships.activityRecord(state, next, id);
      if (supportVersion) next = withAbilities(next);
    }
    if (action.experience) next.experiences = [...state.experiences, { type: action.experience, term: state.term }];
    if (action.kind === 'work') {
      const previous = state.chains[action.chain];
      // 实习累计「档位名义投入」（时间取档位固定耗时、精力取玩家选择的档位量）。
      // 不用缩放后的实际扣减：体能越好扣得越少，会导致投入越多反而越难达标，语义反了。
      const spentEnergy = investment ? investment.amount : (action.energy || 0);
      next.chains = action.chain === 'internship'
        ? { ...state.chains, internship: { ...previous, workTime: (previous.workTime || 0) + (action.time || 0), workEnergy: (previous.workEnergy || 0) + spentEnergy } }
        : { ...state.chains, [action.chain]: { ...previous, progress: previous.progress + 1 } };
    }
    if (action.kind === 'apply' && id === 'applyInternship') next.chains = { ...next.chains, internship: { ...next.chains.internship, positionId: options.positionId } };
    next = attachEvents(next, id, relationshipVersion === 1 && options.npcCastVersion !== 2);
    const cardDebtPaid = Math.min(state.cardDebt || 0, action.income || 0);
    const actionTitle = id === 'aquariumVolunteer' ? (npcCast.get(state, 'yuZhiwei') ? '常规志愿' : '海洋馆志愿') : action.title;
    const medicalRule = id === 'sickVisit' && sickVisitVersion === 1 ? { sickVisitVersion } : {};
    return commit(state, next, { operation: 'executeAction', id, ...medicalRule, ...(multi ? { npcCastVersion: options.npcCastVersion } : {}), ...(supportVersion ? { npcSupportVersion: supportVersion } : {}), ...(relationshipVersion ? { relationshipVersion } : {}), ...(companion ? { companionId: companion, ...(characterVersion ? { characterVersion } : {}) } : {}), ...(investment ? { investment: investment.amount } : {}), ...(extra ? { extra: extra.id } : {}), ...(id === 'applyInternship' && options.positionId ? { positionId: options.positionId } : {}) }, { action: id, title: multi && companion ? '与' + npcCast.profile(companion).name + actionTitle : companion ? characterVersion === 2 ? '与周宁' + actionTitle : '与周宁共同自习' : actionTitle, changes, ...(relationship ? { relationship } : {}), ...(support ? { support } : {}), ...(Object.values(growthBonuses).some(value => value > 0) ? { growthBonuses } : {}), ...(extraRecord ? { extra: extraRecord } : {}), ...(cardDebtPaid ? { cardDebtPaid } : {}), fitnessCost: action.fitnessCost || 0, ...(investment ? { investment } : {}), ...(id === 'applyInternship' && options.positionId ? { position: { id: options.positionId, title: POSITIONS[options.positionId].title } } : {}) }, command.commandId);
  }
  function pendingLibraryStudy(state) {
    const last = state?.history.at(-1);
    return last?.command.operation === 'submitLibraryStudy' ? last : null;
  }
  function libraryStudyAvailability(state) {
    if (pendingLibraryStudy(state)) return { ok: false, reason: '请先结束本次自习回顾' };
    if (state.phase !== 'playing' || state.pendingEvent || activeMilitary(state)) return { ok: false, reason: '请先处理当前流程' };
    if (isSick(state)) return { ok: false, reason: ILLNESS_REASON };
    if (selectedCoursesOf(state).length !== 3) return { ok: false, reason: '请先完成本学期选课' };
    if ((state.counts.selfStudy || 0) >= LIBRARY_STUDY.limit) return { ok: false, reason: '本学期的图书馆自习次数已用完' };
    return resourceCheck(state, LIBRARY_STUDY);
  }
  function libraryStudyIntroduction(state) {
    return state.history.find(entry => entry.command.operation === 'meetZhouNingAtLibrary');
  }
  function canMeetZhouNingAtLibrary(state) {
    return !relationships.read(state).introSeen;
  }
  function meetZhouNingAtLibrary(state, options = {}) {
    const command = commandCheck(state, options, 'meetZhouNingAtLibrary');
    if (!command.ok) return command;
    const check = libraryStudyAvailability(state);
    if (!check.ok) return { ...check, state };
    if (!canMeetZhouNingAtLibrary(state)) return { ok: false, reason: '你已经在图书馆见过周宁', state };
    const scene = LIBRARY_STUDY.meeting;
    const next = { ...state, relationships: { ...relationships.read(state), introSeen: true } };
    const dialogue = { npcId: 'zhouNing', kind: 'meet', text: scene.ask,
      say: scene.reply + ' ' + scene.introduction, intent: 'none', source: 'local' };
    return commit(state, next, { operation: 'meetZhouNingAtLibrary' },
      { action: 'libraryStudyIntroduction', title: '在图书馆和周宁交换了名字', changes: previewChanges(state, {}), dialogue }, command.commandId);
  }
  function planLibraryStudy(state, companionId) {
    const check = companionId === undefined ? libraryStudyAvailability(state)
      : api.npcAvailability(state, companionId, 'selfStudy', undefined, { place: state.npcConversation?.place, libraryPractice: true });
    if (!check.ok) return check;
    const seed = [state.rng.seed, 'library-study-v1', state.term, state.counts.selfStudy || 0, ...selectedCoursesOf(state)].join(':');
    let rng = random.create(seed);
    const next = () => { const drawn = random.draw(rng); rng = drawn.rng; return drawn.number; };
    const previous = state.history.filter(entry => entry.term === state.term && entry.command.operation === 'submitLibraryStudy');
    const methods = previous.flatMap(entry => entry.libraryStudy.questions.map(question => question.methodId));
    return { ok: true, seed, questions: generateLibraryStudy(selectedCoursesOf(state), next, methods) };
  }
  function submitLibraryStudy(state, data, options = {}) {
    const command = commandCheck(state, options, 'submitLibraryStudy');
    if (!command.ok) return command;
    const { answers, companionId, proposalRevision } = data || {};
    const plan = planLibraryStudy(state, companionId);
    if (!plan.ok) return { ...plan, state };
    const legacyEncounter = options.legacyStudyEncounter === true;
    if (!legacyEncounter && canMeetZhouNingAtLibrary(state)) {
      return { ok: false, reason: '请先完成图书馆初遇', state };
    }
    if (!Array.isArray(answers) || answers.length !== plan.questions.length
        || !Array.from(answers).every(answer => Number.isSafeInteger(answer) && answer >= 0 && answer < 4)) {
      return { ok: false, reason: '请为三道题都选择答案', state };
    }
    if (proposalRevision !== undefined) {
      const proposal = companionId && characterAgent.read(state, companionId).proposal;
      if (proposal?.id !== 'selfStudy' || proposal.createdRevision !== proposalRevision) {
        return { ok: false, reason: '这次自习邀请已更新', state };
      }
    }
    const questions = plan.questions.map((question, index) => ({ ...question, selected: answers[index] }));
    const correct = questions.filter(question => question.selected === question.answer).length;
    const draw = random.draw(state.rng);
    const originalFactor = (1 - LIBRARY_STUDY.randomWeight) * LIBRARY_STUDY.meanFactor
      + LIBRARY_STUDY.randomWeight * Math.sqrt(draw.number);
    const factor = Math.min(1, originalFactor + LIBRARY_STUDY.answerBonuses[correct]);
    const effect = { time: LIBRARY_STUDY.time, energy: LIBRARY_STUDY.energy, fitnessCost: LIBRARY_STUDY.fitnessCost,
      preparation: Math.round(LIBRARY_STUDY.basePreparation * factor) };
    const changes = previewChanges(state, effect);
    let next = { ...applyChanges(state, changes, effect), rng: draw.rng, counts: { ...state.counts, selfStudy: (state.counts.selfStudy || 0) + 1 } };
    let relationship;
    if (companionId) {
      next.relationships = npcCast.accompanied(state, companionId, 'selfStudy', 'library', characterAgent.read(state, companionId)).relationships;
      relationship = npcCast.record(state, next, companionId, 'selfStudy');
    }
    let encounter = null;
    let dialogue;
    if (correct < questions.length) {
      const relation = relationships.read(next);
      if (legacyEncounter && !relation.zhouNing && !relation.introSeen) {
        encounter = 'meet';
        next.relationships = relationships.meet(next, false);
        if (!relationship) relationship = { characterId: 'zhouNing', kind: 'meet', gained: 10, familiarity: 10, description: '在图书馆看错题解析时认识了周宁。' };
      } else if (relation.zhouNing && random.draw(random.create(plan.seed + ':zhou-ning')).number < LIBRARY_STUDY.encounterChance) {
        encounter = 'reunion';
      } else if (!legacyEncounter && !relation.zhouNing) {
        const introduction = libraryStudyIntroduction(state);
        if (introduction && state.history.filter(entry => entry.revision > introduction.revision && entry.command.operation === 'submitLibraryStudy').length >= 2) {
          encounter = 'firstReview';
        }
      }
    }
    if (encounter) {
      const firstReview = encounter === 'firstReview';
      const say = legacyEncounter ? (encounter === 'meet' ? LIBRARY_STUDY.introduction : LIBRARY_STUDY.reunion)
        : (firstReview ? LIBRARY_STUDY.firstReview : LIBRARY_STUDY.laterReview);
      dialogue = { npcId: 'zhouNing', kind: encounter === 'meet' ? 'meet' : 'studyReview',
        text: firstReview ? LIBRARY_STUDY.askForHelp : '', say, intent: 'none', source: 'local' };
    }
    next = attachEvents(next, 'selfStudy');
    return commit(state, next, { operation: 'submitLibraryStudy', ...(legacyEncounter ? {} : { studyEncounterVersion: 2 }),
      data: { answers: [...answers], ...(companionId ? { companionId } : {}), ...(proposalRevision !== undefined ? { proposalRevision } : {}) } },
      { action: 'selfStudy', title: '图书馆自习', changes, fitnessCost: effect.fitnessCost,
        libraryStudy: { questions, correct, factor, encounter }, ...(relationship ? { relationship } : {}), ...(dialogue ? { dialogue } : {}) }, command.commandId);
  }
  function libraryStudyReviewAvailable(state) {
    const study = pendingLibraryStudy(state);
    return study?.libraryStudy.encounter === 'firstReview'
      || (!!study?.libraryStudy.encounter && study.command.data.companionId !== 'zhouNing' && npcCast.totalInteractions(state) < 4);
  }
  function finishLibraryStudy(state, answer, options = {}) {
    const command = commandCheck(state, options, 'finishLibraryStudy');
    if (!command.ok) return command;
    const study = pendingLibraryStudy(state);
    const firstReview = study?.libraryStudy.encounter === 'firstReview';
    if (!study || !['leave', 'chat', 'review'].includes(answer) || (answer !== 'leave' && !study.libraryStudy.encounter)
        || (firstReview && answer !== 'review') || (answer === 'review' && !libraryStudyReviewAvailable(state))) {
      return { ok: false, reason: '当前没有可完成的复盘', state };
    }
    let next = state;
    let relationship;
    if (firstReview) {
      const relation = relationships.meet(state, false);
      const person = { ...relation.zhouNing, metTerm: libraryStudyIntroduction(state).term, memories: ['metLibrarySeat'] };
      next = { ...state, relationships: { ...relation, zhouNing: person } };
      relationship = { characterId: 'zhouNing', kind: 'activity', activityId: 'selfStudy', gained: person.familiarity, familiarity: person.familiarity };
    }
    if (answer === 'review' && npcCast.totalInteractions(state) < 4) {
      const before = next;
      next = npcCast.accompanied(before, 'zhouNing', 'selfStudy', 'library', characterAgent.read(before, 'zhouNing'));
      relationship = npcCast.record(before, next, 'zhouNing', 'selfStudy');
      if (firstReview) relationship.gained = relationship.familiarity;
    }
    return commit(state, next, { operation: 'finishLibraryStudy', id: answer },
      { action: 'libraryStudyReview', title: answer === 'review' ? '和周宁完成错题复盘' : '结束自习回顾', changes: previewChanges(state, {}),
        ...(relationship ? { relationship: { ...relationship, description: '和周宁复盘了图书馆自习的错题。' } } : {}) }, command.commandId);
  }
  function completeBasketball(state, hits, options = {}) {
    const command = commandCheck(state, options, 'basketball');
    if (!command.ok) return command;
    const multi = [1, 2].includes(options.npcCastVersion);
    if(options.npcCastVersion!==undefined && ![0,1,2].includes(options.npcCastVersion))return {ok:false,reason:'人物调度版本无效',state};
    const supportVersion = options.npcSupportVersion ?? 0;
    if (![0, 1].includes(supportVersion)) return { ok: false, reason: '人物辅助规则版本无效', state };
    if (!Number.isSafeInteger(hits) || hits < 0 || hits > BASKETBALL.maxHits) return { ok: false, reason: '投篮结果无效', state };
    if (options.companionId !== undefined && (multi ? !npcCast.get(state, options.companionId) || options.characterVersion !== 2 || supportVersion !== 1 : options.companionId !== 'zhouNing' || options.characterVersion !== 2)) return { ok: false, reason: '这个同行安排不可用', state };
    const companion = multi ? options.companionId : options.companionId === 'zhouNing';
    if (options.agentProposalRevision !== undefined && (!companion || characterAgent.read(state, multi ? companion : 'zhouNing').proposal?.id !== 'basketball' || characterAgent.read(state, multi ? companion : 'zhouNing').proposal.createdRevision !== options.agentProposalRevision)) return { ok: false, reason: '这个球场邀请已更新', state };
    const check = multi && companion ? api.npcAvailability(state, companion, 'basketball') : companion ? companionAvailability(state, 'basketball') : availability(state, 'basketball');
    if (!check.ok) return { ...check, state };
    const base = getAction(state, 'basketball');
    const reward = basketballReward(hits);
    let effect = { ...base, ...reward };
    if (companion && !supportVersion) for (const [key, value] of Object.entries(relationships.activityBonus(state, 'basketball'))) effect[key] = (effect[key] || 0) + value;
    let support;
    const rawEffect = effect;
    effect = fitnessAdjustedEffect(state, effect, 'basketball');
    if (supportVersion) ({ effect, support } = npcSupport.resolve(state, effect, fitnessAdjustedEffect({ ...state, fitness: 50 }, rawEffect, 'basketball'), 'basketball', multi ? companion || false : companion));
    const changes = previewChanges(state, effect);
    let next = { ...applyChanges(state, changes), counts: { ...state.counts, basketball: (state.counts.basketball || 0) + 1 } };
    let relationship;
    if (companion && multi) {
      next.relationships = npcCast.accompanied(state,companion,'basketball','track',characterAgent.read(state,companion)).relationships;
      relationship = npcCast.record(state, next, companion, 'basketball');
    } else if (companion) {
      next.relationships = relationships.accompanied(state, 'basketball', 'track');
      next = rememberAgentActivity(state, next, 'basketball');
      relationship = relationships.activityRecord(state, next, 'basketball');
      if (supportVersion) next = withAbilities(next);
    }
    next = attachEvents(next, 'basketball');
    return commit(state, next, { operation: 'completeBasketball', hits, ...(multi ? { npcCastVersion: options.npcCastVersion } : {}), ...(supportVersion ? { npcSupportVersion: supportVersion } : {}), ...(companion ? { companionId: multi ? companion : 'zhouNing', characterVersion: 2 } : {}), ...(options.agentProposalRevision !== undefined ? { agentProposalRevision: options.agentProposalRevision } : {}) }, { action: 'basketball', title: companion ? '与' + (multi ? npcCast.profile(companion).name : '周宁') + '一起打篮球' : base.title, hits, score: reward.score, tier: reward.id, tierLabel: reward.label, changes, fitnessCost: base.fitnessCost || 0, ...(relationship ? { relationship } : {}), ...(support ? { support } : {}) }, command.commandId);
  }
  function getEventInvestment(state, choiceId) {
    if (!state.pendingEvent) return null;
    const key = state.pendingEvent.id + ':' + choiceId;
    return (!state.economy && key === 'graduation:photos' ? LEGACY_INVESTMENTS.events[key] : EVENT_INVESTMENTS[key]) || null;
  }
  function investmentCheck(profile, amount) {
    return Number.isSafeInteger(amount) && profile.tiers.some(tier => tier.amount === amount)
      ? { ok: true } : { ok: false, reason: '请选择一个完整的投入档位' };
  }
  function investmentCurve(profile, amount) {
    const input = profile.tiers.find(tier => tier.amount === amount).curveAmount ?? amount;
    const q = input / (input + profile.h);
    const a = 1 + 2 * q;
    const mean = a / (a + 1);
    return { q, mean, factor: probability => (1 - profile.s) * mean + profile.s * probability ** (1 / a) };
  }
  function investmentLevel(profile, amount) {
    return profile.tiers.find(tier => tier.amount === amount).id;
  }
  function investmentEffect(choice, profile, amount, factor, q) {
    const effect = { ...choice, [profile.resource]: amount };
    const tier = profile.tiers.find(item => item.amount === amount);
    effect.time = tier.time;
    const scaled = q * (tier.rewardMultiplier ?? 1);
    for (const [key, ceiling] of Object.entries(profile.rewards)) effect[key] = Math.round(ceiling * scaled * factor);
    if (profile.fixedIncome) effect.income = tier.income;
    return effect;
  }
  // Read-only preview: slider movement and reopening a saved event never draw RNG.
  function previewEventInvestment(state, choiceId, requestedAmount) {
    const profile = getEventInvestment(state, choiceId);
    if (!profile) return null;
    const amount = requestedAmount === undefined ? profile.default : requestedAmount;
    const check = investmentCheck(profile, amount);
    if (!check.ok) return check;
    const choice = EVENTS[state.pendingEvent.id].choices.find(item => item.id === choiceId);
    const curve = investmentCurve(profile, amount);
    const eventId = state.pendingEvent.id;
    const effect = applyDormEventBonus(state, eventId, fitnessAdjustedEffect(state, investmentEffect(choice, profile, amount, curve.mean, curve.q), null));
    return { ok: true, amount, effect, average: previewChanges(state, effect),
      low: previewChanges(state, applyDormEventBonus(state, eventId, fitnessAdjustedEffect(state, investmentEffect(choice, profile, amount, curve.factor(0.1), curve.q), null))),
      high: previewChanges(state, applyDormEventBonus(state, eventId, fitnessAdjustedEffect(state, investmentEffect(choice, profile, amount, curve.factor(0.9), curve.q), null))),
      level: investmentLevel(profile, amount) };
  }
  function describeInvestment(profile, preview, factor, mean, adjustedEffect) {
    const ratio = factor / mean;
    const outcome = ratio < 0.55 ? 'setback' : preview.level === 'light'
      ? (ratio >= 1.2 ? 'surprise' : 'limited') : ratio >= 1.2 ? 'good' : 'steady';
    const spent = adjustedEffect && adjustedEffect[profile.resource] !== undefined ? adjustedEffect[profile.resource] : preview.amount;
    return { amount: preview.amount, spent, resource: profile.resource, fitnessCost: adjustedEffect ? (adjustedEffect.fitnessCost || 0) : 0, tier: preview.level, level: preview.level, outcome,
      description: profile.plans[{ light: 0, steady: 1, deep: 2 }[preview.level]] + profile.outcomes[outcome] + (profile.fixedIncome ? '固定报酬 ' + adjustedEffect.income + ' 元。' : '') };
  }
  function eventAvailability(state, choiceId, instanceId, requestedAmount) {
    if (state.phase !== 'eventPending' || !state.pendingEvent) return { ok: false, reason: '当前没有待处理事件' };
    if (activeMilitary(state) && state.pendingEvent.id !== 'military2') return { ok: false, reason: '请先完成军训汇演' };
    if (instanceId !== undefined && instanceId !== state.pendingEvent.instanceId) return { ok: false, reason: '事件已更新，请重新选择' };
    if (choiceId === SICK_LEAVE_ID) return isSick(state) ? { ok: true, reason: '' } : { ok: false, reason: '现在不需要去校医院' };
    const event = EVENTS[state.pendingEvent.id];
    const choice = event && event.choices.find((item) => item.id === choiceId);
    if (!choice) return { ok: false, reason: '未知事件选项' };
    if (isSick(state) && state.pendingEvent.id !== 'zhouNingMeet') return { ok: false, reason: ILLNESS_REASON };
    if (state.pendingEvent.id === 'zhouNingPresentation' && choiceId !== 'later') {
      const relation = relationships.read(state);
      if (!relation.zhouNing || relation.zhouNing.presentation || relation.interactions >= (relation.zhouNing.life ? 4 : 2)) return { ok: false, reason: '本次人物互动已不可用' };
    }
    if (choice.chainEffect === 'postpone' && state.term === 8) return { ok: false, reason: '最后一个学期了，把经历确认了吧' };
    const profile = getEventInvestment(state, choiceId);
    if (!profile && requestedAmount !== undefined) return { ok: false, reason: '这个选项不需要设置投入' };
    const preview = profile && previewEventInvestment(state, choiceId, requestedAmount);
    if (preview && !preview.ok) return preview;
    const fixed = preview ? null : applyDormEventBonus(state, state.pendingEvent.id, fitnessAdjustedEffect(state, choice, null));
    return resourceCheck(state, preview ? preview.effect : fixed);
  }
  function resolveOutcome(state, choice, supportVersion = 0) {
    if (state.pendingEvent?.id === 'zhouNingPresentation' && choice.id !== 'later') return relationships.presentationOutcome(state, choice.id, supportVersion);
    if (!choice.outcomeBy) return null;
    const metric = choice.outcomeBy.metric === 'average' ? averageGrade(state) : state[choice.outcomeBy.metric];
    return metric >= choice.outcomeBy.threshold ? choice.outcomeBy.pass : choice.outcomeBy.fail;
  }
  function submitEventChoice(state, choiceId, options = {}) {
    const command = commandCheck(state, options, 'event:' + choiceId);
    if (!command.ok) return command;
    const multi = [1, 2].includes(options.npcCastVersion);
    const supportVersion = options.npcSupportVersion ?? 0;
    if (![0, 1].includes(supportVersion)) return { ok: false, reason: '人物辅助规则版本无效', state };
    const check = eventAvailability(state, choiceId, options.eventInstanceId, options.investment);
    if (!check.ok) return { ...check, state };
    const pending = state.pendingEvent;
    if (choiceId === SICK_LEAVE_ID) {
      const changes = previewChanges(state, {});
      const entry = { term: state.term, event: pending.id, instanceId: pending.instanceId, choice: SICK_LEAVE_ID, title: '先去校医院', outcome: null, changes };
      let next = { ...applyChanges(state, changes), pendingEvent: null, phase: 'playing', eventFlags: { ...state.eventFlags, [pending.instanceId]: true }, eventHistory: [...state.eventHistory, entry] };
      if (multi) next = api.finishNpcEvent(state, next, entry, null, SICK_LEAVE_ID);
      next = attachEvents(next, 'eventChoice');
      return commit(state, next, { operation: 'submitEventChoice', id: SICK_LEAVE_ID, eventInstanceId: pending.instanceId, ...(multi ? {npcCastVersion:options.npcCastVersion} : {}) }, entry, command.commandId);
    }
    const event = EVENTS[pending.id];
    const choice = event.choices.find((item) => item.id === choiceId);
    const profile = getEventInvestment(state, choiceId);
    let effect = choice;
    let rng = state.rng;
    let investment;
    let investmentPreview, investmentFactor, investmentCurveData;
    if (profile) {
      const preview = previewEventInvestment(state, choiceId, options.investment);
      const curve = investmentCurve(profile, preview.amount);
      const drawn = random.draw(state.rng);
      rng = drawn.rng;
      const factor = curve.factor(drawn.number);
      effect = investmentEffect(choice, profile, preview.amount, factor, curve.q);
      investmentPreview = preview;
      investmentFactor = factor;
      investmentCurveData = curve;
    }
    const outcome = resolveOutcome(state, choice, supportVersion) || {};
    const baseEffect = effect;
    effect = { ...baseEffect, ...outcome };
    for (const key of ['time', 'energy', 'recovery', 'money', 'income', 'preparation', 'social', 'fitness', 'mood', 'furtherStudy', 'jobPreparation']) {
      effect[key] = (baseEffect[key] || 0) + (outcome[key] || 0);
    }
    const eventNpc = multi ? api.boundEventNpc(state, options) : null;
    if (multi && options.companionId && !eventNpc) return {ok:false,reason:'这位人物没有参与当前事件',state};
    const cameo = !eventNpc && options.zhouCameo === true;
    if (cameo && (!characterAgent.CAMEOS[pending.id] || characterAgent.read(state).cameo?.instanceId !== pending.instanceId)) return { ok: false, reason: '当前事件没有周宁同行', state };
    const sharedCameo = cameo && choiceId !== 'later';
    const cameoAssessment = sharedCameo ? supportVersion ? relationships.playerPerformance(state) : relationships.performance(state) : null;
    if (sharedCameo && !supportVersion) { effect.mood += cameoAssessment.level === 'good' ? 4 : cameoAssessment.level === 'steady' ? 2 : 1; effect.social += cameoAssessment.level === 'good' ? 2 : 1; }
    let neutralEffect = { ...effect };
    if (supportVersion && pending.id === 'zhouNingPresentation' && choiceId !== 'later') {
      const neutralOutcome = relationships.presentationOutcome({ ...state, preparation: 0, courses: [], social: 0, mood: 0 }, choiceId, 1);
      neutralEffect = { ...baseEffect, ...neutralOutcome };
      for (const key of ['time', 'energy', 'recovery', 'money', 'income', 'preparation', 'social', 'fitness', 'mood', 'furtherStudy', 'jobPreparation']) neutralEffect[key] = (baseEffect[key] || 0) + (neutralOutcome[key] || 0);
    }
    neutralEffect = fitnessAdjustedEffect({ ...state, fitness: 50 }, neutralEffect, null);
    effect = fitnessAdjustedEffect(state, effect, null);
    let support;
    if (supportVersion && choiceId !== 'later' && (eventNpc || sharedCameo || pending.id === 'zhouNingPresentation')) ({ effect, support } = npcSupport.resolve(state, effect, neutralEffect, pending.id, eventNpc || true));
    effect = applyDormEventBonus(state, pending.id, effect);
    // 岗位段收入在办证明时一次性结算（不受体能挡位缩放）；无岗位的旧链照旧，仅 mood + 经历。
    // 达标前置：里程碑/旧答辩事件都必须累计投入达标才能结算（旧档 progress≥2 的 grandfather 恒过）。
    let positionReward = null;
    if (event.chain === 'internship' && choice.chainEffect === 'complete') {
      if (!internshipRequirementMet(state)) return { ok: false, reason: '实习投入还没达到证明门槛', state };
      positionReward = internshipCompletionReward(state);
      if (positionReward) {
        effect.income = (effect.income || 0) + positionReward.income;
        effect.jobPreparation = (effect.jobPreparation || 0) + positionReward.jobPreparation;
      }
    }
    if (profile) investment = describeInvestment(profile, investmentPreview, investmentFactor, investmentCurveData.mean, effect);
    const changes = previewChanges(state, effect);
    const cardDebtAdded = choice.restitution ? Math.max(0, choice.money - (effect.money || 0)) : 0;
    const cardDebtPaid = Math.min(state.cardDebt || 0, effect.income || 0);
    const entry = { term: state.term, event: pending.id, instanceId: pending.instanceId, choice: choiceId, title: choice.title, outcome: outcome.title || null, changes, ...(cardDebtAdded ? { cardDebtAdded } : {}), ...(cardDebtPaid ? { cardDebtPaid } : {}), fitnessCost: effect.fitnessCost || 0, ...(investment ? { investment } : {}), ...(positionReward ? { positionReward } : {}), ...(support ? { support } : {}) };
    let next = { ...applyChanges(state, changes, effect), rng, pendingEvent: null, phase: 'playing', eventFlags: { ...state.eventFlags, [pending.instanceId]: true }, eventHistory: [...state.eventHistory, entry] };
    if (cardDebtAdded) next.cardDebt = (next.cardDebt || 0) + cardDebtAdded;
    if (pending.id === 'zhouNingMeet') {
      next.relationships = relationships.meet(state, choiceId === 'discuss');
      entry.relationship = { characterId: 'zhouNing', kind: 'meet', gained: next.relationships.zhouNing.familiarity, familiarity: next.relationships.zhouNing.familiarity, description: '你与周宁建立了联系。以后可以从人物关系网找他一起学习。' };
    } else if (pending.id === 'aquariumVolunteerMeet') {
      const met = npcCast.meet(state, 'yuZhiwei', { familiarity: 14 });
      next.relationships = met.relationships;
      entry.relationship = { characterId: 'yuZhiwei', kind: 'meet', gained: 14, familiarity: 14, description: '你与余知微建立了联系。以后可以在南门、活动中心或图书馆找她。' };
    } else if (pending.id === 'yuZhiweiConfession' && choiceId === 'accept') {
      const person = npcCast.get(next, 'yuZhiwei');
      if (person) {
        next.relationships = npcCast.set(next, 'yuZhiwei', {
          ...person,
          romance: { status: 'dating', initiator: 'npc', sinceTerm: state.term },
          memories: [...new Set([...person.memories, 'romance_yuZhiwei'])]
        }).relationships;
        entry.relationship = { characterId: 'yuZhiwei', kind: 'romance', gained: 0, familiarity: person.familiarity, description: '你接受了余知微的告白，你们开始交往。' };
      }
    } else if (pending.id === 'yuZhiweiConfession' && choiceId === 'decline') {
      const person = npcCast.get(next, 'yuZhiwei');
      if (person) {
        const familiarity = Math.max(0, person.familiarity - 20);
        next.relationships = npcCast.set(next, 'yuZhiwei', {
          ...person,
          familiarity,
          memories: [...new Set([...person.memories, 'yuZhiweiDeclined'])]
        }).relationships;
        entry.relationship = { characterId: 'yuZhiwei', kind: 'romance', gained: familiarity - person.familiarity, familiarity, description: '你把话说清楚，和余知微先做朋友。她需要一点时间，相识度下降了。' };
      }
    } else if (pending.id === 'zhouNingPresentation' && choiceId !== 'later') {
      const relation = relationships.read(state);
      const before = relation.zhouNing;
      const person = { ...relationships.remember(relationships.grow(before, outcome.familiarity), outcome.memory), presentation: outcome.level };
      if (person.life) person.life = { ...person.life, goal: 'explore', mood: Math.min(100, person.life.mood + 6), energy: Math.max(0, person.life.energy - 5) };
      next.relationships = { ...relation, interactions: relation.interactions + 1, zhouNing: person };
      entry.relationship = { characterId: 'zhouNing', kind: 'presentation', gained: person.familiarity - before.familiarity, familiarity: person.familiarity,
        description: outcome.description, assessment: supportVersion ? { formula: 'player', score: outcome.score, academic: outcome.academic, social: state.social, mood: state.mood } : { score: outcome.score, familiarity: before.familiarity, social: state.social, mood: state.mood }, level: outcome.level };
    }
    if (cameo) {
      const relation = relationships.read(state);
      let person = sharedCameo ? relationships.remember(relationships.grow(relation.zhouNing, 2), 'event_' + pending.id) : { ...relation.zhouNing };
      person.agent = { ...characterAgent.read(state), cameo: null };
      next.relationships = { ...relation, zhouNing: person };
      if (sharedCameo) entry.relationship = { characterId: 'zhouNing', kind: 'cameo', gained: person.familiarity - relation.zhouNing.familiarity, familiarity: person.familiarity, description: '刚才一起经历了这件事，我也记住了。能在校园里这样碰见你，还挺开心的。', assessment: cameoAssessment };
    }
    if (multi) next = api.finishNpcEvent(state, next, entry, eventNpc, choiceId);
    if (supportVersion && next.relationships?.zhouNing) next = withAbilities(next);
    if (event.chain) {
      const chain = { ...state.chains[event.chain] };
      // 里程碑事件选「继续实习」：记下已处理，之后不再重复弹；随时可在实习投入卡手动办证明。
      if (pending.id === 'internshipMilestone') chain.milestoneSeen = true;
      // 新一段实习从零累计：workTime/workEnergy/milestoneSeen 必须重置，否则会继承上一段的进度。
      // 这三个字段只属于实习链（project/club 仍走 progress）。
      if (choice.chainEffect === 'accept') Object.assign(chain, { status: 'active', startedTerm: state.term, deadline: Math.min(8, state.term + 1), progress: 0, reviewAfter: state.term, ...(event.chain === 'internship' ? { workTime: 0, workEnergy: 0, milestoneSeen: false } : {}) });
      if (choice.chainEffect === 'defer') Object.assign(chain, { status: 'deferred', nextEligibleTerm: state.term + 1 });
      if (choice.chainEffect === 'postpone') Object.assign(chain, { reviewAfter: state.term + 1, deadline: Math.min(8, state.term + 1) });
      if (choice.chainEffect === 'complete') chain.status = 'completed';
      if (choice.chainEffect === 'abandon') chain.status = 'missed';
      next.chains = { ...state.chains, [event.chain]: chain };
    }
    const experience = outcome.experience || choice.experience;
    if (experience) next.experiences = [...state.experiences, {
      term: state.term,
      type: experience,
      ...(experience === 'fitnessTest' ? { fitness: state.fitness } : {}),
      // 实习经历记下岗位，简历与后续判定才有"在哪家公司、做什么岗位"可言（旧档无此字段，可选）。
      ...(experience === 'internship' && own(POSITIONS, state.chains.internship.positionId || '') ? { positionId: state.chains.internship.positionId } : {})
    }];
    const flag = outcome.flag || choice.flag;
    const clearFlag = outcome.clearFlag || choice.clearFlag;
    if (flag || clearFlag) {
      const flags = { ...next.eventFlags };
      if (clearFlag) delete flags[clearFlag];
      if (flag) flags[flag] = true;
      next = { ...next, eventFlags: flags };
    }
    if (outcome.changeBackground) {
      // 转专业成功：换到另一个学院方向，随机抽取专业；学院加成随新背景生效。
      const candidates = BACKGROUNDS.filter((item) => item.id !== state.background.id);
      const pickRoll = random.draw(next.rng);
      const picked = candidates[Math.min(candidates.length - 1, Math.floor(pickRoll.number * candidates.length))];
      const majorRoll = random.draw(pickRoll.rng);
      next = { ...next, rng: majorRoll.rng, background: { id: picked.id, college: picked.college, major: picked.majors[Math.min(picked.majors.length - 1, Math.floor(majorRoll.number * picked.majors.length))] } };
    }
    if (effect.ending) {
      const terminal = finishTerminal(next, effect.ending, effect.reason || choice.title);
      return commit(state, terminal, {operation:'submitEventChoice',id:choiceId,eventInstanceId:pending.instanceId,...(multi?{npcCastVersion:options.npcCastVersion}:{}),...(eventNpc?{companionId:eventNpc}:{}),...(supportVersion?{npcSupportVersion:supportVersion}:{})},entry,command.commandId);
    }
    next = attachEvents(next, 'eventChoice');
    return commit(state, next, { operation: 'submitEventChoice', id: choiceId, eventInstanceId: pending.instanceId, ...(multi ? { npcCastVersion: options.npcCastVersion } : {}), ...(eventNpc ? { companionId: eventNpc } : {}), ...(investment ? { investment: investment.amount } : {}), ...(cameo ? { zhouCameo: true } : {}), ...(supportVersion ? { npcSupportVersion: supportVersion } : {}) }, entry, command.commandId);
  }
  function eventChoiceEffect(state, choiceId) {
    const pending = state.pendingEvent;
    const event = pending && EVENTS[pending.id];
    const choice = event && event.choices.find(item => item.id === choiceId);
    if (!choice) return null;
    return applyDormEventBonus(state, pending.id, fitnessAdjustedEffect(state, choice, null));
  }
  function settlementChains(state) {
    const chains = clone(state.chains);
    const notices = [];
    // 毕业保底：第 8 学期结算时，已达标的实习不判未完成，而是自动收尾并结算段收入。
    let payout = null;
    for (const [id, chain] of Object.entries(chains)) {
      if (chain.status === 'active' && state.term >= chain.deadline) {
        // 实习按累计投入描述进度，项目/社团仍按 x/2 次投入。
        const progressNote = id === 'internship'
          ? '已累计投入 时间 ' + (chain.workTime || 0) + ' · 精力 ' + (chain.workEnergy || 0)
          : '已有的 ' + chain.progress + '/2 次投入';
        if (state.term === 8 && id === 'internship' && internshipRequirementMet(state)) {
          const reward = internshipCompletionReward(state);
          chain.status = 'completed';
          chain.milestoneSeen = true;
          if (reward) {
            payout = reward;
            notices.push(CHAIN_NAMES[id] + '已在毕业前自动收尾：' + reward.title + ' 段收入 ' + reward.income + ' 元、求职准备 +' + reward.jobPreparation + ' 已结算。');
          } else {
            notices.push(CHAIN_NAMES[id] + '已在毕业前自动收尾，经历写入档案。');
          }
        } else if (state.term === 8) {
          chain.status = 'missed';
          notices.push(CHAIN_NAMES[id] + '未完成，' + progressNote + '保留在档案里。');
        } else {
          chain.deadline = state.term + 1;
          notices.push(CHAIN_NAMES[id] + '延期到第 ' + chain.deadline + ' 学期，' + progressNote + '保留。');
        }
      }
    }
    return { chains, notices, payout };
  }
  function previewSettlement(state, examScore = null) {
    const usualScore = state.preparation;
    const graded = selectedCoursesOf(state).length > 0;
    const score = graded ? (examScore === null ? (state.exam?.score ?? 0) : examScore) : null;
    const grade = graded ? gradeFor(usualScore, score) : Math.round(40 + state.preparation * 0.6);
    const budget = budgetFor(state);
    const aid = budget ? 0 : Math.max(0, RULES.livingCost - state.money);
    const settled = settlementChains(state);
    // 毕业前自动收尾的实习段收入计入本学期结余。
    const settledMoney = (budget ? state.money : state.money + aid - RULES.livingCost) + (settled.payout ? settled.payout.income : 0);
    const summary = { term: state.term, name: TERM_NAMES[state.term - 1], preparation: state.preparation, grade, passed: grade >= 60, livingCost: budget ? budget.grant.livingCost : RULES.livingCost, aid, moneyAfter: settledMoney, unusedTime: state.time, counts: { ...state.counts }, attributes: { social: state.social, fitness: state.fitness, mood: state.mood }, notices: settled.notices, ...(budget ? { economyVersion: budget.grant.budget ? 2 : 1, budget: clone(budget.grant), familyId: budget.family.id } : {}) };
    if (graded) Object.assign(summary, { usualScore, examScore: score, rating: ratingFor(grade), courseIds: [...selectedCoursesOf(state)], courseNames: selectedCoursesOf(state).map((id) => courseById(id)?.name || id) });
    return summary;
  }
  function endTerm(state, options = {}) {
    const command = commandCheck(state, options, 'endTerm');
    if (!command.ok) return command;
    if (activeMilitary(state)) return { ok: false, reason: '请先完成整个军训流程', state };
    if (state.phase === 'eventPending') return { ok: false, reason: '请先处理当前事件', state };
    if (state.phase !== 'playing') return { ok: false, reason: '本学期已经结算或流程已经结束', state };
    if (selectedCoursesOf(state).length) return { ok: false, reason: '请先参加本学期期末考试', state };
    const summary = previewSettlement(state);
    const settled = settlementChains(state);
    let next = { ...state, phase: 'summary', money: summary.moneyAfter, chains: settled.chains, courses: [...state.courses, summary], summary };
    // 毕业前自动收尾的实习：补写经历、求职准备与校园卡还款，与手动办证明同一口径。
    if (settled.payout) {
      next = {
        ...next,
        jobPreparation: clamp(next.jobPreparation + settled.payout.jobPreparation, 100),
        experiences: [...next.experiences, { term: state.term, type: 'internship', positionId: settled.payout.positionId }],
        ...(state.cardDebt ? { cardDebt: Math.max(0, state.cardDebt - settled.payout.income) } : {})
      };
    }
    return commit(state, next, { operation: 'endTerm' }, { action: 'endTerm', title: '学期结算' }, command.commandId);
  }
  function chooseBudget(state, selection, options = {}) {
    const command = commandCheck(state, options, 'chooseBudget');
    if (!command.ok) return command;
    if (state.phase !== 'playing') return { ok: false, reason: '现在不能调整学期预算', state };
    if (selectedCoursesOf(state).length) return { ok: false, reason: '请先完成学期预算，再选课', state };
    const grant = currentGrant(state);
    if (!grant || !state.economy || state.economy.version !== 2 || !grant.budget) return { ok: false, reason: '本学期沿用旧版预算，下一学期开始可选择', state };
    if (grant.budgetChosen) return { ok: false, reason: '本学期预算已经确认', state };
    const plan = budgetPlan(selection);
    if (!plan) return { ok: false, reason: '预算档位无效', state };
    const delta = plan.costs.total - grant.livingCost;
    if (delta > state.money) return { ok: false, reason: '预算需要追加 ' + delta + ' 元，当前可用 ' + state.money + ' 元', state };
    const changes = previewChanges(state, { recovery: plan.effects.energy, mood: plan.effects.mood, social: plan.effects.social, fitness: plan.effects.fitness });
    changes.money = delta === 0 ? 0 : -delta;
    const updatedGrant = {
      ...grant, livingCost: plan.costs.total,
      moneyAfter: grant.openingMoney + grant.allowance - plan.costs.total - grant.debtPaid,
      budget: { ...plan.selection }, budgetCosts: { ...plan.costs }, budgetEffects: { ...plan.effects },
      budgetModifiers: { ...plan.modifiers }, budgetDelta: delta, budgetChosen: true, budgetConfig: BUDGET_CONFIG_VERSION
    };
    let next = applyChanges(state, changes);
    next = { ...next, economy: { ...state.economy, version: 2, grants: state.economy.grants.map(item => item === grant ? updatedGrant : item) } };
    const entry = { action: 'chooseBudget', title: '确认学期预算', budget: { ...plan.selection }, changes };
    return commit(state, next, { operation: 'chooseBudget', id: plan.selection }, entry, command.commandId);
  }
  function selectCourses(state, ids, options = {}) {
    const command = commandCheck(state, options, 'selectCourses');
    if (!command.ok) return command;
    if (state.phase !== 'playing') return { ok: false, reason: '现在不能选课', state };
    if (selectedCoursesOf(state).length) return { ok: false, reason: '本学期已经完成选课', state };
    if (!Array.isArray(ids) || ids.length !== 3) return { ok: false, reason: '每学期需要选择 3 门课程', state };
    if (new Set(ids).size !== ids.length) return { ok: false, reason: '不能重复选择同一门课程', state };
    const available = new Set(coursesForTerm(state.term, state.background.id, state.background.major).map((course) => course.id));
    if (!ids.every((id) => available.has(id))) return { ok: false, reason: '课程不在本学期可选范围', state };
    const next = { ...state, selectedCourses: [...ids] };
    return commit(state, next, { operation: 'selectCourses', id: [...ids] }, { action: 'selectCourses', title: '完成选课' }, command.commandId);
  }
  function beginExam(state, options = {}) {
    const command = commandCheck(state, options, 'beginExam');
    if (!command.ok) return command;
    if (activeMilitary(state)) return { ok: false, reason: '请先完成整个军训流程', state };
    if (state.phase !== 'playing') return { ok: false, reason: '现在不能开始考试', state };
    if (state.pendingEvent) return { ok: false, reason: '请先处理当前事件', state };
    if (!selectedCoursesOf(state).length) return { ok: false, reason: '请先完成本学期选课', state };
    const practice = options.practiceVersion === 0 ? [] : state.history
      .filter(entry => entry.term === state.term && entry.command.operation === 'submitLibraryStudy')
      .flatMap(entry => entry.libraryStudy.questions);
    const ids = selectedCoursesOf(state);
    let exam;
    try { exam = generateExam(ids, state.rng.seed + ':exam:' + state.term + ':' + ids.join(','), random, practice); }
    catch (error) { return { ok: false, reason: error.message, state }; }
    const examCommand = { operation: 'beginExam', ...(practice.length ? { practiceVersion: 1 } : {}) };
    return commit(state, { ...state, phase: 'examPending', exam }, examCommand, { action: 'beginExam', title: '开始期末考试' }, command.commandId);
  }
  function updateExamAnswers(state, answers, options = {}) {
    const command = commandCheck(state, options, 'updateExamAnswers');
    if (!command.ok) return command;
    if (state.phase !== 'examPending' || !state.exam) return { ok: false, reason: '当前没有正在作答的试卷', state };
    if (!Array.isArray(answers) || answers.length !== state.exam.questions.length || !Array.from(answers).every((answer) => answer === null || Number.isSafeInteger(answer) && answer >= 0 && answer < 4)) return { ok: false, reason: '答题草稿无效', state };
    const previous = state.exam.questions.map((_, index) => state.exam.answers[index] ?? null);
    if (answers.every((answer, index) => answer === previous[index])) return { ok: false, reason: '答案没有变化', state };
    return commit(state, { ...state, exam: { ...state.exam, answers: [...answers] } }, { operation: 'updateExamAnswers', id: [...answers] }, { action: 'updateExamAnswers', title: '更新答题草稿' }, command.commandId);
  }
  function submitExam(state, answers, options = {}) {
    const command = commandCheck(state, options, 'submitExam');
    if (!command.ok) return command;
    if (state.phase !== 'examPending' || !state.exam) return { ok: false, reason: '当前没有待提交的试卷', state };
    if (!Array.isArray(answers) || answers.length !== state.exam.questions.length || !answers.every((answer) => Number.isSafeInteger(answer) && answer >= 0 && answer < 4)) return { ok: false, reason: '请为每道题选择答案', state };
    const correct = state.exam.questions.reduce((count, question, index) => count + (answers[index] === question.answer ? 1 : 0), 0);
    const examScore = correct * 20;
    const summary = previewSettlement(state, examScore);
    const next = { ...state, phase: 'summary', money: summary.moneyAfter, chains: settlementChains(state).chains, courses: [...state.courses, summary], summary, exam: null };
    return commit(state, next, { operation: 'submitExam', id: [...answers] }, { action: 'submitExam', title: '提交期末试卷', examScore, correct }, command.commandId);
  }
  function finishTerminal(state, id, reason) {
    const ending = TERMINAL_ENDINGS[id];
    if (!ending) throw new Error('未知终局');
    const flags = { ...state.eventFlags };
    delete flags.cardPocketed;
    const result = {
      kind: 'terminal', direction: id, title: ending.title, term: state.term, reason,
      requirements: [], average: averageGrade(state), passed: state.courses.filter((item) => item.passed).length,
      experiences: clone(state.experiences), courses: clone(state.courses)
    };
    return { ...state, phase: 'ended', result, exam: null, pendingEvent: null, eventQueue: [], summary: null, endingOptions: null, selectedCourses: [], eventFlags: flags };
  }
  function cheatExam(state, options = {}) {
    const command = commandCheck(state, options, 'cheatExam');
    if (!command.ok) return command;
    if (state.phase !== 'examPending' || !state.exam) return { ok: false, reason: '当前没有可作弊的试卷', state };
    const reason = '第 ' + state.term + ' 学期期末考试作弊，被监考老师当场发现。';
    const next = finishTerminal(state, 'cheatNote', reason);
    return commit(state, next, { operation: 'cheatExam' }, { action: 'cheatExam', title: '小抄的第一行' }, command.commandId);
  }
  // 实习段结算的唯一取数源：事件路径（里程碑/旧答辩）与 settleInternship 命令共用。
  function internshipCompletionReward(state) {
    const chain = state.chains.internship;
    if (chain.status !== 'active' || !own(POSITIONS, chain.positionId || '')) return null;
    const rewards = POSITIONS[chain.positionId].rewards;
    return { positionId: chain.positionId, title: POSITIONS[chain.positionId].title, income: rewards.income, jobPreparation: rewards.jobPreparation };
  }
  // 手动办实习证明：与里程碑事件的「马上办证明」共用同一结算，达标后才能调用。
  function settleInternship(state, options = {}) {
    const command = commandCheck(state, options, 'settleInternship');
    if (!command.ok) return command;
    if (state.phase !== 'playing') return { ok: false, reason: '现在不能办理实习证明', state };
    const chain = state.chains.internship;
    if (chain.status !== 'active') return { ok: false, reason: '当前没有进行中的实习', state };
    if (!own(POSITIONS, chain.positionId || '')) return { ok: false, reason: '这段实习没有关联岗位', state };
    if (!internshipRequirementMet(state)) return { ok: false, reason: '实习投入还没达到证明门槛', state };
    const reward = internshipCompletionReward(state);
    const effect = { mood: 5, income: reward.income, jobPreparation: reward.jobPreparation };
    const changes = previewChanges(state, effect);
    const cardDebtPaid = Math.min(state.cardDebt || 0, effect.income);
    let next = { ...applyChanges(state, changes, effect), chains: { ...state.chains, internship: { ...chain, status: 'completed', milestoneSeen: true } } };
    next.experiences = [...state.experiences, { term: state.term, type: 'internship', positionId: chain.positionId }];
    next = attachEvents(next, 'settleInternship');
    const entry = { term: state.term, action: 'settleInternship', title: '办理实习证明', changes, ...(cardDebtPaid ? { cardDebtPaid } : {}), fitnessCost: 0, positionReward: reward };
    return commit(state, next, { operation: 'settleInternship', id: null }, entry, command.commandId);
  }
  // 意向锁定：玩家的主观选择，走命令通道（幂等/revision/history/replay 全继承）；null 为取消。
  function setTargetPosition(state, positionId, options = {}) {
    const command = commandCheck(state, options, 'setTargetPosition:' + (positionId === null ? 'null' : positionId));
    if (!command.ok) return command;
    if (!(positionId === null || own(POSITIONS, positionId))) return { ok: false, reason: '未知岗位', state };
    if (state.phase !== 'playing') return { ok: false, reason: '现在不能调整求职意向', state };
    if (state.targetPosition === positionId || (state.targetPosition === undefined && positionId === null)) return { ok: false, reason: '求职意向没有变化', state };
    const next = { ...state, targetPosition: positionId };
    return commit(state, next, { operation: 'setTargetPosition', id: positionId }, { action: 'setTargetPosition', title: positionId ? '锁定求职意向：' + POSITIONS[positionId].title : '取消求职意向', changes: {} }, command.commandId);
  }
  function evaluateEndings(state) {
    const average = averageGrade(state);
    const passed = state.courses.filter((item) => item.passed).length;
    const base = [
      { label: '平均成绩至少 ' + ENDINGS.graduationAverage, met: average >= ENDINGS.graduationAverage, value: average },
      { label: '至少 ' + ENDINGS.passedTerms + ' 个学期达标', met: passed >= ENDINGS.passedTerms, value: passed }
    ];
    const graduated = state.courses.length === 8 && base.every((item) => item.met);
    const make = (id, title, requirements) => ({ id, title, available: graduated && requirements.every((item) => item.met), requirements: [...base, ...requirements] });
    const options = [
      make('ordinary', '普通毕业', []),
      make('furtherStudy', '继续深造', [
        { label: '平均成绩至少 ' + ENDINGS.furtherStudyAverage, met: average >= ENDINGS.furtherStudyAverage, value: average },
        { label: '完成校园项目', met: state.chains.project.status === 'completed', value: state.chains.project.status },
        { label: '深造准备至少 ' + ENDINGS.furtherStudyPreparation, met: state.furtherStudy >= ENDINGS.furtherStudyPreparation, value: state.furtherStudy }
      ]),
      make('employment', '进入就业', [
        { label: '完成实习经历', met: state.chains.internship.status === 'completed', value: state.chains.internship.status },
        { label: '求职准备至少 ' + ENDINGS.jobPreparation, met: state.jobPreparation >= ENDINGS.jobPreparation, value: state.jobPreparation }
      ]),
      make('blankResume', '三无毕业生', [
        { label: '未完成校园项目、社团或实习', met: !['project', 'club', 'internship'].some((id) => state.chains[id].status === 'completed'), value: 'checked' },
        { label: '求职准备低于 20', met: state.jobPreparation < 20, value: state.jobPreparation }
      ])
    ];
    if (!graduated) {
      options.push({ id: 'notQualified', title: '暂未达到毕业条件', available: state.courses.length === 8, requirements: base });
      options.push({ id: 'delayed', title: '延毕练习生', available: state.courses.length === 8, requirements: base });
    }
    return { average, passed, graduated, options };
  }
  // 「手头的事」：只读推导，供界面渲染进行中事件链、待办义务、开放窗口与毕业方向差距。
  // 不消耗随机数、不写状态；门槛数值一律取自 ACTIONS 字段，与行动按钮同一口径。
  function fill(text, values) {
    return text.replace(/\{(\w+)\}/g, (token, key) => (own(values, key) ? String(values[key]) : token));
  }
  function advisories(state) {
    if (['ended', 'finished'].includes(state.phase)) return { groups: [], total: 0, urgentCount: 0 };
    const formatValue = (value) => typeof value === 'number'
      ? (Number.isInteger(value) ? String(value) : value.toFixed(1))
      : (own(ADVISORIES.statusLabels, value) ? ADVISORIES.statusLabels[value] : String(value));
    // 统一条目形状：{ id, title, detail, tag, tagTone, urgent, detailList }
    const entry = (id, template, values, urgent) => ({
      id,
      title: fill(template.title, values),
      detail: fill(template.detail, values),
      tag: fill(template.tag, values),
      tagTone: template.tagTone,
      urgent,
      detailList: []
    });
    const makeGroup = (id) => ({ id, title: ADVISORIES.groupTitles[id], items: [] });
    const chains = makeGroup('chains');
    const duties = makeGroup('duties');
    const windows = makeGroup('windows');
    const directions = makeGroup('directions');
    const settled = makeGroup('settled');
    for (const id of ['project', 'club', 'internship']) {
      const chain = state.chains[id];
      const action = ACTIONS['apply' + id[0].toUpperCase() + id.slice(1)];
      if (chain.status === 'active') {
        const urgent = chain.deadline === 8;
        // 实习链挂岗位时，标题用「公司 · 岗位」，让进行中的实习有身份。
        const position = own(POSITIONS, chain.positionId || '') ? POSITIONS[chain.positionId] : null;
        const name = position ? COMPANIES[position.company].name + ' · ' + position.title : CHAIN_NAMES[id];
        if (id === 'internship') {
          // 实习按累计投入与岗位门槛展示（三期）：达标后提示可办证明。
          const progress = internshipProgress(state);
          const template = progress.met ? ADVISORIES.chains.internshipSettleReady : ADVISORIES.chains.internshipActive;
          chains.items.push(entry('chain:' + id, template, { name, workTime: progress.workTime, workEnergy: progress.workEnergy, reqTime: progress.reqTime, reqEnergy: progress.reqEnergy, deadline: chain.deadline }, urgent));
        } else {
          const template = chain.progress >= 2 ? ADVISORIES.chains.reviewReady : ADVISORIES.chains.active;
          chains.items.push(entry('chain:' + id, template, { name, progress: chain.progress, deadline: chain.deadline }, urgent));
        }
      } else if (chain.status === 'idle' && state.term <= action.maxTerm) {
        const nextAutumn = state.term % 2 === 1 ? state.term : state.term + 1;
        if (action.autumnOnly && nextAutumn > action.maxTerm) continue;
        chains.items.push(entry('chain:' + id, ADVISORIES.chains.idle[id], action, false));
      } else if (chain.status === 'deferred') {
        const stale = chain.nextEligibleTerm > action.maxTerm;
        chains.items.push(entry('chain:' + id, stale ? ADVISORIES.chains.deferredStale : ADVISORIES.chains.deferred, { nextTerm: chain.nextEligibleTerm, maxTerm: action.maxTerm }, false));
      }
      if (chain.status === 'completed' || chain.status === 'missed') {
        // 了结的实习同样保留公司岗位身份（从最后一段经历读，链上的 positionId 可能已被下一段覆盖）。
        const lastRecord = state.experiences.filter((item) => item.type === 'internship' && own(POSITIONS, item.positionId || '')).at(-1);
        const settledPosition = id === 'internship' && lastRecord ? POSITIONS[lastRecord.positionId] : null;
        const settledName = settledPosition ? COMPANIES[settledPosition.company].name + ' · ' + settledPosition.title : CHAIN_NAMES[id];
        settled.items.push(entry('settled:' + id, chain.status === 'completed' ? ADVISORIES.chains.completed : ADVISORIES.chains.missed, { name: settledName }, false));
      }
      // 关闭预警：只对仍来得及申请的链提示（active/已完成的不提示）。
      const lastAutumn = action.autumnOnly ? (action.maxTerm % 2 === 1 ? action.maxTerm : action.maxTerm - 1) : action.maxTerm;
      const applicable = (chain.status === 'idle' && state.term <= action.maxTerm && (!action.autumnOnly || state.term % 2 === 1 || state.term + 1 <= action.maxTerm))
        || (chain.status === 'deferred' && chain.nextEligibleTerm <= action.maxTerm);
      if (applicable && state.term === lastAutumn) windows.items.push(entry('window:' + id + ':closing', ADVISORIES.windows.closingNow, { name: CHAIN_NAMES[id] }, true));
      else if (applicable && !action.autumnOnly && state.term === lastAutumn - 1) windows.items.push(entry('window:' + id + ':closing', ADVISORIES.windows.closingNext, { name: CHAIN_NAMES[id] }, false));
    }
    if (isSick(state)) duties.items.push({ id: 'duty:sick', title: ILLNESS_REASON, detail: '', tag: '紧急', tagTone: 'hot', urgent: true, detailList: [] });
    if (state.eventFlags.fitnessRetest) duties.items.push(entry('duty:fitnessRetest', ADVISORIES.duties.fitnessRetest, {}, false));
    const lastCourse = state.courses.at(-1);
    if (state.term >= 2 && lastCourse && lastCourse.term === state.term - 1 && !lastCourse.passed) duties.items.push(entry('duty:retake', ADVISORIES.duties.retake, {}, false));
    if ((state.cardDebt || 0) > 0) duties.items.push(entry('duty:cardDebt', ADVISORIES.duties.cardDebt, { debt: state.cardDebt }, false));
    if (state.term === ACTIONS.jobPreparation.minTerm - 1) windows.items.push(entry('window:opening', ADVISORIES.windows.opening, { minTerm: ACTIONS.jobPreparation.minTerm }, false));
    for (const option of evaluateEndings(state).options) {
      if (['notQualified', 'delayed'].includes(option.id)) continue;
      const unmet = option.requirements.filter((item) => !item.met);
      directions.items.push({
        id: 'direction:' + option.id,
        title: option.title,
        detail: unmet.length ? '' : ADVISORIES.directions.allMet,
        tag: fill(unmet.length ? ADVISORIES.directions.tagUnmet : ADVISORIES.directions.tagMet, { count: unmet.length }),
        tagTone: unmet.length ? ADVISORIES.directions.tagToneUnmet : ADVISORIES.directions.tagToneMet,
        urgent: false,
        detailList: unmet.map((requirement) => fill(ADVISORIES.directions.unmet, { label: requirement.label, value: formatValue(requirement.value) }))
      });
    }
    // 意向锁定后的目标差距卡：插在四方向之前；gaps 由 positionAvailability 填充。
    if (own(POSITIONS, state.targetPosition || '')) {
      const position = POSITIONS[state.targetPosition];
      const check = positionAvailability(state, state.targetPosition);
      directions.items.unshift({
        id: 'direction:target',
        title: fill(ADVISORIES.targetPosition.title, { title: position.title }),
        detail: check.ok ? ADVISORIES.targetPosition.readyDetail : '',
        tag: check.ok ? ADVISORIES.targetPosition.tagReady : fill(ADVISORIES.targetPosition.tagGap, { count: check.gaps.length }),
        tagTone: check.ok ? ADVISORIES.targetPosition.tagToneReady : ADVISORIES.targetPosition.tagToneGap,
        urgent: false,
        detailList: check.gaps
      });
    }
    const groups = [chains, duties, windows, directions, settled].filter((group) => group.items.length);
    for (const group of groups) group.items.sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0));
    // 角标语义 = 待办 + 方向差距；settled（有了下落的）不计入 total 与 urgentCount。
    const countable = groups.filter((group) => group.id !== 'settled');
    return { groups, total: countable.reduce((sum, group) => sum + group.items.length, 0), urgentCount: countable.reduce((sum, group) => sum + group.items.filter((item) => item.urgent).length, 0) };
  }
  // 我的简历：experiences 的结构化档案视图（只认档案、不认链状态），供「记录」渲染与后续岗位门槛判定。
  // 纯只读；多段就绪——两条同类型经历就是两项，未来多段实习零存档成本。
  function resume(state) {
    const sectionDefs = RESUME.sections;
    const sections = sectionDefs.map((section) => ({ id: section.id, title: section.title, items: [] }));
    const others = [];
    for (const item of state.experiences) {
      const position = own(POSITIONS, item.positionId || '') ? POSITIONS[item.positionId] : null;
      const entry = {
        term: item.term,
        type: item.type,
        ...(position ? { positionId: item.positionId, company: COMPANIES[position.company].name, title: position.title, tier: position.tier } : {})
      };
      const section = sections.find((candidate) => candidate.id === item.type);
      if (section) section.items.push(entry);
      else others.push(entry);
    }
    const count = (id) => sections.find((section) => section.id === id).items.length;
    const requirements = { hasInternship: count('internship') > 0, hasProject: count('project') > 0, hasContest: count('contest') > 0, hasClub: count('club') > 0 };
    return { sections, others, requirements };
  }
  const lastExperienceTerm = (state, type) => state.experiences
    .filter((item) => item.type === type).reduce((max, item) => Math.max(max, item.term), 0);
  // 实习完成门槛（三期）：累计实际投入达到岗位的 workRequirement 才算完成。
  // 旧档兼容：progress ≥ 2 的旧链一律视为已达标（grandfather），之后继续投入也不改变结论。
  function internshipRequirementMet(state) {
    const chain = state.chains.internship;
    if (chain.status !== 'active') return false;
    if (chain.progress >= 2) return true;
    const position = own(POSITIONS, chain.positionId || '') ? POSITIONS[chain.positionId] : null;
    if (!position || chain.workTime === undefined || chain.workEnergy === undefined) return false;
    return chain.workTime >= position.workRequirement.time && chain.workEnergy >= position.workRequirement.energy;
  }
  // 累计投入进度：供投入卡与「手头的事」共用；非进行中的实习返回 null。
  function internshipProgress(state) {
    if (state.chains.internship.status !== 'active') return null;
    const chain = state.chains.internship;
    const position = own(POSITIONS, chain.positionId || '') ? POSITIONS[chain.positionId] : null;
    const requirement = position ? position.workRequirement : null;
    return {
      workTime: chain.workTime || 0,
      workEnergy: chain.workEnergy || 0,
      reqTime: requirement ? requirement.time : 0,
      reqEnergy: requirement ? requirement.energy : 0,
      met: internshipRequirementMet(state)
    };
  }
  // 岗位门槛唯一口径：南门岗位对话框与 executeAction 共用同一判定。纯只读，零随机数。
  // gaps 是填充后的未达标行（供「往哪走」目标差距卡的 detailList），reason 是单句摘要（供 toast/禁用提示）。
  function positionAvailability(state, positionId) {
    if (!own(POSITIONS, positionId)) return { ok: false, reason: '未知岗位', gaps: [] };
    const position = POSITIONS[positionId];
    const rows = ADVISORIES.targetPosition.rows;
    const chain = state.chains.internship;
    if (chain.status === 'active') return { ok: false, reason: rows.chainActive, gaps: [rows.chainActive] };
    if (chain.status === 'missed') return { ok: false, reason: rows.chainMissed, gaps: [rows.chainMissed] };
    if (chain.status === 'completed') {
      const nextTerm = lastExperienceTerm(state, 'internship') + REAPPLY_GAP;
      if (state.term < nextTerm) {
        const gap = fill(rows.reapply, { term: nextTerm });
        return { ok: false, reason: gap, gaps: [gap] };
      }
    }
    if (state.term < position.window[0]) return { ok: false, reason: '第 ' + position.window[0] + ' 学期开始开放', gaps: [fill(rows.windowEarly, { min: position.window[0], term: state.term })] };
    if (state.term > position.window[1]) return { ok: false, reason: '这个岗位的招聘窗口已过', gaps: [fill(rows.windowLate, { max: position.window[1] })] };
    const gaps = [];
    const matched = position.affinity && position.affinity.majors.includes(state.background.major);
    const discounted = matched && position.affinity.gradeDiscount ? position.affinity.gradeDiscount : 0;
    if (position.requires.grade !== undefined) {
      const effectiveGrade = position.requires.grade - discounted;
      const average = averageGrade(state);
      if (average < effectiveGrade) {
        gaps.push(fill(rows.grade, { grade: effectiveGrade, delta: Math.ceil(effectiveGrade - average) }));
        if (discounted) gaps.push(fill(rows.gradeDiscount, { discounted: effectiveGrade }));
        return { ok: false, reason: '平均成绩需达到 ' + effectiveGrade + (discounted ? '（你的专业对口，已降至 ' + effectiveGrade + '）' : ''), gaps };
      }
    }
    const requirementKeys = position.requires.resumeAll || position.requires.resumeAny || [];
    if (requirementKeys.length) {
      const requirements = resume(state).requirements;
      const met = (key) => requirements['has' + key[0].toUpperCase() + key.slice(1)];
      const satisfied = position.requires.resumeAll
        ? (matched && position.affinity.relaxToAny ? requirementKeys.some(met) : requirementKeys.every(met))
        : requirementKeys.some(met);
      if (!satisfied) {
        const labels = requirementKeys.map((key) => REQUIREMENT_LABELS[key]);
        if (position.requires.resumeAny || (matched && position.affinity.relaxToAny)) {
          gaps.push(fill(rows.resumeAny, { labels: labels.join(' / ') }));
          return { ok: false, reason: (position.requires.resumeAll ? '对口专业放宽为：' : '还缺简历要件：') + labels.join(position.requires.resumeAll ? ' 或 ' : ' / ') + '，至少其一', gaps };
        }
        const missing = requirementKeys.filter((key) => !met(key));
        for (const key of missing) gaps.push(fill(rows.resumeMissing, { label: REQUIREMENT_LABELS[key] }));
        return { ok: false, reason: '需要简历要件：' + missing.map((key) => REQUIREMENT_LABELS[key]).join(' 且 '), gaps };
      }
    }
    return { ok: true, reason: '', gaps: [] };
  }
  function continueGame(state, options = {}) {
    const command = commandCheck(state, options, 'continueGame');
    if (!command.ok) return command;
    if (state.phase !== 'summary') return { ok: false, reason: '当前没有待确认的学期总结', state };
    const termStartBonuses = {};
    for (const node of Object.values(GROWTH_NODES)) {
      if (!state.growth?.purchased[node.id]) continue;
      for (const [key, amount] of Object.entries(nodeTermStartBonuses(node))) termStartBonuses[key] = (termStartBonuses[key] || 0) + amount;
    }
    const openingEnergy = RULES.energy + (termStartBonuses.energy || 0);
    const followingTerm = { ...state, term: state.term + 1, phase: 'playing', time: 12, energy: Math.min(RULES.maxEnergy, openingEnergy), preparation: 0, counts: {}, summary: null, selectedCourses: [], exam: null, npcChats: {}, ...(state.relationships ? { relationships: { ...state.relationships, term: state.term + 1, talks: 0, talkGrowth: 0, interactions: 0, ...(state.relationships.zhouNing?.life ? { zhouNing: { ...state.relationships.zhouNing, life: { ...state.relationships.zhouNing.life, energy: 80 } } } : {}) } } : {}) };
    let next = state.term === 8
      ? { ...state, phase: 'endingChoice', endingOptions: evaluateEndings(state), selectedCourses: [], exam: null }
      : attachEvents(!state.economy && followingTerm.term < (options.economyStartTerm || 1) ? followingTerm : startEconomyTerm(followingTerm, options.replayGrants), 'newTerm');
    if (state.term < 8 && next.relationships?.people) next.relationships = {...next.relationships, eventCompanion:null, people:Object.fromEntries(Object.entries(next.relationships.people).map(([id,person])=>[id,{...person,life:{...person.life,energy:80}}]))};
    return commit(state, next, { operation: 'continueGame' }, { action: 'continueGame', title: state.term === 8 ? '评估毕业方向' : '进入下一学期' }, command.commandId);
  }
  function chooseEnding(state, id, options = {}) {
    const command = commandCheck(state, options, 'chooseEnding:' + id);
    if (!command.ok) return command;
    if (state.phase !== 'endingChoice') return { ok: false, reason: '当前不能选择毕业方向', state };
    const ending = state.endingOptions.options.find((item) => item.id === id && item.available);
    if (!ending) return { ok: false, reason: '这个方向的条件还差一点', state };
    const result = { kind: 'graduation', direction: ending.id, title: ending.title, term: 8, reason: '', requirements: clone(ending.requirements), average: state.endingOptions.average, passed: state.endingOptions.passed, experiences: clone(state.experiences), courses: clone(state.courses) };
    return commit(state, { ...state, phase: 'finished', result }, { operation: 'chooseEnding', id }, { action: 'chooseEnding', title: ending.title }, command.commandId);
  }
  // 旧版路人聊天的资源与收益检查，供历史操作重放。
  function npcChatAvailability(state, identityId) {
    if (!own(NPC_CHAT.identities, identityId)) return { ok: false, reason: '这位路人不认识，聊不上', state };
    if (isSick(state)) return { ok: false, reason: ILLNESS_REASON, state };
    if (state.phase !== 'playing') return { ok: false, reason: '现在这个阶段只能闲聊，不消耗资源', state };
    const energy = NPC_CHAT.energyPerMessage;
    if (state.energy < energy) return { ok: false, reason: '精力不够：需要 ' + energy + '，现在剩 ' + state.energy, state };
    const record = (state.npcChats || {})[identityId] || { messages: 0, rewards: 0, preps: 0, timeCharged: false };
    const charged = Object.values(state.npcChats || {}).filter((item) => item && item.timeCharged).length;
    const time = record.messages === 0 && charged < NPC_CHAT.timeChargeCapPerTerm ? NPC_CHAT.timeFirstChatPerIdentity : 0;
    if (state.time < time) return { ok: false, reason: '时间不够：需要 ' + time + '，现在剩 ' + state.time, state };
    return {
      ok: true, reason: '', state, energy, time,
      rewardAvailable: record.rewards < NPC_CHAT.rewardMessagesPerIdentity,
      prepAvailable: NPC_CHAT.academicIdentities.includes(identityId) && record.preps < NPC_CHAT.academicPrepPerIdentity
    };
  }
  // 旧版路人聊天的结算由身份和对话质量决定，不消耗随机数。
  // 每条消息扣精力；学期内每身份首条消息扣时间（整学期有上限）；质量>0 且未超收益次数时加社交/心情；
  // 学业身份（学长/学姐/任课老师/教授）另有学习进度加成，计入平时分（期末按 40% 结算）。
  // 收益名额用尽后仍可闲聊（照扣精力、写历史）；不触发校园事件调度。
  function chatWithNpc(state, payload, options = {}) {
    const identityId = payload && typeof payload === 'object' ? payload.identityId : undefined;
    const command = commandCheck(state, options, 'chatWithNpc:' + identityId);
    if (!command.ok) return command;
    const quality = payload && typeof payload === 'object' ? payload.quality : undefined;
    if (!own(NPC_CHAT.identities, identityId) || !Number.isSafeInteger(quality) || quality < 0 || quality > 2) return { ok: false, reason: '无效的聊天参数', state };
    const check = npcChatAvailability(state, identityId);
    if (!check.ok) return check;
    const record = (state.npcChats || {})[identityId] || { messages: 0, rewards: 0, preps: 0, timeCharged: false };
    const effect = { energy: check.energy, time: check.time };
    const reward = check.rewardAvailable && quality > 0;
    if (reward) Object.assign(effect, NPC_CHAT.qualityEffects[quality]);
    if (reward && check.prepAvailable) effect.preparation = NPC_CHAT.academicPrep[quality];
    const changes = previewChanges(state, effect);
    // 只有真正到账的收益才占用名额：属性已满时不会白白消耗次数。
    const prepGained = changes.preparation > 0;
    const gained = prepGained || changes.social > 0 || changes.mood > 0;
    const nextRecord = { messages: record.messages + 1, rewards: record.rewards + (gained ? 1 : 0), preps: record.preps + (prepGained ? 1 : 0), timeCharged: record.timeCharged || check.time > 0 };
    const next = { ...applyChanges(state, changes), npcChats: { ...(state.npcChats || {}), [identityId]: nextRecord } };
    return commit(state, next, { operation: 'chatWithNpc', identityId, quality }, { action: 'chatWithNpc', identity: '和' + NPC_CHAT.identities[identityId] + '聊天', changes, quality }, command.commandId);
  }
  const ANIMALS = Object.freeze({
    cat: Object.freeze({ label: '小猫', food: '猫零食', price: 30, fedMood: 5, petMood: 4, startledMood: -2, calmMs: 1250, visitMs: 150, maxCalmMs: 2150 }),
    goose: Object.freeze({ label: '明湖的鹅', food: '鹅饲料', price: 40, fedMood: 8, petMood: 7, startledMood: -4, calmMs: 850, visitMs: 150, maxCalmMs: 2050 })
  });
  const ANIMAL_CYCLE_MS = 3400;
  const ANIMAL_CALM_START_MS = 850;

  function animalCalmWindow(state, species) {
    if (!own(ANIMALS, species)) return null;
    const { calmMs, visitMs, maxCalmMs } = ANIMALS[species];
    const width = Math.min(maxCalmMs, calmMs + (state.animalVisits?.[species] || 0) * visitMs);
    return { start: ANIMAL_CALM_START_MS, end: ANIMAL_CALM_START_MS + width };
  }

  function animalCalm(state, species, elapsedMs) {
    const window = animalCalmWindow(state, species);
    return !!window && elapsedMs >= window.start && elapsedMs < window.end;
  }

  function animalAvailability(state, species, choice) {
    if (!own(ANIMALS, species) || !['pet', 'feed'].includes(choice)) return { ok: false, reason: '这个互动无法进行' };
    if (state.phase !== 'playing' || activeMilitary(state)) return { ok: false, reason: '现在还不能进行校园偶遇' };
    if (isSick(state)) return { ok: false, reason: ILLNESS_REASON };
    if (choice === 'feed') {
      const { price } = ANIMALS[species];
      if (state.money < price) return { ok: false, reason: '余额不足，需要 ' + price + ' 元' };
      if (state.mood >= RULES.maxAttribute) return { ok: false, reason: '心情已满' };
    }
    return { ok: true };
  }

  function interactWithAnimal(state, payload, options = {}) {
    const { species, choice, elapsedMs } = payload || {};
    const command = commandCheck(state, options, 'animal');
    if (!command.ok) return command;
    const availability = animalAvailability(state, species, choice);
    if (!availability.ok) return { ...availability, state };
    if (choice === 'pet' && (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0 || elapsedMs >= ANIMAL_CYCLE_MS)) {
      return { ok: false, reason: '抚摸时机无效', state };
    }
    const profile = ANIMALS[species];
    const feed = choice === 'feed';
    const outcome = feed ? 'fed' : animalCalm(state, species, elapsedMs) ? 'petted' : 'startled';
    const mood = feed ? profile.fedMood : outcome === 'petted' ? profile.petMood : profile.startledMood;
    const changes = previewChanges(state, { mood, money: feed ? profile.price : 0 });
    const animalVisits = { cat: 0, goose: 0, ...state.animalVisits };
    const visits = ++animalVisits[species];
    return commit(state, { ...applyChanges(state, changes), animalVisits },
      { operation: 'interactWithAnimal', data: { species, choice, ...(feed ? {} : { elapsedMs }) } },
      { action: 'interactWithAnimal', title: (feed ? '喂食' : '抚摸') + profile.label, animal: { species, outcome, visits }, changes },
      command.commandId);
  }

  function getRelationships(state) { return relationships.read(state); }
  function companionAvailability(state, actionId, investment, legacyStudyLimit = false, sickVisitVersion = 1, legacyClassroom = false) {
    if (!state || state.phase !== 'playing') return { ok: false, reason: '请先完成当前事件、考试或学期流程' };
    if (activeMilitary(state)) return { ok: false, reason: '请先完成军训汇演' };
    if (!relationships.ACTIVITIES[actionId]) return { ok: false, reason: '这个活动暂时不能安排同行' };
    const relation = relationships.read(state);
    if (!relation.zhouNing) return { ok: false, reason: '先在图书馆认识周宁，再约他一起出发' };
    if (relation.interactions >= 4 && actionId !== 'treatment') return { ok: false, reason: '这学期的四次同行已经安排完，仍可以坐下来聊聊天' };
    const current = relationships.life(state);
    if (current.energy < relationships.ACTIVITIES[actionId].effort) return { ok: false, reason: '周宁有点累，想先散步或休息一会儿' };
    const check = availability(state, actionId, investment, undefined, legacyStudyLimit, sickVisitVersion, legacyClassroom);
    if (!check.ok && check.reason === '这项行动的收益已经到头了' && relationships.ACTIVITIES[actionId].recovery && current.energy < 100) {
      const profile = getActionInvestment(state, actionId);
      const preview = profile && previewActionInvestment(state, actionId, investment, sickVisitVersion);
      return resourceCheck(state, preview?.effect || fitnessAdjustedEffect(state, getAction(state, actionId, sickVisitVersion), actionId));
    }
    return check;
  }
  function zhouNingAvailability(state, type, investment, characterVersion = 0, legacyStudyLimit = false) {
    if (!state || state.phase !== 'playing') return { ok: false, reason: '请先完成当前事件、考试或学期流程' };
    if (activeMilitary(state)) return { ok: false, reason: '请先完成军训汇演' };
    if (isSick(state)) return { ok: false, reason: ILLNESS_REASON };
    const relation = relationships.read(state);
    const person = relation.zhouNing;
    if (!person) return { ok: false, reason: '先去图书馆自习，认识周宁' };
    if (type === 'talk') {
      if (relation.talks >= 2 || relation.talkGrowth >= 8) return { ok: false, reason: '这学期已经认真聊过两次，下学期再分享新近况吧' };
      return resourceCheck(state, { energy: 2 });
    }
    if (!['study', 'presentation'].includes(type)) return { ok: false, reason: '未知人物互动' };
    if (type === 'presentation' && person.presentation) return { ok: false, reason: '你们已经完成这次课程展示练习，经历已保留' };
    if (relation.interactions >= (characterVersion === 2 || person.life ? 4 : 2)) return { ok: false, reason: characterVersion === 2 || person.life ? '这学期的四次同行已经安排完，下学期再约吧' : '这学期与周宁的两次正式互动已经安排完了' };
    if (type === 'study') return availability(state, 'selfStudy', investment, undefined, legacyStudyLimit);
    const shared = person.studies > 0 || Object.values(person.life?.activities || {}).some(count => count > 0);
    if (person.familiarity < 30 || !shared) return { ok: false, reason: characterVersion === 2 || person.life ? '相识度达到 30，并共同参加过活动后，周宁会向你说起这件事' : '相识度达到 30，并且至少一起学习过一次后开放' };
    if (state.eventFlags[instanceFor(state, 'zhouNingPresentation').instanceId]) return { ok: false, reason: '这学期已暂缓这次练习，下学期可重新安排' };
    return { ok: true, reason: '' };
  }
  function interactWithZhouNing(state, type, options = {}) {
    const command = commandCheck(state, options, 'zhouNing:' + type);
    if (!command.ok) return command;
    if (!['talk', 'presentation'].includes(type)) return { ok: false, reason: '请选择聊天或人物事件，共同学习从自习行动结算', state };
    const characterVersion = options.characterVersion || 0;
    if (![0, 2].includes(characterVersion)) return { ok: false, reason: '人物规则版本无效', state };
    const check = zhouNingAvailability(state, type, undefined, characterVersion);
    if (!check.ok) return { ...check, state };
    if (type === 'presentation') {
      const relation = relationships.read(state);
      const next = { ...state, phase: 'eventPending', pendingEvent: instanceFor(state, 'zhouNingPresentation'), ...(characterVersion === 2 ? { relationships: { ...relation, zhouNing: { ...relation.zhouNing, life: relationships.life(state) } } } : {}) };
      return commit(state, next, { operation: 'interactWithZhouNing', id: type, ...(characterVersion ? { characterVersion } : {}) }, { action: 'zhouNing', title: '周宁邀请你陪他练习课程展示', changes: previewChanges(state, {}) }, command.commandId);
    }
    const relation = relationships.read(state);
    const growth = Math.min(8 - relation.talkGrowth, 4 + relationships.socialBonus(state));
    const person = relationships.grow(relation.zhouNing, growth);
    if (characterVersion === 2) {
      const current = relationships.life(state);
      person.life = { ...current, mood: Math.min(100, current.mood + 3), energy: Math.max(0, current.energy - 2) };
    }
    const changes = previewChanges(state, { energy: 2, social: 1, mood: 2 });
    const next = { ...applyChanges(state, changes), relationships: { ...relation, talks: relation.talks + 1, talkGrowth: relation.talkGrowth + growth, zhouNing: person } };
    const relationship = { characterId: 'zhouNing', kind: 'talk', gained: person.familiarity - relation.zhouNing.familiarity, familiarity: person.familiarity, description: characterVersion === 2 ? relationships.dialogue(next, relation.talks ? 'goal' : 'care') : relationships.greeting(next) };
    return commit(state, next, { operation: 'interactWithZhouNing', id: type, ...(characterVersion ? { characterVersion } : {}) }, { action: 'zhouNing', title: characterVersion === 2 ? '与周宁聊聊近况' : '与周宁交流学习近况', changes, relationship }, command.commandId);
  }
  function withAgent(state, agent) {
    const relation = relationships.read(state);
    return { ...state, relationships: { ...relation, zhouNing: { ...relation.zhouNing, life: relationships.life(state), agent } } };
  }
  function withAbilities(state) {
    const relation = relationships.read(state);
    return { ...state, relationships: { ...relation, zhouNing: { ...relation.zhouNing, abilities: relationships.abilities(state) } } };
  }
  function rememberAgentActivity(state, next, id) {
    if (!relationships.read(state).zhouNing?.agent) return next;
    const saved = characterAgent.read(state);
    return withAgent(next, { ...saved, proposal: saved.proposal?.id === id ? null : saved.proposal,
      lastInviteAction: saved.proposal?.id === id ? characterAgent.actionCount(state) + 1 : saved.lastInviteAction,
      messages: [...saved.messages, { role: 'assistant', content: relationships.afterActivity(id), term: state.term }].slice(-12) });
  }
  function zhouNingCandidates(state) {
    if (!state || !relationships.read(state).zhouNing) return [];
    const result = Object.entries(relationships.ACTIVITIES).filter(([id]) => companionAvailability(state, id, undefined, true, 0).ok).map(([id, item]) => ({ id, label: item.label }));
    if (zhouNingAvailability(state, 'presentation', undefined, 2).ok) result.push({ id: 'presentation', label: '陪周宁练习课程展示' });
    return result;
  }
  function zhouNingOpportunity(state) {
    if (!state || isSick(state) || activeMilitary(state) || !selectedCoursesOf(state).length) return null;
    return characterAgent.opportunity(state, zhouNingCandidates(state));
  }
  function recordZhouNingDialogue(state, payload, options = {}) {
    const check = commandCheck(state, options, 'zhouDialogue');
    if (!check.ok) return check;
    const bad = reason => ({ ok: false, reason, state });
    if (!relationships.read(state).zhouNing || !payload || !['chat', 'proactive', 'cameo'].includes(payload.kind) || !['online', 'local'].includes(payload.source)
        || typeof payload.say !== 'string' || !payload.say.trim() || payload.say.length > 180 || typeof payload.text !== 'string' || payload.text.length > 240 || typeof payload.intent !== 'string') return bad('人物对话格式无效');
    const saved = characterAgent.read(state);
    if (payload.kind === 'chat' && (!payload.text.trim() || !['playing', 'eventPending', 'examPending', 'summary', 'endingChoice'].includes(state.phase))) return bad('现在不能继续这段对话');
    if (payload.kind === 'chat' && saved.chats >= 120) return bad('这学期已经聊了很久，先去经历一些新的校园生活吧');
    const opportunity = payload.kind === 'chat' ? null : zhouNingOpportunity(state);
    if (payload.kind !== 'chat' && (!opportunity || opportunity.kind !== payload.kind || opportunity.key !== payload.trigger || payload.text !== '')) return bad('这次相遇的时机已经过去');
    const candidates = opportunity ? opportunity.candidates : zhouNingCandidates(state);
    if (payload.intent !== 'none' && !candidates.some(item => item.id === payload.intent)) return bad('周宁提出的安排现在不可用');
    let agent = { ...saved, messages: [...saved.messages, ...(payload.text ? [{ role: 'user', content: payload.text, term: state.term }] : []), { role: 'assistant', content: payload.say, term: state.term }].slice(-12) };
    if (payload.kind === 'chat') agent.chats++;
    else agent = { ...agent, checked: [...agent.checked, payload.trigger], invitations: agent.invitations + (payload.kind === 'cameo' || payload.intent !== 'none' ? 1 : 0), lastInviteAction: characterAgent.actionCount(state) };
    if (payload.intent !== 'none') agent.proposal = { id: payload.intent, createdRevision: state.revision + 1, term: state.term };
    if (payload.kind === 'cameo') agent.cameo = { instanceId: state.pendingEvent.instanceId, eventId: state.pendingEvent.id, say: payload.say };
    let next = withAgent(state, agent);
    const relation = relationships.read(next);
    const subject = payload.kind === 'chat' ? characterAgent.topic(payload.text) : null;
    if (subject) {
      agent = { ...agent, notes: [...(agent.notes || []).filter(item => item.topic !== subject), { topic: subject, text: payload.text, term: state.term }].slice(-4) };
      next = withAgent(next, agent);
    }
    const gained = state.phase === 'playing' && subject && !agent.topics.includes(subject) ? Math.min(2, 8 - relation.talkGrowth) : 0;
    if (gained > 0) {
      agent = { ...agent, topics: [...agent.topics, subject] };
      next.relationships = { ...next.relationships, talkGrowth: relation.talkGrowth + gained, zhouNing: { ...relationships.grow(next.relationships.zhouNing, gained), agent } };
    }
    const data = { kind: payload.kind, text: payload.text, say: payload.say, intent: payload.intent, source: payload.source, ...(payload.trigger ? { trigger: payload.trigger } : {}) };
    return commit(state, next, { operation: 'recordZhouNingDialogue', data }, { action: 'zhouDialogue', title: payload.kind === 'chat' ? '与周宁交谈' : payload.kind === 'cameo' ? '在校园事件中遇见周宁' : '周宁主动联系了你', changes: previewChanges(state, {}), dialogue: { ...data, gained } }, check.commandId);
  }
  function resolveZhouNingProposal(state, answer, options = {}) {
    const check = commandCheck(state, options, 'zhouProposal');
    if (!check.ok) return check;
    const saved = characterAgent.read(state);
    const proposal = saved.proposal;
    if (!proposal || proposal.term !== state.term || !['accept', 'decline'].includes(answer) || options.proposalRevision !== proposal.createdRevision) return { ok: false, reason: '这个邀请已更新，请重新查看', state };
    if (options.npcSupportVersion !== undefined && options.npcSupportVersion !== 1 && options.npcSupportVersion !== 0) return { ok: false, reason: '人物辅助规则版本无效', state };
    const command = { operation: 'resolveZhouNingProposal', id: answer, proposalRevision: proposal.createdRevision, ...(options.npcSupportVersion ? { npcSupportVersion: 1 } : {}) };
    if (answer === 'decline') {
      const say = '好，今天就按你的安排来。等我们都有空了再约，别有压力。';
      const next = withAgent(state, { ...saved, proposal: null, lastInviteAction: characterAgent.actionCount(state), messages: [...saved.messages, { role: 'user', content: '今天先不了，改天吧。', term: state.term }, { role: 'assistant', content: say, term: state.term }].slice(-12) });
      return commit(state, next, command, { action: 'zhouDialogue', title: '暂缓周宁的邀请', changes: previewChanges(state, {}), dialogue: { kind: 'decline', say, gained: 0 } }, check.commandId);
    }
    if (proposal.id === 'basketball') return { ok: false, reason: '请先进入球场，完成真实投篮后再结算', state };
    const result = proposal.id === 'presentation'
      ? interactWithZhouNing(state, 'presentation', { ...options, characterVersion: 2 })
      : executeAction(state, proposal.id, { ...options, companionId: 'zhouNing', relationshipVersion: 1, characterVersion: 2 });
    if (!result.ok) return result;
    const next = withAgent(result.state, { ...saved, proposal: null, messages: [...saved.messages, { role: 'user', content: '好，就这样安排。', term: state.term }, { role: 'assistant', content: proposal.id === 'presentation' ? '谢谢你愿意听我讲，我把准备的内容拿出来。' : relationships.afterActivity(proposal.id), term: state.term }].slice(-12) });
    if (result.entry.investment) command.investment = result.entry.investment.amount;
    if (result.entry.command.sickVisitVersion) command.sickVisitVersion = result.entry.command.sickVisitVersion;
    return commit(state, next, command, result.entry, check.commandId);
  }
  function validateState(state) {
    const validator = typeof module !== 'undefined' && module.exports ? require('./state-validation.js') : root.CampusStateValidation;
    return validator.validate(state, api, random);
  }
  function replay({ nickname, seed, commands, finalState, economy = finalState?.economy, legacyEconomy = false, economyStartTerm = legacyEconomy ? 2 : 1, relationshipsInitialized = false, onStep }) {
    const replayGrants = economy?.grants;
    let state = createGame({ nickname, seed, replayGrants, legacyEconomy: legacyEconomy || economyStartTerm > 1 });
    if (relationshipsInitialized) state.relationships = relationships.create();
    for (const [index, command] of commands.entries()) {
      const before = state;
      const args = { commandId: command.commandId || 'replay:' + index, expectedRevision: state.revision, eventInstanceId: command.eventInstanceId, investment: command.investment, extra: command.extra, positionId: command.positionId, economyStartTerm, relationshipVersion: command.relationshipVersion || 0, companionId: command.companionId, characterVersion: command.characterVersion || 0, proposalRevision: command.proposalRevision, agentProposalRevision: command.agentProposalRevision, zhouCameo: command.zhouCameo, npcCastVersion: command.npcCastVersion || 0, npcId: command.npcId, npcSupportVersion: command.npcSupportVersion || 0, npcEmotionVersion: command.npcEmotionVersion || 0 };
      args.replayGrants = replayGrants;
      args.legacyStudyLimit = !state.history.some(entry => entry.term === state.term && entry.command.operation === 'submitLibraryStudy');
      // Older visit commands preserve their original fitness cost when replayed.
      args.sickVisitVersion = command.sickVisitVersion ?? 0;
      args.legacyClassroom = command.investment === 30;
      args.practiceVersion = command.practiceVersion ?? 0;
      const handlers = { executeAction: () => executeAction(state, command.id, args), purchaseGrowth: () => purchaseGrowth(state, command.id, args), completeBasketball: () => completeBasketball(state, command.hits, args), submitEventChoice: () => submitEventChoice(state, command.id, args), selectCourses: () => selectCourses(state, command.id, args), chooseBudget: () => chooseBudget(state, command.id, args), beginExam: () => beginExam(state, args), updateExamAnswers: () => updateExamAnswers(state, command.id, args), submitExam: () => submitExam(state, command.id, args), cheatExam: () => cheatExam(state, args), endTerm: () => endTerm(state, args), continueGame: () => continueGame(state, args), chooseEnding: () => chooseEnding(state, command.id, args), chatWithNpc: () => chatWithNpc(state, { identityId: command.identityId, quality: command.quality }, args), setTargetPosition: () => setTargetPosition(state, command.id, args), settleInternship: () => settleInternship(state, args) };
      handlers.beginNpcConversation = () => api.beginNpcConversation(state, command.data, args);
      handlers.endNpcConversation = () => api.endNpcConversation(state, command.data, args);
      handlers.recordNpcDialogue = () => api.recordNpcDialogue(state, command.data, { ...args, replayHistoricalCandidates: true });
      handlers.meetZhouNingAtLibrary = () => meetZhouNingAtLibrary(state, args);
      handlers.submitLibraryStudy = () => submitLibraryStudy(state, command.data, { ...args, legacyStudyEncounter: command.studyEncounterVersion === undefined });
      handlers.finishLibraryStudy = () => finishLibraryStudy(state, command.id, args);
      const storyOptions = { ...args, replayLegacyStory: command.data?.storyVersion === undefined };
      handlers.resolveNpcProposal = () => api.resolveNpcProposal(state, command.data, storyOptions);
      handlers.confessNpc = () => api.confessNpc(state, command.data, args);
      handlers.runNpcStory = () => api.runNpcStory(state, command.data, storyOptions);
      handlers.attachNpcToEvent = () => api.attachNpcToEvent(state, command.npcId, args);
      handlers.interactWithAnimal = () => interactWithAnimal(state, command.data, args);
      handlers.interactWithZhouNing = () => interactWithZhouNing(state, command.id, args);
      handlers.recordZhouNingDialogue = () => recordZhouNingDialogue(state, command.data, args);
      handlers.resolveZhouNingProposal = () => resolveZhouNingProposal(state, command.id, args);
      if (!own(handlers, command.operation)) return { ok: false, reason: '第 ' + (index + 1) + ' 步操作未知', state };
      const result = handlers[command.operation]();
      if (!result.ok) {
        if (onStep) onStep({ index, command, before, result, ok: false, state: before });
        return { ...result, reason: '第 ' + (index + 1) + ' 步：' + result.reason };
      }
      state = result.state;
      if (onStep) onStep({ index, command, before, result, ok: true, state });
    }
    return { ok: true, state };
  }
  const api = { RULES, FAMILIES, PREVIOUS_ALLOWANCES, openingBudget, ACTION_EXTRAS, GROWTH_NODES, GROWTH_DIMENSIONS, growthRequirements, growthAvailability, growthStatus, purchaseGrowth, BUDGET_DIMENSIONS, DEFAULT_BUDGET, BUDGET_CONFIG_VERSION, budgetPlan, currentGrant, activeBudget, housingFor, placeFor, placeDescription, applyDormEventBonus, eventChoiceEffect, familyForSeed, budgetFor, getActionExtra, actionExtraAvailability, FITNESS_TIERS, BASKETBALL, fitnessTier, isSick, fitnessAdjustedEffect, ILLNESS_REASON, SICK_LEAVE_ID, TERM_NAMES, BACKGROUNDS, PLACES, ACTIONS, ACTION_INVESTMENTS, EVENTS, EVENT_INVESTMENTS, LEGACY_INVESTMENTS, ENDINGS, TERMINAL_ENDINGS, CHAIN_NAMES, AI_CHAT, NPC_CHAT, COURSES, SUBJECTS, QUESTIONS, LEGACY_QUESTIONS, courseById, coursesForTerm, generateExam, ratingFor, gradeFor, createGame, validateNickname, getAction, getActionInvestment, previewActionInvestment, getEventInvestment, previewEventInvestment, averageGrade, economySummary, economyTag, basketballReward, availability, previewChanges, executeAction, completeBasketball, eventAvailability, submitEventChoice, previewSettlement, selectCourses, chooseBudget, beginExam, updateExamAnswers, submitExam, cheatExam, endTerm, continueGame, evaluateEndings, advisories, ADVISORIES, resume, RESUME, COMPANIES, POSITIONS, positionAvailability, REAPPLY_GAP, internshipRequirementMet, internshipProgress, settleInternship, setTargetPosition, REQUIREMENT_LABELS, TIER_LABELS, chooseEnding, npcChatAvailability, chatWithNpc, validateState, stateBrief, replay, getTermStage, resumeRequiredEvents };
  Object.assign(api, { getRelationships, companionAvailability, zhouNingAvailability, interactWithZhouNing, relationshipRules: relationships, characterAgent, zhouNingCandidates, zhouNingOpportunity, recordZhouNingDialogue, resolveZhouNingProposal, npcSupport });
  Object.assign(api, { RANDOM_POOL, CAMPUS_SCHEDULE });
  Object.assign(api, { LIBRARY_STUDY, libraryStudyAvailability, libraryStudyIntroduction, canMeetZhouNingAtLibrary, meetZhouNingAtLibrary,
    planLibraryStudy, submitLibraryStudy, pendingLibraryStudy, libraryStudyReviewAvailable, finishLibraryStudy });
  Object.assign(api, { ANIMALS, ANIMAL_CYCLE_MS, animalCalmWindow, animalCalm, animalAvailability, interactWithAnimal });
  Object.assign(api, npcGame.install(api, { commandCheck, commit, resourceCheck, applyChanges, attachEvents, activeMilitary }));
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CampusGame = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
