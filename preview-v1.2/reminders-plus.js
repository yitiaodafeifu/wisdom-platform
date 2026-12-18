/* ==========================================================================
   task-032 · 低打扰提醒与用户留存
   - 提醒管理中心（增强现有通知弹层）：每日开始/任务/学习/晚间回顾/自定义习惯提醒
   - 每类可设时间、重复周期、提醒方式、稍后提醒分钟、开关；免打扰时段
   - 修复：试玩/示例数据不触发真实提醒；引导/登录期间不叠加弹窗；同条不重复；
     多条合并展示；打字/编辑/专注时延迟；连续忽略降低频率；久未使用不责备
   - Android 原生后台通知仅检测能力并如实说明，不把网页定时器当系统通知
   ========================================================================== */
(function () {
  'use strict';
  var CENTER_KEY = 'wisdom_reminder_center_v1';
  var FEEDBACK_KEY = 'wisdom_reminder_feedback_v1';
  var ACTIVE_KEY = 'wisdom_reminder_last_active_v1';
  var NOTIFY_KEY = 'wisdom_notify_prefs_v1';
  var TOKEN_KEY = 'wisdom_auth_token_v1';
  var EMAIL_KEY = 'wisdom_auth_email_v1';
  var TYPE_META = {
    morning: { label: '每日开始提醒', icon: '☀️', desc: '每天开始时轻量提醒看看今天的安排' },
    task: { label: '任务提醒', icon: '📌', desc: '待办/课程等到点前轻提醒；可设置提前分钟、方式与稍后提醒' },
    study: { label: '学习提醒', icon: '📚', desc: '按时间提醒打开学习计划或专注空间' },
    evening: { label: '晚间回顾', icon: '🌙', desc: '晚上提醒花一分钟回顾今天' }
  };
  var REPEATS = [['daily', '每天'], ['weekdays', '工作日（周一至周五）'], ['weekends', '周末（周六日）']];
  var METHODS = [['inpage', '页内提醒'], ['both', '页内 + 系统通知（若已授权）']];
  var state = { longAbsenceDate: '', longAbsenceText: '', observer: null, timer: null, lastHold: false };

  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function nowIso() { return new Date().toISOString(); }
  function readJSON(k, fb) { try { var r = localStorage.getItem(k); return r == null ? fb : JSON.parse(r); } catch (_) { return fb; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }
  function ownerKey() {
    try {
      if (!localStorage.getItem(TOKEN_KEY)) return '__local__';
      return String(localStorage.getItem(EMAIL_KEY) || 'account').trim().toLowerCase() || 'account';
    } catch (_) { return '__local__'; }
  }
  function validHM(s) { return /^\d{2}:\d{2}$/.test(String(s || '')); }

  /* ---------------- 配置存取 ---------------- */
  function defaultCenter() {
    var taskEnabled = true;
    try {
      var raw = readJSON(NOTIFY_KEY, null);
      if (raw && raw.types && raw.types.dueReminders && typeof raw.types.dueReminders.enabled === 'boolean') taskEnabled = raw.types.dueReminders.enabled;
    } catch (_) {}
    return {
      version: 1,
      types: {
        morning: { enabled: false, time: '08:00', repeat: 'daily', method: 'inpage', snoozeMin: 5 },
        task: { enabled: taskEnabled, leadMin: 3, repeat: 'daily', method: 'inpage', snoozeMin: 3 },
        study: { enabled: false, time: '19:30', repeat: 'weekdays', method: 'inpage', snoozeMin: 5 },
        evening: { enabled: false, time: '21:30', repeat: 'daily', method: 'inpage', snoozeMin: 10 }
      },
      habits: [],
      fired: {},
      snoozed: {},
      snoozeItems: {},
      updatedAt: nowIso()
    };
  }
  function normalizeCenter(o) {
    var d = defaultCenter();
    if (!o || o.version !== 1 || typeof o !== 'object') return d;
    var out = Object.assign({}, d, o);
    out.types = {};
    ['morning', 'task', 'study', 'evening'].forEach(function (k) {
      var src = o.types && o.types[k] && typeof o.types[k] === 'object' ? o.types[k] : {};
      var def = d.types[k];
      out.types[k] = {
        enabled: src.enabled === true || (src.enabled === undefined && def.enabled),
        repeat: ['daily', 'weekdays', 'weekends'].indexOf(src.repeat) >= 0 ? src.repeat : def.repeat,
        method: ['inpage', 'both'].indexOf(src.method) >= 0 ? src.method : 'inpage',
        snoozeMin: Math.max(1, Math.min(60, Number(src.snoozeMin) || def.snoozeMin || 3))
      };
      if (k !== 'task') out.types[k].time = validHM(src.time) ? src.time : def.time;
      if (k === 'task') out.types[k].leadMin = Math.max(0, Math.min(60, Number(src.leadMin != null ? src.leadMin : def.leadMin) || 0));
    });
    out.habits = (Array.isArray(o.habits) ? o.habits : []).filter(function (h) { return h && h.id && h.title; }).map(function (h) {
      return {
        id: String(h.id), title: String(h.title).slice(0, 40), time: validHM(h.time) ? h.time : '09:00',
        repeat: ['daily', 'weekdays', 'weekends'].indexOf(h.repeat) >= 0 ? h.repeat : 'daily',
        enabled: h.enabled !== false,
        method: ['inpage', 'both'].indexOf(h.method) >= 0 ? h.method : 'inpage',
        snoozeMin: Math.max(1, Math.min(60, Number(h.snoozeMin) || 5))
      };
    });
    out.fired = o.fired && typeof o.fired === 'object' ? o.fired : {};
    out.snoozed = o.snoozed && typeof o.snoozed === 'object' ? o.snoozed : {};
    out.snoozeItems = o.snoozeItems && typeof o.snoozeItems === 'object' ? o.snoozeItems : {};
    return out;
  }
  function readCenter() {
    var o = readJSON(CENTER_KEY, null);
    var c = normalizeCenter(o);
    state.center = c;
    return c;
  }
  function writeCenter(c) {
    c.updatedAt = nowIso();
    writeJSON(CENTER_KEY, c);
    state.center = c;
    syncTaskPref(c);
    return c;
  }
  function syncTaskPref(c) {
    try {
      var raw = readJSON(NOTIFY_KEY, null);
      var want = !!(c && c.types && c.types.task && c.types.task.enabled);
      var hasDue = !!(raw && raw.types && raw.types.dueReminders && typeof raw.types.dueReminders.enabled === 'boolean');
      if (!hasDue && want) return;
      if (hasDue && raw.types.dueReminders.enabled === want) return;
      if (!raw || typeof raw !== 'object') raw = {};
      if (!raw.types || typeof raw.types !== 'object') raw.types = {};
      if (!raw.types.dueReminders || typeof raw.types.dueReminders !== 'object') raw.types.dueReminders = {};
      raw.types.dueReminders.enabled = want;
      writeJSON(NOTIFY_KEY, raw);
    } catch (_) {}
  }
  function readNotifyRaw() { var r = readJSON(NOTIFY_KEY, null); return (r && typeof r === 'object') ? r : {}; }
  function readQuiet() {
    var raw = readNotifyRaw();
    var q = raw.quietHours && typeof raw.quietHours === 'object' ? raw.quietHours : {};
    return { enabled: q.enabled !== false, start: validHM(q.start) ? q.start : '22:00', end: validHM(q.end) ? q.end : '07:30' };
  }
  function writeQuiet(patch) {
    var raw = readNotifyRaw();
    var cur = readQuiet();
    raw.quietHours = { enabled: patch.enabled !== undefined ? !!patch.enabled : cur.enabled, start: patch.start || cur.start, end: patch.end || cur.end };
    writeJSON(NOTIFY_KEY, raw);
    syncExistingQuiet(raw.quietHours);
    return raw.quietHours;
  }
  function syncExistingQuiet(q) {
    try {
      var e = document.getElementById('wr-notify-quiet-enabled'); if (e) e.checked = q.enabled !== false;
      var st = document.getElementById('wr-notify-quiet-start'); if (st) st.value = q.start;
      var en = document.getElementById('wr-notify-quiet-end'); if (en) en.value = q.end;
    } catch (_) {}
  }
  function hmToMin(s) { var m = /^(\d{2}):(\d{2})$/.exec(String(s || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; }
  function inQuiet(now) {
    var q = readQuiet();
    if (!q.enabled) return false;
    var cur = now.getHours() * 60 + now.getMinutes();
    var s = hmToMin(q.start), e = hmToMin(q.end);
    if (s === e) return false;
    if (s < e) return cur >= s && cur < e;
    return cur >= s || cur < e;
  }
  function repeatMatches(repeat, now) {
    var d = now.getDay();
    if (repeat === 'weekdays') return d >= 1 && d <= 5;
    if (repeat === 'weekends') return d === 0 || d === 6;
    return true;
  }

  /* ---------------- 抑制/延迟/久未使用/原生能力 ---------------- */
  function isDemoState(st) {
    try {
      if (window.__wrDemoMode === true) return true;
      try { if (localStorage.getItem('wisdom_demo_mode_v1') === '1') return true; } catch (_) {}
      if (st && (st.demoMode === true || st.userName === '小黄同学')) return true;
      var guide = window.__wrGuideState && window.__wrGuideState();
      if (guide && guide.open) return true;
    } catch (_) {}
    return false;
  }
  function longAbsenceNow() { return !!state.longAbsenceDate && state.longAbsenceDate === dateKey(new Date()); }
  function suppressedNow() {
    try {
      if (window.__wrGuideActive && window.__wrGuideActive()) return true;
      if (document.getElementById('wr-guide-mask')) return true;
      if (document.getElementById('wr-auth-mask')) return true;
      if (longAbsenceNow()) return true;
    } catch (_) {}
    return false;
  }
  function holdNow() {
    try {
      var ae = document.activeElement;
      if (ae && ae !== document.body) {
        var tag = String(ae.tagName || '').toUpperCase();
        if (tag === 'TEXTAREA' || ae.isContentEditable) return true;
        if (tag === 'INPUT') {
          var type = String(ae.getAttribute('type') || 'text').toLowerCase();
          var nonTyping = ['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'time', 'date', 'datetime-local', 'month', 'week', 'number', 'file'];
          if (!nonTyping.includes(type)) return true;
        }
      }
      var a = JSON.parse(localStorage.getItem('wisdom_focus_active_v1') || 'null');
      if (a && a.running === true) return true;
      if (document.getElementById('wr-focus-mask')) return true;
    } catch (_) {}
    return false;
  }
  window.__wrReminderSuppressed = suppressedNow;
  window.__wrReminderHold = holdNow;
  window.__wrReminderTaskLeadMin = function () { try { var c = readCenter(); return c.types.task.leadMin; } catch (_) { return 3; } };
  window.__wrReminderSnoozeMin = function (item) {
    try {
      var c = readCenter();
      if (item && String(item.key || '').indexOf('task:') === 0) return c.types.task.snoozeMin;
      if (item && item.schedType && c.types[item.schedType]) return c.types[item.schedType].snoozeMin;
      if (item && item.habitId) { var h = c.habits.filter(function (x) { return x.id === item.habitId; })[0]; if (h) return h.snoozeMin; }
      return 3;
    } catch (_) { return 3; }
  };
  window.__wrReminderCenterMethod = function (item) {
    try {
      var c = readCenter();
      if (item && String(item.key || '').indexOf('task:') === 0) return c.types.task.method;
      if (item && item.schedType && c.types[item.schedType]) return c.types[item.schedType].method;
      if (item && item.habitId) { var h = c.habits.filter(function (x) { return x.id === item.habitId; })[0]; if (h) return h.method; }
      return 'both';
    } catch (_) { return 'both'; }
  };

  function nativeStatus() {
    var cap = window.Capacitor;
    var plugins = cap && cap.Plugins ? cap.Plugins : null;
    var hasLocal = !!(plugins && (plugins.LocalNotifications || plugins.LocalNotification));
    var hasPush = !!(plugins && plugins.PushNotifications);
    var hasNative = !!(hasLocal || hasPush || window.AndroidNotification || window.WiseNativeNotifications);
    var platform = 'web';
    try { if (cap && typeof cap.getPlatform === 'function') platform = cap.getPlatform(); } catch (_) {}
    return {
      available: hasNative,
      platform: platform,
      webTimer: true,
      title: 'Android 原生后台通知',
      status: hasNative ? '检测到原生通知插件：需要真机验证后台调度与权限' : '未接入（当前版本没有原生后台通知能力）',
      detail: hasNative ? '检测到 Capacitor/原生通知插件，可继续在真机验证；在此之前不把网页定时器当作已实现的后台通知。' : '网页定时器只在页面打开时检查提醒，不等同于系统通知或 Android 后台通知。'
    };
  }

  /* ---------------- 频率降低 ---------------- */
  function readFeedbackAll() {
    var o = readJSON(FEEDBACK_KEY, null);
    if (!o || o.version !== 1 || !o.byOwner || typeof o.byOwner !== 'object') o = { version: 1, byOwner: {} };
    if (!o.byOwner[ownerKey()]) o.byOwner[ownerKey()] = {};
    return o;
  }
  function reminderFeedback(type, action) {
    if (!type) return;
    var all = readFeedbackAll();
    var m = all.byOwner[ownerKey()];
    if (!m[type]) m[type] = { ignoreCount: 0, dismissCount: 0, cooldownUntil: 0 };
    if (action === 'ignore') {
      m[type].ignoreCount = Number(m[type].ignoreCount || 0) + 1;
      m[type].lastIgnoreAt = Date.now();
      var days = m[type].ignoreCount >= 4 ? 14 : (m[type].ignoreCount >= 3 ? 7 : (m[type].ignoreCount >= 2 ? 3 : 0));
      if (days > 0) m[type].cooldownUntil = Date.now() + days * 86400000;
    } else if (action === 'dismiss') {
      m[type].dismissCount = Number(m[type].dismissCount || 0) + 1;
    }
    writeJSON(FEEDBACK_KEY, all);
    return m[type];
  }
  function suggestionAllowed(type, now) {
    try {
      var all = readFeedbackAll();
      var m = all.byOwner[ownerKey()][type];
      if (!m) return true;
      var t = now ? new Date(now).getTime() : Date.now();
      return !(Number(m.cooldownUntil || 0) > t);
    } catch (_) { return true; }
  }
  window.__wrReminderFeedback = reminderFeedback;
  window.__wrReminderSuggestionAllowed = suggestionAllowed;

  /* ---------------- 标准提醒调度（中心内建类型 + 自定义习惯） ---------------- */
  function buildScheduledItems(now) {
    var c = readCenter();
    var items = [];
    var dateK = dateKey(now);
    var curMin = now.getHours() * 60 + now.getMinutes();
    function dueKey(type, habitId) { return 'sched:' + (habitId ? 'habit:' + habitId : type) + ':' + dateK; }
    function consider(key, cfg, type, habit) {
      if (!cfg || cfg.enabled !== true) return;
      if (!repeatMatches(cfg.repeat || 'daily', now)) return;
      if (cfg.time && validHM(cfg.time)) {
        var sched = hmToMin(cfg.time);
        var diff = curMin - sched;
        if (diff < 0 || diff > 15) return;
      }
      if (c.fired[key]) return;
      var snoozeUntil = Number(c.snoozed[key] || 0);
      if (snoozeUntil && snoozeUntil > now.getTime()) return;
      var icon, title, body;
      if (type === 'morning') { icon = '☀️'; title = '每日开始提醒'; body = '新的一天开始了：看看今天的待办与安排，选一件最重要的小事开始吧。'; }
      else if (type === 'study') { icon = '📚'; title = '学习提醒'; body = '到学习时间啦：可以打开学习计划或专注空间，从一个小步骤开始。'; }
      else if (type === 'evening') { icon = '🌙'; title = '晚间回顾'; body = '今天快结束了：花一分钟回顾今天，再轻松收个尾。'; }
      else if (type === 'habit') { icon = '🔁'; title = '习惯提醒 · ' + habit.title; body = '该做「' + habit.title + '」了，完成后可以简单记一笔。'; }
      else return;
      var item = {
        key: key, icon: icon, title: title, body: body, lead: '到点提醒', timeText: cfg.time || '',
        snoozeMin: cfg.snoozeMin || 5, method: cfg.method || 'inpage', schedType: type === 'habit' ? '' : type,
        habitId: habit ? habit.id : ''
      };
      c.fired[key] = now.getTime();
      delete c.snoozed[key];
      items.push(item);
    }
    ['morning', 'study', 'evening'].forEach(function (tp) {
      consider(dueKey(tp), c.types[tp], tp, null);
    });
    c.habits.forEach(function (h) { consider(dueKey('habit', h.id), h, 'habit', h); });
    // 已到稍后提醒时间的条目
    Object.keys(c.snoozed || {}).forEach(function (key) {
      var until = Number(c.snoozed[key] || 0);
      if (!until || until > now.getTime()) return;
      var info = c.snoozeItems && c.snoozeItems[key];
      delete c.snoozed[key];
      if (c.snoozeItems) delete c.snoozeItems[key];
      if (info && info.item) {
        var it = Object.assign({}, info.item);
        it.key = key;
        items.push(it);
      }
    });
    writeCenter(c);
    return items;
  }
  function checkScheduled(nowArg, opts) {
    try {
      opts = opts || {};
      if (suppressedNow()) return [];
      if (!opts.force && document.getElementById('wr-notify-mask')) return []; // 用户正在提醒管理中心配置时先不打扰
      if (holdNow()) { state.lastHold = true; return []; }
      var quietCheckAt = nowArg ? (nowArg instanceof Date ? nowArg : new Date(nowArg)) : new Date();
      if (inQuiet(quietCheckAt)) return [];
      var now = nowArg ? (nowArg instanceof Date ? nowArg : new Date(nowArg)) : new Date();
      var items = buildScheduledItems(now);
      if (items.length) {
        if (typeof window.__wrPushReminderBatch === 'function') window.__wrPushReminderBatch(items);
        else if (typeof window.__wrPushReminder === 'function') items.forEach(function (it) { window.__wrPushReminder(it); });
      }
      return items;
    } catch (_) { return []; }
  }
  window.__wrReminderSnoozed = function (items, minutes) {
    try {
      var c = readCenter();
      (Array.isArray(items) ? items : [items]).forEach(function (it) {
        if (!it || !it.key) return;
        if (String(it.key).indexOf('sched:') === 0) {
          c.snoozed[it.key] = Date.now() + (Number(minutes) || 3) * 60000;
          delete c.fired[it.key];
          c.snoozeItems[it.key] = { item: Object.assign({}, it) };
          writeCenter(c);
        }
      });
    } catch (_) {}
  };
  window.__wrReminderDismissed = function (items, snoozed) { try { if (!snoozed) { /* 普通关闭不降低频率 */ } } catch (_) {} };

  /* ---------------- 提醒管理中心 UI（注入现有通知弹层） ---------------- */
  function centerHtml() {
    var c = readCenter();
    var q = readQuiet();
    var ns = nativeStatus();
    function sel(id, opts, val) { return '<select class="glass-input wr-rc-select" id="' + id + '" data-rc-field="' + id + '" aria-label="' + id + '">' + opts.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === val ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>'; }
    function typeRow(tp) {
      var m = TYPE_META[tp], cfg = c.types[tp];
      var extra = '';
      if (tp === 'task') {
        extra = '<label class="wr-rc-field">提前 <input type="number" class="glass-input wr-rc-num" data-rc-type="' + tp + '" data-rc-field="leadMin" min="0" max="60" value="' + esc(cfg.leadMin) + '" aria-label="任务提前提醒分钟"> 分钟</label>' +
          '<label class="wr-rc-field">稍后 <input type="number" class="glass-input wr-rc-num" data-rc-type="' + tp + '" data-rc-field="snoozeMin" min="1" max="60" value="' + esc(cfg.snoozeMin) + '" aria-label="任务稍后提醒分钟"> 分钟</label>' +
          '<label class="wr-rc-field">方式 <select class="glass-input wr-rc-select" data-rc-type="' + tp + '" data-rc-field="method" aria-label="任务提醒方式">' + METHODS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === cfg.method ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>';
      } else {
        extra = '<label class="wr-rc-field">时间 <input type="time" class="glass-input wr-rc-time" data-rc-type="' + tp + '" data-rc-field="time" value="' + esc(cfg.time) + '" aria-label="' + m.label + '时间"></label>' +
          '<label class="wr-rc-field">重复 <select class="glass-input wr-rc-select" data-rc-type="' + tp + '" data-rc-field="repeat" aria-label="' + m.label + '重复周期">' + REPEATS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === cfg.repeat ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
          '<label class="wr-rc-field">方式 <select class="glass-input wr-rc-select" data-rc-type="' + tp + '" data-rc-field="method" aria-label="' + m.label + '提醒方式">' + METHODS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === cfg.method ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
          '<label class="wr-rc-field">稍后 <input type="number" class="glass-input wr-rc-num" data-rc-type="' + tp + '" data-rc-field="snoozeMin" min="1" max="60" value="' + esc(cfg.snoozeMin) + '" aria-label="' + m.label + '稍后提醒分钟"> 分钟</label>';
      }
      return '<div class="wr-rc-row" data-rc-row="' + tp + '">' +
        '<label class="wr-rc-row-head"><input type="checkbox" data-rc-type="' + tp + '" data-rc-field="enabled"' + (cfg.enabled ? ' checked' : '') + ' aria-label="开启' + esc(m.label) + '"><span class="wr-rc-row-title">' + m.icon + ' ' + esc(m.label) + '</span><span class="wr-rc-row-desc">' + esc(m.desc) + '</span></label>' +
        '<div class="wr-rc-row-fields">' + extra + '</div></div>';
    }
    var habitsHtml = c.habits.length ? c.habits.map(function (h) {
      return '<div class="wr-rc-habit" data-rc-habit-id="' + esc(h.id) + '">' +
        '<div class="wr-rc-habit-head"><label class="wr-rc-row-head"><input type="checkbox" data-rc-habit-field="enabled" data-rc-habit-id="' + esc(h.id) + '"' + (h.enabled ? ' checked' : '') + ' aria-label="开启习惯提醒 ' + esc(h.title) + '"><input type="text" class="glass-input wr-rc-habit-title" data-rc-habit-field="title" data-rc-habit-id="' + esc(h.id) + '" maxlength="40" value="' + esc(h.title) + '" aria-label="习惯提醒名称"></label>' +
        '<button type="button" class="wr-qc-link-btn danger" data-rc-habit-del="' + esc(h.id) + '" aria-label="删除习惯提醒 ' + esc(h.title) + '">删除</button></div>' +
        '<div class="wr-rc-row-fields">' +
          '<label class="wr-rc-field">时间 <input type="time" class="glass-input wr-rc-time" data-rc-habit-field="time" data-rc-habit-id="' + esc(h.id) + '" value="' + esc(h.time) + '" aria-label="习惯提醒时间"></label>' +
          '<label class="wr-rc-field">重复 <select class="glass-input wr-rc-select" data-rc-habit-field="repeat" data-rc-habit-id="' + esc(h.id) + '" aria-label="习惯提醒重复周期">' + REPEATS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === h.repeat ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
          '<label class="wr-rc-field">方式 <select class="glass-input wr-rc-select" data-rc-habit-field="method" data-rc-habit-id="' + esc(h.id) + '" aria-label="习惯提醒方式">' + METHODS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === h.method ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
          '<label class="wr-rc-field">稍后 <input type="number" class="glass-input wr-rc-num" data-rc-habit-field="snoozeMin" data-rc-habit-id="' + esc(h.id) + '" min="1" max="60" value="' + esc(h.snoozeMin) + '" aria-label="习惯提醒稍后分钟"> 分钟</label>' +
        '</div></div>';
    }).join('') : '<div class="wr-rc-empty">还没有自定义习惯提醒。可选提醒默认关闭，只有你主动添加后才会提醒。</div>';
    return '<div class="wr-rc-section" id="wr-rc-section" aria-label="提醒管理中心">' +
      '<div class="wr-rc-title">⏰ 提醒管理中心</div>' +
      '<div class="wr-rc-sub">主动提醒低打扰：可选提醒默认关闭；同一条不重复提醒，多条会合并展示；打字/编辑/专注时延迟普通提醒；免打扰时段内不打扰。</div>' +
      '<div class="wr-rc-types">' + ['morning', 'task', 'study', 'evening'].map(typeRow).join('') + '</div>' +
      '<div class="wr-rc-habits-head"><span class="wr-rc-subtitle">自定义习惯提醒</span><span class="wr-rc-note">仅在页面打开时本地检查，不会后台推送</span></div>' +
      '<div id="wr-rc-habit-list">' + habitsHtml + '</div>' +
      '<div class="wr-rc-add">' +
        '<input type="text" class="glass-input" id="wr-rc-new-title" maxlength="40" placeholder="习惯名称，例如：喝水 / 晚间拉伸" aria-label="新习惯提醒名称">' +
        '<input type="time" class="glass-input" id="wr-rc-new-time" value="09:00" aria-label="新习惯提醒时间">' +
        '<select class="glass-input" id="wr-rc-new-repeat" aria-label="新习惯重复周期">' + REPEATS.map(function (o) { return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join('') + '</select>' +
        '<select class="glass-input" id="wr-rc-new-method" aria-label="新习惯提醒方式">' + METHODS.map(function (o) { return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join('') + '</select>' +
        '<input type="number" class="glass-input wr-rc-num" id="wr-rc-new-snooze" min="1" max="60" value="5" aria-label="新习惯稍后提醒分钟">' +
        '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-rc-add-btn">＋ 添加习惯提醒</button>' +
      '</div>' +
      '<div class="wr-rc-quiet" id="wr-rc-quiet">' +
        '<label class="wr-rc-quiet-label"><input type="checkbox" id="wr-rc-quiet-enabled"' + (q.enabled ? ' checked' : '') + '> 免打扰时段</label>' +
        '<input type="time" class="glass-input" id="wr-rc-quiet-start" value="' + esc(q.start) + '" aria-label="免打扰开始时间">' +
        '<span>至</span><input type="time" class="glass-input" id="wr-rc-quiet-end" value="' + esc(q.end) + '" aria-label="免打扰结束时间">' +
        '<span class="wr-rc-note">支持跨天，期间不显示定时提醒与主动建议</span>' +
      '</div>' +
      '<div class="wr-rc-capability" id="wr-rc-capability" data-native-status="' + (ns.available ? 'available' : 'unavailable') + '">' +
        '<div class="wr-rc-cap-line"><b>页内提醒：</b>页面打开时由本机定时器检查；关闭页面后不会运行。</div>' +
        '<div class="wr-rc-cap-line"><b>系统通知：</b>' + (('Notification' in window) ? (Notification.permission === 'granted' ? '浏览器已授权（仍需页面打开）。' : (Notification.permission === 'denied' ? '权限已被拒绝，仅页内提醒。' : '尚未授权，仅页内提醒；需要时可在下方旧版通知偏好里授权。')) : '当前浏览器不支持系统通知。') + '</div>' +
        '<div class="wr-rc-cap-line"><b>' + esc(ns.title) + '：</b>' + esc(ns.status) + '。' + esc(ns.detail) + '</div>' +
      '</div>' +
    '</div>';
  }
  function injectCenter() {
    var mask = document.getElementById('wr-notify-mask');
    if (!mask) return;
    var content = mask.querySelector('#wr-notify-content');
    if (!content) return;
    if (document.getElementById('wr-rc-section')) return;
    var wrap = document.createElement('div');
    wrap.innerHTML = centerHtml();
    content.insertBefore(wrap.firstElementChild, content.firstChild);
    syncExistingQuiet(readQuiet());
  }
  try {
    state.observer = new MutationObserver(function () { injectCenter(); });
    state.observer.observe(document.body, { childList: true, subtree: true });
  } catch (_) {}
  injectCenter();

  /* ---------------- 中心事件 ---------------- */
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t) return;
    var tp = t.getAttribute && t.getAttribute('data-rc-type');
    if (tp) {
      var field = t.getAttribute('data-rc-field');
      var c = readCenter();
      if (!c.types[tp]) return;
      if (field === 'enabled') c.types[tp].enabled = !!t.checked;
      else if (field === 'time') { if (!validHM(t.value)) return; c.types[tp].time = t.value; }
      else if (field === 'repeat') c.types[tp].repeat = t.value;
      else if (field === 'method') c.types[tp].method = t.value;
      else if (field === 'snoozeMin') c.types[tp].snoozeMin = Math.max(1, Math.min(60, Number(t.value) || 3));
      else if (field === 'leadMin') c.types[tp].leadMin = Math.max(0, Math.min(60, Number(t.value) || 0));
      writeCenter(c);
      if (document.getElementById('wr-notify-mask')) {
        // 如果云端的旧版复选被同步改了，刷新视图中的开关状态
        var master = document.getElementById('wr-notify-master'); if (master) {} // 不改主动通知总开关
      }
      toast('已保存提醒设置');
      return;
    }
    var hid = t.getAttribute && t.getAttribute('data-rc-habit-id');
    if (hid) {
      var field2 = t.getAttribute('data-rc-habit-field');
      var c2 = readCenter();
      var h = c2.habits.filter(function (x) { return x.id === hid; })[0];
      if (!h) return;
      if (field2 === 'enabled') h.enabled = !!t.checked;
      else if (field2 === 'title') h.title = String(t.value || '').trim().slice(0, 40) || h.title;
      else if (field2 === 'time') { if (!validHM(t.value)) return; h.time = t.value; }
      else if (field2 === 'repeat') h.repeat = t.value;
      else if (field2 === 'method') h.method = t.value;
      else if (field2 === 'snoozeMin') h.snoozeMin = Math.max(1, Math.min(60, Number(t.value) || 5));
      writeCenter(c2); toast('已保存习惯提醒');
      return;
    }
    if (t.id === 'wr-rc-quiet-enabled') { writeQuiet({ enabled: !!t.checked }); return; }
    if (t.id === 'wr-rc-quiet-start' || t.id === 'wr-rc-quiet-end') {
      if (!validHM(t.value)) return;
      writeQuiet(t.id === 'wr-rc-quiet-start' ? { start: t.value } : { end: t.value });
      return;
    }
    if (t.id === 'wr-notify-quiet-enabled' || t.id === 'wr-notify-quiet-start' || t.id === 'wr-notify-quiet-end') {
      // 旧位置修改免打扰时段时，同步到中心显示
      try {
        var q = readQuiet();
        var ce = document.getElementById('wr-rc-quiet-enabled'); if (ce) ce.checked = q.enabled;
        var cs = document.getElementById('wr-rc-quiet-start'); if (cs) cs.value = q.start;
        var cne = document.getElementById('wr-rc-quiet-end'); if (cne) cne.value = q.end;
      } catch (_) {}
    }
  });
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    if (t.closest('#wr-rc-add-btn')) {
      e.preventDefault();
      var titleEl = document.getElementById('wr-rc-new-title');
      var title = titleEl ? String(titleEl.value || '').trim().slice(0, 40) : '';
      if (!title) { toast('请填写习惯提醒名称'); if (titleEl) titleEl.focus(); return; }
      var timeEl = document.getElementById('wr-rc-new-time');
      var time = timeEl && validHM(timeEl.value) ? timeEl.value : '09:00';
      var c = readCenter();
      var id = 'habit_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5);
      c.habits.push({
        id: id, title: title, time: time,
        repeat: (document.getElementById('wr-rc-new-repeat') || {}).value || 'daily',
        method: (document.getElementById('wr-rc-new-method') || {}).value || 'inpage',
        snoozeMin: Math.max(1, Math.min(60, Number((document.getElementById('wr-rc-new-snooze') || {}).value) || 5)),
        enabled: true
      });
      writeCenter(c);
      if (titleEl) titleEl.value = '';
      var sec = document.getElementById('wr-rc-section');
      if (sec) { var wrap = document.createElement('div'); wrap.innerHTML = centerHtml(); sec.parentNode.replaceChild(wrap.firstElementChild, sec); }
      toast('已添加习惯提醒「' + title + '」');
      return;
    }
    var del = t.closest('[data-rc-habit-del]');
    if (del) {
      e.preventDefault();
      var id2 = del.getAttribute('data-rc-habit-del');
      var c3 = readCenter();
      c3.habits = c3.habits.filter(function (x) { return x.id !== id2; });
      writeCenter(c3);
      var sec2 = document.getElementById('wr-rc-section');
      if (sec2) { var wrap2 = document.createElement('div'); wrap2.innerHTML = centerHtml(); sec2.parentNode.replaceChild(wrap2.firstElementChild, sec2); }
      toast('已删除习惯提醒');
    }
  });

  /* ---------------- 启动：久未使用、补检、按钮事件 ---------------- */
  function computeLongAbsence() {
    var all = readJSON(ACTIVE_KEY, null);
    if (!all || all.version !== 1 || !all.byOwner || typeof all.byOwner !== 'object') all = { version: 1, byOwner: {} };
    var k = ownerKey();
    var last = all.byOwner[k] || '';
    var today = dateKey(new Date());
    if (last) {
      var days = Math.round((new Date(today + 'T00:00:00') - new Date(last + 'T00:00:00')) / 86400000);
      if (days >= 3) { state.longAbsenceDate = today; state.longAbsenceText = '好久不见，欢迎回来。不用补进度或内疚，直接继续现在想做的事就好。'; }
    }
    all.byOwner[k] = today;
    writeJSON(ACTIVE_KEY, all);
  }
  function scheduleRecheck(ms) {
    setTimeout(function () {
      try { if (typeof window.__wrCheckReminders === 'function') window.__wrCheckReminders(); } catch (_) {}
      try { checkScheduled(); } catch (_) {}
    }, ms || 500);
  }
  function boot() {
    var c = readCenter();
    syncTaskPref(c);
    computeLongAbsence();
    scheduleRecheck(1400);
    try { setInterval(function () { try { checkScheduled(); } catch (_) {} }, 20000); } catch (_) {}
    document.addEventListener('focusout', function () { scheduleRecheck(350); }, true);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) scheduleRecheck(350); });
    // 既有通知偏好中的免打扰同步到中心
    var syncQuiet = function () {
      try {
        var q = readQuiet();
        var ce = document.getElementById('wr-rc-quiet-enabled'); if (ce) ce.checked = q.enabled;
        var cs = document.getElementById('wr-rc-quiet-start'); if (cs) cs.value = q.start;
        var cne = document.getElementById('wr-rc-quiet-end'); if (cne) cne.value = q.end;
      } catch (_) {}
    };
    document.addEventListener('change', function (e) {
      var t = e.target; if (!t) return;
      if (t.id === 'wr-notify-quiet-enabled' || t.id === 'wr-notify-quiet-start' || t.id === 'wr-notify-quiet-end') {
        // cloud-ext 已写入；等它完成后再同步显示
        setTimeout(syncQuiet, 0);
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.__wrReminderBridge = {
    openCenter: function () {
      var btn = document.getElementById('wr-notify-settings-btn');
      if (btn) { btn.click(); return true; }
      var dock = document.querySelector('.dock-item[data-tab="settings"]'); if (dock) dock.click();
      setTimeout(function () { var b2 = document.getElementById('wr-smart-notify-open'); if (b2) b2.click(); }, 300);
      return false;
    },
    config: function () { return JSON.parse(JSON.stringify(readCenter())); },
    setConfig: function (patch) {
      var c = readCenter();
      if (patch && patch.types) Object.keys(patch.types).forEach(function (k) {
        if (c.types[k] && patch.types[k]) Object.assign(c.types[k], patch.types[k]);
      });
      if (patch && Array.isArray(patch.habits)) c.habits = patch.habits;
      writeCenter(c);
      var sec = document.getElementById('wr-rc-section');
      if (sec) { var wrap = document.createElement('div'); wrap.innerHTML = centerHtml(); sec.parentNode.replaceChild(wrap.firstElementChild, sec); }
      return JSON.parse(JSON.stringify(c));
    },
    addHabit: function (h) {
      var c = readCenter();
      c.habits.push(Object.assign({ id: 'habit_' + Date.now().toString(36), title: '习惯', time: '09:00', repeat: 'daily', method: 'inpage', snoozeMin: 5, enabled: true }, h || {}));
      writeCenter(c);
      var sec = document.getElementById('wr-rc-section');
      if (sec) { var wrap = document.createElement('div'); wrap.innerHTML = centerHtml(); sec.parentNode.replaceChild(wrap.firstElementChild, sec); }
      return c.habits[c.habits.length - 1];
    },
    removeHabit: function (id) { var c = readCenter(); c.habits = c.habits.filter(function (x) { return x.id !== id; }); writeCenter(c); return c; },
    quiet: readQuiet, setQuiet: writeQuiet,
    checkNow: function (nowArg) { return checkScheduled(nowArg, { force: true }); },
    scheduleItems: function (nowArg) { var c = readCenter(); return { suppressed: suppressedNow(), hold: holdNow(), quiet: inQuiet(nowArg ? new Date(nowArg) : new Date()), config: c }; },
    feedback: reminderFeedback, suggestionAllowed: suggestionAllowed,
    suppressed: suppressedNow, hold: holdNow,
    nativeStatus: nativeStatus,
    longAbsence: function () { return { active: longAbsenceNow(), date: state.longAbsenceDate, text: state.longAbsenceText }; },
    debug: function () { return { center: readCenter(), suppressed: suppressedNow(), hold: holdNow(), quiet: readQuiet(), longAbsence: state.longAbsenceDate, native: nativeStatus(), feedback: readFeedbackAll().byOwner[ownerKey()] }; }
  };
  // 早期 bridge 挂载完成后（cloud-ext 可能稍后初始化）同步任务提醒开关
  setTimeout(function () { try { syncTaskPref(readCenter()); injectCenter(); } catch (_) {} }, 1500);
})();
