(function (root) {
  'use strict';
  function validate(state, game, random) {
    const { RULES, ACTIONS, EVENTS, EVENT_INVESTMENTS, BASKETBALL, GROWTH_NODES, TERM_NAMES, CHAIN_NAMES, COURSES, SUBJECTS, QUESTIONS, LEGACY_QUESTIONS, TERMINAL_ENDINGS, gradeFor, ratingFor, NPC_CHAT, POSITIONS } = game;
    const fail = (reason) => ({ ok: false, reason: '存档状态无效：' + reason });
    const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
    const usesSupport = Array.isArray(state?.history) && state.history.some(entry => entry?.command?.npcSupportVersion === 1);
    const usesLibraryStudy = Array.isArray(state?.history) && state.history.some(entry => entry?.command?.operation === 'submitLibraryStudy');
    const attribute = (value, min = 0, max = 100) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max && (usesSupport ? game.npcSupport.round(value) === value : Number.isInteger(value));
    const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
    const own = (value, key) => typeof key === 'string' && Object.hasOwn(value, key);
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const validInvestment = entry => {
      if (entry.investment === undefined) return true; // Earlier saves have fixed event rewards.
      let profiles;
      if (entry.action && ['executeAction', 'resolveZhouNingProposal','resolveNpcProposal'].includes(entry.command?.operation)) {
        // A successful transfer changes the current bonus, but earlier allocations
        // still use the original college's discount and must remain readable.
        const original = game.createGame({ seed: state.rng.seed }).background;
        const legacyClassroom = entry.action === 'study' && entry.command.investment === 30;
        profiles = [state.background, original].map(background => game.getActionInvestment({ ...state, background }, entry.action, legacyClassroom) || game.LEGACY_INVESTMENTS.actions[entry.action]);
      } else profiles = [EVENT_INVESTMENTS[entry.event + ':' + entry.choice], game.LEGACY_INVESTMENTS.events[entry.event + ':' + entry.choice]].filter(Boolean);
      const value = entry.investment;
      return profiles.some(profile => profile && object(value) && integer(value.amount, profile.min, profile.max) && value.resource === profile.resource
        && ['light', 'steady', 'deep'].includes(value.level) && Object.hasOwn(profile.outcomes, value.outcome)
        && (value.tier === undefined || profile.tiers?.some(tier => tier.id === value.tier && tier.amount === value.amount))
        && typeof value.description === 'string' && value.description.length > 0 && value.description.length <= 1000);
    };
    try {
      if (!object(state)) return fail('缺少状态对象');
      if (state.version !== RULES.version || state.rulesVersion !== RULES.version || state.saveFormatVersion !== RULES.saveFormatVersion) return fail('格式或规则版本不兼容');
      if (typeof state.appVersion !== 'string' || !state.appVersion.length || state.appVersion.length > 64) return fail('程序版本标记');
      // 昵称在创建时严格校验（见 game.validateNickname）；旧档可能含宽松规则的昵称，加载时只做基本检查。
      if (typeof state.nickname !== 'string' || !state.nickname.trim() || state.nickname !== state.nickname.trim() || [...state.nickname].length > 12 || /[\u0000-\u001f\u007f]/.test(state.nickname)) return fail('昵称');
      if (!integer(state.term, 1, 8) || !['playing', 'eventPending', 'examPending', 'summary', 'endingChoice', 'finished', 'ended'].includes(state.phase) || !integer(state.revision, 0, 2000)) return fail('学期、阶段或状态版本');
      for (const [key, max] of [['time', 12], ['energy', 100], ['money', 1000000], ['social', 100], ['fitness', 100], ['mood', 100], ['preparation', 100], ['furtherStudy', 100], ['jobPreparation', 100]]) if (!(['time', 'energy', 'money'].includes(key) ? integer(state[key], 0, max) : attribute(state[key], 0, max))) return fail(key);
      if (state.cardDebt !== undefined && !integer(state.cardDebt, 0, 1000000)) return fail('校园卡待还款');
      // Optional so older saves remain unchanged until the first purchase.
      if (state.growth !== undefined) {
        const growth = state.growth;
        if (!object(growth) || growth.version !== 1 || !object(growth.purchased) || Object.keys(growth).length !== 2
          || Object.keys(growth.purchased).length < 1 || !Object.entries(growth.purchased).every(([id, record]) => own(GROWTH_NODES, id)
            && object(record) && Object.keys(record).length === 2 && integer(record.term, 1, state.term) && integer(record.revision, 1, state.revision))) return fail('校园养成节点');
      }
      // 求职意向是可选字段（旧档没有）：存在时必须指向岗位库中的岗位；null 表示明确取消。
      if (state.targetPosition !== undefined && state.targetPosition !== null && !own(POSITIONS, state.targetPosition)) return fail('求职意向');
      if (state.economy !== undefined) {
        const e = state.economy;
        if (!object(e) || ![1, 2].includes(e.version) || e.familyId !== game.familyForSeed(state.rng.seed).id || !integer(e.startTerm, 1, state.term) || !Array.isArray(e.grants) || e.grants.length !== state.term - e.startTerm + 1) return fail('家庭与学期预算');
        const family = game.FAMILIES.find(item => item.id === e.familyId);
        let sawBudget = false;
        let sawCurrentAllowance = false;
        for (const [index, grant] of e.grants.entries()) {
          if (!object(grant) || grant.term !== e.startTerm + index || !integer(grant.openingMoney, 0, 1000000)) return fail('学期拨款记录');
          if (grant.allowance === family.termAllowance) sawCurrentAllowance = true;
          else if (sawCurrentAllowance || grant.allowance !== game.PREVIOUS_ALLOWANCES[family.id]) return fail('学期拨款记录');
          const reserved = game.openingBudget(grant.openingMoney + grant.allowance);
          if (!integer(grant.livingCost, 0, 1000000) || !integer(grant.debtPaid, 0, Math.max(0, grant.allowance - reserved.costs.total)) || grant.moneyAfter !== grant.openingMoney + grant.allowance - grant.livingCost - grant.debtPaid) return fail('学期拨款记录');
          if (grant.budget !== undefined) {
            sawBudget = true;
            if (e.version !== 2) return fail('学期预算版本');
            const plan = game.budgetPlan(grant.budget);
            if (!plan || !same(grant.budgetCosts, plan.costs) || grant.livingCost !== plan.costs.total) return fail('学期预算档位');
            if (grant.budgetChosen === true) {
              if (grant.budgetDelta !== plan.costs.total - reserved.costs.total) return fail('学期预算快照');
              if (grant.budgetConfig === game.BUDGET_CONFIG_VERSION) {
                // 当前预算表生成的快照：与配置严格比对，防篡改。
                if (!same(grant.budgetEffects, plan.effects) || !same(grant.budgetModifiers, plan.modifiers)) return fail('学期预算快照');
              } else {
                // 旧预算表（无 budgetConfig 标记）的存档：只做结构校验，调表不破坏旧档；
                // 运行时的休息/宿舍加成按当前配置即时计算，不受旧快照影响。
                const effects = grant.budgetEffects;
                const modifiers = grant.budgetModifiers;
                if (!object(effects) || !['mood', 'social', 'energy', 'fitness'].every(key => integer(effects[key], -100, 100))) return fail('学期预算快照');
                if (!object(modifiers) || !Number.isFinite(modifiers.restMultiplier) || modifiers.restMultiplier <= 0 || modifiers.restMultiplier > 3 || !integer(modifiers.dormMood, -10, 10) || !integer(modifiers.dormSocial, -10, 10)) return fail('学期预算快照');
              }
            } else if (grant.budgetChosen === false) {
              if (!same(grant.budget, reserved.selection) || plan.costs.total !== reserved.costs.total || !same(grant.budgetEffects, { mood: 0, social: 0, energy: 0, fitness: 0 }) || !same(grant.budgetModifiers, { restMultiplier: 1, dormMood: 0, dormSocial: 0 }) || grant.budgetDelta !== 0) return fail('未确认预算快照');
            } else return fail('学期预算确认标记');
          } else if (sawBudget) return fail('学期预算迁移顺序');
          if (grant.term === 1 ? grant.openingMoney !== 0 : grant.openingMoney !== state.courses[grant.term - 2]?.moneyAfter) return fail('结余结转');
        }
      }
      const totalDebt = state.history.reduce((sum, entry) => sum + (entry.cardDebtAdded || 0) - (entry.cardDebtPaid || 0), 0) - (state.economy?.grants || []).reduce((sum, grant) => sum + grant.debtPaid, 0);
      if ((state.cardDebt || 0) !== totalDebt) return fail('校园卡还款记录');
      // 旧存档没有选课/考试字段，读取时按“未选课”处理；一旦存在就必须结构完整。
      const selectedCourses = state.selectedCourses === undefined ? [] : state.selectedCourses;
      if (!Array.isArray(selectedCourses) || ![0, 3].includes(selectedCourses.length) || new Set(selectedCourses).size !== selectedCourses.length || !selectedCourses.every((id) => COURSES.some((course) => course.id === id))) return fail('选课记录');
      const exam = state.exam === undefined ? null : state.exam;
      if (exam !== null) {
        if (!object(exam) || !Array.isArray(exam.questions) || exam.questions.length !== 5 || !Array.isArray(exam.answers) || ![0, 5].includes(exam.answers.length) || !Array.from(exam.answers).every((answer) => answer === null || integer(answer, 0, 3)) || exam.score !== null || exam.submitted !== false) return fail('试卷结构');
        if (exam.generator !== undefined && exam.generator !== 'v2') return fail('试卷版本');
        if (!exam.questions.every((question) => object(question) && typeof question.id === 'string' && question.id.length < 80 && typeof question.prompt === 'string' && question.prompt.length < 500 && Array.isArray(question.options) && question.options.length === 4 && question.options.every((option) => typeof option === 'string' && option.length < 200) && integer(question.answer, 0, 3) && question.points === 20 && own(SUBJECTS, question.subject) && COURSES.some((course) => course.id === question.courseId) && typeof question.courseName === 'string' && question.courseName.length < 200)) return fail('试卷题目');
        if (exam.generator !== 'v2') {
          const legacyMatch = (question) => {
            const bank = [...(LEGACY_QUESTIONS[question.subject] || []), ...(QUESTIONS[question.subject] || [])].find((item) => item.id === question.id);
            return !!bank && bank.prompt === question.prompt && bank.answer === question.answer && bank.options.length === question.options.length && bank.options.every((option, index) => option === question.options[index]);
          };
          if (!exam.questions.every(legacyMatch)) return fail('旧试卷内容');
        }
      }
      if ((state.phase === 'examPending') !== (exam !== null)) return fail('阶段与试卷不一致');
      if (!object(state.rng) || state.rng.algorithm !== 'mulberry32-v1' || typeof state.rng.seed !== 'string' || !state.rng.seed.length || state.rng.seed.length > 64 || !integer(state.rng.value, 0, 4294967295) || !integer(state.rng.calls, 2, 2010)) return fail('随机数状态');
      if (state.rng.value !== ((random.create(state.rng.seed).value + Math.imul(0x6D2B79F5, state.rng.calls)) >>> 0)) return fail('随机数调用位置');
      // 入学背景核对：转专业成功才会更换学院方向。新存档按操作历史重放精确核对；
      // 旧版本存档或无法重放的存档退化为结构校验（学院、专业必须与配置一致，未转专业时必须与入学时一致）。
      // 重放需要创建时合法的新昵称，旧档昵称不合新规则时用默认昵称重放（昵称不参与随机数抽取，入学背景不受影响）。
      const replayNickname = game.validateNickname(state.nickname).ok ? state.nickname : '北交同学';
      const initialBackground = game.createGame({ nickname: replayNickname, seed: state.rng.seed }).background;
      const backgroundReplay = game.replay({ nickname: replayNickname, economy: state.economy, seed: state.rng.seed, legacyEconomy: !state.economy || state.economy.startTerm > 1, economyStartTerm: state.economy?.startTerm ?? 9, relationshipsInitialized: state.relationships !== undefined, commands: state.history.map((entry) => entry.command) });
      if (state.animalVisits !== undefined || state.history.some(entry => entry.command?.operation === 'interactWithAnimal')) {
        const visits = state.animalVisits;
        const replayed = backgroundReplay.state?.animalVisits;
        if (!backgroundReplay.ok || !object(visits) || Object.keys(visits).length !== 2 || !replayed
          || visits.cat !== replayed.cat || visits.goose !== replayed.goose) return fail('动物互动次数与历史不一致');
      }
      if ((state.npcConversation !== undefined || backgroundReplay.state?.npcConversation !== undefined)
        && (!backgroundReplay.ok || !same(state.npcConversation, backgroundReplay.state.npcConversation))) return fail('对话轮次与历史不一致');
      if (backgroundReplay.ok && !same(state.growth ?? null, backgroundReplay.state.growth ?? null)) return fail('校园养成购买记录');
      if ((usesSupport || usesLibraryStudy) && (!backgroundReplay.ok || !['time', 'energy', 'money', 'social', 'fitness', 'mood', 'preparation', 'furtherStudy', 'jobPreparation', 'rng'].every(key => same(state[key], backgroundReplay.state[key])))) return fail(usesLibraryStudy ? '玩家收获与自习结算历史不一致' : '玩家收获与辅助结算历史不一致');
      if (usesLibraryStudy && state.counts?.selfStudy !== backgroundReplay.state.counts.selfStudy) return fail('图书馆自习次数');
      const transferred = state.eventHistory.some((entry) => entry.event === 'transferResult' && entry.choice === 'check') && state.experiences.some((item) => item.type === 'transfer');
      const legacyBackground = (background) => game.BACKGROUNDS.some((item) => item.id === background.id && item.college === background.college && (item.legacyMajors || []).includes(background.major));
      const validBackground = (background) => game.BACKGROUNDS.some((item) => item.id === background.id && item.college === background.college && item.majors.includes(background.major));
      const legacy = legacyBackground(state.background);
      const backgroundOk = legacy
        ? (transferred ? state.background.id !== initialBackground.id : state.background.id === initialBackground.id)
        : (backgroundReplay.ok ? same(state.background, backgroundReplay.state.background) : validBackground(state.background) && (transferred ? state.background.id !== initialBackground.id : same(state.background, initialBackground)));
      if (!backgroundOk) return fail('入学背景');
      if (backgroundReplay.ok && !legacy) {
        if (!same(selectedCourses, backgroundReplay.state.selectedCourses)) return fail('选课记录');
        // v2 试卷可精确重放；旧版试卷由上面的题库内容比对保护，避免生成算法升级后无法读取。
        if (exam !== null && exam.generator === 'v2' && !same(exam, backgroundReplay.state.exam)) return fail('试卷内容');
        // 意向与实习链岗位的防篡改闭环：重放必须得到相同取值（?? undefined 归一 null/缺省，旧档两侧同为缺省恒过）。
        if ((state.targetPosition ?? undefined) !== (backgroundReplay.state.targetPosition ?? undefined)) return fail('求职意向');
        if ((state.chains.internship.positionId ?? undefined) !== (backgroundReplay.state.chains.internship.positionId ?? undefined)) return fail('实习链岗位');
        // 旧档经历没有岗位字段：只比对新增的岗位部分；缺省（undefined 与 null 归一）两侧一致即可。
        const positionOf = (items) => items.filter((item) => item.type === 'internship').map((item) => [item.term, item.positionId ?? null]);
        const positions = positionOf(state.experiences);
        const replayedPositions = positionOf(backgroundReplay.state.experiences);
        if (positions.length === replayedPositions.length && !same(positions, replayedPositions)) return fail('实习经历岗位');
        // 三期累计投入同样闭环：投入档位记在命令 investment 里，重放可精确重导出；篡改必被识破。
        for (const key of ['workTime', 'workEnergy', 'milestoneSeen']) {
          if ((state.chains.internship[key] ?? null) !== (backgroundReplay.state.chains.internship[key] ?? null)) return fail('实习累计投入');
        }
      }
      for (const key of ['courses', 'history', 'eventQueue', 'eventHistory', 'experiences', 'processedCommands']) if (!Array.isArray(state[key]) || state[key].length > 2000) return fail(key);
      if (!object(state.counts) || !object(state.eventFlags) || !object(state.chains)) return fail('次数、事件标记或事件链');
      const validCounts = (counts) => object(counts) && Object.entries(counts).every(([id, count]) => own(ACTIONS, id)
        && integer(count, 0, id === 'selfStudy' ? game.LIBRARY_STUDY.legacyLimit : ACTIONS[id].limit || 12));
      if (!validCounts(state.counts)) return fail('行动次数');
      // 旧存档没有 NPC 聊天计数字段，读取时按空对象处理；一旦存在就校验结构与交叉约束。
      const npcChats = state.npcChats === undefined ? {} : state.npcChats;
      if (!object(npcChats)) return fail('NPC 聊天计数');
      const academicSet = new Set(NPC_CHAT.academicIdentities);
      let chargedIdentities = 0;
      for (const [id, record] of Object.entries(npcChats)) {
        if (!own(NPC_CHAT.identities, id)) return fail('NPC 聊天身份');
        if (!object(record) || !integer(record.messages, 0, 200) || !integer(record.rewards, 0, NPC_CHAT.rewardMessagesPerIdentity) || !integer(record.preps, 0, NPC_CHAT.academicPrepPerIdentity) || typeof record.timeCharged !== 'boolean') return fail('NPC 聊天计数');
        if (record.rewards > record.messages) return fail('NPC 聊天收益次数');
        if (record.preps > record.rewards) return fail('NPC 聊天指点次数');
        if (!academicSet.has(id) && record.preps !== 0) return fail('NPC 聊天指点身份');
        if (record.timeCharged && record.messages < 1) return fail('NPC 聊天时间标记');
        if (record.timeCharged) chargedIdentities++;
      }
      if (chargedIdentities > NPC_CHAT.timeChargeCapPerTerm) return fail('NPC 聊天时间上限');
      if (state.history.length !== state.revision || state.processedCommands.length !== state.revision || new Set(state.processedCommands).size !== state.revision) return fail('操作序号');
      const extraCounts = new Map();
      const growthPurchases = {};
      const completedActions = Object.create(null);
      const growthExperiences = [];
      const growthActionCounts = new Map();
      for (const [index, entry] of state.history.entries()) {
        if (!object(entry) || entry.revision !== index + 1 || typeof entry.commandId !== 'string' || !entry.commandId.length || entry.commandId.length > 128 || entry.commandId !== state.processedCommands[index] || !integer(entry.term, 1, state.term) || !object(entry.command)) return fail('操作历史');
        const command = entry.command;
        if (command.practiceVersion !== undefined && (command.operation !== 'beginExam' || command.practiceVersion !== 1 ||
          !backgroundReplay.ok || backgroundReplay.state.history[index]?.command.practiceVersion !== 1)) return fail('自习关联试卷版本');
        if (!['executeAction', 'purchaseGrowth', 'chooseBudget', 'setTargetPosition', 'settleInternship', 'completeBasketball', 'meetZhouNingAtLibrary', 'submitLibraryStudy', 'finishLibraryStudy', 'submitEventChoice', 'selectCourses', 'beginExam', 'updateExamAnswers', 'submitExam', 'cheatExam', 'endTerm', 'continueGame', 'chooseEnding', 'chatWithNpc', 'interactWithAnimal', 'interactWithZhouNing', 'recordZhouNingDialogue', 'resolveZhouNingProposal', 'beginNpcConversation', 'endNpcConversation', 'recordNpcDialogue', 'resolveNpcProposal', 'confessNpc', 'runNpcStory', 'attachNpcToEvent'].includes(command.operation)) return fail('历史操作类型');
        if (['meetZhouNingAtLibrary', 'submitLibraryStudy', 'finishLibraryStudy'].includes(command.operation)
          && (!backgroundReplay.ok || !same(entry, { ...backgroundReplay.state.history[index], commandId: entry.commandId }))) return fail('图书馆自习记录');
        if (command.operation === 'interactWithAnimal'
          && (!backgroundReplay.ok || !same(entry, { ...backgroundReplay.state.history[index], commandId: entry.commandId }))) return fail('动物互动结果与历史不一致');
        if (command.operation === 'purchaseGrowth') {
          const node = GROWTH_NODES[command.id];
          const hasTermStart = node && node.effects.some(item => item.kind === 'termStart');
          if (!own(GROWTH_NODES, command.id) || own(growthPurchases, command.id) || entry.action !== 'purchaseGrowth'
            || !object(entry.changes) || !same(entry.changes, { money: -node.price })
            || entry.before.phase !== 'playing' || entry.before.money < node.price || entry.after.money !== entry.before.money - node.price
            || entry.after.time !== entry.before.time || entry.after.energy !== entry.before.energy || entry.after.phase !== entry.before.phase
            || Object.entries(node.prereq?.actionCounts || {}).some(([id, target]) => (completedActions[id] || 0) < target)
            || (node.prereq?.nodes || []).some(id => !own(growthPurchases, id)) || (hasTermStart && entry.term === RULES.terms)
            || (node.prereq?.minTerm && entry.term < node.prereq.minTerm)) return fail('校园养成扣款或条件');
          growthPurchases[command.id] = { term: entry.term, revision: entry.revision };
        }
        if (entry.growthBonuses !== undefined) {
          const bonuses = entry.growthBonuses;
          const growthActionId = command.operation === 'executeAction' ? command.id : entry.action;
          // 每键上限 = 已购节点中匹配本次行动的 action 加成之和（recovery 记为 energy）；
          // 精确值由重放比对兜底，这里只做结构 + 上限防线。
          const caps = { energy: 0, mood: 0, fitness: 0, social: 0, preparation: 0, furtherStudy: 0, jobPreparation: 0 };
          for (const [nodeId, record] of Object.entries(growthPurchases)) {
            if (entry.revision <= record.revision) continue;
            for (const item of GROWTH_NODES[nodeId]?.effects || []) {
              if (item.kind !== 'action' || !item.actions.includes(growthActionId)) continue;
              for (const [key, amount] of Object.entries(item.bonuses)) caps[key === 'recovery' ? 'energy' : key] += amount;
            }
          }
          const keys = Object.keys(bonuses);
          if (!['executeAction', 'resolveNpcProposal', 'resolveZhouNingProposal'].includes(command.operation) || !object(bonuses)
            || !keys.includes('energy') || !keys.includes('mood')
            || !keys.every(key => key in caps && attribute(bonuses[key], 0, caps[key]))
            || !Object.values(bonuses).some(value => value > 0)) return fail('校园养成收益');
        }
        if (command.operation === 'executeAction' && (!own(ACTIONS, command.id) || command.id !== entry.action)) return fail('历史行动');
        if (command.sickVisitVersion !== undefined && (command.sickVisitVersion !== 1 || entry.action !== 'sickVisit'
          || !['executeAction', 'resolveNpcProposal', 'resolveZhouNingProposal'].includes(command.operation))) return fail('开药规则版本');
        if (entry.action === 'sickVisit') {
          if (command.sickVisitVersion === 1) {
            if (entry.fitnessCost !== 0 || !attribute(entry.changes?.fitness, 0, ACTIONS.sickVisit.fitness)) return fail('开药恢复记录');
          } else if (entry.fitnessCost !== undefined && entry.fitnessCost !== 1) return fail('旧版开药体能记录');
        }
        if (backgroundReplay.ok && !same(entry.growthBonuses ?? null, backgroundReplay.state.history[index].growthBonuses ?? null)) return fail('校园养成收益记录');
        if (['executeAction', 'resolveNpcProposal', 'resolveZhouNingProposal'].includes(command.operation) && own(ACTIONS, entry.action)) {
          completedActions[entry.action] = (completedActions[entry.action] || 0) + 1;
          const action = ACTIONS[entry.action];
          if (action.requiresGrowth) {
            const countKey = entry.term + ':' + entry.action;
            const count = growthActionCounts.get(countKey) || 0;
            if (!growthPurchases[action.requiresGrowth] || entry.before.phase !== 'playing'
              || (action.limit && count >= action.limit)
              || entry.changes?.time !== -action.time || entry.changes?.money !== 0
              || entry.after.time !== entry.before.time - action.time
              || entry.after.energy !== entry.before.energy + entry.changes.energy
              || (backgroundReplay.ok && !same(entry.changes, backgroundReplay.state.history[index].changes))) return fail('养成行动记录');
            growthActionCounts.set(countKey, count + 1);
            if (action.experience) {
              if (growthExperiences.some(item => item.type === action.experience)) return fail('重复养成经历');
              growthExperiences.push({ type: action.experience, term: entry.term });
            }
          }
        }
        // 岗位化实习：command 带 positionId 时必须指向岗位库、只用于申请实习，且 entry.position 与之一致；
        // 旧档的申请命令没有 positionId（两字段皆缺省），不做强制。
        if (command.operation === 'executeAction' && command.positionId !== undefined
          && (!own(POSITIONS, command.positionId) || command.id !== 'applyInternship' || entry.position?.id !== command.positionId)) return fail('历史岗位');
        if (command.operation === 'setTargetPosition' && !(command.id === null || own(POSITIONS, command.id))) return fail('历史意向');
        if (command.extra !== undefined || entry.extra !== undefined) {
          const extra = game.getActionExtra(command.id);
          const record = entry.extra;
          if (command.operation !== 'executeAction' || !extra || command.extra !== extra.id || !object(record) || record.id !== extra.id || record.title !== extra.title || !object(record.bonuses) || Object.keys(record.bonuses).length !== Object.keys(extra.bonuses).length || !Object.entries(record.bonuses).every(([key, amount]) => own(extra.bonuses, key) && attribute(amount, 0, extra.bonuses[key]))) return fail('可选消费记录');
          const purchased = Object.values(record.bonuses).some(amount => amount > 0);
          if (record.price !== (purchased ? extra.price : 0) || record.skipped !== !purchased || entry.changes?.money !== -record.price) return fail('可选消费扣款');
          if (purchased) {
            const key = entry.term + ':' + extra.id;
            extraCounts.set(key, (extraCounts.get(key) || 0) + 1);
            if (extraCounts.get(key) > extra.limit) return fail('可选消费次数');
          }
        }
        if (command.npcCastVersion !== undefined && (![1, 2].includes(command.npcCastVersion) || !['executeAction','completeBasketball','submitEventChoice','recordNpcDialogue','resolveNpcProposal','runNpcStory','attachNpcToEvent'].includes(command.operation))) return fail('多人物命令版本');
        if (command.npcEmotionVersion !== undefined && (command.npcEmotionVersion !== 1 || command.operation !== 'recordNpcDialogue' || command.npcCastVersion !== 2)) return fail('人物情绪结算版本');
        if (['beginNpcConversation','endNpcConversation','recordNpcDialogue','resolveNpcProposal','confessNpc','runNpcStory','attachNpcToEvent'].includes(command.operation) && (!backgroundReplay.ok || !same(entry, {...backgroundReplay.state.history[index], commandId: entry.commandId}))) return fail('人物会话与历史不一致');
        if (command.npcSupportVersion !== undefined && (command.npcSupportVersion !== 1 || !['executeAction', 'completeBasketball', 'submitEventChoice', 'resolveZhouNingProposal', 'runNpcStory', 'resolveNpcProposal'].includes(command.operation))) return fail('人物辅助规则版本');
        const replaySupport = backgroundReplay.ok ? backgroundReplay.state.history[index]?.support : undefined;
        if ((entry.support !== undefined || replaySupport !== undefined) && (!backgroundReplay.ok || !same(entry.support, replaySupport) || !same(entry.changes, backgroundReplay.state.history[index].changes))) return fail('人物辅助收益与历史不一致');
        if (command.operation === 'recordZhouNingDialogue' && (!object(command.data) || !backgroundReplay.ok || !same(entry.dialogue, backgroundReplay.state.history[index]?.dialogue) || !same(entry.changes, backgroundReplay.state.history[index]?.changes))) return fail('人物对话与历史不一致');
        if (command.operation === 'confessNpc' && (!object(command.data) || !game.npcCast.profile(command.data.npcId) || !backgroundReplay.ok || !same(entry.relationship, backgroundReplay.state.history[index]?.relationship))) return fail('表白记录');
        if (command.operation === 'resolveZhouNingProposal' && (!['accept', 'decline'].includes(command.id) || !integer(command.proposalRevision, 1, entry.revision - 1) || !backgroundReplay.ok || !same(entry, { ...backgroundReplay.state.history[index], commandId: entry.commandId }))) return fail('人物邀请与历史不一致');
        if (command.agentProposalRevision !== undefined && (command.operation !== 'completeBasketball' || !integer(command.agentProposalRevision, 1, entry.revision - 1))) return fail('球场邀请记录');
        if (command.zhouCameo !== undefined && (command.operation !== 'submitEventChoice' || command.zhouCameo !== true || !own(game.characterAgent.CAMEOS, entry.event))) return fail('偶遇事件记录');
        if (command.relationshipVersion !== undefined && (command.operation !== 'executeAction' || command.relationshipVersion !== 1)) return fail('历史人物关系版本');
        if (command.characterVersion !== undefined && (command.characterVersion !== 2 || !['executeAction', 'completeBasketball', 'interactWithZhouNing'].includes(command.operation))) return fail('历史人物同行版本');
        if (command.companionId !== undefined && ([1, 2].includes(command.npcCastVersion) ? !game.npcCast.profile(command.companionId) || !['executeAction', 'completeBasketball', 'submitEventChoice'].includes(command.operation) : command.companionId !== 'zhouNing' || !(command.operation === 'executeAction' && command.relationshipVersion === 1 && (command.id === 'selfStudy' || command.characterVersion === 2 && own(game.relationshipRules.ACTIVITIES, command.id)) || command.operation === 'completeBasketball' && command.characterVersion === 2))) return fail('历史同行人物');
        if (command.operation === 'interactWithZhouNing' && !['talk', 'presentation'].includes(command.id)) return fail('历史人物互动');
        const replayRelation = backgroundReplay.ok ? backgroundReplay.state.history[index]?.relationship : undefined;
        if ((entry.relationship !== undefined || replayRelation !== undefined) && (!backgroundReplay.ok || !same(entry.relationship, replayRelation) || !same(entry.changes, backgroundReplay.state.history[index].changes))) return fail('人物互动结果与历史不一致');
        if (command.operation === 'completeBasketball') {
          if (!integer(command.hits, 0, BASKETBALL.maxHits) || entry.action !== 'basketball') return fail('历史篮球');
          const reward = game.basketballReward(command.hits);
          if (entry.hits !== command.hits || entry.score !== reward.score || entry.tier !== reward.id) return fail('历史篮球结果');
        }
        const syntheticExit = command.id === 'sickLeave' && entry.choice === 'sickLeave';
        if (command.operation === 'submitEventChoice' && (!own(EVENTS, entry.event) || (!syntheticExit && !EVENTS[entry.event].choices.some((choice) => choice.id === command.id)) || command.eventInstanceId !== entry.instanceId)) return fail('历史事件');
        if (command.operation === 'selectCourses' && (!Array.isArray(command.id) || command.id.length !== 3 || new Set(command.id).size !== 3 || !command.id.every((id) => COURSES.some((course) => course.id === id)))) return fail('历史选课');
        if (command.operation === 'updateExamAnswers' && (!Array.isArray(command.id) || command.id.length !== 5 || !Array.from(command.id).every((answer) => answer === null || integer(answer, 0, 3)))) return fail('历史答题草稿');
        if (command.operation === 'submitExam' && (!Array.isArray(command.id) || command.id.length !== 5 || !command.id.every((answer) => integer(answer, 0, 3)))) return fail('历史考试答案');
        if (!validInvestment(entry) || command.investment !== entry.investment?.amount) return fail('历史事件投入');
        if (command.operation === 'chooseEnding' && !['ordinary', 'employment', 'furtherStudy', 'notQualified', 'delayed', 'blankResume'].includes(command.id)) return fail('历史方向');
        if (command.operation === 'chatWithNpc' && (!own(NPC_CHAT.identities, command.identityId) || !integer(command.quality, 0, 2))) return fail('历史对话');
        if (command.operation === 'chooseBudget') {
          const grant = state.economy?.grants.find(item => item.term === entry.term);
          const plan = game.budgetPlan(command.id);
          if (!grant || !plan || grant.budgetChosen !== true || !same(command.id, grant.budget) || !entry.changes || entry.changes.money !== -grant.budgetDelta) return fail('学期预算命令');
        }
        for (const brief of [entry.before, entry.after]) if (!object(brief) || !integer(brief.term, 1, 8) || !['playing', 'eventPending', 'examPending', 'summary', 'endingChoice', 'finished', 'ended'].includes(brief.phase) || !integer(brief.time, 0, 12) || !integer(brief.energy, 0, 100) || !integer(brief.money, 0, 1000000) || !attribute(brief.preparation, 0, 100) || !integer(brief.rngCalls, 2, 2010)) return fail('历史状态摘要');
      }
      if (!game.characterAgent.validRoundSummaries(state)) return fail('对话轮次摘要');
      if (!game.characterAgent.validRoundFacts(state)) return fail('对话轮次事实');
      if (!game.characterAgent.validSummaries(state)) return fail('人物对话摘要');
      if (!game.characterAgent.validAgentMemory(state)) return fail('人物长期记忆');
      const relation = state.relationships;
      if (relation !== undefined) {
        if (!object(relation) || relation.version !== 1 || typeof relation.introSeen !== 'boolean' || relation.term !== state.term || !integer(relation.talks, 0, 2) || !integer(relation.talkGrowth, 0, 8) || !integer(relation.interactions, 0, relation.zhouNing?.life ? 4 : 2)) return fail('人物关系字段');
        const person = relation.zhouNing;
        if (person?.abilities !== undefined && (!object(person.abilities) || Object.keys(person.abilities).length !== 3 || !['academic', 'social', 'sport'].every(key => integer(person.abilities[key], 0, 100)))) return fail('人物的三项能力');
        if (person !== null && (!object(person) || !integer(person.metTerm, 1, state.term) || !integer(person.familiarity, 0, 100) || !integer(person.studies, 0, 24) || !Array.isArray(person.memories) || new Set(person.memories).size !== person.memories.length || !person.memories.every(id => own(game.relationshipRules.MEMORIES, id)) || ![null, 'limited', 'steady', 'good', 'encouraged'].includes(person.presentation) || !relation.introSeen)) return fail('周宁关系记录');
        if (person?.life !== undefined) {
          const life = person.life;
          if (!object(life) || !integer(life.mood, 0, 100) || !integer(life.energy, 0, 100) || !['presentation', 'explore'].includes(life.goal) || !own(game.PLACES, life.lastPlace) || !(life.lastActivity === null || own(game.relationshipRules.ACTIVITIES, life.lastActivity)) || !object(life.activities) || !Object.entries(life.activities).every(([id, count]) => own(game.relationshipRules.ACTIVITIES, id) && integer(count, 1, 96))) return fail('周宁的生活状态');
        }
        if (person?.agent !== undefined) {
          const agent = person.agent;
          if (!backgroundReplay.ok || !object(agent) || !integer(agent.term, 1, state.term) || !Array.isArray(agent.messages) || agent.messages.length > 12
              || !agent.messages.every(item => object(item) && ['user', 'assistant'].includes(item.role) && typeof item.content === 'string' && item.content.length > 0 && item.content.length <= 240 && integer(item.term, 1, state.term))
              || !Array.isArray(agent.checked) || agent.checked.length > 4 || !integer(agent.invitations, 0, 2) || !integer(agent.lastInviteAction, -3, 2000) || !integer(agent.chats, 0, 120)
              || !Array.isArray(agent.topics) || agent.topics.length > 4 || !agent.topics.every(id => ['care', 'goal', 'likes', 'memory'].includes(id))
              || !Array.isArray(agent.notes) || agent.notes.length > 4 || !agent.notes.every(item => object(item) && ['care', 'goal', 'likes', 'memory'].includes(item.topic) && typeof item.text === 'string' && item.text.length <= 240 && integer(item.term, 1, state.term))
              || agent.proposal !== null && (!object(agent.proposal) || !(own(game.relationshipRules.ACTIVITIES, agent.proposal.id) || agent.proposal.id === 'presentation' || agent.proposal.id === 'joinEvent' && agent.proposal.npcId === 'zhouNing') || !integer(agent.proposal.createdRevision, 1, state.revision) || !integer(agent.proposal.term, 1, state.term))
              || agent.cameo !== null && (!object(agent.cameo) || !own(game.characterAgent.CAMEOS, agent.cameo.eventId) || typeof agent.cameo.say !== 'string' || agent.cameo.say.length > 180)) return fail('周宁的对话与邀请状态');
        }
        if (person === null && (relation.talks || relation.talkGrowth || relation.interactions)) return fail('未相识的人物互动');
        if (backgroundReplay.ok ? !same(relation, backgroundReplay.state.relationships) : relation.introSeen || person !== null) return fail('人物关系与操作历史不一致');
      } else if (backgroundReplay.ok && backgroundReplay.state.relationships?.introSeen) return fail('缺少人物关系记录');
      if (relation?.people !== undefined || relation?.director !== undefined || relation?.eventCompanion !== undefined) {
        if (!backgroundReplay.ok || !same(relation, backgroundReplay.state.relationships)) return fail('多人物状态与历史不一致');
        if (relation.people !== undefined && (!object(relation.people) || Object.keys(relation.people).some(id => !['chenTeacher','linXia','yuZhiwei'].includes(id)))) return fail('人物索引');
        for (const [id, person] of Object.entries(relation.people || {})) {
          if (!object(person) || !integer(person.metTerm,1,state.term) || !integer(person.familiarity,0,100) || !integer(person.studies,0,96) || !object(person.abilities) || Object.keys(person.abilities).length !== 3 || !['academic','social','sport'].every(key=>integer(person.abilities[key],0,100)) || !Array.isArray(person.memories) || !person.memories.every(key=>own(game.npcCast.MEMORIES,key))) return fail('新增人物资料');
          if (person.romance !== undefined && (!object(person.romance) || person.romance.status !== 'dating' || !['player','npc'].includes(person.romance.initiator) || !integer(person.romance.sinceTerm,1,state.term))) return fail('人物恋爱状态');
          const life=person.life, usage=person.usage;
          if (!object(life) || !integer(life.energy,0,100) || !integer(life.mood,0,100) || ![game.npcCast.profile(id).goalId,'explore'].includes(life.goal) || !own(game.PLACES,life.lastPlace) || !(life.lastActivity===null || own(ACTIONS,life.lastActivity)) || !object(life.activities) || !Object.entries(life.activities).every(([key,count])=>own(ACTIONS,key)&&integer(count,1,96))) return fail('新增人物生活状态');
          if (!object(usage) || !integer(usage.term,1,state.term) || !integer(usage.interactions,0,id==='chenTeacher'?2:4) || !integer(usage.talkGrowth,0,8) || !integer(usage.talks,0,2)) return fail('人物互动次数');
          if (person.agent !== undefined) {
            const a=person.agent;
            if (!object(a)||!integer(a.term,1,state.term)||!Array.isArray(a.messages)||a.messages.length>12||!a.messages.every(m=>object(m)&&['user','assistant'].includes(m.role)&&typeof m.content==='string'&&m.content.length<=240&&integer(m.term,1,state.term))||!integer(a.chats,0,120)||!Array.isArray(a.notes)||a.notes.length>4||!Array.isArray(a.topics)||a.topics.length>4) return fail('独立人物对话');
            if(a.proposal!==null && (!object(a.proposal)||a.proposal.npcId!==id||!integer(a.proposal.createdRevision,1,state.revision)||!integer(a.proposal.term,1,state.term)||!(game.npcCast.profile(id).activities.includes(a.proposal.id)||a.proposal.id===game.npcCast.profile(id).storyId||a.proposal.id==='joinEvent'))) return fail('人物邀请归属');
          }
        }
        const d=relation.director;
        if(d!==undefined && (!object(d)||d.version!==1||!integer(d.term,1,state.term)||!integer(d.intros,0,2)||!integer(d.invitations,0,2)||!integer(d.attempts,0,6)||!integer(d.lastAction,-2,2000)||!Array.isArray(d.checked)||d.checked.length>6||!Array.isArray(d.recent)||d.recent.length>16||!d.recent.every(item=>game.npcCast.profile(item.npcId)&&integer(item.serial,0,2000)&&integer(item.term,1,state.term)&&['meet','proactive','cameo'].includes(item.kind)))) return fail('人物出场调度');
        if(d?.pending && (!object(d.pending)||!game.npcCast.profile(d.pending.npcId)||!['meet','proactive','cameo'].includes(d.pending.kind)||!own(game.PLACES,d.pending.place)||!Array.isArray(d.pending.candidates)||d.pending.candidates.length>6||!Array.isArray(d.pending.scores)||d.pending.scores.length>3)) return fail('待发生人物出场');
        if(relation.eventCompanion!==undefined && relation.eventCompanion!==null && (!object(relation.eventCompanion)||!game.npcCast.get(state,relation.eventCompanion.npcId)||relation.eventCompanion.instanceId!==state.pendingEvent?.instanceId)) return fail('当前事件人物绑定');
      }
      if (!same(state.growth?.purchased || {}, growthPurchases)) return fail('校园养成购买记录');
      for (const [id, action] of Object.entries(ACTIONS)) {
        if (action.requiresGrowth && (state.counts[id] || 0) !== (growthActionCounts.get(state.term + ':' + id) || 0)) return fail('养成行动次数');
      }
      const expectedCourses = ['summary', 'endingChoice', 'finished'].includes(state.phase) ? state.term : state.term - 1;
      if (state.courses.length !== expectedCourses) return fail('课程记录数量与阶段不符');
      const validCourse = (course, index) => {
        if (!object(course)) return false;
        const grant = state.economy?.grants.find(item => item.term === course.term);
        const validBudget = grant
          ? grant.budget !== undefined
            ? course.economyVersion === 2 && course.familyId === state.economy.familyId && same(course.budget, grant) && course.livingCost === grant.livingCost && course.aid === 0
            : course.economyVersion === 1 && course.familyId === state.economy.familyId && same(course.budget, grant) && course.livingCost === grant.livingCost && course.aid === 0
          : course.economyVersion === undefined && course.livingCost === RULES.livingCost && integer(course.aid, 0, RULES.livingCost);
        if (course.term !== index + 1 || course.name !== TERM_NAMES[index] || !attribute(course.preparation, 0, 100) || course.passed !== (course.grade >= 60) || !validBudget || !integer(course.moneyAfter, 0, 1000000) || !integer(course.unusedTime, 0, 12) || !validCounts(course.counts) || !Array.isArray(course.notices) || !course.notices.every((note) => typeof note === 'string' && note.length < 200) || !object(course.attributes) || !['social', 'fitness', 'mood'].every((key) => attribute(course.attributes[key], 0, 100))) return false;
        const legacy = course.grade === Math.round(40 + course.preparation * 0.6);
        const examined = attribute(course.usualScore, 0, 100) && course.usualScore === course.preparation && integer(course.examScore, 0, 100) && course.examScore % 20 === 0 && course.grade === gradeFor(course.usualScore, course.examScore) && course.rating === ratingFor(course.grade) && Array.isArray(course.courseIds) && course.courseIds.length === 3 && new Set(course.courseIds).size === 3 && course.courseIds.every((id) => COURSES.some((item) => item.id === id)) && Array.isArray(course.courseNames) && course.courseNames.length === 3 && course.courseNames.every((name) => typeof name === 'string' && name.length < 200);
        return legacy || examined;
      };
      if (!state.courses.every(validCourse)) return fail('成绩记录');
      if (['summary', 'endingChoice', 'finished'].includes(state.phase)) {
        if (!same(state.summary, state.courses.at(-1)) || state.money !== state.summary.moneyAfter || state.preparation !== state.summary.preparation) return fail('学期总结');
      } else if (state.summary !== null) return fail('未结算阶段存在总结');
      const instanceKey = (instance) => (EVENTS[instance.id].chain || 'daily') + ':' + instance.id + ':' + instance.term;
      const validInstance = (instance) => object(instance) && own(EVENTS, instance.id) && instance.term === state.term && instance.instanceId === instanceKey(instance) && !state.eventFlags[instance.instanceId];
      if ((state.phase === 'eventPending') !== (state.pendingEvent !== null)) return fail('阶段与待处理事件不一致');
      if (state.pendingEvent && !validInstance(state.pendingEvent)) return fail('待处理事件');
      if (!state.eventQueue.every(validInstance) || (!state.pendingEvent && state.eventQueue.length)) return fail('事件队列');
      const instances = [...state.eventQueue, ...(state.pendingEvent ? [state.pendingEvent] : [])];
      if (instances.some(item => item.id === 'zhouNingMeet') && (!relation?.introSeen || relation.zhouNing !== null)) return fail('初识事件与人物关系不一致');
      if (instances.some(item => item.id === 'zhouNingPresentation') && (!relation?.zhouNing || relation.zhouNing.familiarity < 30 || relation.zhouNing.studies < 1 && !Object.values(relation.zhouNing.life?.activities || {}).some(count => count > 0) || relation.zhouNing.presentation !== null)) return fail('人物事件尚未解锁');
      if (instances.length > Object.keys(EVENTS).length || new Set(instances.map((item) => item.instanceId)).size !== instances.length) return fail('重复事件实例');
      const seen = new Set();
      for (const entry of state.eventHistory) {
        const syntheticExit = entry.choice === 'sickLeave';
        if (!object(entry) || !own(EVENTS, entry.event) || !integer(entry.term, 1, state.term) || entry.instanceId !== (EVENTS[entry.event].chain || 'daily') + ':' + entry.event + ':' + entry.term || (!syntheticExit && !EVENTS[entry.event].choices.some((choice) => choice.id === entry.choice)) || state.eventFlags[entry.instanceId] !== true || seen.has(entry.instanceId)) return fail('事件历史');
        if (!validInvestment(entry) || (entry.investment && !state.history.some(log => log.instanceId === entry.instanceId && same(log.investment, entry.investment) && same(log.changes, entry.changes)))) return fail('事件投入记录');
        seen.add(entry.instanceId);
      }
      // fitnessRetest 与 cardPocketed 是跨学期的持久标记，不属于事件实例标记。
      for (const [key, value] of Object.entries(state.eventFlags)) if (value !== true || (!/^randomCampusRoll:[1-8]$/.test(key) && !['fitnessRetest', 'cardPocketed'].includes(key) && !seen.has(key))) return fail('事件标记与历史不一致');
      for (const id of Object.keys(CHAIN_NAMES)) {
        const chain = state.chains[id];
        if (!object(chain) || !['idle', 'active', 'deferred', 'completed', 'missed'].includes(chain.status) || !integer(chain.progress, 0, 2) || !integer(chain.startedTerm, 0, state.term) || !integer(chain.deadline, 0, 8) || !integer(chain.nextEligibleTerm, 1, 9) || !integer(chain.reviewAfter, 0, 8)) return fail('事件链字段');
        if (['active', 'completed', 'missed'].includes(chain.status) && (!chain.startedTerm || chain.deadline < chain.startedTerm)) return fail('事件链时序');
        if (['idle', 'deferred'].includes(chain.status) && (chain.progress || chain.startedTerm || chain.deadline)) return fail('未加入事件链有投入');
        if (['idle', 'deferred'].includes(chain.status) && (chain.workTime !== undefined || chain.milestoneSeen !== undefined)) return fail('未加入事件链有投入');
        // 三期：实习链改用累计投入（workTime/workEnergy）与里程碑标记；progress 退役（恒 0）但仍兼容旧档 ≤2。
        if (id === 'internship') {
          if (chain.workTime !== undefined && !integer(chain.workTime, 0, 200)) return fail('事件链字段');
          if (chain.workEnergy !== undefined && !integer(chain.workEnergy, 0, 200)) return fail('事件链字段');
          if ((chain.workTime === undefined) !== (chain.workEnergy === undefined)) return fail('事件链字段');
          if (chain.workTime !== undefined && !own(POSITIONS, chain.positionId || '')) return fail('实习链岗位');
          if (chain.milestoneSeen !== undefined && typeof chain.milestoneSeen !== 'boolean') return fail('事件链字段');
        } else {
          if (chain.workTime !== undefined || chain.workEnergy !== undefined || chain.milestoneSeen !== undefined) return fail('事件链字段');
          if (chain.status === 'completed' && chain.progress !== 2) return fail('完成事件链缺少投入');
        }
        if (id === 'internship' && chain.status === 'completed' && !game.internshipRequirementMet({ ...state, chains: { ...state.chains, internship: { ...chain, status: 'active' } } })) return fail('完成事件链缺少投入');
        // 实习链可携带岗位标记（多段实习）：只允许出现在 internship 链上，且必须是岗位库中的岗位。
        if (id !== 'internship' && chain.positionId !== undefined) return fail('实习链岗位');
        if (chain.positionId !== undefined && !own(POSITIONS, chain.positionId)) return fail('实习链岗位');
      }
      if (Object.keys(state.chains).length !== 3) return fail('未知事件链');
      const experienceIds = new Set();
      for (const item of state.experiences) {
        if (!object(item) || !integer(item.term, 1, state.term) || !['fitnessTest', 'project', 'club', 'internship', 'military', 'singer', 'trip', 'contest', 'sportsMeet', 'transfer', 'portfolio', 'showcase', 'dormMemory'].includes(item.type)) return fail('经历');
        // 体测与运动会每个学年都可能留下经历，按学期区分；实习多段进行，同样按学期区分；其余经历全局唯一。
        const key = item.type === 'internship'
          ? item.type + ':' + item.term + ':' + (item.positionId || 'none')
          : ['fitnessTest', 'sportsMeet'].includes(item.type) ? item.type + ':' + item.term : item.type;
        if (experienceIds.has(key)) return fail('重复经历');
        experienceIds.add(key);
        if (item.type === 'fitnessTest' && !attribute(item.fitness, 60, 100)) return fail('体测经历');
        // 实习经历可携带岗位（二期岗位化）：只允许出现在实习经历上，且必须是岗位库中的岗位。
        // 岗位字段只允许落在实习经历上，且必须指向岗位库；旧档无此字段。
        if (item.positionId !== undefined && !own(POSITIONS, item.positionId)) return fail('经历岗位');
      }
      const growthExperienceTypes = new Set(Object.values(ACTIONS).filter(action => action.requiresGrowth && action.experience).map(action => action.experience));
      if (!same(state.experiences.filter(item => growthExperienceTypes.has(item.type)), growthExperiences)) return fail('养成经历');
      // 链完成与经历的核对按类型集合：实习多段按学期区分经历，但链状态只看类型。
      const experienceTypes = new Set(state.experiences.map(item => item.type));
      for (const id of Object.keys(CHAIN_NAMES)) if ((state.chains[id].status === 'completed') !== experienceTypes.has(id)) return fail('事件链与经历不一致');
      // 多段实习：链 completed 且距上一段满一学年、仍在申请窗口内时，允许待处理的实习 Offer（新一段的邀请）。
      const internshipTerms = state.experiences.filter(item => item.type === 'internship').map(item => item.term);
      const internshipReapplyReady = state.chains.internship.status === 'completed'
        && internshipTerms.length > 0 && Math.max(...internshipTerms) + (game.REAPPLY_GAP || 0) <= state.term
        && state.term <= ACTIONS.applyInternship.maxTerm;
      for (const instance of instances) {
        const event = EVENTS[instance.id];
        if (!event.chain) continue;
        const chain = state.chains[event.chain];
        const offerOk = ['idle', 'deferred'].includes(chain.status)
          || (event.chain === 'internship' && instance.id === 'internshipOffer' && internshipReapplyReady);
        if (instance.id.endsWith('Offer')) { if (!offerOk) return fail('事件与事件链不一致'); }
        else if (instance.id === 'internshipMilestone') {
          if (chain.status !== 'active' || !game.internshipRequirementMet(state) || chain.milestoneSeen) return fail('事件与事件链不一致');
        } else if (chain.status !== 'active' || chain.progress !== 2) return fail('事件与事件链不一致');
      }
      if (['endingChoice', 'finished'].includes(state.phase)) {
        if (state.term !== 8 || !same(state.endingOptions, game.evaluateEndings(state))) return fail('毕业条件快照');
      } else if (state.endingOptions !== null) return fail('提前评估毕业方向');
      if (state.phase === 'finished') {
        const ending = state.endingOptions.options.find((item) => item.id === state.result?.direction && item.available);
        if (!ending || state.result.kind !== 'graduation' || state.result.term !== 8 || state.result.title !== ending.title || !same(state.result.requirements, ending.requirements) || state.result.average !== state.endingOptions.average || state.result.passed !== state.endingOptions.passed || !same(state.result.courses, state.courses) || !same(state.result.experiences, state.experiences)) return fail('最终结果');
      } else if (state.phase === 'ended') {
        const terminal = TERMINAL_ENDINGS[state.result?.direction];
        const expectedPassed = state.courses.filter((item) => item.passed).length;
        const expectedAverage = state.courses.length ? state.courses.reduce((sum, item) => sum + item.grade, 0) / state.courses.length : 0;
        if (!terminal || state.result.kind !== 'terminal' || state.result.title !== terminal.title || state.result.term !== state.term || typeof state.result.reason !== 'string' || !state.result.reason.length || state.result.reason.length > 300 || !Array.isArray(state.result.requirements) || state.result.requirements.length !== 0 || state.result.average !== expectedAverage || state.result.passed !== expectedPassed || !same(state.result.courses, state.courses) || !same(state.result.experiences, state.experiences)) return fail('最终结果');
      } else if (state.result !== null) return fail('提前生成结果');
      return { ok: true };
    } catch (_) { return fail('字段缺失或类型错误'); }
  }
  const api = { validate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CampusStateValidation = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
