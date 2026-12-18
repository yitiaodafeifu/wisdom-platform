/* ==========================================================================
   task-025 · 情境模式与生活场景
   - 日常 / 学习 / 工作 / 睡前 / 周末 / 低能量 + 自定义模式（新建/复制/重命名/删除）
   - 每模式可设：常用模块与顺序、快捷操作、首页重点、背景/壁纸、小黑、声音与动画、专注时长、提醒策略
   - 模式只叠加临时覆盖层，不改写个人设置；离开模式自动恢复
   - 首页日期旁轻量切换入口；上次选择默认保留；按时间建议/自动切换需用户明确开启，手动优先
   ========================================================================== */
(function () {
  'use strict';
  var STORE_KEY = 'wisdom_context_modes_v1';
  var TOKEN_KEY = 'wisdom_auth_token_v1';
  var EMAIL_KEY = 'wisdom_auth_email_v1';
  var HOME_FOCUS_LABEL = { '': '智能（沿用现有重点）', event: '日程优先', task: '待办优先', focus: '专注/进行中优先', lowest: '最容易开始的小事' };
  var BG_OPTS = [['', '跟随个人外观'], ['clear', '清透亮色'], ['white', '纯白素色'], ['wallpaper', '动态壁纸']];
  var PET_OPTS = [['inherit', '跟随个人设置'], ['quiet', '安静陪伴'], ['normal', '正常陪伴'], ['active', '活跃陪伴'], ['hidden', '完全隐藏']];
  var SOUND_OPTS = [['inherit', '跟随个人设置'], ['on', '保持开启（若个人未静音）'], ['off', '模式内静音']];
  var ANIM_OPTS = [['inherit', '跟随个人设置'], ['full', '完整'], ['reduce', '减弱'], ['off', '关闭']];
  var REMIND_OPTS = [['inherit', '跟随个人设置'], ['gentle', '温和：普通建议可延后'], ['quiet', '安静：仅保留重要提醒']];
  var MODULE_OPTIONS = [
    { id: 'builtin:work', name: '课表', icon: '📚' },
    { id: 'builtin:tasks', name: '待办', icon: '✅' },
    { id: 'builtin:memo', name: '备忘录', icon: '📝' },
    { id: 'builtin:sleep', name: '睡眠记录', icon: '😴' },
    { id: 'ext:focus', name: '专注空间', icon: '🎧' },
    { id: 'ext:goals', name: '学习计划 / 目标拆解', icon: '🎯' },
    { id: 'ext:events', name: '日程安排', icon: '📅' },
    { id: 'ext:tomorrow', name: '明日安排', icon: '📅' },
    { id: 'ext:evening_review', name: '晚间回顾', icon: '🌙' },
    { id: 'ext:report', name: '回顾与报告', icon: '📊' },
    { id: 'ext:timeline', name: '人生时间轴', icon: '🕰️' },
    { id: 'ext:record', name: '记一笔消费', icon: '💰' },
    { id: 'ext:inbox', name: '待整理收件箱', icon: '📥' }
  ];
  var QUICK_OPTIONS = [
    { id: 'capture', label: '记一笔', icon: '✍️' },
    { id: 'focus', label: '开始专注', icon: '🎧' },
    { id: 'tasks', label: '打开待办', icon: '✅' },
    { id: 'events', label: '查看日程', icon: '📅' },
    { id: 'goals', label: '学习计划', icon: '🎯' },
    { id: 'work', label: '课表', icon: '📚' },
    { id: 'sleep', label: '记录睡眠', icon: '😴' },
    { id: 'mood', label: '记录心情', icon: '🌤️' },
    { id: 'tomorrow', label: '明日安排', icon: '📅' },
    { id: 'evening_review', label: '晚间回顾', icon: '🌙' },
    { id: 'report', label: '回顾与报告', icon: '📊' },
    { id: 'timeline', label: '时间轴', icon: '🕰️' },
    { id: 'record', label: '记一笔消费', icon: '💰' },
    { id: 'inbox', label: '待整理收件箱', icon: '📥' }
  ];
  var PRESETS = [
    { id: 'daily', name: '日常模式', icon: '🌿', desc: '按你的日常节奏，沿用现有首页重点与提醒', builtin: true,
      settings: { modules: ['builtin:tasks', 'builtin:memo', 'builtin:work', 'ext:goals', 'ext:focus'], quickActions: ['capture', 'tasks', 'events'], homeFocus: '', bg: '', pet: 'inherit', sound: 'inherit', animation: 'inherit', focusMinutes: 25, reminderPolicy: 'inherit' } },
    { id: 'study', name: '学习模式', icon: '📚', desc: '优先课程表、学习计划、专注、待办与学习回顾', builtin: true,
      settings: { modules: ['builtin:work', 'ext:goals', 'ext:focus', 'builtin:tasks', 'ext:report'], quickActions: ['capture', 'focus', 'goals', 'work'], homeFocus: 'focus', bg: '', pet: 'quiet', sound: 'inherit', animation: 'inherit', focusMinutes: 45, reminderPolicy: 'gentle' } },
    { id: 'work', name: '工作模式', icon: '💼', desc: '优先日程、会议、任务与工作记录', builtin: true,
      settings: { modules: ['ext:events', 'builtin:tasks', 'builtin:memo'], quickActions: ['capture', 'events', 'tasks'], homeFocus: 'event', bg: '', pet: 'normal', sound: 'inherit', animation: 'reduce', focusMinutes: 25, reminderPolicy: 'gentle' } },
    { id: 'bedtime', name: '睡前模式', icon: '🌙', desc: '降低动画，突出睡眠、心情、明日安排与晚间回顾', builtin: true,
      settings: { modules: ['builtin:sleep', 'ext:tomorrow', 'ext:evening_review'], quickActions: ['sleep', 'mood', 'tomorrow', 'evening_review'], homeFocus: '', bg: '', pet: 'quiet', sound: 'off', animation: 'reduce', focusMinutes: 15, reminderPolicy: 'quiet' } },
    { id: 'weekend', name: '周末模式', icon: '☀️', desc: '轻松安排，回顾一周、记录生活', builtin: true,
      settings: { modules: ['ext:report', 'ext:timeline', 'ext:record', 'builtin:memo'], quickActions: ['capture', 'report', 'timeline', 'record'], homeFocus: 'task', bg: '', pet: 'normal', sound: 'inherit', animation: 'inherit', focusMinutes: 25, reminderPolicy: 'gentle' } },
    { id: 'lowenergy', name: '低能量模式', icon: '🪫', desc: '只展示一件最容易开始的小事，减少信息密度和催促', builtin: true,
      settings: { modules: ['builtin:tasks'], quickActions: ['capture'], homeFocus: 'lowest', bg: '', pet: 'quiet', sound: 'off', animation: 'reduce', focusMinutes: 10, reminderPolicy: 'quiet' } }
  ];
  var store = null;
  var chipSignature = '';
  var stripSignature = '';
  var editBuffer = null;
  var observer = null;

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function ownerKey() {
    try {
      if (!localStorage.getItem(TOKEN_KEY)) return '__local__';
      return String(localStorage.getItem(EMAIL_KEY) || 'account').trim().toLowerCase() || 'account';
    } catch (_) { return '__local__'; }
  }
  function normalizeSettings(s, fallback) {
    var base = fallback || PRESETS[0].settings;
    s = s && typeof s === 'object' ? s : {};
    var out = {
      modules: Array.isArray(s.modules) ? s.modules.filter(function (x) { return typeof x === 'string' && x; }).slice(0, 20) : (Array.isArray(base.modules) ? base.modules.slice() : []),
      quickActions: Array.isArray(s.quickActions) ? s.quickActions.filter(function (x) { return typeof x === 'string' && x; }).slice(0, 12) : (Array.isArray(base.quickActions) ? base.quickActions.slice() : []),
      homeFocus: (s.homeFocus === 'event' || s.homeFocus === 'task' || s.homeFocus === 'focus' || s.homeFocus === 'lowest') ? s.homeFocus : '',
      bg: (s.bg === 'clear' || s.bg === 'white' || s.bg === 'wallpaper') ? s.bg : '',
      pet: (s.pet === 'quiet' || s.pet === 'normal' || s.pet === 'active' || s.pet === 'hidden') ? s.pet : 'inherit',
      sound: (s.sound === 'on' || s.sound === 'off') ? s.sound : 'inherit',
      animation: (s.animation === 'full' || s.animation === 'reduce' || s.animation === 'off') ? s.animation : 'inherit',
      focusMinutes: (Number.isFinite(Number(s.focusMinutes)) && Number(s.focusMinutes) >= 1 && Number(s.focusMinutes) <= 180) ? Math.round(Number(s.focusMinutes)) : (Number(base.focusMinutes) || 25),
      reminderPolicy: (s.reminderPolicy === 'gentle' || s.reminderPolicy === 'quiet') ? s.reminderPolicy : 'inherit'
    };
    return out;
  }
  function normalizeMode(m, preset) {
    var fb = preset || PRESETS[0];
    var mm = m && typeof m === 'object' ? m : {};
    return {
      id: String(mm.id || ('mode_' + Date.now().toString(36))),
      name: String(mm.name || fb.name || '自定义模式').slice(0, 30),
      icon: String(mm.icon || fb.icon || '✨').slice(0, 4),
      desc: String(mm.desc || fb.desc || '自定义模式').slice(0, 80),
      builtin: !!mm.builtin,
      settings: normalizeSettings(mm.settings, fb.settings)
    };
  }
  function defaultsStore() {
    return { version: 1, active: 'daily', autoSuggest: false, manualBucket: '', manualMode: '', lastAutoBucket: '', modes: PRESETS.map(function (p) { return normalizeMode(clone(p), p); }) };
  }
  function loadStore() {
    var o = null;
    try { o = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (_) { o = null; }
    if (!o || o.version !== 1 || !Array.isArray(o.modes) || !o.modes.length) return defaultsStore();
    var modes = [];
    o.modes.forEach(function (m) {
      if (!m || typeof m !== 'object' || !m.id) return;
      var preset = PRESETS.filter(function (p) { return p.id === m.id; })[0];
      var nm = normalizeMode(m, preset);
      if (preset) { nm.builtin = true; nm.icon = m.icon || preset.icon; nm.desc = m.desc || preset.desc; }
      modes.push(nm);
    });
    if (!modes.some(function (m) { return m.id === 'daily'; })) {
      var dp = PRESETS.filter(function (p) { return p.id === 'daily'; })[0];
      modes.unshift(normalizeMode(clone(dp), dp));
    }
    // 旧存储缺少的预设模式补齐（不覆盖用户已修改过的）
    PRESETS.forEach(function (p) {
      if (!modes.some(function (m) { return m.id === p.id; })) modes.push(normalizeMode(clone(p), p));
    });
    var active = modes.some(function (m) { return m.id === o.active; }) ? o.active : 'daily';
    return {
      version: 1, active: active, autoSuggest: o.autoSuggest === true,
      manualBucket: String(o.manualBucket || ''), manualMode: String(o.manualMode || ''),
      lastAutoBucket: String(o.lastAutoBucket || ''), modes: modes
    };
  }
  function saveStore() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (_) {}
  }
  function activeMode() {
    for (var i = 0; i < store.modes.length; i++) if (store.modes[i].id === store.active) return store.modes[i];
    return store.modes[0];
  }
  function modeById(id) { for (var i = 0; i < store.modes.length; i++) if (store.modes[i].id === id) return store.modes[i]; return null; }
  function modeDesc(m) {
    if (!m) return '';
    if (m.id === 'lowenergy' || (m.settings && m.settings.homeFocus === 'lowest')) return '只做一件最容易开始的小事，减少信息密度与催促';
    return m.desc || (m.builtin ? '' : '自定义模式');
  }

  /* ---------------- 时间建议 ---------------- */
  function suggestFor(d) {
    d = d || new Date();
    var day = d.getDay(), h = d.getHours();
    if (day === 0 || day === 6) return { id: 'weekend', reason: '周末时段', label: '周末模式' };
    if (h >= 22 || h < 6) return { id: 'bedtime', reason: '夜间休息时段', label: '睡前模式' };
    if (h >= 9 && h < 12) return { id: 'work', reason: '上午专注工作时段', label: '工作模式' };
    if (h >= 12 && h < 14) return { id: 'daily', reason: '午间时段', label: '日常模式' };
    if (h >= 14 && h < 18) return { id: 'work', reason: '下午工作时段', label: '工作模式' };
    if (h >= 18 && h < 22) return { id: 'study', reason: '晚间学习时段', label: '学习模式' };
    return { id: 'daily', reason: '日常时段', label: '日常模式' };
  }
  function bucketKey(d) {
    d = d || new Date();
    var day = d.getDay(), h = d.getHours();
    var part = (h >= 22 || h < 6) ? 'night' : (h < 12 ? 'am' : (h < 14 ? 'noon' : (h < 18 ? 'pm' : 'eve')));
    if (day === 0 || day === 6) part = 'weekend-' + part;
    return dateKey(d) + ':' + part;
  }
  function autoTick(silent) {
    if (!store || !store.autoSuggest) return false;
    var now = new Date();
    var b = bucketKey(now);
    if (store.manualBucket === b) return false; // 用户手动选择后，本时段尊重手动选择
    if (store.lastAutoBucket === b) return false;
    var sug = suggestFor(now);
    store.lastAutoBucket = b;
    if (!modeById(sug.id)) { saveStore(); return false; }
    if (store.active === sug.id) { saveStore(); return false; }
    store.active = sug.id;
    saveStore();
    applyModeUi();
    if (!silent) toast('已按时间切换到「' + modeById(sug.id).name + '」（可随时手动切换）');
    return true;
  }

  /* ---------------- 应用模式（覆盖层，不写个人设置） ---------------- */
  function openTarget(id) {
    id = String(id || '');
    var b = window.__wrWorkbenchBridge || {};
    try {
      if (id === 'ext:focus' || id === 'focus') { if (b.openFocus) b.openFocus(); return; }
      if (id === 'ext:goals' || id === 'goals') { if (b.openGoals) b.openGoals(); return; }
      if (id === 'ext:events' || id === 'events') { if (b.openSchedule) b.openSchedule(); return; }
      if (id === 'ext:tomorrow' || id === 'tomorrow') { if (b.openTomorrow) b.openTomorrow(); return; }
      if (id === 'ext:evening_review' || id === 'evening_review') { if (b.openEveningReview) b.openEveningReview(); return; }
      if (id === 'ext:report' || id === 'report') { if (b.openReport) b.openReport(); return; }
      if (id === 'ext:timeline' || id === 'timeline') { if (b.openTimeline) b.openTimeline(); return; }
      if (id === 'ext:inbox' || id === 'inbox') { if (window.__wrOpenInbox) window.__wrOpenInbox(); return; }
      if (id === 'ext:quick_capture' || id === 'capture') { if (window.__wrOpenQuickCapture) window.__wrOpenQuickCapture(); return; }
      if (id === 'ext:record' || id === 'record') { if (window.__wrOpenQuickCapture) window.__wrOpenQuickCapture(); return; }
      if (id === 'mood' || id === 'sleep') { if (window.__wrOpenQuickCapture) window.__wrOpenQuickCapture(); return; }
      if (id === 'builtin:work' || id === 'work') { if (window.__wrOpenModule) window.__wrOpenModule('work'); return; }
      if (id === 'builtin:tasks' || id === 'tasks') { if (window.__wrOpenModule) window.__wrOpenModule('tasks'); return; }
      if (id === 'builtin:memo' || id === 'memo') { if (window.__wrOpenModule) window.__wrOpenModule('memo'); return; }
      if (id === 'builtin:sleep') { if (window.__wrOpenModule) window.__wrOpenModule('sleep'); return; }
      if (window.__wrOpenModule && id.indexOf('builtin:') === 0) { window.__wrOpenModule(id.slice(8)); return; }
      if (window.__wrSearchBridge && window.__wrSearchBridge.open) { window.__wrSearchBridge.open(); }
    } catch (_) {}
  }
  function applyModeUi() {
    var m = activeMode();
    var st = m.settings;
    var body = document.body;
    if (!body) return;
    body.setAttribute('data-wr-mode', m.id);
    body.classList.toggle('wr-mode-lowenergy', m.id === 'lowenergy' || st.homeFocus === 'lowest');
    body.classList.toggle('wr-mode-anim-reduce', st.animation === 'reduce');
    body.classList.toggle('wr-mode-anim-off', st.animation === 'off');
    body.classList.toggle('wr-mode-pet-hidden', st.pet === 'hidden');
    // 通过全局函数供既有模块读取（不改写任何个人偏好键）
    window.__wrModePetMode = function () { return st.pet === 'inherit' ? '' : st.pet; };
    window.__wrModeMute = st.sound === 'off';
    window.__wrModeAnimLevel = function () { return st.animation; };
    window.__wrModeFocusPref = function () { return st.homeFocus || ''; };
    window.__wrModeFocusMinutes = function () { return Number(st.focusMinutes) || 0; };
    window.__wrModeReminderPolicy = function () { return st.reminderPolicy || 'inherit'; };
    window.__wrModeActiveId = function () { return m.id; };
    try { if (typeof window.__wrAppearanceSetModeOverride === 'function') window.__wrAppearanceSetModeOverride({ bg: st.bg || '' }); } catch (_) {}
    try { if (typeof window.__wrRefreshPetMode === 'function') window.__wrRefreshPetMode(); } catch (_) {}
    try { if (typeof window.__wrRefreshPetYield === 'function') setTimeout(window.__wrRefreshPetYield, 30); } catch (_) {}
    updateChip();
    renderStrip();
    if (document.getElementById('wr-mode-mask')) renderPanel();
    // 仅刷新首页重点以反映模式偏好；不重建整个 App，不触碰输入/专注计时
    try {
      var activeTab = document.querySelector('.dock-item.active');
      if (activeTab && activeTab.getAttribute('data-tab') === 'today' && typeof window.__wrAppRefresh === 'function') {
        window.__wrAppRefresh('today');
      }
    } catch (_) {}
  }

  /* ---------------- 首页日期旁入口与模式条 ---------------- */
  function ensureTodayUi() {
    var view = document.getElementById('view-today');
    if (!view) return;
    var line = view.querySelector('.home-date-line');
    if (line && !line.querySelector('#wr-mode-chip')) {
      var chip = document.createElement('button');
      chip.type = 'button'; chip.id = 'wr-mode-chip'; chip.className = 'wr-mode-chip';
      chip.setAttribute('aria-haspopup', 'dialog');
      chip.setAttribute('aria-label', '切换情境模式');
      chip.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openPanel(); });
      line.appendChild(chip);
    }
    updateChip();
    renderStrip();
  }
  function updateChip() {
    var m = activeMode();
    var chip = document.getElementById('wr-mode-chip');
    if (!chip) return;
    var sig = m.id + '|' + m.icon + '|' + m.name;
    if (chip.getAttribute('data-mode-sig') !== sig) {
      chipSignature = sig;
      chip.setAttribute('data-mode-sig', sig);
      chip.innerHTML = '<span aria-hidden="true">' + esc(m.icon) + '</span> <span class="wr-mode-chip-name">' + esc(m.name) + '</span> <span class="wr-mode-chip-caret" aria-hidden="true">▾</span>';
      chip.setAttribute('aria-label', '切换情境模式：当前' + m.name);
      chip.setAttribute('data-mode-id', m.id);
    }
  }
  function stripPayload() {
    var m = activeMode();
    var st = m.settings;
    var actions = (st.quickActions || []).map(function (id) { return QUICK_OPTIONS.filter(function (x) { return x.id === id; })[0]; }).filter(Boolean);
    var mods = (st.modules || []).map(function (id) { return MODULE_OPTIONS.filter(function (x) { return x.id === id; })[0]; }).filter(Boolean);
    if (m.id === 'lowenergy' || st.homeFocus === 'lowest') {
      return { id: m.id, name: m.name, icon: m.icon, desc: modeDesc(m), actions: actions.slice(0, 1), modules: [] };
    }
    // 避免同一入口在快捷操作与模块里重复展示
    var quickTargets = actions.map(function (a) { return a.id; });
    mods = mods.filter(function (x) { return quickTargets.indexOf(x.id) < 0 && quickTargets.indexOf(x.id.replace('builtin:', '').replace('ext:', '')) < 0; });
    return { id: m.id, name: m.name, icon: m.icon, desc: modeDesc(m), actions: actions, modules: mods };
  }
  function renderStrip() {
    var view = document.getElementById('view-today');
    if (!view) return;
    var m = activeMode();
    var old = document.getElementById('wr-mode-strip');
    if (m.id === 'daily') {
      if (old) { old.remove(); stripSignature = ''; }
      return;
    }
    var p = stripPayload();
    var sig = JSON.stringify(p);
    if (sig === stripSignature && old) return;
    stripSignature = sig;
    var html = '<div class="wr-mode-strip-inner">' +
      '<div class="wr-mode-strip-head"><span class="wr-mode-strip-name"><span aria-hidden="true">' + esc(p.icon) + '</span> ' + esc(p.name) + '</span>' +
      '<span class="wr-mode-strip-desc">' + esc(p.desc) + '</span>' +
      '<button type="button" class="wr-qc-link-btn" data-mode-open-panel="1">切换 / 设置</button></div>';
    if (p.actions.length || p.modules.length) {
      html += '<div class="wr-mode-strip-actions">' +
        p.actions.map(function (a) { return '<button type="button" class="wr-mode-action-btn" data-mode-action="' + esc(a.id) + '"><span aria-hidden="true">' + esc(a.icon || '✨') + '</span> ' + esc(a.label) + '</button>'; }).join('') +
        p.modules.map(function (x) { return '<button type="button" class="wr-mode-action-btn wr-mode-module-btn" data-mode-module="' + esc(x.id) + '"><span aria-hidden="true">' + esc(x.icon || '🧩') + '</span> ' + esc(x.name) + '</button>'; }).join('') +
      '</div>';
    }
    html += '</div>';
    if (old) { old.innerHTML = html; }
    else {
      var strip = document.createElement('section');
      strip.id = 'wr-mode-strip'; strip.className = 'wr-mode-strip';
      strip.setAttribute('aria-label', p.name + '快捷区');
      strip.innerHTML = html;
      var follow = view.querySelector('.home-followups') || view.querySelector('.home-quick-btn');
      if (follow && follow.parentNode) follow.parentNode.insertBefore(strip, follow.nextSibling);
      else view.appendChild(strip);
    }
  }

  /* ---------------- 面板 ---------------- */
  function closePanel() {
    var m = document.getElementById('wr-mode-mask'); if (m) m.remove();
  }
  function openPanel(trigger) {
    closePanel();
    var mask = document.createElement('div');
    mask.id = 'wr-mode-mask'; mask.className = 'wr-auth-mask wr-mode-mask';
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-mode-card" role="dialog" aria-modal="true" aria-label="情境模式">' +
      '<div class="wr-auth-head"><div><div class="wr-auth-title">🌿 情境模式</div><div class="wr-auth-sub">按当前状态调整首页重点、模块和陪伴；只叠加临时的模式覆盖，离开模式会恢复你的个人设置，也不会关闭重要提醒。</div></div>' +
      '<button type="button" class="wr-auth-close" id="wr-mode-x" aria-label="关闭情境模式">×</button></div>' +
      '<div id="wr-mode-body"></div></div>';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closePanel(); });
    renderPanel();
  }
  function renderPanel() {
    var mask = document.getElementById('wr-mode-mask');
    if (!mask) return;
    var body = mask.querySelector('#wr-mode-body');
    if (!body) return;
    var cur = activeMode();
    var sug = suggestFor(new Date());
    var sugMode = modeById(sug.id);
    var auto = store.autoSuggest === true;
    var modesHtml = store.modes.map(function (m) {
      var on = m.id === cur.id;
      return '<button type="button" class="wr-mode-option' + (on ? ' active' : '') + '" data-mode-id="' + esc(m.id) + '" role="option" aria-selected="' + (on ? 'true' : 'false') + '">' +
        '<span class="wr-mode-opt-icon" aria-hidden="true">' + esc(m.icon) + '</span>' +
        '<span class="wr-mode-opt-main"><span class="wr-mode-opt-name">' + esc(m.name) + (m.builtin ? '' : ' <span class="wr-mode-opt-tag">自定义</span>') + '</span>' +
        '<span class="wr-mode-opt-desc">' + esc(modeDesc(m)) + '</span></span>' +
        '<span class="wr-mode-opt-check" aria-hidden="true">' + (on ? '✓' : '') + '</span></button>';
    }).join('');
    body.innerHTML =
      '<div class="wr-mode-suggest" id="wr-mode-suggest">当前时段建议：<b>' + esc(sugMode ? sugMode.name : sug.label) + '</b>（' + esc(sug.reason) + '）' +
        (cur.id !== sug.id ? '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-mode-apply-suggest">切换到' + esc(sugMode ? sugMode.name : sug.label) + '</button>' : '<span class="wr-mode-suggest-ok">当前已匹配</span>') +
      '</div>' +
      '<label class="wr-mode-auto-row"><input type="checkbox" id="wr-mode-auto"' + (auto ? ' checked' : '') + '> <span><b>按时间自动建议切换</b><span class="wr-mode-auto-desc">默认关闭，必须由你明确开启；开启后到新的时间段会自动建议切换，你手动选择后会优先保留手动选择。</span></span></label>' +
      '<div class="wr-mode-list" role="listbox" aria-label="选择模式">' + modesHtml + '</div>' +
      '<div class="wr-mode-actions">' +
        '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-mode-edit">编辑当前设置</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-mode-create">＋ 新建模式</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-mode-copy">复制当前</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-mode-rename">重命名</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn wr-loop-danger-btn" id="wr-mode-delete"' + (cur.id === 'daily' ? ' disabled title="日常模式为保底模式，不能删除"' : '') + '>删除当前</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" data-mode-close="1">关闭</button>' +
      '</div>' +
      '<div class="wr-mode-foot-note">当前模式：' + esc(cur.icon + ' ' + cur.name) + ' · 上次选择会保留；离开模式时恢复个人背景、小黑、声音与动画设置。</div>';
  }
  function setActive(id, opts) {
    opts = opts || {};
    if (!modeById(id)) return false;
    var prev = store.active;
    store.active = id;
    var now = new Date();
    if (opts.manual) {
      var b = bucketKey(now);
      store.manualBucket = b;
      store.manualMode = id;
      store.lastAutoBucket = b; // 本时段不再自动切走
    }
    saveStore();
    applyModeUi();
    if (opts.manual && prev !== id) {
      var m = activeMode();
      toast('已切换到「' + m.name + '」' + (m.id === 'daily' ? '' : '（离开模式会恢复个人设置）'));
    }
    return true;
  }
  function createMode(opts) {
    opts = opts || {};
    var base = opts.from ? clone(modeById(opts.from) || activeMode()) : null;
    var n = 1;
    while (store.modes.some(function (m) { return m.name === ('自定义模式 ' + n); })) n++;
    var id = 'mode_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5);
    var mode;
    if (base) {
      mode = normalizeMode({ id: id, name: opts.name || (base.name + ' 副本'), icon: base.icon || '✨', desc: base.desc, builtin: false, settings: base.settings }, base);
    } else {
      mode = normalizeMode({ id: id, name: opts.name || ('自定义模式 ' + n), icon: '✨', desc: '自定义模式', builtin: false, settings: defaultsStore().modes[0].settings }, PRESETS[0]);
    }
    store.modes.push(mode);
    store.active = id;
    store.manualBucket = bucketKey(new Date());
    store.manualMode = id;
    saveStore();
    applyModeUi();
    return mode;
  }

  /* ---------------- 编辑器 ---------------- */
  function closeEditor() {
    var m = document.getElementById('wr-mode-edit-mask'); if (m) m.remove();
    editBuffer = null;
  }
  function openEditor(modeId, focusName) {
    var mode = modeById(modeId);
    if (!mode) return;
    closeEditor();
    editBuffer = { id: mode.id, settings: clone(mode.settings), name: mode.name, icon: mode.icon };
    var mask = document.createElement('div');
    mask.id = 'wr-mode-edit-mask'; mask.className = 'wr-auth-mask wr-mode-edit-mask';
    document.body.appendChild(mask);
    renderEditor();
    if (focusName) {
      setTimeout(function () { var inp = document.getElementById('wr-mode-edit-name'); if (inp) { inp.focus(); inp.select && inp.select(); } }, 40);
    }
  }
  function syncEditorFields() {
    var mask = document.getElementById('wr-mode-edit-mask');
    if (!mask || !editBuffer) return;
    var nameEl = mask.querySelector('#wr-mode-edit-name'); if (nameEl) editBuffer.name = nameEl.value;
    var f = mask.querySelector('#wr-mode-edit-focus'); if (f) editBuffer.settings.homeFocus = f.value;
    var bg = mask.querySelector('#wr-mode-edit-bg'); if (bg) editBuffer.settings.bg = bg.value;
    var pet = mask.querySelector('#wr-mode-edit-pet'); if (pet) editBuffer.settings.pet = pet.value;
    var snd = mask.querySelector('#wr-mode-edit-sound'); if (snd) editBuffer.settings.sound = snd.value;
    var an = mask.querySelector('#wr-mode-edit-anim'); if (an) editBuffer.settings.animation = an.value;
    var fm = mask.querySelector('#wr-mode-edit-focus-min'); if (fm && fm.value !== '') editBuffer.settings.focusMinutes = Number(fm.value);
    var rm = mask.querySelector('#wr-mode-edit-remind'); if (rm) editBuffer.settings.reminderPolicy = rm.value;
  }
  function renderEditor() {
    var mask = document.getElementById('wr-mode-edit-mask');
    if (!mask || !editBuffer) return;
    syncEditorFields();
    var st = editBuffer.settings;
    var mods = MODULE_OPTIONS.slice().sort(function (a, b) {
      var ia = st.modules.indexOf(a.id), ib = st.modules.indexOf(b.id);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return 0;
    });
    var modRows = mods.map(function (x) {
      var idx = st.modules.indexOf(x.id), on = idx >= 0;
      return '<div class="wr-mode-check-row' + (on ? ' selected' : '') + '" data-mode-mod-row="' + esc(x.id) + '">' +
        '<label class="wr-mode-check"><input type="checkbox" data-mode-mod="' + esc(x.id) + '"' + (on ? ' checked' : '') + '> <span aria-hidden="true">' + esc(x.icon) + '</span> ' + esc(x.name) + '</label>' +
        (on ? '<span class="wr-mode-order-btns"><button type="button" class="wr-qc-link-btn" data-mode-mod-up="' + esc(x.id) + '" aria-label="上移 ' + esc(x.name) + '"' + (idx === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button type="button" class="wr-qc-link-btn" data-mode-mod-down="' + esc(x.id) + '" aria-label="下移 ' + esc(x.name) + '"' + (idx === st.modules.length - 1 ? ' disabled' : '') + '>↓</button></span>' : '') +
      '</div>';
    }).join('');
    var quickRows = QUICK_OPTIONS.map(function (x) {
      var on = st.quickActions.indexOf(x.id) >= 0;
      return '<label class="wr-mode-check wr-mode-quick-check"><input type="checkbox" data-mode-quick="' + esc(x.id) + '"' + (on ? ' checked' : '') + '> <span aria-hidden="true">' + esc(x.icon) + '</span> ' + esc(x.label) + '</label>';
    }).join('');
    function opts(list, val) { return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === val ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); }
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-mode-edit-card" role="dialog" aria-modal="true" aria-label="编辑情境模式">' +
      '<div class="wr-auth-head"><div><div class="wr-auth-title">编辑模式</div><div class="wr-auth-sub">这些设置只属于当前模式；你的个人外观、提醒和记录不会被覆盖。</div></div>' +
      '<button type="button" class="wr-auth-close" id="wr-mode-edit-x" aria-label="关闭模式编辑">×</button></div>' +
      '<div class="wr-mode-edit-body">' +
        '<label class="wr-mode-field">模式名称<input type="text" class="glass-input" id="wr-mode-edit-name" maxlength="30" value="' + esc(editBuffer.name) + '"></label>' +
        '<div class="wr-mode-field"><div class="wr-mode-field-title">常用模块与排列顺序</div><div class="wr-mode-check-list" id="wr-mode-mod-list">' + modRows + '</div></div>' +
        '<div class="wr-mode-field"><div class="wr-mode-field-title">快捷操作</div><div class="wr-mode-quick-list">' + quickRows + '</div></div>' +
        '<div class="wr-mode-grid">' +
          '<label class="wr-mode-field">首页重点偏好<select class="glass-input" id="wr-mode-edit-focus">' + opts(Object.keys(HOME_FOCUS_LABEL).map(function (k) { return [k, HOME_FOCUS_LABEL[k]]; }), st.homeFocus) + '</select></label>' +
          '<label class="wr-mode-field">背景与壁纸<select class="glass-input" id="wr-mode-edit-bg">' + opts(BG_OPTS, st.bg) + '</select></label>' +
          '<label class="wr-mode-field">小黑显示<select class="glass-input" id="wr-mode-edit-pet">' + opts(PET_OPTS, st.pet) + '</select></label>' +
          '<label class="wr-mode-field">声音<select class="glass-input" id="wr-mode-edit-sound">' + opts(SOUND_OPTS, st.sound) + '</select></label>' +
          '<label class="wr-mode-field">动画<select class="glass-input" id="wr-mode-edit-anim">' + opts(ANIM_OPTS, st.animation) + '</select></label>' +
          '<label class="wr-mode-field">专注时长（分钟）<input type="number" class="glass-input" id="wr-mode-edit-focus-min" min="1" max="180" value="' + esc(st.focusMinutes) + '"></label>' +
          '<label class="wr-mode-field">普通提醒策略<select class="glass-input" id="wr-mode-edit-remind">' + opts(REMIND_OPTS, st.reminderPolicy) + '</select></label>' +
        '</div>' +
        '<div class="wr-mode-field-note">提醒策略只影响普通建议的展示节奏，不会关闭你主动设置的重要提醒，也不会改动提醒时间。</div>' +
      '</div>' +
      '<div class="wr-mode-edit-actions"><button type="button" class="glass-btn accent" id="wr-mode-edit-save">保存模式设置</button><button type="button" class="glass-btn" id="wr-mode-edit-cancel">取消</button></div>' +
    '</div>';
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closeEditor(); });
  }
  function saveEditor() {
    if (!editBuffer) return;
    var mask = document.getElementById('wr-mode-edit-mask');
    if (!mask) return;
    syncEditorFields();
    var mode = modeById(editBuffer.id);
    if (!mode) { closeEditor(); return; }
    var nameEl = mask.querySelector('#wr-mode-edit-name');
    var name = nameEl ? String(nameEl.value || '').trim().slice(0, 30) : mode.name;
    if (!name) { toast('模式名称不能为空'); if (nameEl) nameEl.focus(); return; }
    var fm = mask.querySelector('#wr-mode-edit-focus-min');
    var mins = Number(fm && fm.value);
    if (!Number.isFinite(mins) || mins < 1 || mins > 180) { toast('专注时长请填写 1~180 分钟'); if (fm) fm.focus(); return; }
    mode.name = name;
    mode.settings = normalizeSettings({
      modules: editBuffer.settings.modules.slice(),
      quickActions: editBuffer.settings.quickActions.slice(),
      homeFocus: mask.querySelector('#wr-mode-edit-focus').value,
      bg: mask.querySelector('#wr-mode-edit-bg').value,
      pet: mask.querySelector('#wr-mode-edit-pet').value,
      sound: mask.querySelector('#wr-mode-edit-sound').value,
      animation: mask.querySelector('#wr-mode-edit-anim').value,
      focusMinutes: mins,
      reminderPolicy: mask.querySelector('#wr-mode-edit-remind').value
    }, mode.settings);
    saveStore();
    closeEditor();
    applyModeUi();
    toast('已保存「' + mode.name + '」模式设置');
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('#wr-mode-chip') || t.closest('[data-mode-open-panel]')) {
      e.preventDefault(); e.stopPropagation(); openPanel(t.closest('#wr-mode-chip') || t); return;
    }
    if (t.closest('#wr-mode-x') || t.closest('[data-mode-close]')) {
      e.preventDefault(); closePanel(); return;
    }
    var panel = document.getElementById('wr-mode-mask');
    if (panel && panel.contains(t)) {
      if (t.closest('#wr-mode-apply-suggest')) {
        var sug = suggestFor(new Date());
        if (setActive(sug.id, { manual: true })) closePanel();
        return;
      }
      var opt = t.closest('[data-mode-id]');
      if (opt && !t.closest('.wr-mode-edit-mask')) {
        e.preventDefault();
        if (setActive(opt.getAttribute('data-mode-id'), { manual: true })) closePanel();
        return;
      }
      if (t.closest('#wr-mode-edit')) { e.preventDefault(); openEditor(store.active); return; }
      if (t.closest('#wr-mode-rename')) { e.preventDefault(); openEditor(store.active, true); return; }
      if (t.closest('#wr-mode-create')) {
        e.preventDefault();
        var nm = createMode({});
        renderPanel();
        openEditor(nm.id, true);
        return;
      }
      if (t.closest('#wr-mode-copy')) {
        e.preventDefault();
        var cp = createMode({ from: store.active });
        renderPanel();
        if (stripSignature !== undefined) { stripSignature = ''; updateChip(); renderStrip(); }
        toast('已复制当前模式为「' + cp.name + '」');
        return;
      }
      if (t.closest('#wr-mode-delete')) {
        e.preventDefault();
        var cur = activeMode();
        if (cur.id === 'daily') { toast('日常模式为保底模式，不能删除'); return; }
        if (store.modes.length <= 1) { toast('至少保留一个模式'); return; }
        store.modes = store.modes.filter(function (m) { return m.id !== cur.id; });
        store.active = 'daily';
        saveStore();
        applyModeUi();
        renderPanel();
        toast('已删除「' + cur.name + '」，回到日常模式');
        return;
      }
    }
    // 模式条快捷按钮
    var act = t.closest('[data-mode-action]');
    if (act) { e.preventDefault(); openTarget(act.getAttribute('data-mode-action')); return; }
    var mod = t.closest('[data-mode-module]');
    if (mod) { e.preventDefault(); openTarget(mod.getAttribute('data-mode-module')); return; }
    // 编辑器事件
    var ed = document.getElementById('wr-mode-edit-mask');
    if (ed && ed.contains(t) && editBuffer) {
      if (t.closest('#wr-mode-edit-cancel') || t.closest('#wr-mode-edit-x')) { e.preventDefault(); closeEditor(); return; }
      if (t.closest('#wr-mode-edit-save')) { e.preventDefault(); saveEditor(); return; }
      var up = t.closest('[data-mode-mod-up]');
      if (up) {
        var uid = up.getAttribute('data-mode-mod-up');
        var arr = editBuffer.settings.modules; var i = arr.indexOf(uid);
        if (i > 0) { arr.splice(i, 1); arr.splice(i - 1, 0, uid); renderEditor(); }
        return;
      }
      var dn = t.closest('[data-mode-mod-down]');
      if (dn) {
        var did = dn.getAttribute('data-mode-mod-down');
        var arr2 = editBuffer.settings.modules; var j = arr2.indexOf(did);
        if (j >= 0 && j < arr2.length - 1) { arr2.splice(j, 1); arr2.splice(j + 1, 0, did); renderEditor(); }
        return;
      }
    }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'wr-mode-auto') {
      store.autoSuggest = !!t.checked;
      if (store.autoSuggest) { store.lastAutoBucket = ''; store.manualBucket = ''; }
      saveStore();
      renderPanel();
      if (store.autoSuggest) {
        toast('已开启按时间自动建议切换（手动选择后本时段优先保留）');
        autoTick(false);
      } else {
        toast('已关闭按时间自动切换，仅保留建议');
      }
      return;
    }
    var ed = document.getElementById('wr-mode-edit-mask');
    if (ed && ed.contains(t) && editBuffer) {
      var mid = t.getAttribute('data-mode-mod');
      if (mid) {
        var arr = editBuffer.settings.modules;
        var idx = arr.indexOf(mid);
        if (t.checked && idx < 0) arr.push(mid);
        else if (!t.checked && idx >= 0) arr.splice(idx, 1);
        renderEditor();
        return;
      }
      var qid = t.getAttribute('data-mode-quick');
      if (qid) {
        var qa = editBuffer.settings.quickActions;
        var qi = qa.indexOf(qid);
        if (t.checked && qi < 0) qa.push(qid);
        else if (!t.checked && qi >= 0) qa.splice(qi, 1);
        return;
      }
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' && e.key !== 'Esc') return;
    var ed = document.getElementById('wr-mode-edit-mask');
    if (ed) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); closeEditor(); return; }
    var pn = document.getElementById('wr-mode-mask');
    if (pn) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); closePanel(); }
  }, true);

  function boot() {
    store = loadStore();
    try { if (!localStorage.getItem(STORE_KEY)) saveStore(); } catch (_) {}
    // 应用期不触发自动切换，等 UI 稳定后按需执行
    applyModeUi();
    try {
      var view = document.getElementById('view-today');
      if (view) {
        observer = new MutationObserver(function () {
          if (observer._pending) return;
          observer._pending = true;
          setTimeout(function () { observer._pending = false; ensureTodayUi(); }, 0);
        });
        observer.observe(view, { childList: true, subtree: true });
      }
    } catch (_) {}
    ensureTodayUi();
    setTimeout(function () { autoTick(true); }, 900);
    setInterval(function () { try { autoTick(false); } catch (_) {} }, 60000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) try { autoTick(false); } catch (_) {} });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.__wrModesBridge = {
    state: function () {
      var m = activeMode();
      return { active: m.id, name: m.name, autoSuggest: store.autoSuggest, manualBucket: store.manualBucket, modes: store.modes.map(function (x) { return { id: x.id, name: x.name, builtin: x.builtin, settings: clone(x.settings) }; }), settings: clone(m.settings) };
    },
    open: openPanel, close: closePanel, openEditor: openEditor, closeEditor: closeEditor,
    setActive: function (id) { return setActive(id, { manual: true }); },
    setAuto: function (on) { store.autoSuggest = !!on; saveStore(); if (store.autoSuggest) { store.lastAutoBucket = ''; store.manualBucket = ''; } if (document.getElementById('wr-mode-mask')) renderPanel(); },
    autoTick: autoTick,
    suggest: function () { return suggestFor(new Date()); },
    bucket: function () { return bucketKey(new Date()); },
    create: createMode,
    copy: function (from) { return createMode({ from: from || store.active }); },
    rename: function (id, name) { var m = modeById(id); if (!m || !String(name || '').trim()) return false; m.name = String(name).trim().slice(0, 30); saveStore(); applyModeUi(); if (document.getElementById('wr-mode-mask')) renderPanel(); return true; },
    remove: function (id) {
      var m = modeById(id); if (!m || m.id === 'daily' || store.modes.length <= 1) return false;
      store.modes = store.modes.filter(function (x) { return x.id !== id; });
      if (store.active === id) store.active = 'daily';
      saveStore(); applyModeUi(); return true;
    },
    saveSettings: function (id, settings) {
      var m = modeById(id); if (!m) return false;
      m.settings = normalizeSettings(Object.assign({}, m.settings, settings || {}), m.settings);
      saveStore(); applyModeUi(); return true;
    },
    owner: ownerKey
  };
})();
