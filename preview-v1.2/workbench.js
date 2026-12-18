/* ==========================================================================
   模块工作台（增量文件）
   - 默认视图：搜索 + 固定入口 + 全部模块目录；原「模块管理」完整保留在「管理」入口
   - 偏好按本机身份隔离保存（version 1），接入隐私导出与本机清除（wisdom_ 前缀）
   - 不修改 web/app.js / data.js / styles.css；打开动作复用原站 data-open-modal 与既有弹层
   ========================================================================== */
(function () {
  'use strict';

  var WB_KEY = 'wisdom_workbench_v1';
  var WB_VERSION = 1;
  var MAX_PINNED = 6;
  var MAX_RECENT = 6;
  var TOKEN_KEY = 'wisdom_auth_token_v1';
  var EMAIL_KEY = 'wisdom_auth_email_v1';
  var HIDDEN_KEY = 'wisdom_hidden_modules_v1';

  var wb = {
    identity: null,
    uiMode: 'workbench', // workbench | manage
    view: 'workbench',   // workbench | catalog
    search: '',
    notice: '',
    version: 0,
    pinModal: null,
    pinModalNotice: '',
    sceneEditor: null,
    pickState: null,
    recoWhyOpen: false,
    xhFeedback: null,
    xhFeedbackTimer: null,
    pinTrigger: null,
    sceneTrigger: null,
    settingsTrigger: null,
    tplPreviewTrigger: null,
    sceneMenuOpen: false,
    overlayTimer: null,
    lastStructSig: ''
  };

  function bridge() { return window.__wrWorkbenchBridge || {}; }
  function D() { return window.WisdomData || {}; }
  function loadStateSafe() {
    try { return D().loadState ? (D().loadState() || {}) : {}; } catch (_) { return {}; }
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function toast(msg) {
    var b = bridge();
    if (typeof b.toast === 'function') { try { b.toast(msg); return; } catch (_) {} }
    try {
      var stack = document.getElementById('toast-stack');
      if (!stack) return;
      var el = document.createElement('div');
      el.className = 'toast';
      el.textContent = msg;
      stack.appendChild(el);
      setTimeout(function () { try { el.remove(); } catch (_) {} }, 2400);
    } catch (_) {}
  }

  function wrToastSafe(msg) { toast(msg); }
  function wbAnnounce(msg) {
    try {
      var live = document.getElementById('wb-live');
      if (live) { live.textContent = ''; setTimeout(function () { try { live.textContent = String(msg || ''); } catch (_) {} }, 20); }
    } catch (_) {}
  }
  function wbApplyConciseClass() {
    try {
      var prof = getProfile();
      var on = prof.settings.concise === true;
      if (document.body) document.body.classList.toggle('wr-wb-concise', on);
      var root = document.getElementById('wb-root');
      if (root) root.classList.toggle('wb-concise', on);
      return on;
    } catch (_) { return false; }
  }
  function wbSetConcise(next, opts) {
    var prof = getProfile();
    var on = !!next;
    prof.settings.concise = on;
    saveProfile(prof);
    wb.version++;
    wbApplyConciseClass();
    try { wbSyncView(true); } catch (_) {}
    var msg = on ? '已开启简洁模式：小黑、上下文提示与装饰动效暂时收起' : '已关闭简洁模式：恢复原来的小黑与推荐偏好';
    if (!opts || opts.toast !== false) wrToastSafe(msg);
    wbAnnounce(on ? '简洁模式已开启' : '简洁模式已关闭');
    if (document.getElementById('wb-settings-modal')) {
      var box = document.getElementById('wb-set-concise');
      if (box) box.checked = on;
    }
  }

  /* ---------------- 身份与版本化配置 ---------------- */
  function hashStr(s) {
    var h = 5381;
    s = String(s || '');
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }
  function currentIdentity() {
    try {
      var token = localStorage.getItem(TOKEN_KEY) || '';
      if (!token) return 'guest';
      var email = String(localStorage.getItem(EMAIL_KEY) || '').trim().toLowerCase();
      return 'user_' + hashStr(email || 'account');
    } catch (_) { return 'guest'; }
  }
  function defaultProfile() {
    return {
      pinned: [],
      recent: [],
      scenes: [],
      activeSceneId: 'all',
      settings: {
        concise: false,
        recommendations: false,
        dismissedRecs: [],
        hiddenHints: [],
        recommendWhy: '',
        catalogLayout: 'list'
      }
    };
  }
  function readAllConfig() {
    try {
      var raw = localStorage.getItem(WB_KEY);
      if (!raw) return { version: WB_VERSION, profiles: {} };
      var p = JSON.parse(raw);
      if (!p || typeof p !== 'object' || p.version !== WB_VERSION || !p.profiles || typeof p.profiles !== 'object') {
        return { version: WB_VERSION, profiles: {} };
      }
      return p;
    } catch (_) { return { version: WB_VERSION, profiles: {} }; }
  }
  function normalizeProfile(p) {
    var def = defaultProfile();
    if (!p || typeof p !== 'object') p = {};
    var out = {
      recent: Array.isArray(p.recent) ? p.recent.filter(function (r) { return r && typeof r === 'object' && typeof r.id === 'string' && r.id; }).map(function (r) {
        return { id: r.id, at: Number(r.at) || 0 };
      }).filter(function (r, i, a) { return a.map(function (x) { return x.id; }).indexOf(r.id) === i; }).sort(function (a, b) { return b.at - a.at; }).slice(0, MAX_RECENT) : [],
      pinned: Array.isArray(p.pinned) ? p.pinned.filter(function (x) { return typeof x === 'string' && x; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, MAX_PINNED) : [],
      scenes: Array.isArray(p.scenes) ? p.scenes.filter(function (s) { return s && typeof s === 'object' && typeof s.id === 'string' && s.id; }).map(function (s) {
        return {
          id: s.id,
          name: String(s.name == null ? '' : s.name).slice(0, 20),
          icon: String(s.icon || '📌').slice(0, 4),
          color: String(s.color || '').slice(0, 20),
          entries: Array.isArray(s.entries) ? s.entries.filter(function (x) { return typeof x === 'string' && x; }).filter(function (x, i, a) { return a.indexOf(x) === i; }) : []
        };
      }) : [],
      activeSceneId: typeof p.activeSceneId === 'string' ? p.activeSceneId : 'all',
      settings: Object.assign({}, def.settings, p.settings && typeof p.settings === 'object' ? p.settings : {})
    };
    if (!Array.isArray(out.settings.dismissedRecs)) out.settings.dismissedRecs = [];
    if (!Array.isArray(out.settings.hiddenHints)) out.settings.hiddenHints = [];
    if (p.settings && typeof p.settings.hiddenHint === 'string' && p.settings.hiddenHint && out.settings.hiddenHints.indexOf(p.settings.hiddenHint) < 0) {
      out.settings.hiddenHints.push(p.settings.hiddenHint);
    }
    out.settings.hiddenHints = out.settings.hiddenHints.filter(function (x) { return typeof x === 'string' && x; });
    out.settings.concise = out.settings.concise === true;
    out.settings.recommendations = out.settings.recommendations === true;
    out.settings.catalogLayout = out.settings.catalogLayout === 'grid' ? 'grid' : 'list';
    return out;
  }
  function catalogLayoutOf(profile) {
    return profile && profile.settings && profile.settings.catalogLayout === 'grid' ? 'grid' : 'list';
  }
  function catalogListClass(profile) {
    return 'wb-catalog-list' + (catalogLayoutOf(profile) === 'grid' ? ' wb-catalog-grid' : '');
  }
  function catalogLayoutBarHtml(profile) {
    var cur = catalogLayoutOf(profile);
    return '<div class="wb-catalog-toolbar">' +
      '<span class="wb-catalog-toolbar-label">显示方式</span>' +
      '<div class="wb-catalog-layouts" role="group" aria-label="模块目录布局">' +
        '<button type="button" class="wb-layout-btn' + (cur === 'list' ? ' active' : '') + '" data-wb-catalog-layout="list" aria-pressed="' + (cur === 'list' ? 'true' : 'false') + '"><span aria-hidden="true">☰</span> 紧凑列表</button>' +
        '<button type="button" class="wb-layout-btn' + (cur === 'grid' ? ' active' : '') + '" data-wb-catalog-layout="grid" aria-pressed="' + (cur === 'grid' ? 'true' : 'false') + '"><span aria-hidden="true">▦</span> 图标网格</button>' +
      '</div></div>';
  }
  function getProfile() {
    var all = readAllConfig();
    var id = currentIdentity();
    if (!all.profiles[id]) all.profiles[id] = defaultProfile();
    return normalizeProfile(all.profiles[id]);
  }
  function saveProfile(p) {
    var all = readAllConfig();
    var id = currentIdentity();
    all.version = WB_VERSION;
    all.profiles[id] = normalizeProfile(p);
    try { localStorage.setItem(WB_KEY, JSON.stringify(all)); } catch (_) { toast('保存工作台配置失败，可能本机存储空间不足'); }
    wb.version++;
  }

  /* ---------------- 模块目录 ---------------- */
  var BUILTIN_ICONS = {
    weather: '🌤️', meals: '🍽️', fitness: '🏋️', sports: '🏃', sleep: '😴', period: '🌸',
    medicine: '💊', tasks: '✅', memo: '📝', work: '📚', wardrobe: '👕', entertainment: '🎮'
  };
  var KEY_ICONS = {
    water: '💧', book: '📖', star: '⭐', note: '📝', school: '📚', sun: '☀️', heart: '❤️',
    pill: '💊', check: '✅', meal: '🍽️', fitness: '🏋️', sport: '🏃', sleep: '😴', shirt: '👕', game: '🎮'
  };
  var BUILTIN_ALIASES = {
    weather: ['天气', '气温', 'weather'], meals: ['吃饭', '饮食', '菜谱', '食谱', '三餐', '吃什么'],
    fitness: ['健身', '锻炼', '训练', '力量'], sports: ['运动', '跑步', '锻炼', 'sport'],
    sleep: ['睡眠', '睡觉', '作息', '入睡'], period: ['生理期', '经期', '月经', '姨妈'],
    medicine: ['吃药', '服药', '用药', '药', '提醒'], tasks: ['待办', '任务', 'todo', '事项', '清单'],
    memo: ['备忘录', '笔记', '便签', 'memo', '灵感'], work: ['课表', '课程表', '课程', '上课', 'schedule', 'timetable'],
    wardrobe: ['衣品', '穿搭', '衣橱', '衣服', '衣柜'], entertainment: ['娱乐', '放松', '游戏', '休息']
  };
  var SYNONYMS = {
    '喝水': ['饮水', '水'], '饮水': ['喝水', '水'], '水': ['饮水', '喝水'],
    '记账': ['消费', '账', '财务', '花销', '支出'], '消费': ['记账', '支出', '花销'], '支出': ['消费', '记账'],
    '课表': ['课程', '课程表', '上课'], '课程': ['课表', '课程表'], '课程表': ['课表', '课程'],
    '待办': ['事项', '任务', 'todo'], '任务': ['事项', '待办'], '事项': ['待办', '任务'],
    '备忘录': ['笔记', '便签', 'memo'], '笔记': ['备忘录', '便签'],
    '吃药': ['服药', '用药', '药'], '服药': ['吃药', '用药', '药'],
    '穿搭': ['衣橱', '衣服', '衣品'], '衣橱': ['穿搭', '衣服'],
    '运动': ['跑步', '锻炼', '健身'], '健身': ['训练', '锻炼', '运动'],
    '心情': ['情绪', 'mood'], '目标': ['计划', '目标拆解', '愿望'], '周报': ['回顾', '报告', '月报']
  };
  var EXT_ENTRIES = [
    { id: 'ext:quick_capture', name: '一句话记录', icon: '⚡', category: '执行', aliases: ['一句话', '快速记录', '草案', '一句话记录'], bridgeKey: 'openQuickCapture' },
    { id: 'ext:inbox', name: '待整理收件箱', icon: '📥', category: '整理', aliases: ['收件箱', '待整理', '暂时保存', '原文', '整理箱'], bridgeKey: 'openInbox' },
    { id: 'ext:workflows', name: '个人工作流', icon: '🧭', category: '流程', aliases: ['工作流', '流程', '晨间', '睡前流程', '习惯', '模板'], bridgeKey: 'openWorkflows' },
    { id: 'ext:goals', name: '目标拆解', icon: '🎯', category: '计划', aliases: ['目标', '计划', '拆解', '愿望'], bridgeKey: 'openGoals' },
    { id: 'ext:report', name: '回顾与报告', icon: '📊', category: '回顾', aliases: ['周报', '月报', '年度回顾', '复盘', '报告'], bridgeKey: 'openReport' },
    { id: 'ext:timeline', name: '人生时间轴', icon: '🕰️', category: '记录', aliases: ['时间轴', '人生', '回忆', '档案', '日记'], bridgeKey: 'openTimeline' },
    { id: 'ext:record', name: '记一笔', icon: '💰', category: '记录', aliases: ['记一笔', '随手记', '记个账'], bridgeKey: 'openRecord' },
    { id: 'ext:evening_review', name: '晚间回顾', icon: '🌙', category: '回顾', aliases: ['晚间', '复盘', '回顾', '今天'], bridgeKey: 'openEveningReview' },
    { id: 'ext:events', name: '日程安排', icon: '📅', category: '日程', aliases: ['日程', '会议', '日历', '安排', '提醒', '今天明天'], bridgeKey: 'openSchedule' },
    { id: 'ext:tomorrow', name: '看明天安排', icon: '📅', category: '计划', aliases: ['明天', '明日', '明日安排'], bridgeKey: 'openTomorrow' },
    { id: 'ext:simulator', name: '人生模拟规划', icon: '🧭', category: '规划', aliases: ['模拟', '方案对比', '情景', '人生模拟', '规划'], bridgeKey: 'openSimulator' },
    { id: 'ext:focus', name: '专注空间', icon: '🎧', category: '专注', aliases: ['专注', '心流', '番茄', '计时', '白噪音', '自习'], bridgeKey: 'openFocus' }
  ];
  var SCENE_ICONS = ['🌙', '📚', '🏃', '🧘', '💼', '🎯', '☀️', '🎵', '🍽️', '💧', '📝', '✨'];
  var SCENE_COLORS = ['#7c6bd6', '#3b82c4', '#2f8f6b', '#d97706', '#c2416c', '#64748b'];
  var SCENE_TEMPLATES = [
    { id: 'sleep', name: '睡前', icon: '🌙', color: '#7c6bd6', desc: '记一笔 → 晚间回顾 → 看明天安排' },
    { id: 'workday', name: '工作日', icon: '💼', color: '#3b82c4', desc: '日程、课表、待办与专注空间' },
    { id: 'weekend', name: '周末', icon: '☀️', color: '#d97706', desc: '回顾报告、人生模拟与轻松记录' },
    { id: 'study', name: '学习', icon: '📚', color: '#3b82c4', desc: '课表、备忘与你已有的学习类模块' },
    { id: 'sport', name: '运动后', icon: '🏃', color: '#2f8f6b', desc: '健身、运动与饮水/拉伸记录' },
    { id: 'blank', name: '空白场景', icon: '✨', color: '#64748b', desc: '从零开始，自己挑选动作' }
  ];

  function iconForCustom(cm, fallbackPlan) {
    var raw = String((cm && cm.icon) || (fallbackPlan && fallbackPlan.icon) || '').trim();
    if (raw && !/^[a-z0-9_-]+$/i.test(raw)) return raw.slice(0, 4);
    if (raw && KEY_ICONS[raw]) return KEY_ICONS[raw];
    return '📦';
  }
  function hiddenModuleTokens() {
    try {
      var a = JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]');
      return Array.isArray(a) ? a : [];
    } catch (_) { return []; }
  }

  function buildCatalog() {
    var st = loadStateSafe();
    var entries = [];
    var order = 0;
    var hidden = hiddenModuleTokens();
    var enabled = st.enabledModules && typeof st.enabledModules === 'object' ? st.enabledModules : {};
    (Array.isArray(D().MODULE_REGISTRY) ? D().MODULE_REGISTRY : []).forEach(function (m) {
      if (!m || !m.id || !m.name) return;
      var isHiddenToday = enabled[m.id] === false;
      var isCollapsed = hidden.indexOf(m.id) >= 0;
      entries.push({
        id: 'builtin:' + m.id, kind: 'builtin', ref: m.id, name: m.name,
        source: '内置模块', category: m.group === 'health' ? '健康' : '日常',
        icon: BUILTIN_ICONS[m.id] || KEY_ICONS[m.icon] || '🧩',
        aliases: (BUILTIN_ALIASES[m.id] || []).slice(),
        modalAttr: m.id, order: order++,
        statusNote: isHiddenToday ? '今天页已隐藏 · 仍可打开' : (isCollapsed ? '首页已收起 · 仍可打开' : '')
      });
    });
    var seenCustom = {};
    (Array.isArray(st.customModules) ? st.customModules : []).forEach(function (cm) {
      if (!cm || !cm.id || !cm.name) return;
      var key = 'custom:' + cm.id;
      if (seenCustom[key]) return;
      seenCustom[key] = true;
      var aliases = [];
      if (Array.isArray(cm.lookupKeywords)) {
        cm.lookupKeywords.forEach(function (k) {
          var t = typeof k === 'string' ? k : (k && k.text);
          if (t && aliases.indexOf(String(t)) < 0) aliases.push(String(t).slice(0, 20));
        });
      }
      if (cm.goalInput) aliases.push(String(cm.goalInput).slice(0, 30));
      var isOcc = !!cm.occupationId;
      var hiddenByCollapse = hidden.indexOf(key) >= 0;
      entries.push({
        id: key, kind: 'custom', ref: cm.id, name: String(cm.name).slice(0, 40),
        source: isOcc ? '职业模块' : '自定义模块', category: isOcc ? '职业' : '个人自定义',
        occupation: cm.occupationId || '',
        icon: iconForCustom(cm, cm.plan),
        aliases: aliases, modalAttr: key, order: order++,
        statusNote: hiddenByCollapse ? '首页已收起 · 仍可打开' : ''
      });
    });
    EXT_ENTRIES.forEach(function (e) {
      entries.push({
        id: e.id, kind: 'ext', ref: e.id, name: e.name, source: '小智工具', category: e.category,
        icon: e.icon, aliases: e.aliases.slice(), bridgeKey: e.bridgeKey, order: order++, statusNote: ''
      });
    });
    // 模板：仅列出尚未添加的官方模板，单独标明「添加模板」
    var installedNames = {};
    (Array.isArray(st.customModules) ? st.customModules : []).forEach(function (c) { if (c && c.name) installedNames[String(c.name)] = true; });
    var templates = (Array.isArray(bridge().templates) ? bridge().templates : []).filter(function (t) {
      return t && t.id && t.name && !installedNames[t.name];
    }).map(function (t, i) {
      return {
        id: 'template:' + t.id, kind: 'template', ref: t.id, name: t.name,
        source: '官方模板', category: t.category || '模板', icon: t.icon || '✨',
        desc: t.desc || '', aliases: Array.isArray(t.keywords) ? t.keywords.slice() : [],
        order: 1000 + i
      };
    });
    return { entries: entries, templates: templates };
  }
  function findEntry(entryId) {
    var cat = buildCatalog();
    for (var i = 0; i < cat.entries.length; i++) if (cat.entries[i].id === entryId) return cat.entries[i];
    return null;
  }
  function findTemplate(templateId) {
    var cat = buildCatalog();
    for (var i = 0; i < cat.templates.length; i++) if (cat.templates[i].ref === templateId) return cat.templates[i];
    return null;
  }

  /* ---------------- 搜索规范化与排序 ---------------- */
  function normText(raw) {
    var s = String(raw == null ? '' : raw);
    try { if (s.normalize) s = s.normalize('NFKC'); } catch (_) {}
    s = s.replace(/[！-～]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); });
    s = s.replace(/　/g, ' ');
    return s.trim().toLowerCase().replace(/\s+/g, ' ');
  }
  function queryVariants(raw) {
    var q = normText(raw);
    if (!q) return [];
    var list = [q];
    var syn = SYNONYMS[q] || [];
    syn.forEach(function (v) {
      var nv = normText(v);
      if (nv && list.indexOf(nv) < 0) list.push(nv);
    });
    return list;
  }
  function scoreEntry(entry, variants) {
    var name = normText(entry.name);
    var aliases = (entry.aliases || []).map(normText).filter(Boolean);
    var category = normText(entry.category);
    var best = Infinity;
    for (var vi = 0; vi < variants.length; vi++) {
      var v = variants[vi];
      if (!v) continue;
      var penalty = vi === 0 ? 0 : 0.5;
      var s = Infinity;
      if (name === v) s = 0;
      else if (aliases.indexOf(v) >= 0) s = 1;
      else if (name.indexOf(v) === 0) s = 2;
      else if (name.indexOf(v) > 0) s = 3;
      else if (aliases.some(function (a) { return a.indexOf(v) >= 0; })) s = 4;
      else if (category === v) s = 5;
      else if (category.indexOf(v) >= 0) s = 6;
      if (s + penalty < best) best = s + penalty;
    }
    return best;
  }
  function searchCatalog(query) {
    var variants = queryVariants(query);
    if (!variants.length) return { entries: [], templates: [] };
    var cat = buildCatalog();
    var scored = [];
    cat.entries.forEach(function (e) {
      var sc = scoreEntry(e, variants);
      if (sc < Infinity) scored.push({ e: e, score: sc });
    });
    scored.sort(function (a, b) { return a.score - b.score || a.e.order - b.e.order; });
    var tpl = [];
    cat.templates.forEach(function (t) {
      var sc = scoreEntry(t, variants);
      if (sc < Infinity) tpl.push({ t: t, score: sc });
    });
    tpl.sort(function (a, b) { return a.score - b.score || a.t.order - b.t.order; });
    return { entries: scored.map(function (x) { return x.e; }), templates: tpl.map(function (x) { return x.t; }) };
  }

  /* ---------------- 固定入口 ---------------- */
  function pinState(profile, entryId) {
    if (profile.pinned.indexOf(entryId) >= 0) return { pinned: true };
    if (profile.pinned.length >= MAX_PINNED) return { pinned: false, full: true };
    return { pinned: false, full: false };
  }
  function addPin(entryId) {
    var entry = findEntry(entryId);
    if (!entry) { toast('该模块已不存在，无法固定'); return false; }
    var prof = getProfile();
    if (prof.pinned.indexOf(entryId) >= 0) return true;
    if (prof.pinned.length >= MAX_PINNED) {
      wb.notice = '固定入口已满（最多 ' + MAX_PINNED + ' 个），请先移除或替换一个固定入口。';
      toast('固定入口已满（最多 6 个），请先移除或替换一个');
      wb.version++;
      return false;
    }
    prof.pinned.push(entryId);
    saveProfile(prof);
    wb.notice = '已固定「' + entry.name + '」到工作台';
    wbAnnounce('已固定 ' + entry.name + '，当前 ' + prof.pinned.length + ' 项');
    return true;
  }
  function removePin(entryId) {
    var prof = getProfile();
    var entry = findEntry(entryId);
    prof.pinned = prof.pinned.filter(function (x) { return x !== entryId; });
    saveProfile(prof);
    wb.notice = entry ? ('已取消固定「' + entry.name + '」') : '已移除固定入口';
    wbAnnounce(wb.notice);
  }
  function movePin(entryId, dir) {
    var prof = getProfile();
    var idx = prof.pinned.indexOf(entryId);
    if (idx < 0) return;
    var next = idx + dir;
    if (next < 0 || next >= prof.pinned.length) return;
    var tmp = prof.pinned[idx]; prof.pinned[idx] = prof.pinned[next]; prof.pinned[next] = tmp;
    saveProfile(prof);
  }
  function replacePin(slotIndex, newEntryId) {
    var entry = findEntry(newEntryId);
    if (!entry) { toast('该模块已不存在，无法替换'); return false; }
    var prof = getProfile();
    if (slotIndex < 0 || slotIndex >= prof.pinned.length) return false;
    if (prof.pinned.indexOf(newEntryId) >= 0) {
      wb.pinModalNotice = '这个模块已经在固定入口里了，请选择另一个模块。';
      return false;
    }
    prof.pinned[slotIndex] = newEntryId;
    saveProfile(prof);
    wb.notice = '已替换为「' + entry.name + '」';
    return true;
  }
  function cleanStalePins() {
    var prof = getProfile();
    var before = prof.pinned.length;
    prof.pinned = prof.pinned.filter(function (id) { return !!findEntry(id); });
    if (prof.pinned.length !== before) {
      saveProfile(prof);
      wb.notice = '已清理 ' + (before - prof.pinned.length) + ' 个失效固定入口';
    }
  }
  function resolvePinned(profile, catalog) {
    var map = {};
    catalog.entries.forEach(function (e) { map[e.id] = e; });
    var valid = [];
    var stale = [];
    profile.pinned.forEach(function (id) {
      if (map[id]) valid.push(map[id]); else stale.push(id);
    });
    return { entries: valid, stale: stale };
  }
  function suggestedEntries(catalog, profile) {
    var have = {};
    catalog.entries.forEach(function (e) { have[e.id] = e; });
    var ids = ['builtin:tasks', 'builtin:work'];
    catalog.entries.forEach(function (e) {
      if (e.kind === 'custom' && /饮水|喝水/.test(e.name) && ids.indexOf(e.id) < 0) ids.push(e.id);
    });
    ['builtin:sleep', 'ext:goals'].forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });
    var out = [];
    ids.forEach(function (id) {
      if (have[id] && profile.pinned.indexOf(id) < 0) out.push(have[id]);
    });
    return out.slice(0, 4);
  }

  /* ---------------- 场景数据与模板 ---------------- */
  function getScene(prof, id) {
    if (!prof || !Array.isArray(prof.scenes)) return null;
    for (var i = 0; i < prof.scenes.length; i++) if (prof.scenes[i].id === id) return prof.scenes[i];
    return null;
  }
  function ensureActiveScene(profile) {
    if (profile.activeSceneId === 'all') return 'all';
    if (getScene(profile, profile.activeSceneId)) return profile.activeSceneId;
    profile.activeSceneId = 'all';
    var all = readAllConfig();
    var id = currentIdentity();
    if (!all.profiles[id]) all.profiles[id] = defaultProfile();
    var stored = normalizeProfile(all.profiles[id]);
    stored.activeSceneId = 'all';
    all.profiles[id] = stored;
    try { localStorage.setItem(WB_KEY, JSON.stringify(all)); } catch (_) {}
    return 'all';
  }
  function findAccountingEntry(catalog) {
    var custom = catalog.entries.filter(function (e) { return e.kind === 'custom'; });
    var list = custom.concat(catalog.entries.filter(function (e) { return e.kind === 'builtin'; }));
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      var text = e.name + ' ' + (e.aliases || []).join(' ');
      if (/记账|消费|支出|财务|账本|花销/.test(text)) return e;
    }
    return null;
  }
  function buildTemplateEntries(templateId, catalog) {
    var has = {};
    catalog.entries.forEach(function (e) { has[e.id] = true; });
    function push(list, id) { if (has[id] && list.indexOf(id) < 0) list.push(id); }
    var ids = [];
    if (templateId === 'sleep') {
      // 记一笔（复用记账入口或让用户选择自己的模块）、晚间回顾、看明天安排
      ['ext:record', 'ext:evening_review', 'ext:tomorrow'].forEach(function (id) { if (has[id]) ids.push(id); });
      return ids;
    }
    if (templateId === 'workday') {
      ['builtin:tasks', 'ext:events', 'ext:focus', 'ext:tomorrow'].forEach(function (id) { push(ids, id); });
      return ids;
    }
    if (templateId === 'weekend') {
      ['ext:report', 'ext:simulator', 'ext:record', 'ext:quick_capture'].forEach(function (id) { push(ids, id); });
      return ids;
    }
    if (templateId === 'study') {
      ['builtin:work', 'builtin:memo', 'ext:goals'].forEach(function (id) { push(ids, id); });
      catalog.entries.forEach(function (e) {
        if (ids.length >= 4) return;
        if (e.kind === 'custom' && /学习|阅读|复习|论文|考试|单词|课程|技术/.test(e.name + ' ' + (e.aliases || []).join(' '))) push(ids, e.id);
      });
      return ids;
    }
    if (templateId === 'sport') {
      ['builtin:fitness', 'builtin:sports'].forEach(function (id) { push(ids, id); });
      catalog.entries.forEach(function (e) {
        if (ids.length >= 4) return;
        if (e.kind === 'custom' && /饮水|喝水|拉伸|放松|运动|健身/.test(e.name + ' ' + (e.aliases || []).join(' '))) push(ids, e.id);
      });
      return ids;
    }
    return [];
  }
  function resolveSceneEntries(scene, catalog) {
    var map = {};
    catalog.entries.forEach(function (e) { map[e.id] = e; });
    var entries = [];
    var stale = [];
    ((scene && scene.entries) || []).forEach(function (id) {
      if (id === 'pick:record') {
        entries.push({ id: 'ext:record', entry: map['ext:record'] || null });
        return;
      }
      if (map[id]) entries.push({ id: id, entry: map[id] });
      else stale.push(id);
    });
    return { entries: entries.filter(function (x) { return !!x.entry; }), stale: stale };
  }
  function sceneEntryById(id, catalog) {
    var map = {};
    catalog.entries.forEach(function (e) { map[e.id] = e; });
    return map[id] || null;
  }

  /* ---------------- 打开真实模块 ---------------- */
  function wbTriggerModal(attr) {
    try {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-open-modal', attr);
      b.style.position = 'fixed';
      b.style.left = '-9999px';
      b.style.top = '-9999px';
      b.setAttribute('aria-hidden', 'true');
      b.tabIndex = -1;
      document.body.appendChild(b);
      b.click();
      b.remove();
      return true;
    } catch (_) { return false; }
  }
  function anyOverlayOpen() {
    var mb = document.getElementById('modal-backdrop');
    if (mb && !mb.classList.contains('hidden')) return true;
    var ids = ['wr-goals-mask', 'wr-report-mask', 'wr-timeline-mask', 'wr-evening-mask', 'wr-tomorrow-mask', 'wr-pick-mask', 'wb-scene-modal', 'wb-template-preview',
      'wr-schedule-mask', 'wr-sim-mask', 'wr-hub-mask', 'wr-loop-mask', 'wr-morning-mask', 'wr-notify-mask', 'wr-memory-mask', 'wr-sync-mask'];
    for (var i = 0; i < ids.length; i++) if (document.getElementById(ids[i])) return true;
    return false;
  }
  function entryFocusSelector(entryId, source) {
    var safeId = (window.CSS && CSS.escape) ? CSS.escape(entryId) : entryId;
    if (source === 'scene') return '#wb-main-area [data-wb-scene-entry="' + safeId + '"]';
    if (source === 'pinned') return '#wb-main-area .wb-entry-tile[data-wb-open="' + safeId + '"]';
    if (source === 'hint') return '#wb-main-area [data-wb-hint-resume]';
    if (source === 'reco') return '#wb-main-area [data-wb-reco-open]';
    return '#wb-main-area [data-wb-open="' + safeId + '"]';
  }
  function restoreReturn(entryId, y, source) {
    try {
      var modView = document.getElementById('view-modules');
      if (modView && !modView.classList.contains('active')) {
        var dock = document.querySelector('.dock-item[data-tab="modules"]');
        if (dock) dock.click();
      }
    } catch (_) {}
    setTimeout(function () {
      try { window.scrollTo(0, typeof y === 'number' ? y : 0); } catch (_) {}
      var target = null;
      try { target = document.querySelector(entryFocusSelector(entryId, source)); } catch (_) { target = null; }
      if (target && target.focus) { try { target.focus({ preventScroll: true }); } catch (_) { try { target.focus(); } catch (_) {} } }
      else {
        var root = document.getElementById('wb-root');
        if (root && root.querySelector) {
          var first = root.querySelector('#wb-main-area button, #wb-root button, #wb-root input');
          if (first && first.focus) { try { first.focus({ preventScroll: true }); } catch (_) {} }
        }
      }
    }, 40);
  }
  function trackOverlayClose(entryId, y, source) {
    if (wb.overlayTimer) { clearInterval(wb.overlayTimer); wb.overlayTimer = null; }
    var opened = false;
    var ticks = 0;
    wb.overlayTimer = setInterval(function () {
      ticks++;
      if (anyOverlayOpen()) { opened = true; return; }
      if (opened || ticks >= 18) {
        clearInterval(wb.overlayTimer);
        wb.overlayTimer = null;
        if (opened) {
          try { wbSyncView(true); } catch (_) {}
          restoreReturn(entryId, y, source);
        }
      } else if (ticks > 60) { clearInterval(wb.overlayTimer); wb.overlayTimer = null; }
    }, 200);
  }
  function closeRecordPicker() {
    var m = document.getElementById('wr-pick-mask');
    if (m) m.remove();
    wb.pickState = null;
  }
  function openRecordPicker(triggerId, y, source) {
    closeRecordPicker();
    var catalog = buildCatalog();
    var prof = getProfile();
    var custom = catalog.entries.filter(function (e) { return e.kind === 'custom'; });
    var builtin = catalog.entries.filter(function (e) { return e.kind === 'builtin'; });
    var list = custom.concat(builtin);
    wb.pickState = { triggerId: triggerId, y: y, source: source };
    var mask = document.createElement('div');
    mask.id = 'wr-pick-mask';
    mask.className = 'wr-auth-mask wb-mask';
    mask.innerHTML = '<div class="wr-auth-card glass-card wb-modal" role="dialog" aria-modal="true" aria-label="选择记一笔要打开的模块">' +
      '<div class="wb-modal-content">' +
        '<div class="wr-auth-head"><div><div class="wr-auth-title">💰 记一笔 · 选择要打开的模块</div><div class="wr-auth-sub">没有找到现成的记账模块；选一个你自己的模块来记这一笔，之后会记住这个选择</div></div><button type="button" class="wb-modal-close" id="wr-pick-close" aria-label="关闭">×</button></div>' +
        '<div class="wb-pin-add-list">' +
          (list.length ? list.map(function (e) {
            return '<button type="button" class="wb-pin-option" data-wr-pick-option="' + esc(e.id) + '"><span>' + esc(e.icon + ' ' + e.name) + '</span><span class="wb-result-meta">' + esc(e.source + ' · ' + e.category) + '</span></button>';
          }).join('') : '<div class="wb-group-empty">还没有可用模块，可以先在「管理」或全部模块的官方模板中添加。</div>') +
        '</div>' +
        '<div class="wr-report-actions"><button type="button" class="glass-btn wb-small-btn" id="wr-pick-cancel">取消</button></div>' +
      '</div></div>';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) { closeRecordPicker(); restoreReturn(triggerId, y, source); } });
  }
  function openRecordFlow(triggerId, y, source) {
    var catalog = buildCatalog();
    var prof = getProfile();
    var chosen = null;
    var savedId = prof.settings.recordEntryId;
    if (savedId) {
      chosen = catalog.entries.filter(function (e) { return e.id === savedId && (e.kind === 'custom' || e.kind === 'builtin'); })[0] || null;
    }
    if (!chosen) chosen = findAccountingEntry(catalog);
    if (chosen && chosen.modalAttr) {
      if (savedId !== chosen.id) {
        // 首次自动识别到记账入口时记下来，方便下次直达（仅本机偏好）
        prof.settings.recordEntryId = chosen.id;
        saveProfile(prof);
      }
      var ok = wbTriggerModal(chosen.modalAttr);
      if (!ok) { toast('打开失败，请重试'); return false; }
      trackOverlayClose(triggerId, y, source);
      return true;
    }
    openRecordPicker(triggerId, y, source);
    return true;
  }
  function openEntry(entryId, source) {
    var entry = findEntry(entryId);
    if (!entry) {
      wb.notice = '这个入口对应的模块已不存在，已跳过。';
      toast('该模块已不存在');
      wb.version++;
      wbSyncView(true);
      return false;
    }
    var y = window.scrollY || 0;
    if (entry.kind === 'ext') {
      if (entry.bridgeKey === 'openRecord') { var rOk = openRecordFlow(entryId, y, source); if (rOk) recordRecent(entryId); return rOk; }
      var b = bridge();
      var fn = b[entry.bridgeKey];
      if (typeof fn !== 'function') { toast('该工具暂不可用'); return false; }
      try { fn(); } catch (_) { toast('打开失败，请重试'); return false; }
      recordRecent(entryId);
      if (entry.bridgeKey === 'openQuickCapture') return true;
      trackOverlayClose(entryId, y, source);
      return true;
    }
    var ok = wbTriggerModal(entry.modalAttr);
    if (!ok) { toast('打开失败，请重试'); return false; }
    recordRecent(entryId);
    trackOverlayClose(entryId, y, source);
    return true;
  }

  /* ---------------- 渲染：工作台 ---------------- */
  function entryTileHtml(e, extraAttrs, tileClass) {
    return '<button type="button" class="' + (tileClass || 'wb-entry-tile') + '" data-wb-open="' + esc(e.id) + '"' + (extraAttrs || '') + ' title="' + esc(e.name + ' · ' + e.source + ' · ' + e.category) + '" aria-label="' + esc(e.name + '，' + e.source + '，' + e.category) + '">' +
      '<span class="wb-entry-icon" aria-hidden="true">' + esc(e.icon) + '</span>' +
      '<span class="wb-entry-body"><span class="wb-entry-name">' + esc(e.name) + '</span>' +
      '<span class="wb-entry-src">' + esc(e.source + ' · ' + e.category) + '</span></span>' +
      (e.statusNote ? '<span class="wb-entry-status">' + esc(e.statusNote) + '</span>' : '') +
    '</button>';
  }
  function recordRecent(entryId) {
    if (!entryId) return;
    var prof = getProfile();
    prof.recent = prof.recent.filter(function (r) { return r.id !== entryId; });
    prof.recent.unshift({ id: entryId, at: Date.now() });
    prof.recent = prof.recent.slice(0, MAX_RECENT);
    saveProfile(prof);
  }
  function resolveRecent(profile, catalog) {
    var map = {};
    catalog.entries.forEach(function (e) { map[e.id] = e; });
    var out = [];
    (profile.recent || []).forEach(function (r) {
      if (r && map[r.id]) out.push(map[r.id]);
    });
    return out.slice(0, MAX_RECENT);
  }
  function recentSectionHtml(profile, catalog) {
    var list = resolveRecent(profile, catalog);
    if (!list.length) return '';
    return '<section class="wb-section wb-recent-section" id="wb-recent-section" aria-labelledby="wb-recent-title">' +
      '<div class="wb-section-head"><h2 id="wb-recent-title" class="wb-section-title">最近使用 <span class="wb-count">' + list.length + '</span></h2>' +
      '<button type="button" class="glass-btn wb-small-btn" data-wb-action="clear-recent" aria-label="清空最近使用">清空最近使用</button></div>' +
      '<div class="wb-pinned-grid wb-recent-grid">' + list.map(function (e) { return entryTileHtml(e, ' data-wb-recent="1"', 'wb-recent-tile'); }).join('') + '</div>' +
    '</section>';
  }
  function pinnedSectionHtml(profile, catalog) {
    var res = resolvePinned(profile, catalog);
    var html = '<section class="wb-section" aria-labelledby="wb-pinned-title">' +
      '<div class="wb-section-head"><h2 id="wb-pinned-title" class="wb-section-title">固定入口 <span class="wb-count">' + res.entries.length + '/' + MAX_PINNED + '</span></h2>' +
      '<button type="button" class="glass-btn wb-small-btn" id="wb-pin-open" data-wb-action="open-pin">管理固定入口</button></div>';
    if (res.stale.length) {
      html += '<div class="wb-inline-note">有 ' + res.stale.length + ' 个固定入口对应的模块已不存在，已安全跳过。<button type="button" class="wb-link-btn" data-wb-action="clean-stale">清理失效项</button></div>';
    }
    if (res.entries.length) {
      html += '<div class="wb-pinned-grid">' + res.entries.map(function (e) { return entryTileHtml(e, ' data-wb-pinned="1"'); }).join('') + '</div>';
    } else {
      var sugs = suggestedEntries(catalog, profile);
      html += '<div class="wb-empty wb-pinned-empty">' +
        '<div class="wb-empty-title">工作台还没有固定入口</div>' +
        '<div class="wb-empty-desc">把常用工具固定到这里，打开模块页就能一键直达；最多可固定 ' + MAX_PINNED + ' 个。</div>' +
        '<div class="wb-empty-actions"><button type="button" class="glass-btn accent wb-small-btn" id="wb-pin-empty-add" data-wb-action="open-pin">添加常用模块</button>' +
        '<button type="button" class="glass-btn wb-small-btn" data-wb-action="catalog">查看全部模块</button></div>' +
        (sugs.length ? '<div class="wb-suggest-row"><span class="wb-suggest-label">可以先固定：</span>' + sugs.map(function (e) {
          return '<button type="button" class="mini-chip-btn wb-suggest-chip" data-wb-pin="' + esc(e.id) + '">＋ ' + esc(e.icon + ' ' + e.name) + '</button>';
        }).join('') + '</div>' : '') +
      '</div>';
    }
    html += '</section>';
    return html;
  }
  /* ---------------- 上下文提示：可恢复草稿 / 本地推荐 / 小黑反馈 ---------------- */
  var EVENING_DRAFT_KEY = 'wisdom_evening_draft_v1';
  var QC_DRAFT_KEY = 'wisdom_qc_input_draft_v1';
  var EVENING_DRAFT_TTL = 7 * 24 * 60 * 60 * 1000;
  var WB_RECO_RULES = [
    { key: 'reading', label: '阅读/学习目标', goal: /阅读|读书|看书|学习|考试|复习|单词|日语|英语|课程|论文/, entry: /阅读|读书|学习|复习|考试|单词|论文|技术学习/, templates: ['reading', 'exam_review', 'paper_reading', 'tech_learning'] },
    { key: 'exercise', label: '运动/健康目标', goal: /减脂|减肥|健身|运动|跑步|锻炼|体态|瑜伽|训练|早睡|睡眠/, entry: /健身|运动|跑步|锻炼|睡眠|拉伸|久坐/, templates: ['desk_health'] },
    { key: 'finance', label: '记账/存钱目标', goal: /存钱|记账|理财|消费|预算|省钱|支出/, entry: /记账|消费|财务|支出|预算|存钱/, templates: ['finance'] },
    { key: 'photo', label: '摄影目标', goal: /摄影|拍照|照片|旅行/, entry: /摄影|拍照|照片/, templates: ['photo'] },
    { key: 'tidy', label: '整理目标', goal: /整理|收纳|打扫|家务|断舍离/, entry: /整理|收纳|打扫/, templates: ['tidy'] },
    { key: 'mood', label: '复盘/心情目标', goal: /心情|情绪|日记|复盘|放松/, entry: /时间轴|回顾与报告|晚间回顾/, templates: [] }
  ];
  function wbDraftCandidates(profile, catalog) {
    var out = [];
    var hasEvening = !!findEntry('ext:evening_review');
    var hasQuick = !!findEntry('ext:quick_capture');
    if (hasEvening) {
      try {
        var raw = JSON.parse(localStorage.getItem(EVENING_DRAFT_KEY) || 'null');
        if (raw && typeof raw === 'object') {
          var text = String(raw.text || '').trim();
          var ts = Date.parse(raw.updatedAt || '');
          var valid = !!text && (!Number.isFinite(ts) || Date.now() - ts <= EVENING_DRAFT_TTL);
          if (valid) {
            out.push({
              kind: 'evening', entryId: 'ext:evening_review',
              sig: 'evening:' + (raw.updatedAt || hashStr(text)),
              label: '继续晚间回顾草稿（本机已保存）'
            });
          }
        }
      } catch (_) {}
    }
    if (hasQuick) {
      try {
        var qtext = String(localStorage.getItem(QC_DRAFT_KEY) || '').trim();
        if (qtext) {
          out.push({
            kind: 'quick', entryId: 'ext:quick_capture',
            sig: 'quick:' + hashStr(qtext),
            label: '继续上次的一句话记录草稿（本机已保存）'
          });
        }
      } catch (_) {}
    }
    return out;
  }
  function wbDraftInfo(profile, catalog) {
    var list = wbDraftCandidates(profile, catalog);
    for (var i = 0; i < list.length; i++) {
      if (profile.settings.hiddenHints.indexOf(list[i].sig) >= 0) continue;
      return list[i];
    }
    return null;
  }
  function wbSavedGoals() {
    try {
      var p = JSON.parse(localStorage.getItem('wisdom_profile_v1') || '{}') || {};
      if (!Array.isArray(p.goals)) return [];
      return p.goals.map(function (x) { return String(x == null ? '' : x).trim(); }).filter(Boolean).slice(0, 8);
    } catch (_) { return []; }
  }
  function wbBuildRecommendation(profile, catalog) {
    if (!profile.settings.recommendations) return null;
    var goals = wbSavedGoals();
    if (!goals.length) return null;
    var pinned = {};
    profile.pinned.forEach(function (id) { pinned[id] = true; });
    var activeScene = profile.activeSceneId !== 'all' ? getScene(profile, profile.activeSceneId) : null;
    var inScene = {};
    if (activeScene && Array.isArray(activeScene.entries)) {
      activeScene.entries.forEach(function (id) { inScene[id] = true; inScene[id === 'pick:record' ? 'ext:record' : id] = true; });
    }
    var dismissed = profile.settings.dismissedRecs || [];
    for (var gi = 0; gi < goals.length; gi++) {
      var goal = goals[gi];
      for (var ri = 0; ri < WB_RECO_RULES.length; ri++) {
        var rule = WB_RECO_RULES[ri];
        if (!rule.goal.test(goal)) continue;
        var custom = catalog.entries.filter(function (e) { return e.kind === 'custom'; });
        var others = catalog.entries.filter(function (e) { return e.kind !== 'custom' && e.kind !== 'template'; });
        var cands = custom.concat(others).filter(function (e) {
          var txt = e.name + ' ' + (e.aliases || []).join(' ');
          return rule.entry.test(txt);
        });
        for (var ci = 0; ci < cands.length; ci++) {
          var e = cands[ci];
          var key = 'goal:' + rule.key + ':' + e.id;
          if (dismissed.indexOf(key) >= 0) continue;
          if (pinned[e.id] || inScene[e.id]) continue;
          return {
            key: key, kind: 'entry', entry: e,
            reason: '你设置了' + rule.label + '「' + goal.slice(0, 24) + '」',
            why: '根据你明确保存在画像里的目标「' + goal + '」，在本地匹配到「' + e.name + '」。没有读取记忆正文、聊天内容或今日记录，也不会自动创建模块。'
          };
        }
        if (cands.length) continue; // 已安装同类模块时只用真实模块，不再退回不相关的模板
        if (rule.templates && rule.templates.length) {
          // 每个规则只给一个最贴切的模板；忽略后不再反复换一个模板推荐
          var tpl = null;
          var tref = '';
          for (var ti = 0; ti < rule.templates.length; ti++) {
            var foundTpl = catalog.templates.filter(function (t) { return t.ref === rule.templates[ti]; })[0];
            if (foundTpl) { tpl = foundTpl; tref = rule.templates[ti]; break; }
          }
          if (tpl) {
            var tkey = 'goal:' + rule.key + ':template:' + tref;
            if (dismissed.indexOf(tkey) < 0) {
              return {
                key: tkey, kind: 'template', template: tpl,
                reason: '你设置了' + rule.label + '「' + goal.slice(0, 24) + '」',
                why: '根据你明确保存在画像里的目标「' + goal + '」，本地没有找到已安装的对应模块，推荐官方模板「' + tpl.name + '」；添加前会先预览并由你确认，不会自动启用。没有读取记忆正文、聊天内容或今日记录，也不会自动创建模块。'
              };
            }
          }
        }
      }
    }
    return null;
  }
  function wbXhSvg() {
    return '<svg class="wb-xh-svg" viewBox="0 0 80 84" aria-hidden="true" focusable="false"><ellipse cx="40" cy="48" rx="25" ry="23" fill="#1b1b22"/><path d="M16 34 L21 10 L39 25 Z" fill="#1b1b22"/><path d="M64 34 L59 10 L41 25 Z" fill="#1b1b22"/><path d="M22 29 L25 17 L34 25 Z" fill="#6ee7b7"/><path d="M58 29 L55 17 L46 25 Z" fill="#6ee7b7"/><circle cx="30" cy="46" r="6" fill="#ffffff"/><circle cx="50" cy="46" r="6" fill="#ffffff"/><circle cx="30" cy="46" r="3.2" fill="#1e293b"/><circle cx="50" cy="46" r="3.2" fill="#1e293b"/><ellipse cx="40" cy="56" rx="3.2" ry="2.2" fill="#6ee7b7"/><path d="M40 25 q4 -11 11 -13 q-1 9 -8 13" fill="#34d399"/></svg>';
  }
  function wbXhFeedbackHtml(profile) {
    if (!wb.xhFeedback) return '';
    if (profile.settings.concise) return '';
    var hidden = false;
    try { hidden = document.body.classList.contains('wr-pet-hidden') || localStorage.getItem('wisdom_pet_hidden_v1') === '1'; } catch (_) {}
    if (hidden) return '';
    return '<div class="wb-xh-feedback' + (wb.xhFeedback.animate ? ' wb-xh-anim' : '') + '" role="status" aria-live="polite" data-wb-xh-feedback="1">' +
      '<span class="wb-xh-face" aria-hidden="true">' + wbXhSvg() + '</span><span class="wb-xh-text">' + esc(wb.xhFeedback.text) + '</span></div>';
  }
  function wbTriggerXiaoheiFeedback(text) {
    try {
      var prof = getProfile();
      if (prof.settings.concise) return;
      var hidden = false;
      try { hidden = document.body.classList.contains('wr-pet-hidden') || localStorage.getItem('wisdom_pet_hidden_v1') === '1'; } catch (_) {}
      if (hidden) return;
      var reduce = false;
      try {
        reduce = document.body.classList.contains('wr-reduce-motion') || document.body.classList.contains('wr-low-power') ||
          (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      } catch (_) {}
      wb.xhFeedback = { text: String(text || '完成得不错'), animate: !reduce, ts: Date.now() };
      wb.version++;
      wbSyncView(true);
      if (wb.xhFeedbackTimer) clearTimeout(wb.xhFeedbackTimer);
      wb.xhFeedbackTimer = setTimeout(function () {
        if (wb.xhFeedback) { wb.xhFeedback = null; wb.version++; try { wbSyncView(); } catch (_) {} }
      }, 4200);
    } catch (_) {}
  }
  function wbContextHtml(profile, catalog) {
    if (profile.settings.concise) return '';
    var html = '';
    var draft = wbDraftInfo(profile, catalog);
    if (draft) {
      html += '<div class="wb-context-row wb-context-draft" data-wb-context="draft" data-wb-context-kind="' + esc(draft.kind) + '">' +
        '<div class="wb-context-main"><span class="wb-context-icon" aria-hidden="true">📝</span><span class="wb-context-text">' + esc(draft.label) + '</span></div>' +
        '<div class="wb-context-actions">' +
          '<button type="button" class="glass-btn accent wb-small-btn" data-wb-hint-resume="' + esc(draft.kind) + '" data-wb-entry-id="' + esc(draft.entryId) + '">继续</button>' +
          '<button type="button" class="glass-btn wb-small-btn" data-wb-hint-hide="' + esc(draft.sig) + '">隐藏这条</button>' +
        '</div>' +
      '</div>';
    } else {
      var rec = wbBuildRecommendation(profile, catalog);
      if (rec) {
        var recName = rec.kind === 'template' ? ('模板「' + rec.template.name + '」') : ('「' + rec.entry.name + '」');
        html += '<div class="wb-context-row wb-context-reco" data-wb-context="reco" data-wb-reco-key="' + esc(rec.key) + '">' +
          '<div class="wb-context-main"><span class="wb-context-icon" aria-hidden="true">✨</span>' +
            '<div class="wb-context-text"><strong>相关工具推荐：</strong>' + esc(recName) + '<span class="wb-context-reason"> · ' + esc(rec.reason) + '</span></div></div>' +
          '<div class="wb-context-actions">' +
            '<button type="button" class="glass-btn accent wb-small-btn" data-wb-reco-open="' + esc(rec.key) + '">' + (rec.kind === 'template' ? '预览模板' : '打开工具') + '</button>' +
            '<button type="button" class="glass-btn wb-small-btn" data-wb-reco-why="' + esc(rec.key) + '" aria-expanded="' + (wb.recoWhyOpen ? 'true' : 'false') + '">为什么推荐</button>' +
            '<button type="button" class="glass-btn wb-small-btn" data-wb-reco-dismiss="' + esc(rec.key) + '">不感兴趣</button>' +
            '<button type="button" class="glass-btn wb-small-btn" data-wb-reco-off="1">关闭推荐</button>' +
          '</div>' +
          (wb.recoWhyOpen ? '<div class="wb-reco-why-detail" role="note">' + esc(rec.why) + '</div>' : '') +
        '</div>';
      }
    }
    html += wbXhFeedbackHtml(profile);
    return html;
  }
  function closeTemplatePreview() {
    var pm = document.getElementById('wb-template-preview');
    if (pm) pm.remove();
    var back = (wb.tplPreviewTrigger && wb.tplPreviewTrigger.isConnected) ? wb.tplPreviewTrigger : document.querySelector('#wb-main-area [data-wb-reco-open]');
    if (back) { try { back.focus({ preventScroll: true }); } catch (_) {} }
  }
  function openTemplatePreview(tpl, source) {
    var old = document.getElementById('wb-template-preview');
    if (old) old.remove();
    wb.tplPreviewTrigger = document.activeElement || null;
    var mask = document.createElement('div');
    mask.id = 'wb-template-preview';
    mask.className = 'wr-auth-mask wb-mask';
    mask.innerHTML = '<div class="wr-auth-card glass-card wb-modal" role="dialog" aria-modal="true" aria-label="模板预览">' +
      '<div class="wb-modal-content">' +
        '<div class="wr-auth-head"><div><div class="wr-auth-title">✨ 模板预览</div><div class="wr-auth-sub">先看看内容，再由你决定是否添加</div></div><button type="button" class="wb-modal-close" id="wb-tpl-preview-x" aria-label="关闭">×</button></div>' +
        '<div class="wb-tpl-preview-card"><span class="wb-entry-icon" aria-hidden="true">' + esc(tpl.icon) + '</span><div><div class="wb-result-name">' + esc(tpl.name) + '</div><div class="wb-result-meta">' + esc(tpl.source + ' · ' + tpl.category) + '</div></div></div>' +
        '<div class="wb-inline-note">' + esc(tpl.desc || '官方模板') + '</div>' +
        '<div class="wb-inline-note">添加后会成为你的自定义模块，并出现在工作台全部模块与今天页；可在「管理」中停用或隐藏。添加前不会创建任何数据。</div>' +
        '<div class="wr-report-actions"><button type="button" class="glass-btn accent wb-small-btn" id="wb-tpl-preview-add" data-wb-tpl-preview-add="' + esc(tpl.ref) + '">添加这个模板</button>' +
        '<button type="button" class="glass-btn wb-small-btn" id="wb-tpl-preview-cancel">先不添加</button></div>' +
      '</div></div>';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closeTemplatePreview(); });
    var addBtn = mask.querySelector('#wb-tpl-preview-add');
    if (addBtn) setTimeout(function () { try { addBtn.focus(); } catch (_) {} }, 30);
  }
  function wbSettingsHtml() {
    var prof = getProfile();
    return '<div class="wr-auth-head"><div><div class="wr-auth-title">⚙️ 工作台设置</div><div class="wr-auth-sub">所有偏好只保存在当前账号/游客的本机配置中</div></div><button type="button" class="wb-modal-close" id="wb-settings-x" aria-label="关闭">×</button></div>' +
      '<label class="wb-setting-check"><input type="checkbox" id="wb-set-concise"' + (prof.settings.concise ? ' checked' : '') + '> <span><strong>简洁模式</strong><span class="wb-setting-desc">收起小黑、上下文提示与装饰动效；搜索、固定入口和场景保持相同顺序与用法。关闭后会恢复你原来的小黑与推荐偏好，不会改写它们。</span></span></label>' +
      '<label class="wb-setting-check"><input type="checkbox" id="wb-set-reco"' + (prof.settings.recommendations ? ' checked' : '') + '> <span><strong>开启本地相关工具推荐</strong><span class="wb-setting-desc">默认关闭。只根据你明确保存在画像里的目标与当前场景，在本地匹配已有模块或官方模板；不调用模型、不读取记忆正文或聊天内容，也不会自动创建模块。可随时点「不感兴趣」或关闭。</span></span></label>' +
      '<div class="wr-report-actions"><button type="button" class="glass-btn accent wb-small-btn" id="wb-settings-close">关闭</button></div>';
  }
  function closeWorkbenchSettings() {
    var sm = document.getElementById('wb-settings-modal');
    if (sm) sm.remove();
    var sbtn = document.getElementById('wb-settings-btn');
    if (sbtn) { try { sbtn.focus({ preventScroll: true }); } catch (_) {} }
  }
  function openWorkbenchSettings() {
    var old = document.getElementById('wb-settings-modal');
    if (old) old.remove();
    wb.settingsTrigger = document.activeElement || null;
    var mask = document.createElement('div');
    mask.id = 'wb-settings-modal';
    mask.className = 'wr-auth-mask wb-mask';
    mask.innerHTML = '<div class="wr-auth-card glass-card wb-modal" role="dialog" aria-modal="true" aria-label="工作台设置"><div class="wb-modal-content">' + wbSettingsHtml() + '</div></div>';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closeWorkbenchSettings(); });
    setTimeout(function () { var f = mask.querySelector('#wb-settings-x'); if (f) { try { f.focus(); } catch (_) {} } }, 30);
  }

  function wbNoticeHtml() {
    return wb.notice ? '<div class="wb-status-note" role="status" aria-live="polite">' + esc(wb.notice) + '</div>' : '';
  }
  function layoutIsSimple() {
    try {
      return document.documentElement.getAttribute('data-layout') === 'simple' || (document.body && document.body.getAttribute('data-layout') === 'simple');
    } catch (_) { return false; }
  }
  function simpleRowHtml(e) {
    return '<button type="button" class="wb-simple-row" data-wb-open="' + esc(e.id) + '" aria-label="打开 ' + esc(e.name) + '">' +
      '<span class="wb-simple-row-icon" aria-hidden="true">' + esc(e.icon) + '</span>' +
      '<span class="wb-simple-row-body"><span class="wb-simple-row-name">' + esc(e.name) + '</span>' +
        '<span class="wb-simple-row-meta">' + esc(e.source + ' · ' + e.category + (e.statusNote ? ' · ' + e.statusNote : '')) + '</span></span>' +
      '<span class="wb-simple-row-arrow" aria-hidden="true">›</span></button>';
  }
  // 简洁排版：搜索在顶部（由外层渲染），下面依次为「常用」「场景入口」「全部模块」；
  // 每行整行打开模块，固定/排序/隐藏放在独立的管理入口。
  function buildSimpleWorkbenchHtml(profile) {
    var catalog = buildCatalog();
    var res = resolvePinned(profile, catalog);
    var pinnedRows = (res.entries || []).map(simpleRowHtml).join('');
    var allRows = catalog.entries.map(simpleRowHtml).join('');
    return wbNoticeHtml() +
      '<div class="wb-simple-shell">' +
        '<section class="wb-simple-section" aria-labelledby="wb-simple-pinned-title">' +
          '<div class="wb-simple-head"><h2 class="wb-simple-title" id="wb-simple-pinned-title">常用 <span class="wb-count">' + (res.entries || []).length + '/' + MAX_PINNED + '</span></h2>' +
            '<button type="button" class="glass-btn wb-small-btn" data-wb-action="open-pin">管理常用</button></div>' +
          (pinnedRows ? '<div class="wb-simple-list">' + pinnedRows + '</div>'
            : '<div class="wb-simple-empty">还没有常用模块。点「管理常用」选择固定入口与顺序；模块本身仍可在「全部模块」直接打开。</div>') +
        '</section>' +
        scenesSectionHtml(profile, catalog) +
        '<section class="wb-simple-section" aria-labelledby="wb-simple-all-title">' +
          '<div class="wb-simple-head"><h2 class="wb-simple-title" id="wb-simple-all-title">全部模块 <span class="wb-count">' + catalog.entries.length + '</span></h2>' +
            '<button type="button" class="glass-btn wb-small-btn" data-wb-simple-manage="1">排序与隐藏</button></div>' +
          '<div class="wb-simple-list">' + allRows + '</div>' +
        '</section>' +
      '</div>';
  }
  function buildWorkbenchMainHtml(profile) {
    if (layoutIsSimple()) return buildSimpleWorkbenchHtml(profile);
    var catalog = buildCatalog();
    return wbNoticeHtml() + pinnedSectionHtml(profile, catalog) + recentSectionHtml(profile, catalog) + scenesSectionHtml(profile, catalog) + wbContextHtml(profile, catalog) +
      '<section class="wb-section wb-catalog-entry-section">' +
        '<button type="button" class="wb-catalog-entry" id="wb-catalog-btn2" data-wb-action="catalog">' +
          '<span class="wb-catalog-entry-text"><strong>全部模块</strong><span>按内置、自定义、职业模块与小智工具查看完整清单</span></span>' +
          '<span class="wb-catalog-entry-arrow">查看全部 ›</span>' +
        '</button>' +
      '</section>';
  }

  function catalogRowHtml(e, profile, opts) {
    opts = opts || {};
    var pinned = profile.pinned.indexOf(e.id) >= 0;
    var pinBtn = opts.hidePin ? '' : '<button type="button" class="glass-btn wb-pin-btn' + (pinned ? ' active' : '') + '" data-wb-pin="' + esc(e.id) + '" aria-pressed="' + (pinned ? 'true' : 'false') + '" aria-label="' + (pinned ? '取消固定 ' : '固定 ') + esc(e.name) + '">' + (pinned ? '已固定' : '固定') + '</button>';
    return '<div class="wb-catalog-row" data-wb-row="' + esc(e.id) + '">' +
      '<button type="button" class="wb-result-open" data-wb-open="' + esc(e.id) + '">' +
        '<span class="wb-entry-icon" aria-hidden="true">' + esc(e.icon) + '</span>' +
        '<span class="wb-result-text"><span class="wb-result-name">' + esc(e.name) + '</span>' +
          '<span class="wb-result-meta">' + esc(e.source + ' · ' + e.category) + (e.statusNote ? ' · ' + esc(e.statusNote) : '') + '</span>' +
          (opts.showAliases && e.aliases && e.aliases.length ? '<span class="wb-result-aliases">别名：' + esc(e.aliases.slice(0, 4).join('、')) + '</span>' : '') +
        '</span>' +
      '</button>' + pinBtn +
    '</div>';
  }
  function templateRowHtml(t) {
    return '<div class="wb-catalog-row wb-template-row" data-wb-template-row="' + esc(t.id) + '">' +
      '<div class="wb-result-open wb-result-static"><span class="wb-entry-icon" aria-hidden="true">' + esc(t.icon) + '</span>' +
        '<span class="wb-result-text"><span class="wb-result-name">' + esc(t.name) + ' <span class="wb-template-tag">添加模板</span></span>' +
        '<span class="wb-result-meta">' + esc(t.source + ' · ' + t.category + (t.desc ? ' · ' + t.desc : '')) + '</span></span></div>' +
      '<button type="button" class="glass-btn wb-pin-btn" data-wb-template-add="' + esc(t.ref) + '" aria-label="添加模板 ' + esc(t.name) + '">添加模板</button>' +
    '</div>';
  }
  function buildCatalogHtml(profile) {
    var catalog = buildCatalog();
    var builtin = catalog.entries.filter(function (e) { return e.kind === 'builtin'; });
    var custom = catalog.entries.filter(function (e) { return e.kind === 'custom' && e.source !== '职业模块'; });
    var occ = catalog.entries.filter(function (e) { return e.kind === 'custom' && e.source === '职业模块'; });
    var ext = catalog.entries.filter(function (e) { return e.kind === 'ext'; });
    function group(title, list, emptyText) {
      if (!list.length) return emptyText ? '<section class="wb-catalog-group"><h3 class="wb-group-title">' + esc(title) + '</h3><div class="wb-group-empty">' + esc(emptyText) + '</div></section>' : '';
      return '<section class="wb-catalog-group"><h3 class="wb-group-title">' + esc(title) + ' <span class="wb-count">' + list.length + '</span></h3>' +
        '<div class="' + catalogListClass(profile) + '">' + list.map(function (e) { return catalogRowHtml(e, profile); }).join('') + '</div></section>';
    }
    var html = wbNoticeHtml() + '<div class="wb-subhead"><button type="button" class="glass-btn wb-small-btn" data-wb-action="back-workbench">← 返回工作台</button>' +
      '<span class="wb-subhead-title">全部模块</span></div>' +
      catalogLayoutBarHtml(profile) +
      '<div class="wb-inline-note">点击任意模块即可打开真实记录或表单；带「今天页已隐藏 / 首页已收起」标记的模块仍会在这里保留。</div>';
    html += group('内置模块', builtin);
    html += group('自定义模块', custom, '还没有自定义模块，可在「管理」或下方官方模板中添加。');
    html += group('职业模块', occ, '还没有职业模块；可在「画像」中添加职业或生成职业模块。');
    html += group('小智工具', ext);
    if (catalog.templates.length) {
      html += '<section class="wb-catalog-group"><h3 class="wb-group-title">可添加模板 <span class="wb-count">' + catalog.templates.length + '</span></h3>' +
        '<div class="wb-inline-note">官方模板不会自动启用；点击「添加模板」并由你确认后才会加入自定义模块。</div>' +
        '<div class="' + catalogListClass(profile) + '">' + catalog.templates.map(templateRowHtml).join('') + '</div></section>';
    }
    return html;
  }
  function buildSearchHtml(profile) {
    var res = searchCatalog(wb.search);
    var html = wbNoticeHtml();
    if (res.entries.length) {
      html += '<section class="wb-search-section" aria-label="搜索结果"><div class="wb-section-head"><h2 class="wb-section-title">搜索结果 <span class="wb-count">' + res.entries.length + '</span></h2>' +
        '<button type="button" class="glass-btn wb-small-btn" data-wb-action="clear-search">清空搜索</button></div>' +
        '<div class="wb-search-list">' + res.entries.map(function (e) { return catalogRowHtml(e, profile, { showAliases: true }); }).join('') + '</div></section>';
    }
    if (res.templates.length) {
      html += '<section class="wb-search-section"><h2 class="wb-section-title">可添加模板 <span class="wb-count">' + res.templates.length + '</span></h2>' +
        '<div class="wb-inline-note">这些是官方模板，添加前会由你确认；不会自动创建模块。</div>' +
        '<div class="wb-search-list">' + res.templates.map(templateRowHtml).join('') + '</div></section>';
    }
    if (!res.entries.length && !res.templates.length) {
      html += '<div class="wb-empty wb-no-result"><div class="wb-empty-title">没有找到匹配的模块</div>' +
        '<div class="wb-empty-desc">可以换一个关键词，或查看全部模块与可添加模板。</div>' +
        '<div class="wb-empty-actions"><button type="button" class="glass-btn accent wb-small-btn" data-wb-action="clear-search">清空搜索</button>' +
        '<button type="button" class="glass-btn wb-small-btn" data-wb-action="catalog-after-clear">查看全部模块</button></div></div>';
    }
    return html;
  }

  /* ---------------- 渲染：场景 ---------------- */
  function sceneTabHtml(scene, active) {
    return '<button type="button" class="wb-scene-tab' + (active ? ' active' : '') + '" data-wb-scene-tab="' + esc(scene.id) + '" aria-pressed="' + (active ? 'true' : 'false') + '" style="--wb-scene-color:' + esc(scene.color || '#7c6bd6') + '">' +
      '<span aria-hidden="true">' + esc(scene.icon || '📌') + '</span><span class="wb-scene-tab-name">' + esc(scene.name) + '</span>' +
      '<span class="wb-scene-check" aria-hidden="true">✓</span></button>';
  }
  function sceneEntryList(scene, catalog, active) {
    var res = resolveSceneEntries(scene, catalog);
    if (!res.entries.length && !res.stale.length) {
      return '<div class="wb-empty wb-scene-empty"><div class="wb-empty-title">这个场景还没有动作</div>' +
        '<div class="wb-empty-desc">添加你常用的一两个动作，例如「记一笔」或「晚间回顾」。</div>' +
        '<div class="wb-empty-actions"><button type="button" class="glass-btn accent wb-small-btn" data-wb-scene-edit="' + esc(scene.id) + '">编辑场景</button>' +
        '<button type="button" class="glass-btn wb-small-btn" data-wb-action="catalog">浏览全部模块</button></div></div>';
    }
    var html = '<div class="wb-scene-detail-head"><div class="wb-scene-detail-title"><span aria-hidden="true">' + esc(scene.icon || '📌') + '</span><span>' + esc(scene.name) + '</span><span class="wb-count">' + res.entries.length + ' 个动作</span></div>' +
      '<div class="wb-scene-detail-actions"><button type="button" class="glass-btn wb-small-btn" data-wb-scene-edit="' + esc(scene.id) + '">编辑场景</button></div></div>';
    html += '<div class="wb-scene-entries">' + res.entries.map(function (x) {
      var e = x.entry;
      return '<button type="button" class="wb-scene-entry" data-wb-open="' + esc(e.id) + '" data-wb-scene-entry="' + esc(e.id) + '" aria-label="' + esc(e.name + '，' + e.source + '，' + e.category) + '">' +
        '<span class="wb-entry-icon" aria-hidden="true">' + esc(e.icon) + '</span>' +
        '<span class="wb-entry-body"><span class="wb-entry-name">' + esc(e.name) + '</span><span class="wb-entry-src">' + esc(e.source + ' · ' + e.category) + '</span></span>' +
        '<span class="wb-scene-entry-arrow" aria-hidden="true">›</span></button>';
    }).join('') + '</div>';
    if (res.stale.length) {
      html += '<div class="wb-inline-note">有 ' + res.stale.length + ' 个动作对应的模块已不存在，已安全跳过；可在「编辑场景」中移除。</div>';
    }
    return html;
  }
  var MAX_INLINE_SCENE_TABS = 4;
  function sceneVisibleSceneIds(profile, activeId) {
    var ids = profile.scenes.map(function (sc) { return sc.id; });
    if (ids.length <= MAX_INLINE_SCENE_TABS + 1) return ids;
    var vis = ids.slice(0, MAX_INLINE_SCENE_TABS);
    if (activeId !== 'all' && vis.indexOf(activeId) < 0) vis[vis.length - 1] = activeId;
    return ids.filter(function (id) { return vis.indexOf(id) >= 0; });
  }
  function sceneMenuHtml(profile, catalog, activeId) {
    return '<div class="wb-scene-menu" id="wb-scene-menu" role="menu" aria-label="全部场景菜单">' +
      '<div class="wb-scene-menu-head"><span>全部场景</span><span class="wb-count">' + profile.scenes.length + ' 个场景</span></div>' +
      profile.scenes.map(function (sc) {
        var res = resolveSceneEntries(sc, catalog);
        var on = activeId === sc.id;
        return '<button type="button" class="wb-scene-menu-item' + (on ? ' active' : '') + '" role="menuitemradio" aria-checked="' + (on ? 'true' : 'false') + '" data-wb-scene-pick="' + esc(sc.id) + '" style="--wb-scene-color:' + esc(sc.color || '#7c6bd6') + '">' +
          '<span class="wb-scene-menu-ico" aria-hidden="true">' + esc(sc.icon || '📌') + '</span>' +
          '<span class="wb-scene-menu-name">' + esc(sc.name) + '</span>' +
          '<span class="wb-count">' + res.entries.length + ' 个动作</span>' +
          '<span class="wb-scene-menu-check" aria-hidden="true">' + (on ? '✓' : '') + '</span></button>';
      }).join('') +
      '<button type="button" class="wb-scene-menu-item wb-scene-menu-all' + (activeId === 'all' ? ' active' : '') + '" role="menuitemradio" aria-checked="' + (activeId === 'all' ? 'true' : 'false') + '" data-wb-scene-pick="all">' +
        '<span class="wb-scene-menu-ico" aria-hidden="true">☰</span><span class="wb-scene-menu-name">查看全部场景卡片</span><span class="wb-scene-menu-check" aria-hidden="true">' + (activeId === 'all' ? '✓' : '') + '</span></button>' +
    '</div>';
  }
  function scenesSectionHtml(profile, catalog) {
    var activeId = profile.activeSceneId === 'all' ? 'all' : (getScene(profile, profile.activeSceneId) ? profile.activeSceneId : 'all');
    var overflow = profile.scenes.length > MAX_INLINE_SCENE_TABS + 1;
    var visibleIds = sceneVisibleSceneIds(profile, activeId);
    var tabs = '<div class="wb-scene-tabs" role="group" aria-label="场景切换">' +
      '<button type="button" class="wb-scene-tab' + (activeId === 'all' ? ' active' : '') + '" data-wb-scene-tab="all" aria-pressed="' + (activeId === 'all' ? 'true' : 'false') + '">' +
        '<span aria-hidden="true">🗂️</span><span class="wb-scene-tab-name">' + (overflow ? '总览' : '全部场景') + '</span><span class="wb-scene-check" aria-hidden="true">✓</span></button>' +
      profile.scenes.filter(function (sc) { return visibleIds.indexOf(sc.id) >= 0; }).map(function (sc) { return sceneTabHtml(sc, activeId === sc.id); }).join('') +
      (overflow ? '<button type="button" class="wb-scene-tab wb-scene-more-btn' + (wb.sceneMenuOpen ? ' active' : '') + '" id="wb-scene-more" data-wb-action="scene-menu" aria-haspopup="menu" aria-expanded="' + (wb.sceneMenuOpen ? 'true' : 'false') + '" aria-controls="wb-scene-menu" aria-label="全部场景菜单：查看并切换全部 ' + profile.scenes.length + ' 个场景"><span aria-hidden="true">▦</span><span class="wb-scene-tab-name">全部场景</span><span aria-hidden="true">⌄</span></button>' : '') +
    '</div>' + (overflow && wb.sceneMenuOpen ? sceneMenuHtml(profile, catalog, activeId) : '');
    var html = '<section class="wb-section wb-scenes-section" aria-labelledby="wb-scenes-title">' +
      '<div class="wb-section-head"><h2 id="wb-scenes-title" class="wb-section-title">场景 <span class="wb-count">' + profile.scenes.length + '</span></h2>' +
      '<button type="button" class="glass-btn wb-small-btn" id="wb-scene-new-btn" data-wb-action="new-scene">＋ 新建场景</button></div>' + tabs;
    if (activeId === 'all') {
      if (!profile.scenes.length) {
        html += '<div class="wb-empty wb-scene-empty"><div class="wb-empty-title">把常一起做的事放成一个场景</div>' +
          '<div class="wb-empty-desc">例如「睡前」：记一笔 → 晚间回顾 → 看明天安排。你可以从模板开始，再改成自己的顺序。</div>' +
          '<div class="wb-empty-actions">' +
            SCENE_TEMPLATES.map(function (t) {
              return '<button type="button" class="mini-chip-btn wb-scene-tpl-chip" data-wb-scene-tpl="' + t.id + '">' + esc(t.icon + ' 使用「' + t.name + '」' + (t.id === 'blank' ? '' : '模板')) + '</button>';
            }).join('') +
          '</div></div>';
      } else {
        html += '<div class="wb-scene-cards">' + profile.scenes.map(function (sc) {
          var res = resolveSceneEntries(sc, catalog);
          var preview = res.entries.slice(0, 4).map(function (x) { return x.entry.icon + ' ' + x.entry.name; }).join(' · ');
          return '<div class="wb-scene-card" data-wb-scene-card="' + esc(sc.id) + '" style="--wb-scene-color:' + esc(sc.color || '#7c6bd6') + '">' +
            '<div class="wb-scene-card-head"><span class="wb-scene-card-icon" aria-hidden="true">' + esc(sc.icon || '📌') + '</span>' +
              '<span class="wb-scene-card-name">' + esc(sc.name) + '</span><span class="wb-count">' + res.entries.length + ' 个动作</span></div>' +
            '<div class="wb-scene-card-preview">' + wrEscText(preview || '还没有动作') + '</div>' +
            '<div class="wb-scene-card-actions">' +
              '<button type="button" class="glass-btn accent wb-small-btn" data-wb-scene-enter="' + esc(sc.id) + '">进入场景</button>' +
              '<button type="button" class="glass-btn wb-small-btn" data-wb-scene-edit="' + esc(sc.id) + '">编辑</button>' +
              '<button type="button" class="glass-btn wb-small-btn wb-danger-text" data-wb-scene-delete="' + esc(sc.id) + '">删除</button>' +
            '</div></div>';
        }).join('') + '</div>';
      }
    } else {
      var scActive = getScene(profile, activeId);
      if (scActive) html += sceneEntryList(scActive, catalog, activeId);
    }
    html += '</section>';
    return html;
  }
  function wrEscText(s) { return String(s == null ? '' : s); }

  /* ---------------- 场景编辑弹窗 ---------------- */
  function sceneEntriesPreview(templateId, catalog) {
    var ids = buildTemplateEntries(templateId, catalog);
    if (!ids.length) return '';
    return ids.map(function (id) {
      var e = findEntry(id);
      return e ? (e.icon + ' ' + e.name) : '';
    }).filter(Boolean).join(' · ');
  }
  function sceneModalFrameHtml(content) {
    return '<div class="wr-auth-card glass-card wb-modal wb-scene-modal" role="dialog" aria-modal="true" aria-label="场景编辑">' +
      '<div class="wb-modal-content">' + content + '</div></div>';
  }
  function sceneEditorHtml() {
    var ed = wb.sceneEditor;
    if (!ed) return '';
    if (ed.step === 'pick') {
      var catalog = buildCatalog();
      return '<div class="wr-auth-head"><div><div class="wr-auth-title">＋ 新建场景</div><div class="wr-auth-sub">从模板开始，或选择空白场景自由添加；模板只预填当前真实可用的入口，保存前都能修改</div></div><button type="button" class="wb-modal-close" data-wb-scene-action="close" aria-label="关闭">×</button></div>' +
        '<div class="wb-scene-template-grid">' + SCENE_TEMPLATES.map(function (t) {
          var prev = sceneEntriesPreview(t.id, catalog);
          return '<button type="button" class="wb-scene-template" data-wb-scene-tpl="' + t.id + '" style="--wb-scene-color:' + t.color + '">' +
            '<span class="wb-scene-template-icon" aria-hidden="true">' + t.icon + '</span>' +
            '<span class="wb-scene-template-body"><strong>' + esc(t.name) + '</strong><span>' + esc(t.desc) + '</span>' +
            (prev ? '<span class="wb-scene-template-preview">' + esc(prev) + '</span>' : '<span class="wb-scene-template-preview">从空白开始</span>') + '</span></button>';
        }).join('') + '</div>' +
        '<div class="wr-report-actions"><button type="button" class="glass-btn wb-small-btn" data-wb-scene-action="close">取消</button></div>';
    }
    var d = ed.draft;
    var catalogE = buildCatalog();
    var errHtml = '<div id="wb-scene-error" class="wb-modal-notice" role="alert"' + (ed.error ? '' : ' hidden') + '>' + esc(ed.error || '') + '</div>';
    var entriesHtml = d.entries.map(function (id, idx) {
      var e = findEntry(id === 'pick:record' ? 'ext:record' : id);
      if (!e) {
        return '<div class="wb-pin-row wb-scene-ed-row" data-wb-scene-ed-row="' + idx + '">' +
          '<span class="wb-pin-row-text"><span class="wb-result-name">已失效的入口</span><span class="wb-result-meta">' + esc(id) + ' · 对应模块已不存在</span></span>' +
          '<span class="wb-pin-row-actions"><button type="button" class="order-btn wb-order-btn" data-wb-scene-move="-1" data-idx="' + idx + '" aria-label="上移">↑</button>' +
          '<button type="button" class="order-btn wb-order-btn" data-wb-scene-move="1" data-idx="' + idx + '" aria-label="下移">↓</button>' +
          '<button type="button" class="glass-btn wb-tiny-btn wb-danger-text" data-wb-scene-remove="' + idx + '">移除</button></span></div>';
      }
      return '<div class="wb-pin-row wb-scene-ed-row" data-wb-scene-ed-row="' + idx + '">' +
        '<span class="wb-entry-icon" aria-hidden="true">' + esc(e.icon) + '</span>' +
        '<span class="wb-pin-row-text"><span class="wb-result-name">' + esc(e.name) + '</span><span class="wb-result-meta">' + esc(e.source + ' · ' + e.category) + '</span></span>' +
        '<span class="wb-pin-row-actions">' +
          '<button type="button" class="order-btn wb-order-btn" data-wb-scene-move="-1" data-idx="' + idx + '"' + (idx === 0 ? ' disabled' : '') + ' aria-label="上移 ' + esc(e.name) + '">↑</button>' +
          '<button type="button" class="order-btn wb-order-btn" data-wb-scene-move="1" data-idx="' + idx + '"' + (idx === d.entries.length - 1 ? ' disabled' : '') + ' aria-label="下移 ' + esc(e.name) + '">↓</button>' +
          '<button type="button" class="glass-btn wb-tiny-btn wb-danger-text" data-wb-scene-remove="' + idx + '" aria-label="移除 ' + esc(e.name) + '">移除</button>' +
        '</span></div>';
    }).join('');
    var used = {};
    d.entries.forEach(function (id) { used[id === 'pick:record' ? 'ext:record' : id] = true; });
    var options = catalogE.entries.filter(function (e) { return !used[e.id]; });
    var addHtml = options.length
      ? '<label class="wb-scene-add-label" for="wb-scene-add-select">添加动作</label>' +
        '<div class="wb-scene-add-row"><select id="wb-scene-add-select" class="wb-scene-add-select" aria-label="选择要添加的模块">' +
          options.map(function (e) { return '<option value="' + esc(e.id) + '">' + esc(e.icon + ' ' + e.name + ' · ' + e.source) + '</option>'; }).join('') +
        '</select><button type="button" class="glass-btn wb-small-btn" data-wb-scene-add="1">＋ 添加</button></div>'
      : '<div class="wb-group-empty">所有可用模块都已在这个场景里了。</div>';
    return '<div class="wr-auth-head"><div><div class="wr-auth-title">' + (ed.editingId ? '编辑场景' : '新建场景') + '</div><div class="wr-auth-sub">保存前可以自由修改；取消会放弃本次未保存的修改</div></div><button type="button" class="wb-modal-close" data-wb-scene-action="close" aria-label="关闭">×</button></div>' +
      errHtml +
      '<div class="wb-scene-form">' +
        '<label class="wb-scene-field-label" for="wb-scene-name">场景名称</label>' +
        '<input id="wb-scene-name" class="wb-scene-name-input" type="text" maxlength="24" autocomplete="off" placeholder="例如：睡前" value="' + esc(d.name) + '" aria-label="场景名称">' +
        '<div class="wb-scene-field-label">图标</div>' +
        '<div class="wb-scene-icon-row" role="group" aria-label="场景图标">' + SCENE_ICONS.map(function (ic) {
          var on = d.icon === ic;
          return '<button type="button" class="wb-scene-icon-btn' + (on ? ' active' : '') + '" data-wb-scene-icon="' + esc(ic) + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="图标 ' + esc(ic) + '">' + esc(ic) + '</button>';
        }).join('') + '</div>' +
        '<div class="wb-scene-field-label">色标</div>' +
        '<div class="wb-scene-color-row" role="group" aria-label="场景色标">' + SCENE_COLORS.map(function (col) {
          var on = d.color === col;
          return '<button type="button" class="wb-scene-color-btn' + (on ? ' active' : '') + '" data-wb-scene-color="' + esc(col) + '" style="--wb-dot:' + esc(col) + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="色标 ' + esc(col) + '">' + (on ? '✓' : '') + '</button>';
        }).join('') + '</div>' +
        '<div class="wb-group-title">场景动作 <span class="wb-count">' + d.entries.length + '</span></div>' +
        '<div class="wb-scene-editor-list">' + (entriesHtml || '<div class="wb-group-empty">还没有动作，请从下方添加一个模块；也可以先保存一个空场景。</div>') + '</div>' +
        addHtml +
      '</div>' +
      '<div class="wr-report-actions wb-scene-modal-actions">' +
        '<button type="button" class="glass-btn accent wb-small-btn" data-wb-scene-save="1">保存场景</button>' +
        '<button type="button" class="glass-btn wb-small-btn" data-wb-scene-action="cancel">取消</button>' +
        (ed.editingId ? '<button type="button" class="glass-btn wb-small-btn wb-danger-text" data-wb-scene-delete-now="' + esc(ed.editingId) + '">删除场景</button>' : '') +
      '</div>';
  }
  function renderSceneModal() {
    var mask = document.getElementById('wb-scene-modal');
    if (!mask) return;
    mask.innerHTML = sceneModalFrameHtml(sceneEditorHtml());
    var firstFocus = mask.querySelector('#wb-scene-name, [data-wb-scene-tpl]');
    if (firstFocus) setTimeout(function () { try { firstFocus.focus(); } catch (_) {} }, 20);
  }
  function openSceneModal() {
    var old = document.getElementById('wb-scene-modal');
    if (old) old.remove();
    wb.sceneTrigger = document.activeElement || null;
    var mask = document.createElement('div');
    mask.id = 'wb-scene-modal';
    mask.className = 'wr-auth-mask wb-mask';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closeSceneModal(); });
    renderSceneModal();
  }
  function closeSceneModal() {
    var old = document.getElementById('wb-scene-modal');
    if (old) old.remove();
    wb.sceneEditor = null;
    var back = (wb.sceneTrigger && wb.sceneTrigger.isConnected) ? wb.sceneTrigger
      : document.querySelector('#wb-main-area [data-wb-action="new-scene"], #wb-main-area [data-wb-scene-edit]');
    if (back) { try { back.focus({ preventScroll: true }); } catch (_) {} }
  }
  function openSceneCreator(templateId) {
    var catalog = buildCatalog();
    if (templateId) {
      var def = SCENE_TEMPLATES.filter(function (t) { return t.id === templateId; })[0];
      if (!def) return;
      wb.sceneEditor = {
        step: 'edit', editingId: null, error: '',
        draft: { name: templateId === 'blank' ? '' : def.name, icon: def.icon, color: def.color, entries: buildTemplateEntries(templateId, catalog) }
      };
    } else {
      wb.sceneEditor = { step: 'pick', editingId: null, error: '', draft: null };
    }
    openSceneModal();
  }
  function openSceneEditor(sceneId) {
    var scene = getScene(getProfile(), sceneId);
    if (!scene) { toast('这个场景已不存在'); return; }
    wb.sceneEditor = {
      step: 'edit', editingId: scene.id, error: '',
      draft: { name: scene.name, icon: scene.icon || '🌙', color: scene.color || '#7c6bd6', entries: (scene.entries || []).slice() }
    };
    openSceneModal();
  }
  function readSceneNameFromModal() {
    var inp = document.getElementById('wb-scene-name');
    if (inp && wb.sceneEditor && wb.sceneEditor.draft) wb.sceneEditor.draft.name = String(inp.value || '');
  }
  function setSceneError(msg) {
    if (!wb.sceneEditor) return;
    wb.sceneEditor.error = msg || '';
    var el = document.getElementById('wb-scene-error');
    if (el) {
      el.textContent = wb.sceneEditor.error;
      el.hidden = !wb.sceneEditor.error;
    }
  }
  function switchScene(sceneId, focusAfter) {
    var prof = getProfile();
    if (sceneId !== 'all' && !getScene(prof, sceneId)) sceneId = 'all';
    prof.activeSceneId = sceneId;
    saveProfile(prof);
    wb.notice = '';
    wb.sceneMenuOpen = false;
    wb.version++;
    var root = document.getElementById('wb-root');
    var focused = false;
    if (root && root.querySelector('.wb-shell')) {
      // 只更新 #wb-main-area 内容区：头部、搜索框与固定入口顺序都不重建
      updateMainArea(root);
      if (focusAfter) {
        var tab = document.querySelector('#wb-main-area [data-wb-scene-tab="' + (window.CSS && CSS.escape ? CSS.escape(sceneId) : sceneId) + '"]');
        if (tab && tab.focus) { try { tab.focus({ preventScroll: true }); focused = document.activeElement === tab; } catch (_) {} }
      }
    } else {
      wbSyncView(true);
    }
    if (focusAfter && !focused) {
      setTimeout(function () {
        var tab2 = document.querySelector('#wb-main-area [data-wb-scene-tab="' + (window.CSS && CSS.escape ? CSS.escape(sceneId) : sceneId) + '"]') || document.getElementById('wb-scene-more');
        if (tab2 && tab2.focus) { try { tab2.focus({ preventScroll: true }); } catch (_) {} }
      }, 30);
    }
  }
  function wbSetCatalogLayout(layout) {
    var next = layout === 'grid' ? 'grid' : 'list';
    var prof = getProfile();
    prof.settings.catalogLayout = next;
    saveProfile(prof);
    wb.notice = '';
    wb.version++;
    var root = document.getElementById('wb-root');
    updateMainArea(root);
    var btn = root ? root.querySelector('[data-wb-catalog-layout="' + next + '"]') : null;
    if (btn && btn.focus) { try { btn.focus({ preventScroll: true }); } catch (_) {} }
    wbAnnounce(next === 'grid' ? '已切换为图标网格布局并保存' : '已切换为紧凑列表布局并保存');
  }
  function deleteScene(sceneId) {
    var prof = getProfile();
    var sc = getScene(prof, sceneId);
    if (!sc) return false;
    prof.scenes = prof.scenes.filter(function (x) { return x.id !== sceneId; });
    if (prof.activeSceneId === sceneId) prof.activeSceneId = 'all';
    wb.sceneMenuOpen = false;
    saveProfile(prof);
    wb.notice = '已删除场景「' + sc.name + '」（只移除这组快捷入口，模块与记录不受影响）';
    toast('已删除场景「' + sc.name + '」');
    wb.version++;
    return true;
  }
  function saveSceneFromModal() {
    if (!wb.sceneEditor) return;
    readSceneNameFromModal();
    var ed = wb.sceneEditor;
    var d = ed.draft;
    var rawName = String(d.name == null ? '' : d.name).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
    if (!rawName) { setSceneError('场景名称不能为空，也不能只输入空白字符'); var inp = document.getElementById('wb-scene-name'); if (inp) inp.focus(); return; }
    if (Array.from(rawName).length > 20) { setSceneError('场景名称不超过 20 个字'); return; }
    var seen = {};
    var cleanEntries = [];
    for (var i = 0; i < d.entries.length; i++) {
      var id = d.entries[i] === 'pick:record' ? 'ext:record' : d.entries[i];
      if (seen[id]) { setSceneError('同一个动作不能重复添加，请移除重复项'); return; }
      seen[id] = true;
      cleanEntries.push(id);
    }
    if (cleanEntries.length > 12) { setSceneError('一个场景最多保留 12 个动作'); return; }
    var prof = getProfile();
    var id = ed.editingId || ('sc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6));
    var scene = { id: id, name: rawName, icon: d.icon || '🌙', color: d.color || '#7c6bd6', entries: cleanEntries };
    var replaced = false;
    prof.scenes = prof.scenes.map(function (x) { if (x.id === id) { replaced = true; return scene; } return x; });
    if (!replaced) prof.scenes.push(scene);
    prof.activeSceneId = id;
    wb.sceneMenuOpen = false;
    saveProfile(prof);
    wb.notice = (replaced ? '已保存场景「' : '已创建场景「') + rawName + '」';
    toast(wb.notice);
    wbAnnounce(wb.notice);
    wb.version++;
    closeSceneModal();
    wbSyncView(true);
    wbTriggerXiaoheiFeedback('场景已保存');
    setTimeout(function () {
      var tab = document.querySelector('#wb-main-area [data-wb-scene-tab="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
      if (tab && tab.focus) { try { tab.focus({ preventScroll: true }); } catch (_) {} }
    }, 30);
  }

  /* ---------------- 固定入口管理弹窗 ---------------- */
  function pinModalHtml() {
    var profile = getProfile();
    var catalog = buildCatalog();
    var res = resolvePinned(profile, catalog);
    var full = profile.pinned.length >= MAX_PINNED;
    var replaceIndex = wb.pinModal && typeof wb.pinModal.replaceIndex === 'number' ? wb.pinModal.replaceIndex : -1;
    var html = '<div class="wr-auth-head"><div><div class="wr-auth-title">📌 管理固定入口</div><div class="wr-auth-sub">最多 ' + MAX_PINNED + ' 个 · 按你的顺序打开工作台 · 仅保存在当前账号/游客配置</div></div><button type="button" class="wb-modal-close" id="wb-pin-close" aria-label="关闭">×</button></div>';
    if (wb.pinModalNotice) html += '<div class="wb-modal-notice" role="alert">' + esc(wb.pinModalNotice) + '</div>';
    if (full) html += '<div class="wb-inline-note wb-full-note">固定入口已满（' + profile.pinned.length + '/' + MAX_PINNED + '）：请先移除或使用「替换」，不会覆盖已有入口。</div>';
    html += '<div class="wb-modal-body">';
    html += '<div class="wb-pin-current"><div class="wb-group-title">当前固定入口 <span class="wb-count">' + res.entries.length + '/' + MAX_PINNED + '</span></div>';
    if (!res.entries.length && !res.stale.length) {
      html += '<div class="wb-group-empty">还没有固定入口，从下方列表中选择，或先固定建议的常用工具。</div>';
    } else {
      res.entries.forEach(function (e, idx) {
        html += '<div class="wb-pin-row" data-wb-pin-row="' + esc(e.id) + '">' +
          '<span class="wb-entry-icon" aria-hidden="true">' + esc(e.icon) + '</span>' +
          '<span class="wb-pin-row-text"><span class="wb-result-name">' + esc(e.name) + '</span><span class="wb-result-meta">' + esc(e.source + ' · ' + e.category) + '</span></span>' +
          '<span class="wb-pin-row-actions">' +
            '<button type="button" class="order-btn wb-order-btn" data-wb-pin-move="-1" data-wb-id="' + esc(e.id) + '"' + (idx === 0 ? ' disabled' : '') + ' aria-label="上移 ' + esc(e.name) + '">↑</button>' +
            '<button type="button" class="order-btn wb-order-btn" data-wb-pin-move="1" data-wb-id="' + esc(e.id) + '"' + (idx === res.entries.length - 1 ? ' disabled' : '') + ' aria-label="下移 ' + esc(e.name) + '">↓</button>' +
            '<button type="button" class="glass-btn wb-tiny-btn" data-wb-pin-replace="' + idx + '">' + (replaceIndex === idx ? '选择替换…' : '替换') + '</button>' +
            '<button type="button" class="glass-btn wb-tiny-btn wb-danger-text" data-wb-pin-remove="' + esc(e.id) + '">移除</button>' +
          '</span>' +
        '</div>';
      });
      res.stale.forEach(function (id) {
        html += '<div class="wb-pin-row wb-pin-stale"><span class="wb-pin-row-text"><span class="wb-result-name">已失效的固定入口</span><span class="wb-result-meta">' + esc(id) + ' · 对应模块已删除</span></span>' +
          '<button type="button" class="glass-btn wb-tiny-btn wb-danger-text" data-wb-pin-remove="' + esc(id) + '">移除</button></div>';
      });
    }
    html += '</div>';
    if (replaceIndex >= 0) {
      var current = res.entries[replaceIndex];
      html += '<div class="wb-pin-picker"><div class="wb-group-title">替换「' + esc(current ? current.name : '') + '」为…</div>' +
        '<div class="wb-pin-add-list">' + catalog.entries.filter(function (e) { return profile.pinned.indexOf(e.id) < 0; }).map(function (e) {
          return '<button type="button" class="wb-pin-option" data-wb-pin-replace-pick="' + esc(e.id) + '"><span>' + esc(e.icon + ' ' + e.name) + '</span><span class="wb-result-meta">' + esc(e.source + ' · ' + e.category) + '</span></button>';
        }).join('') + '</div>' +
        '<button type="button" class="glass-btn wb-small-btn" data-wb-pin-replace-cancel="1">取消替换</button></div>';
    } else {
      html += '<div class="wb-pin-picker"><div class="wb-group-title">添加固定入口</div>' +
        '<div class="wb-pin-add-list">' + catalog.entries.filter(function (e) { return profile.pinned.indexOf(e.id) < 0; }).map(function (e) {
          return '<button type="button" class="wb-pin-option" data-wb-pin-add="' + esc(e.id) + '"' + (full ? ' disabled aria-disabled="true"' : '') + '><span>' + esc(e.icon + ' ' + e.name) + '</span><span class="wb-result-meta">' + esc(e.source + ' · ' + e.category) + '</span></button>';
        }).join('') + '</div>' +
        (full ? '<div class="wb-inline-note">已满 ' + MAX_PINNED + ' 个；请先移除或替换一个。</div>' : '') +
      '</div>';
    }
    html += '</div>';
    return html;
  }
  function renderPinModal() {
    var mask = document.getElementById('wb-pin-modal');
    if (!mask) return;
    mask.innerHTML = '<div class="wr-auth-card glass-card wb-modal" role="dialog" aria-modal="true" aria-label="管理固定入口"><div class="wb-modal-content">' + pinModalHtml() + '</div></div>';
  }
  function openPinModal() {
    var old = document.getElementById('wb-pin-modal');
    if (old) old.remove();
    wb.pinTrigger = document.activeElement || null;
    wb.pinModal = { replaceIndex: -1 };
    wb.pinModalNotice = '';
    var mask = document.createElement('div');
    mask.id = 'wb-pin-modal';
    mask.className = 'wr-auth-mask wb-mask';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closePinModal(); });
    renderPinModal();
    var focusEl = mask.querySelector('#wb-pin-close');
    if (focusEl) setTimeout(function () { try { focusEl.focus(); } catch (_) {} }, 30);
  }
  function closePinModal() {
    var old = document.getElementById('wb-pin-modal');
    if (old) old.remove();
    wb.pinModal = null;
    wbSyncView(true);
    var back = (wb.pinTrigger && wb.pinTrigger.isConnected) ? wb.pinTrigger : document.getElementById('wb-pin-open');
    if (back) { try { back.focus({ preventScroll: true }); } catch (_) {} }
  }
  function refreshAfterPinChange() {
    if (document.getElementById('wb-pin-modal')) renderPinModal();
    wbSyncView(true);
  }

  /* ---------------- 工作台根渲染 ---------------- */
  function structSignature(profile, catalog) {
    var st = loadStateSafe();
    return JSON.stringify([
      wb.identity, wb.uiMode, wb.view, wb.version, wb.notice,
      profile.pinned, profile.scenes, profile.activeSceneId, profile.settings,
      catalog.entries.map(function (e) { return [e.id, e.name, e.category, e.statusNote]; }),
      catalog.templates.map(function (t) { return t.id; }),
      st.tasks && st.tasks.length, st.moods && Object.keys(st.moods).length
    ]);
  }
  function renderWorkbench(root) {
    var profile = getProfile();
    var catalog = buildCatalog();
    var sig = structSignature(profile, catalog);
    var active = document.activeElement;
    var keepSearchFocus = active && active.id === 'wb-search-input';
    var selStart = keepSearchFocus ? active.selectionStart : null;
    var simpleLayout = layoutIsSimple();
    root.innerHTML =
      '<div class="wb-shell">' +
        '<div class="wb-head">' +
          (simpleLayout
            ? '<div class="wb-title-block"><h1 class="wb-title">模块</h1><p class="wb-sub">管理你正在使用的模块，也可以创建属于自己的模块。</p></div>' +
              '<div class="wb-head-actions">' +
                '<button type="button" class="glass-btn wb-small-btn" id="wb-settings-btn" data-wb-action="wb-settings">设置</button>' +
                '<button type="button" class="glass-btn accent wb-small-btn" id="wb-manage-btn" data-wb-action="manage">管理</button>' +
              '</div>'
            : '<div class="wb-title-block"><h1 class="wb-title">模块</h1><p class="wb-sub">管理你正在使用的模块，也可以创建属于自己的模块。</p></div>' +
              '<div class="wb-head-actions">' +
                '<button type="button" class="glass-btn wb-small-btn' + (profile.settings.concise ? ' active' : '') + '" id="wb-concise-toggle" aria-pressed="' + (profile.settings.concise ? 'true' : 'false') + '">' + (profile.settings.concise ? '简洁模式 ✓' : '简洁模式') + '</button>' +
                '<button type="button" class="glass-btn wb-small-btn" id="wb-settings-btn" data-wb-action="wb-settings">设置</button>' +
                '<button type="button" class="glass-btn accent wb-small-btn" id="wb-manage-btn" data-wb-action="manage">管理</button>' +
              '</div>') +
        '</div>' +
        '<div class="wb-search-row">' +
          '<label class="wb-search-label" for="wb-search-input">模块搜索</label>' +
          '<div class="wb-search-input-wrap">' +
            '<span class="wb-search-ico" aria-hidden="true">🔍</span>' +
            '<input id="wb-search-input" class="wb-search-input" type="search" autocomplete="off" enterkeyhint="search" placeholder="搜索模块、推荐或入口，例如：课表 / 喝水" value="' + esc(wb.search) + '" aria-label="搜索模块、别名或分类">' +
            '<button type="button" class="wb-search-clear" id="wb-search-clear" data-wb-action="clear-search" aria-label="清空搜索"' + (wb.search ? '' : ' hidden') + '>×</button>' +
          '</div>' +
        '</div>' +
        '<div id="mc-center-mount"></div>' +
        '<div id="wb-main-area" class="wb-main-area">' + (wb.search.trim() ? buildSearchHtml(profile) : (wb.view === 'catalog' ? buildCatalogHtml(profile) : buildWorkbenchMainHtml(profile))) + '</div>' +
        '<div id="wb-live" class="wb-sr-only" role="status" aria-live="polite" aria-atomic="true"></div>' +
      '</div>';
    root.classList.toggle('wb-concise', profile.settings.concise === true);
    if (document.body) document.body.classList.toggle('wr-wb-concise', profile.settings.concise === true);
    root.dataset.wbStructSig = sig;
    wb.lastStructSig = sig;
    try { if (typeof window.__wrMountModulesCenter === 'function') window.__wrMountModulesCenter(); } catch (_) {}
    if (keepSearchFocus) {
      var inp = root.querySelector('#wb-search-input');
      if (inp) {
        inp.focus();
        try { var pos = selStart == null ? inp.value.length : selStart; inp.setSelectionRange(pos, pos); } catch (_) {}
      }
    }
  }
  function updateMainArea(root) {
    if (!root) root = document.getElementById('wb-root');
    if (!root) return;
    var profile = getProfile();
    var main = root.querySelector('#wb-main-area');
    if (!main) return;
    main.innerHTML = wb.search.trim() ? buildSearchHtml(profile) : (wb.view === 'catalog' ? buildCatalogHtml(profile) : buildWorkbenchMainHtml(profile));
    var clearBtn = root.querySelector('#wb-search-clear');
    if (clearBtn) clearBtn.hidden = !wb.search;
    // 内容区与配置同步后记录结构签名，避免下一次同步做不必要的整页重建（保留滚动与焦点）
    root.dataset.wbStructSig = structSignature(profile, buildCatalog());
  }
  function setSearch(value, opts) {
    opts = opts || {};
    wb.search = String(value == null ? '' : value).slice(0, 60);
    if (!wb.search.trim() && opts.fromUser) wb.view = 'workbench';
    var root = document.getElementById('wb-root');
    if (root) {
      var input = root.querySelector('#wb-search-input');
      if (input && input.value !== wb.search) input.value = wb.search;
      var clearBtn = root.querySelector('#wb-search-clear');
      if (clearBtn) clearBtn.hidden = !wb.search;
      var main = root.querySelector('#wb-main-area');
      if (main) {
        var profile = getProfile();
        main.innerHTML = wb.search.trim() ? buildSearchHtml(profile) : (wb.view === 'catalog' ? buildCatalogHtml(profile) : buildWorkbenchMainHtml(profile));
      }
    }
  }

  /* ---------------- 视图接入（包装原站模块管理页） ---------------- */
  function ensureOriginalWrapped(view) {
    var orig = null;
    var root = null;
    var children = Array.prototype.slice.call(view.children);
    children.forEach(function (ch) {
      if (ch.classList && ch.classList.contains('wb-orig-mgmt')) orig = ch;
      if (ch.id === 'wb-root') root = ch;
    });
    if (!orig) {
      var h1 = view.querySelector('.page-title-block h1');
      var isMgmt = h1 && /模块管理/.test(h1.textContent || '');
      if (!isMgmt) return null;
      orig = document.createElement('div');
      orig.className = 'wb-orig-mgmt';
      while (view.firstChild) {
        if (view.firstChild.id === 'wb-root') { view.removeChild(view.firstChild); continue; }
        orig.appendChild(view.firstChild);
      }
      view.appendChild(orig);
    }
    if (!root) {
      root = document.createElement('div');
      root.id = 'wb-root';
      view.appendChild(root);
    }
    return { orig: orig, root: root };
  }
  function showManageMode(orig) {
    orig.style.display = '';
    var bar = orig.querySelector(':scope > .wb-manage-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'wb-manage-bar';
      bar.innerHTML = '<button type="button" class="glass-btn accent wb-small-btn" id="wb-manage-back" data-wb-action="back-workbench-view">← 返回模块工作台</button>' +
        '<span class="wb-manage-hint">原「模块管理」完整保留：首页启用/关闭、排序、自定义模块都在这里；工作台固定入口不会受到影响。</span>';
      orig.insertBefore(bar, orig.firstChild);
    }
  }
  function wbSyncView(force) {
    try {
      var view = document.getElementById('view-modules');
      if (!view) return;
      var id = currentIdentity();
      if (wb.identity !== id) {
        wb.identity = id;
        wb.search = '';
        wb.view = 'workbench';
        wb.notice = '';
        wb.pinModal = null;
        wb.sceneMenuOpen = false;
        var oldPin = document.getElementById('wb-pin-modal');
        if (oldPin) oldPin.remove();
      }
      var wrapped = ensureOriginalWrapped(view);
      if (!wrapped) return;
      var orig = wrapped.orig;
      var root = wrapped.root;
      if (wb.uiMode === 'manage') {
        showManageMode(orig);
        root.style.display = 'none';
        root.innerHTML = '';
        root.dataset.wbStructSig = '';
        return;
      }
      orig.style.display = 'none';
      root.style.display = '';
      var profile = getProfile();
      var beforeActive = profile.activeSceneId;
      ensureActiveScene(profile);
      if (profile.activeSceneId !== beforeActive) profile = getProfile();
      var catalog = buildCatalog();
      var sig = structSignature(profile, catalog);
      if (!force && root.dataset.wbStructSig === sig && root.querySelector('.wb-shell')) return;
      renderWorkbench(root);
    } catch (_) {}
  }

  /* ---------------- 事件委托 ---------------- */
  function scrollToWorkbenchTop() {
    try {
      var root = document.getElementById('wb-root');
      if (root && root.scrollIntoView) root.scrollIntoView({ block: 'start' });
    } catch (_) {}
  }
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var view = document.getElementById('view-modules');
    var inModules = view && view.contains(t);
    var pinMask = document.getElementById('wb-pin-modal');
    var inPinModal = pinMask && pinMask.contains(t);
    var sceneMask = document.getElementById('wb-scene-modal');
    var inSceneModal = sceneMask && sceneMask.contains(t);
    var pickMask = document.getElementById('wr-pick-mask');
    var inPickModal = pickMask && pickMask.contains(t);
    var tplPrev = document.getElementById('wb-template-preview');
    var inTplPrev = tplPrev && tplPrev.contains(t);
    var setMask = document.getElementById('wb-settings-modal');
    var inSetModal = setMask && setMask.contains(t);
    if (!inModules && !inPinModal && !inSceneModal && !inPickModal && !inTplPrev && !inSetModal) return;

    // 模板预览 / 工作台设置弹窗
    if (inTplPrev) {
      if (t.closest('#wb-tpl-preview-x') || t.closest('#wb-tpl-preview-cancel')) {
        e.preventDefault(); e.stopPropagation();
        closeTemplatePreview();
        return;
      }
      var addTpl = t.closest('[data-wb-tpl-preview-add]');
      if (addTpl) {
        e.preventDefault(); e.stopPropagation();
        var tref = addTpl.getAttribute('data-wb-tpl-preview-add') || '';
        var tp = findTemplate(tref);
        if (!tp) { toast('该模板已添加或不存在'); closeTemplatePreview(); return; }
        if (!window.confirm('确认添加官方模板「' + tp.name + '」到你的自定义模块吗？\n\n添加后会出现在工作台与今天页，可随时在「管理」中停用或隐藏。')) return;
        closeTemplatePreview();
        try { var bTpl = bridge(); if (typeof bTpl.addHubTemplate === 'function') bTpl.addHubTemplate(tref); } catch (_) { toast('添加模板失败，请重试'); }
        return;
      }
      return;
    }
    if (inSetModal) {
      if (t.closest('#wb-settings-x') || t.closest('#wb-settings-close')) {
        e.preventDefault(); e.stopPropagation();
        closeWorkbenchSettings();
        return;
      }
      return;
    }

    // 记一笔：选择自己的记录模块
    if (inPickModal) {
      if (t.closest('#wr-pick-close') || t.closest('#wr-pick-cancel')) {
        e.preventDefault(); e.stopPropagation();
        var ps = wb.pickState;
        closeRecordPicker();
        if (ps) restoreReturn(ps.triggerId, ps.y, ps.source);
        return;
      }
      var pickOpt = t.closest('[data-wr-pick-option]');
      if (pickOpt) {
        e.preventDefault(); e.stopPropagation();
        var chosenId = pickOpt.getAttribute('data-wr-pick-option') || '';
        var chosen = findEntry(chosenId);
        var ps2 = wb.pickState;
        if (!chosen || !chosen.modalAttr) { toast('该模块不可用'); return; }
        var profPick = getProfile();
        profPick.settings.recordEntryId = chosenId;
        saveProfile(profPick);
        closeRecordPicker();
        if (ps2 && wbTriggerModal(chosen.modalAttr)) trackOverlayClose(ps2.triggerId, ps2.y, ps2.source);
        return;
      }
      return;
    }

    // 场景编辑弹窗内动作
    if (inSceneModal) {
      if (t.closest('[data-wb-scene-action="close"]') || t.closest('[data-wb-scene-action="cancel"]')) {
        e.preventDefault(); e.stopPropagation();
        closeSceneModal();
        return;
      }
      var tplPick = t.closest('[data-wb-scene-tpl]');
      if (tplPick) {
        e.preventDefault(); e.stopPropagation();
        var tid0 = tplPick.getAttribute('data-wb-scene-tpl') || '';
        var catalog0 = buildCatalog();
        var def0 = SCENE_TEMPLATES.filter(function (x) { return x.id === tid0; })[0];
        if (def0 && wb.sceneEditor) {
          wb.sceneEditor.step = 'edit';
          wb.sceneEditor.error = '';
          wb.sceneEditor.draft = { name: tid0 === 'blank' ? '' : def0.name, icon: def0.icon, color: def0.color, entries: buildTemplateEntries(tid0, catalog0) };
          renderSceneModal();
        }
        return;
      }
      if (t.closest('[data-wb-scene-save]')) {
        e.preventDefault(); e.stopPropagation();
        saveSceneFromModal();
        return;
      }
      var delNow = t.closest('[data-wb-scene-delete-now]');
      if (delNow) {
        e.preventDefault(); e.stopPropagation();
        var sidDel = delNow.getAttribute('data-wb-scene-delete-now') || '';
        var scDel = getScene(getProfile(), sidDel);
        if (!scDel) { closeSceneModal(); return; }
        if (!window.confirm('确定删除场景「' + scDel.name + '」吗？\n\n只会删除这一组快捷入口，不会删除模块或你的记录。')) return;
        closeSceneModal();
        if (deleteScene(sidDel)) wbSyncView(true);
        return;
      }
      if (wb.sceneEditor) {
        var readN = document.getElementById('wb-scene-name');
        if (readN) wb.sceneEditor.draft.name = String(readN.value || '');
        var iconBtn = t.closest('[data-wb-scene-icon]');
        if (iconBtn) {
          e.preventDefault(); e.stopPropagation();
          wb.sceneEditor.draft.icon = iconBtn.getAttribute('data-wb-scene-icon') || '🌙';
          wb.sceneEditor.error = '';
          renderSceneModal();
          return;
        }
        var colorBtn = t.closest('[data-wb-scene-color]');
        if (colorBtn) {
          e.preventDefault(); e.stopPropagation();
          wb.sceneEditor.draft.color = colorBtn.getAttribute('data-wb-scene-color') || '#7c6bd6';
          wb.sceneEditor.error = '';
          renderSceneModal();
          return;
        }
        var moveEd = t.closest('[data-wb-scene-move]');
        if (moveEd) {
          e.preventDefault(); e.stopPropagation();
          var idxM = Number(moveEd.getAttribute('data-idx'));
          var dirM = Number(moveEd.getAttribute('data-wb-scene-move'));
          var arrM = wb.sceneEditor.draft.entries;
          var toM = idxM + dirM;
          if (idxM >= 0 && toM >= 0 && idxM < arrM.length && toM < arrM.length) {
            var tmpM = arrM[idxM]; arrM[idxM] = arrM[toM]; arrM[toM] = tmpM;
            wb.sceneEditor.error = '';
            renderSceneModal();
          }
          return;
        }
        var remEd = t.closest('[data-wb-scene-remove]');
        if (remEd) {
          e.preventDefault(); e.stopPropagation();
          var idxR = Number(remEd.getAttribute('data-wb-scene-remove'));
          if (idxR >= 0) {
            wb.sceneEditor.draft.entries.splice(idxR, 1);
            wb.sceneEditor.error = '';
            renderSceneModal();
          }
          return;
        }
        if (t.closest('[data-wb-scene-add]')) {
          e.preventDefault(); e.stopPropagation();
          var sel = document.getElementById('wb-scene-add-select');
          var val = sel ? String(sel.value || '') : '';
          if (!val) return;
          var dA = wb.sceneEditor.draft;
          var normVal = val === 'pick:record' ? 'ext:record' : val;
          if (dA.entries.indexOf(normVal) >= 0) {
            setSceneError('这个动作已经在场景里了，不能重复添加');
            return;
          }
          if (dA.entries.length >= 12) { setSceneError('一个场景最多保留 12 个动作'); return; }
          dA.entries.push(normVal);
          wb.sceneEditor.error = '';
          renderSceneModal();
          return;
        }
      }
      return;
    }

    if (t.closest('#wb-manage-btn') || t.closest('[data-wb-simple-manage]')) {
      e.preventDefault(); e.stopPropagation();
      wb.uiMode = 'manage';
      wb.version++;
      wbSyncView(true);
      return;
    }
    if (t.closest('#wb-manage-back')) {
      e.preventDefault(); e.stopPropagation();
      wb.uiMode = 'workbench';
      wb.version++;
      wbSyncView(true);
      try { window.scrollTo(0, 0); } catch (_) {}
      return;
    }
    if (t.closest('#wb-pin-close')) { e.preventDefault(); e.stopPropagation(); closePinModal(); return; }

    // 固定入口管理弹窗内动作
    if (inPinModal) {
      var moveBtn = t.closest('[data-wb-pin-move]');
      if (moveBtn) {
        e.preventDefault(); e.stopPropagation();
        wb.pinModalNotice = '';
        movePin(moveBtn.getAttribute('data-wb-id') || '', Number(moveBtn.getAttribute('data-wb-pin-move')) || 0);
        refreshAfterPinChange();
        return;
      }
      var remBtn = t.closest('[data-wb-pin-remove]');
      if (remBtn) {
        e.preventDefault(); e.stopPropagation();
        wb.pinModalNotice = '';
        removePin(remBtn.getAttribute('data-wb-pin-remove') || '');
        refreshAfterPinChange();
        return;
      }
      var repBtn = t.closest('[data-wb-pin-replace]');
      if (repBtn) {
        e.preventDefault(); e.stopPropagation();
        wb.pinModalNotice = '';
        wb.pinModal.replaceIndex = Number(repBtn.getAttribute('data-wb-pin-replace'));
        renderPinModal();
        return;
      }
      var repPick = t.closest('[data-wb-pin-replace-pick]');
      if (repPick) {
        e.preventDefault(); e.stopPropagation();
        var slot = wb.pinModal ? wb.pinModal.replaceIndex : -1;
        if (replacePin(slot, repPick.getAttribute('data-wb-pin-replace-pick') || '')) {
          wb.pinModal.replaceIndex = -1;
          wb.pinModalNotice = '';
          refreshAfterPinChange();
        } else renderPinModal();
        return;
      }
      var repCancel = t.closest('[data-wb-pin-replace-cancel]');
      if (repCancel) {
        e.preventDefault(); e.stopPropagation();
        wb.pinModal.replaceIndex = -1;
        renderPinModal();
        return;
      }
      var addBtn = t.closest('[data-wb-pin-add]');
      if (addBtn) {
        e.preventDefault(); e.stopPropagation();
        if (addBtn.disabled) return;
        wb.pinModalNotice = '';
        addPin(addBtn.getAttribute('data-wb-pin-add') || '');
        if (wb.notice.indexOf('已满') >= 0) wb.pinModalNotice = wb.notice;
        refreshAfterPinChange();
        return;
      }
      return;
    }

    if (t.closest('#wb-search-clear')) {
      e.preventDefault(); e.stopPropagation();
      wb.search = '';
      wb.view = 'workbench';
      var root = document.getElementById('wb-root');
      if (root) {
        var inp = root.querySelector('#wb-search-input');
        if (inp) { inp.value = ''; try { inp.focus(); } catch (_) {} }
      }
      var main = root ? root.querySelector('#wb-main-area') : null;
      if (main) {
        var profC = getProfile();
        main.innerHTML = buildWorkbenchMainHtml(profC);
        var cb = root.querySelector('#wb-search-clear'); if (cb) cb.hidden = true;
      }
      return;
    }
    var layoutBtn = t.closest('[data-wb-catalog-layout]');
    if (layoutBtn) {
      e.preventDefault(); e.stopPropagation();
      wbSetCatalogLayout(layoutBtn.getAttribute('data-wb-catalog-layout') || 'list');
      return;
    }
    var scenePick = t.closest('[data-wb-scene-pick]');
    if (scenePick) {
      e.preventDefault(); e.stopPropagation();
      switchScene(scenePick.getAttribute('data-wb-scene-pick') || 'all', true);
      return;
    }
    var actBtn = t.closest('[data-wb-action]');
    if (actBtn) {
      var action = actBtn.getAttribute('data-wb-action');
      if (action === 'scene-menu') {
        e.preventDefault(); e.stopPropagation();
        wb.sceneMenuOpen = !wb.sceneMenuOpen;
        var rootM = document.getElementById('wb-root');
        updateMainArea(rootM);
        var mBtn = document.getElementById('wb-scene-more');
        if (mBtn && mBtn.focus) { try { mBtn.focus({ preventScroll: true }); } catch (_) {} }
        if (wb.sceneMenuOpen) wbAnnounce('已展开全部场景菜单');
        return;
      }
      if (action === 'wb-settings') {
        e.preventDefault(); e.stopPropagation();
        openWorkbenchSettings();
        return;
      }
      if (action === 'catalog' || action === 'catalog-after-clear') {
        e.preventDefault(); e.stopPropagation();
        wb.search = '';
        wb.view = 'catalog';
        var rootC = document.getElementById('wb-root');
        if (rootC) { var inpC = rootC.querySelector('#wb-search-input'); if (inpC) inpC.value = ''; var cbC = rootC.querySelector('#wb-search-clear'); if (cbC) cbC.hidden = true; }
        updateMainArea(rootC);
        scrollToWorkbenchTop();
        return;
      }
      if (action === 'back-workbench') {
        e.preventDefault(); e.stopPropagation();
        wb.search = '';
        wb.view = 'workbench';
        var rootB = document.getElementById('wb-root');
        if (rootB) { var inpB = rootB.querySelector('#wb-search-input'); if (inpB) inpB.value = ''; var cbB = rootB.querySelector('#wb-search-clear'); if (cbB) cbB.hidden = true; }
        updateMainArea(rootB);
        scrollToWorkbenchTop();
        return;
      }
      if (action === 'clear-search') {
        e.preventDefault(); e.stopPropagation();
        wb.search = '';
        wb.view = 'workbench';
        var rootS = document.getElementById('wb-root');
        if (rootS) {
          var inpS = rootS.querySelector('#wb-search-input'); if (inpS) { inpS.value = ''; try { inpS.focus(); } catch (_) {} }
          var cbS = rootS.querySelector('#wb-search-clear'); if (cbS) cbS.hidden = true;
        }
        updateMainArea(rootS);
        return;
      }
      if (action === 'open-pin') {
        e.preventDefault(); e.stopPropagation();
        openPinModal();
        return;
      }
      if (action === 'clear-recent') {
        e.preventDefault(); e.stopPropagation();
        var profRec = getProfile();
        profRec.recent = [];
        saveProfile(profRec);
        wb.notice = '已清空最近使用记录';
        wb.version++;
        wbSyncView(true);
        wbAnnounce('已清空最近使用记录');
        return;
      }
      if (action === 'clean-stale') {
        e.preventDefault(); e.stopPropagation();
        cleanStalePins();
        var mainCl = document.getElementById('wb-main-area');
        if (mainCl) mainCl.innerHTML = buildWorkbenchMainHtml(getProfile());
        return;
      }
    }
    var pinBtn = t.closest('[data-wb-pin]');
    if (pinBtn) {
      e.preventDefault(); e.stopPropagation();
      var pid = pinBtn.getAttribute('data-wb-pin') || '';
      var prof = getProfile();
      if (prof.pinned.indexOf(pid) >= 0) removePin(pid);
      else {
        addPin(pid);
        if (wb.notice.indexOf('已满') >= 0) {
          // 满额：提示先移除或替换，不覆盖已有固定项
          wb.version++;
          wbSyncView(true);
          return;
        }
      }
      wb.version++;
      var rootP = document.getElementById('wb-root');
      if (rootP && wb.search.trim()) { rootP.dataset.wbStructSig = ''; renderWorkbench(rootP); }
      else { updateMainArea(rootP); if (rootP) rootP.dataset.wbStructSig = structSignature(getProfile(), buildCatalog()); }
      return;
    }
    var tplBtn = t.closest('[data-wb-template-add]');
    if (tplBtn) {
      e.preventDefault(); e.stopPropagation();
      var tid = tplBtn.getAttribute('data-wb-template-add') || '';
      var tpl = findTemplate(tid);
      if (!tpl) { toast('该模板已添加或不存在'); return; }
      if (!window.confirm('添加官方模板「' + tpl.name + '」到你的自定义模块吗？\n\n添加后会出现在工作台与今天页，可随时在「管理」中停用或隐藏。')) return;
      try {
        var b = bridge();
        if (typeof b.addHubTemplate === 'function') b.addHubTemplate(tid);
      } catch (_) { toast('添加模板失败，请重试'); }
      return;
    }
    // 简洁模式直达切换
    if (t.closest('#wb-concise-toggle')) {
      e.preventDefault(); e.stopPropagation();
      var profC = getProfile();
      wbSetConcise(!profC.settings.concise);
      return;
    }

    // 上下文提示：恢复草稿 / 隐藏提示 / 本地推荐
    var resumeBtn = t.closest('[data-wb-hint-resume]');
    if (resumeBtn) {
      e.preventDefault(); e.stopPropagation();
      var kind = resumeBtn.getAttribute('data-wb-hint-resume') || '';
      var entryIdR = resumeBtn.getAttribute('data-wb-entry-id') || '';
      var profR = getProfile();
      var yR = window.scrollY || 0;
      if (kind === 'evening') {
        var bE = bridge();
        if (typeof bE.openEveningReview === 'function') { bE.openEveningReview(); trackOverlayClose(entryIdR, yR, 'hint'); }
      } else if (kind === 'quick') {
        var bQ = bridge();
        if (typeof bQ.openQuickCapture === 'function') bQ.openQuickCapture();
      }
      return;
    }
    var hideHintBtn = t.closest('[data-wb-hint-hide]');
    if (hideHintBtn) {
      e.preventDefault(); e.stopPropagation();
      var profH = getProfile();
      var hideSig = hideHintBtn.getAttribute('data-wb-hint-hide') || '';
      if (hideSig && profH.settings.hiddenHints.indexOf(hideSig) < 0) profH.settings.hiddenHints.push(hideSig);
      saveProfile(profH);
      wb.version++;
      wbSyncView(true);
      wrToastSafe('已收起这条提示，草稿仍会保留，可在原功能中继续');
      return;
    }
    var recoOpen = t.closest('[data-wb-reco-open]');
    if (recoOpen) {
      e.preventDefault(); e.stopPropagation();
      var recO = wbBuildRecommendation(getProfile(), buildCatalog());
      if (!recO || recO.key !== recoOpen.getAttribute('data-wb-reco-open')) { wbSyncView(true); return; }
      var yO = window.scrollY || 0;
      if (recO.kind === 'template') {
        openTemplatePreview(recO.template, 'reco');
      } else {
        openEntry(recO.entry.id, 'reco');
      }
      return;
    }
    var recoWhy = t.closest('[data-wb-reco-why]');
    if (recoWhy) {
      e.preventDefault(); e.stopPropagation();
      wb.recoWhyOpen = !wb.recoWhyOpen;
      var rootW = document.getElementById('wb-root');
      if (rootW) { rootW.dataset.wbStructSig = ''; renderWorkbench(rootW); }
      else { updateMainArea(null); }
      var again = document.querySelector('#wb-main-area [data-wb-reco-why]');
      if (again) { try { again.focus({ preventScroll: true }); } catch (_) {} }
      return;
    }
    var recoDismiss = t.closest('[data-wb-reco-dismiss]');
    if (recoDismiss) {
      e.preventDefault(); e.stopPropagation();
      var keyD = recoDismiss.getAttribute('data-wb-reco-dismiss') || '';
      var profD = getProfile();
      if (keyD && profD.settings.dismissedRecs.indexOf(keyD) < 0) profD.settings.dismissedRecs.push(keyD);
      saveProfile(profD);
      wb.recoWhyOpen = false;
      wb.version++;
      wbSyncView(true);
      wrToastSafe('已忽略这条推荐，不会重复出现');
      return;
    }
    var recoOff = t.closest('[data-wb-reco-off]');
    if (recoOff) {
      e.preventDefault(); e.stopPropagation();
      var profOff = getProfile();
      profOff.settings.recommendations = false;
      saveProfile(profOff);
      wb.recoWhyOpen = false;
      wb.version++;
      wbSyncView(true);
      wrToastSafe('已关闭工具推荐，可在工作台设置中重新开启');
      return;
    }

    // 场景切换与编辑
    var sceneTabBtn = t.closest('[data-wb-scene-tab]');
    if (sceneTabBtn) {
      e.preventDefault(); e.stopPropagation();
      switchScene(sceneTabBtn.getAttribute('data-wb-scene-tab') || 'all', true);
      return;
    }
    var sceneEnter = t.closest('[data-wb-scene-enter]');
    if (sceneEnter) {
      e.preventDefault(); e.stopPropagation();
      switchScene(sceneEnter.getAttribute('data-wb-scene-enter') || 'all', false);
      return;
    }
    var sceneEdit = t.closest('[data-wb-scene-edit]');
    if (sceneEdit) {
      e.preventDefault(); e.stopPropagation();
      openSceneEditor(sceneEdit.getAttribute('data-wb-scene-edit') || '');
      return;
    }
    var sceneDelBtn = t.closest('[data-wb-scene-delete]');
    if (sceneDelBtn) {
      e.preventDefault(); e.stopPropagation();
      var sidD = sceneDelBtn.getAttribute('data-wb-scene-delete') || '';
      var scD = getScene(getProfile(), sidD);
      if (!scD) return;
      if (!window.confirm('确定删除场景「' + scD.name + '」吗？\n\n只会删除这一组快捷入口，不会删除模块或你的记录。')) return;
      if (deleteScene(sidD)) wbSyncView(true);
      return;
    }
    var tplQuick = t.closest('[data-wb-scene-tpl]');
    if (tplQuick) {
      e.preventDefault(); e.stopPropagation();
      openSceneCreator(tplQuick.getAttribute('data-wb-scene-tpl') || 'blank');
      return;
    }
    if (t.closest('[data-wb-action="new-scene"]')) {
      e.preventDefault(); e.stopPropagation();
      openSceneCreator(null);
      return;
    }
    var openBtn = t.closest('[data-wb-open]');
    if (openBtn) {
      e.preventDefault(); e.stopPropagation();
      var src = openBtn.closest('[data-wb-scene-entry]') ? 'scene' : (openBtn.closest('.wb-entry-tile') ? 'pinned' : 'list');
      openEntry(openBtn.getAttribute('data-wb-open') || '', src);
      return;
    }
  }, false);

  // 点击「全部场景」菜单以外的区域时收起菜单
  // 排版切换时重绘工作台（保留搜索词、固定/场景/数据，不重建业务逻辑）
  window.addEventListener('wr:layout-changed', function () {
    try {
      var rootL = document.getElementById('wb-root');
      if (rootL) { rootL.dataset.wbStructSig = ''; renderWorkbench(rootL); }
      if (wb.uiMode === 'manage') wbSyncView(true);
    } catch (_) {}
  });
  document.addEventListener('click', function (e) {
    if (!wb.sceneMenuOpen) return;
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('#wb-scene-menu') || t.closest('#wb-scene-more')) return;
    wb.sceneMenuOpen = false;
    var root = document.getElementById('wb-root');
    if (root && root.querySelector('.wb-shell') && wb.view === 'workbench' && !wb.search.trim()) updateMainArea(root);
  }, false);

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t && t.id === 'wb-scene-name' && wb.sceneEditor && wb.sceneEditor.draft) {
      wb.sceneEditor.draft.name = String(t.value || '');
      if (wb.sceneEditor.error) { wb.sceneEditor.error = ''; setSceneError(''); }
      return;
    }
    if (t && t.id === 'wb-search-input') {
      wb.search = String(t.value || '').slice(0, 60);
      var root = document.getElementById('wb-root');
      if (root) {
        var clearBtn = root.querySelector('#wb-search-clear');
        if (clearBtn) clearBtn.hidden = !wb.search;
        var main = root.querySelector('#wb-main-area');
        if (main) {
          var profile = getProfile();
          main.innerHTML = wb.search.trim() ? buildSearchHtml(profile) : (wb.view === 'catalog' ? buildCatalogHtml(profile) : buildWorkbenchMainHtml(profile));
          if (wb.search.trim()) {
            var res = searchCatalog(wb.search);
            var count = res.entries.length + res.templates.length;
            wbAnnounce(count ? ('找到 ' + count + ' 个结果' + (res.entries.length ? '，第一个是 ' + res.entries[0].name : '')) : '没有找到匹配的模块');
          } else {
            wbAnnounce('已清空搜索，返回工作台');
          }
        }
      }
    }
  });

  function wbTopModal() {
    var ids = ['wb-scene-modal', 'wr-pick-mask', 'wb-pin-modal', 'wb-template-preview', 'wb-settings-modal'];
    for (var i = 0; i < ids.length; i++) {
      var m = document.getElementById(ids[i]);
      if (m) return m;
    }
    return null;
  }
  document.addEventListener('keydown', function (e) {
    var t = e.target;
    // 搜索框键盘：Enter 打开第一条结果，↓ 进入结果，Esc 清空搜索
    if (t && t.id === 'wb-search-input') {
      if (e.key === 'ArrowDown') {
        var first = document.querySelector('#wb-main-area .wb-result-open') || document.querySelector('#wb-main-area .wb-pin-option, #wb-main-area button');
        if (first && first.focus) { e.preventDefault(); try { first.focus(); } catch (_) {} }
        return;
      }
      if (e.key === 'Enter' && !e.isComposing) {
        if (!wb.search.trim()) return;
        var firstRes = document.querySelector('#wb-main-area .wb-result-open');
        if (firstRes) { e.preventDefault(); firstRes.click(); }
        return;
      }
      if (e.key === 'Escape' || e.key === 'Esc') {
        if (wb.search) {
          e.preventDefault();
          wb.search = ''; wb.view = 'workbench';
          t.value = '';
          var rootS = document.getElementById('wb-root');
          if (rootS) { var cbS = rootS.querySelector('#wb-search-clear'); if (cbS) cbS.hidden = true; }
          updateMainArea(rootS);
          wbAnnounce('已清空搜索，返回工作台');
        }
        return;
      }
    }
    // 「全部场景」菜单：上下方向键移动焦点
    if (t && t.closest && t.closest('#wb-scene-menu') && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      var menuItems = Array.prototype.slice.call(document.querySelectorAll('#wb-scene-menu [data-wb-scene-pick]'));
      var curIdx = menuItems.indexOf(t.closest('#wb-scene-menu [data-wb-scene-pick]'));
      if (curIdx >= 0 && menuItems.length) {
        e.preventDefault();
        var nextMI = (curIdx + (e.key === 'ArrowDown' ? 1 : -1) + menuItems.length) % menuItems.length;
        try { menuItems[nextMI].focus({ preventScroll: true }); } catch (_) {}
      }
      return;
    }
    // 场景标签左右方向键切换
    if (t && t.closest && t.closest('[data-wb-scene-tab]') && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      var tabs = Array.prototype.slice.call(document.querySelectorAll('#wb-main-area [data-wb-scene-tab]'));
      var idx = tabs.indexOf(t.closest('[data-wb-scene-tab]'));
      if (idx >= 0 && tabs.length) {
        e.preventDefault();
        var nextIdx = (idx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        var nextId = tabs[nextIdx].getAttribute('data-wb-scene-tab') || 'all';
        switchScene(nextId, true);
      }
      return;
    }
    if (e.key === 'Escape' || e.key === 'Esc') {
      if (wb.sceneMenuOpen) {
        e.preventDefault();
        wb.sceneMenuOpen = false;
        var rootSm = document.getElementById('wb-root');
        if (rootSm && rootSm.querySelector('.wb-shell')) updateMainArea(rootSm);
        var smBtn = document.getElementById('wb-scene-more');
        if (smBtn && smBtn.focus) { try { smBtn.focus({ preventScroll: true }); } catch (_) {} }
        return;
      }
      if (document.getElementById('wb-scene-modal')) { e.preventDefault(); closeSceneModal(); return; }
      if (document.getElementById('wr-pick-mask')) {
        e.preventDefault();
        var ps = wb.pickState;
        closeRecordPicker();
        if (ps) restoreReturn(ps.triggerId, ps.y, ps.source);
        return;
      }
      if (document.getElementById('wb-template-preview')) { e.preventDefault(); closeTemplatePreview(); return; }
      if (document.getElementById('wb-settings-modal')) { e.preventDefault(); closeWorkbenchSettings(); return; }
      if (document.getElementById('wb-pin-modal')) { e.preventDefault(); closePinModal(); return; }
    }
    // 对话框焦点循环（Tab / Shift+Tab 留在最上层弹窗内）
    if (e.key === 'Tab') {
      var modal = wbTopModal();
      if (!modal) return;
      var f = Array.prototype.slice.call(modal.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')).filter(function (el) {
        if (el.disabled) return false;
        if (el.getAttribute('aria-hidden') === 'true') return false;
        var r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !modal.contains(document.activeElement)) { e.preventDefault(); try { last.focus(); } catch (_) {} }
      } else {
        if (document.activeElement === last || !modal.contains(document.activeElement)) { e.preventDefault(); try { first.focus(); } catch (_) {} }
      }
    }
  });


  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'wb-set-concise') {
      wbSetConcise(!!t.checked);
      return;
    }
    if (t.id !== 'wb-set-reco') return;
    var prof = getProfile();
    prof.settings.recommendations = !!t.checked;
    saveProfile(prof);
    wb.recoWhyOpen = false;
    wb.version++;
    wbSyncView(true);
    wrToastSafe(prof.settings.recommendations ? '已开启本地相关工具推荐（仅本地计算）' : '已关闭本地工具推荐');
    wbAnnounce(prof.settings.recommendations ? '已开启本地工具推荐' : '已关闭本地工具推荐');
  });

  // 小黑成功反馈：仅在用户确认保存真实记录/场景后触发一次；失败或浏览不触发
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('[data-save-custom-record]')) {
      var textEl = document.getElementById('custom-record-text');
      var val = textEl ? String(textEl.value || '').trim() : '';
      if (val) setTimeout(function () { wbTriggerXiaoheiFeedback('记录已保存'); }, 180);
    }
  }, false);

  window.__wrWorkbenchSync = wbSyncView;
  window.__wrWorkbench = {
    catalog: buildCatalog,
    search: searchCatalog,
    getProfile: getProfile,
    recommendation: function () { return wbBuildRecommendation(getProfile(), buildCatalog()); },
    feedback: function () { return wb.xhFeedback; },
    openPinModalForTest: openPinModal,
    switchScene: switchScene,
    setCatalogLayout: wbSetCatalogLayout,
    sync: wbSyncView,
    findEntryByName: function (q) {
      var text = String(q || '').trim().toLowerCase();
      if (!text) return null;
      var cat = buildCatalog();
      var list = cat.entries;
      for (var i = 0; i < list.length; i++) {
        var e = list[i];
        if (String(e.name || '').toLowerCase() === text) return e;
      }
      for (var j = 0; j < list.length; j++) {
        var e2 = list[j];
        if (String(e2.name || '').toLowerCase().indexOf(text) >= 0) return e2;
        var al = e2.aliases || [];
        for (var k = 0; k < al.length; k++) if (String(al[k]).toLowerCase() === text) return e2;
      }
      return null;
    },
    listPinned: function () { return getProfile().pinned.slice(); },
    pinById: function (id) { var ok = addPin(String(id || '')); if (ok) wbSyncView(true); return !!ok; },
    unpinById: function (id) { removePin(String(id || '')); wbSyncView(true); return true; },
    openById: function (id) { var e = findEntry(String(id || '')); if (!e) return false; openEntry(e.id, 'list'); return true; },
    refresh: function () { wbSyncView(true); return true; }
  };

  function wbInit() {
    try { wbApplyConciseClass(); } catch (_) {}
    wbSyncView();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wbInit);
  else wbInit();
  setTimeout(function () { wbSyncView(); }, 400);
})();
