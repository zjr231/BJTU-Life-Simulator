(function (root) {
  'use strict';
  const cast = typeof module !== 'undefined' && module.exports ? require('./npc-cast.js') : root.CampusNpcCast;
  const director = typeof module !== 'undefined' && module.exports ? require('./npc-director.js') : root.CampusNpcDirector;
  const agent = typeof module !== 'undefined' && module.exports ? require('./character-agent.js') : root.CampusCharacterAgent;
  function install(game, h) {
    const bad = (state, reason) => ({ ok: false, reason, state });
    const get = cast.get;
    function npcConversationCooldown(state, npcId) {
      for (let index = state.history.length - 1; index >= 0; index--) {
        const entry = state.history[index];
        if (entry.changes?.time < 0) return false;
        if (entry.dialogue?.npcId === npcId && ['offense', 'harassment'].includes(entry.dialogue.farewell)) return true;
      }
      return false;
    }
    // The wrong-answer scene may finish on the same turn as a campus event.
    function libraryStudyChatReady(state) {
      if (!state || game.pendingLibraryStudy(state) || state.phase !== 'eventPending') return false;
      const index = state.npcConversation ? state.npcConversation.id - 2 : state.history.length - 1;
      const finish = state.history[index], study = state.history[index - 1];
      return (!state.npcConversation || state.npcConversation.npcId === 'zhouNing' && state.npcConversation.place === 'library')
        && finish?.command.operation === 'finishLibraryStudy' && finish.command.id !== 'leave'
        && Boolean(study?.libraryStudy?.encounter);
    }
    function npcContact(state, npcId, place) {
      const profile = cast.profile(npcId);
      const studyChat = npcId === 'zhouNing' && place === 'library' && libraryStudyChatReady(state);
      if (!state || (!studyChat && (state.phase !== 'playing' || state.pendingEvent)) || !profile || !Object.hasOwn(game.PLACES, place)
          || ['dorm', 'hospital', 'hotel'].includes(place)) return null;
      const round = state.npcConversation;
      if (round && (round.npcId !== npcId || round.place !== place)) return null;
      if (cast.introductionPending(state, npcId)) return place === profile.place ? 'introduce' : null;
      if (get(state, npcId)) return (profile.contactPlaces && !profile.contactPlaces.includes(place)) || npcConversationCooldown(state, npcId) ? null : 'chat';
      if (profile.meetViaEvent) return null;
      if (place !== profile.place) return null;
      if (npcId === 'linXia' && !state.history.some(entry =>
        game.relationshipRules.ACTIVITIES[entry.action]?.group === 'sport' || entry.event === 'sportsMeet')) return null;
      return 'meet';
    }
    function beginNpcConversation(state, data, options = {}) {
      const check = h.commandCheck(state, options, 'beginNpcConversation');
      if (!check.ok) return check;
      const { npcId, place } = data || {};
      if (state.npcConversation || npcContact(state, npcId, place) !== 'chat') return bad(state, '现在不能开始这轮对话');
      const last = state.history.at(-1)?.dialogue;
      // An introduction completed at this location belongs to the opening of the conversation.
      const fromRevision = last?.npcId === npcId && last.place === place && ['meet', 'introduce'].includes(last.kind)
        ? state.revision : state.revision + 1;
      const round = { id: state.revision + 1, npcId, place, fromRevision, pendingFarewell: false };
      const saved = agent.read(state, npcId);
      const next = saved.proposal ? cast.set(state, npcId, { ...get(state, npcId), agent: { ...saved, proposal: null } }) : state;
      return h.commit(state, { ...next, npcConversation: round }, { operation: 'beginNpcConversation', data: { npcId, place } },
        { action: 'npcDialogue', title: '与' + cast.profile(npcId).name + '见面', changes: game.previewChanges(state, {}) }, check.commandId);
    }
    function closeConversation(state, round, penalty) {
      const person = get(state, round.npcId);
      const saved = agent.read(state, round.npcId);
      const lost = Math.min(person.familiarity, penalty);
      const next = lost || saved.proposal ? cast.set(state, round.npcId, {
        ...person, familiarity: person.familiarity - lost, ...(saved.proposal ? { agent: { ...saved, proposal: null } } : {})
      }) : state;
      return { ...next, npcConversation: null };
    }
    function endNpcConversation(state, data, options = {}) {
      const check = h.commandCheck(state, options, 'endNpcConversation');
      if (!check.ok) return check;
      const { conversationId, choice } = data || {};
      const round = state.npcConversation;
      if (!round || round.id !== conversationId || !['confirm', 'continue', 'leave'].includes(choice)
          || (choice !== 'leave' && !round.pendingFarewell)) return bad(state, '这轮对话或道别请求已经更新');
      const next = choice === 'continue' ? { ...state, npcConversation: { ...round, pendingFarewell: false } }
        : closeConversation(state, round, choice === 'leave' ? 2 : 0);
      const { npcId, place } = round;
      const name = cast.profile(npcId).name;
      const title = choice === 'continue' ? '继续和' + name + '交谈' : choice === 'leave' ? '直接离开了' + name : '和' + name + '道别';
      return h.commit(state, next, { operation: 'endNpcConversation', data: { conversationId, choice } },
        { action: 'npcDialogue', title, conversation: { npcId, place, conversationId, choice,
          familiarityDelta: get(next, npcId).familiarity - get(state, npcId).familiarity }, changes: game.previewChanges(state, {}) }, check.commandId);
    }
    function npcAvailability(state, npcId, actionId, investment, options = {}) {
      const { libraryPractice = false, legacyStudyLimit = false, sickVisitVersion = 1 } = options;
      const p = cast.profile(npcId), person = get(state, npcId);
      if (!p || !person) return { ok: false, reason: '先在校园里认识这位人物' };
      if (cast.introductionPending(state, npcId)) return { ok: false, reason: '可以先在' + game.PLACES[p.place].title + '打个招呼' };
      if (options.place && game.ACTIONS[actionId] && game.ACTIONS[actionId].place !== options.place) {
        return { ok: false, reason: '这项活动在' + game.PLACES[game.ACTIONS[actionId].place].title + '，先去那里再约吧' };
      }
      if (!p.activities.includes(actionId)) return { ok: false, reason: p.role === 'teacher' ? '老师只提供项目、竞赛与学业方向的指导' : '这项活动暂时不能安排同行' };
      if (cast.totalInteractions(state) >= 4) return { ok: false, reason: '这学期四次共同活动已安排完，仍可继续聊天' };
      if (npcId === 'chenTeacher' && cast.usage(state, npcId).interactions >= 2) return { ok: false, reason: '老师这学期的两次指导已安排完，先消化已有建议吧' };
      if (state.phase !== 'playing' || h.activeMilitary(state)) return { ok: false, reason: '请先完成当前事件、考试或军训流程' };
      if (cast.life(state, npcId).energy < game.relationshipRules.ACTIVITIES[actionId].effort) return { ok: false, reason: p.name + '有些累，想先休息一下' };
      if (actionId === 'selfStudy' && libraryPractice) return game.libraryStudyAvailability(state);
      const result = game.availability(state, actionId, investment, undefined, legacyStudyLimit, sickVisitVersion, options.legacyClassroom);
      if (!result.ok && result.reason === '这项行动的收益已经到头了' && game.relationshipRules.ACTIVITIES[actionId].recovery && cast.life(state, npcId).energy < 100) {
        const preview = game.previewActionInvestment(state, actionId, investment, sickVisitVersion);
        return h.resourceCheck(state, preview?.effect || game.fitnessAdjustedEffect(state, game.getAction(state, actionId, sickVisitVersion), actionId));
      }
      return result;
    }
    function npcStoryCost(state,npcId){return game.fitnessAdjustedEffect(state,{time:1,energy:npcId==='chenTeacher'?6:8,fitnessCost:1},npcId==='linXia'?'exercise':null);}
    function npcStoryAvailability(state, npcId, options = {}) {
      const person = get(state, npcId), p = cast.profile(npcId);
      if (!person || !p) return { ok: false, reason: '先认识这位人物' };
      if (cast.introductionPending(state, npcId)) return { ok: false, reason: '可以先在' + game.PLACES[p.place].title + '打个招呼' };
      if (!p.storyId) return { ok: false, reason: '这位人物暂时没有单独的事件' };
      const storyPlace = p.storyPlace || p.place;
      if (options.place && options.place !== storyPlace) return { ok: false, reason: '这件事要在' + game.PLACES[storyPlace].title + '再聊' };
      if (cast.totalInteractions(state) >= 4) return { ok: false, reason: '这学期共同活动已经安排满了' };
      if (npcId === 'zhouNing') return game.zhouNingAvailability(state, 'presentation', undefined, 2);
      if (state.phase !== 'playing' || h.activeMilitary(state) || game.isSick(state)) return { ok: false, reason: '先处理当前流程并照顾好身体' };
      if (person.story) return { ok: false, reason: '这次人物事件已经成为你们的共同经历' };
      if (person.familiarity < 30 || !cast.usage(state, npcId).interactions && !Object.keys(person.eventCounts || {}).length && !Object.keys(cast.life(state, npcId).activities).length) return { ok: false, reason: '相识度达到 30，并有过共同活动后，他会向你提起这件事' };
      if (npcId === 'chenTeacher' && cast.usage(state, npcId).interactions >= 2) return { ok: false, reason: '本学期的指导次数已经安排完' };
      if(cast.life(state,npcId).energy<6)return {ok:false,reason:'对方现在有些疲惫，先休息再安排吧'};
      return h.resourceCheck(state,npcStoryCost(state,npcId));
    }
    function eventAvailability(state, npcId) {
      const p = cast.profile(npcId);
      if (!p || !get(state, npcId) || cast.introductionPending(state, npcId) || state.phase !== 'eventPending' || !p.events.includes(state.pendingEvent.id)) return { ok: false, reason: '这位人物不适合参与当前事件' };
      if (game.isSick(state) || h.activeMilitary(state) || cast.totalInteractions(state) >= 4) return { ok: false, reason: '目前不能再安排共同事件' };
      if (cast.life(state, npcId).energy < 4 || npcId === 'chenTeacher' && cast.usage(state, npcId).interactions >= 2) return { ok: false, reason: p.name + '目前需要先休息、消化已有安排' };
      return { ok: true, reason: '' };
    }
    function npcCandidates(state, npcId, historical = false) {
      const person = get(state, npcId), profile = cast.profile(npcId);
      if (!person || !profile) return [];
      // 新版邀请只在同一轮见面的地点生成候选；0–29 只寒暄，不接受共同活动。
      const round = !historical && state.npcConversation?.npcId === npcId ? state.npcConversation : null;
      const place = round?.place;
      const libraryPractice = !historical || state.history.some(entry => entry.command.operation === 'submitLibraryStudy');
      // Keep invitation eligibility stable across existing conversations and saved director plans.
      const result = (historical || person.familiarity >= 30)
        ? Object.keys(game.relationshipRules.ACTIVITIES).filter(id => npcAvailability(state, npcId, id, undefined, { place, libraryPractice, legacyStudyLimit: historical, sickVisitVersion: 0 }).ok).map(id => ({ id, label: cast.activityLabel(npcId, id) }))
        : [];
      if (npcStoryAvailability(state, npcId, { place }).ok) {
        const label = profile.storyLabel;
        result.unshift({ id: profile.storyId, label });
      }
      if(!round && eventAvailability(state,npcId).ok && !(state.relationships?.eventCompanion?.npcId===npcId && state.relationships.eventCompanion.instanceId===state.pendingEvent?.instanceId))result.push({ id: 'joinEvent', label: '共同参与眼前的事件' });
      return result;
    }
    function planNpcDirector(state) {
      if (game.isSick(state) || h.activeMilitary(state) || !state.selectedCourses?.length) return state;
      // 调度候选是存档的一部分，继续按原规则生成。实际对话使用当前候选。
      return director.plan(state, Object.fromEntries(Object.keys(cast.PROFILES).map(id => [id, npcCandidates(state, id, true)])));
    }
    function npcOpportunity(state, historical = false) {
      const pending = cast.director(state).pending;
      if (pending && (!pending.eventInstanceId || pending.eventInstanceId === state.pendingEvent?.instanceId)) {
        if (historical || pending.npcId !== 'linXia' || pending.kind !== 'proactive') return pending;
        return { ...pending, candidates: [], context: '你在' + game.PLACES[pending.place].title + '碰见了这位认识的同学。' };
      }
      // 旧存档第一次进入多人物模块时仍可继续原有周宁请求。
      if (!state.relationships?.director) { const old = game.zhouNingOpportunity(state); if (old) return { ...old, npcId: 'zhouNing', serial: director.actions(state).length, eventInstanceId: state.pendingEvent?.instanceId || null, scores: [] }; }
      return null;
    }
    function recordNpcDialogue(state, payload, options = {}) {
      const check = h.commandCheck(state, options, 'npcDialogue'); if (!check.ok) return check;
      const npcId = payload?.npcId, p = cast.profile(npcId);
      if (!p || options.npcId !== undefined && options.npcId !== npcId || !['chat', 'meet', 'introduce', 'proactive', 'cameo'].includes(payload.kind) || !['online', 'local'].includes(payload.source)
          || typeof payload.say !== 'string' || !payload.say.trim() || payload.say.length > 180 || typeof payload.text !== 'string' || payload.text.length > 240 || typeof payload.intent !== 'string') return bad(state, '人物、会话或对话格式无效');
      const historical = options.replayHistoricalCandidates === true;
      const introducing = payload.kind === 'introduce';
      const pendingIntroduction = cast.introductionPending(state, npcId);
      const manual = options.npcCastVersion === 2;
      if (manual && npcContact(state, npcId, payload.place) !== payload.kind) return bad(state, '请在可以见面的地点主动搭话');
      const round = state.npcConversation;
      const inRound = payload.conversationId !== undefined;
      if ((round && manual && payload.kind === 'chat' && !inRound) || (inRound &&
          (!manual || payload.kind !== 'chat' || !round || round.pendingFarewell
            || round.id !== payload.conversationId || round.npcId !== npcId || round.place !== payload.place))) return bad(state, '这轮对话已经更新');
      const { farewell } = payload;
      if (farewell !== undefined && (!inRound || (payload.source === 'local' && farewell !== 'suggest') || !['suggest', 'offense', 'harassment'].includes(farewell) || payload.intent !== 'none')) {
        return bad(state, '道别请求无效');
      }
      const startsRound = payload.startConversation === true;
      const legacyTeacherMeet = historical && npcId === 'chenTeacher' && payload.sceneId === undefined;
      if (payload.startConversation !== undefined && (!startsRound || !manual || round
          || !(introducing || payload.kind === 'meet' && (!p.meetScene || legacyTeacherMeet)))) return bad(state, '无法从这次相识开始对话');
      const occasion = manual || payload.kind === 'chat' || introducing ? null : npcOpportunity(state, historical);
      if (!manual && payload.kind !== 'chat' && !introducing && (!occasion || occasion.npcId !== npcId || occasion.kind !== payload.kind || occasion.key !== payload.trigger || payload.text !== '')) return bad(state, '这次出场已经更新，不能切换为其他人物');
      const { sceneId, sceneChoices } = payload;
      const scene = cast.meetingScene(npcId, sceneId);
      if (manual && payload.kind === 'meet' && (payload.text || payload.trigger !== undefined || payload.source !== 'local'
          || payload.intent !== 'none' || (p.meetScene && !legacyTeacherMeet
            ? sceneId !== p.meetScene.id : sceneId !== undefined || payload.say !== (p.firstGreeting || p.intro)))) {
        return bad(state, '这次相识与当前地点不符');
      }
      if (introducing) {
        if (!pendingIntroduction || sceneId !== get(state, npcId).introductionPending || payload.say !== pendingIntroduction.line
            || state.phase !== 'playing' || state.pendingEvent || payload.text || payload.trigger !== undefined
            || sceneChoices !== undefined || payload.intent !== 'none' || payload.source !== 'local') {
          return bad(state, '这次招呼与当前相遇不符');
        }
      } else if (pendingIntroduction) {
        return bad(state, '可以先在' + game.PLACES[p.place].title + '打个招呼');
      } else if (sceneId !== undefined || sceneChoices !== undefined) {
        const exchange = cast.meetingDialogue(npcId, sceneId, sceneChoices);
        const expectedSay = scene?.reunion ? exchange?.returned.say
          : scene?.returnOptions ? exchange?.introduced.say : sceneChoices === undefined ? scene?.say : undefined;
        if (payload.kind !== 'meet' || get(state, npcId) || state.pendingEvent || (manual ? payload.place : occasion?.place) !== (scene?.place || 'track')
            || !expectedSay || payload.say !== expectedSay || payload.intent !== 'none' || payload.source !== 'local') {
          return bad(state, '这次相遇过场与当前场景不符');
        }
      }
      if (payload.kind === 'chat' && (!get(state, npcId) || !payload.text.trim() || !['playing', 'eventPending', 'examPending', 'summary', 'endingChoice'].includes(state.phase))) return bad(state, '现在不能继续这段人物对话');
      const chats = state.history.filter(entry => entry.term === state.term && ['recordNpcDialogue', 'recordZhouNingDialogue'].includes(entry.command.operation) && entry.dialogue?.kind === 'chat').length;
      if (payload.kind === 'chat' && chats >= 120) return bad(state, '本学期已经聊了很久，先去经历新的校园生活吧');
      let next = state;
      if (payload.kind === 'meet') {
        next = manual && npcId === 'zhouNing' ? { ...state, relationships: game.relationshipRules.meet(state, false) } : cast.meet(state, npcId);
        if (manual && npcId !== 'linXia') next = cast.set(next, npcId, {
          ...get(next, npcId), memories: [npcId === 'zhouNing' ? 'metAtLibrary' : 'metAtYifu']
        });
      }
      if (!get(next, npcId)) return bad(state, '尚未认识这位人物');
      if (payload.kind === 'meet' && scene?.reunion) {
        next = cast.set(next, npcId, { ...get(next, npcId), introductionPending: sceneId });
      } else if (introducing) {
        const person = { ...get(next, npcId) };
        delete person.introductionPending;
        next = cast.set(next, npcId, person);
      }
      const candidates = occasion ? occasion.candidates : npcCandidates(state, npcId, historical);
      if (payload.intent !== 'none' && !candidates.some(item => item.id === payload.intent)) return bad(state, '这位人物提出的安排目前不可用');
      const old = agent.read(next, npcId), usage = cast.usage(next, npcId), subject = payload.kind === 'chat' ? agent.topic(payload.text) : null;
      const emotionVersion = options.npcEmotionVersion === 1 && manual;
      // 新版规则只接受玩家明确邀请的活动；模型擅自填活动在规则层同样拒绝。
      if (emotionVersion && payload.kind === 'chat' && payload.intent !== 'none') {
        const invited = agent.invitePlan(state, npcId, payload.text);
        if (!invited.inviting || !invited.invited.includes(payload.intent)) return bad(state, '这位人物只回应玩家明确提出的邀约');
      }
      const emotion = payload.kind === 'chat' && (payload.source === 'online' || npcId === 'chenTeacher') ? agent.parseEmotion(payload.emotion, agent.emotionList(npcId)) : null;
      // 旧版按新话题 +2（每学期最多 8 点）；新版按每条回复的主情绪结算，正常交流也增长。
      const oldGained = state.phase === 'playing' && subject && !old.topics.includes(subject) ? Math.min(2, 8 - usage.talkGrowth) : 0;
      const beforeFamiliarity = get(next, npcId).familiarity;
      const rawGained = (state.phase === 'playing' || (inRound && libraryStudyChatReady(state))) && payload.kind === 'chat'
        ? (emotionVersion ? agent.emotionFamiliarityDelta(beforeFamiliarity, payload.emotion, payload.source, agent.emotionList(npcId)) : oldGained)
        : 0;
      // 新版记录玩家实际看到的变化：接近 0/100 时提示与日志不能仍写满额增减。
      const gained = emotionVersion ? Math.max(0, Math.min(100, beforeFamiliarity + rawGained)) - beforeFamiliarity : rawGained;
      const memory = { ...old, chats: old.chats + (payload.kind === 'chat' ? 1 : 0), messages: [...old.messages, ...(payload.text ? [{ role: 'user', content: payload.text, term: state.term }] : []), { role: 'assistant', content: payload.say, term: state.term }].slice(-12),
        ...(subject ? { notes: [...old.notes.filter(item => item.topic !== subject), { topic: subject, text: payload.text, term: state.term }].slice(-4) } : {}), ...(!emotionVersion && gained ? { topics: [...old.topics, subject] } : {}),
        ...(payload.intent !== 'none' ? { proposal: { id: payload.intent, createdRevision: state.revision + 1, term: state.term, npcId } } : {}) };
      next = cast.set(next, npcId, { ...get(next, npcId), familiarity: Math.max(0, Math.min(100, beforeFamiliarity + gained)), abilities: cast.abilities(next, npcId), life: cast.life(next, npcId), agent: memory });
      if (!emotionVersion) next = cast.setUsage(next, npcId, { ...usage, talkGrowth: usage.talkGrowth + gained });
      if (occasion) {
        next = director.consume(next, occasion);
        if (state.pendingEvent && eventAvailability(next, npcId).ok) next = { ...next, relationships: { ...next.relationships, eventCompanion: { npcId, instanceId: state.pendingEvent.instanceId, say: payload.say } } };
      }
      if (startsRound) next = { ...next, npcConversation: {
        id: state.revision + 1, npcId, place: payload.place, fromRevision: state.revision + 1, pendingFarewell: false
      } };
      if (farewell === 'suggest') next = { ...next, npcConversation: { ...round, pendingFarewell: true } };
      else if (farewell) next = closeConversation(next, round, 0);
      const data = { npcId, ...(startsRound ? { startConversation: true } : {}), ...(inRound ? { conversationId: round.id } : {}), ...(farewell ? { farewell } : {}), ...(manual ? { place: payload.place } : {}), kind: payload.kind, text: payload.text, say: payload.say, intent: payload.intent, source: payload.source, ...(emotion ? { emotion } : {}), ...(payload.trigger ? { trigger: payload.trigger } : {}), ...(sceneId !== undefined ? { sceneId } : {}), ...(sceneChoices !== undefined ? { sceneChoices: [...sceneChoices] } : {}) };
      const title = payload.kind === 'meet' ? scene?.title || '你认识了' + p.name
        : introducing ? '你认识了' + p.name : '与' + p.name + '交谈';
      return h.commit(state, next, { operation: 'recordNpcDialogue', data, npcCastVersion: options.npcCastVersion || 1, ...(emotionVersion ? { npcEmotionVersion: 1 } : {}) }, { action: 'npcDialogue', title, changes: game.previewChanges(state, {}), dialogue: { ...data, gained } }, check.commandId);
    }
    function attachNpcToEvent(state, npcId, options = {}) {
      const check = h.commandCheck(state, options, 'npcEvent'); if (!check.ok) return check;
      if (options.eventInstanceId !== undefined && options.eventInstanceId !== state.pendingEvent?.instanceId) return bad(state, '事件已经更新');
      const allowed = eventAvailability(state, npcId); if (!allowed.ok) return bad(state, allowed.reason);
      if (state.relationships.eventCompanion?.npcId === npcId && state.relationships.eventCompanion.instanceId === state.pendingEvent.instanceId) return bad(state, '这位人物已经在旁边了');
      const next = { ...state, relationships: { ...state.relationships, eventCompanion: { npcId, instanceId: state.pendingEvent.instanceId, say: cast.activityReply(npcId, 'projectWork') || cast.profile(npcId).greeting } } };
      return h.commit(state, next, { operation: 'attachNpcToEvent', npcId, eventInstanceId: state.pendingEvent.instanceId, npcCastVersion: options.npcCastVersion || 1 }, { action: 'npcEvent', title: '邀请' + cast.profile(npcId).name + '共同参与', changes: game.previewChanges(state, {}) }, check.commandId);
    }
    function boundEventNpc(state, options) {
      const bound = state.relationships?.eventCompanion;
      if (!bound || bound.instanceId !== state.pendingEvent?.instanceId) return null;
      return options.companionId === bound.npcId && eventAvailability(state, bound.npcId).ok ? bound.npcId : null;
    }
    function finishNpcEvent(state, next, entry, npcId, choiceId) {
      if (state.relationships?.eventCompanion?.instanceId === state.pendingEvent?.instanceId) next = { ...next, relationships: { ...next.relationships, eventCompanion: null } };
      if (!npcId || ['later', 'sickLeave'].includes(choiceId) || !Object.keys(entry.support?.metrics || {}).length) return next;
      const person = get(next, npcId), current = cast.life(next, npcId), usage = cast.usage(next, npcId);
      const memories = [...new Set([...person.memories, 'event_' + entry.event])];
      next = cast.set(next, npcId, { ...person, familiarity: Math.min(100, person.familiarity + 2), abilities: cast.abilities(next, npcId), memories, eventCounts: { ...(person.eventCounts || {}), [entry.event]: (person.eventCounts?.[entry.event] || 0) + 1 }, life: { ...current, energy: Math.max(0, current.energy - 4), mood: Math.min(100, current.mood + 2) } });
      next = cast.setUsage(next, npcId, { ...usage, interactions: usage.interactions + 1 });
      entry.relationship = { characterId: npcId, kind: 'cameo', gained: get(next, npcId).familiarity - person.familiarity, familiarity: get(next, npcId).familiarity, description: cast.profile(npcId).name + '与你共同经历了' + game.EVENTS[entry.event].title + '。' };
      return next;
    }
    function runNpcStory(state, data, options = {}) {
      const check = h.commandCheck(state, options, 'npcStory'); if (!check.ok) return check;
      const npcId = data?.npcId, choice = data?.choice, p = cast.profile(npcId);
      if (data?.storyVersion !== undefined && (data.storyVersion !== 1 || !(p?.story || p?.raceStory))) return bad(state, '人物故事版本无效');
      const allowed = npcStoryAvailability(state, npcId); if (!allowed.ok) return bad(state, allowed.reason);
      if (npcId === 'zhouNing') {
        if(choice!=='start')return bad(state,'请选择开始这段人物事件');
        const result = game.interactWithZhouNing(state, 'presentation', { ...options, characterVersion: 2 }); if (!result.ok) return result;
        const saved=agent.read(result.state,npcId);
        const next=saved.proposal?.id==='presentation'?cast.set(result.state,npcId,{...get(result.state,npcId),agent:{...saved,proposal:null}}):result.state;
        return h.commit(state, next, { operation: 'runNpcStory', data: { npcId, choice: 'start' }, npcCastVersion: options.npcCastVersion || 1 }, result.entry, check.commandId);
      }
      if (!['prepare', 'encourage'].includes(choice)) return bad(state, '请选择一种人物事件参与方式');
      const person = get(state, npcId), sporty = npcId === 'linXia';
      const story = options.replayLegacyStory ? null : (p.story || p.raceStory);
      const score = sporty ? state.fitness * 0.5 + state.social * 0.3 + state.mood * 0.2 : game.relationshipRules.academicAbility(state) * 0.5 + state.social * 0.3 + state.mood * 0.2;
      const level = score >= 55 ? 'good' : score >= 35 ? 'steady' : 'limited';
      const reward = choice === 'encourage' ? { mood: 4, social: 2 } : sporty ? { fitness: level === 'good' ? 7 : level === 'steady' ? 5 : 3, mood: 3, social: 2 } : { preparation: level === 'good' ? 9 : level === 'steady' ? 6 : 3, social: 2, mood: 2 };
      const raw = { time: 1, energy: sporty ? 8 : 6, fitnessCost: 1, ...reward };
      const resources = h.resourceCheck(state, npcStoryCost(state,npcId)); if (!resources.ok) return bad(state, resources.reason);
      const adjusted = game.fitnessAdjustedEffect(state, raw, sporty ? 'exercise' : null);
      const resolved = game.npcSupport.resolve(state, adjusted, game.fitnessAdjustedEffect({ ...state, fitness: 50 }, raw, sporty ? 'exercise' : null), p.storyId, npcId);
      const changes = game.previewChanges(state, resolved.effect), usage = cast.usage(state, npcId), current = cast.life(state, npcId);
      const memory = story?.memory || 'story_' + p.storyId;
      let next = cast.set(h.applyChanges(state, changes), npcId, { ...person, familiarity: Math.min(100, person.familiarity + (choice === 'prepare' ? 8 : 6)), story: { id: p.storyId, choice, level, term: state.term }, memories: [...new Set([...person.memories, memory])], ...(person.agent?{agent:{...agent.read(state,npcId),proposal:agent.read(state,npcId).proposal?.id===p.storyId?null:agent.read(state,npcId).proposal}}:{}), life: { ...current, goal: 'explore', energy: Math.max(0, current.energy - 6), mood: Math.min(100, current.mood + 5) } });
      next = cast.setUsage(next, npcId, { ...usage, interactions: usage.interactions + 1 });
      next = h.attachEvents(next, 'eventChoice');
      const description = story ? story.outcomes[choice] : sporty ? '谢谢你陪我把节奏重新练了一遍。原来赛前紧张也可以直接和队友说，我没必要一个人扛着。' : '把问题、依据和验证办法放在一起，方案就清楚多了。接下来带着自己的验证结果继续推进，我会记得今天的讨论。';
      const title = story?.title || (sporty ? '接力前的配合' : '方案复盘');
      const command = { operation: 'runNpcStory', data: { npcId, choice, ...(story ? { storyVersion: 1 } : {}) }, npcCastVersion: options.npcCastVersion || 1, npcSupportVersion: 1 };
      return h.commit(state, next, command, { action: 'npcStory', title: p.name + ' · ' + title, changes, fitnessCost: 1, npcStory: { id: p.storyId, choice, level }, support: resolved.support, relationship: { characterId: npcId, kind: 'story', gained: get(next, npcId).familiarity - person.familiarity, familiarity: get(next, npcId).familiarity, description } }, check.commandId);
    }
    function npcRomanceAvailability(state, npcId) {
      const p = cast.profile(npcId), person = get(state, npcId);
      if (!p?.romance || !person) return { ok: false, ready: false, reason: '还没有到能说这件事的时候' };
      if (person.romance?.status) return { ok: false, ready: false, reason: person.romance.status === 'dating' ? '你们已经在交往了' : '这件事已经说开了' };
      if (state.phase !== 'playing' || state.pendingEvent) return { ok: false, ready: false, reason: '先处理眼前的事' };
      if (person.familiarity < p.romance.playerAt) return { ok: false, ready: person.familiarity >= p.romance.npcAt, reason: '相识度达到 ' + p.romance.playerAt + ' 后才能把心意说明白' };
      return { ok: true, ready: person.familiarity >= p.romance.npcAt, reason: '' };
    }
    function confessNpc(state, data, options = {}) {
      const check = h.commandCheck(state, options, 'confessNpc');
      if (!check.ok) return check;
      const npcId = data?.npcId, p = cast.profile(npcId), person = get(state, npcId);
      if (!p || !person) return bad(state, '人物身份无效');
      const availability = npcRomanceAvailability(state, npcId);
      if (!availability.ok) return bad(state, availability.reason);
      const line = typeof data.line === 'string' && data.line.trim() ? data.line.trim().slice(0, 120) : '我想认真告诉你，我喜欢你。';
      const saved = agent.read(state, npcId);
      const next = cast.set(state, npcId, {
        ...person,
        romance: { status: 'dating', initiator: 'player', sinceTerm: state.term },
        memories: [...new Set([...person.memories, p.romance.memory])],
        agent: { ...saved, proposal: null, messages: [...saved.messages, { role: 'user', content: line, term: state.term }, { role: 'assistant', content: '我听见了。那我们就认真试试看，之后也把话说清楚。', term: state.term }].slice(-12) }
      });
      return h.commit(state, next, { operation: 'confessNpc', data: { npcId, line } }, {
        action: 'npcRomance', title: p.name + ' · 把心意说清楚', changes: game.previewChanges(state, {}),
        relationship: { characterId: npcId, kind: 'romance', gained: 0, familiarity: person.familiarity, description: '你与' + p.name + '开始交往。' }
      }, check.commandId);
    }
    function resolveNpcProposal(state, data, options = {}) {
      const check = h.commandCheck(state, options, 'npcProposal'); if (!check.ok) return check;
      const npcId = data?.npcId, answer = data?.answer;
      if (!cast.profile(npcId) || !get(state, npcId)) return bad(state, '人物身份无效');
      const saved = agent.read(state, npcId), proposal = saved.proposal;
      if (!proposal || proposal.term !== state.term || proposal.npcId && proposal.npcId !== npcId || options.proposalRevision !== proposal.createdRevision || !['accept', 'decline'].includes(answer)) return bad(state, '人物或邀请已经更新');
      const command = { operation: 'resolveNpcProposal', data: { npcId, answer }, proposalRevision: proposal.createdRevision, npcCastVersion: options.npcCastVersion || 1, npcSupportVersion: 1 };
      if (data.storyVersion !== undefined && (data.storyVersion !== 1 || answer !== 'accept' || proposal.id !== cast.profile(npcId).storyId || !(cast.profile(npcId).story || cast.profile(npcId).raceStory))) return bad(state, '人物故事版本无效');
      if (answer === 'decline') {
        const say = npcId === 'chenTeacher' ? '可以，先按你的计划来。准备好具体问题后再讨论。' : '好，今天按你的安排来，等有空了再约。';
        const next = cast.set(state, npcId, { ...get(state, npcId), agent: { ...saved, proposal: null, messages: [...saved.messages, { role: 'user', content: '今天先不了，改天吧。', term: state.term }, { role: 'assistant', content: say, term: state.term }].slice(-12) } });
        return h.commit(state, next, command, { action: 'npcDialogue', title: '暂缓' + cast.profile(npcId).name + '的邀请', changes: game.previewChanges(state, {}), dialogue: { npcId, kind: 'decline', say, gained: 0 } }, check.commandId);
      }
      if (proposal.id === 'basketball') return bad(state, '请先进入球场，完成真实投篮后再结算');
      const result = proposal.id === 'joinEvent' ? attachNpcToEvent(state, npcId, options) : proposal.id === cast.profile(npcId).storyId ? runNpcStory(state, { npcId, choice: npcId === 'zhouNing' ? 'start' : 'prepare' }, options) : game.executeAction(state, proposal.id, { ...options, companionId: npcId, characterVersion: 2, relationshipVersion: 1, npcCastVersion: options.npcCastVersion || 1, npcSupportVersion: 1 });
      if (!result.ok) return result;
      if (result.entry.command.data?.storyVersion !== undefined) command.data.storyVersion = result.entry.command.data.storyVersion;
      const next = cast.set(result.state, npcId, { ...get(result.state, npcId), agent: { ...agent.read(result.state, npcId), proposal: null } });
      if (result.entry.investment) command.investment = result.entry.investment.amount;
      if (result.entry.command.sickVisitVersion) command.sickVisitVersion = result.entry.command.sickVisitVersion;
      return h.commit(state, next, command, result.entry, check.commandId);
    }
    return { npcCast: cast, npcDirector: director, npcContact, npcConversationCooldown, libraryStudyChatReady, beginNpcConversation, endNpcConversation, npcAvailability, npcStoryAvailability, npcStoryCost, npcEventAvailability: eventAvailability, npcCandidates, npcRomanceAvailability, confessNpc, planNpcDirector, npcOpportunity, recordNpcDialogue, resolveNpcProposal, runNpcStory, attachNpcToEvent, boundEventNpc, finishNpcEvent };
  }
  const api = { install }; if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CampusNpcGame = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
