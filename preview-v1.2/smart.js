/* ==========================================================================
   task-014 · 小智页意图分流 + 首页单一续接入口
   - 小智页：记录意图 → 生成记录草稿（携带原文，进入现有快记草稿链路）；
            查找模块 → 展示匹配入口；歧义 → 保留原文并给「继续对话 / 生成记录草稿」
   - 首页续接挂载点 #wr-home-continue-slot：最多 1 条仍可继续的真实对象
            （进行中/暂停专注优先，其次最近交互过且未完成的待办；与今日重点去重）
   - 「我的 → 首页续接入口」开关；隐藏这条按来源+ID 记录当日隐藏
   ========================================================================== */
(function () {
  'use strict';
  var CONT_ENABLED_KEY = 'wisdom_home_continue_enabled_v1';
  var CONT_HIDDEN_KEY = 'wisdom_home_continue_hidden_v1';
  var RECENT_TASKS_KEY = 'wisdom_recent_tasks_v1';

  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }

  /* ======================= 首页续接 ======================= */
  function ownerKey() {
    try {
      if (!localStorage.getItem('wisdom_auth_token_v1')) return '__local__';
      return String(localStorage.getItem('wisdom_auth_email_v1') || 'account').trim().toLowerCase() || 'account';
    } catch (_) { return '__local__'; }
  }
  function continueEnabled() { try { return localStorage.getItem(CONT_ENABLED_KEY) !== '0'; } catch (_) { return true; } }
  function hiddenMap() {
    try { var o = JSON.parse(localStorage.getItem(CONT_HIDDEN_KEY) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (_) { return {}; }
  }
  function isHidden(owner, key, today) {
    var m = hiddenMap();
    var rec = m[owner];
    return !!(rec && rec.day === today && rec.keys && rec.keys[key]);
  }
  function hideCandidate(owner, key) {
    var today = dateKey(new Date());
    var m = hiddenMap();
    if (!m[owner] || m[owner].day !== today) m[owner] = { day: today, keys: {} };
    m[owner].keys[key] = Date.now();
    try { localStorage.setItem(CONT_HIDDEN_KEY, JSON.stringify(m)); } catch (_) {}
  }
  function readRecentTasks(owner) {
    try {
      var raw = JSON.parse(localStorage.getItem(RECENT_TASKS_KEY) || 'null');
      if (!raw || raw.version !== 1 || !raw.byOwner) return [];
      var arr = raw.byOwner[owner];
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }
  function tasksList() {
    try { if (window.__wrTasksApi && typeof window.__wrTasksApi.list === 'function') return window.__wrTasksApi.list(); } catch (_) {}
    try {
      var st = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}');
      return Array.isArray(st.tasks) ? st.tasks : [];
    } catch (_) { return []; }
  }
  function focusActive() {
    try { if (window.__wrContinueBridge && typeof window.__wrContinueBridge.focusActive === 'function') return window.__wrContinueBridge.focusActive(); } catch (_) {}
    return null;
  }
  function shownFocusRecordKey() {
    try {
      var card = document.querySelector('#wr-today-focus[data-focus-kind][data-focus-id]');
      if (!card) return '';
      var kind = String(card.getAttribute('data-focus-kind') || '');
      var id = String(card.getAttribute('data-focus-id') || '');
      if (kind === 'task') return 'task:' + id;
      if (kind === 'focus') return 'focus:' + id;
    } catch (_) {}
    return '';
  }
  function customContinueCandidates() {
    var out = [];
    try {
      var st = null;
      try { st = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}'); } catch (_) { st = {}; }
      var mods = Array.isArray(st && st.customModules) ? st.customModules : [];
      var hidden = [];
      try { hidden = JSON.parse(localStorage.getItem('wisdom_hidden_modules_v1') || '[]'); } catch (_) { hidden = []; }
      if (!Array.isArray(hidden)) hidden = [];
      var CT = window.__wrCustomTools || null;
      function role(tool, key, fb) { return (tool && tool.roles && tool.roles[key]) || fb; }
      function oneLine(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 60); }
      mods.forEach(function (cm) {
        if (!cm || !cm.id || !cm.tool || Number(cm.tool.version) !== 2) return;
        if (hidden.indexOf('custom:' + cm.id) >= 0) return;
        var tool = cm.tool, entries = Array.isArray(cm.entries) ? cm.entries : [];
        var kind = tool.kind || 'record';
        var name = oneLine(cm.name || tool.name || '自定义模块', 24);
        var cand = null;
        if (kind === 'practice') {
          var sorted = entries.slice().sort(function (a, b) {
            var da = String(a && a.date || ''), db = String(b && b.date || '');
            if (da !== db) return db.localeCompare(da);
            return String(b && b.createdAt || '').localeCompare(String(a && a.createdAt || ''));
          });
          var latest = sorted[0];
          if (!latest) return;
          var nId = role(tool, 'nextTaskFieldId', 'nextTask');
          var pId = role(tool, 'pieceFieldId', 'piece');
          var nextTask = oneLine((latest.values || {})[nId], 60);
          if (!nextTask) return;
          var piece = oneLine((latest.values || {})[pId], 30);
          cand = { source: 'custom', id: String(cm.id), key: 'custom:' + cm.id, kind: kind,
            title: '继续「' + name + '」', reason: (piece ? ('上次曲目：' + piece + ' · ') : '') + '下一段：' + nextTask };
        } else if (kind === 'words') {
          if (!entries.length) return;
          var sId = role(tool, 'statusFieldId', 'status');
          var waiting = entries.filter(function (e) { return !/掌握/.test(String(((e && e.values) || {})[sId] || '')); }).length;
          if (!waiting) return;
          cand = { source: 'custom', id: String(cm.id), key: 'custom:' + cm.id, kind: kind,
            title: '复习「' + name + '」', reason: '还有 ' + waiting + ' 个词条待复习' };
        } else if (kind === 'savings') {
          var target = Number(tool.target && tool.target.amount) || 0;
          if (!(target > 0)) return;
          var aId = role(tool, 'amountFieldId', 'amount');
          var saved = 0;
          entries.forEach(function (e) { var n = Number(((e && e.values) || {})[aId]); if (isFinite(n) && n > 0) saved += n; });
          var remaining = Math.max(0, Math.round((target - saved) * 100) / 100);
          if (!(remaining > 0)) return;
          var pct = Math.max(0, Math.min(100, Math.round(saved / target * 100)));
          cand = { source: 'custom', id: String(cm.id), key: 'custom:' + cm.id, kind: kind,
            title: '继续「' + name + '」', reason: '目标进度 ' + pct + '% · 仍有剩余目标' };
        }
        if (cand) out.push(cand);
      });
    } catch (_) {}
    return out;
  }
  function pickCandidate() {
    if (!continueEnabled()) return null;
    var owner = ownerKey();
    var today = dateKey(new Date());
    var shownKey = shownFocusRecordKey();
    var cands = [];
    var fa = focusActive();
    if (fa && fa.id) {
      var label = String(fa.label || '未命名专注').replace(/\s+/g, ' ').trim().slice(0, 40) || '未命名专注';
      var reason = fa.timeUp
        ? '专注计时已到 · 点开后由你确认保存或结束'
        : (fa.running ? '专注进行中 · 点开后由你决定暂停或继续' : '专注已暂停 · 可在专注空间继续');
      cands.push({ source: 'focus', id: String(fa.id), key: 'focus:' + fa.id, title: '继续「' + label + '」', reason: reason });
    }
    var tasks = tasksList();
    var seen = {};
    readRecentTasks(owner).forEach(function (r) {
      if (!r || !r.id) return;
      var id = String(r.id);
      if (seen[id]) return;
      seen[id] = true;
      var t = null;
      for (var i = 0; i < tasks.length; i++) {
        if (tasks[i] && String(tasks[i].id) === id) { t = tasks[i]; break; }
      }
      if (!t || t.done || t.archived) return; // 已删除 / 已完成不属于可继续候选
      var title = String(t.title || '未命名待办').replace(/\s+/g, ' ').trim().slice(0, 50) || '未命名待办';
      cands.push({ source: 'task', id: id, key: 'task:' + id, title: title, reason: '上次打开的待办尚未完成' });
    });
    // 自定义模块续接排在专注/待办之后，只有存在真实未完成事项且用户开启续接时出现
    customContinueCandidates().forEach(function (c) { cands.push(c); });
    // 来源类型 + 记录 ID 去重；与当前今日重点同一记录时隐藏重复行；隐藏本条仅对当日该身份生效
    for (var j = 0; j < cands.length; j++) {
      var c = cands[j];
      if (shownKey && shownKey === c.key) continue;
      if (isHidden(owner, c.key, today)) continue;
      return c;
    }
    return null;
  }
  function renderContinue(force) {
    var slot = document.getElementById('wr-home-continue-slot');
    if (!slot) return;
    var cand = pickCandidate();
    if (!cand) {
      if (slot.innerHTML !== '') slot.innerHTML = '';
      slot.dataset.continueSig = '';
      return;
    }
    var sig = ownerKey() + '|' + cand.key + '|' + cand.title + '|' + cand.reason;
    if (!force && slot.dataset.continueSig === sig && slot.firstElementChild) return;
    slot.dataset.continueSig = sig;
    slot.innerHTML =
      '<div class="home-continue-row" id="wr-home-continue" data-continue-source="' + esc(cand.source) + '" data-continue-id="' + esc(cand.id) + '" data-continue-key="' + esc(cand.key) + '">' +
        '<div class="home-continue-main">' +
          '<span class="home-continue-icon" aria-hidden="true">↩️</span>' +
          '<div class="home-continue-text">' +
            '<span class="home-continue-title">' + esc(cand.title) + '</span>' +
            '<span class="home-continue-reason">' + esc(cand.reason) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="home-continue-actions">' +
          '<button type="button" class="glass-btn accent home-continue-btn" data-continue-act="open">继续</button>' +
          '<button type="button" class="home-continue-hide" data-continue-act="hide">隐藏这条</button>' +
        '</div>' +
      '</div>';
  }
  function openCandidate(row) {
    if (!row) return;
    var source = row.getAttribute('data-continue-source') || '';
    var id = row.getAttribute('data-continue-id') || '';
    if (source === 'task') {
      try { if (typeof window.__wrMarkRecentTask === 'function') window.__wrMarkRecentTask(id); } catch (_) {}
      try {
        if (window.__wrTasksApi && typeof window.__wrTasksApi.openTask === 'function') { window.__wrTasksApi.openTask(id); return; }
        if (window.__wrTasksApi && typeof window.__wrTasksApi.openTasks === 'function') { window.__wrTasksApi.openTasks(); return; }
      } catch (_) {}
      return;
    }
    if (source === 'focus') {
      try {
        if (window.__wrContinueBridge && typeof window.__wrContinueBridge.openFocus === 'function') { window.__wrContinueBridge.openFocus(); return; }
        var b = window.__wrWorkbenchBridge;
        if (b && typeof b.openFocus === 'function') b.openFocus();
      } catch (_) {}
      return;
    }
    if (source === 'custom') {
      try { if (typeof window.__wrOpenModule === 'function') window.__wrOpenModule('custom:' + id); } catch (_) {}
    }
  }
  window.__wrToggleHomeContinueSetting = function () {
    var next = !continueEnabled();
    try { localStorage.setItem(CONT_ENABLED_KEY, next ? '1' : '0'); } catch (_) {}
    renderContinue(true);
    toast(next ? '已开启首页续接入口' : '已关闭首页续接，可在「我的 → 首页续接入口」重新开启');
    try {
      var dock = document.querySelector('.dock-item[data-tab="settings"]');
      if (dock) dock.click();
    } catch (_) {}
  };
  window.__wrRefreshHomeContinue = function (force) { try { renderContinue(force !== false); } catch (_) {} };
  window.__wrFillHomeContinue = function () { try { renderContinue(false); } catch (_) {} };

  /* ======================= 小智页意图分流 ======================= */
  var smart = { text: '', kind: '', matches: [], searchTerm: '' };
  var MODULE_CATALOG = [
    { id: 'tasks', name: '待办 / 事项清单', keys: ['待办', '任务', '事项', 'todo'], open: 'modal:tasks' },
    { id: 'memo', name: '备忘录', keys: ['备忘录', '备忘', '笔记', '便签'], open: 'modal:memo' },
    { id: 'work', name: '课表', keys: ['课表', '课程表', '课程'], open: 'modal:work' },
    { id: 'sleep', name: '睡眠', keys: ['睡眠', '睡觉', '作息'], open: 'modal:sleep' },
    { id: 'meals', name: '吃饭 · 食谱', keys: ['吃饭', '饮食', '食谱', '菜谱', '三餐'], open: 'modal:meals' },
    { id: 'fitness', name: '健身', keys: ['健身', '锻炼', '训练'], open: 'modal:fitness' },
    { id: 'sports', name: '运动 / 跑步', keys: ['运动', '跑步'], open: 'modal:sports' },
    { id: 'medicine', name: '吃药提醒', keys: ['吃药', '服药', '用药'], open: 'modal:medicine' },
    { id: 'wardrobe', name: '衣橱 / 穿搭', keys: ['衣橱', '穿搭', '衣服'], open: 'modal:wardrobe' },
    { id: 'ext:schedule', name: '日程安排', keys: ['日程', '会议', '日历', '安排'], open: 'bridge:openSchedule' },
    { id: 'ext:goals', name: '目标拆解与计划', keys: ['目标', '计划', '拆解', '里程碑'], open: 'bridge:openGoals' },
    { id: 'ext:focus', name: '专注空间', keys: ['专注', '心流', '番茄', '计时'], open: 'bridge:openFocus' },
    { id: 'ext:quick', name: '一句话记录 / 记一笔', keys: ['一句话', '记一笔', '快速记录'], open: 'bridge:openQuickCapture' },
    { id: 'ext:report', name: '回顾与报告', keys: ['报告', '周报', '月报', '复盘', '回顾'], open: 'bridge:openReport' },
    { id: 'ext:timeline', name: '人生时间轴', keys: ['时间轴', '档案', '日记'], open: 'bridge:openTimeline' }
  ];
  function customCatalog() {
    var out = [];
    try {
      var st = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}');
      (Array.isArray(st.customModules) ? st.customModules : []).forEach(function (cm) {
        if (!cm || !cm.name) return;
        var keys = [String(cm.name)];
        if (cm.goalInput) keys.push(String(cm.goalInput).slice(0, 16));
        (Array.isArray(cm.lookupKeywords) ? cm.lookupKeywords : []).forEach(function (k) {
          var t = typeof k === 'string' ? k : (k && k.text);
          if (t) keys.push(String(t).slice(0, 20));
        });
        out.push({ id: 'custom:' + cm.id, name: String(cm.name).slice(0, 30), keys: keys, open: 'modal:custom:' + cm.id });
      });
    } catch (_) {}
    return out;
  }
  function templateCatalog() {
    var out = [];
    try {
      var b = window.__wrWorkbenchBridge;
      (Array.isArray(b && b.templates) ? b.templates : []).forEach(function (t) {
        if (!t || !t.name) return;
        out.push({ id: 'template:' + t.id, name: String(t.name), keys: [String(t.name)].concat(Array.isArray(t.keywords) ? t.keywords : []), open: 'modules-search:' + t.name, isTemplate: true });
      });
    } catch (_) {}
    return out;
  }
  function extractSearchTerm(text) {
    var m = String(text || '').match(/(?:找一下|找找|找|搜索|搜一下|搜|查一下|打开|有没有|哪个)(.+?)(?:的)?(?:模块|工具|入口|功能)/);
    if (m && m[1]) return m[1].replace(/^(一下|一个|个|关于|能做|可以|用来|用于)/, '').trim().slice(0, 20);
    return '';
  }
  function extractModuleMatches(text) {
    var t = String(text || '');
    var term = extractSearchTerm(t);
    var out = [];
    var seen = {};
    var all = MODULE_CATALOG.concat(customCatalog()).concat(templateCatalog());
    all.forEach(function (m) {
      var hit = false;
      if (term && (m.name.indexOf(term) >= 0 || (m.keys || []).some(function (k) { return k && (term.indexOf(k) >= 0 || k.indexOf(term) >= 0); }))) hit = true;
      if (!hit && (m.keys || []).some(function (k) { return k && k.length >= 2 && t.indexOf(k) >= 0; })) hit = true;
      if (!hit) return;
      if (seen[m.id]) return;
      seen[m.id] = true;
      out.push(m);
    });
    // 优先自定义/已安装模块与模板名称直接匹配
    out.sort(function (a, b) {
      var ac = a.open.indexOf('custom:') === 0 ? 0 : 1;
      var bc = b.open.indexOf('custom:') === 0 ? 0 : 1;
      return ac - bc;
    });
    return { term: term, matches: out.slice(0, 4) };
  }
  function classifyAiText(text) {
    var t = String(text || '').trim();
    var moduleSearch = /(找|搜索|搜一下|搜|查一下|打开|有没有|哪个|在哪).{0,14}(模块|工具|入口|功能)|模块.{0,8}(在哪|怎么找|搜索|查找)|(记|记账|喝水|专注|学习|睡眠).{0,6}模块/.test(t);
    var recordVerb = /(记一下|记一笔|记下|记录一下|记录|帮我记|帮我记录|提醒我|预约|花了|付了|消费了|买了|备忘[：:]?|顺便记|顺便记下)/.test(t)
      || /(帮我)?安排.{0,16}(开会|会议|见面|吃饭|复习|学习|周会|评审|预约)/.test(t);
    var timeCue = /(明天|今天|今晚|明晚|后天|大后天|周[一二三四五六日天]|星期[一二三四五六日天]|下周|上午|下午|晚上|中午|\d{1,2}\s*点)/.test(t);
    var eventCue = /(开会|会议|见面|吃饭|复习|上课|面试|聚餐|约会|活动|出发|看电影|就诊|复诊|交报告|提交|完成|截止)/.test(t) && timeCue;
    var memoCue = /(记下|记一下|备忘|顺便记|记一笔)/.test(t);
    var questionCue = /[?？]|哪些|什么|怎么|为什么|如何|吗$|是否|多少|推荐|建议|能不能|可以吗|要不要|该不该|可不可以/.test(t);
    if (moduleSearch && !recordVerb) {
      var mm = extractModuleMatches(t);
      return { kind: 'module', matches: mm.matches, searchTerm: mm.term };
    }
    if (questionCue && (recordVerb || memoCue || eventCue)) return { kind: 'ambiguous', matches: [], searchTerm: '' };
    if (recordVerb || memoCue || (eventCue && !questionCue)) return { kind: 'record', matches: [], searchTerm: '' };
    if (moduleSearch) {
      var mm2 = extractModuleMatches(t);
      return { kind: 'module', matches: mm2.matches, searchTerm: mm2.term };
    }
    return { kind: 'chat', matches: [], searchTerm: '' };
  }

  function ensureAiSlot() {
    var view = document.getElementById('view-ai');
    if (!view) return null;
    var form = view.querySelector('#ai-chat-form');
    if (!form) return null;
    var slot = view.querySelector('#wr-ai-smart-slot');
    if (!slot) {
      slot = document.createElement('div');
      slot.id = 'wr-ai-smart-slot';
      var card = view.querySelector('.ai-chat-card') || form.parentNode;
      if (card && form.parentNode === card) card.insertBefore(slot, form);
      else if (form.parentNode) form.parentNode.insertBefore(slot, form);
    }
    return slot;
  }
  function clearSmartCard() {
    smart = { text: '', kind: '', matches: [], searchTerm: '' };
    var slot = document.getElementById('wr-ai-smart-slot');
    if (slot) slot.innerHTML = '';
  }
  function renderSmartCard() {
    if (!smart.text || !smart.kind) return;
    var slot = ensureAiSlot();
    if (!slot) return;
    var kicker = smart.kind === 'record' ? '识别到记录意图' : (smart.kind === 'ambiguous' ? '这句话可能有两种用途' : '查找模块');
    var html = '<div class="wr-ai-smart-card" id="wr-ai-smart-card" data-smart-kind="' + esc(smart.kind) + '" role="region" aria-label="小智建议">' +
      '<div class="wr-ai-smart-kicker">' + esc(kicker) + '</div>' +
      '<div class="wr-ai-smart-text">原文：<b>' + esc(smart.text) + '</b></div>';
    if (smart.kind === 'module') {
      if (smart.matches && smart.matches.length) {
        html += '<div class="wr-ai-smart-matches" role="group" aria-label="匹配到的模块入口">' +
          smart.matches.map(function (m) {
            return '<button type="button" class="wr-ai-smart-match" data-smart-match="' + esc(m.open) + '"><span>' + esc(m.name) + '</span><span class="soft-tag">打开 ›</span></button>';
          }).join('') + '</div>';
      } else {
        var term = smart.searchTerm || String(smart.text).slice(0, 16);
        html += '<div class="wr-ai-smart-note">没有直接匹配的固定入口，可以到「模块」页搜索：' + esc(term) + '</div>' +
          '<div class="wr-ai-smart-actions"><button type="button" class="glass-btn accent" data-smart-act="modules-search" data-smart-term="' + esc(term) + '">去模块页搜索「' + esc(term) + '」</button></div>';
      }
      html += '<div class="wr-ai-smart-actions">' +
        '<button type="button" class="glass-btn" data-smart-act="chat">继续对话</button>' +
      '</div>';
    } else if (smart.kind === 'ambiguous') {
      html += '<div class="wr-ai-smart-note">可以继续和小智聊，也可以先生成一张可编辑的记录草稿，核对后再保存。</div>' +
        '<div class="wr-ai-smart-actions">' +
          '<button type="button" class="glass-btn" data-smart-act="chat">继续对话</button>' +
          '<button type="button" class="glass-btn accent" data-smart-act="record">生成记录草稿</button>' +
        '</div>';
    } else {
      html += '<div class="wr-ai-smart-note">小智会先把它整理成可编辑的草案（待办 / 日程 / 备忘等），只有你确认后才会写入记录。</div>' +
        '<div class="wr-ai-smart-actions">' +
          '<button type="button" class="glass-btn accent" data-smart-act="record">生成记录草稿</button>' +
          '<button type="button" class="glass-btn" data-smart-act="chat">继续对话</button>' +
        '</div>';
    }
    html += '</div>';
    slot.innerHTML = html;
  }
  function openRecordDraft() {
    var text = smart.text;
    clearSmartCard();
    var inp = document.getElementById('ai-chat-input');
    if (inp) inp.value = '';
    if (window.__wrQuickCaptureBridge && typeof window.__wrQuickCaptureBridge.openWithText === 'function') {
      window.__wrQuickCaptureBridge.openWithText(text, null);
    } else {
      toast('记一笔正在加载，请稍后再试');
    }
  }
  function continueChat() {
    clearSmartCard();
    var form = document.getElementById('ai-chat-form');
    if (!form) return;
    window.__wrSmartBypass = true;
    try { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); } catch (_) {}
    window.__wrSmartBypass = false;
  }
  function openModuleMatch(openSpec) {
    clearSmartCard();
    var spec = String(openSpec || '');
    if (spec.indexOf('modal:') === 0) {
      var attr = spec.slice(6);
      try {
        var b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('data-open-modal', attr);
        b.style.position = 'fixed'; b.style.left = '-9999px';
        b.setAttribute('aria-hidden', 'true'); b.tabIndex = -1;
        document.body.appendChild(b); b.click(); b.remove();
      } catch (_) {}
      return;
    }
    if (spec.indexOf('bridge:') === 0) {
      var fn = spec.slice(7);
      var br = window.__wrWorkbenchBridge;
      if (br && typeof br[fn] === 'function') { try { br[fn](); } catch (_) {} }
      return;
    }
    if (spec.indexOf('modules-search:') === 0) {
      var term = spec.slice(15);
      var dock = document.querySelector('.dock-item[data-tab="modules"]');
      if (dock) dock.click();
      setTimeout(function () {
        var inp = document.getElementById('wb-search-input');
        if (inp) {
          inp.value = term;
          try { inp.dispatchEvent(new Event('input', { bubbles: true })); } catch (_) {}
          try { inp.focus(); } catch (_) {}
        }
      }, 160);
    }
  }

  window.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || form.id !== 'ai-chat-form') return;
    if (window.__wrSmartBypass) { window.__wrSmartBypass = false; return; }
    var inp = form.querySelector('#ai-chat-input') || document.getElementById('ai-chat-input');
    var text = inp ? String(inp.value || '').trim() : '';
    if (!text) return;
    var cls = classifyAiText(text);
    if (cls.kind === 'chat') { clearSmartCard(); return; }
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    smart = { text: text, kind: cls.kind, matches: cls.matches || [], searchTerm: cls.searchTerm || '' };
    renderSmartCard();
  }, true);

  window.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    // 待办弹层里点选某一条待办：记录为最近交互的待办（供首页续接），不阻止原有勾选/删除
    try {
      var taskRow = t.closest('#modal-body .check-row[data-task-id]');
      if (taskRow && typeof window.__wrMarkRecentTask === 'function') window.__wrMarkRecentTask(taskRow.getAttribute('data-task-id'));
    } catch (_) {}
    // 设置：首页续接入口开关
    if (t.closest('[data-action="toggle-home-continue"], #wr-setting-home-continue')) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      window.__wrToggleHomeContinueSetting();
      return;
    }
    // 首页续接行操作
    var contAct = t.closest('[data-continue-act]');
    if (contAct) {
      var row = contAct.closest('#wr-home-continue');
      var act = contAct.getAttribute('data-continue-act');
      e.preventDefault(); e.stopPropagation();
      if (act === 'open') { openCandidate(row); return; }
      if (act === 'hide') {
        var key = row ? row.getAttribute('data-continue-key') : '';
        if (key) hideCandidate(ownerKey(), key);
        renderContinue(true);
        toast('已隐藏这条续接；可在「我的 → 首页续接入口」关闭或重新开启');
        return;
      }
    }
    // 小智建议卡按钮
    var smartEl = t.closest('#wr-ai-smart-card');
    if (smartEl) {
      var actBtn = t.closest('[data-smart-act]');
      if (actBtn) {
        e.preventDefault(); e.stopPropagation();
        var a = actBtn.getAttribute('data-smart-act');
        if (a === 'record') openRecordDraft();
        else if (a === 'chat') continueChat();
        else if (a === 'modules-search') openModuleMatch('modules-search:' + (actBtn.getAttribute('data-smart-term') || ''));
        return;
      }
      var matchBtn = t.closest('[data-smart-match]');
      if (matchBtn) {
        e.preventDefault(); e.stopPropagation();
        openModuleMatch(matchBtn.getAttribute('data-smart-match'));
        return;
      }
    }
  }, true);

  /* ======================= 周期同步 ======================= */
  var lastOwnerSeen = ownerKey();
  function tick() {
    try {
      var curOwner = ownerKey();
      if (curOwner !== lastOwnerSeen) {
        lastOwnerSeen = curOwner;
        renderContinue(true);
      } else {
        renderContinue(false);
      }
    } catch (_) {}
    try {
      // 小智页建议卡：页面重绘后保持
      if (smart.text && smart.kind) {
        var slot = ensureAiSlot();
        if (slot && !slot.querySelector('#wr-ai-smart-card')) renderSmartCard();
      }
    } catch (_) {}
  }
  setInterval(tick, 550);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
  window.addEventListener('focus', function () { setTimeout(tick, 60); });
  setTimeout(tick, 80);
  setTimeout(tick, 350);

  window.__wrSmartDebug = function () {
    return { smart: { text: smart.text, kind: smart.kind, matches: (smart.matches || []).map(function (m) { return m.id || m.name; }), searchTerm: smart.searchTerm }, classify: classifyAiText, candidate: pickCandidate(), enabled: continueEnabled(), owner: ownerKey() };
  };
  window.__wrSmartReset = function () { clearSmartCard(); renderContinue(true); };
})();
