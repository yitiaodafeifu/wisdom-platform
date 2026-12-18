/* ==========================================================================
   模块中心：我的自定义模块 / 职业推荐 / 生活推荐 + 添加前预览
   - 数据全部复用现有 WisdomData / 云端扩展桥接 / 模块管理状态，不新增第二套模块存储
   - 预览只读，不写入 enabledModules / moduleOrder / customModules / 历史记录
   ========================================================================== */
(function () {
  'use strict';
  var STORE_KEY = 'wisdom_module_center_v1';
  var MAX_NAME = 24;
  var activeTab = 'custom';
  var view = 'hub';
  var discoverTab = 'career';
  var mineFilter = 'all';
  var customType = 'habit';
  var menuModuleId = '';
  var viewScroll = {};
  var lifeNeed = '';
  var customName = '';
  var customDesc = '';
  var customMsg = '';
  var customMsgKind = '';
  var previewState = null;
  var previewTrigger = null;
  var previewScrollY = 0;
  var editState = null;
  var editTrigger = null;
  var liveMsg = '';
  var customSearch = '';
  var lastCreated = null;
  var deleteState = null;
  var deleteTrigger = null;
  var toolInput = '';
  var toolDraft = null;
  var toolPreviewEntries = [];
  var toolPreviewMode = 'create';
  var toolOriginalText = '';
  var toolPreviewError = '';
  var toolCreating = false;
  var toolCreatedDraftId = '';
  var toolPreviewScrollY = 0;
  var toolCoreApi = null;
  var toolAdjustId = '';
  var toolAdjustBase = null;
  var toolAdjustOldTool = null;
  var toolAdjustEntries = [];
  var toolAdjustName = '';
  var toolAdjustChanges = [];
  var lastOwner = '';
  var moduleReturnCtx = null;
  var TOOL_EXAMPLES = [
    '每天背单词，还想复习老忘的词',
    '记练了多久、哪段卡住、下次练什么',
    '年底前存三万元',
    '练琴时记下卡住的段落和下次要练什么',
    '每天早晚喂猫粮并换水'
  ];

  var BUILTIN_META = {
    weather: { purpose: '查看今日天气、温度与穿衣/出行参考。', scenarios: '出门前、通勤前快速确认天气。', fields: ['当前天气与温度', '逐小时天气趋势', '城市与定位'], actions: ['刷新天气', '切换城市'], sample: ['今日多云 22°C，傍晚有微风（示例）'], reads: '读取你保存的天气城市设置；仅在打开模块时请求天气数据。' },
    meals: { purpose: '记录每天三餐并获取简单饮食建议。', scenarios: '不知道吃什么、想回顾今天吃了什么。', fields: ['早/午/晚餐记录', '饮食偏好', '今日饮食概览'], actions: ['记录一餐', '生成今日建议'], sample: ['午餐：番茄鸡蛋面 + 青菜（示例）'], reads: '读取本机已有的三餐记录与饮食偏好（仅打开模块时展示）。' },
    fitness: { purpose: '记录健身训练并查看简单运动建议。', scenarios: '日常锻炼、久坐后活动一下。', fields: ['今日训练记录', '训练时长/部位', '近期变化'], actions: ['记录训练', '查看建议'], sample: ['15 分钟肩颈拉伸（示例）'], reads: '读取本机已有的健身记录（仅打开模块时展示）。' },
    sports: { purpose: '记录运动与跑步数据。', scenarios: '散步、跑步、球类等日常运动。', fields: ['运动项目与时长', '跑步距离/配速', '历史运动'], actions: ['记录运动', '开始跑步'], sample: ['快走 30 分钟（示例）'], reads: '读取本机已有的运动与跑步记录（仅打开模块时展示）。' },
    sleep: { purpose: '记录睡眠时间与作息感受。', scenarios: '想了解近期睡得好不好、调整作息。', fields: ['入睡/起床时间', '睡眠时长与感受', '近期睡眠趋势'], actions: ['记录昨晚睡眠', '查看趋势'], sample: ['昨晚 23:30 入睡，约 7 小时（示例）'], reads: '读取本机已有的睡眠记录（仅打开模块时展示）。' },
    period: { purpose: '记录生理期日期与身体感受。', scenarios: '经期记录、周期预估与自我照顾提醒。', fields: ['经期开始日期', '症状与备注', '周期概览'], actions: ['记录经期', '查看周期'], sample: ['经期第 1 天，轻微不适（示例）'], reads: '读取本机已有的生理期记录；默认不发送给云端模型。' },
    medicine: { purpose: '记录服药与用药提醒。', scenarios: '按时吃药、查看今天是否已服。', fields: ['药品名称与用法', '今日服药打卡', '服药记录'], actions: ['添加药品', '今日打卡'], sample: ['维生素 D · 早餐后 1 粒（示例）'], reads: '读取本机已有的用药记录（仅打开模块时展示）。' },
    tasks: { purpose: '管理待办事项与完成进度。', scenarios: '把今天要做的事列清楚、逐项完成。', fields: ['待办标题', '优先级与截止时间', '完成状态'], actions: ['新增待办', '勾选完成'], sample: ['完成今天最重要的一件事（示例）'], reads: '读取本机已有的待办与完成状态（仅打开模块时展示）。' },
    memo: { purpose: '随手记录便签、想法与备忘。', scenarios: '临时记下灵感、电话号码或提醒自己的话。', fields: ['便签内容', '记录时间', '历史便签'], actions: ['新建便签', '编辑/删除'], sample: ['记得周日给家里打电话（示例）'], reads: '读取本机已有的备忘录（仅打开模块时展示）。' },
    work: { purpose: '管理课表、课程与工作学习安排。', scenarios: '查看今天有哪些课/学习时段。', fields: ['课程名称与时间', '今日课程安排', '周课表'], actions: ['添加课程', '查看今日安排'], sample: ['上午 9:00 高等数学（示例）'], reads: '读取本机已有的课表与课程安排（仅打开模块时展示）。' },
    wardrobe: { purpose: '记录穿搭与衣橱灵感。', scenarios: '出门前搭配衣服、记录今天穿了什么。', fields: ['今日穿搭', '衣物单品', '历史搭配'], actions: ['记录今日穿搭', '管理衣橱'], sample: ['白衬衫 + 牛仔裤（示例）'], reads: '读取本机已有的衣橱与穿搭记录（仅打开模块时展示）。' },
    entertainment: { purpose: '记录休闲娱乐与放松时间。', scenarios: '平衡工作与休息，记下让你放松的事。', fields: ['娱乐项目', '时长/感受', '近期记录'], actions: ['记录放松时间', '查看历史'], sample: ['看一集喜欢的纪录片，30 分钟（示例）'], reads: '读取本机已有的娱乐记录（仅打开模块时展示）。' }
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function D() { return window.WisdomData || {}; }
  function bridge() { return window.__wrWorkbenchBridge || {}; }
  function appB() { return window.__wrModuleSettingsBridge || {}; }
  function wbB() { return window.__wrWorkbench || {}; }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); else if (bridge().toast) bridge().toast(msg); } catch (_) {} }
  function readStore() {
    try {
      var o = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {};
      if (!Array.isArray(o.ignored)) o.ignored = [];
      if (!Array.isArray(o.later)) o.later = [];
      if (typeof o.lifeNeed !== 'string') o.lifeNeed = '';
      return o;
    } catch (_) { return { ignored: [], later: [], lifeNeed: '' }; }
  }
  function writeStore(o) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ ignored: o.ignored || [], later: o.later || [], lifeNeed: o.lifeNeed || '' })); } catch (_) {}
  }
  function stateNow() {
    var s = appB().get ? appB().get() : null;
    return s || { occupationId: 'office', occupationChosen: false, enabled: {}, order: [], registry: [], customModules: [] };
  }
  function templates() {
    var t = bridge().templates;
    return Array.isArray(t) ? t.slice() : [];
  }
  function installedMap(st) {
    var map = {};
    (st.customModules || []).forEach(function (c) { if (c && c.name) map[String(c.name).trim().toLowerCase()] = c; });
    return map;
  }
  function findInstalledTemplate(tpl, st) {
    var map = installedMap(st || stateNow());
    return map[String(tpl && tpl.name || '').trim().toLowerCase()] || null;
  }
  function occName(st) {
    var preset = D().getOccupationPreset ? D().getOccupationPreset(st.occupationId || 'office') : { name: '上班族' };
    return preset ? preset.name : '上班族';
  }
  function customNameExists(name, st) {
    var lower = String(name || '').trim().toLowerCase();
    if (!lower) return false;
    if ((st.customModules || []).some(function (c) { return c && String(c.name || '').trim().toLowerCase() === lower; })) return true;
    return (D().MODULE_REGISTRY || []).some(function (m) { return String(m.name || '').trim().toLowerCase() === lower; });
  }

  /* ---------------- 本地推荐（复用 HUB_TEMPLATES + 画像评分，无网络也可用） ---------------- */
  function rankedScoreMap() {
    var map = {};
    try {
      if (typeof bridge().hubRecommendedAll === 'function') {
        (bridge().hubRecommendedAll(40) || []).forEach(function (x) { if (x && x.tpl) map[x.tpl.id] = x.score || 0; });
      }
    } catch (_) {}
    return map;
  }
  function careerRecommendations(st) {
    var all = templates();
    var preset = D().getOccupationPreset ? D().getOccupationPreset(st.occupationId || 'office') : { id: 'office', name: '上班族' };
    var occId = preset && preset.id ? preset.id : 'office';
    var list = all.filter(function (t) {
      if (!t || !t.careerRoles || !t.careerRoles.length) return false;
      if (t.careerRoles.indexOf(occId) >= 0) return true;
      if (occId === 'other') return t.careerRoles.indexOf('office') >= 0 && (t.id === 'daily_plan' || t.id === 'weekly_review');
      return false;
    });
    var scores = rankedScoreMap();
    return list.map(function (t) {
      return {
        tpl: t,
        score: scores[t.id] || 0,
        reason: '适合当前职业「' + occName(st) + '」'
      };
    }).sort(function (a, b) { return (b.score - a.score) || String(a.tpl.name).localeCompare(String(b.tpl.name)); });
  }
  function lifeRecommendations(need) {
    var all = templates().filter(function (t) { return t && t.category !== '职业'; });
    var profile = {};
    try { profile = typeof bridge().hubProfile === 'function' ? (bridge().hubProfile() || {}) : {}; } catch (_) { profile = {}; }
    var profileText = [].concat(profile.goals || [], profile.constraints || [], profile.tools || []).join(' ');
    var q = String(need || '').trim();
    var scores = rankedScoreMap();
    var rows = all.map(function (t) {
      var keywords = Array.isArray(t.keywords) ? t.keywords : [];
      var qHits = [], pHits = [];
      function collect(src, out) {
        var s = String(src || '').toLowerCase();
        if (!s) return;
        keywords.forEach(function (k) {
          var kw = String(k || '').toLowerCase();
          if (kw && s.indexOf(kw) >= 0 && out.indexOf(kw) < 0) out.push(kw);
        });
      }
      collect(q, qHits); collect(profileText, pHits);
      var score = scores[t.id] || 0;
      var qScore = 0;
      if (q) {
        var ql = q.toLowerCase();
        var lname = String(t.name || '').toLowerCase();
        if (ql.indexOf(lname) >= 0 || lname.indexOf(ql) >= 0) qScore += 4;
        keywords.forEach(function (k) { if (ql.indexOf(String(k).toLowerCase()) >= 0) qScore += 3; });
        qScore += qHits.length * 2;
      }
      return { tpl: t, score: score + qScore, qScore: qScore, hits: q ? qHits : pHits };
    });
    if (q) rows = rows.filter(function (r) { return r.qScore > 0; });
    rows.sort(function (a, b) { return (b.score - a.score) || String(a.tpl.name).localeCompare(String(b.tpl.name)); });
    return rows.map(function (r) {
      var reason;
      if (q && r.hits.length) reason = '根据你的需求「' + q + '」匹配：' + r.hits.slice(0, 3).join('、');
      else if (q) reason = '根据你的需求「' + q + '」找到的生活模块';
      else if (r.hits.length) reason = '贴合你的生活目标 / 习惯：' + r.hits.slice(0, 3).join('、');
      else reason = '可作为日常习惯记录';
      return { tpl: r.tpl, reason: reason, score: r.score };
    });
  }

  /* ---------------- 预览数据构建（只读，不写任何存储） ---------------- */
  function buildTemplatePreview(tpl, sourceLabel) {
    var D0 = D();
    var plan = null;
    try { plan = D0.buildCustomModulePlan ? D0.buildCustomModulePlan({ name: tpl.name, category: 'auto', extra: tpl.desc || '', userGoal: tpl.desc || tpl.name }) : null; } catch (_) { plan = null; }
    var tasks = (plan && Array.isArray(plan.tasks) ? plan.tasks : []).slice(0, 4).map(function (t) { return String(t.title || '') + (t.amountOrDuration ? ' · ' + t.amountOrDuration : ''); }).filter(Boolean);
    var samples = tasks.length ? tasks : ['今日建议：' + (tpl.desc || '按你的节奏完成一次打卡')];
    var fields = ['首页/模块入口', '今日建议与打卡按钮', '记录输入框（写下今天的情况）', '历史记录（只保存在本机）'];
    if (plan && Array.isArray(plan.metrics) && plan.metrics.length) {
      plan.metrics.slice(0, 3).forEach(function (m) { if (m && (m.label || m.name)) fields.push('统计：' + (m.label || m.name)); });
    }
    return {
      kind: 'template',
      tplId: tpl.id,
      tpl: tpl,
      name: tpl.name,
      icon: tpl.icon || '✨',
      category: tpl.category || '推荐',
      source: sourceLabel || '本地推荐模板',
      purpose: tpl.desc || '帮助你记录并推进这件事。',
      scenarios: '当你需要记录、打卡或回顾「' + tpl.name + '」时使用。',
      fields: fields,
      actions: ['打卡 / 记录一次', '查看本地生成的今日建议', '回顾历史记录（仅本机）'],
      samples: samples,
      sampleNote: '示例内容，不会写入你的记录',
      reads: '示例预览不读取你的个人历史记录；只有你点击「添加此模块」后，才新增这个模块并保存你之后的打卡/记录，不会覆盖已有模块。'
    };
  }
  function buildBuiltinPreview(reg) {
    var meta = BUILTIN_META[reg.id] || {
      purpose: '内置模块：' + reg.name,
      scenarios: '在首页或模块页打开使用。',
      fields: ['模块入口', '记录与查看区域'],
      actions: ['打开模块', '记录/查看'],
      sample: [reg.name + '示例记录（示例）'],
      reads: '读取本机已有的「' + reg.name + '」相关记录（仅打开模块时展示）。'
    };
    return {
      kind: 'builtin',
      builtinId: reg.id,
      name: reg.name,
      icon: reg.icon || 'star',
      category: reg.group === 'health' ? '健康分组' : '日常分组',
      source: '内置模块',
      purpose: meta.purpose,
      scenarios: meta.scenarios,
      fields: meta.fields,
      actions: meta.actions,
      samples: meta.sample,
      sampleNote: '示例内容，不会写入你的记录',
      reads: meta.reads
    };
  }
  function buildCustomPreview(payload) {
    var name = String(payload.name || '').trim();
    var extra = String(payload.extra || '').trim();
    var mtype = payload.moduleType || 'habit';
    var D0 = D();
    var tpl = null;
    try { tpl = D0.findCustomModuleTemplate ? D0.findCustomModuleTemplate(name + ' ' + extra) : null; } catch (_) { tpl = null; }
    var enough = true;
    var plan = null;
    if (!extra && !tpl) {
      enough = false;
    } else {
      try { plan = D0.buildCustomModulePlan ? D0.buildCustomModulePlan({ name: name, category: 'auto', extra: extra, userGoal: extra || name }) : null; } catch (_) { plan = null; }
    }
    var tasks = (plan && Array.isArray(plan.tasks) ? plan.tasks : []).slice(0, 4).map(function (t) { return String(t.title || '') + (t.amountOrDuration ? ' · ' + t.amountOrDuration : ''); }).filter(Boolean);
    var samples;
    if (!enough) {
      samples = ['空白模板：今日打卡 + 记录输入框（没有足够描述，不编造默认内容）'];
    } else {
      samples = tasks.length ? tasks : ['每日打卡 + 记录输入框'];
    }
    var rawCat = (plan && plan.category) || (tpl && tpl.category) || '';
    var catLabel = enough && rawCat && !/^(auto|其他|通用|通用规划)$/.test(String(rawCat)) ? rawCat : '自定义';
    var typeName = typeLabel(mtype);
    var purpose = enough ? (String((plan && (plan.subtitle || plan.cardReason)) || '').trim() || ('记录并管理「' + name + '」')) : '空白自定义模板：按你的步骤和记录自行填写，不编造默认内容。';
    return {
      kind: 'custom',
      name: name,
      extra: extra,
      moduleType: mtype,
      typeName: typeName,
      existing: !!payload.existing,
      icon: (plan && plan.icon) || (tpl && tpl.icon) || 'star',
      category: catLabel,
      source: '我的自定义模块',
      purpose: purpose,
      scenarios: extra ? ('按你的描述：' + extra) : '用来记录和追踪你关心的习惯或事情。',
      fields: ['模块入口卡片（首页 / 我的模块）', enough ? '今日建议或步骤（由现有本地规则生成）' : '空白模板（不自动生成内容）', mtype === 'list' ? '清单条目与勾选' : '打卡按钮 / 记录输入框', '历史记录与统计（只保存在本机）'],
      actions: mtype === 'plan' || mtype === 'study' ? ['查看步骤', '打卡 / 记录进度', '查看历史'] : ['打卡', '填写记录', '查看最近 14 天'],
      samples: samples,
      sampleFields: ['日期', mtype === 'list' ? '条目' : '记录内容', '时长 / 备注'],
      sampleRecords: ['2026-01-01 · 完成「' + name + '」20 分钟 · 状态良好（示例）', '2026-01-02 · 已打卡 · 备注：继续保持（示例）'],
      stats: '最近 14 天完成次数、连续天数与最近记录；只统计你之后在模块中的真实操作。',
      sampleNote: '这是预览示例，不会写入真实记录',
      reads: '不读取已有历史记录；创建后只新增这个自定义模块，不会修改或覆盖其他模块与旧记录。'
    };
  }

  /* ---------------- 预览 / 编辑弹层 ---------------- */
  function removePreview() {
    var old = document.getElementById('mc-preview-mask');
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }
  function closePreview() {
    previewState = null;
    removePreview();
    try { if (previewTrigger && previewTrigger.isConnected && previewTrigger.focus) previewTrigger.focus({ preventScroll: true }); } catch (_) {}
    try { window.scrollTo(0, previewScrollY || 0); } catch (_) {}
  }
  function openPreview(kind, data, trigger) {
    previewTrigger = trigger || document.activeElement;
    try { previewScrollY = window.scrollY || 0; } catch (_) { previewScrollY = 0; }
    if (kind === 'template') previewState = buildTemplatePreview(data.tpl, data.sourceLabel);
    else if (kind === 'builtin') previewState = buildBuiltinPreview(data.reg);
    else if (kind === 'custom') previewState = buildCustomPreview(data);
    else previewState = null;
    renderPreview();
  }
  function previewItemHtml(title, list) {
    return '<section class="mc-pv-section"><h3>' + esc(title) + '</h3><ul>' + (list || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></section>';
  }
  function renderPreview() {
    if (!previewState) return;
    removePreview();
    var p = previewState;
    var st = stateNow();
    var installed = null;
    if (p.kind === 'template') installed = findInstalledTemplate(p.tpl || { id: p.tplId, name: p.name }, st);
    var isIgnored = p.kind === 'template' && (readStore().ignored.indexOf(p.tplId) >= 0 || readStore().later.indexOf(p.tplId) >= 0);
    var actionsHtml = '';
    if (p.kind === 'custom') {
      actionsHtml = p.existing
        ? '<button type="button" class="glass-btn mc-pv-primary" data-mc-pv-close>返回</button>'
        : '<button type="button" class="glass-btn accent mc-pv-primary" data-mc-pv-create>创建此模块</button>' +
          '<button type="button" class="glass-btn" data-mc-pv-close>返回修改</button>';
    } else if (p.kind === 'builtin') {
      actionsHtml = '<button type="button" class="glass-btn accent mc-pv-primary" data-mc-pv-open-builtin="' + esc(p.builtinId) + '">打开模块</button>' +
        '<button type="button" class="glass-btn" data-mc-pv-close>返回</button>';
    } else if (installed) {
      actionsHtml = '<button type="button" class="glass-btn accent mc-pv-primary" data-mc-pv-open-entry="custom:' + esc(installed.id) + '">打开模块</button>' +
        '<button type="button" class="glass-btn" data-mc-pv-close>返回</button>';
    } else {
      actionsHtml = '<button type="button" class="glass-btn accent mc-pv-primary" data-mc-pv-add="' + esc(p.tplId) + '">添加此模块</button>' +
        '<button type="button" class="glass-btn" data-mc-pv-close>返回</button>';
    }
    var mask = document.createElement('div');
    mask.id = 'mc-preview-mask';
    mask.className = 'mc-mask';
    mask.innerHTML =
      '<div class="mc-modal mc-preview-modal" role="dialog" aria-modal="true" aria-labelledby="mc-preview-title" tabindex="-1">' +
        '<div class="mc-modal-head">' +
          '<div><h2 id="mc-preview-title" class="mc-modal-title">预览：' + esc(p.name) + '</h2>' +
            '<div class="mc-modal-sub">先看清楚，再决定是否添加</div></div>' +
          '<button type="button" class="mc-x-btn" data-mc-pv-close aria-label="关闭预览">×</button>' +
        '</div>' +
        '<div class="mc-modal-body">' +
          '<div class="mc-pv-tags"><span class="mc-tag mc-tag-source">来源：' + esc(p.source) + '</span>' +
            (p.kind === 'custom' ? '<span class="mc-tag">模块类型：' + esc(p.typeName || '打卡习惯') + '</span>' : '') +
            '<span class="mc-tag">类别：' + esc(p.category) + '</span>' +
            (installed ? '<span class="mc-tag mc-tag-added">已添加</span>' : (isIgnored ? '<span class="mc-tag mc-tag-ignored">已忽略</span>' : '')) + '</div>' +
          '<section class="mc-pv-section"><h3>模块用途</h3><p>' + esc(p.purpose) + '</p>' +
            '<p class="mc-pv-scene">' + esc(p.scenarios) + '</p></section>' +
          previewItemHtml(p.kind === 'custom' ? '创建后可能出现的主要区域' : '添加后包含的主要区域与字段', p.fields) +
          (p.kind === 'custom'
            ? '<section class="mc-pv-section"><h3>核心操作预览（与正式详情同一组件）</h3><div id="mc-preview-core"></div></section>' +
              previewItemHtml('示例字段', p.sampleFields || []) +
              previewItemHtml('示例记录', p.sampleRecords || []) +
              '<section class="mc-pv-section"><h3>可能的统计方式</h3><p>' + esc(p.stats || '') + '</p></section>'
            : previewItemHtml('可执行的操作', p.actions)) +
          '<section class="mc-pv-section mc-pv-sample"><div class="mc-pv-sample-head"><h3>' + (p.kind === 'custom' ? '示例内容' : '示例预览') + '</h3><span class="mc-sample-badge">' + (p.kind === 'custom' ? '预览示例 · 不会保存' : '示例预览 · 不会保存') + '</span></div>' +
            '<ul>' + (p.samples || []).map(function (x) { return '<li>' + esc(x) + ' <span class="mc-sample-mark">（示例）</span></li>'; }).join('') + '</ul>' +
            '<p class="mc-pv-note">' + esc(p.sampleNote || '示例内容，不会写入你的记录') + '</p></section>' +
          '<section class="mc-pv-section"><h3>会读取 / 使用哪些数据</h3><p>' + esc(p.reads) + '</p></section>' +
        '</div>' +
        '<div class="mc-modal-foot">' + actionsHtml + '</div>' +
      '</div>';
    document.body.appendChild(mask);
    if (p.kind === 'custom' && CT()) {
      try {
        var pTool = null;
        if (p.existing) {
          // 已有模块只读预览：若已有配置则使用其示例；否则由名称描述生成只读示例
          var stNow = stateNow();
          var cmEx = (stNow.customModules || []).filter(function (c) { return c && c.name === p.name; })[0];
          if (cmEx && cmEx.tool && Number(cmEx.tool.version) === 2) pTool = CT().normalizeTool(cmEx.tool);
        }
        if (!pTool) {
          var genP = CT().generateDraft((p.name || '') + ' ' + (p.extra || ''));
          if (genP && genP.ok) pTool = genP.tool;
        }
        if (pTool) {
          p.toolPreview = pTool;
          var coreHost = $('#mc-preview-core', mask);
          if (coreHost) CT().mount(coreHost, { mode: 'preview', preview: true, tool: pTool, entries: CT().sampleEntries(pTool) });
        }
      } catch (err) { try { console.error(err); } catch (_) {} }
    }
    mask.addEventListener('click', function (e) { if (e.target === mask) closePreview(); });
    setTimeout(function () {
      try {
        var focusEl = mask.querySelector('.mc-pv-primary') || mask.querySelector('[data-mc-pv-close]');
        if (focusEl) focusEl.focus();
      } catch (_) {}
    }, 20);
  }

  function removeEdit() {
    var old = document.getElementById('mc-edit-mask');
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }
  function closeEdit() {
    editState = null;
    removeEdit();
    try { if (editTrigger && editTrigger.isConnected && editTrigger.focus) editTrigger.focus(); } catch (_) {}
  }
  function openEdit(cm, trigger) {
    editState = { id: cm.id, name: cm.name, extra: cm.goalInput || '', error: '' };
    editTrigger = trigger || document.activeElement;
    renderEdit();
  }
  function renderEdit() {
    if (!editState) return;
    removeEdit();
    var mask = document.createElement('div');
    mask.id = 'mc-edit-mask';
    mask.className = 'mc-mask';
    mask.innerHTML =
      '<div class="mc-modal" role="dialog" aria-modal="true" aria-labelledby="mc-edit-title">' +
        '<div class="mc-modal-head"><div><h2 id="mc-edit-title" class="mc-modal-title">编辑模块</h2><div class="mc-modal-sub">修改名称与补充描述，历史记录会完整保留</div></div>' +
          '<button type="button" class="mc-x-btn" data-mc-edit-close aria-label="关闭编辑">×</button></div>' +
        '<div class="mc-modal-body">' +
          '<label class="mc-label" for="mc-edit-name">模块名称</label>' +
          '<input class="glass-input mc-input" id="mc-edit-name" value="' + esc(editState.name) + '" autocomplete="off" />' +
          '<label class="mc-label" for="mc-edit-extra">补充描述（可选）</label>' +
          '<input class="glass-input mc-input" id="mc-edit-extra" value="' + esc(editState.extra) + '" placeholder="例如：每天 15 分钟 / 睡前完成" autocomplete="off" />' +
          '<div class="mc-form-msg ' + (editState.error ? 'error' : '') + '" id="mc-edit-msg" role="alert">' + esc(editState.error || '') + '</div>' +
        '</div>' +
        '<div class="mc-modal-foot"><button type="button" class="glass-btn accent" data-mc-edit-save>保存修改</button><button type="button" class="glass-btn" data-mc-edit-close>返回</button></div>' +
      '</div>';
    document.body.appendChild(mask);
    var nameInp = $('#mc-edit-name', mask);
    setTimeout(function () { try { if (nameInp) { nameInp.focus(); nameInp.select && nameInp.select(); } } catch (_) {} }, 20);
    mask.addEventListener('click', function (e) { if (e.target === mask) closeEdit(); });
  }

  function removeDelete() {
    var old = document.getElementById('mc-delete-mask');
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }
  function closeDelete() {
    deleteState = null;
    removeDelete();
    try { if (deleteTrigger && deleteTrigger.isConnected && deleteTrigger.focus) deleteTrigger.focus(); } catch (_) {}
  }
  function openDelete(cm, trigger) {
    deleteState = { id: cm.id, name: cm.name };
    deleteTrigger = trigger || document.activeElement;
    renderDelete();
  }
  function renderDelete() {
    if (!deleteState) return;
    removeDelete();
    var mask = document.createElement('div');
    mask.id = 'mc-delete-mask';
    mask.className = 'mc-mask';
    mask.innerHTML =
      '<div class="mc-modal mc-delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="mc-delete-title" aria-describedby="mc-delete-desc">' +
        '<div class="mc-modal-head"><div><h2 id="mc-delete-title" class="mc-modal-title">删除「' + esc(deleteState.name) + '」？</h2>' +
          '<div class="mc-modal-sub">需要再次确认</div></div>' +
          '<button type="button" class="mc-x-btn" data-mc-delete-close aria-label="关闭删除确认">×</button></div>' +
        '<div class="mc-modal-body"><p class="mc-delete-desc" id="mc-delete-desc">删除后会移除这个自定义模块，以及它的打卡与历史记录，且无法恢复；其他模块与数据不会受影响。</p>' +
          '<p class="mc-delete-tip">如果只想让首页不再显示入口，请点「取消」，然后使用模块上的「隐藏」——隐藏不会删除任何数据。</p></div>' +
        '<div class="mc-modal-foot"><button type="button" class="glass-btn mc-danger-btn" data-mc-delete-confirm>确认删除</button>' +
          '<button type="button" class="glass-btn accent" data-mc-delete-close>取消</button></div>' +
      '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', function (e) { if (e.target === mask) closeDelete(); });
    setTimeout(function () { try { var c = mask.querySelector('[data-mc-delete-close]'); if (c) c.focus(); } catch (_) {} }, 20);
  }

  /* ---------------- 渲染模块中心（入口式一级 + 二级页面） ---------------- */
  var CUSTOM_TYPES = [
    { key: 'habit', label: '打卡习惯' },
    { key: 'plan', label: '计划目标' },
    { key: 'record', label: '日常记录' },
    { key: 'list', label: '清单管理' },
    { key: 'study', label: '学习/工作' },
    { key: 'other', label: '其他' }
  ];
  function typeLabel(key) {
    var found = CUSTOM_TYPES.find(function (t) { return t.key === key; });
    return found ? found.label : '打卡习惯';
  }
  function svgIcon(name) {
    var common = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
    var paths = {
      plus: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v8M8 12h8"/>',
      layers: '<path d="m12 4 8 4-8 4-8-4 8-4Z"/><path d="m4 12 8 4 8-4"/><path d="m4 16 8 4 8-4"/>',
      compass: '<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>',
      grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
      back: '<path d="m14.5 5-7 7 7 7"/>',
      search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'
    };
    return '<svg class="mc-svg" ' + common + ' aria-hidden="true">' + (paths[name] || paths.grid) + '</svg>';
  }
  function sourceTag(source) {
    return '<span class="mc-tag mc-tag-source">' + esc(source) + '</span>';
  }
  function recCardHtml(r, kind) {
    var tpl = r.tpl;
    var st = stateNow();
    var installed = findInstalledTemplate(tpl, st);
    var store = readStore();
    var ignored = store.ignored.indexOf(tpl.id) >= 0;
    var later = store.later.indexOf(tpl.id) >= 0;
    var status = installed ? 'added' : (ignored ? 'ignored' : (later ? 'later' : 'new'));
    var statusLabel = status === 'added' ? '已添加' : (status === 'ignored' ? '已忽略' : (status === 'later' ? '稍后再说' : '未添加'));
    var source = kind === 'career' ? '当前职业推荐' : (kind === 'interest' ? '兴趣 / 目标推荐' : '生活需求推荐');
    var buttons = '';
    buttons += '<button type="button" class="glass-btn mc-small-btn" data-mc-preview-template="' + esc(tpl.id) + '" data-mc-preview-kind="' + kind + '">预览</button>';
    if (status === 'added') {
      buttons += '<button type="button" class="glass-btn accent mc-small-btn" data-mc-open-template="' + esc(tpl.id) + '">打开模块</button>';
    } else if (status === 'new') {
      buttons += '<button type="button" class="glass-btn accent mc-small-btn" data-mc-add-template="' + esc(tpl.id) + '">添加</button>';
      buttons += '<button type="button" class="mini-chip-btn mc-rec-more" data-mc-ignore-template="' + esc(tpl.id) + '">忽略</button>';
    } else {
      buttons += '<button type="button" class="mini-chip-btn" data-mc-restore-template="' + esc(tpl.id) + '">恢复推荐</button>';
    }
    return '<article class="mc-rec-card" data-mc-rec-card="' + esc(tpl.id) + '" data-status="' + status + '">' +
      '<div class="mc-rec-head">' +
        '<span class="mc-rec-icon" aria-hidden="true">' + esc(tpl.icon || '✨') + '</span>' +
        '<div class="mc-rec-main"><div class="mc-rec-title">' + esc(tpl.name) + '</div>' +
          '<div class="mc-rec-tags">' + sourceTag(source) + '<span class="mc-tag">' + esc(tpl.category || '推荐') + '</span>' +
            '<span class="mc-tag mc-tag-status mc-tag-' + status + '">' + statusLabel + '</span></div></div>' +
      '</div>' +
      '<p class="mc-rec-desc">' + esc(tpl.desc || '') + '</p>' +
      '<p class="mc-rec-why"><span class="mc-rec-why-label">推荐来源：</span>' + esc(source) + (r.reason ? (' · ' + esc(r.reason)) : '') + '</p>' +
      '<div class="mc-rec-actions">' + buttons + '</div>' +
    '</article>';
  }
  function customModuleList(st) {
    return (st.customModules || []).map(function (cm, idx) {
      var token = 'custom:' + cm.id;
      var hiddenList = st.hiddenModules || [];
      var isHidden = hiddenList.indexOf(token) >= 0 || hiddenList.indexOf(cm.id) >= 0;
      return {
        key: 'custom:' + cm.id, kind: 'custom', ref: cm.id, idx: idx,
        name: cm.name, desc: cm.goalInput || cm.conclusion || '自定义打卡 / 记录模块',
        icon: cm.icon || 'star', color: cm.color || '#0E7490',
        hidden: isHidden, statusText: isHidden ? '已隐藏' : '已启用'
      };
    });
  }
  function builtinModuleList(st) {
    var reg = st.registry || [];
    var order = st.order || [];
    var ordered = [];
    order.forEach(function (id) { var r = reg.find(function (x) { return x.id === id; }); if (r && ordered.indexOf(r) < 0) ordered.push(r); });
    reg.forEach(function (r) { if (ordered.indexOf(r) < 0) ordered.push(r); });
    return ordered.map(function (m, idx) {
      var en = !!(st.enabled && st.enabled[m.id]);
      var meta = BUILTIN_META[m.id] || {};
      return {
        key: 'builtin:' + m.id, kind: 'builtin', ref: m.id, idx: idx,
        name: m.name, desc: meta.purpose || (m.group === 'health' ? '健康分组内置模块' : '日常分组内置模块'),
        icon: m.icon || 'star', color: m.color || '#0E7490',
        hidden: !en, statusText: en ? '已启用' : '已隐藏'
      };
    });
  }
  function allUserModules(st) {
    return customModuleList(st).concat(builtinModuleList(st));
  }
  function filteredMineModules(st) {
    var list = allUserModules(st);
    var q = String(customSearch || '').trim().toLowerCase();
    return list.filter(function (it) {
      if (mineFilter === 'enabled' && it.hidden) return false;
      if (mineFilter === 'hidden' && !it.hidden) return false;
      if (mineFilter === 'custom' && it.kind !== 'custom') return false;
      if (mineFilter === 'builtin' && it.kind !== 'builtin') return false;
      if (q && (it.name + ' ' + it.desc).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  function mineRowHtml(it) {
    return '<div class="mc-mine-row-wrap" data-mc-mine-id="' + esc(it.key) + '" data-kind="' + it.kind + '" data-hidden="' + (it.hidden ? '1' : '0') + '">' +
      '<button type="button" class="mc-mine-row" data-mc-mine-open="' + esc(it.key) + '" aria-label="' + esc(it.name + '，' + it.statusText + '，打开模块详情') + '">' +
        '<span class="mc-mine-icon" aria-hidden="true">' + (it.kind === 'builtin' ? esc(it.name.slice(0, 1)) : '✦') + '</span>' +
        '<span class="mc-mine-main"><span class="mc-mine-title">' + esc(it.name) + '</span>' +
          '<span class="mc-mine-desc">' + esc(it.desc) + '</span>' +
          '<span class="mc-mine-meta">' + (it.kind === 'builtin' ? '内置模块' : '自定义模块') + ' · ' + esc(it.statusText) + '</span></span>' +
        '<span class="mc-mine-arrow" aria-hidden="true">›</span>' +
      '</button>' +
      '<button type="button" class="mc-more-btn" data-mc-menu-open="' + esc(it.key) + '" aria-label="更多操作：' + esc(it.name) + '" title="更多操作">⋯</button>' +
    '</div>';
  }
  function mineRowsHtml(st) {
    var list = filteredMineModules(st);
    if (!allUserModules(st).length) return '<div class="mc-empty">还没有模块，去「创建自定义模块」新建一个吧。</div>';
    if (!list.length) return '<div class="mc-empty">没有找到匹配的模块，试试更换筛选或清空搜索。</div>';
    return list.map(mineRowHtml).join('');
  }
  function renderMineRowsOnly() {
    var st = stateNow();
    var list = document.getElementById('mc-mine-list');
    if (list) list.innerHTML = mineRowsHtml(st);
    var clear = document.getElementById('mc-custom-search-clear');
    if (clear) clear.hidden = !customSearch;
    var inp = document.getElementById('mc-custom-search');
    if (inp && inp.value !== customSearch) inp.value = customSearch;
    var count = document.getElementById('mc-mine-count');
    if (count) count.textContent = String(filteredMineModules(st).length);
  }
  function careerPanelHtml(st) {
    var recs = careerRecommendations(st);
    var preset = D().getOccupationPreset ? D().getOccupationPreset(st.occupationId || 'office') : { name: '上班族' };
    var cards = recs.length ? recs.map(function (r) { return recCardHtml(r, 'career'); }).join('') :
      '<div class="mc-empty">当前职业还没有匹配的本地职业模板。<button type="button" class="mini-chip-btn" data-mc-open-create>创建自定义模块</button></div>';
    return '<div class="mc-occ-bar">' +
        '<div class="mc-occ-info"><span class="mc-occ-label">当前职业</span><strong class="mc-occ-name">' + esc(preset && preset.name || '上班族') + '</strong></div>' +
        '<div class="mc-occ-actions">' +
          '<button type="button" class="glass-btn mc-small-btn" data-mc-change-occupation>更换职业 / 编辑职业</button>' +
          '<button type="button" class="glass-btn mc-small-btn" data-mc-open-hub>职业画像</button>' +
        '</div>' +
      '</div>' +
      '<p class="mc-panel-note">来源：当前职业的本地模板；只有点击「添加」或预览里的「添加此模块」后才会加入。</p>' +
      '<div class="mc-rec-list">' + cards + '</div>';
  }
  function lifePanelHtml() {
    var need = lifeNeed || readStore().lifeNeed || '';
    var recs = lifeRecommendations(need);
    var cards = recs.length ? recs.map(function (r) { return recCardHtml(r, 'life'); }).join('') :
      '<div class="mc-empty">没有匹配到合适的本地生活模板。可以换个说法，或创建自己的模块。</div>';
    return '<form class="mc-life-form" id="mc-life-form">' +
        '<label class="mc-label" for="mc-life-need">我想养成什么习惯或解决什么生活问题？</label>' +
        '<div class="mc-inline-form">' +
          '<input class="glass-input mc-input" id="mc-life-need" maxlength="120" placeholder="例如：最近总久坐，想提醒喝水拉伸；或想坚持阅读拍照" value="' + esc(need) + '" autocomplete="off" />' +
          '<button type="submit" class="glass-btn accent mc-inline-btn">获取建议</button>' +
        '</div>' +
        '<button type="button" class="mini-chip-btn" data-mc-clear-life-need>清空需求，查看全部生活模块</button>' +
      '</form>' +
      '<p class="mc-panel-note">来源：本地生活模板，离线也可用；每条都标明用途与原因，需你明确点「添加」才会创建。</p>' +
      '<div class="mc-rec-list">' + cards + '</div>';
  }
  function interestRecs(st) {
    var profile = {};
    try { profile = typeof bridge().hubProfile === 'function' ? (bridge().hubProfile() || {}) : {}; } catch (_) {}
    var text = [].concat(profile.goals || [], profile.tools || [], profile.constraints || []).join(' ');
    if (!String(text).trim()) return { empty: true, rows: [] };
    var all = templates().filter(function (t) { return t && t.category !== '职业'; });
    var scores = rankedScoreMap();
    var ql = String(text).toLowerCase();
    var rows = all.map(function (t) {
      var hits = [];
      (t.keywords || []).forEach(function (k) {
        var kw = String(k || '').toLowerCase();
        if (kw && ql.indexOf(kw) >= 0 && hits.indexOf(kw) < 0) hits.push(kw);
      });
      return { tpl: t, score: (scores[t.id] || 0) + hits.length * 3, hits: hits };
    }).filter(function (r) { return r.hits.length > 0 || r.score > 0; });
    rows.sort(function (a, b) { return (b.score - a.score) || String(a.tpl.name).localeCompare(String(b.tpl.name)); });
    return { empty: false, rows: rows.map(function (r) {
      return { tpl: r.tpl, reason: r.hits.length ? ('贴合你的兴趣 / 目标：' + r.hits.slice(0, 3).join('、')) : '贴合你的目标与习惯' };
    }) };
  }
  function interestPanelHtml() {
    var ir = interestRecs(stateNow());
    if (ir.empty) {
      return '<div class="mc-empty">还没有填写兴趣或目标。可以到个人画像里补充想养成的习惯，或直接创建自定义模块。' +
        '<div class="mc-rec-actions" style="margin-top:8px;"><button type="button" class="glass-btn mc-small-btn" data-mc-open-hub>编辑兴趣与目标</button><button type="button" class="glass-btn accent mc-small-btn" data-mc-open-create>创建自定义模块</button></div></div>';
    }
    var cards = ir.rows.length ? ir.rows.map(function (r) { return recCardHtml(r, 'interest'); }).join('') : '<div class="mc-empty">暂时没有匹配的本地模板，可以换个目标描述或创建自己的模块。</div>';
    return '<p class="mc-panel-note">来源：本机个人画像中你主动填写的目标、兴趣与习惯；只读本地模板，不猜测敏感数据。</p><div class="mc-rec-list">' + cards + '</div>';
  }
  function discoverPanelHtml(st) {
    var tabs = [
      { key: 'career', label: '职业推荐' },
      { key: 'life', label: '生活推荐' },
      { key: 'interest', label: '兴趣/目标推荐' }
    ];
    var panel = discoverTab === 'career' ? careerPanelHtml(st) : (discoverTab === 'life' ? lifePanelHtml() : interestPanelHtml());
    return '<div class="mc-seg" role="tablist" aria-label="发现模块来源">' +
      tabs.map(function (t) {
        var on = discoverTab === t.key;
        return '<button type="button" role="tab" class="mc-seg-btn' + (on ? ' active' : '') + '" data-mc-discover-tab="' + t.key + '" aria-selected="' + (on ? 'true' : 'false') + '">' + t.label + '</button>';
      }).join('') +
      '</div><div class="mc-discover-panel" role="tabpanel">' + panel + '</div>';
  }
  function builtinRowsHtml(st) {
    var list = builtinModuleList(st);
    return list.map(function (it) {
      var m = it.ref;
      return '<div class="mc-builtin-row" data-mc-builtin-row="' + esc(m) + '">' +
        '<button type="button" class="mc-builtin-main" data-mc-open-builtin="' + esc(m) + '" aria-label="打开' + esc(it.name) + '">' +
          '<span class="mc-builtin-title">' + esc(it.name) + '</span><span class="mc-builtin-desc">' + esc(it.desc) + '</span>' +
          '<span class="mc-builtin-meta">' + esc(it.statusText) + ' · 关闭只隐藏入口，不删除历史记录</span>' +
        '</button>' +
        '<div class="mc-builtin-actions">' +
          '<button type="button" class="glass-switch' + (it.hidden ? '' : ' on') + '" data-mc-toggle-builtin="' + esc(m) + '" aria-label="' + (it.hidden ? '启用' : '隐藏') + esc(it.name) + '" aria-pressed="' + (it.hidden ? 'false' : 'true') + '"></button>' +
          '<button type="button" class="mc-more-btn" data-mc-menu-open="builtin:' + esc(m) + '" aria-label="更多操作：' + esc(it.name) + '">⋯</button>' +
        '</div>' +
      '</div>';
    }).join('');
  }
  function createdBannerHtml() {
    if (!lastCreated) return '';
    var nextAct = lastCreated.actionLabel ? ('，下一步打开模块使用「' + lastCreated.actionLabel + '」') : '，下一步打开模块即可开始使用';
    return '<div class="mc-create-result" id="mc-create-result" role="status">' +
      '<div class="mc-create-result-text">已创建「' + esc(lastCreated.name) + '」' + esc(nextAct) + '。</div>' +
      '<div class="mc-create-result-actions">' +
        '<button type="button" class="glass-btn accent mc-small-btn" data-mc-open-custom="' + esc(lastCreated.id) + '">打开模块</button>' +
        '<button type="button" class="glass-btn mc-small-btn" data-mc-continue-add>继续添加</button>' +
      '</div></div>';
  }
  function pageHeaderHtml(key, title, sub) {
    return '<div class="mc-page-head">' +
      '<button type="button" class="mc-back-btn" data-mc-back-hub aria-label="返回模块首页"><span aria-hidden="true">‹</span> 返回</button>' +
      '<span class="mc-page-crumb">模块</span>' +
      '</div>' +
      '<h2 class="mc-page-title" id="mc-page-title-' + key + '" tabindex="-1">' + esc(title) + '</h2>' +
      (sub ? '<p class="mc-page-sub">' + esc(sub) + '</p>' : '');
  }
  function hubViewHtml(st) {
    var customCount = (st.customModules || []).length;
    var enBuiltins = (st.registry || []).filter(function (m) { return !!(st.enabled && st.enabled[m.id]); }).length;
    var totalBuiltins = (st.registry || []).length;
    function entry(key, icon, title, sub, value, extraClass) {
      return '<button type="button" class="mc-entry' + (extraClass ? ' ' + extraClass : '') + '" data-mc-open-view="' + key + '" aria-label="' + esc(title + '，' + sub) + '">' +
        '<span class="mc-entry-icon" aria-hidden="true">' + svgIcon(icon) + '</span>' +
        '<span class="mc-entry-main"><span class="mc-entry-title">' + esc(title) + '</span><span class="mc-entry-sub">' + esc(sub) + '</span></span>' +
        (value ? '<span class="mc-entry-value">' + esc(value) + '</span>' : '') +
        '<span class="mc-entry-arrow" aria-hidden="true">›</span>' +
      '</button>';
    }
    return '<section class="mc-hub" id="mc-hub" aria-label="模块入口">' +
      '<div class="mc-hub-list mc-hub-list-compact">' +
        entry('create', 'plus', '创建自定义模块', '输入你想管理的事情，让小智帮你生成一个模块', '', 'mc-entry-primary') +
        entry('mine', 'layers', '我的模块', '查看、打开、排序和管理已经添加的模块', customCount + ' 个') +
        entry('discover', 'compass', '发现模块', '根据职业、生活目标和兴趣查看推荐', '') +
        entry('builtin', 'grid', '内置模块', '查看系统提供的基础功能', enBuiltins + '/' + totalBuiltins + ' 已启用') +
      '</div>' +
      '<p class="mc-hub-quick-hint">已有自定义模块可直接用上方搜索快速找到并打开</p>' +
    '</section>';
  }
  function CT() { return window.__wrCustomTools || null; }
  function ownerNow() { try { return localStorage.getItem('wisdom_auth_email_v1') || '__local__'; } catch (_) { return '__local__'; } }
  function checkOwner() {
    var o = ownerNow();
    if (!lastOwner) { lastOwner = o; return; }
    if (o === lastOwner) return;
    lastOwner = o;
    toolInput = ''; toolDraft = null; toolPreviewEntries = []; toolPreviewError = ''; toolCreating = false; toolCreatedDraftId = '';
    toolPreviewMode = 'create'; toolAdjustId = ''; toolAdjustBase = null; toolAdjustOldTool = null; toolAdjustEntries = []; toolAdjustChanges = [];
    customName = ''; customDesc = ''; customMsg = ''; customMsgKind = ''; customSearch = ''; lastCreated = null;
    try { closeToolPreview(); } catch (_) {}
    try { if (previewState) closePreview(); } catch (_) {}
  }
  try {
    window.addEventListener('wr:owner-changed', function () {
      try { checkOwner(); } catch (_) {}
    });
  } catch (_) {}
  function kindLabel(kind) { var CT0 = CT(); return (CT0 && CT0.KIND_META && CT0.KIND_META[kind] && CT0.KIND_META[kind].label) || kind; }
  function fieldTypeLabel(t) { return ({ text: '文本', number: '数字', date: '日期', select: '单选', checkbox: '勾选' })[t] || t; }
  function statsOptionsFor(tool) {
    if (!tool) return [];
    var CT0 = CT();
    var kind = tool.kind;
    var numId = (tool.roles && tool.roles.minutesFieldId) || 'minutes';
    var amtId = (tool.roles && tool.roles.amountFieldId) || 'amount';
    var pieceId = (tool.roles && tool.roles.pieceFieldId) || 'piece';
    var statusId = (tool.roles && tool.roles.statusFieldId) || 'status';
    var hasField = function (id) { return (tool.fields || []).some(function (f) { return f.id === id; }); };
    var hasType = function (id, type) { return (tool.fields || []).some(function (f) { return f.id === id && f.type === type; }); };
    if (kind === 'words') {
      return [
        { rule: 'status', fieldId: hasType(statusId, 'select') ? statusId : (tool.fields || []).filter(function (f) { return f.type === 'select'; })[0] && (tool.fields || []).filter(function (f) { return f.type === 'select'; })[0].id, label: '按词条掌握状态统计（不把重复复习计成新词）' },
        { rule: 'count', fieldId: '', label: '按词条总数统计' }
      ];
    }
    if (kind === 'practice') {
      return [
        { rule: 'piece_minutes', fieldId: hasType(numId, 'number') ? numId : (tool.fields || []).filter(function (f) { return f.type === 'number'; })[0] && (tool.fields || []).filter(function (f) { return f.type === 'number'; })[0].id, groupFieldId: hasField(pieceId) ? pieceId : '', label: '按曲目汇总真实练习分钟数' },
        { rule: 'total_minutes', fieldId: hasType(numId, 'number') ? numId : (tool.fields || []).filter(function (f) { return f.type === 'number'; })[0] && (tool.fields || []).filter(function (f) { return f.type === 'number'; })[0].id, label: '练习总分钟数' },
        { rule: 'count', fieldId: '', label: '按练习次数统计' }
      ];
    }
    if (kind === 'savings') {
      return [
        { rule: 'progress', fieldId: hasType(amtId, 'number') ? amtId : (tool.fields || []).filter(function (f) { return f.type === 'number'; })[0] && (tool.fields || []).filter(function (f) { return f.type === 'number'; })[0].id, label: '目标进度（已存 / 目标金额）' },
        { rule: 'total', fieldId: hasType(amtId, 'number') ? amtId : (tool.fields || []).filter(function (f) { return f.type === 'number'; })[0] && (tool.fields || []).filter(function (f) { return f.type === 'number'; })[0].id, label: '累计存入金额' },
        { rule: 'count', fieldId: '', label: '按存入笔数统计' }
      ];
    }
    var firstNum = (tool.fields || []).filter(function (f) { return f.type === 'number'; })[0];
    return [
      { rule: 'count', fieldId: '', label: '按记录条数统计' },
      firstNum ? { rule: 'sum', fieldId: firstNum.id, label: '按「' + firstNum.label + '」合计' } : null
    ].filter(Boolean);
  }
  function statsKey(st) { return [st.rule || '', st.fieldId || '', st.groupFieldId || ''].join('|'); }
  function templateForKind(kind, base) {
    var CT0 = CT();
    if (!CT0) return null;
    var tool = CT0.makeTool(kind, (base && base.rawInput) || toolOriginalText || (base && base.purpose) || '', { name: (base && base.name) || '', purpose: (base && base.purpose) || '', fields: CT0.templateFields(kind) });
    return CT0.validateTool(tool).tool;
  }
  function adjustPreviewState() {
    var CT0 = CT();
    if (!CT0 || !toolDraft) return { ok: false, tool: toolDraft, changes: [], errors: ['调整草稿不可用'] };
    if (toolPreviewMode !== 'adjust') return { ok: true, tool: toolDraft, changes: [], errors: [] };
    var res = CT0.sanitizeAdjustment(toolAdjustOldTool, toolDraft, toolAdjustEntries);
    if (res.ok) { toolAdjustChanges = res.changes || []; return res; }
    toolAdjustChanges = (res.changes && res.changes.length) ? res.changes : CT0.diffTool(toolAdjustOldTool, toolDraft, toolAdjustEntries);
    return { ok: false, tool: toolDraft, changes: toolAdjustChanges, errors: res.errors || ['调整后的配置无效'] };
  }
  function changesListHtml(changes, errors) {
    var html = '';
    if (errors && errors.length) html += '<div class="mct-msg" role="alert">' + esc(errors.slice(0, 3).join('；')) + '</div>';
    if (changes && changes.length) {
      html += '<ul>' + changes.map(function (c) { return '<li class="' + esc(c.kind || 'add') + '">' + esc(c.text) + '</li>'; }).join('') + '</ul>';
    } else if (!errors || !errors.length) {
      html += '<div class="mct-empty-changes">暂无变更；修改字段/统计或输入一句话调整后会在这里列出。</div>';
    }
    return html;
  }
  function updateAdjustChangesDom(mask, errors) {
    if (!mask || toolPreviewMode !== 'adjust') return;
    var body = mask.querySelector('[data-mct-changes-body]');
    if (body) body.innerHTML = changesListHtml(toolAdjustChanges, errors || []);
  }
  function openAdjustCustom(id) {
    checkOwner();
    var CT0 = CT();
    if (!CT0) { toast('模块调整组件暂不可用'); return { ok: false }; }
    var data = appB().getCustomTool ? appB().getCustomTool(id) : null;
    if (!data || !data.ok) { toast((data && data.error) || '模块不存在'); return { ok: false }; }
    var oldTool = data.tool && Number(data.tool.version) === 2 ? CT0.normalizeTool(data.tool) : null;
    var base;
    if (oldTool) base = JSON.parse(JSON.stringify(oldTool));
    else {
      var gen = CT0.generateDraft((data.name || '') + ' ' + (data.goalInput || ''));
      base = gen && gen.ok ? gen.tool : CT0.makeTool('record', data.name || '未命名模块', { name: data.name || '未命名模块', purpose: data.goalInput || data.name || '', fields: CT0.templateFields('record') });
      var v = CT0.validateTool(base); if (v.ok) base = v.tool;
      base.name = data.name || base.name;
      base.rawInput = data.goalInput || data.name || '';
    }
    toolPreviewMode = 'adjust';
    toolAdjustId = String(id);
    toolAdjustName = data.name || '';
    toolAdjustOldTool = oldTool;
    toolAdjustBase = JSON.parse(JSON.stringify(base));
    toolDraft = JSON.parse(JSON.stringify(base));
    toolAdjustEntries = JSON.parse(JSON.stringify(data.entries || []));
    toolPreviewEntries = JSON.parse(JSON.stringify(data.entries || []));
    toolOriginalText = data.goalInput || data.name || '';
    toolPreviewError = '';
    toolPreviewScrollY = (function () { try { return window.scrollY || 0; } catch (_) { return 0; } })();
    toolAdjustChanges = [];
    renderToolPreview();
    return { ok: true };
  }
  function confirmToolAdjust() {
    var CT0 = CT();
    if (!CT0 || !toolAdjustId || !toolDraft || toolCreating) return;
    toolPreviewError = '';
    var ap = adjustPreviewState();
    if (!ap.ok) {
      toolPreviewError = (ap.errors || ['调整后的配置无效']).slice(0, 3).join('；');
      refreshToolPreviewCore(); return;
    }
    toolCreating = true;
    var mask = document.getElementById('mc-tool-preview-mask');
    var btn = mask ? mask.querySelector('[data-mct-apply]') : null;
    if (btn) { btn.disabled = true; btn.textContent = '应用中…'; }
    var res = appB().applyCustomToolAdjust ? appB().applyCustomToolAdjust(toolAdjustId, toolDraft) : { ok: false, error: '调整接口不可用' };
    toolCreating = false;
    if (!res || !res.ok) {
      toolPreviewError = (res && res.error) || '应用修改失败，未写入任何变更';
      if (btn) { btn.disabled = false; btn.textContent = '确认应用修改'; }
      refreshToolPreviewCore(); return;
    }
    var changed = res.changes || toolAdjustChanges || [];
    toolAdjustId = ''; toolDraft = null; toolPreviewMode = 'create'; toolPreviewEntries = []; toolAdjustOldTool = null; toolAdjustBase = null; toolAdjustEntries = [];
    closeToolPreview();
    liveMsg = '已应用模块调整，历史记录保持不变';
    toast('已应用模块调整（' + changed.length + ' 项变更）');
    renderCenter();
    try { if (typeof window.__wrReloadModal === 'function') window.__wrReloadModal(); } catch (_) {}
  }
  function renderToolPreview() {
    var mask = document.getElementById('mc-tool-preview-mask');
    if (mask && mask.parentNode) mask.parentNode.removeChild(mask);
    if (!toolDraft) return;
    var CT0 = CT();
    if (!CT0) { toast('模块生成组件暂不可用'); return; }
    var d = toolDraft;
    var kind = d.kind;
    var statOpts = statsOptionsFor(d);
    var curKey = statsKey(d.stats || {});
    var v = CT0.validateTool(d);
    var valMsg = v.ok ? '' : (v.errors || []).slice(0, 3).join('；');
    var questionHtml = d.question && d.question.text
      ? '<div class="mct-question" data-mct-question><div class="mct-question-title">还需要确认 1 个关键问题</div><p class="mct-why" style="font-size:12px;line-height:1.55;margin:0;">' + esc(d.question.text) + '</p>' +
        '<div class="mct-row-actions"><input class="glass-input" id="mct-question-ans" style="flex:1 1 160px;min-height:40px;" placeholder="补充一句（可留空跳过）" /><button type="button" class="glass-btn accent" data-mct-answer>按补充生成</button><button type="button" class="glass-btn" data-mct-skip-question>' + esc(d.question.skipLabel || '跳过') + '</button></div></div>'
      : '';
    var fieldsHtml = (d.fields || []).map(function (f, idx) {
      var typeOpts = ['text', 'number', 'date', 'select', 'checkbox'].map(function (t) { return '<option value="' + t + '"' + (f.type === t ? ' selected' : '') + '>' + fieldTypeLabel(t) + '</option>'; }).join('');
      var showUnit = f.type === 'number' || f.type === 'select';
      return '<div class="mct-field-row' + (f.hidden ? ' is-hidden' : '') + '" data-mct-field-row="' + esc(f.id) + '">' +
        '<label class="mct-field"><span>字段名称（ID: ' + esc(f.id) + '）</span><input class="glass-input" data-mct-field-label="' + esc(f.id) + '" value="' + esc(f.label) + '" maxlength="16" /></label>' +
        '<label class="mct-field"><span>类型</span><select class="glass-input" data-mct-field-type="' + esc(f.id) + '">' + typeOpts + '</select></label>' +
        '<label class="mct-field"><span>单位</span><input class="glass-input" data-mct-field-unit="' + esc(f.id) + '" value="' + esc(f.unit || '') + '" maxlength="8" placeholder="' + (showUnit ? '如 分钟/元' : '不适用') + '"' + (showUnit ? '' : ' disabled') + ' /></label>' +
        '<button type="button" class="mini-chip-btn" data-mct-remove-field="' + esc(f.id) + '" title="移除该字段（记录中已有值仍会保留在历史数据中）">移除</button>' +
        (f.type === 'select' ? '<label class="mct-field mct-f-options"><span>选项（逗号分隔，2–12 个）</span><input class="glass-input" data-mct-field-options="' + esc(f.id) + '" value="' + esc((f.options || []).join('，')) + '" /></label>' : '') +
        '<div class="mct-f-options mct-row-actions">' +
          '<label class="ct-check" style="display:inline-flex;gap:5px;align-items:center;font-size:11.5px;min-height:32px;"><input type="checkbox" data-mct-field-required="' + esc(f.id) + '"' + (f.required ? ' checked' : '') + ' /> 必填</label>' +
          '<label class="ct-check" style="display:inline-flex;gap:5px;align-items:center;font-size:11.5px;min-height:32px;"><input type="checkbox" data-mct-field-hidden="' + esc(f.id) + '"' + (f.hidden ? ' checked' : '') + ' /> 隐藏（保留历史值）</label>' +
        '</div>' +
      '</div>';
    }).join('');
    var targetHtml = kind === 'savings'
      ? '<div class="mct-field-grid"><label class="mct-field"><span>目标金额（元）</span><input class="glass-input" type="number" step="any" min="0" id="mct-target-amount" value="' + esc(d.target ? d.target.amount : '') + '" /></label>' +
        '<label class="mct-field"><span>截止日期（明确日期）</span><input class="glass-input" type="date" id="mct-target-deadline" value="' + esc(d.target ? d.target.deadline : '') + '" /></label></div>'
      : '';
    var isAdjust = toolPreviewMode === 'adjust';
    var adjState = isAdjust ? adjustPreviewState() : null;
    if (adjState) {
      if (adjState.ok) valMsg = '';
      else valMsg = (adjState.errors || ['调整后的配置无效']).slice(0, 3).join('；');
      toolAdjustChanges = adjState.changes || toolAdjustChanges;
    }
    var maskEl = document.createElement('div');
    maskEl.id = 'mc-tool-preview-mask';
    maskEl.className = 'mc-mask';
    maskEl.innerHTML =
      '<div class="mc-modal mc-tool-preview-modal" role="dialog" aria-modal="true" aria-labelledby="mc-tool-preview-title" tabindex="-1">' +
        '<div class="mc-modal-head"><div><h2 id="mc-tool-preview-title" class="mc-modal-title">' + (isAdjust ? '调整模块：' : '预览与编辑模块草稿：') + esc(d.name || '未命名模块') + '</h2>' +
          '<div class="mc-modal-sub">' + (isAdjust ? '先查看变更清单与预览；确认后才应用，旧记录不丢失' : '本地规则生成（离线可用）· 先试填预览，确认后才创建；示例不会保存') + '</div></div>' +
          '<button type="button" class="mc-x-btn" data-mct-close aria-label="关闭预览">×</button></div>' +
        '<div class="mc-modal-body">' +
          '<div class="mct-layout">' +
            '<div class="mct-editor">' +
              (isAdjust
                ? '<div class="mct-section"><div class="mct-section-title">一句话调整（本地规则生成草稿）</div>' +
                    '<div class="mct-row-actions" style="align-items:stretch;"><input class="glass-input" id="mct-modify-input" style="flex:1 1 180px;min-height:40px;" placeholder="例如：加一个节拍速度字段 / 把曲目改名为曲目名称 / 隐藏卡住的段落 / 统计改为按曲目汇总练习分钟数" /><button type="button" class="glass-btn accent" data-mct-modify-generate>生成修改草稿</button></div>' +
                    '<div class="mct-row-actions">' + ['加一个节拍速度字段', '把曲目改名为曲目名称', '隐藏卡住的段落', '统计改为按曲目汇总练习分钟数'].map(function (x) { return '<button type="button" class="mini-chip-btn" data-mct-modify-example="' + esc(x) + '">' + esc(x) + '</button>'; }).join('') + '</div>' +
                    (toolAdjustOldTool ? '' : '<div class="mct-msg ok" style="color:var(--text-secondary)">该模块当前是旧版配置：确认调整后启用 2.0 配置，旧打卡 / 计划 / 历史记录保持原样，不改写或补值。</div>') +
                  '</div>' +
                  '<div class="mct-section mct-changes" data-mct-changes><div class="mct-section-title">变更清单（确认应用后才会写入；失败不写入部分结果）</div><div data-mct-changes-body>' + changesListHtml(toolAdjustChanges, adjState && !adjState.ok ? adjState.errors : null) + '</div></div>'
                : '<div class="mct-section"><div class="mct-section-title">原始描述（已保留）</div><div class="mct-msg ok" style="color:var(--text-secondary)">' + esc(toolOriginalText || d.rawInput || d.purpose || '') + '</div></div>') +
              questionHtml +
              '<div class="mct-section"><div class="mct-section-title">基本信息</div><div class="mct-field-grid">' +
                '<label class="mct-field"><span>模块名称（最多 24 字）</span><input class="glass-input" id="mct-name" maxlength="24" value="' + esc(d.name || '') + '" /></label>' +
                '<label class="mct-field"><span>模块类型（可由系统建议后手动改）</span><select class="glass-input" id="mct-kind"' + (isAdjust ? ' disabled' : '') + '>' + (CT0.KINDS || []).map(function (k) { return '<option value="' + k.key + '"' + (kind === k.key ? ' selected' : '') + '>' + esc(k.label) + '</option>'; }).join('') + '</select></label>' +
                '<label class="mct-field" style="grid-column:1/-1;"><span>用途说明</span><textarea class="glass-input" id="mct-purpose" rows="2" maxlength="160">' + esc(d.purpose || '') + '</textarea></label>' +
              '</div></div>' +
              '<div class="mct-section"><div class="mct-section-title">字段（稳定 ID；可改名称、类型、单位与显隐）</div>' + fieldsHtml +
                '<div class="mct-row-actions"><button type="button" class="mini-chip-btn" data-mct-add-field>＋ 添加字段</button><span class="mct-helper" style="font-size:11px;color:var(--text-tertiary)">最多 ' + (CT0.LIMITS ? CT0.LIMITS.fields : 12) + ' 个字段</span></div>' +
              '</div>' +
              '<div class="mct-section"><div class="mct-section-title">主要操作与统计规则</div><div class="mct-field-grid">' +
                '<label class="mct-field"><span>主要操作按钮名称</span><input class="glass-input" id="mct-action-label" maxlength="20" value="' + esc((d.primaryAction && d.primaryAction.label) || '') + '" /></label>' +
                '<label class="mct-field"><span>主要统计（必须引用存在且类型兼容的字段）</span><select class="glass-input" id="mct-stat">' + statOpts.map(function (o) { return '<option value="' + esc(o.rule + '|' + (o.fieldId || '') + '|' + (o.groupFieldId || '')) + '"' + (statsKey(o) === curKey || (o.rule === (d.stats && d.stats.rule) && !curKey) ? ' selected' : '') + '>' + esc(o.label) + '</option>'; }).join('') + '</select></label>' +
                (targetHtml ? '<div class="mct-field" style="grid-column:1/-1;"><div class="mct-subtitle" style="font-size:11px;color:var(--text-tertiary)">储蓄目标（明确金额与截止日期）</div></div>' + targetHtml : '') +
              '</div></div>' +
              '<div class="mct-msg' + (valMsg ? '' : ' ok') + '" id="mct-msg" role="alert">' + (toolPreviewError || valMsg || '配置校验通过；可继续试填预览。') + '</div>' +
            '</div>' +
            '<div class="mct-preview-col">' +
              '<div class="mct-preview-head"><span>核心操作预览（与正式详情同一组件）</span><span class="ct-sample-badge">' + (isAdjust ? '真实记录副本 · 仅预览不会保存' : '示例数据 · 仅预览不会保存') + '</span></div>' +
              '<div class="mct-preview-host" id="mct-preview-host"></div>' +
              '<div class="mct-section"><div class="mct-section-title">字段摘要</div><div class="mct-field-summary">' + (d.fields || []).map(function (f) { return '<span class="soft-tag">' + esc(f.label) + (f.unit ? ' · ' + esc(f.unit) : '') + (f.hidden ? ' · 已隐藏' : '') + '</span>'; }).join('') + '</div></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="mc-modal-foot">' +
          (isAdjust ? '<button type="button" class="glass-btn accent" data-mct-apply>确认应用修改</button><button type="button" class="glass-btn" data-mct-back>返回</button>'
            : '<button type="button" class="glass-btn accent" data-mct-create' + (toolCreating ? ' disabled' : '') + '>' + (toolCreating ? '创建中…' : '创建此模块') + '</button><button type="button" class="glass-btn" data-mct-back>返回修改需求</button>') +
        '</div>' +
      '</div>';
    document.body.appendChild(maskEl);
    maskEl.addEventListener('click', function (e) { if (e.target === maskEl) closeToolPreview(); });
    // mount shared core preview
    var host = $('#mct-preview-host', maskEl);
    if (host) {
      var coreTool = d;
      if (isAdjust && adjState && adjState.ok && adjState.tool) coreTool = adjState.tool;
      else if (isAdjust && !CT0.validateTool(d).ok && adjState && adjState.tool) coreTool = adjState.tool;
      var entries = isAdjust ? toolPreviewEntries : (toolPreviewEntries && toolPreviewEntries.length ? toolPreviewEntries : CT0.sampleEntries(d));
      toolCoreApi = CT0.mount(host, {
        mode: 'preview', preview: true, tool: coreTool, entries: entries,
        previewText: isAdjust ? '调整预览：以下使用当前真实记录的副本，可试填；不会保存。确认应用修改后才会写入。' : '',
        previewBadgeText: isAdjust ? '真实记录副本 · 仅预览不会保存' : ''
      });
      try { var st0 = toolCoreApi.getState(); toolPreviewEntries = st0.entries; } catch (_) {}
    }
    bindToolPreviewEvents(maskEl);
    setTimeout(function () {
      try {
        var bodyEl = maskEl.querySelector('.mc-modal-body');
        if (bodyEl) bodyEl.scrollTop = 0;
        var modalEl = maskEl.querySelector('.mc-tool-preview-modal');
        if (modalEl) modalEl.focus({ preventScroll: true });
      } catch (_) {}
    }, 20);
  }
  function refreshToolPreviewCore() {
    var mask = document.getElementById('mc-tool-preview-mask');
    if (!mask || !toolDraft) return;
    var CT0 = CT();
    if (!CT0) return;
    if (toolCoreApi) { try { var st0 = toolCoreApi.getState(); if (st0 && st0.entries && st0.entries.length) toolPreviewEntries = st0.entries; } catch (_) {} }
    var host = $('#mct-preview-host', mask);
    if (!host) return;
    var isAdjust = toolPreviewMode === 'adjust';
    var previewTool = toolDraft;
    var valMsg = '';
    var valOk = false;
    if (isAdjust) {
      var ap = adjustPreviewState();
      if (ap.ok) { previewTool = ap.tool; valOk = true; valMsg = ''; }
      else { valMsg = (ap.errors || ['调整后的配置无效']).slice(0, 3).join('；'); }
      updateAdjustChangesDom(mask, ap.ok ? null : (ap.errors || []));
      toolCoreApi = CT0.mount(host, {
        mode: 'preview', preview: true, tool: previewTool, entries: toolPreviewEntries,
        previewText: '调整预览：以下使用当前真实记录的副本，可试填；不会保存。确认应用修改后才会写入。',
        previewBadgeText: '真实记录副本 · 仅预览不会保存'
      });
    } else {
      toolCoreApi = CT0.mount(host, { mode: 'preview', preview: true, tool: previewTool, entries: toolPreviewEntries });
      var v = CT0.validateTool(toolDraft);
      valOk = v.ok; valMsg = v.ok ? '' : (v.errors || []).slice(0, 3).join('；');
    }
    var msg = $('#mct-msg', mask);
    if (msg) {
      msg.className = 'mct-msg' + (valOk && !toolPreviewError ? ' ok' : '');
      msg.textContent = toolPreviewError || (valOk ? '配置校验通过；可继续试填预览。' : valMsg);
    }
    var summary = mask.querySelector('.mct-field-summary');
    if (summary) summary.innerHTML = (toolDraft.fields || []).map(function (f) { return '<span class="soft-tag">' + esc(f.label) + (f.unit ? ' · ' + esc(f.unit) : '') + (f.hidden ? ' · 已隐藏' : '') + '</span>'; }).join('');
  }
  function closeToolPreview() {
    var old = document.getElementById('mc-tool-preview-mask');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    toolCoreApi = null;
    toolCreating = false;
    toolPreviewError = '';
    try { window.scrollTo(0, toolPreviewScrollY || 0); } catch (_) {}
  }
  function bindToolPreviewEvents(mask) {
    var CT0 = CT();
    function findField(id) { return (toolDraft.fields || []).filter(function (f) { return f.id === id; })[0] || null; }
    mask.addEventListener('click', function (e) {
      var t = e.target; if (!t || !t.closest) return;
      if (t.closest('[data-mct-close]') || t.closest('[data-mct-back]')) { e.preventDefault(); closeToolPreview(); return; }
      var exMod = t.closest('[data-mct-modify-example]');
      if (exMod) {
        e.preventDefault();
        var inpEx = mask.querySelector('#mct-modify-input');
        if (inpEx) { inpEx.value = exMod.getAttribute('data-mct-modify-example') || ''; try { inpEx.focus(); } catch (_) {} }
        return;
      }
      if (t.closest('[data-mct-modify-generate]')) {
        e.preventDefault();
        var inpMod = mask.querySelector('#mct-modify-input');
        var modText = inpMod ? String(inpMod.value || '').trim() : '';
        if (!modText) { toolPreviewError = '请先输入想怎么调整，例如：加一个节拍速度字段'; refreshToolPreviewCore(); return; }
        var pm = CT0.proposeModification(toolDraft, toolAdjustEntries, modText);
        if (!pm.ok) { toolPreviewError = pm.error || '暂未识别这条调整，可直接在下方手动编辑字段'; refreshToolPreviewCore(); return; }
        toolDraft = pm.tool; toolPreviewError = '';
        renderToolPreview();
        return;
      }
      if (t.closest('[data-mct-skip-question]')) {
        e.preventDefault(); if (toolDraft) { delete toolDraft.question; toolPreviewError = ''; renderToolPreview(); }
        return;
      }
      if (t.closest('[data-mct-answer]')) {
        e.preventDefault();
        var ansEl = $('#mct-question-ans', mask);
        var ans = ansEl ? String(ansEl.value || '').trim() : '';
        var raw = (toolOriginalText || (toolDraft && toolDraft.rawInput) || '') + (ans ? ' ' + ans : '');
        var gen = CT0.generateDraft(raw, { answered: true });
        if (gen && gen.ok) { toolDraft = gen.tool; toolPreviewEntries = CT0.sampleEntries(toolDraft); toolPreviewError = ''; renderToolPreview(); }
        return;
      }
      if (t.closest('[data-mct-add-field]')) {
        e.preventDefault();
        if ((toolDraft.fields || []).length >= (CT0.LIMITS ? CT0.LIMITS.fields : 12)) { toolPreviewError = '字段数量已达上限'; refreshToolPreviewCore(); return; }
        var nid = 'f_' + CT0.uid('x').replace(/[^a-z0-9_]/g, '').slice(-10);
        var fid = 'f_' + Date.now().toString(36).slice(-5) + Math.floor(Math.random() * 90 + 10);
        while (findField(fid)) fid += 'x';
        toolDraft.fields.push({ id: fid, label: '新字段', type: 'text', maxLength: 80 });
        toolPreviewError = ''; renderToolPreview(); return;
      }
      var rm = t.closest('[data-mct-remove-field]');
      if (rm) {
        e.preventDefault();
        var rid = rm.getAttribute('data-mct-remove-field');
        if ((toolDraft.fields || []).length <= 1) { toolPreviewError = '至少保留一个字段'; refreshToolPreviewCore(); return; }
        toolDraft.fields = toolDraft.fields.filter(function (f) { return f.id !== rid; });
        toolPreviewError = ''; renderToolPreview(); return;
      }
      if (t.closest('[data-mct-create]')) { e.preventDefault(); confirmToolCreate(); return; }
      if (t.closest('[data-mct-apply]')) { e.preventDefault(); confirmToolAdjust(); return; }
    });
    mask.addEventListener('input', function (e) {
      var t = e.target; if (!t || !toolDraft) return;
      if (t.id === 'mct-name') { toolDraft.name = t.value; refreshToolPreviewCore(); return; }
      if (t.id === 'mct-purpose') { toolDraft.purpose = t.value; refreshToolPreviewCore(); return; }
      if (t.id === 'mct-action-label') { toolDraft.primaryAction = toolDraft.primaryAction || {}; toolDraft.primaryAction.label = t.value; refreshToolPreviewCore(); return; }
      if (t.id === 'mct-target-amount') { toolDraft.target = toolDraft.target || {}; toolDraft.target.amount = t.value; refreshToolPreviewCore(); return; }
      if (t.id === 'mct-target-deadline') { toolDraft.target = toolDraft.target || {}; toolDraft.target.deadline = t.value; refreshToolPreviewCore(); return; }
      var labelId = t.getAttribute && t.getAttribute('data-mct-field-label');
      if (labelId) { var f1 = findField(labelId); if (f1) f1.label = t.value; refreshToolPreviewCore(); return; }
      var unitId = t.getAttribute && t.getAttribute('data-mct-field-unit');
      if (unitId) { var f2 = findField(unitId); if (f2) f2.unit = t.value; refreshToolPreviewCore(); return; }
      var optId = t.getAttribute && t.getAttribute('data-mct-field-options');
      if (optId) {
        var f3 = findField(optId); if (f3) f3.options = t.value.split(/[,，、]/).map(function (x) { return x.trim(); }).filter(Boolean);
        refreshToolPreviewCore(); return;
      }
      if (t.id === 'mct-question-ans') return;
    });
    mask.addEventListener('change', function (e) {
      var t = e.target; if (!t || !toolDraft) return;
      if (t.id === 'mct-kind') {
        var nk = t.value;
        var nm = toolDraft.name, np = toolDraft.purpose, raw = toolDraft.rawInput;
        var nt = templateForKind(nk, { name: nm, purpose: np, rawInput: raw });
        if (nt) { nt.name = nm; nt.purpose = np; nt.rawInput = raw; toolDraft = nt; toolPreviewEntries = CT0.sampleEntries(nt); toolPreviewError = ''; renderToolPreview(); }
        return;
      }
      if (t.id === 'mct-stat') {
        var parts = String(t.value || '').split('|');
        var opts = statsOptionsFor(toolDraft);
        var match = opts.filter(function (o) { return o.rule === parts[0] && (o.fieldId || '') === (parts[1] || '') && (o.groupFieldId || '') === (parts[2] || ''); })[0] || opts[0];
        if (match) toolDraft.stats = { rule: match.rule, fieldId: match.fieldId || '', groupFieldId: match.groupFieldId || '', label: match.label };
        refreshToolPreviewCore(); return;
      }
      var typeId = t.getAttribute && t.getAttribute('data-mct-field-type');
      if (typeId) {
        var f4 = findField(typeId); if (!f4) return;
        f4.type = t.value;
        if (f4.type === 'select') { f4.options = (f4.options && f4.options.length >= 2) ? f4.options : ['选项 1', '选项 2']; delete f4.unit; delete f4.maxLength; }
        else if (f4.type === 'text') { f4.maxLength = f4.maxLength || 120; delete f4.options; delete f4.unit; }
        else { delete f4.options; delete f4.maxLength; if (f4.type !== 'number' && f4.type !== 'select') delete f4.unit; }
        // 统计规则引用字段如果类型不再兼容，自动保留/修正或显示校验错误
        toolPreviewError = ''; renderToolPreview(); return;
      }
      var reqId = t.getAttribute && t.getAttribute('data-mct-field-required');
      if (reqId) { var f5 = findField(reqId); if (f5) { if (t.checked) f5.required = true; else delete f5.required; } refreshToolPreviewCore(); return; }
      var hidId = t.getAttribute && t.getAttribute('data-mct-field-hidden');
      if (hidId) { var f6 = findField(hidId); if (f6) { if (t.checked) f6.hidden = true; else delete f6.hidden; } refreshToolPreviewCore(); return; }
    });
  }
  function confirmToolCreate() {
    var CT0 = CT();
    if (!CT0 || !toolDraft || toolCreating) return;
    if (toolDraft._draftId && toolCreatedDraftId === toolDraft._draftId) return;
    toolPreviewError = '';
    var v = CT0.validateTool(toolDraft);
    if (!v.ok) {
      toolPreviewError = (v.errors || []).slice(0, 3).join('；') || '配置校验失败';
      refreshToolPreviewCore(); return;
    }
    toolCreating = true;
    var mask = document.getElementById('mc-tool-preview-mask');
    var btn = mask ? mask.querySelector('[data-mct-create]') : null;
    if (btn) { btn.disabled = true; btn.textContent = '创建中…'; }
    var draftId = toolDraft._draftId || ('draft_' + Date.now());
    var payload = {
      name: v.tool.name,
      extra: toolOriginalText || v.tool.rawInput || v.tool.purpose,
      moduleType: (CT0.KIND_META[v.tool.kind] && CT0.KIND_META[v.tool.kind].legacyType) || 'record',
      tool: v.tool
    };
    var res = appB().createCustom ? appB().createCustom(payload) : { ok: false, error: '创建接口不可用' };
    if (!res || !res.ok) {
      toolCreating = false;
      toolPreviewError = (res && res.error) || '创建失败，请重试';
      if (btn) { btn.disabled = false; btn.textContent = '创建此模块'; }
      refreshToolPreviewCore(); return;
    }
    toolCreating = false;
    toolCreatedDraftId = draftId;
    toolDraft = null; toolInput = ''; toolPreviewEntries = []; toolPreviewError = '';
    customName = ''; customDesc = ''; customMsg = ''; customMsgKind = '';
    lastCreated = { id: res.id || '', name: res.name || v.tool.name, tool: true, actionLabel: (v.tool.primaryAction && v.tool.primaryAction.label) || '' };
    view = 'create';
    closeToolPreview();
    liveMsg = '已创建「' + (res.name || v.tool.name) + '」';
    toast('已创建「' + (res.name || v.tool.name) + '」');
    renderCenter();
    try { scrollInstant(0); } catch (_) {}
    try { var openNew = document.querySelector('#mc-create-result [data-mc-open-custom]'); if (openNew) openNew.focus({ preventScroll: true }); } catch (_) {}
  }
  function openToolDraftFromInput() {
    var CT0 = CT();
    if (!CT0) { toast('模块生成组件暂不可用'); return; }
    var raw = String(toolInput || '').trim();
    if (!raw) { toolMsgSet('请先描述你想做什么，例如：练琴时记下卡住的段落和下次要练什么'); return; }
    toolMsgSet('');
    var gen;
    try { gen = CT0.generateDraft(raw); } catch (e) { gen = null; }
    if (!gen || !gen.ok || !gen.tool) {
      // 本地规则异常时回退通用模板并保留原文
      var fb = CT0.makeTool('record', raw, { name: '我的记录', purpose: raw, fields: CT0.templateFields('record') });
      var fv = CT0.validateTool(fb);
      gen = { ok: true, tool: fv.ok ? fv.tool : fb };
      toast('本地规则未能完全理解，已保留原文并使用通用记录模板，可手动调整');
    }
    toolDraft = gen.tool;
    toolDraft._draftId = 'draft_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    toolOriginalText = raw;
    toolPreviewEntries = CT0.sampleEntries(toolDraft);
    toolPreviewError = '';
    toolPreviewMode = 'create';
    toolPreviewScrollY = (function () { try { return window.scrollY || 0; } catch (_) { return 0; } })();
    renderToolPreview();
  }
  function toolMsgSet(msg) {
    var m = document.getElementById('mc-tool-msg');
    if (m) m.textContent = msg || '';
  }
  function createViewHtml(st) {
    var types = CUSTOM_TYPES.map(function (t) {
      var on = customType === t.key;
      return '<button type="button" class="mc-type-option' + (on ? ' active' : '') + '" data-mc-type="' + t.key + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '">' + esc(t.label) + '</button>';
    }).join('');
    var exampleChips = TOOL_EXAMPLES.map(function (x) { return '<button type="button" class="mini-chip-btn" data-mc-tool-example="' + esc(x) + '">' + esc(x) + '</button>'; }).join('');
    var toolBlock =
      '<div class="mc-tool-create" id="mc-tool-create">' +
        '<div class="mc-tool-create-title">描述你想做什么，生成可编辑的模块草稿</div>' +
        '<div class="mc-tool-create-sub">例如「练琴时记下卡住的段落和下次要练什么」「每天背单词，还想复习老忘的词」「年底前存三万元」。本地规则生成，离线可用；先预览试填，确认后才创建。</div>' +
        '<label class="mc-label" for="mc-tool-desc">一句话描述需求</label>' +
        '<textarea class="glass-input mc-input mc-input-desc" id="mc-tool-desc" rows="3" maxlength="200" placeholder="例如：练琴时记下卡住的段落和下次要练什么" aria-describedby="mc-tool-msg">' + esc(toolInput) + '</textarea>' +
        '<div class="mc-tool-examples" aria-label="需求示例">' + exampleChips + '</div>' +
        '<div class="mc-tool-create-actions"><button type="button" class="glass-btn accent" id="mc-tool-generate-btn" data-mc-tool-generate>生成模块草稿</button><span class="mc-tool-create-sub">不改已有模块与历史；可返回修改需求</span></div>' +
        '<div class="mc-tool-create-msg" id="mc-tool-msg" role="alert"></div>' +
      '</div>';
    return '<section class="mc-page mc-create-page" id="mc-create-page" aria-label="创建自定义模块">' +
      pageHeaderHtml('create', '创建自定义模块', '先用一句话描述你想做什么；也可以手动填写名称和用途。都会先预览确认，再创建到你的模块里') +
      createdBannerHtml() +
      '<div class="mc-page-block mc-create-card" id="mc-create-card">' +
        toolBlock +
        '<div class="mc-manual-divider">或者手动填写模块名称、用途与类型</div>' +
        '<form class="mc-custom-form" id="mc-custom-form" novalidate>' +
          '<label class="mc-label" for="mc-custom-name">模块名称 <span class="mc-req">必填</span></label>' +
          '<input class="glass-input mc-input" id="mc-custom-name" value="' + esc(customName) + '" placeholder="例如：喂猫、背单词、准备考试、练琴、记录偏头痛" autocomplete="off" aria-describedby="mc-custom-msg" />' +
          '<label class="mc-label mc-label-optional" for="mc-custom-desc">我想用它做什么（可选）</label>' +
          '<textarea class="glass-input mc-input mc-input-desc" id="mc-custom-desc" rows="3" placeholder="例如：每天记录学习进度和错题" autocomplete="off">' + esc(customDesc) + '</textarea>' +
          '<div class="mc-label mc-label-optional" id="mc-type-label">选择模块类型</div>' +
          '<div class="mc-type-options" role="radiogroup" aria-labelledby="mc-type-label">' + types + '</div>' +
          '<div class="mc-form-msg ' + (customMsgKind === 'error' ? 'error' : (customMsgKind === 'ok' ? 'ok' : '')) + '" id="mc-custom-msg" role="alert">' + esc(customMsg) + '</div>' +
          '<div class="mc-form-hint">建议先预览：预览不会创建或修改任何真实模块。只有点击「创建此模块」才会保存。</div>' +
          '<div class="mc-create-actions">' +
            '<button type="submit" class="glass-btn accent mc-btn-preview" id="mc-custom-preview-btn">先预览</button>' +
            '<button type="button" class="glass-btn" id="mc-custom-create-btn" data-mc-create-direct>创建模块</button>' +
          '</div>' +
        '</form>' +
      '</div>' +
    '</section>';
  }
  function mineViewHtml(st) {
    var filters = [
      { key: 'all', label: '全部' }, { key: 'enabled', label: '已启用' }, { key: 'hidden', label: '已隐藏' },
      { key: 'custom', label: '自定义' }, { key: 'builtin', label: '内置' }
    ];
    var list = filteredMineModules(st);
    return '<section class="mc-page mc-mine-page" id="mc-mine-page" aria-label="我的模块">' +
      pageHeaderHtml('mine', '我的模块', '查看、打开、排序和管理已经添加的模块') +
      '<div class="mc-mine-toolbar">' +
        '<div class="mc-mine-search-row">' +
          '<label class="mc-sr-only" for="mc-custom-search">搜索我的模块</label>' +
          '<input id="mc-custom-search" class="glass-input mc-input mc-custom-search" type="search" placeholder="搜索模块名称或用途" value="' + esc(customSearch) + '" autocomplete="off" />' +
          '<button type="button" class="mini-chip-btn" id="mc-custom-search-clear" data-mc-clear-custom-search' + (customSearch ? '' : ' hidden') + '>清空</button>' +
        '</div>' +
        '<div class="mc-filter-row" role="group" aria-label="筛选我的模块">' +
          filters.map(function (f) {
            return '<button type="button" class="mc-filter-btn' + (mineFilter === f.key ? ' active' : '') + '" data-mc-filter="' + f.key + '" aria-pressed="' + (mineFilter === f.key ? 'true' : 'false') + '">' + f.label + '</button>';
          }).join('') +
        '</div>' +
        '<div class="mc-mine-count-line">显示 <span id="mc-mine-count">' + list.length + '</span> 个模块；点击模块打开详情，更多操作在右侧菜单</div>' +
      '</div>' +
      '<div class="mc-mine-list" id="mc-mine-list">' + mineRowsHtml(st) + '</div>' +
    '</section>';
  }
  function discoverViewHtml(st) {
    return '<section class="mc-page mc-discover-page" id="mc-discover-page" aria-label="发现模块">' +
      pageHeaderHtml('discover', '发现模块', '根据职业、生活目标和兴趣查看推荐，预览后再决定是否添加') +
      discoverPanelHtml(st) +
    '</section>';
  }
  function builtinViewHtml(st) {
    var list = builtinModuleList(st);
    var count = list.filter(function (x) { return !x.hidden; }).length;
    return '<section class="mc-page mc-builtin-page" id="mc-builtin-page" aria-label="内置模块">' +
      pageHeaderHtml('builtin', '内置模块', '查看系统提供的基础功能；关闭只隐藏入口，不删除历史记录') +
      '<div class="mc-builtin-summary">已启用 <strong>' + count + '</strong> / ' + list.length + ' 个内置模块</div>' +
      '<div class="mc-builtin-list" id="mc-builtin-list">' + builtinRowsHtml(st) + '</div>' +
    '</section>';
  }
  function syncWorkbenchMode() {
    var rootEl = document.getElementById('wb-root');
    if (!rootEl) return;
    var inp = document.getElementById('wb-search-input');
    var q = inp ? String(inp.value || '').trim() : '';
    rootEl.dataset.mcMode = q ? 'search' : 'home';
  }
  function renderCenter() {
    checkOwner();
    var mount = $('#mc-center-mount');
    if (!mount) return;
    var st = stateNow();
    var body = '';
    if (view === 'create') body = createViewHtml(st);
    else if (view === 'mine') body = mineViewHtml(st);
    else if (view === 'discover') body = discoverViewHtml(st);
    else if (view === 'builtin') body = builtinViewHtml(st);
    else body = hubViewHtml(st);
    mount.innerHTML = '<div class="mc-center mc-view-' + view + '">' + body +
      '<div class="mc-sr-only" id="mc-live" role="status" aria-live="polite">' + esc(liveMsg) + '</div></div>';
    liveMsg = '';
    syncWorkbenchMode();
    bindCenterEvents(mount);
  }
  function scrollInstant(y) {
    try { window.scrollTo({ top: Math.max(0, y || 0), left: 0, behavior: 'instant' }); }
    catch (_) { try { window.scrollTo(0, y || 0); } catch (__) {} }
  }
  function openView(key) {
    checkOwner();
    if (['hub', 'create', 'mine', 'discover', 'builtin'].indexOf(key) < 0) return;
    try { viewScroll[view] = window.scrollY || 0; } catch (_) {}
    view = key;
    renderCenter();
    scrollInstant(0);
    try { var t = document.getElementById('mc-page-title-' + key); if (t) t.focus({ preventScroll: true }); } catch (_) {}
    if (key === 'create') { try { var ti = document.getElementById('mc-tool-desc') || document.getElementById('mc-custom-name'); if (ti) ti.focus({ preventScroll: true }); } catch (_) {} }
  }
  function backToHub() {
    var prev = view;
    view = 'hub';
    renderCenter();
    scrollInstant(viewScroll.hub || 0);
    try { var btn = document.querySelector('[data-mc-open-view="' + prev + '"]'); if (btn) btn.focus({ preventScroll: true }); } catch (_) {}
  }
  function closeModuleMenu() {
    menuModuleId = '';
    var old = document.getElementById('mc-menu-mask');
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }
  function openMineMenu(key) {
    menuModuleId = key;
    renderModuleMenu();
  }
  function menuItemHtml(act, label, disabled) {
    return '<button type="button" class="mc-menu-item" data-mc-menu-act="' + act + '"' + (disabled ? ' disabled' : '') + '>' + esc(label) + '</button>';
  }
  function moduleForMenu(key) {
    return allUserModules(stateNow()).find(function (x) { return x.key === key; });
  }
  function renderModuleMenu() {
    var menuKey = menuModuleId;
    closeModuleMenu();
    menuModuleId = menuKey;
    var st = stateNow();
    var it = moduleForMenu(menuKey);
    if (!it) return;
    var isCustom = it.kind === 'custom';
    var idx = it.idx;
    var total = isCustom ? (st.customModules || []).length : (st.registry || []).length;
    var html = '<div class="mc-modal mc-menu-modal" role="dialog" aria-modal="true" aria-labelledby="mc-menu-title">' +
      '<div class="mc-modal-head"><div><h2 class="mc-modal-title" id="mc-menu-title">' + esc(it.name) + '</h2>' +
        '<div class="mc-modal-sub">' + (isCustom ? '自定义模块' : '内置模块') + ' · ' + esc(it.statusText) + '</div></div>' +
        '<button type="button" class="mc-x-btn" data-mc-menu-close aria-label="关闭菜单">×</button></div>' +
      '<div class="mc-modal-body mc-menu-body">' +
        menuItemHtml('open', '打开模块') +
        (isCustom ? menuItemHtml('edit', '编辑名称 / 描述') : '') +
        (isCustom ? menuItemHtml('adjust', '调整模块') : '') +
        menuItemHtml('toggle', it.hidden ? '启用模块' : '隐藏模块') +
        menuItemHtml('up', '上移', idx <= 0) +
        menuItemHtml('down', '下移', idx >= total - 1) +
        menuItemHtml('preview', '预览') +
        (isCustom ? menuItemHtml('delete', '删除模块') : '') +
      '</div></div>';
    var mask = document.createElement('div');
    mask.id = 'mc-menu-mask';
    mask.className = 'mc-mask';
    mask.innerHTML = html;
    document.body.appendChild(mask);
    mask.addEventListener('click', function (e) { if (e.target === mask) closeModuleMenu(); });
    setTimeout(function () { try { var b = mask.querySelector('.mc-menu-item'); if (b) b.focus(); } catch (_) {} }, 20);
  }
  function runMenuAction(act) {
    var it = moduleForMenu(menuModuleId);
    if (!it) { closeModuleMenu(); return; }
    var st = stateNow();
    var key = menuModuleId;
    var isCustom = it.kind === 'custom';
    if (act === 'open') { closeModuleMenu(); openEntryById(it.key, document.querySelector('[data-mc-mine-open="' + key + '"], [data-mc-open-builtin="' + String(it.key || '').replace(/^builtin:/, '') + '"]')); return; }
    if (act === 'edit' && isCustom) {
      var cm = (st.customModules || []).find(function (c) { return String(c.id) === String(it.ref); });
      closeModuleMenu();
      if (cm) openEdit(cm, document.querySelector('[data-mc-mine-id="' + key + '"] .mc-mine-row'));
      return;
    }
    if (act === 'adjust' && isCustom) {
      closeModuleMenu();
      openAdjustCustom(it.ref);
      return;
    }
    if (act === 'toggle') {
      liveMsg = it.hidden ? (isCustom ? '已重新显示模块入口' : '已启用模块') : '已隐藏模块入口，数据与历史记录仍保留';
      closeModuleMenu();
      if (isCustom) { if (appB().setCustomHidden) appB().setCustomHidden(it.ref, !it.hidden); }
      else { if (appB().setEnabled) appB().setEnabled(it.ref, it.hidden); }
      renderCenter();
      return;
    }
    if (act === 'up' || act === 'down') {
      var dir = act === 'up' ? -1 : 1;
      closeModuleMenu();
      if (isCustom) { if (appB().moveCustom) appB().moveCustom(it.ref, dir); }
      else { if (appB().moveBuiltin) appB().moveBuiltin(it.ref, dir); }
      renderCenter();
      return;
    }
    if (act === 'preview') {
      closeModuleMenu();
      if (isCustom) {
        var cm2 = (st.customModules || []).find(function (c) { return String(c.id) === String(it.ref); });
        if (cm2) openPreview('custom', { name: cm2.name, extra: cm2.goalInput || '', moduleType: cm2.moduleType || customType, existing: true }, null);
      } else {
        var reg = (st.registry || []).find(function (m) { return m.id === it.ref; });
        if (reg) openPreview('builtin', { reg: reg }, null);
      }
      return;
    }
    if (act === 'delete' && isCustom) {
      var cm3 = (st.customModules || []).find(function (c) { return String(c.id) === String(it.ref); });
      closeModuleMenu();
      if (cm3) openDelete(cm3, document.querySelector('[data-mc-mine-id="' + key + '"] .mc-mine-row'));
      return;
    }
    closeModuleMenu();
  }
  function bindCenterEvents(mount) {
    mount.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
      var tab = e.target && e.target.closest ? e.target.closest('[data-mc-discover-tab]') : null;
      if (!tab) return;
      e.preventDefault();
      var keys = ['career', 'life', 'interest'];
      var idx = keys.indexOf(discoverTab);
      if (e.key === 'ArrowLeft') idx = (idx + keys.length - 1) % keys.length;
      else if (e.key === 'ArrowRight') idx = (idx + 1) % keys.length;
      else if (e.key === 'Home') idx = 0;
      else idx = keys.length - 1;
      discoverTab = keys[idx];
      renderCenter();
      try { var b = mount.querySelector('[data-mc-discover-tab="' + discoverTab + '"]'); if (b) b.focus(); } catch (_) {}
    });
    var toolDescInp = $('#mc-tool-desc', mount);
    if (toolDescInp) {
      toolDescInp.addEventListener('input', function () { toolInput = toolDescInp.value; toolMsgSet(''); });
      toolDescInp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); toolInput = toolDescInp.value; openToolDraftFromInput(); }
      });
    }
    var form = $('#mc-custom-form', mount);
    if (form) {
      var nameInp = $('#mc-custom-name', mount);
      var descInp = $('#mc-custom-desc', mount);
      if (nameInp) {
        nameInp.addEventListener('input', function () { customName = nameInp.value; if (customMsg) { customMsg = ''; customMsgKind = ''; var m = $('#mc-custom-msg', mount); if (m) m.textContent = ''; } });
        nameInp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); customName = nameInp.value; submitCustomPreview(); }
        });
      }
      if (descInp) {
        descInp.addEventListener('input', function () { customDesc = descInp.value; if (customMsg) { customMsg = ''; customMsgKind = ''; var m2 = $('#mc-custom-msg', mount); if (m2) m2.textContent = ''; } });
        descInp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) {
            e.preventDefault(); customDesc = descInp.value; if (nameInp) customName = nameInp.value; submitCustomPreview();
          }
        });
      }
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (nameInp) customName = nameInp.value;
        if (descInp) customDesc = descInp.value;
        submitCustomPreview();
      });
    }
    var customSearchInp = $('#mc-custom-search', mount);
    if (customSearchInp) {
      customSearchInp.addEventListener('input', function () { customSearch = customSearchInp.value; renderMineRowsOnly(); });
    }
    var lifeForm = $('#mc-life-form', mount);
    if (lifeForm) {
      var lifeInp = $('#mc-life-need', mount);
      if (lifeInp) {
        lifeInp.addEventListener('input', function () { lifeNeed = lifeInp.value; });
        lifeInp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' && !e.isComposing) {
            e.preventDefault(); lifeNeed = lifeInp.value; var st = readStore(); st.lifeNeed = lifeNeed; writeStore(st); renderCenter();
          }
        });
      }
      lifeForm.addEventListener('submit', function (e) {
        e.preventDefault();
        if (lifeInp) lifeNeed = lifeInp.value;
        var st = readStore(); st.lifeNeed = String(lifeNeed || '').trim(); writeStore(st);
        renderCenter();
      });
    }
  }
  function createCustomNow() {
    var name = String(customName || '').trim();
    var err = validateCustomInput(name);
    if (err) {
      customMsg = err; customMsgKind = 'error';
      renderCenter();
      var inp = $('#mc-custom-name'); if (inp) { try { inp.focus(); } catch (_) {} }
      return false;
    }
    var res = appB().createCustom ? appB().createCustom({ name: name, extra: customDesc, moduleType: customType }) : { ok: false, error: '创建接口不可用' };
    if (!res || !res.ok) {
      customMsg = (res && res.error) || '创建失败，请重试'; customMsgKind = 'error';
      renderCenter();
      return false;
    }
    customName = ''; customDesc = ''; customMsg = ''; customMsgKind = '';
    lastCreated = { id: res.id || '', name: res.name || name };
    view = 'create';
    liveMsg = '已创建「' + (res.name || name) + '」';
    toast('已创建「' + (res.name || name) + '」');
    renderCenter();
    try { scrollInstant(0); } catch (_) {}
    try { var openNew2 = document.querySelector('#mc-create-result [data-mc-open-custom]'); if (openNew2) openNew2.focus({ preventScroll: true }); } catch (_) {}
    return true;
  }
  function handleCenterClick(e) {
    checkOwner();
    var t = e.target;
    if (!t || !t.closest) return false;
    if (!t.closest('.mc-center')) return false;
    var openViewBtn = t.closest('[data-mc-open-view]');
    if (openViewBtn) { e.preventDefault(); openView(openViewBtn.getAttribute('data-mc-open-view')); return true; }
    if (t.closest('[data-mc-back-hub]')) { e.preventDefault(); backToHub(); return true; }
    if (t.closest('[data-mc-open-create]')) { e.preventDefault(); openView('create'); return true; }
    var toolExample = t.closest('[data-mc-tool-example]');
    if (toolExample) {
      e.preventDefault();
      var exVal = toolExample.getAttribute('data-mc-tool-example') || '';
      toolInput = exVal; toolMsgSet('');
      var tdEl = document.getElementById('mc-tool-desc'); if (tdEl) { tdEl.value = exVal; try { tdEl.focus(); } catch (_) {} }
      return true;
    }
    if (t.closest('[data-mc-tool-generate]')) {
      e.preventDefault();
      var tdNow = document.getElementById('mc-tool-desc'); if (tdNow) toolInput = tdNow.value;
      openToolDraftFromInput();
      return true;
    }
    var typeBtn = t.closest('[data-mc-type]');
    if (typeBtn) {
      e.preventDefault();
      customType = typeBtn.getAttribute('data-mc-type') || 'habit';
      var nameEl = document.getElementById('mc-custom-name'); if (nameEl) customName = nameEl.value;
      var descEl = document.getElementById('mc-custom-desc'); if (descEl) customDesc = descEl.value;
      renderCenter();
      return true;
    }
    if (t.closest('[data-mc-create-direct]')) {
      e.preventDefault();
      var nEl = document.getElementById('mc-custom-name'); if (nEl) customName = nEl.value;
      var dEl = document.getElementById('mc-custom-desc'); if (dEl) customDesc = dEl.value;
      createCustomNow();
      return true;
    }
    var filterBtn = t.closest('[data-mc-filter]');
    if (filterBtn) { e.preventDefault(); mineFilter = filterBtn.getAttribute('data-mc-filter') || 'all'; renderCenter(); return true; }
    var discTab = t.closest('[data-mc-discover-tab]');
    if (discTab) { e.preventDefault(); discoverTab = discTab.getAttribute('data-mc-discover-tab') || 'career'; renderCenter(); return true; }
    var menuOpen = t.closest('[data-mc-menu-open]');
    if (menuOpen) { e.preventDefault(); e.stopPropagation(); openMineMenu(menuOpen.getAttribute('data-mc-menu-open')); return true; }
    var mineOpen = t.closest('[data-mc-mine-open]');
    if (mineOpen) { e.preventDefault(); openEntryById(mineOpen.getAttribute('data-mc-mine-open'), mineOpen); return true; }
    var openBuiltin = t.closest('[data-mc-open-builtin]');
    if (openBuiltin) { e.preventDefault(); openEntryById('builtin:' + openBuiltin.getAttribute('data-mc-open-builtin'), openBuiltin); return true; }
    var clearCustomSearch = t.closest('[data-mc-clear-custom-search]');
    if (clearCustomSearch) {
      e.preventDefault(); customSearch = ''; renderMineRowsOnly();
      var si = document.getElementById('mc-custom-search'); if (si) { try { si.focus(); } catch (_) {} }
      return true;
    }
    var continueAdd = t.closest('[data-mc-continue-add]');
    if (continueAdd) {
      e.preventDefault(); customName = ''; customDesc = ''; customMsg = ''; customMsgKind = ''; lastCreated = null; toolInput = ''; toolDraft = null; toolPreviewEntries = [];
      renderCenter(); var ni = document.getElementById('mc-custom-name'); if (ni) { try { ni.focus(); } catch (_) {} }
      return true;
    }
    var clearNeed = t.closest('[data-mc-clear-life-need]');
    if (clearNeed) { e.preventDefault(); lifeNeed = ''; var stc = readStore(); stc.lifeNeed = ''; writeStore(stc); renderCenter(); return true; }
    var prev = t.closest('[data-mc-preview-template]');
    if (prev) {
      e.preventDefault();
      var tid = prev.getAttribute('data-mc-preview-template');
      var pk = prev.getAttribute('data-mc-preview-kind');
      var tpl = templates().find(function (x) { return x.id === tid; });
      if (tpl) openPreview('template', { tpl: tpl, sourceLabel: pk === 'career' ? '当前职业推荐' : (pk === 'interest' ? '兴趣 / 目标推荐' : '生活需求推荐') }, prev);
      return true;
    }
    var prevB = t.closest('[data-mc-preview-builtin]');
    if (prevB) {
      e.preventDefault();
      var bid = prevB.getAttribute('data-mc-preview-builtin');
      var reg = (stateNow().registry || []).find(function (x) { return x.id === bid; });
      if (reg) openPreview('builtin', { reg: reg }, prevB);
      return true;
    }
    var add = t.closest('[data-mc-add-template]');
    if (add) { e.preventDefault(); addTemplate(add.getAttribute('data-mc-add-template')); return true; }
    var ig = t.closest('[data-mc-ignore-template]');
    if (ig) { e.preventDefault(); ignoreTemplate(ig.getAttribute('data-mc-ignore-template'), 'ignore'); return true; }
    var later = t.closest('[data-mc-later-template]');
    if (later) { e.preventDefault(); ignoreTemplate(later.getAttribute('data-mc-later-template'), 'later'); return true; }
    var rest = t.closest('[data-mc-restore-template]');
    if (rest) { e.preventDefault(); restoreTemplate(rest.getAttribute('data-mc-restore-template')); return true; }
    var openTpl = t.closest('[data-mc-open-template]');
    if (openTpl) {
      e.preventDefault();
      var otid = openTpl.getAttribute('data-mc-open-template');
      var ttpl = templates().find(function (x) { return x.id === otid; });
      var cm = ttpl && findInstalledTemplate(ttpl, stateNow());
      if (cm) openEntryById('custom:' + cm.id); else toast('模块还没有添加');
      return true;
    }
    var openCustom = t.closest('[data-mc-open-custom]');
    if (openCustom) { e.preventDefault(); openEntryById('custom:' + openCustom.getAttribute('data-mc-open-custom')); return true; }
    var editCustom = t.closest('[data-mc-edit-custom]');
    if (editCustom) {
      e.preventDefault();
      var eid = editCustom.getAttribute('data-mc-edit-custom');
      var ecm = (stateNow().customModules || []).find(function (x) { return String(x.id) === String(eid); });
      if (ecm) openEdit(ecm, editCustom);
      return true;
    }
    var toggleCustom = t.closest('[data-mc-toggle-custom]');
    if (toggleCustom) {
      e.preventDefault();
      var tcid = toggleCustom.getAttribute('data-mc-toggle-custom');
      var stc0 = stateNow(); var hiddenList = stc0.hiddenModules || [];
      var isHid = hiddenList.indexOf('custom:' + tcid) >= 0 || hiddenList.indexOf(tcid) >= 0;
      liveMsg = isHid ? '已重新显示该模块入口' : '已隐藏模块入口，数据与历史记录仍保留';
      if (appB().setCustomHidden) appB().setCustomHidden(tcid, !isHid);
      renderCenter();
      return true;
    }
    var moveCustom = t.closest('[data-mc-move-custom]');
    if (moveCustom) {
      e.preventDefault();
      var mcid = moveCustom.getAttribute('data-mc-move-custom');
      var mdir = Number(moveCustom.getAttribute('data-dir')) || 1;
      if (appB().moveCustom) appB().moveCustom(mcid, mdir);
      return true;
    }
    var delCustom = t.closest('[data-mc-delete-custom]');
    if (delCustom) {
      e.preventDefault();
      var dcid = delCustom.getAttribute('data-mc-delete-custom');
      var dcm = (stateNow().customModules || []).find(function (x) { return String(x.id) === String(dcid); });
      if (dcm) openDelete(dcm, delCustom);
      return true;
    }
    var chOcc = t.closest('[data-mc-change-occupation]');
    if (chOcc) {
      e.preventDefault();
      if (typeof window.__wrOpenOccupationSettings === 'function') window.__wrOpenOccupationSettings();
      else toast('请到「我的」中切换职业');
      return true;
    }
    var openHub = t.closest('[data-mc-open-hub]');
    if (openHub) {
      e.preventDefault();
      if (typeof bridge().openHubProfile === 'function') bridge().openHubProfile(); else toast('职业画像暂不可用');
      return true;
    }
    var moveB = t.closest('[data-mc-move-builtin]');
    if (moveB) {
      e.preventDefault();
      var mid = moveB.getAttribute('data-mc-move-builtin');
      var dir = Number(moveB.getAttribute('data-dir')) || 1;
      if (appB().moveBuiltin) appB().moveBuiltin(mid, dir);
      return true;
    }
    var togB = t.closest('[data-mc-toggle-builtin]');
    if (togB) {
      e.preventDefault();
      var tid2 = togB.getAttribute('data-mc-toggle-builtin');
      var st2 = stateNow();
      var on = !!(st2.enabled && st2.enabled[tid2]);
      liveMsg = on ? '已隐藏模块入口，历史记录仍保留' : '已启用模块';
      if (appB().setEnabled) appB().setEnabled(tid2, !on);
      renderCenter();
      return true;
    }
    return false;
  }

  function validateCustomInput(name) {
    var n = String(name == null ? customName : name).trim();
    if (!n) return '请先填写模块名称';
    if (n.length > MAX_NAME) return '模块名称不能超过 ' + MAX_NAME + ' 个字（当前 ' + n.length + ' 个字）';
    if (customNameExists(n, stateNow())) return '已有同名模块「' + n + '」，换一个名称试试';
    return '';
  }
  function submitCustomPreview() {
    var name = String(customName || '').trim();
    var err = validateCustomInput(name);
    if (err) {
      customMsg = err; customMsgKind = 'error';
      renderCenter();
      var inp = $('#mc-custom-name'); if (inp) { try { inp.focus(); } catch (_) {} }
      return;
    }
    customMsg = ''; customMsgKind = '';
    openPreview('custom', { name: name, extra: customDesc, moduleType: customType }, document.getElementById('mc-custom-preview-btn'));
  }
  function addTemplate(tplId) {
    var all = templates();
    var tpl = all.find(function (t) { return t.id === tplId; });
    if (!tpl) { toast('模板不存在'); return false; }
    var st = stateNow();
    if (findInstalledTemplate(tpl, st)) {
      liveMsg = '「' + tpl.name + '」已添加';
      toast('「' + tpl.name + '」已在你的自定义模块中');
      renderCenter();
      return false;
    }
    var ok = false;
    try { ok = bridge().addHubTemplate ? bridge().addHubTemplate(tpl.id, { noReload: true }) : false; } catch (_) { ok = false; }
    if (ok) {
      liveMsg = '已添加「' + tpl.name + '」到你的自定义模块';
      toast('已添加「' + tpl.name + '」');
      try { if (typeof wbB().refresh === 'function') wbB().refresh(); } catch (_) {}
      if (previewState && previewState.kind === 'template' && previewState.tplId === tpl.id) {
        previewState.tpl = tpl;
        renderPreview();
      } else {
        renderCenter();
      }
      return true;
    }
    liveMsg = '添加失败，请稍后重试';
    renderCenter();
    return false;
  }
  function ignoreTemplate(tplId, kind) {
    var store = readStore();
    if (kind === 'ignore') {
      if (store.ignored.indexOf(tplId) < 0) store.ignored.push(tplId);
      store.later = store.later.filter(function (x) { return x !== tplId; });
    } else {
      if (store.later.indexOf(tplId) < 0) store.later.push(tplId);
      store.ignored = store.ignored.filter(function (x) { return x !== tplId; });
    }
    writeStore(store);
    renderCenter();
  }
  function restoreTemplate(tplId) {
    var store = readStore();
    store.ignored = store.ignored.filter(function (x) { return x !== tplId; });
    store.later = store.later.filter(function (x) { return x !== tplId; });
    writeStore(store);
    renderCenter();
  }
  function openEntryById(id, trigger) {
    var ok = false;
    var tEl = trigger || document.activeElement;
    try {
      moduleReturnCtx = {
        id: String(id || ''), view: view, mineFilter: mineFilter, customSearch: customSearch,
        scrollY: (window.scrollY || 0), trigger: tEl,
        focusSel: (tEl && tEl.id) ? ('#' + tEl.id) : (tEl && tEl.getAttribute && tEl.getAttribute('data-mc-mine-open') ? '[data-mc-mine-open="' + tEl.getAttribute('data-mc-mine-open') + '"]' : (tEl && tEl.getAttribute && tEl.getAttribute('data-mc-open-builtin') ? '[data-mc-open-builtin="' + tEl.getAttribute('data-mc-open-builtin') + '"]' : ''))
      };
    } catch (_) { moduleReturnCtx = null; }
    try { if (typeof wbB().openById === 'function') ok = wbB().openById(id); } catch (_) { ok = false; }
    if (!ok) {
      var mid = String(id || '');
      if (mid.indexOf('builtin:') === 0) { try { window.__wrOpenModule && window.__wrOpenModule(mid.slice(8)); ok = true; } catch (_) {} }
      else if (mid.indexOf('custom:') === 0) { try { window.__wrOpenModule && window.__wrOpenModule(mid); ok = true; } catch (_) {} }
    }
    if (!ok) moduleReturnCtx = null;
    return ok;
  }
  function restoreModuleReturn() {
    var ctx = moduleReturnCtx;
    moduleReturnCtx = null;
    if (!ctx) return;
    function focusReturnTarget() {
      try {
        var target = null;
        if (ctx.trigger && ctx.trigger.isConnected && ctx.trigger.focus) target = ctx.trigger;
        if (!target && ctx.focusSel) { try { target = document.querySelector(ctx.focusSel); } catch (_) {} }
        if (!target) {
          try { target = document.querySelector('[data-mc-mine-open="' + String(ctx.id).replace(/^custom:/, '') + '"]'); } catch (_) {}
        }
        if (target && target.isConnected && target.focus) { try { target.focus({ preventScroll: true }); } catch (_) {} }
      } catch (_) {}
    }
    setTimeout(function () {
      try {
        if (!document.getElementById('view-modules') || !document.getElementById('view-modules').classList.contains('active')) return;
        mineFilter = ctx.mineFilter; customSearch = ctx.customSearch;
        if (view === 'hub' && ctx.view !== 'hub') view = ctx.view;
        if (view === 'mine' || view === 'create' || view === 'discover' || view === 'builtin') {
          renderCenter();
        } else if (view === 'hub') {
          renderCenter();
        }
        window.scrollTo(0, typeof ctx.scrollY === 'number' ? ctx.scrollY : 0);
        focusReturnTarget();
        // 工作台 overlay 轮询会在约 200ms 后重绘并恢复它自己的焦点，这里再补两次确保回到原入口
        setTimeout(focusReturnTarget, 260);
        setTimeout(focusReturnTarget, 480);
      } catch (_) {}
    }, 70);
  }
  document.addEventListener('wr:modal-closed', function () {
    if (moduleReturnCtx) restoreModuleReturn();
  });

  /* ---------------- 弹层事件（document 级委托） ---------------- */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (handleCenterClick(e)) return;
    var menuMask = document.getElementById('mc-menu-mask');
    if (menuMask && menuMask.contains(t)) {
      if (t.closest('[data-mc-menu-close]')) { e.preventDefault(); closeModuleMenu(); return; }
      var mi = t.closest('[data-mc-menu-act]');
      if (mi) { e.preventDefault(); runMenuAction(mi.getAttribute('data-mc-menu-act')); return; }
      return;
    }
    if (t.closest('#wb-template-preview')) return; // 工作台自带模板预览保持原逻辑
    var pvMask = document.getElementById('mc-preview-mask');
    if (pvMask && pvMask.contains(t)) {
      if (t.closest('[data-mc-pv-close]')) { e.preventDefault(); e.stopPropagation(); closePreview(); return; }
      var openE = t.closest('[data-mc-pv-open-entry]');
      if (openE) {
        e.preventDefault(); e.stopPropagation();
        var id = openE.getAttribute('data-mc-pv-open-entry');
        var okOpen = openEntryById(id);
        if (okOpen) closePreview();
        return;
      }
      var openB = t.closest('[data-mc-pv-open-builtin]');
      if (openB) {
        e.preventDefault(); e.stopPropagation();
        var bid = openB.getAttribute('data-mc-pv-open-builtin');
        openEntryById('builtin:' + bid);
        closePreview();
        return;
      }
      var addPv = t.closest('[data-mc-pv-add]');
      if (addPv) {
        e.preventDefault(); e.stopPropagation();
        var tid = addPv.getAttribute('data-mc-pv-add');
        addTemplate(tid);
        return;
      }
      var createPv = t.closest('[data-mc-pv-create]');
      if (createPv) {
        e.preventDefault(); e.stopPropagation();
        if (!previewState || previewState.kind !== 'custom') return;
        if (previewState.existing) { closePreview(); return; }
        var legacyTool = previewState.toolPreview || null;
        if (legacyTool) legacyTool.name = previewState.name;
        var res = appB().createCustom ? appB().createCustom({ name: previewState.name, extra: previewState.extra, moduleType: previewState.moduleType || customType, tool: legacyTool }) : { ok: false, error: '创建接口不可用' };
        if (!res || !res.ok) {
          var foot = document.querySelector('#mc-preview-mask .mc-modal-foot');
          if (foot) {
            var existingErr = document.querySelector('#mc-preview-mask .mc-pv-create-err');
            if (existingErr && existingErr.parentNode) existingErr.parentNode.removeChild(existingErr);
            var err = document.createElement('div');
            err.className = 'mc-form-msg error mc-pv-create-err';
            err.setAttribute('role', 'alert');
            err.textContent = (res && res.error) || '创建失败，请重试';
            foot.parentNode.insertBefore(err, foot);
          }
          return;
        }
        var createdName = res.name || previewState.name;
        var createdId = res.id || '';
        customName = ''; customDesc = ''; customMsg = ''; customMsgKind = '';
        customType = 'habit';
        view = 'create';
        customSearch = '';
        lastCreated = { id: createdId, name: createdName, tool: true };
        closePreview();
        liveMsg = '已创建「' + createdName + '」';
        toast('已创建「' + createdName + '」');
        renderCenter();
        return;
      }
      return;
    }
    var delMask = document.getElementById('mc-delete-mask');
    if (delMask && delMask.contains(t)) {
      if (t.closest('[data-mc-delete-close]')) { e.preventDefault(); e.stopPropagation(); closeDelete(); return; }
      var delConfirm = t.closest('[data-mc-delete-confirm]');
      if (delConfirm) {
        e.preventDefault(); e.stopPropagation();
        if (!deleteState) return;
        var dres = appB().deleteCustom ? appB().deleteCustom(deleteState.id) : { ok: false, error: '删除接口不可用' };
        if (!dres || !dres.ok) {
          toast((dres && dres.error) || '删除失败，请重试');
          return;
        }
        var dname = deleteState.name;
        if (lastCreated && String(lastCreated.id) === String(deleteState.id)) lastCreated = null;
        closeDelete();
        liveMsg = '已删除「' + dname + '」';
        toast('已删除「' + dname + '」');
        renderCenter();
        return;
      }
      return;
    }
    var editMask = document.getElementById('mc-edit-mask');
    if (editMask && editMask.contains(t)) {
      if (t.closest('[data-mc-edit-close]')) { e.preventDefault(); e.stopPropagation(); closeEdit(); return; }
      var save = t.closest('[data-mc-edit-save]');
      if (save) {
        e.preventDefault(); e.stopPropagation();
        if (!editState) return;
        var ni = $('#mc-edit-name'); var ei = $('#mc-edit-extra');
        var resE = appB().renameCustom ? appB().renameCustom(editState.id, ni ? ni.value : editState.name, ei ? ei.value : editState.extra) : { ok: false, error: '保存接口不可用' };
        if (!resE || !resE.ok) {
          editState.name = ni ? ni.value : editState.name;
          editState.extra = ei ? ei.value : editState.extra;
          editState.error = (resE && resE.error) || '保存失败';
          renderEdit();
          return;
        }
        closeEdit();
        liveMsg = '已保存模块修改';
        renderCenter();
        return;
      }
      return;
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (document.getElementById('mc-menu-mask')) { e.preventDefault(); closeModuleMenu(); return; }
    if (document.getElementById('mc-tool-preview-mask')) { e.preventDefault(); closeToolPreview(); return; }
    if (document.getElementById('mc-preview-mask')) { e.preventDefault(); closePreview(); return; }
    if (document.getElementById('mc-delete-mask')) { e.preventDefault(); closeDelete(); return; }
    if (document.getElementById('mc-edit-mask')) { e.preventDefault(); closeEdit(); return; }
  });

  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'wb-search-input') { try { syncWorkbenchMode(); } catch (_) {} }
  }, true);
  document.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('#wb-search-clear')) setTimeout(syncWorkbenchMode, 0);
  }, true);
  window.__wrMountModulesCenter = function () {
    var mount = $('#mc-center-mount');
    if (!mount) return;
    if (mount.dataset.mcMounted === '1' && mount.querySelector('.mc-center')) { try { syncWorkbenchMode(); } catch (_) {} return; }
    mount.dataset.mcMounted = '1';
    renderCenter();
    try { syncWorkbenchMode(); } catch (_) {}
  };
  window.__wrModuleCenterBridge = {
    getView: function () { return view; },
    openView: function (v) { openView(v); },
    backToHub: backToHub,
    getActiveTab: function () { return activeTab; },
    setActiveTab: function (tab) {
      if (['career', 'life', 'interest'].indexOf(tab) >= 0) { discoverTab = tab; view = 'discover'; renderCenter(); }
      else if (['custom', 'mine'].indexOf(tab) >= 0) { openView('mine'); }
      else if (tab === 'create') { openView('create'); }
      else if (tab === 'builtin') { openView('builtin'); }
    },
    getRecommendations: function (kind) {
      var st = stateNow();
      return kind === 'career' ? careerRecommendations(st).map(function (r) { return r.tpl; }) : lifeRecommendations(lifeNeed || readStore().lifeNeed).map(function (r) { return r.tpl; });
    },
    previewTemplate: function (id, trigger) {
      var tpl = templates().find(function (t) { return t.id === id; });
      if (!tpl) return false;
      var isCareer = tpl.careerRoles && tpl.careerRoles.length;
      openPreview('template', { tpl: tpl, sourceLabel: isCareer ? '本地职业模板' : '本地生活模板' }, trigger);
      return true;
    },
    previewBuiltin: function (id, trigger) {
      var reg = (stateNow().registry || []).find(function (r) { return r.id === id; });
      if (!reg) return false;
      openPreview('builtin', { reg: reg }, trigger);
      return true;
    },
    openCustomPreview: function (payload) {
      customName = String(payload && payload.name || '');
      customDesc = String(payload && payload.extra || '');
      if (payload && payload.moduleType) customType = payload.moduleType;
      var err = validateCustomInput(customName);
      if (err) { customMsg = err; customMsgKind = 'error'; renderCenter(); return { ok: false, error: err }; }
      openPreview('custom', { name: customName, extra: customDesc, moduleType: customType });
      return { ok: true };
    },
    closePreview: closePreview,
    getPreviewState: function () { return previewState; },
    ignore: function (id, type) { ignoreTemplate(id, type === 'later' ? 'later' : 'ignore'); },
    restore: restoreTemplate,
    addTemplate: addTemplate,
    openAdjustCustom: openAdjustCustom,
    setLifeNeed: function (v) { lifeNeed = String(v || ''); var st = readStore(); st.lifeNeed = lifeNeed.trim(); writeStore(st); renderCenter(); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { try { window.__wrMountModulesCenter(); } catch (_) {} });
  else { try { window.__wrMountModulesCenter(); } catch (_) {} }
})();
