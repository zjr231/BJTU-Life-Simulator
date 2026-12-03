(function (root) {
  'use strict';
  const POSE_SUFFIX = { 1: '-mild', 2: '', 3: '-strong' };
  const OUTFIT_DIRECTORIES = {
    track: 'assets/characters/lin-xia-black-sport/',
    activity: 'assets/characters/lin-xia-denim/',
    ginkgo: 'assets/characters/lin-xia-denim/',
    auditorium: 'assets/characters/lin-xia-denim/',
    gate: 'assets/characters/lin-xia-denim/',
    think: 'assets/characters/lin-xia-campus/',
    library: 'assets/characters/lin-xia-campus/',
    yifu: 'assets/characters/lin-xia-campus/'
  };
  const DEFAULT_OUTFIT_DIRECTORY = 'assets/characters/lin-xia-campus/';
  const EMOTION_POSES = {
    happy: ['开心', '逗乐', '自豪', '期待'],
    relieved: ['欣慰', '释然', '安心', '感激', '感动'],
    confused: ['惊讶', '好奇', '疑惑'],
    worried: ['紧张', '担忧', '后怕', '为难'],
    downcast: ['失望', '难过', '遗憾', '懊恼', '委屈', '内疚'],
    annoyed: ['烦躁', '恼火'],
    shy: ['不自在', '害羞']
  };
  function linXiaPortrait(place, emotion, fallbackPose = 'neutral') {
    const directory = Object.hasOwn(OUTFIT_DIRECTORIES, place) ? OUTFIT_DIRECTORIES[place] : DEFAULT_OUTFIT_DIRECTORY;
    if (Array.isArray(emotion)) {
      let primary = null;
      for (const [label, intensity] of emotion) {
        const pose = Object.keys(EMOTION_POSES).find(key => EMOTION_POSES[key].includes(label));
        // 与相识度结算一致：两种情绪取强度较高的一项，强度相同取靠前的一项。
        if (pose && Object.hasOwn(POSE_SUFFIX, intensity) && (!primary || intensity > primary.intensity)) primary = { pose, intensity };
      }
      if (primary) return directory + primary.pose + POSE_SUFFIX[primary.intensity] + '.webp';
    }
    return directory + fallbackPose + '.webp';
  }
  function portraitAtPlace(profile, place) {
    const portraits = profile.portraitsByPlace;
    return portraits && Object.hasOwn(portraits, place) ? portraits[place] : profile.portrait;
  }
  const h = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  function render(view) {
    const name=h(view.profile.name),identity=h(view.profile.identity||'同年级同学');
    const choices = view.choices.map(choice => {
      const attributes = Object.entries(choice.attributes || {}).filter(([name]) => /^data-[a-z-]+$/.test(name)).map(([name, value]) => name + '="' + h(value) + '"').join(' ');
      return '<button type="button" class="vn-choice' + (choice.selected ? ' is-selected' : '') + '" ' + attributes + (choice.disabled ? ' disabled' : '') + '><span>' + h(choice.label) + '</span>' + (choice.note ? '<small>' + h(choice.note) + '</small>' : '') + '</button>';
    }).join('');
    const chat = view.chat ? '<form id="zhouChatForm" class="vn-chat-form"><label class="vn-sr-only" for="zhouChatInput">和' + name + '说句话</label><input id="zhouChatInput" name="message" maxlength="240" autocomplete="off" placeholder="想聊什么，直接说吧……" value="' + h(view.draft || '') + '"' + (view.busy || view.inputLocked ? ' disabled' : '') + '><button type="submit"' + (view.busy || view.inputLocked ? ' disabled' : '') + '>' + (view.busy ? '正在回复…' : '发送') + '</button></form>' : '';
    const messages = [...(view.messages || [])];
    const alreadySpoken = messages.at(-1)?.content === view.speech
      || (messages.at(-1)?.kind === 'introduce' && messages.at(-2)?.content === view.speech);
    if (view.chat && view.speech && !alreadySpoken) {
      messages.push({ role: 'assistant', content: view.speech, key: 'current:' + view.speech });
    }
    const portrait = view.profile.id === 'linXia' && view.place
      ? linXiaPortrait(view.place, view.chat && alreadySpoken ? view.emotion : null, view.chat ? 'neutral' : 'happy-mild')
      : portraitAtPlace(view.profile, view.place);
    if (view.pendingText) messages.push({ role: 'user', content: view.pendingText, key: 'pending:' + view.pendingText });
    const messageText = item => item.role === 'assistant' && view.typingReply && item.key === view.typingReply.key
      ? '<span class="vn-sr-only">' + h(item.content) + '</span><span id="vnTypingText" aria-hidden="true">' + h(view.typingReply.visible) + '</span>'
      : h(item.content);
    const messageRows = messages.map(item => item.role === 'event'
      ? '<li class="vn-chat-event">' + h(item.content) + '</li>'
      : '<li class="vn-message is-' + (item.role === 'user' ? 'user' : 'assistant') + '"><b>' + (item.role === 'user' ? '你' : name) + '</b><p>' + messageText(item) + '</p></li>').join('');
    const conversation = view.chat ? '<div id="vnConversation" class="vn-conversation" role="log" aria-label="你与' + name + '的完整对话" aria-live="polite" aria-atomic="false" tabindex="0" data-npc-id="' + h(view.profile.id) + '" data-last-key="' + h(messages.at(-1)?.key || '') + '"><ol>' + messageRows + '</ol>' + (view.waiting ? '<p class="vn-chat-waiting">' + name + '正在回复…</p>' : '') + '</div>' : '<p class="vn-speech">' + h(view.speech) + '</p>';
    const historySections = view.historySections || [{ label: '', messages: view.messages || [] }];
    const chatHistory = view.historyOpen ? '<section class="vn-dossier vn-chat-history" aria-label="你与' + name + '的对话记录"><h3>你们说过的话</h3>'
      + historySections.map(({ label, messages }) => (label ? '<h4>' + h(label) + '</h4>' : '') + '<ol>'
        + messages.map(item => '<li><b>' + (item.role === 'event' ? '经过' : item.role === 'user' ? '你' : name) + '</b><p>' + h(item.content) + '</p></li>').join('')
        + '</ol>').join('') + '<button type="button" data-vn-ui="history">收起对话</button></section>' : '';
    const abilities = view.abilities || view.profile.abilities;
    const abilityRow = abilities ? '<dt>学业能力</dt><dd>' + h(abilities.academic) + ' / 100</dd><dt>社交能力</dt><dd>' + h(abilities.social) + ' / 100</dd><dt>运动能力</dt><dd>' + h(abilities.sport) + ' / 100</dd>' : '';
    const dossier = view.profileOpen ? '<section class="vn-dossier" aria-label="' + name + '的人物资料"><h3>' + name + ' · ' + identity + '</h3><p>' + h(view.profile.description) + '</p><dl>' + abilityRow + '<dt>喜欢</dt><dd>' + h(view.profile.preference) + '</dd><dt>擅长</dt><dd>' + h(view.profile.strength) + '</dd><dt>最近的目标</dt><dd>' + h(view.goal) + '</dd><dt>现在的状态</dt><dd>' + h(view.status) + '</dd></dl><h3>你们的共同经历</h3><ul>' + view.memories.map(memory => '<li>' + h(memory) + '</li>').join('') + '</ul><button type="button" data-vn-ui="profile">收起资料</button></section>' : '';
    return '<div class="vn-scene' + (view.chat ? ' has-chat' : '') + '"><img class="vn-background" src="' + h(view.profile.background) + '" alt="午后校园的图书馆与林荫路"><div class="vn-shade"></div><header class="vn-header"><div class="vn-location"><span>北交人生 · 校园日常</span><b>' + h(view.location) + '</b></div><div class="vn-toolbar">' + (view.met ? '<button type="button" data-vn-ui="profile">人物与经历</button>' : '') + '<button type="button" data-vn-ui="history">回看</button><button type="button" data-vn-ui="save">保存</button>' + (view.canClose ? '<button type="button" data-vn-ui="close">' + (view.chat ? '直接离开' : '关闭') + '</button>' : '') + '</div></header><div class="vn-character"><img src="' + h(portrait) + '" alt="' + name + ' · ' + identity + '"></div><div class="vn-relationship"><span>' + h(view.stage) + '</span>' + (view.met ? '<b>相识度 ' + view.familiarity + ' / 100</b><small>' + h(view.status) + '</small>' : '<small>一段新的相识</small>') + '</div>' + dossier + chatHistory + '<aside class="vn-choices" aria-label="回应' + name + '"><div class="vn-choices-label">' + h(view.choiceTitle || '你想怎么回应？') + '</div>' + choices + '</aside><section class="vn-dialogue' + (view.chat ? ' is-chat' : '') + '" aria-label="' + name + '的对话"><div class="vn-speaker"><strong>' + name + '</strong><span>' + identity + '</span>' + (view.chat ? '<small class="vn-chat-hint">上翻查看前文</small>' : '') + '</div>' + conversation + chat + '<p class="vn-context" role="status">' + h(view.detail || '可以自由聊天，也可以选择右侧回应。') + '</p></section></div>';
  }
  function renderMeeting({ scene, step, profile, returned, background, place }) {
    const action = (label, id) => '<button type="button" class="npc-meet-choice" data-meet-step="' + h(step) + '" data-meet-option="' + h(id) + '">' + h(label) + '</button>';
    const item = step === 'item';
    const foundOwner = step === 'return';
    const reunion = step === 'reunion';
    const portrait = profile.id === 'linXia' && place
      ? linXiaPortrait(place, null, 'happy-mild')
      : reunion ? profile.portrait : (scene.portrait || profile.portrait);
    const displayName = item ? '操场边' : reunion ? scene.reunion.alias : '女生';
    const line = item ? scene.narration : foundOwner ? scene.ask : reunion ? scene.reunion.line : returned.say;
    const choices = item ? '' : reunion ? action(scene.reunion.response, 'greet')
      : (foundOwner ? scene.returnOptions : scene.introOptions).map(option => action(option.text, option.id)).join('');
    const subject = item
      ? '<button type="button" class="npc-meet-pick" data-meet-step="item" data-meet-option="inspect"><span class="npc-meet-case" aria-hidden="true"></span><span>捡起来看看</span></button>'
      : '<div class="npc-meet-arrival"><img class="npc-meet-portrait" src="' + h(portrait) + '" alt="' + h(displayName) + '">'
        + (foundOwner ? '<div class="npc-meet-case is-revealed" role="img" aria-label="浅灰色耳机盒，盒盖贴着小橘子"><span aria-hidden="true"></span></div>' : '') + '</div>';
    const detail = foundOwner ? scene.arrival : step === 'farewell' ? scene.returned : '';
    return '<section class="npc-meet-scene" data-meet-view="' + h(step) + '">'
      + '<img class="vn-background npc-meet-background" src="' + h(background) + '" alt="">'
      + '<div class="npc-meet-art">' + subject + '</div>'
      + '<div class="npc-meet-panel"><h3 id="npcMeetHeading" tabindex="-1">' + h(displayName) + '</h3>'
      + (detail ? '<p class="npc-meet-detail">' + h(detail) + '</p>' : '')
      + '<p>' + h(line) + '</p>' + (choices ? '<div class="npc-meet-choices">' + choices + '</div>' : '') + '</div>'
      + '<button type="button" class="npc-meet-later" data-meet-step="' + h(step) + '" data-meet-option="later">稍后</button></section>';
  }
  const api = { render, renderMeeting, linXiaPortrait, portraitAtPlace };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CampusCharacterScene = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
