/* ==========================================================================
   INCREMENTAL ADDITIONS ONLY（仅新增：智能体悬浮入口 + 自定义模块智能推荐）
   - 不修改原站 app.js / data.js / styles.css 的任何已有逻辑与样式
   - 通过 window.WisdomData（原站数据层）读写 localStorage
   - AI 请求统一走已部署 Worker：https://wisdomplatform.3139559426.workers.dev
   ========================================================================== */
(function () {
  'use strict';

  var API_BASE = String(window.WISDOM_API_BASE || (location.hostname === '127.0.0.1' || location.hostname === 'localhost' ? 'http://127.0.0.1:8787' : '')).replace(/\/+$/, '');
  var D = window.WisdomData;
  if (!D) return;

  var TOKEN_KEY = 'wisdom_auth_token_v1';
  var EMAIL_KEY = 'wisdom_auth_email_v1';
  var CLOUD_SYNC_PAUSED_KEY = 'wisdom_cloud_sync_paused_v1';
  var pendingRec = '';
  var pendingHubAiLogin = false;
  function getToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (_) { return ''; } }
  function getAuthEmail() { try { return localStorage.getItem(EMAIL_KEY) || ''; } catch (_) { return ''; } }
  function setAuth(token, email) {
    try {
      localStorage.setItem(TOKEN_KEY, token || '');
      localStorage.setItem(EMAIL_KEY, email || '');
      // 新的登录/注册是明确的账号同步起点：解除“仅清空本机数据”后暂停的自动云同步
      localStorage.removeItem(CLOUD_SYNC_PAUSED_KEY);
    } catch (_) {}
  }
  function clearAuth() {
    try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(EMAIL_KEY); } catch (_) {}
  }
  async function apiFetch(path, options) {
    var opt = options || {};
    var headers = Object.assign({ 'Content-Type': 'application/json' }, opt.headers || {});
    var token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    var res = await fetch(API_BASE + path, {
      method: opt.method || 'GET',
      headers: headers,
      body: opt.body != null ? JSON.stringify(opt.body) : undefined,
      signal: opt.signal
    });
    var data = null;
    try { data = await res.json(); } catch (_) { data = null; }
    if (!res.ok || !data || data.ok !== true) {
      var msg = data && data.error && data.error.message ? data.error.message : ('HTTP ' + res.status);
      var err = new Error(msg);
      err.status = res.status;
      err.code = (data && data.error && data.error.code) || '';
      if (res.status === 429 && data && data.error && data.error.retry_after_seconds) {
        err.retryAfterSeconds = Number(data.error.retry_after_seconds) || 0;
      }
      throw err;
    }
    return data;
  }
  function buildClientProfile() {
    try {
      var st = D.loadState() || {};
      var p = getEffectiveHubProfile();
      var occList = hubProfileOccList(p);
      return {
        name: p.name || st.userName || (st.user && st.user.name) || '',
        occupation: p.occupation || occList[0] || '',
        occupations: occList,
        identity: p.identity || p.occupation || occList[0] || '',
        city: p.city || '',
        major: p.major || '',
        tools: Array.isArray(p.tools) ? p.tools : [],
        goals: Array.isArray(p.goals) ? p.goals : [],
        constraints: Array.isArray(p.constraints) ? p.constraints : [],
        gender: st.gender || ''
      };
    } catch (_) { return {}; }
  }
  function pushStateToCloud(force) {
    if (!getToken()) return Promise.resolve();
    try { if (!force && localStorage.getItem(CLOUD_SYNC_PAUSED_KEY) === '1') return Promise.resolve(); } catch (_) {}
    try {
      var st = D.loadState ? D.loadState() : null;
      if (!st) return Promise.resolve();
      return fetch(API_BASE + '/v1/me/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + getToken() },
        body: JSON.stringify({ state: st })
      }).then(function () { return true; }).catch(function () { return false; });
    } catch (_) { return Promise.resolve(); }
  }
  var cloudSyncTimer = null;
  var lastCloudPushPromise = Promise.resolve();
  function scheduleCloudSync() {
    if (!getToken()) return;
    try { if (localStorage.getItem(CLOUD_SYNC_PAUSED_KEY) === '1') return; } catch (_) {}
    if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(function () {
      cloudSyncTimer = null;
      lastCloudPushPromise = pushStateToCloud();
    }, 250);
  }
  function reloadAfterSync(delayMs) {
    // 先等云端状态同步结束（最多等 1.5s，避免无网络时卡住），再刷新页面
    var pushed = lastCloudPushPromise || Promise.resolve();
    var timeout = new Promise(function (resolve) { setTimeout(resolve, 1500); });
    Promise.race([pushed, timeout]).then(function () {
      setTimeout(function () { window.location.reload(); }, typeof delayMs === 'number' ? delayMs : 200);
    });
  }
  function postFeedback(cmid, moduleName, item, action) {
    try { recordPreferenceFeedback(moduleName, item, action); } catch (_) {}
    if (!getToken() || !item) return;
    try {
      fetch(API_BASE + '/v1/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + getToken() },
        body: JSON.stringify({
          moduleId: cmid || '',
          moduleName: moduleName || '',
          title: item.title || '',
          action: action,
          reason: item.reason || '',
          tag: item.tag || ''
        }),
        keepalive: true
      }).catch(function () {});
    } catch (_) {}
  }

  function runPendingRecommendation() {
    if (!pendingRec) return;
    var cmid = pendingRec;
    pendingRec = '';
    setTimeout(function () { runRecommendation(cmid); }, 120);
  }

  function openSyncChoiceModal(onRestore, onUpload) {
    var old = document.getElementById('wr-sync-mask');
    if (old) old.remove();
    var mask = document.createElement('div');
    mask.id = 'wr-sync-mask';
    mask.className = 'wr-auth-mask';
    mask.innerHTML =
      '<div class="wr-auth-card glass-card" role="dialog" aria-modal="true" aria-label="云端数据同步">' +
        '<div class="wr-auth-head">' +
          '<div><div class="wr-auth-title">发现云端已有数据</div><div class="wr-auth-sub">这个账号在云端保存过你的个人数据</div></div>' +
          '<button type="button" class="wr-auth-close" id="wr-sync-close" aria-label="关闭">×</button>' +
        '</div>' +
        '<p class="wr-auth-sub" style="margin:0 0 12px;line-height:1.6;">请选择：恢复云端数据到当前设备，或用当前设备的数据上传覆盖云端。选择恢复后页面会自动刷新。</p>' +
        '<div class="wr-sync-actions">' +
          '<button type="button" class="glass-btn accent" id="wr-sync-restore">恢复云端数据</button>' +
          '<button type="button" class="glass-btn" id="wr-sync-upload">上传本机数据</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);
    function close() { if (mask.parentNode) mask.remove(); }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.querySelector('#wr-sync-close').addEventListener('click', close);
    mask.querySelector('#wr-sync-restore').addEventListener('click', function () { close(); onRestore(); });
    mask.querySelector('#wr-sync-upload').addEventListener('click', function () { close(); onUpload(); });
  }

  async function syncAfterLogin() {
    try {
      var data = await apiFetch('/v1/me/state');
      var cloudState = data && data.state;
      var hasCloud = cloudState && typeof cloudState === 'object' && !Array.isArray(cloudState) && Object.keys(cloudState).length > 0;
      if (!hasCloud) {
        pushStateToCloud();
        runPendingRecommendation();
        return;
      }
      openSyncChoiceModal(function restore() {
        try {
          try { localStorage.setItem(RESTORE_PENDING_KEY, JSON.stringify(cloudState)); } catch (_) {}
          D.saveState(cloudState);
          wrToast('已恢复云端数据，正在刷新…');
          reloadAfterSync(250);
        } catch (_) { wrToast('恢复云端数据失败'); }
      }, function upload() {
        pushStateToCloud();
        wrToast('已上传本机数据到云端');
        runPendingRecommendation();
      });
    } catch (_) {
      pushStateToCloud();
      runPendingRecommendation();
    }
  }

  /* ---------- 采纳条目持久化保护（防止原站页面刷新/隐藏时用旧内存 state 覆盖） ---------- */
  var LEDGER_KEY = 'wisdom_worker_added_items_v1';
  function loadLedger() {
    try { return JSON.parse(localStorage.getItem(LEDGER_KEY) || '{}') || {}; } catch (_) { return {}; }
  }
  function saveLedger(ledger) {
    try { localStorage.setItem(LEDGER_KEY, JSON.stringify(ledger || {})); } catch (_) {}
  }
  function mergeLedgerIntoState(st) {
    if (!st || !Array.isArray(st.customModules)) return;
    var ledger = loadLedger();
    st.customModules.forEach(function (cm) {
      if (!cm || !cm.id) return;
      var items = ledger[cm.id];
      if (!Array.isArray(items) || !items.length) return;
      if (!cm.plan || typeof cm.plan !== 'object') cm.plan = {};
      if (!Array.isArray(cm.plan.tasks)) cm.plan.tasks = [];
      if (!Array.isArray(cm.plan.dailyTips)) cm.plan.dailyTips = [];
      if (!Array.isArray(cm.plan.reasons)) cm.plan.reasons = [];
      items.forEach(function (it) {
        var title = String(it && it.title || '').trim();
        if (!title) return;
        if (!cm.plan.tasks.some(function (t) { return t && String(t.title || '').trim() === title; })) {
          cm.plan.tasks.push({
            title: title,
            desc: String(it.reason || ''),
            amountOrDuration: String(it.tag || ''),
            tips: String(it.reason || ''),
            alternatives: []
          });
        }
        if (!cm.plan.dailyTips.some(function (t) { return t && String(t.title || '').trim() === title; })) {
          cm.plan.dailyTips.push({
            title: title,
            durationOrAmount: String(it.tag || ''),
            keyPoint: String(it.reason || '')
          });
        }
        if (it.reason && cm.plan.reasons.indexOf(it.reason) < 0 && cm.plan.reasons.length < 4) {
          cm.plan.reasons.push(it.reason);
        }
      });
      cm.plan.planVersion = 2;
    });
  }
  /* ---------- 小智表达风格（枚举，仅改变语气，不改变事实/安全/隐私） ---------- */
  var AGENT_STYLE_KEY = 'wisdom_agent_style_v1';
  var AGENT_STYLE_OPTIONS = [
    { id: 'default', label: '默认（关闭）', desc: '保持默认表达方式' },
    { id: 'gentle', label: '温柔陪伴', desc: '柔和有耐心，先理解再给建议' },
    { id: 'butler', label: '理性管家', desc: '语气沉稳、条理清晰，先结论再要点' },
    { id: 'coach', label: '自律教练', desc: '坚定积极，把建议拆成小步骤（不苛责）' },
    { id: 'humor', label: '幽默朋友', desc: '轻松自然，温和幽默' },
    { id: 'secretary', label: '专业秘书', desc: '专业简洁、礼貌、格式清楚' }
  ];
  function normalizeAgentStyle(v) {
    var s = String(v == null ? '' : v).trim().toLowerCase();
    for (var i = 0; i < AGENT_STYLE_OPTIONS.length; i++) {
      if (AGENT_STYLE_OPTIONS[i].id === s) return s;
    }
    return 'default';
  }
  function styleLabelOf(id) {
    var s = normalizeAgentStyle(id);
    for (var i = 0; i < AGENT_STYLE_OPTIONS.length; i++) {
      if (AGENT_STYLE_OPTIONS[i].id === s) return AGENT_STYLE_OPTIONS[i].id === 'default' ? '默认风格' : AGENT_STYLE_OPTIONS[i].label;
    }
    return '默认风格';
  }
  var AGENT_STYLE_DETAILS_KEY = 'wisdom_agent_style_details_v1';
  var AGENT_STYLE_LENGTH_OPTIONS = [
    { id: '', label: '默认长度' }, { id: 'short', label: '简短（约 80 字内）' }, { id: 'medium', label: '适中（约 150 字）' }, { id: 'long', label: '较详细（约 300~400 字）' }
  ];
  var AGENT_STYLE_PURPOSE_OPTIONS = [
    { id: '', label: '默认用途' }, { id: 'daily', label: '日常生活' }, { id: 'work', label: '工作与时间管理' }, { id: 'study', label: '学习与技能' }, { id: 'companion', label: '放松与陪伴' }
  ];
  function normalizeAgentStyleDetails(raw) {
    var src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    var len = String(src.length == null ? '' : src.length).trim().toLowerCase();
    if (['', 'short', 'medium', 'long'].indexOf(len) < 0) len = '';
    var pur = String(src.purpose == null ? '' : src.purpose).trim().toLowerCase();
    if (['', 'daily', 'work', 'study', 'companion'].indexOf(pur) < 0) pur = '';
    var pref = String(src.preference == null ? '' : src.preference).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (Array.from(pref).length > 60) pref = '';
    return { length: len, purpose: pur, preference: pref };
  }
  function readAgentStyleDetails() {
    try {
      var raw = localStorage.getItem(AGENT_STYLE_DETAILS_KEY);
      return normalizeAgentStyleDetails(raw ? JSON.parse(raw) : {});
    } catch (_) { return { length: '', purpose: '', preference: '' }; }
  }
  function writeAgentStyleDetails(details) {
    var clean = normalizeAgentStyleDetails(details);
    try {
      if (!clean.length && !clean.purpose && !clean.preference) localStorage.removeItem(AGENT_STYLE_DETAILS_KEY);
      else localStorage.setItem(AGENT_STYLE_DETAILS_KEY, JSON.stringify(clean));
    } catch (_) {}
    try {
      var st = D.loadState() || {};
      if (!clean.length && !clean.purpose && !clean.preference) delete st.agentStyleDetails;
      else st.agentStyleDetails = clean;
      D.saveState(st);
    } catch (_) {}
    return clean;
  }
  function hydrateAgentStyleDetailsFromState() {
    try {
      if (localStorage.getItem(AGENT_STYLE_DETAILS_KEY) != null) return;
      var raw = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}');
      var clean = normalizeAgentStyleDetails(raw && raw.agentStyleDetails);
      if (clean.length || clean.purpose || clean.preference) localStorage.setItem(AGENT_STYLE_DETAILS_KEY, JSON.stringify(clean));
    } catch (_) {}
  }
  function readAgentStyle() {
    try { return normalizeAgentStyle(localStorage.getItem(AGENT_STYLE_KEY)); } catch (_) { return 'default'; }
  }
  function writeAgentStyle(style) {
    var next = normalizeAgentStyle(style);
    try {
      if (next === 'default') localStorage.removeItem(AGENT_STYLE_KEY);
      else localStorage.setItem(AGENT_STYLE_KEY, next);
    } catch (_) {}
    try {
      var st = D.loadState() || {};
      if (next === 'default') delete st.agentStyle;
      else st.agentStyle = next;
      D.saveState(st);
    } catch (_) {}
    return next;
  }
  function hydrateAgentStyleFromState() {
    try {
      if (localStorage.getItem(AGENT_STYLE_KEY) != null) return;
      var raw = localStorage.getItem('wisdom_platform_web_v1');
      if (!raw) return;
      var st = JSON.parse(raw);
      var s = normalizeAgentStyle(st && st.agentStyle);
      if (s !== 'default') localStorage.setItem(AGENT_STYLE_KEY, s);
    } catch (_) {}
  }
  function updateAgentStyleSettingUi() {
    var cur = readAgentStyle();
    var sub = document.getElementById('wr-style-setting-sub');
    if (sub) sub.textContent = '当前：' + styleLabelOf(cur) + ' · 仅改变语气，不改变事实、安全和隐私规则';
    var btns = document.querySelectorAll('[data-wr-style]');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var on = normalizeAgentStyle(b.getAttribute('data-wr-style')) === cur;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var det = readAgentStyleDetails();
    var lenEl = document.getElementById('wr-style-length');
    if (lenEl && lenEl.value !== det.length) lenEl.value = det.length;
    var purEl = document.getElementById('wr-style-purpose');
    if (purEl && purEl.value !== det.purpose) purEl.value = det.purpose;
    var prefEl = document.getElementById('wr-style-pref');
    if (prefEl && document.activeElement !== prefEl && prefEl.value !== det.preference) prefEl.value = det.preference;
  }

  /* ---------- 外部新增待办 / 目标计划的本机保护层 ----------
     原站 app.js 持有自己的内存 state；外部增量写入的任务/计划若只写 localStorage，
     可能在原站下一次保存时被旧内存 state 覆盖。这里用本机键在每次 D.saveState 时回填。 */
  var EXTERNAL_TASKS_KEY = 'wisdom_external_tasks_v1';
  var EXTERNAL_TASK_PATCHES_KEY = 'wisdom_external_task_patches_v1';
  var GOAL_PLANS_KEY = 'wisdom_goal_plans_v1';
  var TIMELINE_KEY = 'wisdom_timeline_events_v1';
  function readExternalTaskPatches() {
    try {
      var raw = localStorage.getItem(EXTERNAL_TASK_PATCHES_KEY);
      var o = raw ? JSON.parse(raw) : {};
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (_) { return {}; }
  }
  function writeExternalTaskPatches(map) {
    try {
      var keys = Object.keys(map || {});
      if (!keys.length) localStorage.removeItem(EXTERNAL_TASK_PATCHES_KEY);
      else localStorage.setItem(EXTERNAL_TASK_PATCHES_KEY, JSON.stringify(map));
    } catch (_) {}
  }
  function setExternalTaskPatch(id, patch) {
    if (!id) return;
    var map = readExternalTaskPatches();
    map[id] = Object.assign({}, map[id] || {}, patch || {});
    writeExternalTaskPatches(map);
  }
  function removeExternalTaskPatch(id) {
    var map = readExternalTaskPatches();
    if (map[id]) { delete map[id]; writeExternalTaskPatches(map); }
  }
  function hydrateExternalTaskPatches() {
    try {
      var map = readExternalTaskPatches();
      var ids = Object.keys(map);
      if (!ids.length) return;
      var raw = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}');
      var tasks = Array.isArray(raw && raw.tasks) ? raw.tasks : [];
      ids.forEach(function (id) {
        var t = null;
        for (var i = 0; i < tasks.length; i++) if (tasks[i] && tasks[i].id === id) { t = tasks[i]; break; }
        var p = map[id] || {};
        if (p.deleted) { if (!t) delete map[id]; return; }
        if (t && Object.keys(p).every(function (k) { return t[k] === p[k]; })) delete map[id];
      });
      writeExternalTaskPatches(map);
    } catch (_) {}
  }
  function readExternalTasksMap() {
    try {
      var raw = localStorage.getItem(EXTERNAL_TASKS_KEY);
      var o = raw ? JSON.parse(raw) : {};
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (_) { return {}; }
  }
  function writeExternalTasksMap(map) {
    try {
      var keys = Object.keys(map || {});
      if (!keys.length) localStorage.removeItem(EXTERNAL_TASKS_KEY);
      else localStorage.setItem(EXTERNAL_TASKS_KEY, JSON.stringify(map));
    } catch (_) {}
  }
  function addExternalTasks(tasks) {
    var map = readExternalTasksMap();
    (Array.isArray(tasks) ? tasks : []).forEach(function (t) { if (t && t.id) map[t.id] = t; });
    writeExternalTasksMap(map);
  }
  function removeExternalTasks(ids) {
    var map = readExternalTasksMap();
    var changed = false;
    (Array.isArray(ids) ? ids : []).forEach(function (id) { if (map[id]) { delete map[id]; changed = true; } });
    if (changed) writeExternalTasksMap(map);
  }
  function hydrateExternalTasksLedger() {
    // 页面重新加载后，原站内存 state 已包含这些任务：从保护层移除，避免之后删除任务时被回填复活
    try {
      var map = readExternalTasksMap();
      var ids = Object.keys(map);
      if (!ids.length) return;
      var raw = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}');
      var stIds = {};
      (Array.isArray(raw && raw.tasks) ? raw.tasks : []).forEach(function (t) { if (t && t.id) stIds[t.id] = true; });
      ids.forEach(function (id) { if (stIds[id]) delete map[id]; });
      writeExternalTasksMap(map);
    } catch (_) {}
  }
  function hydrateGoalPlansKeyFromState() {
    try {
      if (localStorage.getItem(GOAL_PLANS_KEY) != null) return;
      var raw = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}');
      if (raw && Array.isArray(raw.goalPlans)) localStorage.setItem(GOAL_PLANS_KEY, JSON.stringify(raw.goalPlans));
    } catch (_) {}
  }

  var EXTERNAL_MEMOS_KEY = 'wisdom_external_memos_v1';
  var SCHEDULE_EVENTS_KEY = 'wisdom_schedule_events_v1';
  var EXPENSE_RECORDS_KEY = 'wisdom_expense_records_v1';
  var REMINDERS_KEY = 'wisdom_schedule_reminders_v1';
  var FOCUS_RECORDS_KEY = 'wisdom_focus_records_v1';
  function readJsonObj(key) {
    try {
      var raw = localStorage.getItem(key);
      var o = raw ? JSON.parse(raw) : {};
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (_) { return {}; }
  }
  function writeJsonObj(key, map) {
    try {
      var keys = Object.keys(map || {});
      if (!keys.length) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(map));
    } catch (_) {}
  }
  function readJsonArr(key) {
    try {
      var raw = localStorage.getItem(key);
      var a = raw ? JSON.parse(raw) : [];
      return Array.isArray(a) ? a : [];
    } catch (_) { return []; }
  }
  function writeJsonArr(key, arr) {
    try { localStorage.setItem(key, JSON.stringify(Array.isArray(arr) ? arr : [])); } catch (_) {}
  }
  function addExternalMemos(list) {
    var map = readJsonObj(EXTERNAL_MEMOS_KEY);
    (Array.isArray(list) ? list : []).forEach(function (m) { if (m && m.id) map[m.id] = m; });
    writeJsonObj(EXTERNAL_MEMOS_KEY, map);
  }
  function removeExternalMemos(ids) {
    var map = readJsonObj(EXTERNAL_MEMOS_KEY);
    var changed = false;
    (Array.isArray(ids) ? ids : []).forEach(function (id) { if (map[id]) { delete map[id]; changed = true; } });
    if (changed) writeJsonObj(EXTERNAL_MEMOS_KEY, map);
  }
  function hydrateExternalMemosLedger() {
    try {
      var map = readJsonObj(EXTERNAL_MEMOS_KEY);
      var ids = Object.keys(map);
      if (!ids.length) return;
      var raw = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}');
      var have = {};
      (Array.isArray(raw && raw.memos) ? raw.memos : []).forEach(function (m) { if (m && m.id) have[m.id] = true; });
      ids.forEach(function (id) { if (have[id]) delete map[id]; });
      writeJsonObj(EXTERNAL_MEMOS_KEY, map);
    } catch (_) {}
  }
  function scheduleEventsRead() { return readJsonArr(SCHEDULE_EVENTS_KEY); }
  function scheduleEventsWrite(arr) { writeJsonArr(SCHEDULE_EVENTS_KEY, arr); }
  function expenseRecordsRead() { return readJsonArr(EXPENSE_RECORDS_KEY); }
  function expenseRecordsWrite(arr) { writeJsonArr(EXPENSE_RECORDS_KEY, arr); }
  function remindersRead() { return readJsonArr(REMINDERS_KEY); }
  function remindersWrite(arr) { writeJsonArr(REMINDERS_KEY, arr); }
  function focusRecordsRead() { return readJsonArr(FOCUS_RECORDS_KEY); }
  function focusRecordsWrite(arr) { writeJsonArr(FOCUS_RECORDS_KEY, arr); }
  function hydrateAuxStateKeys() {
    try {
      var raw = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}');
      if (localStorage.getItem(SCHEDULE_EVENTS_KEY) == null && raw && Array.isArray(raw.scheduleEvents)) scheduleEventsWrite(raw.scheduleEvents);
      if (localStorage.getItem(EXPENSE_RECORDS_KEY) == null && raw && Array.isArray(raw.expenseRecords)) expenseRecordsWrite(raw.expenseRecords);
      if (localStorage.getItem(REMINDERS_KEY) == null && raw && Array.isArray(raw.scheduleReminders)) remindersWrite(raw.scheduleReminders);
      if (localStorage.getItem(FOCUS_RECORDS_KEY) == null && raw && Array.isArray(raw.focusRecords)) focusRecordsWrite(raw.focusRecords);
    } catch (_) {}
  }

  var RESTORE_PENDING_KEY = 'wisdom_restore_pending_v1';
  var wrOrigSaveState = D.saveState;
  D.saveState = function (st) {
    var hadPending = false;
    try {
      var pending = localStorage.getItem(RESTORE_PENDING_KEY);
      if (pending) {
        hadPending = true;
        var cloudSt = JSON.parse(pending);
        if (cloudSt && typeof cloudSt === 'object') st = cloudSt;
      }
    } catch (_) {}
    // 防止旧标签页用过期内存状态覆盖「清空今日记录」后的新状态（基于 _wrEpoch）
    try {
      var rawStored = localStorage.getItem('wisdom_platform_web_v1');
      if (rawStored && st && typeof st === 'object') {
        var storedObj = JSON.parse(rawStored);
        var storedEpoch = Number(storedObj && storedObj._wrEpoch) || 0;
        var incomingEpoch = Number(st._wrEpoch) || 0;
        if (storedEpoch > incomingEpoch) {
          st = storedObj;
          try { mergeLedgerIntoState(st); } catch (_) {}
        }
      }
    } catch (_) {}
    try { mergeLedgerIntoState(st); } catch (_) {}
    try {
      var occTables = readOccTables();
      if (occTables && Object.keys(occTables).length && st && typeof st === 'object') st.occTables = occTables;
      var moduleUsage = readModuleUsage();
      if (moduleUsage && Object.keys(moduleUsage).length && st && typeof st === 'object') st.moduleUsage = moduleUsage;
      var modulePrefs = readModulePrefs();
      if (st && typeof st === 'object' && ((modulePrefs.keywords && Object.keys(modulePrefs.keywords).length) || (modulePrefs.modules && Object.keys(modulePrefs.modules).length))) st.modulePrefs = modulePrefs;
      if (st && typeof st === 'object') {
        try { var _accRaw = localStorage.getItem('wisdom_accent_theme_v1'); if (_accRaw) { var _acc = readAccentTheme(); if (_acc) st.accentTheme = _acc; } } catch (_) {}
        try {
          var _mp = localStorage.getItem('wisdom_memory_paused_v1');
          if (_mp === '1' || _mp === '0') st.memoryPaused = (_mp === '1');
        } catch (_) {}
        try {
          var _md = localStorage.getItem('wisdom_memory_deleted_v1');
          if (_md === '1' || _md === '0') st.memoryDeleted = (_md === '1');
        } catch (_) {}
        try {
          var _sm = localStorage.getItem('wisdom_home_sort_mode_v1');
          if (_sm === 'smart' || _sm === 'manual') st.homeSortMode = _sm;
        } catch (_) {}
        try {
          var _mo = localStorage.getItem('wisdom_home_manual_order_v1');
          if (_mo) {
            var _marr = JSON.parse(_mo);
            if (Array.isArray(_marr)) st.homeManualOrder = _marr.filter(function (x) { return typeof x === 'string' && x; }).slice(0, 200);
          }
        } catch (_) {}
        try {
          var _ags = readAgentStyle();
          if (_ags && _ags !== 'default') st.agentStyle = _ags;
          else if (st && typeof st === 'object') delete st.agentStyle;
        } catch (_) {}
        try {
          var _asd = readAgentStyleDetails();
          if (_asd.length || _asd.purpose || _asd.preference) st.agentStyleDetails = _asd;
          else if (st && typeof st === 'object') delete st.agentStyleDetails;
        } catch (_) {}
        try {
          var _ftRaw = localStorage.getItem(FULL_THEME_KEY);
          if (_ftRaw != null) st.fullTheme = normalizeFullTheme(_ftRaw);
        } catch (_) {}
        try {
          if (hadPending) {
            // 云端恢复：以恢复后的 state 为准，并同步本机目标计划/时间轴键
            if (st && Array.isArray(st.goalPlans)) localStorage.setItem(GOAL_PLANS_KEY, JSON.stringify(st.goalPlans));
            else try { localStorage.removeItem(GOAL_PLANS_KEY); } catch (_) {}
            if (st && Array.isArray(st.timelineEvents)) localStorage.setItem(TIMELINE_KEY, JSON.stringify(st.timelineEvents));
            else try { localStorage.removeItem(TIMELINE_KEY); } catch (_) {}
            if (st && Array.isArray(st.scheduleEvents)) scheduleEventsWrite(st.scheduleEvents); else scheduleEventsWrite([]);
            if (st && Array.isArray(st.expenseRecords)) expenseRecordsWrite(st.expenseRecords); else expenseRecordsWrite([]);
            if (st && Array.isArray(st.scheduleReminders)) remindersWrite(st.scheduleReminders); else remindersWrite([]);
            if (st && Array.isArray(st.focusRecords)) focusRecordsWrite(st.focusRecords); else focusRecordsWrite([]);
          } else {
            var _gpRaw = localStorage.getItem(GOAL_PLANS_KEY);
            if (_gpRaw != null) {
              var _gp = JSON.parse(_gpRaw);
              if (Array.isArray(_gp)) st.goalPlans = _gp;
            }
            var _tlRaw = localStorage.getItem(TIMELINE_KEY);
            if (_tlRaw != null) {
              var _tl = JSON.parse(_tlRaw);
              if (Array.isArray(_tl)) st.timelineEvents = _tl;
            }
            if (localStorage.getItem(SCHEDULE_EVENTS_KEY) != null) st.scheduleEvents = scheduleEventsRead();
            if (localStorage.getItem(EXPENSE_RECORDS_KEY) != null) st.expenseRecords = expenseRecordsRead();
            if (localStorage.getItem(REMINDERS_KEY) != null) st.scheduleReminders = remindersRead();
            if (localStorage.getItem(FOCUS_RECORDS_KEY) != null) st.focusRecords = focusRecordsRead();
            var _extMemoMap = readJsonObj(EXTERNAL_MEMOS_KEY);
            var _extMemoIds = Object.keys(_extMemoMap);
            if (_extMemoIds.length) {
              if (!Array.isArray(st.memos)) st.memos = [];
              _extMemoIds.forEach(function (id) {
                if (!st.memos.some(function (m) { return m && m.id === id; })) st.memos.push(_extMemoMap[id]);
              });
            }
            var _extMap = readExternalTasksMap();
            var _extIds = Object.keys(_extMap);
            if (_extIds.length) {
              if (!Array.isArray(st.tasks)) st.tasks = [];
              _extIds.forEach(function (id) {
                if (!st.tasks.some(function (t) { return t && t.id === id; })) st.tasks.push(_extMap[id]);
              });
            }
            var _extPatches = readExternalTaskPatches();
            Object.keys(_extPatches).forEach(function (id) {
              var _pt = _extPatches[id] || {};
              if (!Array.isArray(st.tasks)) st.tasks = [];
              if (_pt.deleted) {
                st.tasks = st.tasks.filter(function (t) { return !(t && t.id === id); });
                return;
              }
              for (var _ti = 0; _ti < st.tasks.length; _ti++) {
                if (st.tasks[_ti] && st.tasks[_ti].id === id) {
                  Object.keys(_pt).forEach(function (k) { if (k !== 'deleted') st.tasks[_ti][k] = _pt[k]; });
                  break;
                }
              }
            });
          }
        } catch (_) {}
      }
    } catch (_) {}
    var ret = wrOrigSaveState(st);
    try {
      if (hadPending) lastCloudPushPromise = pushStateToCloud();
      else scheduleCloudSync();
    } catch (_) {}
    return ret;
  };

  /* ---------- 小工具 ---------- */
  function wrEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function wrToast(msg) {
    var stack = document.getElementById('toast-stack');
    if (!stack) return;
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(function () {
      el.style.opacity = '0';
      el.style.transform = 'translateY(-6px)';
      el.style.transition = 'all 0.25s ease';
      setTimeout(function () { el.remove(); }, 260);
    }, 2400);
  }

  function friendlyError(err, fallback) {
    var fb = fallback || '请求失败，请重试';
    if (!err) return fb;
    if (err.status === 429) {
      var sec = err.retryAfterSeconds || 60;
      return '操作太频繁，请 ' + sec + ' 秒后再试';
    }
    if (err.status === 401) {
      if (err.message && err.message !== '请先登录' && err.message.indexOf('HTTP ') !== 0) return err.message;
      return '登录已失效，请重新登录';
    }
    if (err.name === 'AbortError') return '请求超时了，请检查网络后重试';
    if (!err.status) return '网络连接失败，请检查网络后重试';
    if (err.message && err.message !== ('HTTP ' + err.status)) return err.message;
    return fb;
  }

  /* ---------- 正式后端 API 调用 ---------- */
  async function callApiText(text, history) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 45000);
    try {
      var _styleDetails = readAgentStyleDetails();
      var payload = { message: text, memoryPaused: isMemoryPaused(), style: readAgentStyle(), styleLength: _styleDetails.length, stylePurpose: _styleDetails.purpose, stylePreference: _styleDetails.preference };
      try {
        if (!isMemoryPaused() && window.__wrMemoryBridge && typeof window.__wrMemoryBridge.promptSummary === 'function') {
          var _lm = window.__wrMemoryBridge.promptSummary();
          if (_lm) payload.localMemoryPrefs = _lm; // 只包含已确认/启用/未过期的记忆摘要，不发送全部历史
        }
      } catch (_) {}
      if (Array.isArray(history) && history.length) payload.history = history;
      var data = await apiFetch('/v1/agent/chat', {
        method: 'POST',
        body: payload,
        signal: controller.signal
      });
      if (typeof data.content === 'string') {
        return { content: data.content, model: data.model || '', context: data.context || null };
      }
      throw new Error('empty content');
    } finally {
      clearTimeout(timer);
    }
  }

  /* ---------- 正式账号：登录 / 注册 ---------- */
  function updateAuthUi() {
    var btn = document.getElementById('wr-auth-btn');
    if (btn) {
      var token = getToken();
      btn.textContent = token ? '退出' : '登录';
      btn.title = token ? ('当前账号：' + (getAuthEmail() || '已登录') + '（点击退出）') : '注册或登录正式账号';
    }
    updateSettingsAccountUi();
    try { window.dispatchEvent(new CustomEvent('wr:owner-changed', { detail: { owner: getAuthEmail() || '__local__' } })); } catch (_) {}
    try { if (typeof window.__wrRefreshHomeContinue === 'function') window.__wrRefreshHomeContinue(true); } catch (_) {}
  }
  function updateSettingsAccountUi() {
    var sub = document.getElementById('wr-settings-account-sub');
    var btn = document.getElementById('wr-settings-auth-btn');
    if (!sub && !btn) return;
    var token = getToken();
    if (sub) sub.textContent = token ? ('已登录：' + (getAuthEmail() || '当前账号') + ' · 个性化数据会保存到你的账号') : '未登录：登录后可跨设备恢复画像、模块与记录';
    if (btn) btn.textContent = token ? '退出登录' : '登录 / 注册';
    var pwBtn = document.getElementById('wr-settings-password-btn');
    if (pwBtn) pwBtn.style.display = token ? '' : 'none';
    var delBtn = document.getElementById('wr-settings-delete-account-btn');
    if (delBtn) delBtn.style.display = token ? '' : 'none';
    try { updateDailyAdviceSettingUi(); } catch (_) {}
    try {
      // task-014/023：撤销、输入草稿与待确认草案按账号范围读取，切账号后不显示旧账号内容
      if (typeof qcOwnerKey === 'function') {
        var _curOwner = qcOwnerKey();
        if (qcState._ownerSeen !== _curOwner) {
          if (qcState._ownerSeen !== undefined && typeof hydrateQuickCaptureState === 'function') {
            qcState.draft = null; qcState.text = '';
            hydrateQuickCaptureState();
            qcState.error = ''; qcState.notice = ''; qcState.unsupported = '';
            qcState.version++;
          }
          qcState._ownerSeen = _curOwner;
        }
      }
      qcState.lastUndo = typeof qcReadUndo === 'function' ? qcReadUndo() : null;
      qcState.genSeq = (Number(qcState.genSeq) || 0) + 1;
      if (typeof qcRender === 'function') qcRender(false);
    } catch (_) {}
  }
  async function restoreCloudNow() {
    if (!getToken()) { openAuthModal(); return; }
    try {
      var data = await apiFetch('/v1/me/state');
      var cloudState = data && data.state;
      if (!cloudState || typeof cloudState !== 'object' || !Object.keys(cloudState).length) {
        wrToast('云端暂无备份数据');
        return;
      }
      try { localStorage.removeItem(CLOUD_SYNC_PAUSED_KEY); } catch (_) {}
      try { localStorage.setItem(RESTORE_PENDING_KEY, JSON.stringify(cloudState)); } catch (_) {}
      D.saveState(cloudState);
      wrToast('已恢复云端数据，正在刷新…');
      reloadAfterSync(250);
    } catch (err) {
      if (err && err.status === 401) {
        clearAuth(); updateAuthUi();
        wrToast('登录已失效，请重新登录');
        openAuthModal();
      } else {
        wrToast('恢复云端数据失败');
      }
    }
  }
  function injectSettingsAccountCard() {
    var settings = document.getElementById('view-settings');
    if (!settings) return;
    var existing = document.getElementById('wr-settings-account');
    if (existing) { updateSettingsAccountUi(); try { updateDailyAdviceSettingUi(); } catch (_) {} try { updateAgentStyleSettingUi(); } catch (_) {} try { updateFullThemeUi(); } catch (_) {} try { updateFxUi(); } catch (_) {} try { updateXhSettingsUi(); } catch (_) {} return; }
    var anchor = settings.querySelector('.page-title-block');
    if (!anchor) return;
    var wrap = document.createElement('div');
    wrap.id = 'wr-settings-account';
    var styleChips = AGENT_STYLE_OPTIONS.map(function (o) {
      return '<button type="button" class="glass-btn wr-style-chip" data-wr-style="' + wrEsc(o.id) + '" aria-pressed="false" title="' + wrEsc(o.desc) + '">' + wrEsc(o.label) + '</button>';
    }).join('');
    wrap.innerHTML =
      '<div class="section-heading" style="margin-bottom:10px;">账号与云同步</div>' +
      '<div class="glass-card setting-list stagger-item" style="--i:0;margin-bottom:18px;">' +
        '<div class="setting-row" style="flex-wrap:wrap;gap:8px;">' +
          '<div class="setting-text" style="flex:1;min-width:160px;">' +
            '<div class="setting-title">小智云端账号</div>' +
            '<div class="setting-sub" id="wr-settings-account-sub">未登录</div>' +
          '</div>' +
          '<div class="row" style="display:flex;gap:8px;flex-wrap:wrap;">' +
            '<button type="button" class="glass-btn accent" id="wr-settings-auth-btn">登录 / 注册</button>' +
            '<button type="button" class="glass-btn" id="wr-settings-password-btn" style="display:none;">修改密码</button>' +
            '<button type="button" class="glass-btn wr-account-danger-btn" id="wr-settings-delete-account-btn" style="display:none;">注销账号</button>' +
          '</div>' +
        '</div>' +
        '<div class="setting-row" style="flex-wrap:wrap;gap:8px;">' +
          '<div class="setting-text" style="flex:1;min-width:160px;">' +
            '<div class="setting-title">个性化数据同步</div>' +
            '<div class="setting-sub">把本机数据上传到账号，或在新设备从云端恢复画像/模块/记录</div>' +
          '</div>' +
          '<div class="row" style="display:flex;gap:8px;flex-wrap:wrap;">' +
            '<button type="button" class="glass-btn" id="wr-settings-upload-btn">上传本机到云端</button>' +
            '<button type="button" class="glass-btn" id="wr-settings-restore-btn">从云端恢复</button>' +
          '</div>' +
        '</div>' +
        '<div class="setting-row" style="flex-wrap:wrap;gap:8px;">' +
          '<div class="setting-text" style="flex:1;min-width:160px;">' +
            '<div class="setting-title">⏰ 定时提醒（提前 3 分钟）</div>' +
            '<div class="setting-sub" id="wr-reminder-status">待办 / 服药 / 课表 / 睡前提醒：提前 3 分钟弹窗 + 尝试震动</div>' +
          '</div>' +
          '<div class="row" style="display:flex;gap:8px;flex-wrap:wrap;">' +
            '<button type="button" class="glass-btn" id="wr-reminder-perm-btn">开启手机通知</button>' +
            '<button type="button" class="glass-btn" id="wr-reminder-test-btn">测试提醒</button>' +
          '</div>' +
        '</div>' +
        '<div class="setting-row" style="flex-wrap:wrap;gap:8px;">' +
          '<div class="setting-text" style="flex:1;min-width:160px;">' +
            '<div class="setting-title">🌤️ 每日轻建议</div>' +
            '<div class="setting-sub" id="wr-advice-setting-sub">根据本机今日数据展示一条轻量建议，仅本地生成、不联网不上传</div>' +
          '</div>' +
          '<div class="row" style="display:flex;gap:8px;flex-wrap:wrap;">' +
            '<button type="button" class="glass-btn" id="wr-settings-advice-reset" title="清除本地建议反馈并恢复默认规则">清除建议反馈</button>' +
            '<button type="button" class="glass-btn" id="wr-settings-advice-toggle">已开启 · 点击关闭</button>' +
          '</div>' +
        '</div>' +
        '<div class="setting-row" style="flex-wrap:wrap;gap:8px;">' +
          '<div class="setting-text" style="flex:1;min-width:160px;">' +
            '<div class="setting-title">🔔 通知偏好</div>' +
            '<div class="setting-sub" id="wr-notify-setting-sub">主动通知默认关闭 · 可设置通知类型、时间、频率、免打扰时段与关闭同类提醒</div>' +
          '</div>' +
          '<div class="row" style="display:flex;gap:8px;flex-wrap:wrap;">' +
            '<button type="button" class="glass-btn" id="wr-notify-settings-btn">打开通知设置</button>' +
          '</div>' +
        '</div>' +
        fxRowHtml() +
        '<div class="setting-row" style="flex-wrap:wrap;gap:8px;">' +
          '<div class="setting-text" style="flex:1;min-width:160px;">' +
            '<div class="setting-title">🔐 隐私与数据说明</div>' +
            '<div class="setting-sub">查看数据存放位置、模型传输范围、保留时间，导出或删除你的数据</div>' +
          '</div>' +
          '<div class="row" style="display:flex;gap:8px;flex-wrap:wrap;">' +
            '<button type="button" class="glass-btn" id="wr-privacy-open-btn">查看隐私说明</button>' +
          '</div>' +
        '</div>' +
        '<div class="setting-row" style="flex-wrap:wrap;gap:8px;">' +
          '<div class="setting-text" style="flex:1;min-width:160px;">' +
            '<div class="setting-title">🐾 小黑的小屋</div>' +
            '<div class="setting-sub" id="wr-xiaohei-setting-sub">成长只来自现实行动 · 可换装、装饰、隐藏小黑</div>' +
          '</div>' +
          '<div class="row" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">' +
            '<label class="wr-fx-toggle" title="开启后小黑只用简短表情与动作陪伴；关闭后保持安静，不主动反馈"><input type="checkbox" id="wr-xh-quiet"> 安静陪伴</label>' +
            '<button type="button" class="glass-btn" id="wr-xh-settings-show">小黑显示中</button>' +
            '<button type="button" class="glass-btn" id="wr-xiaohei-cabin-btn">打开小黑的小屋</button>' +
          '</div>' +
        '</div>' +
        fullThemeRowHtml() +
        dynWpRowHtml() +
        '<div class="setting-row" style="flex-wrap:wrap;gap:8px;">' +
          '<div class="setting-text" style="flex:1;min-width:160px;">' +
            '<div class="setting-title">🎭 小智表达风格</div>' +
            '<div class="setting-sub" id="wr-style-setting-sub">当前：默认风格 · 仅改变语气，不改变事实、安全和隐私规则</div>' +
          '</div>' +
          '<div class="wr-style-controls">' + styleChips + '<button type="button" class="glass-btn" id="wr-style-reset">恢复默认</button></div>' +
        '</div>' +
        '<div class="setting-row" style="flex-wrap:wrap;gap:8px;">' +
          '<div class="setting-text" style="flex:1;min-width:160px;">' +
            '<div class="setting-title">🎛️ 表达细化（可选）</div>' +
            '<div class="setting-sub" id="wr-style-detail-sub">设置回答长度、使用场景和最长 60 字的短偏好；仅作为表达参考数据，不改变事实、确认流程和隐私规则。</div>' +
          '</div>' +
          '<div class="wr-style-details">' +
            '<select id="wr-style-length" class="wr-style-select" aria-label="回答长度偏好">' + AGENT_STYLE_LENGTH_OPTIONS.map(function (o) { return '<option value="' + o.id + '">' + wrEsc(o.label) + '</option>'; }).join('') + '</select>' +
            '<select id="wr-style-purpose" class="wr-style-select" aria-label="使用场景偏好">' + AGENT_STYLE_PURPOSE_OPTIONS.map(function (o) { return '<option value="' + o.id + '">' + wrEsc(o.label) + '</option>'; }).join('') + '</select>' +
            '<input id="wr-style-pref" class="wr-style-pref-input" type="text" maxlength="60" placeholder="短偏好（可选，如：多说具体步骤）" aria-label="自定义短表达偏好，最多 60 字">' +
          '</div>' +
        '</div>' +
      '</div>';
    anchor.insertAdjacentElement('afterend', wrap);
    wrap.querySelector('#wr-settings-auth-btn').addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      if (getToken()) {
        clearAuth(); updateAuthUi(); wrToast('已退出登录');
      } else {
        openAuthModal();
      }
    });
    wrap.querySelector('#wr-settings-password-btn').addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      if (!getToken()) { openAuthModal(); return; }
      openPasswordModal();
    });
    var delAccBtn = wrap.querySelector('#wr-settings-delete-account-btn');
    if (delAccBtn) delAccBtn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      openDeleteAccountModal();
    });
    wrap.querySelector('#wr-settings-upload-btn').addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      if (!getToken()) { openAuthModal(); return; }
      try { localStorage.removeItem(CLOUD_SYNC_PAUSED_KEY); } catch (_) {}
      pushStateToCloud(true);
      wrToast('已上传本机数据到云端（自动同步已恢复）');
    });
    wrap.querySelector('#wr-settings-restore-btn').addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      restoreCloudNow();
    });
    var permBtn = wrap.querySelector('#wr-reminder-perm-btn');
    if (permBtn) permBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); requestReminderPermission(); });
    var testBtn = wrap.querySelector('#wr-reminder-test-btn');
    if (testBtn) testBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openTestReminder(); });
    var adviceToggle = wrap.querySelector('#wr-settings-advice-toggle');
    if (adviceToggle) adviceToggle.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      var next = !readDailyAdvicePrefs().enabled;
      writeDailyAdvicePrefs({ enabled: next });
      if (next) {
        // 用户主动重新开启：清除今天“忽略/收起”的临时状态，让建议立即重新出现
        try { localStorage.removeItem(DAILY_ADVICE_STATE_KEY); } catch (_) {}
      }
      updateDailyAdviceSettingUi();
      renderDailyAdvice(true);
      wrToast(next ? '已开启每日轻建议' : '已关闭每日轻建议，不会自动重新出现');
    });
    var adviceReset = wrap.querySelector('#wr-settings-advice-reset');
    if (adviceReset) adviceReset.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      try { localStorage.removeItem(DAILY_ADVICE_FEEDBACK_KEY); } catch (_) {}
      updateDailyAdviceSettingUi();
      renderDailyAdvice(true);
      wrToast('已清除建议反馈，恢复默认规则');
    });
    var styleDetailsEl = wrap.querySelector('.wr-style-details');
    if (styleDetailsEl) styleDetailsEl.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.id) return;
      var det = readAgentStyleDetails();
      if (t.id === 'wr-style-length') det.length = t.value;
      else if (t.id === 'wr-style-purpose') det.purpose = t.value;
      else if (t.id === 'wr-style-pref') det.preference = t.value;
      else return;
      writeAgentStyleDetails(det);
      updateAgentStyleSettingUi();
    });
    var styleControls = wrap.querySelector('.wr-style-controls');
    if (styleControls) styleControls.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('[data-wr-style]') : null;
      if (t) {
        e.preventDefault(); e.stopPropagation();
        var next = writeAgentStyle(t.getAttribute('data-wr-style') || 'default');
        updateAgentStyleSettingUi();
        wrToast(next === 'default' ? '已关闭表达风格，恢复默认风格' : '已切换为「' + styleLabelOf(next) + '」，不改变事实、安全和隐私规则');
        return;
      }
      var reset = e.target && e.target.closest ? e.target.closest('#wr-style-reset') : null;
      if (reset) {
        e.preventDefault(); e.stopPropagation();
        writeAgentStyle('default');
        writeAgentStyleDetails({ length: '', purpose: '', preference: '' });
        updateAgentStyleSettingUi();
        wrToast('已恢复默认风格与表达偏好');
      }
    });
    updateSettingsAccountUi();
    updateReminderUi();
    updateDailyAdviceSettingUi();
    updateAgentStyleSettingUi();
    updateFullThemeUi();
    updateFxUi();
    try { updateXhSettingsUi(); } catch (_) {}
  }
  function openDeleteAccountModal() {
    if (!getToken()) { openAuthModal(); return; }
    var old = document.getElementById('wr-delete-account-mask');
    if (old) old.remove();
    var mask = document.createElement('div');
    mask.id = 'wr-delete-account-mask';
    mask.className = 'wr-auth-mask';
    mask.innerHTML =
      '<div class="wr-auth-card glass-card wr-delete-account-card" role="dialog" aria-modal="true" aria-label="注销账号">' +
        '<div class="wr-auth-head"><div><div class="wr-auth-title">⚠️ 注销账号</div><div class="wr-auth-sub">当前账号：' + wrEsc(getAuthEmail() || '已登录账号') + '</div></div><button type="button" class="wr-auth-close" id="wr-del-account-x" aria-label="关闭">×</button></div>' +
        '<div class="wr-delete-warning">' +
          '<div class="wr-delete-warning-title">注销后将永久删除以下云端数据，且无法恢复：</div>' +
          '<ul class="wr-delete-list">' +
            '<li>账号登录信息（邮箱与密码）</li>' +
            '<li>个人画像、职业与目标设置</li>' +
            '<li>云同步状态：首页记录、模块、目标计划、时间轴等</li>' +
            '<li>聊天记录、小智长期记忆与偏好、推荐反馈</li>' +
          '</ul>' +
          '<div class="wr-delete-note">其他设备将无法再登录这个账号。本机浏览器里已经保存的数据不会自动删除；如需清除，请在注销后前往「画像 → 数据管理 → 清空本机数据」。</div>' +
        '</div>' +
        '<div class="wr-auth-form">' +
          '<div class="wr-auth-field"><label>当前密码</label><input class="wr-auth-input" id="wr-del-account-pw" type="password" maxlength="100" autocomplete="current-password" placeholder="输入当前密码"></div>' +
          '<div class="wr-auth-field"><label>请输入「注销」两个字以确认</label><input class="wr-auth-input" id="wr-del-account-text" type="text" maxlength="10" autocomplete="off" placeholder="注销"></div>' +
          '<div class="wr-auth-error" id="wr-del-account-error"></div>' +
          '<div class="wr-auth-actions">' +
            '<button type="button" class="glass-btn wr-delete-confirm-btn" id="wr-del-account-submit">确认注销账号</button>' +
            '<button type="button" class="glass-btn" id="wr-del-account-cancel">取消</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);
    var pwEl = mask.querySelector('#wr-del-account-pw');
    var txtEl = mask.querySelector('#wr-del-account-text');
    var errEl = mask.querySelector('#wr-del-account-error');
    var submitBtn = mask.querySelector('#wr-del-account-submit');
    function close() { if (mask.parentNode) mask.remove(); }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.querySelector('#wr-del-account-x').addEventListener('click', close);
    mask.querySelector('#wr-del-account-cancel').addEventListener('click', close);
    submitBtn.addEventListener('click', async function () {
      errEl.textContent = '';
      var pw = String(pwEl.value || '');
      var txt = String(txtEl.value || '').trim();
      if (!pw) { errEl.textContent = '请输入当前密码'; pwEl.focus(); return; }
      if (txt !== '注销') { errEl.textContent = '请输入「注销」两个字以确认'; txtEl.focus(); return; }
      if (!window.confirm('最后确认：确定永久注销账号「' + (getAuthEmail() || '') + '」吗？\n\n云端账号、画像、同步记录、聊天记录与长期记忆都会被永久删除，无法恢复。')) return;
      submitBtn.disabled = true;
      submitBtn.textContent = '注销中…';
      try {
        await apiFetch('/v1/me', { method: 'DELETE', body: { confirm: 'DELETE', password: pw } });
        close();
        clearAuth();
        updateAuthUi();
        try { if (typeof updateSettingsAccountUi === 'function') updateSettingsAccountUi(); } catch (_) {}
        wrToast('账号及全部云端数据已永久删除');
      } catch (err) {
        submitBtn.disabled = false;
        submitBtn.textContent = '确认注销账号';
        if (err && err.status === 401 && (!err.message || err.message.indexOf('密码') < 0)) {
          clearAuth(); updateAuthUi();
          errEl.textContent = '登录已失效，请重新登录后再试';
        } else {
          errEl.textContent = friendlyError(err, '注销失败，请稍后重试');
        }
      }
    });
    setTimeout(function () { pwEl.focus(); }, 30);
  }

  function openPasswordModal() {
    var existing = document.getElementById('wr-auth-mask');
    if (existing) existing.remove();
    var mask = document.createElement('div');
    mask.id = 'wr-auth-mask';
    mask.className = 'wr-auth-mask';
    mask.innerHTML =
      '<div class="wr-auth-card glass-card" role="dialog" aria-modal="true" aria-label="修改密码">' +
        '<div class="wr-auth-head">' +
          '<div><div class="wr-auth-title">✦ 修改密码</div><div class="wr-auth-sub">当前账号：' + wrEsc(getAuthEmail() || '已登录账号') + '</div></div>' +
          '<button type="button" class="wr-auth-close" id="wr-pw-close" aria-label="关闭">×</button>' +
        '</div>' +
        '<form id="wr-pw-form" class="wr-auth-form">' +
          '<div class="wr-auth-field"><label>当前密码</label><input class="wr-auth-input" id="wr-pw-current" type="password" required maxlength="100" autocomplete="current-password" placeholder="输入当前密码"></div>' +
          '<div class="wr-auth-field"><label>新密码</label><input class="wr-auth-input" id="wr-pw-new" type="password" required minlength="6" maxlength="100" autocomplete="new-password" placeholder="至少 6 位，建议字母+数字"></div>' +
          '<div class="wr-auth-field"><label>确认新密码</label><input class="wr-auth-input" id="wr-pw-confirm" type="password" required minlength="6" maxlength="100" autocomplete="new-password" placeholder="再输入一次新密码"></div>' +
          '<div class="wr-auth-error" id="wr-pw-error"></div>' +
          '<div class="wr-auth-actions">' +
            '<button type="submit" class="glass-btn accent" id="wr-pw-submit">确认修改</button>' +
            '<span class="wr-auth-sub">修改后请用新密码登录其他设备</span>' +
          '</div>' +
        '</form>' +
      '</div>';
    document.body.appendChild(mask);
    var currentEl = mask.querySelector('#wr-pw-current');
    var newEl = mask.querySelector('#wr-pw-new');
    var confirmEl = mask.querySelector('#wr-pw-confirm');
    var errorEl = mask.querySelector('#wr-pw-error');
    var submitBtn = mask.querySelector('#wr-pw-submit');
    function close() { mask.remove(); }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.querySelector('#wr-pw-close').addEventListener('click', close);
    mask.querySelector('#wr-pw-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      errorEl.textContent = '';
      var currentPassword = String(currentEl.value || '');
      var newPassword = String(newEl.value || '');
      var confirmPassword = String(confirmEl.value || '');
      if (newPassword.length < 6) { errorEl.textContent = '新密码至少 6 位'; return; }
      if (newPassword !== confirmPassword) { errorEl.textContent = '两次输入的新密码不一致'; return; }
      if (newPassword === currentPassword) { errorEl.textContent = '新密码不能和当前密码相同'; return; }
      submitBtn.disabled = true;
      submitBtn.textContent = '提交中…';
      try {
        await apiFetch('/v1/me/password', { method: 'POST', body: { currentPassword: currentPassword, newPassword: newPassword } });
        close();
        wrToast('密码已修改，下次登录请使用新密码');
      } catch (err) {
        errorEl.textContent = friendlyError(err, '修改失败，请重试');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = '确认修改';
      }
    });
    setTimeout(function () { currentEl.focus(); }, 30);
  }

  function openAuthModal(initialMode) {
    var existing = document.getElementById('wr-auth-mask');
    if (existing) existing.remove();
    var mode = initialMode || 'login';
    var mask = document.createElement('div');
    mask.id = 'wr-auth-mask';
    mask.className = 'wr-auth-mask';
    mask.innerHTML =
      '<div class="wr-auth-card glass-card" role="dialog" aria-modal="true" aria-label="账号登录">' +
        '<div class="wr-auth-head">' +
          '<div><div class="wr-auth-title" id="wr-auth-title">登录小智账号</div><div class="wr-auth-sub" id="wr-auth-sub">登录后可同步画像并使用智能推荐</div></div>' +
          '<button type="button" class="wr-auth-close" id="wr-auth-close" aria-label="关闭">×</button>' +
        '</div>' +
        '<form id="wr-auth-form" class="wr-auth-form">' +
          '<div class="wr-auth-field" id="wr-auth-name-field" style="display:none"><label>称呼（可选）</label><input class="wr-auth-input" id="wr-auth-name" maxlength="40" autocomplete="nickname" placeholder="怎么称呼你"></div>' +
          '<div class="wr-auth-field"><label>邮箱</label><input class="wr-auth-input" id="wr-auth-email" type="email" required maxlength="100" autocomplete="email" placeholder="you@example.com"></div>' +
          '<div class="wr-auth-field"><label>密码</label><div class="wr-auth-pw-wrap"><input class="wr-auth-input" id="wr-auth-password" type="password" required minlength="6" maxlength="100" autocomplete="current-password" placeholder="至少 6 位密码"><button type="button" class="wr-auth-pw-toggle wr-inside" id="wr-auth-pw-toggle" aria-label="显示密码">显示</button></div></div>' +
          '<div class="wr-auth-error" id="wr-auth-error"></div>' +
          '<div class="wr-auth-actions">' +
            '<button type="submit" class="glass-btn accent" id="wr-auth-submit">登录</button>' +
            '<button type="button" class="mini-chip-btn" id="wr-auth-switch">没有账号？注册一个</button>' +
          '</div>' +
        '</form>' +
      '</div>';
    document.body.appendChild(mask);

    var titleEl = mask.querySelector('#wr-auth-title');
    var subEl = mask.querySelector('#wr-auth-sub');
    var nameField = mask.querySelector('#wr-auth-name-field');
    var submitBtn = mask.querySelector('#wr-auth-submit');
    var switchBtn = mask.querySelector('#wr-auth-switch');
    var errorEl = mask.querySelector('#wr-auth-error');
    var emailEl = mask.querySelector('#wr-auth-email');
    var passwordEl = mask.querySelector('#wr-auth-password');
    var nameEl = mask.querySelector('#wr-auth-name');
    var pwToggle = mask.querySelector('#wr-auth-pw-toggle');
    if (pwToggle) {
      pwToggle.addEventListener('click', function () {
        var show = passwordEl.type === 'password';
        passwordEl.type = show ? 'text' : 'password';
        pwToggle.textContent = show ? '隐藏' : '显示';
        pwToggle.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
      });
    }

    function applyMode(next) {
      mode = next;
      var isReg = mode === 'register';
      titleEl.textContent = isReg ? '✦ 注册小智账号' : '✦ 登录小智账号';
      subEl.textContent = isReg ? '注册后数据会保存在你的账号下' : '登录后可同步画像并使用智能推荐';
      nameField.style.display = isReg ? '' : 'none';
      submitBtn.textContent = isReg ? '注册并登录' : '登录';
      switchBtn.textContent = isReg ? '已有账号？去登录' : '没有账号？注册一个';
      passwordEl.setAttribute('autocomplete', isReg ? 'new-password' : 'current-password');
      errorEl.textContent = '';
    }
    applyMode(mode);
    setTimeout(function () { emailEl.focus(); }, 30);

    function close() { mask.remove(); }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.querySelector('#wr-auth-close').addEventListener('click', close);
    switchBtn.addEventListener('click', function () { applyMode(mode === 'login' ? 'register' : 'login'); });

    mask.querySelector('#wr-auth-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      errorEl.textContent = '';
      var email = String(emailEl.value || '').trim();
      var password = String(passwordEl.value || '');
      var name = String(nameEl.value || '').trim();
      submitBtn.disabled = true;
      submitBtn.textContent = mode === 'register' ? '注册中…' : '登录中…';
      try {
        var path = mode === 'register' ? '/v1/auth/register' : '/v1/auth/login';
        var body = mode === 'register' ? { email: email, password: password, name: name } : { email: email, password: password };
        var data = await apiFetch(path, { method: 'POST', body: body });
        setAuth(data.token, data.user && data.user.email || email);
        updateAuthUi();
        close();
        wrToast(mode === 'register' ? '注册成功，已登录' : '登录成功');
        syncAfterLogin();
        if (typeof window.__wrSyncServerChatHistory === 'function') setTimeout(window.__wrSyncServerChatHistory, 900);
        if (pendingHubAiLogin) {
          pendingHubAiLogin = false;
          setTimeout(function () {
            if (document.getElementById('wr-hub-mask')) fetchHubOccupationModules();
          }, 900);
        }
      } catch (err) {
        errorEl.textContent = friendlyError(err, '请求失败，请重试');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = mode === 'register' ? '注册并登录' : '登录';
      }
    });
  }

  /* ======================================================================
     一、桌宠小智作为智能体入口 + 聊天面板（去掉额外的悬浮按钮）
     ====================================================================== */
  function openAgentPanel() {
    var panel = document.getElementById('wr-agent-panel');
    if (!panel) return;
    panel.classList.remove('wr-hidden');
    var fab = document.getElementById('wr-agent-fab');
    if (fab) fab.setAttribute('aria-expanded', 'true');
    var input = panel.querySelector('#wr-agent-input');
    if (input) setTimeout(function () { input.focus(); }, 60);
  }
  function closeAgentPanel() {
    var panel = document.getElementById('wr-agent-panel');
    if (panel) panel.classList.add('wr-hidden');
    var fab = document.getElementById('wr-agent-fab');
    if (fab) fab.setAttribute('aria-expanded', 'false');
  }
  function initPetAgentHook() {
    var moved = false, startX = 0, startY = 0, petDown = false;
    document.addEventListener('pointerdown', function (e) {
      if (!e.target || !e.target.closest) return;
      if (e.target.closest('#pet-root')) {
        moved = false;
        startX = e.clientX;
        startY = e.clientY;
        petDown = !!(!e.target.closest('#pet-menu-btn, .pet-menu, #pet-restore-btn') && e.target.closest('#pet-drag-handle, #pet-body'));
      } else {
        petDown = false;
      }
    }, true);
    document.addEventListener('pointermove', function (e) {
      if (e.buttons && Math.hypot(e.clientX - startX, e.clientY - startY) > 8) moved = true;
    }, true);
    document.addEventListener('pointerup', function () {
      if (petDown && !moved) openAgentPanel();
      petDown = false;
    }, true);
    document.addEventListener('pointercancel', function () { petDown = false; }, true);
    document.addEventListener('click', function (e) {
      if (!e.target || !e.target.closest) return;
      var chatBtn = e.target.closest('[data-pet-act="chat"]');
      if (chatBtn) {
        e.preventDefault();
        e.stopPropagation();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        openAgentPanel();
        var menuBtn = document.getElementById('pet-menu-btn');
        if (menuBtn) menuBtn.click();
      }
    }, true);
    // 桌宠被渲染/重绘后保持可点击提示
    var style = document.createElement('style');
    style.id = 'wr-pet-agent-css';
    style.textContent = '#pet-body { cursor: pointer; } #wr-agent-fab { display: none !important; }';
    document.head.appendChild(style);
  }
var MEMORY_PAUSED_KEY = 'wisdom_memory_paused_v1';
function hydrateMemoryPausedFromState() {
  try {
    if (localStorage.getItem(MEMORY_PAUSED_KEY) === '1' || localStorage.getItem(MEMORY_PAUSED_KEY) === '0') return;
    var raw = localStorage.getItem('wisdom_platform_web_v1');
    if (!raw) return;
    var st = JSON.parse(raw);
    if (st && typeof st.memoryPaused === 'boolean') {
      localStorage.setItem(MEMORY_PAUSED_KEY, st.memoryPaused ? '1' : '0');
    }
  } catch (_) {}
}
function isMemoryPaused() {
  try {
    var v = localStorage.getItem(MEMORY_PAUSED_KEY);
    if (v === '1') return true;
    if (v === '0') return false;
    var raw = localStorage.getItem('wisdom_platform_web_v1');
    if (!raw) return false;
    var st = JSON.parse(raw);
    return !!(st && st.memoryPaused === true);
  } catch (_) { return false; }
}
var MEMORY_DELETED_KEY = 'wisdom_memory_deleted_v1';
function hydrateMemoryDeletedFromState() {
  try {
    if (localStorage.getItem(MEMORY_DELETED_KEY) === '1' || localStorage.getItem(MEMORY_DELETED_KEY) === '0') return;
    var raw = localStorage.getItem('wisdom_platform_web_v1');
    if (!raw) return;
    var st = JSON.parse(raw);
    if (st && typeof st.memoryDeleted === 'boolean') {
      localStorage.setItem(MEMORY_DELETED_KEY, st.memoryDeleted ? '1' : '0');
    }
  } catch (_) {}
}
function isMemoryDeleted() {
  try {
    var v = localStorage.getItem(MEMORY_DELETED_KEY);
    if (v === '1') return true;
    if (v === '0') return false;
    var raw = localStorage.getItem('wisdom_platform_web_v1');
    if (!raw) return false;
    var st = JSON.parse(raw);
    return !!(st && st.memoryDeleted === true);
  } catch (_) { return false; }
}
function setMemoryDeletedFlag(deleted, silent) {
  try {
    deleted = !!deleted;
    try { localStorage.setItem(MEMORY_DELETED_KEY, deleted ? '1' : '0'); } catch (_) {}
    var st = D.loadState() || {};
    st.memoryDeleted = deleted;
    D.saveState(st);
    if (getToken()) { try { lastCloudPushPromise = pushStateToCloud(); } catch (_) {} }
    return true;
  } catch (_) {
    if (!silent) { try { wrToast('操作失败，请重试'); } catch (_) {} }
    return false;
  }
}
function updateMemoryPauseUi() {
  var paused = isMemoryPaused();
  var status = document.getElementById('wr-memory-pause-status');
  if (status) {
    status.textContent = paused ? '已暂停' : '已开启';
    status.classList.toggle('paused', paused);
  }
  var btn = document.getElementById('wr-memory-pause-btn');
  if (btn) {
    btn.textContent = paused ? '恢复小智记忆' : '暂停小智记忆';
    btn.classList.toggle('paused', paused);
    btn.setAttribute('aria-pressed', paused ? 'true' : 'false');
  }
  var mb = document.getElementById('wr-memory-btn');
  if (mb) {
    mb.title = paused ? '小智的记忆（已暂停）' : '小智的记忆';
    mb.setAttribute('aria-label', paused ? '查看小智记忆（已暂停）' : '查看小智记忆');
    mb.classList.toggle('wr-memory-btn-paused', paused);
  }
}
function setMemoryPaused(paused) {
  try {
    paused = !!paused;
    try { localStorage.setItem(MEMORY_PAUSED_KEY, paused ? '1' : '0'); } catch (_) {}
    var st = D.loadState() || {};
    st.memoryPaused = paused;
    D.saveState(st);
    if (getToken()) { try { lastCloudPushPromise = pushStateToCloud(); } catch (_) {} }
    updateMemoryPauseUi();
    try { wrAudio.click(); } catch (_) {}
    wrToast(!!paused ? '已暂停小智记忆（已有记忆不会被删除）' : '已恢复小智记忆');
    return true;
  } catch (_) { wrToast('操作失败，请重试'); return false; }
}

  function buildAgentUi() {
    if (document.getElementById('wr-agent-fab')) return;

    var fab = document.createElement('button');
    fab.type = 'button';
    fab.id = 'wr-agent-fab';
    fab.className = 'wr-agent-fab';
    fab.setAttribute('aria-label', '打开小智智能体');
    fab.setAttribute('aria-expanded', 'false');
    fab.innerHTML = '<span aria-hidden="true">✨</span><span>智能体</span>';
    document.body.appendChild(fab);

    var panel = document.createElement('section');
    panel.id = 'wr-agent-panel';
    panel.className = 'wr-agent-panel wr-hidden';
    panel.setAttribute('aria-label', '小智智能体');
    panel.innerHTML =
      '<div class="wr-agent-head">' +
        '<div class="wr-agent-avatar" aria-hidden="true">✦</div>' +
        '<div class="wr-agent-head-text">' +
          '<div class="wr-agent-title">小智智能体</div>' +
          '<div class="wr-agent-sub">会记住你的偏好与今天</div>' +
        '</div>' +
        '<button type="button" class="wr-agent-close" id="wr-memory-btn" title="小智的记忆" aria-label="查看小智记忆">🧠</button>' +
        '<button type="button" class="wr-auth-btn" id="wr-auth-btn" title="账号登录">登录</button>' +
        '<button type="button" class="wr-agent-close" id="wr-agent-close" aria-label="收起聊天">×</button>' +
      '</div>' +
      '<div class="wr-agent-messages" id="wr-agent-messages" aria-live="polite">' +
        '<div class="wr-agent-msg assistant">你好，我是小智智能体 ✨ 可以问我今天的安排、模块建议，或者让我帮你制定一个小计划。</div>' +
      '</div>' +
      '<div class="wr-agent-quick" id="wr-agent-quick">' +
        '<button type="button" class="mini-chip-btn" data-wr-quick="今天怎么安排？">今天怎么安排？</button>' +
        '<button type="button" class="mini-chip-btn" data-wr-quick="帮我优化一个自定义模块">优化模块</button>' +
        '<button type="button" class="mini-chip-btn" data-wr-quick="给我一点鼓励">给我鼓励</button>' +
      '</div>' +
      '<form class="wr-agent-form" id="wr-agent-form">' +
        '<textarea class="wr-agent-input" id="wr-agent-input" rows="1" maxlength="1000" placeholder="和小智说点什么…"></textarea>' +
        '<button type="submit" class="glass-btn accent wr-agent-send" id="wr-agent-send">发送</button>' +
      '</form>';
    document.body.appendChild(panel);

    var messagesEl = panel.querySelector('#wr-agent-messages');
    var inputEl = panel.querySelector('#wr-agent-input');
    var sendBtn = panel.querySelector('#wr-agent-send');
    var formEl = panel.querySelector('#wr-agent-form');
    var sending = false;
    var CHAT_KEY = 'wisdom_agent_chat_v1';
    var agentHistory = [];
    try { agentHistory = JSON.parse(localStorage.getItem(CHAT_KEY) || '[]') || []; } catch (_) { agentHistory = []; }
    if (!Array.isArray(agentHistory)) agentHistory = [];

    function saveChatHistory() {
      try { localStorage.setItem(CHAT_KEY, JSON.stringify(agentHistory.slice(-40))); } catch (_) {}
    }
    function addMessage(role, text, persist) {
      var el = document.createElement('div');
      el.className = 'wr-agent-msg ' + role;
      el.textContent = text;
      messagesEl.appendChild(el);
      messagesEl.scrollTop = messagesEl.scrollHeight;
      if (persist !== false && (role === 'user' || role === 'assistant')) {
        agentHistory.push({ role: role, text: text });
        if (agentHistory.length > 40) agentHistory = agentHistory.slice(-40);
        saveChatHistory();
      }
      return el;
    }
    agentHistory.forEach(function (m) {
      if (m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string') {
        addMessage(m.role, m.text, false);
      }
    });
    var historySyncing = false;
    async function syncServerChatHistory() {
      if (!getToken() || historySyncing) return;
      historySyncing = true;
      try {
        var data = await apiFetch('/v1/agent/chat/history?limit=30');
        var rows = Array.isArray(data.messages) ? data.messages : [];
        if (rows.length) {
          var clean = rows
            .filter(function (m) { return m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim(); })
            .map(function (m) { return { role: m.role, text: m.content }; });
          if (clean.length) {
            agentHistory = clean.slice(-40);
            saveChatHistory();
            messagesEl.innerHTML = '<div class="wr-agent-msg assistant">你好，我是小智智能体 ✨ 可以问我今天的安排、模块建议，或者让我帮你制定一个小计划。</div>';
            agentHistory.forEach(function (m) { addMessage(m.role, m.text, false); });
          }
        }
      } catch (_) {}
      historySyncing = false;
    }
    window.__wrSyncServerChatHistory = syncServerChatHistory;
    if (getToken()) setTimeout(syncServerChatHistory, 400);
    function addTyping() {
      var el = document.createElement('div');
      el.className = 'wr-agent-typing';
      el.id = 'wr-agent-typing';
      el.innerHTML = '<span></span><span></span><span></span>';
      messagesEl.appendChild(el);
      messagesEl.scrollTop = messagesEl.scrollHeight;
      return el;
    }

    async function sendMessage(raw) {
      var text = String(raw || '').trim();
      if (!text || sending) return;
      if (!getToken()) {
        addMessage('assistant', '请先点击上方「登录」注册或登录账号，再和小智对话。', false);
        openAuthModal();
        return;
      }
      sending = true;
      sendBtn.disabled = true;
      var historyForModel = agentHistory.slice(-10).map(function (m) {
        return { role: m.role, content: m.text };
      });
      addMessage('user', text);
      inputEl.value = '';
      autoGrow();
      var typing = addTyping();
      try {
        var res = await callApiText(text, historyForModel);
        typing.remove();
        addMessage('assistant', res.content);
        if (res.context) {
          if (res.context.memory_paused) {
            var metaPaused = document.createElement('div');
            metaPaused.className = 'wr-agent-ctx wr-agent-ctx-paused';
            metaPaused.textContent = '🧠 记忆已暂停 · 本次未参考个人记忆与今日数据';
            messagesEl.appendChild(metaPaused);
            messagesEl.scrollTop = messagesEl.scrollHeight;
          } else {
            var ctxParts = [];
            if (res.context.preference_summary) ctxParts.push('偏好记忆');
            if (res.context.today_context) ctxParts.push('今日数据');
            if (res.context.history_used) ctxParts.push('前文 ' + res.context.history_used + ' 条');
            if (ctxParts.length) {
              var meta = document.createElement('div');
              meta.className = 'wr-agent-ctx';
              meta.textContent = '🧠 已参考：' + ctxParts.join(' · ');
              messagesEl.appendChild(meta);
              messagesEl.scrollTop = messagesEl.scrollHeight;
            }
          }
        }
      } catch (err) {
        typing.remove();
        var errMsg = friendlyError(err, '请求失败，请重试');
        if (err && err.status === 401) {
          clearAuth(); updateAuthUi();
        }
        if (err && err.status === 429) {
          wrToast(errMsg);
        } else {
          wrToast(err && err.status === 401 ? '登录已失效，请重新登录' : '请求失败，请重试');
        }
        // 错误提示只展示，不写入聊天历史（避免污染后续上下文）
        var errEl = addMessage('assistant', errMsg, false);
        errEl.classList.add('wr-agent-error');
      } finally {
        sending = false;
        sendBtn.disabled = false;
        inputEl.focus();
      }
    }

    function autoGrow() {
      inputEl.style.height = 'auto';
      inputEl.style.height = Math.min(inputEl.scrollHeight, 92) + 'px';
    }

    fab.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      var isHidden = panel.classList.contains('wr-hidden');
      panel.classList.toggle('wr-hidden', !isHidden);
      fab.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
      if (isHidden) setTimeout(function () { inputEl.focus(); }, 40);
    });

    panel.querySelector('#wr-agent-close').addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      panel.classList.add('wr-hidden');
      fab.setAttribute('aria-expanded', 'false');
    });

    function resetChatUi(keepWelcome) {
      agentHistory = [];
      saveChatHistory();
      messagesEl.innerHTML = '<div class="wr-agent-msg assistant">你好，我是小智智能体 ✨ 可以问我今天的安排、模块建议，或者让我帮你制定一个小计划。</div>';
      if (keepWelcome) messagesEl.scrollTop = 0;
    }
    window.__wrClearChatUi = resetChatUi;

    function openMemoryModal() {
      var old = document.getElementById('wr-memory-mask');
      if (old) old.remove();
      var mask = document.createElement('div');
      mask.id = 'wr-memory-mask';
      mask.className = 'wr-auth-mask';
      mask.innerHTML =
        '<div class="wr-auth-card glass-card" role="dialog" aria-modal="true" aria-label="小智的记忆">' +
          '<div class="wr-auth-head"><div><div class="wr-auth-title">🧠 小智的记忆</div><div class="wr-auth-sub">让 AI 更懂你，同时保持透明可控</div></div><button type="button" class="wr-auth-close" id="wr-memory-close" aria-label="关闭">×</button></div>' +
          '<div class="wr-memory-pause-card" id="wr-memory-pause-card">' +
            '<div class="wr-memory-pause-text">' +
              '<div class="wr-memory-pause-title">小智记忆 <span class="wr-memory-pause-status" id="wr-memory-pause-status">已开启</span></div>' +
              '<div class="wr-memory-pause-desc">暂停后，聊天、模块推荐和职业推荐将不再参考长期记忆、偏好摘要和今日摘要；已有记忆、聊天记录不会被删除。</div>' +
            '</div>' +
            '<button type="button" class="glass-btn wr-memory-pause-btn" id="wr-memory-pause-btn" aria-pressed="false">暂停小智记忆</button>' +
          '</div>' +
          '<div class="wr-memory-content wr-memory-rich" id="wr-memory-content">加载中…</div>' +
          '<div class="wr-hub-actions wr-memory-actions" style="margin-top:12px;">' +
            '<button type="button" class="glass-btn" id="wr-memory-refresh">刷新记忆</button>' +
            '<button type="button" class="glass-btn accent" id="wr-memory-ok">知道了</button>' +
          '</div>' +
          '<div class="wr-memory-danger-row">' +
            '<span class="wr-memory-danger-label">清除数据</span>' +
            '<div class="wr-memory-danger-btns">' +
              '<button type="button" class="glass-btn wr-memory-danger-btn" id="wr-memory-clear-chat" title="只清空最近对话上下文和聊天界面记录，不删除长期记忆、画像或今日记录">清空聊天记录</button>' +
              '<button type="button" class="glass-btn wr-memory-danger-btn" id="wr-memory-delete-long" title="清除长期偏好摘要，不可恢复；不删除聊天记录、画像或今日记录">删除长期记忆</button>' +
            '</div>' +
            '<div class="wr-memory-danger-note">「清空聊天记录」只清除最近对话上下文；「删除长期记忆」会清除全部记忆条目且不会自动重建（之后可由你明确选择是否允许重新生成）；两者都不会删除画像、今日记录或首页模块。</div>' +
          '</div>' +
        '</div>';
      document.body.appendChild(mask);
      updateMemoryPauseUi();
      var pauseBtn = mask.querySelector('#wr-memory-pause-btn');
      if (pauseBtn) pauseBtn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        setMemoryPaused(!isMemoryPaused());
      });
      var contentEl = mask.querySelector('#wr-memory-content');
      var currentMem = null;
      var editingId = '';
      var busy = false;
      var TYPE_ORDER = ['basic', 'behavior', 'preference', 'goal', 'event', 'emotion', 'relationship'];
      var TYPE_LABELS = { basic: '基础', behavior: '行为', preference: '偏好', goal: '目标', event: '事件', emotion: '情绪', relationship: '关系' };
      var SOURCE_LABELS = { profile: '个人画像', feedback: '推荐反馈', state: '本机记录', legacy: '旧版摘要', user: '手动添加', derived: '自动整理' };
      var SENS_LABELS = { health: '健康', relationship: '关系', location: '位置' };
      var CONSENT_ROWS = [
        { key: 'health', label: '健康与身体', desc: '睡眠、运动、健康/身体限制等记录' },
        { key: 'relationship', label: '关系', desc: '家人、伴侣、朋友等关系信息' },
        { key: 'location', label: '位置', desc: '城市等位置信息' },
      ];
      function close() { if (mask.parentNode) mask.remove(); }
      function fmtTime(iso) {
        if (!iso) return '';
        var d = new Date(iso);
        if (isNaN(d.getTime())) return '';
        function p(n) { return n < 10 ? '0' + n : '' + n; }
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
      }
      function handleAuthErr(err, fallback) {
        if (err && err.status === 401) {
          clearAuth(); updateAuthUi();
          wrToast('登录已失效，请重新登录');
          openAuthModal();
        } else {
          wrToast(friendlyError(err, fallback || '操作失败，请重试'));
        }
      }
      mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
      mask.querySelector('#wr-memory-close').addEventListener('click', close);
      mask.querySelector('#wr-memory-ok').addEventListener('click', close);

      function renderClearedMemoryHtml() {
        return '<div class="wr-memory-cleared-card">' +
          '<div class="wr-memory-cleared-title">长期记忆已删除</div>' +
          '<p class="wr-memory-cleared-desc">暂无长期记忆，等待你决定是否重新生成。之后保存画像或提交新反馈不会自动重建；只有你明确点击「允许重新生成」后，才会根据当前画像、反馈与已同步记录重新建立。</p>' +
          '<div class="wr-memory-cleared-actions">' +
            '<button type="button" class="glass-btn accent" id="wr-memory-allow-rebuild">允许重新生成</button>' +
            '<button type="button" class="glass-btn" id="wr-memory-keep-deleted">继续保持删除状态</button>' +
          '</div>' +
        '</div>';
      }
      function renderLegacyHtml(mem) {
        var legacySummary = mem && mem.summary ? String(mem.summary) : '';
        return '<div class="wr-memory-migrate-card">' +
          '<div class="wr-memory-migrate-title">发现旧版长期摘要</div>' +
          '<p class="wr-memory-migrate-desc">旧版摘要仍完整保留，尚未拆分或删除。确认后才会整理为按类别管理的记忆条目，原始旧摘要会作为快照保留；健康、关系、位置类内容默认不启用，可在迁移后单独授权。</p>' +
          '<div class="wr-memory-legacy-box">' + wrEsc(legacySummary || '（旧版摘要为空）') + '</div>' +
          '<div class="wr-memory-cleared-actions">' +
            '<button type="button" class="glass-btn accent" id="wr-memory-migrate-confirm">确认迁移为记忆条目</button>' +
          '</div>' +
        '</div>';
      }
      function renderConsentHtml(mem) {
        var consent = mem && mem.sensitive_consent ? mem.sensitive_consent : {};
        var rows = CONSENT_ROWS.map(function (row) {
          var on = consent[row.key] === true;
          return '<div class="wr-memory-consent-row">' +
            '<div class="wr-memory-consent-info"><span class="wr-memory-consent-label">' + wrEsc(row.label) + '</span><span class="wr-memory-consent-desc">' + wrEsc(row.desc) + '</span></div>' +
            '<button type="button" class="glass-btn wr-memory-consent-btn' + (on ? ' active' : '') + '" data-wr-mem-consent="' + row.key + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + (on ? '已授权 · 点击关闭' : '未授权 · 点击授权') + '</button>' +
          '</div>';
        }).join('');
        return '<div class="wr-memory-consent-card">' +
          '<div class="wr-memory-section-title">敏感记忆授权 <span class="wr-memory-section-hint">默认全部关闭</span></div>' +
          '<div class="wr-memory-consent-note">未授权时不会收集或参考对应类别的内容；关闭授权会移除已收集的该类条目。</div>' +
          rows +
        '</div>';
      }
      function renderItemHtml(it) {
        var dismissed = it.status === 'dismissed';
        var editing = editingId === it.id;
        var sensKey = it.sensitivity && it.sensitivity !== 'normal' ? it.sensitivity : '';
        var meta = '来源：' + (SOURCE_LABELS[it.source] || it.source || '其他');
        var t = fmtTime(it.updated_at || it.created_at);
        if (t) meta += ' · 更新于 ' + t;
        var body;
        if (editing) {
          body = '<div class="wr-memory-edit-row">' +
            '<input type="text" class="wr-auth-input wr-memory-edit-input" data-wr-mem-edit-input="' + wrEsc(it.id) + '" maxlength="200" value="' + wrEsc(it.content) + '" aria-label="编辑记忆内容">' +
            '<button type="button" class="glass-btn accent wr-memory-mini-btn" data-wr-mem-action="save" data-wr-mem-id="' + wrEsc(it.id) + '">保存</button>' +
            '<button type="button" class="glass-btn wr-memory-mini-btn" data-wr-mem-action="cancel" data-wr-mem-id="' + wrEsc(it.id) + '">取消</button>' +
          '</div>';
        } else {
          body = '<div class="wr-memory-item-content">' + wrEsc(it.content) + '</div>' +
            '<div class="wr-memory-item-actions">' +
              '<button type="button" class="wr-memory-link-btn" data-wr-mem-action="edit" data-wr-mem-id="' + wrEsc(it.id) + '">编辑</button>' +
              '<button type="button" class="wr-memory-link-btn" data-wr-mem-action="' + (dismissed ? 'restore' : 'dismiss') + '" data-wr-mem-id="' + wrEsc(it.id) + '">' + (dismissed ? '恢复采纳' : '暂不采纳') + '</button>' +
              '<button type="button" class="wr-memory-link-btn danger" data-wr-mem-action="delete" data-wr-mem-id="' + wrEsc(it.id) + '">删除</button>' +
            '</div>';
        }
        return '<div class="wr-memory-item-row' + (dismissed ? ' wr-memory-item-dismissed' : '') + '" data-wr-mem-row="' + wrEsc(it.id) + '">' +
          '<div class="wr-memory-item-head">' +
            '<span class="wr-memory-badge wr-memory-badge-' + wrEsc(it.type) + '">' + wrEsc(TYPE_LABELS[it.type] || it.type || '其他') + '</span>' +
            (sensKey ? '<span class="wr-memory-sens-tag">' + wrEsc(SENS_LABELS[sensKey] || sensKey) + ' · 已授权</span>' : '') +
            (dismissed ? '<span class="wr-memory-dismissed-tag">已暂不采纳</span>' : '') +
            (it.user_edited ? '<span class="wr-memory-edited-tag">已编辑</span>' : '') +
          '</div>' +
          '<div class="wr-memory-item-meta">' + wrEsc(meta) + '</div>' +
          body +
        '</div>';
      }
      function renderLibraryHtml(mem) {
        var items = Array.isArray(mem.items) ? mem.items.slice() : [];
        var html = '<p class="wr-memory-lead">下面每条记忆都来自你的画像、推荐反馈或近 7 天真实记录，可以逐条编辑、暂不采纳或删除；删除的条目不会自动重新生成。当前生效的记忆会注入小智回答与模块推荐。</p>';
        html += renderConsentHtml(mem);
        if (!items.length) {
          html += '<div class="wr-memory-empty">暂无长期记忆条目。填写画像、采纳或忽略推荐、同步今日记录后，小智会自动整理出可管理的记忆条目。</div>';
          return html;
        }
        var groups = {};
        items.forEach(function (it) {
          var tp = TYPE_LABELS[it.type] ? it.type : 'basic';
          if (!groups[tp]) groups[tp] = [];
          groups[tp].push(it);
        });
        var order = TYPE_ORDER.filter(function (tp) { return groups[tp] && groups[tp].length; });
        html += order.map(function (tp) {
          var list = groups[tp];
          var activeCount = list.filter(function (x) { return x.status !== 'dismissed'; }).length;
          return '<div class="wr-memory-group" data-wr-mem-group="' + tp + '">' +
            '<div class="wr-memory-section-title">' + wrEsc(TYPE_LABELS[tp]) + ' <span class="wr-memory-section-hint">' + activeCount + ' 条生效 / 共 ' + list.length + ' 条</span></div>' +
            list.map(renderItemHtml).join('') +
          '</div>';
        }).join('');
        return html;
      }
      function render() {
        if (!currentMem) { contentEl.textContent = '暂无记忆数据。'; return; }
        if (currentMem.cleared === true) { contentEl.innerHTML = renderClearedMemoryHtml(); return; }
        if (currentMem.migration_required === true) { contentEl.innerHTML = renderLegacyHtml(currentMem); return; }
        if (currentMem.version === 2) { contentEl.innerHTML = renderLibraryHtml(currentMem); }
        else { contentEl.innerHTML = '<div class="wr-memory-empty">旧版长期摘要尚未迁移。请刷新后确认迁移。</div>'; }
        if (editingId) {
          var inp = contentEl.querySelector('[data-wr-mem-edit-input]');
          if (inp) { inp.focus(); try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (_) {} }
        }
      }
      function replaceMem(newMem) {
        if (!newMem || typeof newMem !== 'object') return;
        currentMem = newMem;
        editingId = '';
        render();
      }
      function findItem(id) {
        var items = currentMem && Array.isArray(currentMem.items) ? currentMem.items : [];
        return items.find(function (x) { return x && x.id === id; }) || null;
      }
      function userMsgOf(err) {
        return (err && err.data && err.data.error && err.data.error.message) || '';
      }
      async function patchItem(id, patch, okMsg) {
        if (busy) return;
        busy = true;
        try {
          var data = await apiFetch('/v1/me/memory/items/' + encodeURIComponent(id), { method: 'PATCH', body: patch });
          replaceMem(data && data.memory);
          wrToast(okMsg || '已保存');
        } catch (err) {
          if (err && err.status === 401) handleAuthErr(err);
          else wrToast(userMsgOf(err) || friendlyError(err, '保存失败，请重试'));
        } finally { busy = false; }
      }
      async function saveEdit(id) {
        var inp = contentEl.querySelector('[data-wr-mem-edit-input]');
        var val = inp ? String(inp.value || '').replace(/\s+/g, ' ').trim() : '';
        if (!val) { wrToast('记忆内容不能为空'); if (inp) inp.focus(); return; }
        if (val.length > 200) { wrToast('记忆内容不超过 200 字'); return; }
        await patchItem(id, { content: val }, '已保存修改');
      }
      async function deleteItem(id) {
        if (busy) return;
        var it = findItem(id);
        if (!window.confirm('确定删除这条记忆吗？\n\n' + (it ? '「' + it.content + '」\n\n' : '') + '删除后小智不会再参考它，也不会自动根据画像/反馈重新生成这条记忆。')) return;
        busy = true;
        try {
          var data = await apiFetch('/v1/me/memory/items/' + encodeURIComponent(id), { method: 'DELETE' });
          replaceMem(data && data.memory);
          wrToast('记忆已删除，不会自动重新生成');
        } catch (err) {
          if (err && err.status === 401) handleAuthErr(err);
          else wrToast(userMsgOf(err) || '删除失败，请重试');
        } finally { busy = false; }
      }
      async function toggleConsent(key) {
        if (busy) return;
        var consent = currentMem && currentMem.sensitive_consent ? currentMem.sensitive_consent : {};
        var next = consent[key] !== true;
        busy = true;
        try {
          var body = {};
          body[key] = next;
          var data = await apiFetch('/v1/me/memory/consent', { method: 'POST', body: body });
          replaceMem(data && data.memory);
          wrToast(next ? '已授权' + (SENS_LABELS[key] || '该类') + '记忆，可随时关闭' : '已关闭' + (SENS_LABELS[key] || '该类') + '记忆授权，并移除该类已收集条目');
        } catch (err) {
          if (err && err.status === 401) handleAuthErr(err);
          else wrToast(userMsgOf(err) || '设置失败，请重试');
        } finally { busy = false; }
      }
      async function migrateLegacy() {
        if (busy) return;
        if (!window.confirm('确认把旧版长期摘要迁移为记忆条目吗？\n\n旧版摘要原文会作为快照保留，不会删除；迁移后会按类别整理，健康、关系、位置类内容默认不启用，可在迁移后单独授权。')) return;
        busy = true;
        try {
          var data = await apiFetch('/v1/me/memory/migrate', { method: 'POST', body: { confirm: true } });
          replaceMem(data && data.memory);
          wrToast(data && data.migrated ? '旧版摘要已迁移为记忆条目，原文快照已保留' : '无需迁移');
        } catch (err) {
          if (err && err.status === 401) handleAuthErr(err);
          else wrToast(userMsgOf(err) || '迁移失败，请重试');
        } finally { busy = false; }
      }
      async function load() {
        editingId = '';
        contentEl.textContent = '加载中…';
        if (!getToken()) {
          contentEl.innerHTML = '<div class="wr-memory-empty">当前未登录。登录后，小智会记住你的画像与偏好，并在每次回答时参考（保存在你的账号下，可随时逐条编辑或删除）。</div>';
          return;
        }
        try {
          var data = await apiFetch('/v1/me/memory');
          var mem = data && data.memory ? data.memory : null;
          var cleared = !!(mem && mem.cleared === true);
          if (cleared !== isMemoryDeleted()) setMemoryDeletedFlag(cleared, true);
          currentMem = mem;
          render();
        } catch (_) {
          contentEl.textContent = '读取记忆失败，请稍后重试。';
        }
      }
      mask.querySelector('#wr-memory-refresh').addEventListener('click', load);
      mask.querySelector('#wr-memory-clear-chat').addEventListener('click', async function () {
        if (!window.confirm('确定清空聊天记录吗？\n\n仅清除：最近对话上下文和聊天界面记录。\n不会删除：小智长期记忆、用户画像、今日记录和首页模块数据。')) return;
        if (getToken()) {
          try { await apiFetch('/v1/agent/chat/history', { method: 'DELETE' }); } catch (_) {}
        }
        resetChatUi();
        wrToast('聊天记录已清空（长期记忆与画像保留）');
        load();
      });
      var deleteLongBtn = mask.querySelector('#wr-memory-delete-long');
      if (deleteLongBtn) deleteLongBtn.addEventListener('click', async function () {
        if (!window.confirm('确定删除小智的长期记忆吗？\n\n删除范围：全部长期记忆条目及摘要，删除后原有记忆不可恢复。\n\n删除后不会自动重建；只有你主动点击「允许重新生成」时，才会根据当前画像、反馈和记录重新建立。\n\n不会删除：聊天记录、用户画像、今日记录、首页模块和其他状态数据。')) return;
        if (!getToken()) { openAuthModal(); return; }
        try {
          await apiFetch('/v1/me/memory', { method: 'DELETE' });
          setMemoryDeletedFlag(true, true);
          wrToast('长期记忆已删除');
          await load();
        } catch (err) {
          if (err && err.status === 401) {
            clearAuth(); updateAuthUi();
            wrToast('登录已失效，请重新登录');
            openAuthModal();
          } else {
            wrToast('删除失败，请重试');
          }
        }
      });
      contentEl.addEventListener('click', async function (e) {
        var t = e.target;
        if (!t || !t.closest) return;
        var consentBtn = t.closest('[data-wr-mem-consent]');
        if (consentBtn) {
          e.preventDefault(); e.stopPropagation();
          await toggleConsent(consentBtn.getAttribute('data-wr-mem-consent') || '');
          return;
        }
        if (t.closest('#wr-memory-migrate-confirm')) {
          e.preventDefault(); e.stopPropagation();
          await migrateLegacy();
          return;
        }
        var actBtn = t.closest('[data-wr-mem-action]');
        if (!actBtn) return;
        e.preventDefault(); e.stopPropagation();
        var act = actBtn.getAttribute('data-wr-mem-action');
        var id = actBtn.getAttribute('data-wr-mem-id') || '';
        if (!id) return;
        if (act === 'edit') {
          if (busy) return;
          editingId = id;
          render();
        } else if (act === 'cancel') {
          editingId = '';
          render();
        } else if (act === 'save') {
          await saveEdit(id);
        } else if (act === 'dismiss') {
          await patchItem(id, { status: 'dismissed' }, '已暂不采纳，小智不会参考这条（可随时恢复）');
        } else if (act === 'restore') {
          await patchItem(id, { status: 'active' }, '已恢复采纳这条记忆');
        } else if (act === 'delete') {
          await deleteItem(id);
        }
      });
      contentEl.addEventListener('keydown', function (e) {
        var t = e.target;
        if (!t || !t.getAttribute || !t.getAttribute('data-wr-mem-edit-input')) return;
        var id = t.getAttribute('data-wr-mem-edit-input') || '';
        if (e.key === 'Enter') {
          e.preventDefault(); e.stopPropagation();
          if (id) saveEdit(id);
        } else if (e.key === 'Escape') {
          e.preventDefault(); e.stopPropagation();
          editingId = '';
          render();
        }
      });
      mask.addEventListener('click', async function (e) {
        var t = e.target;
        if (!t || !t.closest) return;
        var allowBtn = t.closest('#wr-memory-allow-rebuild');
        if (allowBtn) {
          e.preventDefault(); e.stopPropagation();
          if (!getToken()) { openAuthModal(); return; }
          allowBtn.disabled = true;
          try {
            await apiFetch('/v1/me/memory/rebuild', { method: 'POST' });
            setMemoryDeletedFlag(false, true);
            wrToast('长期记忆已重新生成');
            await load();
          } catch (err) {
            allowBtn.disabled = false;
            if (err && err.status === 401) {
              clearAuth(); updateAuthUi();
              wrToast('登录已失效，请重新登录');
              openAuthModal();
            } else {
              wrToast('重新生成失败，请重试');
            }
          }
          return;
        }
        var keepBtn = t.closest('#wr-memory-keep-deleted');
        if (keepBtn) {
          e.preventDefault(); e.stopPropagation();
          setMemoryDeletedFlag(true, true);
          wrToast('已继续保持删除状态，小智不会自动重建长期记忆');
        }
      });
      load();
    }
    panel.querySelector('#wr-memory-btn').addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      openMemoryModal();
    });

    panel.querySelector('#wr-auth-btn').addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (getToken()) {
        clearAuth();
        updateAuthUi();
        wrToast('已退出登录');
      } else {
        openAuthModal();
      }
    });
    updateAuthUi();

    panel.querySelector('#wr-agent-quick').addEventListener('click', function (e) {
      var chip = e.target.closest('[data-wr-quick]');
      if (!chip) return;
      e.preventDefault();
      e.stopPropagation();
      sendMessage(chip.dataset.wrQuick || '');
    });

    formEl.addEventListener('submit', function (e) {
      e.preventDefault();
      sendMessage(inputEl.value);
    });

    inputEl.addEventListener('input', autoGrow);
    inputEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage(inputEl.value);
      }
    });
  }

  /* ======================================================================
     二、自定义模块：✨ 生成推荐
     ====================================================================== */
  var recState = {}; // cmid -> { loading, error, items, rev }
  var lastCustomId = '';
  var syncScheduled = false;

  function getStateSafe() {
    try {
      var st = D.loadState();
      try { mergeLedgerIntoState(st); } catch (_) {}
      return st;
    } catch (_) { return null; }
  }

  function findCustomModule(cmid) {
    var st = getStateSafe();
    if (!st || !Array.isArray(st.customModules)) return null;
    return st.customModules.find(function (c) { return c && c.id === cmid; }) || null;
  }

  function getModalBody() {
    return document.getElementById('modal-body');
  }

  function getActiveCustomId() {
    var backdrop = document.getElementById('modal-backdrop');
    if (!backdrop || backdrop.classList.contains('hidden')) return '';
    var body = getModalBody();
    if (!body) return '';
    var goal = body.querySelector('#custom-goal-input');
    if (!goal) return '';
    var el = body.querySelector('[data-cmid]');
    if (el && el.dataset && el.dataset.cmid) return el.dataset.cmid;
    return lastCustomId;
  }

  function collectExistingItems(cm) {
    var out = [];
    function add(x) {
      x = String(x == null ? '' : x).trim();
      if (x && out.indexOf(x) < 0 && out.length < 20) out.push(x);
    }
    var plan = (cm && cm.plan) || {};
    (Array.isArray(plan.tasks) ? plan.tasks : []).forEach(function (t) {
      if (t && t.title) add(t.title + (t.amountOrDuration ? '（' + t.amountOrDuration + '）' : ''));
    });
    (Array.isArray(plan.dailyTips) ? plan.dailyTips : []).forEach(function (t) {
      if (t && t.title) add(t.title);
    });
    return out;
  }

  function buildRecPrompt(cm, existing, demand) {
    var existingText = existing.length ? existing.join('；') : '（暂无）';
    var demandText = demand || '（未填写，结合模块名称给出合适的可执行条目）';
    return '你是个人智慧平台里的智能体小智，请根据下面的自定义模块信息，推荐最多 5 条新的可执行条目。\n' +
      '模块名称：' + String(cm.name || '') + '\n' +
      '模块内已有条目：' + existingText + '\n' +
      '用户输入框里的需求：' + demandText + '\n\n' +
      '只返回严格 JSON，不要 Markdown 代码块标记，不要任何解释或多余文字。JSON 格式必须为：\n' +
      '{"items":[{"title":"","reason":"","tag":"","priority":1}]}\n' +
      '要求：\n' +
      '1. items 最多 5 条，至少 1 条；\n' +
      '2. title 简短、具体、可直接执行，不要和已有条目重复；\n' +
      '3. reason 说明为什么适合该模块和用户需求；\n' +
      '4. tag 是 2~4 个字的分类标签；\n' +
      '5. priority 为 1~5 的数字，1 表示最优先。';
  }

  function parseRecommendedJson(content) {
    var raw = String(content == null ? '' : content).trim();
    raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();
    var obj;
    try {
      obj = JSON.parse(raw);
    } catch (e1) {
      var m = raw.match(/\{[\s\S]*\}/);
      if (!m) throw e1;
      obj = JSON.parse(m[0]);
    }
    if (!obj || !Array.isArray(obj.items)) throw new Error('返回缺少 items');
    var items = obj.items.slice(0, 5).filter(function (it) {
      return it && typeof it.title === 'string' && it.title.trim();
    }).map(function (it) {
      var p = Number(it.priority);
      return {
        title: String(it.title).trim(),
        reason: String(it.reason == null ? '' : it.reason).trim(),
        tag: String(it.tag == null ? '' : it.tag).trim(),
        priority: Number.isFinite(p) ? p : 1
      };
    });
    if (!items.length) throw new Error('返回 items 为空');
    return items;
  }

  function ensureRecSection(cmid) {
    var body = getModalBody();
    if (!body) return null;
    var section = body.querySelector('.wr-rec-section');
    if (section && section.dataset.wrFor !== cmid) {
      section.remove();
      section = null;
    }
    if (!section) {
      section = document.createElement('div');
      section.className = 'detail-section wr-rec-section';
      section.id = 'wr-rec-section';
      section.dataset.wrFor = cmid;
      var demand = body.querySelector('.demand-card');
      if (demand && demand.parentNode === body) body.insertBefore(section, demand.nextSibling);
      else body.insertBefore(section, body.firstChild);
    }
    return section;
  }

  function renderRecSection(cmid) {
    var section = ensureRecSection(cmid);
    if (!section) return;
    var rs = recState[cmid];
    if (!rs) {
      section.innerHTML = '';
      section.style.display = 'none';
      return;
    }
    section.style.display = '';
    section.dataset.wrRev = String(rs.rev || 0);
    var canRefresh = !rs.loading && Array.isArray(rs.items) && rs.items.length > 0;
    var head = '<div class="wr-rec-head"><h4>✨ 智能推荐</h4><div class="wr-rec-head-right"><span class="wr-rec-sub">根据模块与需求生成，最多 5 条</span>' +
      (canRefresh ? '<button type="button" class="mini-chip-btn wr-rec-refresh" id="wr-rec-refresh-btn">重新生成</button>' : '') +
      '</div></div>';
    if (rs.loading) {
      section.innerHTML = head +
        '<div class="wr-rec-loading"><span class="wr-rec-spinner" aria-hidden="true"></span><span>小智正在思考推荐…</span></div>' +
        '<div class="wr-rec-skeleton" aria-hidden="true"><div class="wr-rec-skel"></div><div class="wr-rec-skel"></div></div>';
      return;
    }
    if (rs.error) {
      section.innerHTML = head + '<div class="wr-rec-error">' + wrEsc(rs.error) + '</div><button type="button" class="glass-btn accent wr-rec-retry" id="wr-rec-retry-btn">重试</button>';
      var retryBtn = section.querySelector('#wr-rec-retry-btn');
      if (retryBtn) retryBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); runRecommendation(cmid); });
      return;
    }
    var listHtml = (rs.items || []).map(function (it, idx) {
      return '<div class="wr-rec-card" data-wr-rec-index="' + idx + '">' +
        '<div class="wr-rec-main">' +
          '<div class="wr-rec-title-row">' +
            '<span class="wr-rec-title">' + wrEsc(it.title) + '</span>' +
            (it.tag ? '<span class="soft-tag">' + wrEsc(it.tag) + '</span>' : '') +
          '</div>' +
          '<div class="wr-rec-reason">' + wrEsc(it.reason || '') + '</div>' +
        '</div>' +
        '<div class="wr-rec-actions">' +
          '<button type="button" class="glass-btn accent wr-rec-adopt" data-wr-rec-action="adopt" data-wr-rec-index="' + idx + '">采纳</button>' +
          '<button type="button" class="mini-chip-btn wr-rec-ignore" data-wr-rec-action="ignore" data-wr-rec-index="' + idx + '">忽略</button>' +
        '</div>' +
      '</div>';
    }).join('');
    var refineRow = '<div class="wr-rec-refine-row">' +
      '<span class="wr-rec-sub">不满意？调整方向：</span>' +
      '<button type="button" class="mini-chip-btn wr-rec-refine" data-wr-rec-refine="更简单一点，步骤更少、更容易开始">更简单</button>' +
      '<button type="button" class="mini-chip-btn wr-rec-refine" data-wr-rec-refine="换一批，不要和上一轮重复">换一批</button>' +
      '<button type="button" class="mini-chip-btn wr-rec-refine" data-wr-rec-refine="更具体一点，请包含具体动作、时长或频率">更具体</button>' +
      '<button type="button" class="mini-chip-btn wr-rec-refine" data-wr-rec-refine="更贴合我的工作和实际情况">更贴合我</button>' +
      '</div>';
    section.innerHTML = head + refineRow + '<div class="wr-rec-list">' + listHtml + '</div>';
    var refreshBtn = section.querySelector('#wr-rec-refresh-btn');
    if (refreshBtn) refreshBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); runRecommendation(cmid); });
    section.querySelectorAll('[data-wr-rec-refine]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        runRecommendation(cmid, { refine: b.dataset.wrRecRefine || '' });
      });
    });

    section.querySelectorAll('[data-wr-rec-action]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var idx = Number(btn.dataset.wrRecIndex);
        var cur = recState[cmid];
        if (!cur || !Array.isArray(cur.items) || !cur.items[idx]) return;
        if (btn.dataset.wrRecAction === 'adopt') {
          adoptRecommendation(cmid, cur.items[idx]);
        } else {
          // 忽略：直接从列表移除，并记录反馈
          var ignoredItem = cur.items[idx];
          var cmForFb = findCustomModule(cmid);
          postFeedback(cmid, cmForFb ? cmForFb.name : '', ignoredItem, 'ignore');
          cur.items.splice(idx, 1);
          cur.rev = (cur.rev || 0) + 1;
          var cardEl = btn.closest('.wr-rec-card');
          if (cardEl) cardEl.remove();
          if (!cur.items.length) {
            section.querySelector('.wr-rec-list').innerHTML = '<div class="wr-rec-sub" style="padding:4px 0;">已忽略全部推荐，可随时重新生成。</div>';
          } else {
            // 重新编号按钮索引，避免后续删除错位
            section.querySelectorAll('.wr-rec-card').forEach(function (c, i) {
              c.dataset.wrRecIndex = String(i);
              c.querySelectorAll('[data-wr-rec-index]').forEach(function (b) {
                b.dataset.wrRecIndex = String(i);
              });
            });
          }
        }
      });
    });
  }

  async function adoptRecommendation(cmid, item) {
    try {
      var st = getStateSafe();
      if (!st || !Array.isArray(st.customModules)) throw new Error('state unavailable');
      var cm = st.customModules.find(function (c) { return c && c.id === cmid; });
      if (!cm) throw new Error('module not found');
      if (!cm.plan || typeof cm.plan !== 'object') cm.plan = {};
      if (!Array.isArray(cm.plan.tasks)) cm.plan.tasks = [];
      if (!Array.isArray(cm.plan.dailyTips)) cm.plan.dailyTips = [];
      var title = String(item.title || '').trim();
      if (!title) throw new Error('empty title');
      var exists = cm.plan.tasks.some(function (t) { return t && String(t.title || '').trim() === title; });
      if (!exists) {
        cm.plan.tasks.push({
          title: title,
          desc: String(item.reason || ''),
          amountOrDuration: String(item.tag || ''),
          tips: String(item.reason || ''),
          alternatives: []
        });
      }
      var existsTip = cm.plan.dailyTips.some(function (t) { return t && String(t.title || '').trim() === title; });
      if (!existsTip) {
        cm.plan.dailyTips.push({
          title: title,
          durationOrAmount: String(item.tag || ''),
          keyPoint: String(item.reason || '')
        });
      }
      cm.plan.planVersion = 2;
      if (!Array.isArray(cm.plan.reasons)) cm.plan.reasons = [];
      if (item.reason && cm.plan.reasons.indexOf(item.reason) < 0 && cm.plan.reasons.length < 4) {
        cm.plan.reasons.push(item.reason);
      }
      var ledger = loadLedger();
      if (!Array.isArray(ledger[cmid])) ledger[cmid] = [];
      if (!ledger[cmid].some(function (x) { return String(x && x.title || '').trim() === title; })) {
        ledger[cmid].push({ title: title, reason: String(item.reason || ''), tag: String(item.tag || '') });
      }
      saveLedger(ledger);
      D.saveState(st);
      postFeedback(cmid, cm.name || '', item, 'adopt');
      await pushStateToCloud();
      wrToast(exists ? '该条目已在模块中' : '已采纳，正在更新模块…');
      if (!exists) {
        // 同步原站内存中的 state：重载后即为正式条目
        reloadAfterSync(250);
      }
    } catch (_) {
      wrToast('采纳失败，请重试');
    }
  }

  async function runRecommendation(cmid, options) {
    var opts = options || {};
    if (!cmid) { wrToast('推荐生成失败，请重试'); return; }
    if (recState[cmid] && recState[cmid].loading) return;
    var cm = findCustomModule(cmid);
    if (!cm) { wrToast('推荐生成失败，请重试'); return; }
    if (!getToken()) {
      pendingRec = cmid;
      wrToast('请先登录账号');
      openAuthModal();
      return;
    }

    var body = getModalBody();
    var input = body ? body.querySelector('#custom-goal-input') : null;
    var demand = input ? String(input.value || '').trim() : '';
    var refine = String(opts.refine || '').trim();
    var previousItems = [];
    if (recState[cmid] && Array.isArray(recState[cmid].items)) {
      previousItems = recState[cmid].items.map(function (it) { return it && it.title; }).filter(Boolean);
    }

    recState[cmid] = { loading: true, error: false, items: [], rev: (recState[cmid] && recState[cmid].rev || 0) + 1 };
    renderRecSection(cmid);

    try {
      var existing = collectExistingItems(cm);
      var reqBody = {
        moduleId: cmid,
        moduleName: cm.name || '',
        existingItems: existing,
        demand: demand,
        profile: buildClientProfile(),
        memoryPaused: isMemoryPaused()
      };
      if (refine) reqBody.refine = refine;
      if (previousItems.length) reqBody.previousItems = previousItems;
      var data = await apiFetch('/v1/modules/recommendations', {
        method: 'POST',
        body: reqBody
      });
      var items = parseRecommendedJson(JSON.stringify({ items: data.items || [] }));
      recState[cmid] = { loading: false, error: false, items: items, rev: (recState[cmid] && recState[cmid].rev || 0) + 1 };
      renderRecSection(cmid);
      if (refine) wrToast('已按你的要求调整推荐');
    } catch (err) {
      var recErrMsg = friendlyError(err, '推荐生成失败，请重试');
      if (err && err.status === 401) {
        clearAuth(); updateAuthUi();
        pendingRec = cmid;
        wrToast('登录已失效，请重新登录');
        openAuthModal();
      } else {
        wrToast(err && err.status === 429 ? recErrMsg : '推荐生成失败，请重试');
      }
      recState[cmid] = { loading: false, error: recErrMsg, items: [], rev: (recState[cmid] && recState[cmid].rev || 0) + 1 };
      renderRecSection(cmid);
    }
  }

  function onCardRecClick(e) {
    e.preventDefault();
    e.stopPropagation();
    var btn = e.currentTarget;
    var cmid = btn.dataset.wrRecCmid;
    if (!cmid) return;
    lastCustomId = cmid;
    var backdrop = document.getElementById('modal-backdrop');
    var isOpen = backdrop && !backdrop.classList.contains('hidden');
    if (!(isOpen && getActiveCustomId() === cmid)) {
      var trigger = btn.closest('[data-open-modal^="custom:"]');
      if (trigger) trigger.click();
    }
    setTimeout(function () {
      syncAdditions();
      runRecommendation(cmid);
    }, 70);
  }

  function injectCustomButtons() {
    var nodes = document.querySelectorAll('#main-stage [data-open-modal^="custom:"]');
    nodes.forEach(function (el) {
      var modalId = el.dataset.openModal || '';
      var cmid = modalId.slice(7);
      if (!cmid) return;
      var host = null, ref = null;
      if (el.classList.contains('module-card')) {
        host = el.querySelector('.card-header');
        if (!host) return;
        ref = host.querySelector('[data-toggle-custom]');
      } else if (el.classList.contains('setting-row')) {
        host = el;
        ref = host.querySelector('[data-toggle-custom]');
      } else {
        return;
      }
      var btn = host.querySelector('.wr-rec-trigger[data-wr-rec-btn="card"]');
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'glass-btn wr-rec-trigger';
        btn.dataset.wrRecBtn = 'card';
        btn.textContent = '✨ 生成推荐';
        btn.addEventListener('click', onCardRecClick);
        if (ref && ref.parentNode === host) host.insertBefore(btn, ref);
        else host.appendChild(btn);
      }
      btn.dataset.wrRecCmid = cmid;
    });
  }

  function syncModalUi() {
    var backdrop = document.getElementById('modal-backdrop');
    var body = getModalBody();
    var closeBtn = document.getElementById('modal-close-btn');
    var cmid = getActiveCustomId();
    var modalBtn = document.getElementById('wr-modal-rec-btn');

    if (!cmid) {
      if (modalBtn) modalBtn.remove();
      if (body && !body.querySelector('#custom-goal-input')) {
        var stale = body.querySelector('.wr-rec-section');
        if (stale && !cmid) stale.remove();
      }
      return;
    }

    if (!modalBtn && closeBtn && closeBtn.parentNode) {
      modalBtn = document.createElement('button');
      modalBtn.type = 'button';
      modalBtn.id = 'wr-modal-rec-btn';
      modalBtn.className = 'glass-btn accent wr-rec-trigger wr-rec-modal-btn';
      modalBtn.textContent = '✨ 生成推荐';
      modalBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var id = getActiveCustomId();
        if (id) runRecommendation(id);
      });
      closeBtn.parentNode.insertBefore(modalBtn, closeBtn);
    }
    if (modalBtn) modalBtn.dataset.wrRecCmid = cmid;

    if (recState[cmid]) {
      var sec = ensureRecSection(cmid);
      if (sec && sec.dataset.wrRev !== String(recState[cmid].rev || 0)) renderRecSection(cmid);
    } else {
      if (body) {
        var oldSec = body.querySelector('.wr-rec-section');
        if (oldSec) oldSec.remove();
      }
    }
    try { renderOccVizInModal(cmid); } catch (_) {}
  }

  /* ======================================================================
     职业工作模块：工作台账数据表 / 近7天趋势可视化 / 旧版模块迁移
     ====================================================================== */
  var OCC_TABLES_KEY = 'wisdom_occ_tables_v1';
  function readOccTables() {
    try {
      var o = JSON.parse(localStorage.getItem(OCC_TABLES_KEY) || '{}');
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (_) { return {}; }
  }
  function writeOccTablesLocal(t) {
    try { localStorage.setItem(OCC_TABLES_KEY, JSON.stringify(t || {})); } catch (_) {}
  }
  function hydrateOccTablesFromState() {
    try {
      var st = D.loadState() || {};
      var stateTables = st.occTables && typeof st.occTables === 'object' && !Array.isArray(st.occTables) ? st.occTables : null;
      if (!stateTables) return;
      var local = readOccTables();
      var changed = false;
      Object.keys(stateTables).forEach(function (k) {
        if (!local[k] && Array.isArray(stateTables[k])) { local[k] = stateTables[k]; changed = true; }
      });
      if (changed) writeOccTablesLocal(local);
    } catch (_) {}
  }
  function getOccTableRows(cm) {
    if (!cm || !cm.id) return [];
    var t = readOccTables();
    return Array.isArray(t[cm.id]) ? t[cm.id] : [];
  }
  function saveOccTableRows(cm, rows) {
    if (!cm || !cm.id) return;
    var t = readOccTables();
    t[cm.id] = Array.isArray(rows) ? rows : [];
    writeOccTablesLocal(t);
    try {
      var st = D.loadState() || {};
      st.occTables = t;
      D.saveState(st);
    } catch (_) {}
  }
  function occDateKey(d) {
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function occDailySeries(cm) {
    var plan = (cm && cm.plan) || {};
    var total = Array.isArray(plan.tasks) ? plan.tasks.length : 0;
    var now = new Date();
    var labels = ['日', '一', '二', '三', '四', '五', '六'];
    var days = [];
    var weekDone = 0;
    var todayDone = 0, todayTotal = total || 1;
    for (var i = 6; i >= 0; i--) {
      var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      var key = occDateKey(d);
      var map = (cm && cm.taskDone && cm.taskDone[key]) || {};
      var done = Object.keys(map).filter(function (k) { return !!map[k]; }).length;
      var checked = !!(cm && cm.checkIns && cm.checkIns[key]);
      var hasRec = !!(cm && cm.records && cm.records[key]);
      var val = done;
      if (!val && checked) val = total || 1;
      if (!val && hasRec) val = 1;
      days.push({ key: key, label: labels[d.getDay()], value: val, isToday: i === 0 });
      weekDone += val;
      if (i === 0) todayDone = val;
    }
    return { days: days, weekDone: weekDone, todayDone: Math.min(todayDone, total || todayDone), todayTotal: todayTotal };
  }
  function occBarsSvg(series, color, compact) {
    var ds = (series && series.days) || [];
    var max = 1;
    ds.forEach(function (x) { if (x.value > max) max = x.value; });
    var W = 224, H = compact ? 46 : 64;
    var baseY = compact ? 32 : 44;
    var barMax = compact ? 26 : 32;
    var step = W / 7;
    var parts = [];
    for (var i = 0; i < 7; i++) {
      var x = i * step + step / 2;
      var v = ds[i] ? ds[i].value : 0;
      var h = v > 0 ? Math.max(4, Math.round(v / max * barMax)) : 2;
      var y = baseY - h;
      var bw = 16;
      parts.push('<rect x="' + (x - bw / 2).toFixed(1) + '" y="' + (baseY - barMax) + '" width="' + bw + '" height="' + barMax + '" rx="5" fill="currentColor" opacity="0.10"/>');
      if (v > 0) parts.push('<rect x="' + (x - bw / 2).toFixed(1) + '" y="' + y + '" width="' + bw + '" height="' + h + '" rx="5" fill="' + wrEsc(color) + '"/>');
      if (!compact) parts.push('<text x="' + x.toFixed(1) + '" y="59" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.65">' + wrEsc(ds[i] ? ds[i].label : '') + '</text>');
    }
    return '<svg class="wr-occ-bars' + (compact ? ' compact' : '') + '" viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="' + H + '" role="img" aria-label="近7天完成趋势">' + parts.join('') + '</svg>';
  }
  function occKindLabel(kind) {
    if (kind === 'table') return '工作台账 · 数据表';
    if (kind === 'trend') return '技能/进度 · 趋势图';
    return '任务推进 · 进度可视化';
  }
  function isOccWorkModule(cm) {
    return !!(cm && cm.plan && cm.plan._occPlanV2);
  }
  function occVizSignature(cm) {
    if (!cm) return '';
    var series = occDailySeries(cm);
    var rows = cm.plan && cm.plan.occKind === 'table' ? getOccTableRows(cm) : [];
    return [cm.id, cm.plan && cm.plan.occName, series.todayDone, series.weekDone, rows.length, JSON.stringify(rows).slice(0, 400)].join('|');
  }
  function renderOccTableHtml(cm, rows) {
    var cols = (cm.plan && cm.plan.occTable && Array.isArray(cm.plan.occTable.cols)) ? cm.plan.occTable.cols : [];
    if (!cols.length) cols = ['日期', '事项', '进展', '备注'];
    var head = '<tr><th>#</th>' + cols.map(function (c) { return '<th>' + wrEsc(c) + '</th>'; }).join('') + '<th></th></tr>';
    var body = rows.length ? rows.map(function (row, ri) {
      row = Array.isArray(row) ? row : [];
      return '<tr><td class="wr-tbl-idx">' + (ri + 1) + '</td>' + cols.map(function (c, ci) {
        return '<td><input class="wr-tbl-input" data-wr-tbl-row="' + ri + '" data-wr-tbl-col="' + ci + '" value="' + wrEsc(row[ci] || '') + '" placeholder="' + wrEsc(c) + '" aria-label="' + wrEsc(c) + '"></td>';
      }).join('') + '<td><button type="button" class="wr-tbl-del" data-wr-tbl-del="' + ri + '" title="删除这一行" aria-label="删除这一行">×</button></td></tr>';
    }).join('') : '<tr><td colspan="' + (cols.length + 2) + '" class="wr-tbl-empty">还没有台账记录，点下方「新增一行」开始登记</td></tr>';
    return '<div class="wr-occ-table-wrap">' +
      '<div class="wr-occ-table-title"><span>📋 ' + wrEsc(cm.name) + ' · 工作台账</span><span class="wr-occ-table-tip">自动保存 · 随账号同步 · 共 ' + rows.length + ' 条</span></div>' +
      '<div class="wr-occ-table-scroll"><table class="wr-occ-table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>' +
      '<button type="button" class="glass-btn wr-tbl-add-btn" data-wr-tbl-add>＋ 新增一行台账</button>' +
    '</div>';
  }
  function renderOccVizHtml(cm) {
    var plan = cm.plan || {};
    var series = occDailySeries(cm);
    var rows = plan.occKind === 'table' ? getOccTableRows(cm) : [];
    var color = cm.color || plan.color || '#4A78C2';
    var occName = plan.occName || (cm.occMeta && cm.occMeta.occ) || '';
    var kind = plan.occKind || 'tasks';
    var recDays = series.days.filter(function (d) { return d.value > 0; }).length;
    var thirdLabel = kind === 'table' ? '台账记录' : '近7天活跃';
    var thirdVal = kind === 'table' ? (rows.length + ' 条') : (recDays + ' 天');
    var pct = series.todayTotal ? Math.round(series.todayDone / series.todayTotal * 100) : 0;
    return '<div class="wr-occ-viz-head"><h4>📊 职业工作台 · ' + wrEsc(occName) + '</h4><span class="soft-tag">' + wrEsc(occKindLabel(kind)) + '</span></div>' +
      '<div class="wr-occ-kpis">' +
        '<div class="wr-occ-kpi"><span>今日任务</span><b>' + series.todayDone + '/' + series.todayTotal + '</b><i><em style="width:' + pct + '%;background:' + wrEsc(color) + '"></em></i></div>' +
        '<div class="wr-occ-kpi"><span>近 7 天完成</span><b>' + series.weekDone + ' 次</b><small>趋势自动统计</small></div>' +
        '<div class="wr-occ-kpi"><span>' + thirdLabel + '</span><b>' + thirdVal + '</b><small>' + (kind === 'table' ? '表格记录可追溯' : '坚持比数量重要') + '</small></div>' +
      '</div>' +
      '<div class="wr-occ-trend-row">' +
        '<div class="wr-occ-trend-chart">' + occBarsSvg(series, color, false) + '<div class="wr-occ-trend-note">' + wrEsc((plan.visualization && plan.visualization.title) || '近 7 天完成趋势') + ' · 勾选任务或记录后自动更新</div></div>' +
      '</div>' +
      (kind === 'table' ? renderOccTableHtml(cm, rows) : '');
  }
  function bindOccTableEvents(sec, cm) {
    sec.querySelectorAll('[data-wr-tbl-del]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var ri = Number(btn.dataset.wrTblDel);
        var rows = getOccTableRows(cm).slice();
        if (ri >= 0 && ri < rows.length) {
          rows.splice(ri, 1);
          saveOccTableRows(cm, rows);
          refreshOccVizFor(cm);
        }
      });
    });
    sec.querySelectorAll('.wr-tbl-input').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var ri = Number(inp.dataset.wrTblRow), ci = Number(inp.dataset.wrTblCol);
        var rows = getOccTableRows(cm).slice();
        while (rows.length <= ri) rows.push([]);
        if (!Array.isArray(rows[ri])) rows[ri] = [];
        rows[ri][ci] = String(inp.value || '').trim().slice(0, 120);
        saveOccTableRows(cm, rows);
        // 避免输入时重建表格；只更新签名与首页卡片摘要
        try {
          sec.dataset.wrOccSig = occVizSignature(cm);
          var rowIdxEls = sec.querySelectorAll('.wr-occ-table-tip');
          rowIdxEls.forEach(function (el) { el.textContent = '自动保存 · 随账号同步 · 共 ' + rows.length + ' 条'; });
        } catch (_) {}
        try { injectOccCardVisuals(); } catch (_) {}
      });
    });
    var addBtn = sec.querySelector('[data-wr-tbl-add]');
    if (addBtn) addBtn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      var rows = getOccTableRows(cm).slice();
      rows.push([]);
      saveOccTableRows(cm, rows);
      refreshOccVizFor(cm, true);
    });
  }
  function refreshOccVizFor(cm, focusNewRow) {
    var body = getModalBody();
    if (body) {
      var sec = body.querySelector('.wr-occ-viz');
      if (sec && cm && isOccWorkModule(cm)) {
        sec.dataset.wrOccSig = '';
        sec.dataset.wrFor = cm.id;
        sec.innerHTML = renderOccVizHtml(cm);
        bindOccTableEvents(sec, cm);
        sec.dataset.wrOccSig = occVizSignature(cm);
        if (focusNewRow) {
          var inputs = sec.querySelectorAll('.wr-tbl-input');
          var rows = getOccTableRows(cm);
          var cols = (cm.plan && cm.plan.occTable && cm.plan.occTable.cols) || [];
          if (inputs.length) {
            var targetIdx = Math.max(0, (rows.length - 1) * Math.max(1, cols.length));
            var target = inputs[targetIdx] || inputs[inputs.length - 1];
            if (target && target.focus) try { target.focus(); } catch (_) {}
          }
        }
      }
    }
    try { injectOccCardVisuals(); } catch (_) {}
  }
  function renderOccVizInModal(cmid) {
    if (!cmid) return;
    var body = getModalBody();
    if (!body) return;
    var existing = body.querySelector('.wr-occ-viz');
    var cm = findCustomModule(cmid);
    if (!cm || !isOccWorkModule(cm)) {
      if (existing) existing.remove();
      return;
    }
    var sig = occVizSignature(cm);
    var sec = existing;
    if (!sec) {
      sec = document.createElement('div');
      sec.className = 'detail-section wr-occ-viz';
      sec.id = 'wr-occ-viz';
      var demand = body.querySelector('.demand-card');
      if (demand && demand.parentNode === body) demand.insertAdjacentElement('afterend', sec);
      else body.insertBefore(sec, body.firstChild);
    }
    if (sec.dataset.wrFor === cmid && sec.dataset.wrOccSig === sig) return;
    sec.dataset.wrFor = cmid;
    sec.innerHTML = renderOccVizHtml(cm);
    bindOccTableEvents(sec, cm);
    sec.dataset.wrOccSig = occVizSignature(cm);
  }
  function injectOccCardVisuals() {
    var cards = document.querySelectorAll('#main-stage .module-card[data-open-modal^="custom:"]');
    cards.forEach(function (card) {
      var modalId = card.dataset.openModal || '';
      var cmid = modalId.slice(7);
      var cm = cmid ? findCustomModule(cmid) : null;
      var old = card.querySelector('.wr-occ-card-viz');
      if (!cm || !isOccWorkModule(cm)) {
        if (old) old.remove();
        return;
      }
      var sig = occVizSignature(cm);
      if (old && old.dataset.wrSig === sig) return;
      if (old) old.remove();
      var plan = cm.plan || {};
      var series = occDailySeries(cm);
      var rows = plan.occKind === 'table' ? getOccTableRows(cm) : [];
      var color = cm.color || plan.color || '#4A78C2';
      var kind = plan.occKind || 'tasks';
      var occName = plan.occName || (cm.occMeta && cm.occMeta.occ) || '';
      var pct = series.todayTotal ? Math.round(series.todayDone / series.todayTotal * 100) : 0;
      var div = document.createElement('div');
      div.className = 'wr-occ-card-viz';
      div.dataset.wrSig = sig;
      var extra = '';
      if (kind === 'table') {
        if (rows.length) {
          var latest = Array.isArray(rows[rows.length - 1]) ? rows[rows.length - 1] : [];
          var cols = (plan.occTable && plan.occTable.cols) || [];
          extra = '<div class="wr-occ-mini-table">' + cols.slice(0, 2).map(function (c, i) {
            return '<span><em>' + wrEsc(c) + '</em>' + wrEsc(String(latest[i] || '—').slice(0, 16)) + '</span>';
          }).join('') + '</div>';
        } else {
          extra = '<div class="wr-occ-mini-empty">暂无台账记录 · 点开填写第一条</div>';
        }
      } else {
        extra = '<div class="wr-occ-mini-bars">' + occBarsSvg(series, color, true) + '</div>';
      }
      div.innerHTML =
        '<div class="wr-occ-card-head"><span class="wr-occ-badge">职业优先 · ' + wrEsc(occName) + '</span><span class="wr-occ-card-kind">' + (kind === 'table' ? ('工作台账 ' + rows.length + ' 条') : ('近 7 天 ' + series.weekDone + ' 次')) + '</span></div>' +
        '<div class="wr-occ-mini-progress"><i style="width:' + pct + '%;background:' + wrEsc(color) + '"></i></div>' +
        '<div class="wr-occ-mini-sub">今日完成 ' + series.todayDone + '/' + series.todayTotal + (kind === 'table' && rows.length ? ' · 最近：' + wrEsc(String(latest && latest.slice(0, 2).filter(Boolean).join(' · ') || '').slice(0, 22)) : '') + '</div>' +
        extra;
      card.appendChild(div);
    });
  }

  function migrateCurrentCustomOccupationV2() {
    try {
      var st = D.loadState() || {};
      if (!st.occupationId || String(st.occupationId).indexOf('custom_') !== 0) return false;
      var occId = st.occupationId;
      var meta = (st.customOccupationPresets || {})[occId];
      if (!meta || !meta.name) return false;
      var occ = normalizeOccText(meta.name);
      st.customModules = Array.isArray(st.customModules) ? st.customModules : [];
      var existingOccMods = st.customModules.filter(function (c) { return c && c.occupationId === occId; });
      var hasOldPlaceholder = existingOccMods.some(function (c) { return /(每日重点|技能积累|协作沟通|复盘提升)$/.test(String(c.name || '')); });
      var needs = hasOldPlaceholder || existingOccMods.some(function (c) { return !(c.plan && c.plan._occPlanV2); });
      if (!needs) return false;
      var desired;
      if (hasOldPlaceholder || !existingOccMods.length) {
        desired = getOccupationModulesQuick(occ).modules;
      } else {
        desired = existingOccMods.map(function (c) {
          return { name: c.name, desc: String(c.goalInput || (c.plan && c.plan.cardReason) || '').slice(0, 200), category: c.category || '职业' };
        });
      }
      var desiredNames = {};
      desired.forEach(function (m) { if (m && m.name) desiredNames[String(m.name).toLowerCase()] = true; });
      st.customModules = st.customModules.filter(function (c) {
        if (!c || c.occupationId !== occId) return true;
        if (c.occMeta && c.occMeta.occ && occCacheKey(c.occMeta.occ) !== occCacheKey(occ)) return true;
        if (desiredNames[String(c.name || '').toLowerCase()]) return true;
        if (!/(每日重点|技能积累|协作沟通|复盘提升)$/.test(String(c.name || ''))) return true;
        try {
          if (c.records && Object.keys(c.records).length) return true;
          if (c.checkIns && Object.keys(c.checkIns).some(function (k) { return !!c.checkIns[k]; })) return true;
          if (c.taskDone && Object.keys(c.taskDone).some(function (k) { var o = c.taskDone[k] || {}; return Object.keys(o).some(function (j) { return !!o[j]; }); })) return true;
        } catch (_) {}
        return false;
      });
      var usedNames = {}, careerTokens = [];
      addOccupationModulesToState(st, occId, desired, 'c_', usedNames, careerTokens, occ);
      var desiredTokens = careerTokens.map(function (t) { return 'preset:' + t; });
      var existingOrder = Array.isArray(st.cardOrder) ? st.cardOrder.slice() : [];
      var otherPresetTokens = existingOrder.filter(function (tok) {
        if (String(tok).indexOf('preset:') !== 0) return false;
        if (desiredTokens.indexOf(tok) >= 0) return false;
        var pid = tok.slice(7);
        return st.customModules.some(function (c) { return c && c.occupationId === occId && c.presetId === pid; });
      });
      var builtinRest = existingOrder.filter(function (tok) { return String(tok).indexOf('preset:') !== 0; });
      st.cardOrder = desiredTokens.concat(otherPresetTokens, builtinRest);
      var newTaskTitles = [
        '打开「' + ((desired[0] && desired[0].name) || (occ + '核心工作')) + '」，完成今天最重要的 1 件事',
        '记录一次「' + ((desired[1] && desired[1].name) || (occ + '专业能力')) + '」进展',
        '花 10 分钟复盘今天的' + occ + '收获与明日重点'
      ];
      st.tasks = Array.isArray(st.tasks) ? st.tasks : [];
      st.tasks = st.tasks.filter(function (t) {
        if (!t) return false;
        if (String(t.id || '').indexOf('t_occ_' + occId + '_') === 0 && !t.done && newTaskTitles.indexOf(t.title) < 0) return false;
        return true;
      });
      var baseTs = Date.now();
      newTaskTitles.forEach(function (title, i) {
        if (!st.tasks.some(function (x) { return x && x.title === title; })) {
          st.tasks.push({ id: 't_occ_' + occId + '_' + baseTs + '_' + i, title: title, category: 'work', priority: i === 0 ? 1 : 2, done: false, dueAt: null });
        }
      });
      st.homeFilter = 'all';
      st.customOccupationPresets = st.customOccupationPresets || {};
      st.customOccupationPresets[occId] = Object.assign({}, meta, { icon: meta.icon || 'star', name: occ });
      var serialized = JSON.stringify(st);
      try { localStorage.setItem(RESTORE_PENDING_KEY, serialized); } catch (_) {}
      D.saveState(st);
      return true;
    } catch (_) { return false; }
  }

  /* ======================================================================
     全职业智能排序：职业/工作模块固定置前；其余按使用次数、完成度、最近使用与画像喜好动态排序
     ====================================================================== */
  var MODULE_USAGE_KEY = 'wisdom_module_usage_v1';
  var MODULE_PREFS_KEY = 'wisdom_module_prefs_v1';
  var smartFlushTimer = null;
  var BUILTIN_MODULE_META = {
    tasks: { name: '事项', keywords: ['待办', '任务', '计划', '工作', '效率', '清单', '提醒'] },
    memo: { name: '备忘录', keywords: ['备忘', '笔记', '记录', '灵感'] },
    work: { name: '课表', keywords: ['课表', '课程', '上课', '学习', '培训'] },
    sleep: { name: '睡眠', keywords: ['睡眠', '早睡', '熬夜', '失眠', '休息', '作息'] },
    weather: { name: '天气', keywords: ['天气', '出行', '穿搭', '通勤'] },
    meals: { name: '吃饭', keywords: ['饮食', '吃饭', '减脂', '健康', '食谱', '营养'] },
    fitness: { name: '健身', keywords: ['健身', '锻炼', '运动', '肩颈', '拉伸', '减脂'] },
    sports: { name: '运动', keywords: ['跑步', '骑行', '运动', '游泳', '有氧'] },
    medicine: { name: '吃药', keywords: ['吃药', '用药', '补剂', '健康', '维生素'] },
    period: { name: '生理期', keywords: ['经期', '生理期', '健康', '护理'] },
    wardrobe: { name: '衣品穿搭', keywords: ['穿搭', '衣服', '形象', '风格'] },
    entertainment: { name: '娱乐', keywords: ['娱乐', '放松', '兴趣', '游戏', '休息'] }
  };
  function readModuleUsage() {
    try {
      var o = JSON.parse(localStorage.getItem(MODULE_USAGE_KEY) || '{}');
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (_) { return {}; }
  }
  function writeModuleUsage(u) {
    try { localStorage.setItem(MODULE_USAGE_KEY, JSON.stringify(u || {})); } catch (_) {}
    scheduleSmartStateFlush();
  }
  function readModulePrefs() {
    var out = { keywords: {}, modules: {}, updatedAt: 0 };
    try {
      var o = JSON.parse(localStorage.getItem(MODULE_PREFS_KEY) || '{}') || {};
      if (o.keywords && typeof o.keywords === 'object' && !Array.isArray(o.keywords)) out.keywords = o.keywords;
      if (o.modules && typeof o.modules === 'object' && !Array.isArray(o.modules)) out.modules = o.modules;
      out.updatedAt = Number(o.updatedAt) || 0;
    } catch (_) {}
    return out;
  }
  function writeModulePrefs(p) {
    try { localStorage.setItem(MODULE_PREFS_KEY, JSON.stringify(p || { keywords: {}, modules: {}, updatedAt: Date.now() })); } catch (_) {}
    scheduleSmartStateFlush();
  }
  function hydrateSmartStateFromState() {
    try {
      var st = D.loadState() || {};
      if (st.moduleUsage && typeof st.moduleUsage === 'object' && !Array.isArray(st.moduleUsage)) {
        var local = readModuleUsage();
        var changed = false;
        Object.keys(st.moduleUsage).forEach(function (k) {
          if (!local[k]) { local[k] = st.moduleUsage[k]; changed = true; }
        });
        if (changed) localStorage.setItem(MODULE_USAGE_KEY, JSON.stringify(local));
      }
      if (st.modulePrefs && typeof st.modulePrefs === 'object') {
        var p = readModulePrefs();
        var changedP = false;
        var sk = st.modulePrefs.keywords || {};
        var sm = st.modulePrefs.modules || {};
        Object.keys(sk).forEach(function (k) { if (p.keywords[k] == null) { p.keywords[k] = sk[k]; changedP = true; } });
        Object.keys(sm).forEach(function (k) { if (p.modules[k] == null) { p.modules[k] = sm[k]; changedP = true; } });
        if (changedP) {
          p.updatedAt = p.updatedAt || Number(st.modulePrefs.updatedAt) || Date.now();
          localStorage.setItem(MODULE_PREFS_KEY, JSON.stringify(p));
        }
      }
    } catch (_) {}
  }
  function scheduleSmartStateFlush() {
    if (smartFlushTimer) clearTimeout(smartFlushTimer);
    smartFlushTimer = setTimeout(function () {
      smartFlushTimer = null;
      try {
        var st = D.loadState() || {};
        var u = readModuleUsage();
        if (Object.keys(u).length) st.moduleUsage = u;
        var p = readModulePrefs();
        if (Object.keys(p.keywords || {}).length || Object.keys(p.modules || {}).length) st.modulePrefs = p;
        D.saveState(st);
      } catch (_) {}
    }, 700);
  }
  function bumpModuleUsage(key, type) {
    key = String(key || '').trim();
    if (!key) return;
    var u = readModuleUsage();
    var e = (u[key] && typeof u[key] === 'object') ? u[key] : { opens: 0, completes: 0, lastUsedAt: 0 };
    if (type === 'complete') e.completes = (Number(e.completes) || 0) + 1;
    else e.opens = (Number(e.opens) || 0) + 1;
    e.lastUsedAt = Date.now();
    u[key] = e;
    writeModuleUsage(u);
  }
  function countCustomUsage(cm) {
    var n = 0;
    try {
      if (cm.checkIns) n += Object.keys(cm.checkIns).filter(function (k) { return !!cm.checkIns[k]; }).length;
      if (cm.taskDone) Object.keys(cm.taskDone).forEach(function (k) { var o = cm.taskDone[k] || {}; n += Object.keys(o).filter(function (j) { return !!o[j]; }).length; });
      if (cm.records) n += Object.keys(cm.records).length;
    } catch (_) {}
    return n;
  }
  function countCollection(x) {
    if (!x) return 0;
    if (Array.isArray(x)) return x.length;
    if (typeof x === 'object') return Object.keys(x).length;
    return 0;
  }
  function deriveBuiltinUsage(key, st) {
    if (!st) return 0;
    try {
      if (key === 'tasks') return (st.tasks || []).filter(function (t) { return t && t.done; }).length;
      if (key === 'sleep') return countCollection(st.sleep && st.sleep.logs);
      if (key === 'meals') return countCollection(st.meals && (st.meals.logs || st.meals.days));
      if (key === 'fitness') return countCollection(st.fitness && (st.fitness.logs || st.fitness.history));
      if (key === 'sports') return countCollection(st.sports && (st.sports.logs || st.sports.runs));
      if (key === 'medicine') return countCollection(st.medicine && st.medicine.logs);
    } catch (_) {}
    return 0;
  }
  function recordPreferenceFeedback(moduleName, item, action) {
    if (!item) return;
    var prefs = readModulePrefs();
    var sign = action === 'adopt' ? 1 : -1;
    if (moduleName) {
      var cur = Number(prefs.modules[moduleName]) || 0;
      prefs.modules[moduleName] = Math.max(-5, Math.min(5, cur + sign));
    }
    if (item.tag) {
      var t = String(item.tag).trim().slice(0, 16);
      if (t) prefs.keywords[t] = Math.max(-4, Math.min(4, (Number(prefs.keywords[t]) || 0) + sign * 0.5));
    }
    if (item.title) {
      var ti = String(item.title).trim().slice(0, 24);
      if (ti) prefs.keywords[ti] = Math.max(-4, Math.min(4, (Number(prefs.keywords[ti]) || 0) + sign * 0.5));
    }
    prefs.updatedAt = Date.now();
    writeModulePrefs(prefs);
  }
  function modulePreferenceScore(key, cm, prefs, profile) {
    var parts = [];
    var moduleName = '';
    if (cm) {
      moduleName = String(cm.name || '');
      parts.push(moduleName, cm.category || '', cm.goalInput || '');
      if (cm.plan) parts.push(cm.plan.occName || '', cm.plan.occKind || '', cm.plan.userGoal || '');
      var ht = HUB_TEMPLATES.find(function (t) { return t.name === cm.name; });
      if (ht && ht.keywords) parts = parts.concat(ht.keywords);
    } else {
      var meta = BUILTIN_MODULE_META[key];
      if (meta) { moduleName = meta.name; parts.push(meta.name); parts = parts.concat(meta.keywords || []); }
    }
    var text = parts.join(' ').toLowerCase();
    if (!text.trim()) return 0;
    var score = 0;
    var p = profile || {};
    var toks = [];
    ['goals', 'tools', 'interests', 'occupations', 'constraints'].forEach(function (k) { if (Array.isArray(p[k])) toks = toks.concat(p[k]); });
    if (p.major) toks.push(p.major);
    if (p.identity) toks.push(p.identity);
    if (p.occupation) toks.push(p.occupation);
    var seen = {};
    toks.forEach(function (t) {
      t = String(t || '').trim().toLowerCase();
      if (!t || seen[t]) return;
      seen[t] = true;
      if (text.indexOf(t) >= 0 || (moduleName && moduleName.length >= 2 && t.indexOf(moduleName.toLowerCase()) >= 0)) { score += 3; return; }
      if (t.length >= 2) {
        for (var i = 0; i + 2 <= t.length; i++) {
          var sub = t.slice(i, i + 2);
          if (sub.length === 2 && text.indexOf(sub) >= 0) { score += 1; break; }
        }
      }
    });
    score = Math.min(score, 12);
    var kwMap = (prefs && prefs.keywords) || {};
    Object.keys(kwMap).forEach(function (k) {
      var w = Number(kwMap[k]) || 0;
      if (!w) return;
      var kk = String(k).toLowerCase();
      if (kk && text.indexOf(kk) >= 0) score += Math.max(-6, Math.min(6, w * 2));
    });
    if (moduleName) {
      var mw = Number((prefs && prefs.modules || {})[moduleName]) || 0;
      if (mw) score += Math.max(-12, Math.min(12, mw * 5));
    }
    return Math.max(-15, Math.min(20, score));
  }
  function totalTrackedInteractions(usage) {
    var total = 0;
    Object.keys(usage || {}).forEach(function (k) {
      var e = usage[k] || {};
      total += (Number(e.opens) || 0) + (Number(e.completes) || 0);
    });
    return total;
  }
  function moduleUsageScore(key, usage, cm, st) {
    var rec = usage[key] || {};
    var opens = Number(rec.opens) || 0;
    var completes = Number(rec.completes) || 0;
    // 真实点击/完成是主要信号；已有数据（打卡、记录、任务完成）作为温和的使用程度加分
    var tracked = Math.log(1 + opens) * 6 + Math.log(1 + completes) * 8;
    var derived = cm ? countCustomUsage(cm) : deriveBuiltinUsage(key, st);
    var derivedScore = Math.log(1 + derived) * 2.5;
    var recency = 0;
    if (rec.lastUsedAt) {
      var days = (Date.now() - Number(rec.lastUsedAt)) / 86400000;
      recency = Math.max(0, 1 - days / 14);
    }
    return tracked + derivedScore + recency * 6;
  }
  /* ======================================================================
     首页模块排序模式：智能排序 / 我的顺序
     - 默认 smart（旧数据兼容）
     - 用户实际移动模块后自动进入 manual 并保存手动顺序
     - manual 模式与手动顺序保存在 localStorage，并通过 state.homeSortMode /
       state.homeManualOrder 跟随既有保存与云同步机制
     ====================================================================== */
  var HOME_SORT_MODE_KEY = 'wisdom_home_sort_mode_v1';
  var HOME_MANUAL_ORDER_KEY = 'wisdom_home_manual_order_v1';

  function getHomeSortMode() {
    try {
      var m = localStorage.getItem(HOME_SORT_MODE_KEY);
      return m === 'manual' ? 'manual' : 'smart';
    } catch (_) { return 'smart'; }
  }
  function readHomeManualOrder() {
    try {
      var a = JSON.parse(localStorage.getItem(HOME_MANUAL_ORDER_KEY) || '[]');
      return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string' && x; }).slice(0, 200) : [];
    } catch (_) { return []; }
  }
  function writeHomeManualOrder(keys) {
    try {
      var arr = (Array.isArray(keys) ? keys : []).filter(function (x) { return typeof x === 'string' && x; }).slice(0, 200);
      localStorage.setItem(HOME_MANUAL_ORDER_KEY, JSON.stringify(arr));
    } catch (_) {}
  }
  function hydrateSortPrefsFromState() {
    try {
      var raw = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}');
      if (!raw || typeof raw !== 'object') return;
      try {
        if (localStorage.getItem(HOME_SORT_MODE_KEY) == null && (raw.homeSortMode === 'manual' || raw.homeSortMode === 'smart')) {
          localStorage.setItem(HOME_SORT_MODE_KEY, raw.homeSortMode);
        }
      } catch (_) {}
      try {
        if (localStorage.getItem(HOME_MANUAL_ORDER_KEY) == null && Array.isArray(raw.homeManualOrder)) {
          writeHomeManualOrder(raw.homeManualOrder);
        }
      } catch (_) {}
    } catch (_) {}
  }
  function persistSortPrefsToState() {
    try {
      var st = D.loadState() || {};
      D.saveState(st);
    } catch (_) {}
  }
  function isReorderModeActive() {
    var toggleBtn = document.querySelector('#view-today .today-toolbar [data-action="toggle-reorder"]');
    return !!(toggleBtn && (toggleBtn.classList.contains('active') || String(toggleBtn.textContent || '').indexOf('完成排序') >= 0));
  }
  function gridSortableCards(grid) {
    if (!grid) return [];
    return Array.prototype.slice.call(grid.children).filter(function (el) {
      return el && el.classList && (el.classList.contains('module-card') || el.classList.contains('flip-wrap'));
    });
  }
  function cardKeyOf(el) {
    if (!el) return '';
    if (el.dataset && el.dataset.openModal) return el.dataset.openModal;
    var inner = el.querySelector ? el.querySelector('[data-open-modal]') : null;
    return (inner && inner.dataset && inner.dataset.openModal) || '';
  }
  // 按原站 renderToday 的规则计算“原生顺序”（不依赖额外状态；只在手动模式且无历史手动手册时使用）
  function computeNativeOrderKeys(st) {
    try {
      var DD = window.WisdomData;
      if (!DD) return [];
      var occRaw = String(st.occupationId || 'office');
      var preset = (typeof DD.getOccupationPreset === 'function' ? DD.getOccupationPreset(occRaw) : null) || {};
      var occId = preset.id || occRaw;
      var cms = Array.isArray(st.customModules) ? st.customModules : [];
      var visCustom = cms.filter(function (cm) { return cm && (!cm.occupationId || cm.occupationId === occRaw); });
      var enabled = st.enabledModules || {};
      var keys = [];
      var usedCm = {}, usedBuiltin = {};
      var tokenOrder = (Array.isArray(st.cardOrder) && st.cardOrder.length) ? st.cardOrder : (preset.cardOrder || preset.moduleOrder || []);
      tokenOrder.forEach(function (tok) {
        tok = String(tok || '');
        if (tok.indexOf('preset:') === 0) {
          var pid = tok.slice(7);
          var cm = visCustom.find(function (c) { return (c.occupationId || '') === occId && c.presetId === pid; });
          if (cm && cm.id && !usedCm[cm.id]) { keys.push('custom:' + cm.id); usedCm[cm.id] = true; }
        } else if (enabled[tok] && !usedBuiltin[tok]) {
          keys.push(tok);
          usedBuiltin[tok] = true;
        }
      });
      (Array.isArray(st.moduleOrder) ? st.moduleOrder : []).forEach(function (id) {
        if (!usedBuiltin[id] && enabled[id]) { keys.push(id); usedBuiltin[id] = true; }
      });
      visCustom.forEach(function (cm) {
        if (cm && cm.id && !usedCm[cm.id]) { keys.push('custom:' + cm.id); usedCm[cm.id] = true; }
      });
      return keys;
    } catch (_) { return []; }
  }
  function applyManualModuleOrder(grid) {
    try {
      if (!grid) grid = document.querySelector('#view-today .bento-grid');
      if (!grid) return;
      var cards = gridSortableCards(grid);
      if (cards.length < 2) return;
      var byKey = {};
      cards.forEach(function (el) {
        var k = cardKeyOf(el);
        if (k && !byKey[k]) byKey[k] = el;
      });
      var saved = readHomeManualOrder();
      var targetKeys = saved.length ? saved : computeNativeOrderKeys(getStateSafe() || {});
      var ordered = [];
      var seen = {};
      (targetKeys || []).forEach(function (k) {
        if (k && byKey[k] && !seen[k]) { ordered.push(byKey[k]); seen[k] = true; }
      });
      cards.forEach(function (el) {
        var k = cardKeyOf(el);
        if (k && !seen[k]) { ordered.push(el); seen[k] = true; }
      });
      if (ordered.length !== cards.length) return;
      var cur = cards.map(cardKeyOf).join('|');
      var desired = ordered.map(cardKeyOf).join('|');
      if (cur === desired) return;
      ordered.forEach(function (el) { grid.appendChild(el); });
    } catch (_) {}
  }
  function applySmartModuleOrder() {
    try {
      var grid = document.querySelector('#view-today .bento-grid');
      if (!grid) return;
      // 手动整理状态（显示上下箭头）期间不自动排序；若已有保存的手动顺序则保持它
      if (isReorderModeActive()) {
        if (readHomeManualOrder().length) applyManualModuleOrder(grid);
        return;
      }
      // 我的顺序：按保存的手动顺序（或原生顺序）展示，智能排序不覆盖
      if (getHomeSortMode() === 'manual') {
        applyManualModuleOrder(grid);
        return;
      }
      var cards = gridSortableCards(grid);
      if (cards.length < 2) return;
      var st = getStateSafe();
      if (!st) return;
      var usage = readModuleUsage();
      var prefs = readModulePrefs();
      var profile = getEffectiveHubProfile();
      var cmById = {};
      (st.customModules || []).forEach(function (c) { if (c && c.id) cmById[c.id] = c; });
      var occId = String(st.occupationId || 'office');
      var workIsCareer = (occId === 'teacher' || occId === 'student');
      var totalTracked = totalTrackedInteractions(usage);
      // 冷启动先验：初次使用把职业/工作模块往前排，点击/完成越多，这个先验衰减越快，最终由使用次数与喜好决定顺序
      var workPrior = 12 / (1 + totalTracked / 6);
      var nativeKeys = computeNativeOrderKeys(st);
      var nativeRank = {};
      (nativeKeys || []).forEach(function (k, i) { if (nativeRank[k] == null) nativeRank[k] = i; });
      var items = cards.map(function (el, idx) {
        var key = cardKeyOf(el);
        var cm = (key.indexOf('custom:') === 0) ? (cmById[key.slice(7)] || null) : null;
        var isCareer = !!(cm && cm.occupationId && String(cm.occupationId) === occId);
        if (!cm && key === 'work' && workIsCareer) isCareer = true;
        var score = moduleUsageScore(key, usage, cm, st) + modulePreferenceScore(key, cm, prefs, profile);
        if (isCareer) score += workPrior;
        return { el: el, key: key, idx: idx, career: isCareer, score: score };
      });
      var ordered = items.slice().sort(function (a, b) {
        if (Math.abs(b.score - a.score) > 0.0001) return b.score - a.score;
        var ra = nativeRank[a.key] != null ? nativeRank[a.key] : (1000 + a.idx);
        var rb = nativeRank[b.key] != null ? nativeRank[b.key] : (1000 + b.idx);
        return ra - rb;
      });
      var currentOrder = items.map(function (x) { return x.key; }).join('|');
      var desiredOrder = ordered.map(function (x) { return x.key; }).join('|');
      if (currentOrder === desiredOrder) return;
      ordered.forEach(function (x) { grid.appendChild(x.el); });
    } catch (_) {}
  }
  function updateSortModeUi() {
    var mode = getHomeSortMode();
    var el = document.getElementById('wr-sort-mode');
    if (!el) return;
    el.dataset.mode = mode;
    el.querySelectorAll('[data-wr-sort-mode-pick]').forEach(function (btn) {
      var active = btn.dataset.wrSortModePick === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.title = btn.dataset.wrSortModePick === 'smart'
        ? '智能排序：按点击次数、完成记录、最近使用与画像喜好动态排序（初次使用优先职业/工作模块）'
        : '我的顺序：保留你手动整理的顺序，智能排序不会覆盖；可随时切回智能排序';
    });
  }
  function setHomeSortMode(next) {
    next = next === 'manual' ? 'manual' : 'smart';
    var prev = getHomeSortMode();
    try { localStorage.setItem(HOME_SORT_MODE_KEY, next); } catch (_) {}
    try { wrAudio.click(); } catch (_) {}
    persistSortPrefsToState();
    updateSortModeUi();
    if (next !== prev) {
      if (next === 'manual') applyManualModuleOrder();
      else if (!isReorderModeActive()) applySmartModuleOrder();
    }
    if (next !== prev) {
      try { wrToast(next === 'manual' ? '已切换为「我的顺序」，智能排序不再覆盖' : '已切换为「智能排序」'); } catch (_) {}
    }
  }
  function injectSortModeControl() {
    var pills = document.querySelector('#view-today .today-toolbar .toolbar-pills');
    if (!pills) return;
    var oldBadge = document.getElementById('wr-smart-sort-badge');
    if (oldBadge) oldBadge.remove();
    var el = document.getElementById('wr-sort-mode');
    if (!el) {
      el = document.createElement('div');
      el.id = 'wr-sort-mode';
      el.className = 'wr-sort-mode';
      el.setAttribute('role', 'group');
      el.setAttribute('aria-label', '首页模块排序方式');
      el.innerHTML =
        '<button type="button" class="wr-sort-btn" data-wr-sort-mode-pick="smart">✨ 智能排序</button>' +
        '<button type="button" class="wr-sort-btn" data-wr-sort-mode-pick="manual">📌 我的顺序</button>';
      el.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('[data-wr-sort-mode-pick]') : null;
        if (!btn) return;
        e.preventDefault(); e.stopPropagation();
        var next = btn.dataset.wrSortModePick === 'manual' ? 'manual' : 'smart';
        if (next === getHomeSortMode()) { try { wrAudio.click(); } catch (_) {} return; }
        setHomeSortMode(next);
      });
      var toggleBtn = pills.querySelector('[data-action="toggle-reorder"]');
      if (toggleBtn && toggleBtn.parentNode === pills) pills.insertBefore(el, toggleBtn);
      else pills.appendChild(el);
    }
    updateSortModeUi();
  }
  function initSortModeTracking() {
    if (window.__wrSortModeTracking) return;
    window.__wrSortModeTracking = true;
    document.addEventListener('click', function (e) {
      try {
        if (!e.target || !e.target.closest) return;
        var moveBtn = e.target.closest('[data-move-module]');
        if (!moveBtn) return;
        // 原站整理按钮在 .card-reorder-btns 上有内联 stopPropagation，导致原站委托收不到事件；这里直接接管排序
        e.preventDefault();
        e.stopPropagation();
        var id = moveBtn.dataset.moveModule;
        var dir = Number(moveBtn.dataset.dir);
        if (!id || !dir) return;
        var grid = document.querySelector('#view-today .bento-grid');
        if (!grid) return;
        var cards = gridSortableCards(grid);
        var visible = cards.filter(function (el) {
          if (el.classList.contains('wr-folded-hide') || el.classList.contains('wr-module-hidden')) return false;
          // 只有可整理的内置模块参与移动（自定义/职业模块不参与，与原站语义一致）
          return !!el.querySelector('[data-move-module]');
        });
        var curEl = visible.find(function (el) { return cardKeyOf(el) === id; });
        if (!curEl) return;
        var vi = visible.indexOf(curEl);
        var ti = vi + dir;
        if (ti < 0 || ti >= visible.length) return; // 已到边界，不算实际移动
        var targetEl = visible[ti];
        if (dir > 0) grid.insertBefore(curEl, targetEl.nextSibling);
        else grid.insertBefore(curEl, targetEl);
        var afterKeys = gridSortableCards(grid).map(cardKeyOf).filter(Boolean);
        writeHomeManualOrder(afterKeys);
        var was = getHomeSortMode();
        try { localStorage.setItem(HOME_SORT_MODE_KEY, 'manual'); } catch (_) {}
        persistSortPrefsToState();
        updateSortModeUi();
        if (was !== 'manual') wrToast('已保存为「我的顺序」，智能排序不会覆盖');
      } catch (_) {}
    }, true);
  }
  function initSmartTracking() {
    if (window.__wrSmartTracking) return;
    window.__wrSmartTracking = true;
    document.addEventListener('click', function (e) {
      try {
        if (!e.target || !e.target.closest) return;
        // 完成/打卡类操作：卡片和弹窗内都计入使用完成次数
        var doneBtn = e.target.closest('[data-toggle-custom]');
        if (doneBtn && doneBtn.dataset.toggleCustom) bumpModuleUsage('custom:' + doneBtn.dataset.toggleCustom, 'complete');
        var taskBtn = e.target.closest('[data-toggle-custom-task]');
        if (taskBtn && taskBtn.dataset.toggleCustomTask) bumpModuleUsage('custom:' + taskBtn.dataset.toggleCustomTask, 'complete');
        var recSave = e.target.closest('[data-save-custom-record]');
        if (recSave && recSave.dataset.saveCustomRecord) bumpModuleUsage('custom:' + recSave.dataset.saveCustomRecord, 'complete');
        if (!e.target.closest('#main-stage')) return;
        var card = e.target.closest('.module-card[data-open-modal]');
        if (card && !e.target.closest('[data-wr-rec-btn], [data-toggle-custom], [data-move-module]')) {
          var key = card.getAttribute('data-open-modal') || '';
          if (key) bumpModuleUsage(key, 'open');
        }
      } catch (_) {}
    }, true);
  }

  /* ======================================================================
     桌宠「小黑」皮肤：黑猫 + 头顶绿叶 + 大圆眼（增量替换 SVG，不改原站交互）
     ====================================================================== */
  function xiaoheiPetSvg() {
    return '<svg viewBox="0 0 96 96" class="pet-svg xh-svg" aria-hidden="true">' +
      '<defs>' +
        '<linearGradient id="xhFur" x1="0" y1="0" x2="0.8" y2="1"><stop offset="0" stop-color="#302b3a"/><stop offset="0.6" stop-color="#1a1822"/><stop offset="1" stop-color="#111017"/></linearGradient>' +
        '<linearGradient id="xhLeaf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b9e986"/><stop offset="1" stop-color="#69b54d"/></linearGradient>' +
        '<linearGradient id="xhEar" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9bd67d"/><stop offset="1" stop-color="#5da552"/></linearGradient>' +
        '<radialGradient id="xhShadow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="rgba(20,19,26,0.3)"/><stop offset="1" stop-color="rgba(20,19,26,0)"/></radialGradient>' +
      '</defs>' +
      '<ellipse cx="48" cy="88" rx="27" ry="5" fill="url(#xhShadow)"/>' +
      '<path class="xh-tail" d="M67 76 C82 77 89 68 84 58 C81 52 74 53 75 59" fill="none" stroke="#1a1822" stroke-width="7.5" stroke-linecap="round"/>' +
      '<path d="M83 58 C85 55 83 51 79 51" fill="none" stroke="#78c45c" stroke-width="3.2" stroke-linecap="round" opacity="0.9"/>' +
      '<path d="M28 72 C25 61 32 51 48 51 C64 51 71 61 68 72 C66 81 58 85 48 85 C38 85 30 81 28 72 Z" fill="url(#xhFur)" stroke="#3d3548" stroke-width="1.2"/>' +
      '<path d="M42 63 C44 68 52 68 54 63" fill="none" stroke="#3d3548" stroke-width="1.6" stroke-linecap="round" opacity="0.65"/>' +
      '<ellipse cx="37" cy="82" rx="8.2" ry="4.8" fill="#211e29"/><ellipse cx="59" cy="82" rx="8.2" ry="4.8" fill="#211e29"/>' +
      '<path d="M33.5 83 V85.5 M37 83 V86 M40.5 83 V85.5 M55.5 83 V85.5 M59 83 V86 M62.5 83 V85.5" stroke="#4a4057" stroke-width="1.1" stroke-linecap="round" opacity="0.65"/>' +
      '<path d="M22 34 L19 9 L41 24 Z" fill="#1b1924" stroke="#3d3548" stroke-width="1.2" stroke-linejoin="round"/>' +
      '<path d="M24.5 27 L22.8 14.5 L34.5 23 Z" fill="url(#xhEar)"/>' +
      '<path d="M74 34 L77 9 L55 24 Z" fill="#1b1924" stroke="#3d3548" stroke-width="1.2" stroke-linejoin="round"/>' +
      '<path d="M71.5 27 L73.2 14.5 L61.5 23 Z" fill="url(#xhEar)"/>' +
      '<ellipse cx="48" cy="46" rx="31" ry="26" fill="url(#xhFur)" stroke="#3d3548" stroke-width="1.2"/>' +
      '<ellipse cx="36" cy="30" rx="12" ry="5" fill="#ffffff" opacity="0.06" transform="rotate(-16 36 30)"/>' +
      '<g class="xh-leaf-wrap">' +
        '<path d="M57 22 C57 13 65 7 76 8 C76 17 68 23 57 22 Z" fill="url(#xhLeaf)" stroke="#4d8f42" stroke-width="1.1"/>' +
        '<path d="M59 20 C63 16 68 12 73 10" fill="none" stroke="#4d8f42" stroke-width="1.1" stroke-linecap="round" opacity="0.75"/>' +
        '<path d="M52 22 C49 18 48 15 49 11" fill="none" stroke="#6bb84f" stroke-width="2" stroke-linecap="round"/>' +
        '<path d="M50 18 C45 14 44 12 43 10 C47 10 50 12 52 16 Z" fill="#8fd06a" stroke="#4d8f42" stroke-width="0.8"/>' +
      '</g>' +
      '<ellipse cx="25" cy="55" rx="5.5" ry="3.2" fill="#e8899c" opacity="0.25"/><ellipse cx="71" cy="55" rx="5.5" ry="3.2" fill="#e8899c" opacity="0.25"/>' +
      '<g class="xh-eye xh-eye-l"><circle cx="37" cy="47" r="11" fill="#f7f4e4" stroke="#1a1822" stroke-width="2.2"/><g class="xh-pupil"><circle cx="37.6" cy="47.6" r="7.6" fill="#17161d"/><circle cx="34.6" cy="44.2" r="2.7" fill="#fff"/><circle cx="40.8" cy="51" r="1.3" fill="#fff" opacity="0.85"/></g></g>' +
      '<g class="xh-eye xh-eye-r"><circle cx="60" cy="47" r="11" fill="#f7f4e4" stroke="#1a1822" stroke-width="2.2"/><g class="xh-pupil"><circle cx="60.4" cy="47.6" r="7.6" fill="#17161d"/><circle cx="57.4" cy="44.2" r="2.7" fill="#fff"/><circle cx="63.6" cy="51" r="1.3" fill="#fff" opacity="0.85"/></g></g>' +
      '<g class="xh-happy-eyes"><path d="M29 49 Q37 40 45 49" fill="none" stroke="#f7f4e4" stroke-width="3.6" stroke-linecap="round"/><path d="M52 49 Q60 40 68 49" fill="none" stroke="#f7f4e4" stroke-width="3.6" stroke-linecap="round"/></g>' +
      '<path d="M45.8 55.6 L50.2 55.6 L48 58.2 Z" fill="#8fd6b4"/>' +
      '<path d="M48 58.2 C48 61.2 44.8 62.2 42.8 60.4 M48 58.2 C48 61.2 51.2 62.2 53.2 60.4" fill="none" stroke="#8e86a0" stroke-width="1.5" stroke-linecap="round"/>' +
      '<circle cx="54.5" cy="61" r="1.3" fill="#8fd6b4" opacity="0.8"/>' +
      '<g class="xh-acc xh-acc-morning"><path d="M8 26 L2 22 M10 18 L5 12 M14 12 L12 5" stroke="#ffd166" stroke-width="2.4" stroke-linecap="round"/></g>' +
      '<g class="xh-acc xh-acc-focus"><path d="M18 42 C18 20 78 20 78 42" fill="none" stroke="#6ee7b7" stroke-width="4" stroke-linecap="round"/><rect x="11" y="38" width="11" height="19" rx="5" fill="#1f2937" stroke="#6ee7b7" stroke-width="2"/><rect x="74" y="38" width="11" height="19" rx="5" fill="#1f2937" stroke="#6ee7b7" stroke-width="2"/></g>' +
      '<g class="xh-acc xh-acc-rain"><path d="M16 30 C22 12 74 12 80 30 Z" fill="#60a5fa" stroke="#bfdbfe" stroke-width="1.6"/><path d="M48 30 V62 C48 68 40 68 40 62" fill="none" stroke="#e2e8f0" stroke-width="2.6" stroke-linecap="round"/></g>' +
      '<g class="xh-acc xh-acc-night"><text x="72" y="20" font-size="13" font-weight="800" fill="#c7d2fe">z</text><text x="82" y="12" font-size="10" font-weight="800" fill="#c7d2fe">z</text></g>' +
      '<g class="xh-acc xh-acc-snow"><circle cx="16" cy="18" r="2.2" fill="#e0f2fe"/><circle cx="82" cy="30" r="2" fill="#e0f2fe"/><circle cx="24" cy="8" r="1.8" fill="#e0f2fe"/></g>' +
      '<g class="xh-acc xh-acc-celebrate"><path d="M10 12 L14 18 L21 20 L14 23 L11 30 L8 23 L1 20 L8 18 Z" fill="#fde047"/><circle cx="82" cy="14" r="3" fill="#f472b6"/><circle cx="88" cy="40" r="2.4" fill="#60a5fa"/><circle cx="12" cy="48" r="2.2" fill="#4ade80"/></g>' +
    '</svg>';
  }
  function injectXiaoheiPet() {
    try {
      var root = document.getElementById('pet-root');
      if (!root) return;
      var body = document.getElementById('pet-body');
      var st = {};
      try { st = D.loadState() || {}; } catch (_) { st = {}; }
      var app = (st.pet && st.pet.appearance) || 'blob';
      // 「奶龙」外观已下线：旧数据若仍是 dragon，统一按小黑展示
      var isXiaohei = (app === 'xiaohei' || app === 'blob' || app === 'dragon');
      // 气泡标题：桌宠形象名为「小黑」
      root.querySelectorAll('.pet-bubble-meta span:first-child').forEach(function (sp) {
        var t = sp.textContent || '';
        if (t.indexOf('小智') === 0) sp.textContent = '小黑' + t.slice(2);
      });
      // 移除「奶龙」外观选项
      root.querySelectorAll('[data-pet-appearance="dragon"]').forEach(function (btn) { btn.remove(); });
      // 外观菜单：把默认「团子」选项换成「小黑」
      root.querySelectorAll('[data-pet-appearance="blob"], [data-pet-appearance="xiaohei"]').forEach(function (btn) {
        btn.dataset.petAppearance = 'xiaohei';
        btn.textContent = '🐾 换成小黑';
        btn.classList.toggle('active', isXiaohei);
      });
      if (!isXiaohei || !body) return;
      if (body.dataset.wrPet === 'xiaohei' && body.querySelector('svg.xh-svg')) return;
      var oldSvg = body.querySelector('svg.pet-svg');
      if (oldSvg) {
        oldSvg.outerHTML = xiaoheiPetSvg();
      } else {
        body.insertAdjacentHTML('afterbegin', xiaoheiPetSvg());
      }
      body.dataset.wrPet = 'xiaohei';
    } catch (_) {}
  }

  /* ======================================================================
     微交互：首页模块折叠（默认精简）+ 点击/滚动音效 + 按压放大
     ====================================================================== */
  var HOME_FOLD_KEY = 'wisdom_home_folded_v1';
  var HOME_VISIBLE = 6;

  function readHomeFolded() {
    try { return localStorage.getItem(HOME_FOLD_KEY) !== '0'; } catch (_) { return true; }
  }
  function writeHomeFolded(folded) {
    try { localStorage.setItem(HOME_FOLD_KEY, folded ? '1' : '0'); } catch (_) {}
  }
  function homeGridCards() {
    var grid = document.querySelector('#view-today .bento-grid');
    if (!grid) return { grid: null, cards: [] };
    var cards = Array.prototype.slice.call(grid.children).filter(function (el) {
      return el && el.classList && (el.classList.contains('module-card') || el.classList.contains('flip-wrap'));
    });
    return { grid: grid, cards: cards };
  }
  function applyHomeFolding() {
    var r = homeGridCards();
    if (!r.grid) return;
    var cards = r.cards.filter(function (el) { return !el.classList.contains('wr-module-hidden'); });
    var folded = readHomeFolded();
    var hiddenCount = Math.max(0, cards.length - HOME_VISIBLE);
    cards.forEach(function (el) { el.classList.remove('wr-folded-hide'); });
    if (folded && hiddenCount > 0) {
      cards.slice(HOME_VISIBLE).forEach(function (el) { el.classList.add('wr-folded-hide'); });
    }
    var btn = document.getElementById('wr-home-fold-toggle');
    if (hiddenCount <= 0) {
      if (btn) btn.remove();
      return;
    }
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'wr-home-fold-toggle';
      btn.className = 'wr-home-fold-toggle';
      btn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var next = !readHomeFolded();
        writeHomeFolded(next);
        wrAudio.press();
        applyHomeFolding();
        if (!next) {
          var rr = homeGridCards();
          var firstHidden = rr.cards[HOME_VISIBLE];
          if (firstHidden && firstHidden.scrollIntoView) { try { firstHidden.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {} }
        }
      });
      r.grid.insertAdjacentElement('afterend', btn);
    }
    btn.textContent = folded ? ('展开更多 ' + hiddenCount + ' 个模块 ▾') : '收起模块 ▴';
    btn.classList.toggle('wr-expanded', !folded);
  }

  /* 轻量音效：尊重原站 soundEnabled 开关，音量刻意压低，避免打扰 */
  var wrAudio = (function () {
    var ctx = null;
    function soundOn() {
      try {
        var st = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}');
        return !st || st.soundEnabled !== false;
      } catch (_) { return true; }
    }
    function ensure() {
      if (!soundOn()) return null;
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        if (!ctx) ctx = new AC();
        if (ctx.state === 'suspended') ctx.resume();
        return ctx;
      } catch (_) { return null; }
    }
    function note(c, freq, start, dur, vol, type, endFreq) {
      try {
        var t = c.currentTime + start;
        var o = c.createOscillator(), g = c.createGain();
        o.type = type || 'sine';
        o.frequency.setValueAtTime(freq, t);
        if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(vol, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(c.destination);
        o.start(t); o.stop(t + dur + 0.04);
      } catch (_) {}
    }
    function tone(freq, start, dur, vol, type) {
      var c = ensure(); if (!c) return;
      note(c, freq, start, dur, vol, type, Math.max(40, freq * 0.86));
    }
    // 带一点泛音的双音，更接近「液态玻璃/风铃」的轻柔质感
    function chime(freq, vol) {
      var c = ensure(); if (!c) return;
      note(c, freq, 0, 0.32, vol, 'sine', freq * 0.995);
      note(c, freq * 2.01, 0, 0.22, vol * 0.26, 'sine');
      note(c, freq * 3.0, 0, 0.16, vol * 0.08, 'sine');
    }
    var rain = { src: null, gain: null };
    return {
      soundEnabled: function () { return soundOn(); },
      ambientRain: function (on) {
        try {
          if (!on) {
            if (rain.src) { try { rain.src.stop(); } catch (_) {} }
            rain.src = null; rain.gain = null;
            return false;
          }
          if (!soundOn()) return false;
          var c = ensure(); if (!c) return false;
          if (rain.src) return true;
          var bufferSize = c.sampleRate * 2;
          var buffer = c.createBuffer(1, bufferSize, c.sampleRate);
          var out = buffer.getChannelData(0);
          var b0 = 0, b1 = 0, b2 = 0;
          for (var i = 0; i < bufferSize; i++) {
            var white = Math.random() * 2 - 1;
            b0 = 0.99765 * b0 + white * 0.099046;
            b1 = 0.96300 * b1 + white * 0.296516;
            b2 = 0.57000 * b2 + white * 1.052691;
            out[i] = (b0 + b1 + b2 + white * 0.18) * 0.04;
          }
          var src = c.createBufferSource();
          src.buffer = buffer; src.loop = true;
          var filter = c.createBiquadFilter();
          filter.type = 'lowpass'; filter.frequency.value = 1100;
          var gain = c.createGain(); gain.gain.value = 0.3;
          src.connect(filter); filter.connect(gain); gain.connect(c.destination);
          src.start();
          rain.src = src; rain.gain = gain;
          return true;
        } catch (_) { return false; }
      },
      press: function () { tone(520, 0, 0.055, 0.013, 'triangle'); },
      click: function () { tone(760, 0, 0.07, 0.012, 'sine'); },
      open: function () {
        var c = ensure(); if (!c) return;
        note(c, 430, 0, 0.13, 0.012, 'sine', 640);
        note(c, 640, 0.055, 0.16, 0.008, 'sine');
      },
      close: function () { tone(340, 0, 0.08, 0.009, 'sine'); },
      success: function () {
        chime(659.25, 0.013);          // E5
        var c = ensure(); if (c) note(c, 987.77, 0.085, 0.28, 0.011, 'sine'); // B5
      },
      reminder: function () {
        var c = ensure(); if (!c) return;
        note(c, 523.25, 0, 0.4, 0.015, 'sine');
        note(c, 659.25, 0.14, 0.4, 0.012, 'sine');
        note(c, 783.99, 0.28, 0.5, 0.010, 'sine');
      },
      scrollTick: function () { tone(470, 0, 0.05, 0.009, 'triangle'); }
    };
  })();

  /* 环境光尘：随时间/心情变化的柔和漂浮光点（Canvas，本地合成、暂停于后台、尊重减弱动效） */
  function initAmbientMotes() {
    if (window.__wrAmbientMotes) return;
    window.__wrAmbientMotes = true;
    try {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      if (document.getElementById('wr-ambient-canvas')) return;
      var appShell = document.querySelector('.app-shell') || document.body;
      var canvas = document.createElement('canvas');
      canvas.id = 'wr-ambient-canvas';
      canvas.setAttribute('aria-hidden', 'true');
      document.body.insertBefore(canvas, appShell);
      var ctx = canvas.getContext('2d');
      if (!ctx) return;
      var DPR = Math.min(2, window.devicePixelRatio || 1);
      var W = 0, H = 0, particles = [], sprites = {}, currentPaletteKey = '';
      function paletteNow() {
        var mood = '';
        try {
          var st = D.loadState() || {};
          var today = occDateKey(new Date());
          mood = (st.moods && st.moods[today]) || '';
        } catch (_) {}
        var moodPalettes = {
          calm: ['#7dd3fc', '#a5b4fc', '#99f6e4'],
          energy: ['#fbbf24', '#fb923c', '#f472b6'],
          focus: ['#818cf8', '#38bdf8', '#c084fc'],
          sleepy: ['#93c5fd', '#c4b5fd', '#e0e7ff'],
          low: ['#a7b0c0', '#c4b5fd', '#93c5fd']
        };
        if (mood && moodPalettes[mood]) return { key: 'mood:' + mood, colors: moodPalettes[mood] };
        var h = new Date().getHours();
        if (h >= 5 && h < 10) return { key: 'dawn', colors: ['#fcd34d', '#fb923c', '#7dd3fc'] };
        if (h >= 10 && h < 17) return { key: 'day', colors: ['#38bdf8', '#818cf8', '#5eead4'] };
        if (h >= 17 && h < 21) return { key: 'sunset', colors: ['#c084fc', '#f472b6', '#fbbf24'] };
        return { key: 'night', colors: ['#818cf8', '#38bdf8', '#c4b5fd'] };
      }
      function makeSprite(color) {
        var sc = document.createElement('canvas');
        sc.width = 64; sc.height = 64;
        var g = sc.getContext('2d');
        var grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        grad.addColorStop(0, color);
        grad.addColorStop(0.35, color);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        g.globalAlpha = 1;
        g.fillStyle = grad;
        g.beginPath(); g.arc(32, 32, 32, 0, Math.PI * 2); g.fill();
        return sc;
      }
      function ensureSprites(pal) {
        if (currentPaletteKey === pal.key) return;
        currentPaletteKey = pal.key;
        sprites = {};
        pal.colors.forEach(function (c) { sprites[c] = makeSprite(c); });
      }
      function resize() {
        W = window.innerWidth || 1280; H = window.innerHeight || 800;
        canvas.width = Math.round(W * DPR);
        canvas.height = Math.round(H * DPR);
        canvas.style.width = W + 'px';
        canvas.style.height = H + 'px';
        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
        var want = Math.max(10, Math.min(18, Math.round(W / 95)));
        if (particles.length !== want) {
          particles = [];
          for (var i = 0; i < want; i++) {
            particles.push({
              x: Math.random() * W,
              y: Math.random() * H,
              r: 1.2 + Math.random() * 2.8,
              vy: 0.06 + Math.random() * 0.16,
              sway: 8 + Math.random() * 22,
              phase: Math.random() * Math.PI * 2,
              speed: 0.00035 + Math.random() * 0.00055,
              alpha: 0.16 + Math.random() * 0.22,
              colorIdx: i % 3
            });
          }
        }
      }
      var raf = null, lastTs = 0, pal = paletteNow();
      ensureSprites(pal);
      resize();
      window.__wrRefreshAmbientPalette = function () {
        try { var np = paletteNow(); if (np.key !== pal.key) { pal = np; ensureSprites(pal); } } catch (_) {}
      };
      var resizeTimer = null;
      window.addEventListener('resize', function () {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () { resize(); pal = paletteNow(); ensureSprites(pal); }, 160);
      });
      setInterval(function () {
        if (document.hidden) return;
        var np = paletteNow();
        if (np.key !== pal.key) { pal = np; ensureSprites(pal); }
      }, 6000);
      function draw(ts) {
        raf = requestAnimationFrame(draw);
        if (document.hidden) return;
        if (ts - lastTs < 33) return; // ~30fps，省电
        lastTs = ts;
        ctx.clearRect(0, 0, W, H);
        var colors = pal.colors;
        for (var i = 0; i < particles.length; i++) {
          var p = particles[i];
          p.y -= p.vy;
          if (p.y < -30) { p.y = H + 20; p.x = Math.random() * W; }
          var x = p.x + Math.sin(ts * p.speed + p.phase) * p.sway;
          var tw = 0.65 + 0.35 * Math.sin(ts * 0.0011 + p.phase * 2.2);
          var col = colors[p.colorIdx % colors.length];
          var spr = sprites[col];
          if (!spr) continue;
          var size = p.r * 8;
          ctx.globalAlpha = p.alpha * tw;
          ctx.drawImage(spr, x - size / 2, p.y - size / 2, size, size);
        }
        ctx.globalAlpha = 1;
      }
      raf = requestAnimationFrame(draw);
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden && !raf) raf = requestAnimationFrame(draw);
      });
    } catch (_) {}
  }

  function initMicroInteractions() {
    if (window.__wrMicroInteractions) return;
    window.__wrMicroInteractions = true;
    function pressCard(card, on) {
      if (!card) return;
      if (on) {
        if (card.dataset.wrOrigTransform == null) card.dataset.wrOrigTransform = card.style.transform || '';
        card.style.transform = 'perspective(900px) scale(1.022)';
        card.classList.add('wr-pressed');
      } else {
        card.classList.remove('wr-pressed');
        card.style.transform = card.dataset.wrOrigTransform || '';
        delete card.dataset.wrOrigTransform;
      }
    }
    function clearPressed() {
      document.querySelectorAll('.module-card.wr-pressed, .flip-wrap.wr-pressed').forEach(function (el) { pressCard(el, false); });
    }
    document.addEventListener('pointerdown', function (e) {
      try {
        if (!e.target || !e.target.closest) return;
        if (e.target.closest('input, textarea, select, [contenteditable], .wr-tbl-input, #pet-root')) return;
        var card = e.target.closest('.module-card') || e.target.closest('.flip-wrap');
        if (card) pressCard(card, true);
        if (e.target.closest('.module-card, .flip-wrap, .glass-btn, .mini-chip-btn, .dock-item, .filter-pill, .icon-pill-btn, .order-btn, .wr-home-fold-toggle')) {
          wrAudio.press();
        }
      } catch (_) {}
    }, true);
    document.addEventListener('pointerup', clearPressed, true);
    document.addEventListener('pointercancel', clearPressed, true);
    function spawnSparkles(x, y) {
      try {
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        var colors = ['#fbbf24', '#34d399', '#38bdf8', '#c084fc', '#f472b6'];
        var wrap = document.createElement('div');
        wrap.className = 'wr-sparkle-burst';
        wrap.style.left = x + 'px';
        wrap.style.top = y + 'px';
        for (var i = 0; i < 8; i++) {
          var s = document.createElement('i');
          var ang = (Math.PI * 2 / 8) * i + Math.random() * 0.5;
          var dist = 20 + Math.random() * 16;
          s.style.setProperty('--dx', (Math.cos(ang) * dist).toFixed(1) + 'px');
          s.style.setProperty('--dy', (Math.sin(ang) * dist).toFixed(1) + 'px');
          s.style.background = colors[i % colors.length];
          s.style.animationDelay = Math.round(Math.random() * 40) + 'ms';
          wrap.appendChild(s);
        }
        document.body.appendChild(wrap);
        setTimeout(function () { wrap.remove(); }, 800);
        try {
          var pb = document.getElementById('pet-body');
          if (pb) {
            pb.classList.add('wr-pet-cheer');
            setTimeout(function () { pb.classList.remove('wr-pet-cheer'); }, 720);
          }
        } catch (_) {}
      } catch (_) {}
    }
    document.addEventListener('click', function (e) {
      try {
        if (!e.target || !e.target.closest) return;
        if (e.target.closest('#sound-toggle-btn, #theme-toggle-btn, #pet-root, input, textarea, select, .wr-tbl-input')) return;
        var t = e.target;
        var sparkTarget = t.closest('[data-toggle-custom-task], [data-toggle-custom], [data-tl-toggle]');
        if (sparkTarget) {
          var wasDone = sparkTarget.classList.contains('checked') || sparkTarget.classList.contains('done-pill') || sparkTarget.getAttribute('aria-checked') === 'true';
          if (!wasDone) {
            var rect = sparkTarget.getBoundingClientRect();
            spawnSparkles(rect.left + rect.width / 2, rect.top + rect.height / 2);
          }
        }
        if (t.closest('[data-set-mood]')) {
          wrAudio.open();
          setTimeout(function () { try { if (window.__wrRefreshAmbientPalette) window.__wrRefreshAmbientPalette(); } catch (_) {} }, 40);
          return;
        }
        if (t.closest('[data-toggle-custom-task], [data-save-custom-record], [data-tl-toggle], [data-toggle-custom]')) {
          wrAudio.success(); return;
        }
        if (t.closest('#modal-close-btn, .wr-auth-close, .wr-hub-close, .wr-reminder-close, .wr-agent-close')) {
          wrAudio.close(); return;
        }
        if (t.closest('#main-stage .module-card[data-open-modal], #main-stage .flip-wrap [data-open-modal]')) {
          if (!t.closest('[data-wr-rec-btn], [data-toggle-custom], [data-move-module], .wr-module-collapse-btn')) wrAudio.open();
          return;
        }
        if (t.closest('.dock-item, .filter-pill, .glass-btn, .mini-chip-btn, .icon-pill-btn, .order-btn, .wr-home-fold-toggle, .wr-module-collapse-btn')) {
          wrAudio.click();
        }
      } catch (_) {}
    }, true);
    var lastScroll = 0;
    window.addEventListener('scroll', function () {
      var now = Date.now();
      if (now - lastScroll < 160) return;
      lastScroll = now;
      wrAudio.scrollTick();
    }, { passive: true });
  }

  /* 每个模块的独立「收起 / 显示」按钮 */
  var HIDDEN_MODULES_KEY = 'wisdom_hidden_modules_v1';
  function readHiddenModules() {
    try {
      var a = JSON.parse(localStorage.getItem(HIDDEN_MODULES_KEY) || '[]');
      return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string'; }) : [];
    } catch (_) { return []; }
  }
  function writeHiddenModules(a) {
    try { localStorage.setItem(HIDDEN_MODULES_KEY, JSON.stringify(a || [])); } catch (_) {}
  }
  function homeCellKey(el) {
    if (!el) return '';
    if (el.dataset && el.dataset.openModal) return el.dataset.openModal;
    var inner = el.querySelector ? el.querySelector('[data-open-modal]') : null;
    return (inner && inner.dataset && inner.dataset.openModal) || '';
  }
  function applyModuleCollapse() {
    var grid = document.querySelector('#view-today .bento-grid');
    if (!grid) return;
    var hidden = readHiddenModules();
    var hiddenSet = {};
    hidden.forEach(function (k) { hiddenSet[k] = true; });
    var cards = Array.prototype.slice.call(grid.children).filter(function (el) {
      return el && el.classList && (el.classList.contains('module-card') || el.classList.contains('flip-wrap'));
    });
    var hiddenCount = 0;
    cards.forEach(function (el) {
      var key = homeCellKey(el);
      if (!key) return;
      var header = el.querySelector('.card-header');
      if (header) {
        var btn = header.querySelector('.wr-module-collapse-btn');
        if (!btn) {
          btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'wr-module-collapse-btn';
          btn.innerHTML = '−';
          btn.title = '收起这个模块';
          btn.setAttribute('aria-label', '收起这个模块');
          btn.addEventListener('click', function (e) {
            e.preventDefault(); e.stopPropagation();
            var k = btn.dataset.wrHide;
            var list = readHiddenModules();
            if (list.indexOf(k) < 0) list.push(k);
            writeHiddenModules(list);
            wrAudio.press();
            applyModuleCollapse();
            applyHomeFolding();
            wrToast('已收起该模块，底部「显示已隐藏」可找回');
          });
          header.appendChild(btn);
        }
        btn.dataset.wrHide = key;
      }
      var isHidden = !!hiddenSet[key];
      el.classList.toggle('wr-module-hidden', isHidden);
      if (isHidden) hiddenCount++;
    });
    var restoreBtn = document.getElementById('wr-hidden-restore-btn');
    if (hiddenCount <= 0) {
      if (restoreBtn) restoreBtn.remove();
      return;
    }
    if (!restoreBtn) {
      restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.id = 'wr-hidden-restore-btn';
      restoreBtn.className = 'wr-home-fold-toggle wr-hidden-restore';
      restoreBtn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        writeHiddenModules([]);
        wrAudio.press();
        applyModuleCollapse();
        applyHomeFolding();
        wrToast('已显示全部模块');
      });
      grid.insertAdjacentElement('afterend', restoreBtn);
    }
    restoreBtn.textContent = '显示已隐藏的 ' + hiddenCount + ' 个模块';
  }

  /* 清空今日记录（保留职业、画像、自定义模块与台账、云端账号） */
  function clearTodayRecords(askConfirm) {
    if (askConfirm && !window.confirm('确定清空今日记录吗？将清除待办、备忘、服药计划、睡眠/饮食/运动/娱乐/生理期记录；职业、画像、自定义模块和工作台账保留。')) return false;
    try {
      var st = D.loadState() || {};
      st.tasks = [];
      st.memos = [];
      st.medicines = [];
      if (st.sleep && typeof st.sleep === 'object') st.sleep.logs = {};
      if (st.meals && typeof st.meals === 'object') st.meals.logs = {};
      if (st.fitness && typeof st.fitness === 'object') st.fitness.logs = {};
      if (st.sports && typeof st.sports === 'object') { st.sports.logs = {}; st.sports.runs = []; }
      if (st.entertainment && typeof st.entertainment === 'object') st.entertainment.logs = {};
      if (st.period && typeof st.period === 'object') {
        st.period.lastStartDate = null;
        st.period.painToday = 0;
        if (st.period.logs && typeof st.period.logs === 'object') st.period.logs = {};
      }
      st._wrEpoch = Math.max(Date.now(), (Number(st._wrEpoch) || 0) + 1);
      var serialized = JSON.stringify(st);
      try { localStorage.setItem(RESTORE_PENDING_KEY, serialized); } catch (_) {}
      D.saveState(st);
      wrToast('已清空今日记录，正在刷新…');
      reloadAfterSync(250);
      return true;
    } catch (_) { wrToast('清空失败，请重试'); return false; }
  }

  /* ======================================================================
     每日轻建议：仅基于本机今日数据的一条温和、可执行建议（纯本地规则，不联网不上传）
     + 本地反馈调整（有帮助 / 不太相关，仅存 localStorage，7 天短期生效）
     ====================================================================== */
  var DAILY_ADVICE_PREFS_KEY = 'wisdom_daily_advice_prefs_v1';
  var DAILY_ADVICE_STATE_KEY = 'wisdom_daily_advice_state_v1';
  var DAILY_ADVICE_FEEDBACK_KEY = 'wisdom_daily_advice_feedback_v1';
  var DAILY_ADVICE_FEEDBACK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  function readDailyAdvicePrefs() {
    try {
      var p = JSON.parse(localStorage.getItem(DAILY_ADVICE_PREFS_KEY) || '{}');
      return { enabled: !(p && p.enabled === false) };
    } catch (_) { return { enabled: true }; }
  }
  function writeDailyAdvicePrefs(p) {
    try { localStorage.setItem(DAILY_ADVICE_PREFS_KEY, JSON.stringify({ enabled: !!(p && p.enabled) })); } catch (_) {}
  }
  function readDailyAdviceDay(today) {
    try {
      var s = JSON.parse(localStorage.getItem(DAILY_ADVICE_STATE_KEY) || '{}');
      if (!s || s.date !== today) return { date: today, ignored: false, collapsed: false };
      return { date: today, ignored: s.ignored === true, collapsed: s.collapsed === true };
    } catch (_) { return { date: today, ignored: false, collapsed: false }; }
  }
  function writeDailyAdviceDay(d) {
    try {
      localStorage.setItem(DAILY_ADVICE_STATE_KEY, JSON.stringify({
        date: String(d && d.date || occDateKey(new Date())),
        ignored: !!(d && d.ignored),
        collapsed: !!(d && d.collapsed)
      }));
    } catch (_) {}
  }
  function readDailyAdviceFeedback() {
    try {
      var o = JSON.parse(localStorage.getItem(DAILY_ADVICE_FEEDBACK_KEY) || '{}');
      if (!o || typeof o !== 'object' || Array.isArray(o)) return { kinds: {} };
      if (!o.kinds || typeof o.kinds !== 'object' || Array.isArray(o.kinds)) o.kinds = {};
      return o;
    } catch (_) { return { kinds: {} }; }
  }
  function writeDailyAdviceFeedback(fb) {
    try { localStorage.setItem(DAILY_ADVICE_FEEDBACK_KEY, JSON.stringify(fb || { kinds: {} })); } catch (_) {}
  }
  function setDailyAdviceFeedback(kind, action) {
    if (!kind) return;
    var fb = readDailyAdviceFeedback();
    var e = fb.kinds[kind] && typeof fb.kinds[kind] === 'object' ? fb.kinds[kind] : { helpful: 0, irrelevant: 0 };
    if (action === 'helpful') e.helpful = (Number(e.helpful) || 0) + 1;
    else e.irrelevant = (Number(e.irrelevant) || 0) + 1;
    e.lastAction = action === 'helpful' ? 'helpful' : 'irrelevant';
    e.lastAt = Date.now();
    fb.kinds[kind] = e;
    fb.updatedAt = Date.now();
    writeDailyAdviceFeedback(fb);
  }
  function getRecentAdviceFeedbackAction(fb, kind) {
    var e = fb && fb.kinds ? fb.kinds[kind] : null;
    if (!e || (e.lastAction !== 'helpful' && e.lastAction !== 'irrelevant')) return '';
    if (Date.now() - Number(e.lastAt || 0) > DAILY_ADVICE_FEEDBACK_TTL_MS) return '';
    return e.lastAction;
  }
  function updateDailyAdviceSettingUi() {
    var btn = document.getElementById('wr-settings-advice-toggle');
    var sub = document.getElementById('wr-advice-setting-sub');
    var prefs = readDailyAdvicePrefs();
    if (btn) btn.textContent = prefs.enabled ? '已开启 · 点击关闭' : '已关闭 · 点击开启';
    if (sub) sub.textContent = prefs.enabled
      ? '根据本机今日数据展示一条轻量建议，仅本地生成、不联网不上传'
      : '已关闭：首页不会显示每日轻建议，随时可点击开启';
  }
  // 仅整理本机真实数据中可用于建议的候选项（按默认优先级顺序），不做任何推测
  function buildDailyAdviceCandidates(st) {
    st = st || {};
    var now = new Date();
    var today = occDateKey(now);
    var out = [];
    // 1) 未完成待办（最高优先级，明确引用真实待办与数量）
    var tasks = Array.isArray(st.tasks) ? st.tasks.filter(function (t) { return t && !t.done; }) : [];
    if (tasks.length) {
      var scored = tasks.map(function (t, idx) {
        var due = t.dueAt ? new Date(t.dueAt) : null;
        var hasDue = !!(due && !isNaN(due.getTime()));
        var overdue = hasDue && due.getTime() < now.getTime();
        var dueToday = hasDue && occDateKey(due) === today;
        var rank = overdue ? 0 : (dueToday ? 1 : (hasDue ? 2 : 3));
        return { t: t, idx: idx, due: due, hasDue: hasDue, overdue: overdue, dueToday: dueToday, rank: rank, pri: Number(t.priority) || 3 };
      });
      scored.sort(function (a, b) {
        if (a.rank !== b.rank) return a.rank - b.rank;
        if (a.hasDue && b.hasDue && a.due.getTime() !== b.due.getTime()) return a.due.getTime() - b.due.getTime();
        if (a.pri !== b.pri) return a.pri - b.pri;
        return a.idx - b.idx;
      });
      var pick = scored[0];
      var title = String(pick.t.title || '这件待办').trim() || '这件待办';
      var overdueCount = scored.filter(function (x) { return x.overdue; }).length;
      if (pick.overdue) {
        out.push({
          kind: 'tasks',
          text: '先花 5 分钟处理已过截止的「' + title + '」，做完记得在首页勾选完成。',
          basis: '根据你今天未完成的 ' + tasks.length + ' 项待办' + (overdueCount === 1 ? '（其中 1 项已过截止时间）' : '（其中 ' + overdueCount + ' 项已过截止时间）')
        });
      } else if (pick.dueToday) {
        var hh = String(pick.due.getHours()).padStart(2, '0');
        var mm = String(pick.due.getMinutes()).padStart(2, '0');
        out.push({
          kind: 'tasks',
          text: '先推进「' + title + '」：它今天 ' + hh + ':' + mm + ' 截止，先做 10 分钟也算前进。',
          basis: '根据你今天未完成的 ' + tasks.length + ' 项待办与截止时间'
        });
      } else {
        out.push({
          kind: 'tasks',
          text: '先挑一件最小的待办开始，比如「' + title + '」，做 5 分钟就好。',
          basis: '根据你今天未完成的 ' + tasks.length + ' 项待办'
        });
      }
    }
    // 2) 今日服药计划中尚未打卡的一项
    var meds = Array.isArray(st.medicines) ? st.medicines : [];
    for (var mi = 0; mi < meds.length; mi++) {
      var med = meds[mi];
      if (med && med.name && !(med.takenDates && med.takenDates[today])) {
        out.push({
          kind: 'medicine',
          text: '今天的「' + String(med.name).trim() + '」还没打卡，到时间的话记得按计划服用。',
          basis: '根据今天的服药计划' + (med.time ? '（' + String(med.time).slice(0, 5) + '）' : '')
        });
        break;
      }
    }
    // 3) 今日课表
    var wk = st.work && typeof st.work === 'object' ? st.work : {};
    var slots = Array.isArray(wk.slots) ? wk.slots : [];
    if (slots.length) {
      var weekday = now.getDay() === 0 ? 7 : now.getDay();
      var weekNum = Number(wk.weekNumber) || 1;
      var todaySlots = slots.filter(function (sl) {
        return sl && Number(sl.weekday) === weekday && courseOccurs(sl.weeks, weekNum);
      });
      if (todaySlots.length) {
        var starts = Array.isArray(wk.periodStarts) ? wk.periodStarts : [];
        var firstSlot = todaySlots[0];
        var startTime = starts[Math.max(0, (Number(firstSlot.startPeriod) || 1) - 1)] || '';
        out.push({
          kind: 'course',
          text: '今天' + (startTime ? ' ' + startTime : '') + ' 有课「' + String(firstSlot.name || '课程').trim() + '」，上课前提前 5 分钟整理好资料。',
          basis: '根据今天的课表'
        });
      }
    }
    // 4) 今日尚未打卡/记录的自定义模块
    var cms = Array.isArray(st.customModules) ? st.customModules : [];
    for (var ci = 0; ci < cms.length; ci++) {
      var cm = cms[ci];
      if (!cm || !cm.name) continue;
      var checkedToday = !!(cm.checkIns && cm.checkIns[today]);
      var recordedToday = !!(cm.records && cm.records[today]);
      if (!checkedToday && !recordedToday) {
        out.push({
          kind: 'custom',
          text: '今天还没打卡「' + String(cm.name).trim() + '」，花 2 分钟记一笔也算完成。',
          basis: '根据你的自定义模块记录'
        });
        break;
      }
    }
    // 5) 昨晚记录睡眠偏少
    var sleepLogs = st.sleep && st.sleep.logs && typeof st.sleep.logs === 'object' ? st.sleep.logs : {};
    var sleepToday = sleepLogs[today];
    if (sleepToday && sleepToday.hours != null && Number(sleepToday.hours) > 0 && Number(sleepToday.hours) < 6.5) {
      var hrs = Number(sleepToday.hours);
      out.push({
        kind: 'sleep',
        text: '昨晚记录了 ' + hrs + ' 小时睡眠，今天可以找空隙闭眼休息 10 分钟，今晚早点放下手机。',
        basis: '根据你记录的昨晚睡眠 ' + hrs + ' 小时'
      });
    }
    // 6) 今日情绪偏低/犯困
    var mood = st.moods && st.moods[today];
    if (mood === 'low' || mood === 'sleepy') {
      var moodLabel = mood === 'low' ? '低落' : '犯困';
      out.push({
        kind: 'mood',
        text: '今天状态是「' + moodLabel + '」，先喝口水、看看远处缓 3 分钟，再选一件最小的事开始就好。',
        basis: '根据你今天记录的心情「' + moodLabel + '」'
      });
    }
    if (!out.length) {
      out.push({
        kind: 'neutral',
        text: '今天还没有可参考的待办或记录。想开始的话，可以先写下一件最小的事。',
        basis: '数据不足 · 仅基于本机今日数据'
      });
    }
    return out;
  }
  // 根据用户明确的本机反馈选择候选：不太相关(7天内)跳过该类；有帮助(7天内)优先该类
  function pickDailyAdvice(st, fb) {
    var candidates = buildDailyAdviceCandidates(st);
    if (!candidates.length) return null;
    if (candidates[0].kind === 'neutral') return candidates[0];
    var available = candidates.filter(function (c) {
      return getRecentAdviceFeedbackAction(fb, c.kind) !== 'irrelevant';
    });
    if (!available.length) {
      return {
        kind: 'muted',
        text: '今天先不主动给出建议；你可以在首页按自己的节奏安排。',
        basis: '根据你近期对建议的反馈（仅本机记录，可在设置中清除反馈）'
      };
    }
    var helpful = available.find(function (c) {
      return getRecentAdviceFeedbackAction(fb, c.kind) === 'helpful';
    });
    return helpful || available[0];
  }
  function computeDailyAdviceDataSig(st) {
    try {
      st = st || {};
      var now = new Date();
      var today = occDateKey(now);
      var wk = st.work && typeof st.work === 'object' ? st.work : {};
      var sleepLogs = st.sleep && st.sleep.logs && typeof st.sleep.logs === 'object' ? st.sleep.logs : {};
      var weekday = now.getDay() === 0 ? 7 : now.getDay();
      var payload = {
        tasks: (Array.isArray(st.tasks) ? st.tasks : []).filter(function (t) { return t && !t.done; }).map(function (t) { return [t.id || '', t.title || '', t.dueAt || null, t.priority || null]; }),
        meds: (Array.isArray(st.medicines) ? st.medicines : []).map(function (m) { return [m && m.name || '', m && m.time || '', !!(m && m.takenDates && m.takenDates[today])]; }),
        work: {
          weekday: weekday,
          weekNumber: Number(wk.weekNumber) || 1,
          starts: Array.isArray(wk.periodStarts) ? wk.periodStarts : [],
          slots: (Array.isArray(wk.slots) ? wk.slots : []).map(function (sl) { return [sl && sl.name || '', sl && sl.weekday || null, sl && sl.startPeriod || null, sl && sl.endPeriod || null, sl && sl.weeks || '']; })
        },
        cms: (Array.isArray(st.customModules) ? st.customModules : []).filter(function (c) { return !(c && c.insightsConfig && c.insightsConfig.allowXiaoZhi === false); }).map(function (c) { return [c && c.id || '', c && c.name || '', !!(c && c.checkIns && c.checkIns[today]), !!(c && c.records && c.records[today])]; }),
        sleep: sleepLogs[today] ? Number(sleepLogs[today].hours) || null : null,
        mood: st.moods && st.moods[today] || ''
      };
      return JSON.stringify(payload);
    } catch (_) { return ''; }
  }
  function renderDailyAdvice(force) {
    try {
      var view = document.getElementById('view-today');
      var hero = view ? view.querySelector('.hero-grid') : null;
      var existing = document.getElementById('wr-daily-advice');
      if (!hero) { if (existing) existing.remove(); return; }
      var prefs = readDailyAdvicePrefs();
      if (!prefs.enabled) { if (existing) existing.remove(); return; }
      var today = occDateKey(new Date());
      var day = readDailyAdviceDay(today);
      if (day.ignored) { if (existing) existing.remove(); return; }
      var st = getStateSafe() || {};
      var dataSig = computeDailyAdviceDataSig(st);
      var advice;
      // 同一张卡片在数据未变化时复用已选建议（反馈/收起/展开不会自动换掉当前建议）；刷新或今天视图重绘后应用反馈
      if (!force && existing && existing.isConnected && existing.dataset.wrDay === today && existing.dataset.wrDataSig === dataSig && existing.dataset.wrKind) {
        advice = { kind: existing.dataset.wrKind, text: existing.dataset.wrText || '', basis: existing.dataset.wrBasis || '' };
      } else {
        advice = pickDailyAdvice(st, readDailyAdviceFeedback());
        if (!advice) { if (existing) existing.remove(); return; }
      }
      var fb = readDailyAdviceFeedback();
      var fbAction = getRecentAdviceFeedbackAction(fb, advice.kind);
      var fbStatus = fbAction === 'helpful' ? '已记录：有帮助（仅保存在本机）' : (fbAction === 'irrelevant' ? '已记录：不太相关（7 天内会减少这类建议）' : '');
      var sig = [today, day.collapsed ? 'c' : 'o', advice.kind, advice.text, advice.basis, fbAction].join('|');
      if (existing && existing.isConnected && existing.dataset.wrSig === sig) return;
      var el = existing || document.createElement('section');
      el.id = 'wr-daily-advice';
      el.className = 'glass-card wr-daily-advice';
      el.dataset.wrSig = sig;
      el.dataset.wrDay = today;
      el.dataset.wrKind = advice.kind;
      el.dataset.wrText = advice.text;
      el.dataset.wrBasis = advice.basis;
      el.dataset.wrDataSig = dataSig;
      el.setAttribute('aria-label', '每日轻建议');
      if (day.collapsed) {
        el.innerHTML =
          '<div class="wr-daily-advice-collapsed">' +
            '<span class="wr-daily-advice-collapsed-label">🌤️ 每日轻建议已收起</span>' +
            '<button type="button" class="mini-chip-btn wr-daily-advice-btn" id="wr-daily-advice-expand">展开</button>' +
          '</div>';
        var expandBtn = el.querySelector('#wr-daily-advice-expand');
        if (expandBtn) expandBtn.addEventListener('click', function (e) {
          e.preventDefault(); e.stopPropagation();
          var d = readDailyAdviceDay(occDateKey(new Date()));
          d.collapsed = false;
          writeDailyAdviceDay(d);
          renderDailyAdvice();
          wrToast('已展开今日轻建议');
        });
      } else {
        var helpfulActive = fbAction === 'helpful';
        var irrelevantActive = fbAction === 'irrelevant';
        el.innerHTML =
          '<div class="wr-daily-advice-head">' +
            '<div class="wr-daily-advice-title-wrap">' +
              '<span class="wr-daily-advice-icon" aria-hidden="true">🌤️</span>' +
              '<div class="wr-daily-advice-title-block">' +
                '<div class="wr-daily-advice-title">每日轻建议</div>' +
                '<div class="wr-daily-advice-basis">' + wrEsc(advice.basis) + '</div>' +
              '</div>' +
            '</div>' +
            '<div class="wr-daily-advice-actions">' +
              '<button type="button" class="mini-chip-btn wr-daily-advice-btn" id="wr-daily-advice-collapse" title="暂时收起这条建议">收起</button>' +
              '<button type="button" class="mini-chip-btn wr-daily-advice-btn" id="wr-daily-advice-ignore" title="今天不再显示这条建议">忽略</button>' +
            '</div>' +
          '</div>' +
          '<div class="wr-daily-advice-text">' + wrEsc(advice.text) + '</div>' +
          '<div class="wr-daily-advice-feedback">' +
            '<span class="wr-daily-advice-feedback-label">这条建议有帮助吗？</span>' +
            '<div class="wr-daily-advice-feedback-actions">' +
              '<button type="button" class="mini-chip-btn wr-daily-advice-fb-btn' + (helpfulActive ? ' active' : '') + '" data-wr-advice-feedback="helpful" aria-pressed="' + (helpfulActive ? 'true' : 'false') + '">👍 有帮助</button>' +
              '<button type="button" class="mini-chip-btn wr-daily-advice-fb-btn' + (irrelevantActive ? ' active' : '') + '" data-wr-advice-feedback="irrelevant" aria-pressed="' + (irrelevantActive ? 'true' : 'false') + '">👎 不太相关</button>' +
            '</div>' +
            (fbStatus ? '<span class="wr-daily-advice-feedback-status" id="wr-daily-advice-feedback-status">' + wrEsc(fbStatus) + '</span>' : '') +
          '</div>';
        var collapseBtn = el.querySelector('#wr-daily-advice-collapse');
        if (collapseBtn) collapseBtn.addEventListener('click', function (e) {
          e.preventDefault(); e.stopPropagation();
          var d = readDailyAdviceDay(occDateKey(new Date()));
          d.collapsed = true;
          writeDailyAdviceDay(d);
          renderDailyAdvice();
          wrToast('已收起今日轻建议，点「展开」可再看');
        });
        var ignoreBtn = el.querySelector('#wr-daily-advice-ignore');
        if (ignoreBtn) ignoreBtn.addEventListener('click', function (e) {
          e.preventDefault(); e.stopPropagation();
          var d = readDailyAdviceDay(occDateKey(new Date()));
          d.ignored = true;
          d.collapsed = false;
          writeDailyAdviceDay(d);
          renderDailyAdvice();
          wrToast('今天不再显示这条建议（不会上传任何数据）');
        });
        el.querySelectorAll('[data-wr-advice-feedback]').forEach(function (btn) {
          btn.addEventListener('click', function (e) {
            e.preventDefault(); e.stopPropagation();
            var action = btn.dataset.wrAdviceFeedback === 'irrelevant' ? 'irrelevant' : 'helpful';
            setDailyAdviceFeedback(advice.kind, action);
            renderDailyAdvice();
            wrToast(action === 'helpful' ? '已记录：有帮助（仅保存在本机）' : '已记录：不太相关，之后会减少这类建议（仅保存在本机）');
          });
        });
      }
      if (!el.isConnected) {
        hero.insertAdjacentElement('afterend', el);
      }
    } catch (_) {}
  }

  /* ======================================================================
     一句话记录 → 待办草案（生成草案不写入；用户确认后一次性写入；可精确撤销）
     ====================================================================== */
  var QC_INPUT_KEY = 'wisdom_qc_input_draft_v1';
  var QC_UNDO_KEY = 'wisdom_qc_undo_v1';
  var QC_PENDING_DRAFT_KEY = 'wisdom_qc_pending_draft_v1';
  var QC_UNDO_TTL_MS = 30 * 60 * 1000;
  var QC_TYPE_LABELS = { todo: '待办', event: '日程', memo: '备忘', reminder: '提醒', expense: '消费', fitness: '运动', meal: '饮食', water: '喝水', sleep: '睡眠', mood: '心情', inspiration: '灵感', study: '学习计划', inbox: '待整理' };
  var QC_TYPE_ICONS = { todo: '✅', event: '📅', memo: '📝', reminder: '⏰', expense: '💰', fitness: '🏃', meal: '🍱', water: '💧', sleep: '😴', mood: '😊', inspiration: '✨', study: '📚', inbox: '📥' };
  var QC_TYPE_DEST = { todo: '待办', event: '日程', memo: '备忘', reminder: '提醒', expense: '消费记录', fitness: '运动记录', meal: '饮食记录', water: '喝水记录', sleep: '睡眠记录', mood: '心情记录', inspiration: '备忘 · 灵感', study: '学习计划', inbox: '待整理收件箱' };
  var QC_TYPE_ORDER = ['todo', 'event', 'expense', 'memo', 'reminder', 'fitness', 'meal', 'water', 'sleep', 'mood', 'inspiration', 'study', 'inbox'];
  var qcState = {
    version: 0,
    text: '',
    loading: false,
    confirming: false,
    undoing: false,
    needLogin: false,
    pendingLogin: false,
    loginTimer: null,
    error: '',
    notice: '',
    unsupported: '',
    draft: null,
    confirmedBatches: {},
    lastUndo: null,
    lastCreatedTypes: [],
    genSeq: 0,
    genController: null,
    inboxItemId: ''
  };
  function qcOwnerKey() {
    try {
      if (!getToken()) return '__local__';
      return String(getAuthEmail() || 'account').trim().toLowerCase() || 'account';
    } catch (_) { return '__local__'; }
  }
  function qcCancelPendingGeneration() {
    qcState.genSeq = (Number(qcState.genSeq) || 0) + 1;
    if (qcState.genController) { try { qcState.genController.abort(); } catch (_) {} qcState.genController = null; }
    qcState.loading = false;
  }

  // task-023：快记输入与草稿按当前身份分键保存，切换账号后互不串用（本地身份沿用旧键兼容已有数据）
  function qcScopedKey(base) {
    var owner = qcOwnerKey();
    return owner === '__local__' ? base : (base + '::' + owner);
  }
  function qcSaveInput(text) {
    try {
      var key = qcScopedKey(QC_INPUT_KEY);
      if (text) localStorage.setItem(key, String(text).slice(0, 500));
      else localStorage.removeItem(key);
    } catch (_) {}
  }
  function qcPersistDraft() {
    try {
      var key = qcScopedKey(QC_PENDING_DRAFT_KEY);
      if (qcState.draft && Array.isArray(qcState.draft.items) && qcState.draft.items.length) {
        localStorage.setItem(key, JSON.stringify({ text: qcState.text || '', draft: qcState.draft, savedAt: Date.now(), owner: qcOwnerKey() }));
      } else {
        localStorage.removeItem(key);
      }
    } catch (_) {}
  }
  function qcReadUndo() {
    try {
      var raw = localStorage.getItem(QC_UNDO_KEY);
      if (!raw) return null;
      var u = JSON.parse(raw);
      if (!u || typeof u !== 'object') return null;
      var created = Array.isArray(u.created) ? u.created.filter(function (x) { return x && x.type && x.id; }) : [];
      var taskIds = Array.isArray(u.taskIds) ? u.taskIds : [];
      var modified = Array.isArray(u.modified) ? u.modified.filter(function (x) { return x && x.type && x.id; }) : [];
      if (!created.length && !taskIds.length && !modified.length) return null;
      if (Date.now() - Number(u.at || 0) > QC_UNDO_TTL_MS) { localStorage.removeItem(QC_UNDO_KEY); return null; }
      if (!u.owner) u.owner = '__local__';
      if (u.owner !== qcOwnerKey()) return null;
      if (!created.length && taskIds.length) {
        created = taskIds.map(function (id) { return { type: 'task', id: id }; });
        u.created = created;
      }
      return u;
    } catch (_) { return null; }
  }
  function qcWriteUndo(u) {
    try {
      if (u) { if (!u.owner) u.owner = qcOwnerKey(); localStorage.setItem(QC_UNDO_KEY, JSON.stringify(u)); }
      else localStorage.removeItem(QC_UNDO_KEY);
    } catch (_) {}
  }
  function hydrateQuickCaptureState() {
    try {
      qcState.text = '';
      qcState.draft = null;
      var inKey = qcScopedKey(QC_INPUT_KEY);
      var drKey = qcScopedKey(QC_PENDING_DRAFT_KEY);
      var saved = localStorage.getItem(inKey);
      if (saved && typeof saved === 'string') qcState.text = saved.slice(0, 500);
      var rawDraft = localStorage.getItem(drKey);
      if (rawDraft) {
        var pd = JSON.parse(rawDraft);
        if (pd && pd.draft && Array.isArray(pd.draft.items) && pd.draft.items.length) {
          if (pd.owner && pd.owner !== qcOwnerKey()) localStorage.removeItem(drKey);
          else {
            qcState.draft = pd.draft;
            if (pd.text && !qcState.text) qcState.text = String(pd.text).slice(0, 500);
          }
        } else localStorage.removeItem(drKey);
      }
      qcState.lastUndo = qcReadUndo();
      qcState._ownerSeen = qcOwnerKey();
    } catch (_) {}
  }
  function qcNewBatchId() {
    return 'qc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }
  function qcComputeClientDueAt(date, time) {
    if (!date) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date));
    if (!m) return null;
    var hh = 23, mm = 59;
    if (time) {
      var tm = /^(\d{2}):(\d{2})$/.exec(String(time));
      if (!tm) return null;
      hh = Number(tm[1]);
      mm = Number(tm[2]);
    }
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hh, mm, 0, 0);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  function qcFindItem(id) {
    var items = qcState.draft && Array.isArray(qcState.draft.items) ? qcState.draft.items : [];
    for (var i = 0; i < items.length; i++) if (items[i].draft_id === id) return items[i];
    return null;
  }
  function qcIsPendingItem(it) {
    if (!it || !it.include) return false;
    return !!it.needs_confirmation && !it.user_confirmed;
  }
  function qcUnresolvedItems() {
    var items = qcState.draft && Array.isArray(qcState.draft.items) ? qcState.draft.items : [];
    return items.filter(qcIsPendingItem);
  }
  function qcIncludedCount() {
    var items = qcState.draft && Array.isArray(qcState.draft.items) ? qcState.draft.items : [];
    return items.filter(function (x) { return x && x.include; }).length;
  }
  function qcNeedsClarify() {
    return qcUnresolvedItems().length > 0;
  }
  function qcRefreshControls() {
    var root = document.getElementById('wr-quick-capture');
    if (!root) return;
    var unresolved = qcUnresolvedItems();
    var need = unresolved.length > 0;
    var count = qcIncludedCount();
    var btn = root.querySelector('#wr-qc-confirm');
    if (btn) {
      btn.disabled = !!(need || qcState.confirming || !count);
      btn.textContent = need ? ('还有 ' + unresolved.length + ' 项时间待确认') : (qcState.confirming ? '保存中…' : ('保存 ' + count + ' 项'));
      btn.classList.toggle('wr-qc-confirm-disabled', !!need);
    }
    var banner = root.querySelector('#wr-qc-clarify');
    if (banner) banner.classList.toggle('wr-qc-hidden', !need);
  }
  function qcTimeRangeText(it) {
    if (!it.start_time) return '';
    if (it.type === 'event' && it.end_time) return it.start_time + '–' + it.end_time + (it.end_time <= it.start_time ? '（次日）' : '');
    return it.start_time;
  }
  function qcConflictHtml(it) {
    if (!Array.isArray(it.conflicts) || !it.conflicts.length) return '';
    return '<div class="wr-qc-conflicts" role="note">' + it.conflicts.map(function (c) {
      function hm(iso) { var d = new Date(iso); if (isNaN(d.getTime())) return ''; return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
      var range = hm(c.overlap_start) + '–' + hm(c.overlap_end);
      return '<div class="wr-qc-conflict">⚠ 与' + (c.with === 'draft' ? '本草案' : '已有' + (c.source || '日程')) + '《' + wrEsc(c.title) + '》时间冲突：' + wrEsc(range) + '</div>';
    }).join('') + '</div>';
  }
  function qcItemFieldsHtml(it, idx) {
    var id = wrEsc(it.draft_id);
    var titleLabel = it.type === 'expense' ? '用途 / 标题' : (it.type === 'memo' ? '标题' : '标题');
    function dateTimeRow(showEnd) {
      var html = '<div class="wr-qc-datetime-row">' +
        '<div class="wr-qc-dt-col"><label class="wr-qc-field-label" for="wr-qc-date-' + idx + '">日期' + (it.type === 'event' || it.type === 'reminder' ? '（必填）' : '（可选）') + '</label>' +
          '<input id="wr-qc-date-' + idx + '" type="date" class="wr-auth-input wr-qc-date-input" data-qc-field="date" data-qc-id="' + id + '" value="' + wrEsc(it.date || '') + '"></div>' +
        '<div class="wr-qc-dt-col"><label class="wr-qc-field-label" for="wr-qc-time-' + idx + '">' + (it.type === 'reminder' ? '提醒时间' : (showEnd ? '开始时间' : '时间')) + (it.type === 'event' || it.type === 'reminder' ? '（必填）' : '（可选）') + '</label>' +
          '<input id="wr-qc-time-' + idx + '" type="time" class="wr-auth-input wr-qc-time-input" data-qc-field="start_time" data-qc-id="' + id + '" value="' + wrEsc(it.start_time || '') + '"></div>';
      if (showEnd) {
        html += '<div class="wr-qc-dt-col"><label class="wr-qc-field-label" for="wr-qc-end-' + idx + '">结束时间（可选，早于开始视为次日）</label>' +
          '<input id="wr-qc-end-' + idx + '" type="time" class="wr-auth-input wr-qc-time-input" data-qc-field="end_time" data-qc-id="' + id + '" value="' + wrEsc(it.end_time || '') + '"></div>';
      }
      html += '</div>';
      return html;
    }
    var html = '<label class="wr-qc-field-label" for="wr-qc-title-' + idx + '">' + titleLabel + '</label>' +
      '<input id="wr-qc-title-' + idx + '" type="text" class="wr-auth-input wr-qc-input-title" maxlength="80" data-qc-field="title" data-qc-id="' + id + '" value="' + wrEsc(it.title || '') + '" placeholder="' + wrEsc(QC_TYPE_LABELS[it.type] + '标题') + '">';
    if (it.type === 'event') html += dateTimeRow(true);
    else if (it.type === 'reminder') html += dateTimeRow(false);
    else if (it.type === 'expense') {
      html += '<div class="wr-qc-datetime-row">' +
        '<div class="wr-qc-dt-col"><label class="wr-qc-field-label" for="wr-qc-amount-' + idx + '">金额</label><input id="wr-qc-amount-' + idx + '" type="number" min="0.01" step="0.01" class="wr-auth-input" data-qc-field="amount" data-qc-id="' + id + '" value="' + wrEsc(it.amount == null ? '' : it.amount) + '"></div>' +
        '<div class="wr-qc-dt-col"><label class="wr-qc-field-label" for="wr-qc-currency-' + idx + '">币种</label><select id="wr-qc-currency-' + idx + '" class="wr-auth-input" data-qc-field="currency" data-qc-id="' + id + '">' +
          ['CNY', 'USD', 'EUR', 'JPY', 'HKD', 'GBP'].map(function (c) { return '<option value="' + c + '"' + ((it.currency || 'CNY') === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></div>' +
        '<div class="wr-qc-dt-col"><label class="wr-qc-field-label" for="wr-qc-cat-' + idx + '">分类</label><input id="wr-qc-cat-' + idx + '" type="text" class="wr-auth-input" maxlength="20" data-qc-field="category" data-qc-id="' + id + '" value="' + wrEsc(it.category || '') + '" placeholder="餐饮/交通/购物"></div>' +
      '</div>' + dateTimeRow(false);
    } else {
      html += dateTimeRow(false);
    }
    if (it.type === 'memo' || it.type === 'inspiration') {
      html += '<label class="wr-qc-field-label" for="wr-qc-content-' + idx + '">内容（可选）</label>' +
        '<textarea id="wr-qc-content-' + idx + '" class="wr-auth-input wr-qc-memo-content" rows="2" maxlength="300" data-qc-field="content" data-qc-id="' + id + '" placeholder="备忘正文">' + wrEsc(it.content || '') + '</textarea>';
    }
    return html;
  }
  function qcDraftHtml() {
    if (qcState.unsupported) {
      return '<div class="wr-qc-unsupported" role="status">' +
        '<div class="wr-qc-unsupported-title">暂不支持这类记录</div>' +
        '<div class="wr-qc-unsupported-text">' + wrEsc(qcState.unsupported) + '</div>' +
      '</div>';
    }
    var d = qcState.draft;
    if (!d || !Array.isArray(d.items) || !d.items.length) return '';
    var unresolved = qcUnresolvedItems();
    var need = unresolved.length > 0;
    var itemsHtml = d.items.map(function (it, idx) {
      var pending = qcIsPendingItem(it);
      var unc = Array.isArray(it.uncertainties) && it.uncertainties.length
        ? '<div class="wr-qc-uncertain">' + it.uncertainties.map(function (u) { return '<span class="wr-qc-uncertain-tag">' + wrEsc(u) + '</span>'; }).join('') + '</div>'
        : '';
      var failed = it.lastError ? '<div class="wr-qc-item-error" role="alert">未写入：' + wrEsc(it.lastError) + '</div>' : '';
      var typeOpts = QC_TYPE_ORDER.map(function (tp) {
        return '<option value="' + tp + '"' + (it.type === tp ? ' selected' : '') + '>' + wrEsc(QC_TYPE_LABELS[tp]) + '</option>';
      }).join('');
      var timeStatus = '';
      if (it.type === 'event' || it.type === 'reminder') timeStatus = (it.date && it.start_time) ? (it.date + ' ' + qcTimeRangeText(it)) : '时间缺失（待确认）';
      else if (it.type === 'expense') timeStatus = (it.amount != null && Number(it.amount) > 0) ? ('金额 ' + it.amount + ' ' + (it.currency || 'CNY')) : '金额缺失';
      else if (it.type === 'todo') timeStatus = it.date ? ('截止 ' + it.date + (it.start_time ? ' ' + it.start_time : '')) : '未设置截止时间';
      else if (it.type === 'fitness' || it.type === 'meal' || it.type === 'water' || it.type === 'sleep' || it.type === 'mood') timeStatus = '今日记录 · ' + (it.date || '');
      else if (it.type === 'study') timeStatus = it.date ? ('目标日期 ' + it.date) : '加入学习计划';
      else if (it.type === 'inspiration') timeStatus = '存入备忘（灵感）';
      else if (it.type === 'inbox') timeStatus = '稍后在待整理收件箱处理';
      else timeStatus = '无时间';
      var typeIcon = QC_TYPE_ICONS[it.type] || '📝';
      var destLabel = QC_TYPE_DEST[it.type] || QC_TYPE_LABELS[it.type] || it.type;
      var summaryHtml = '<div class="wr-qc-item-summary" data-qc-summary="' + wrEsc(it.draft_id) + '"><span class="wr-qc-summary-icon" aria-hidden="true">' + typeIcon + '</span> <span class="wr-qc-summary-type">' + wrEsc(QC_TYPE_LABELS[it.type] || it.type) + '</span> · <span class="wr-qc-summary-title">' + wrEsc(it.title || '未填标题') + '</span> · <span class="wr-qc-summary-time">' + wrEsc(timeStatus) + '</span> · <span class="wr-qc-summary-dest">写入：' + wrEsc(destLabel) + '</span>' + (it.include ? '' : ' · 不写入') + '</div>';
      return '<div class="wr-qc-draft-item' + (pending ? ' wr-qc-draft-low' : '') + '" data-qc-item="' + wrEsc(it.draft_id) + '" data-qc-type="' + wrEsc(it.type) + '">' +
        '<div class="wr-qc-draft-item-head">' +
          '<label class="wr-qc-include-label"><input type="checkbox" data-qc-field="include" data-qc-id="' + wrEsc(it.draft_id) + '"' + (it.include ? ' checked' : '') + '> 写入</label>' +
          '<span class="wr-qc-type-tag wr-qc-type-' + wrEsc(it.type) + '">' + typeIcon + ' ' + wrEsc(QC_TYPE_LABELS[it.type] || it.type) + ' ' + (idx + 1) + '</span>' +
          '<select class="wr-auth-input wr-qc-type-select" data-qc-field="type" data-qc-id="' + wrEsc(it.draft_id) + '" aria-label="第 ' + (idx + 1) + ' 项记录类型">' + typeOpts + '</select>' +
          (pending ? '<span class="wr-qc-draft-low-tag">时间待确认</span>' : '') +
          (it.type === 'event' && it.start_time && (it.end_time ? it.end_time <= it.start_time : false) ? '<span class="wr-qc-draft-medium-tag">跨午夜</span>' : '') +
          '<button type="button" class="wr-qc-link-btn" data-qc-action="edit-item" data-qc-id="' + wrEsc(it.draft_id) + '">编辑</button>' +
          '<button type="button" class="wr-qc-link-btn" data-qc-action="save-item" data-qc-id="' + wrEsc(it.draft_id) + '">保存此项</button>' +
          '<button type="button" class="wr-qc-link-btn danger" data-qc-action="delete-item" data-qc-id="' + wrEsc(it.draft_id) + '">删除条目</button>' +
        '</div>' +
        summaryHtml +
        (it.source_text ? '<div class="wr-qc-source-text">原句：“' + wrEsc(it.source_text) + '”</div>' : '') +
        (pending ? '<div class="wr-qc-pending-box" role="alert"><span>' + wrEsc((it.uncertainties && it.uncertainties.find(function (u) { return /时间|日期|金额/.test(u); })) || '该项时间/金额需要你确认，不会自动猜测。') + '</span>' +
          (it.type === 'reminder' ? '' : '<button type="button" class="glass-btn wr-loop-small-btn" data-qc-action="confirm-item" data-qc-id="' + wrEsc(it.draft_id) + '">确认这一项</button>') +
          '<button type="button" class="glass-btn wr-loop-small-btn" data-qc-action="locate-missing" data-qc-id="' + wrEsc(it.draft_id) + '">去填写</button></div>' : '') +
        qcItemFieldsHtml(it, idx) +
        qcConflictHtml(it) +
        failed +
        '<div class="wr-qc-basis">解析依据：' + wrEsc(it.basis || '根据你的描述整理') + (it.timezone ? ' · 时区 ' + wrEsc(it.timezone) : '') + '</div>' +
        unc +
      '</div>';
    }).join('');
    var count = qcIncludedCount();
    var failedCount = d.items.filter(function (x) { return !!x.lastError; }).length;
    return '<div class="wr-qc-draft" role="group" aria-label="统一草案">' +
      '<div class="wr-qc-draft-title">统一草案 <span class="wr-qc-draft-badge">尚未写入</span></div>' +
      '<div class="wr-qc-draft-note">检查并按需修改；可取消勾选单条实现部分写入，只有点击「确认写入」后才会保存，写入后可精确撤销。</div>' +
      '<div id="wr-qc-clarify" class="wr-qc-clarify' + (need ? '' : ' wr-qc-hidden') + '" role="alert">' +
        '<div class="wr-qc-clarify-title">有 ' + unresolved.length + ' 项的关键时间需要确认</div>' +
        '<div class="wr-qc-clarify-text" id="wr-qc-clarify-text">' + wrEsc(d.clarificationQuestion || '请检查标注「时间待确认」的条目：编辑日期/时间，或点击「确认这一项」，或删除/取消勾选该项后再写入。') + '</div>' +
        '<div class="wr-qc-clarify-hint">不会默默猜测时间；也可以取消勾选该条先写入其余条目。</div>' +
      '</div>' +
      itemsHtml +
      '<div class="wr-qc-draft-actions">' +
        '<button type="button" class="glass-btn accent wr-qc-confirm-btn" id="wr-qc-confirm"' + (need || !count ? ' disabled' : '') + '>' + (need ? ('还有 ' + unresolved.length + ' 项时间待确认') : (failedCount ? ('重试未完成的 ' + count + ' 项') : ('保存 ' + count + ' 项'))) + '</button>' +
        '<button type="button" class="glass-btn" id="wr-qc-confirm-all">全部确认（' + d.items.length + ' 项）</button>' +
        '<button type="button" class="glass-btn" id="wr-qc-cancel">取消草案</button>' +
        '<span class="wr-qc-draft-foot">可逐条保存或全部确认；支持待办/日程/消费/备忘/提醒/学习计划/运动/饮食/喝水/睡眠/心情/灵感，未识别项进入待整理；写入后可精确撤销。</span>' +
      '</div>' +
    '</div>';
  }

  function qcBodyHtml() {
    var loggedIn = !!getToken();
    var btnLabel = qcState.loading ? '生成中…' : (loggedIn ? '生成草案' : '小智整理');
    var scopeText = loggedIn
      ? '发送给模型的内容：仅你输入的这句话 + 当前日期时间；不读取画像、长期记忆或今日记录。可生成待办、一次性日程、备忘、提醒与消费草案，确认前不会写入。'
      : '访客可直接保存到本机待办，也可以点「小智整理」用本地规则拆成可编辑草案（不联网、不读取画像/记忆，确认前不会写入）；登录后可用模型生成。';
    var loginNote = (qcState.needLogin && !loggedIn)
      ? '<div class="wr-qc-login-note" role="status">生成草案需要登录账号；你输入的内容已保留，登录成功后会自动继续生成。</div>'
      : '';
    var errHtml = qcState.error ? '<div class="wr-qc-error" role="alert">' + wrEsc(qcState.error) + '</div>' : '';
    var noticeHtml = qcState.notice ? '<div class="wr-qc-notice" role="status">' + wrEsc(qcState.notice) + '</div>' : '';
    var manualHtml = '<div class="wr-qc-manual-fallback"><span>模型或网络不可用？可以先手动添加：</span>' +
      '<button type="button" class="glass-btn wr-loop-small-btn" data-qc-action="manual" data-qc-manual="tasks">＋ 手动待办</button>' +
      '<button type="button" class="glass-btn wr-loop-small-btn" data-qc-action="manual" data-qc-manual="memo">＋ 手动备忘</button>' +
      '<button type="button" class="glass-btn wr-loop-small-btn" data-qc-action="manual" data-qc-manual="schedule">＋ 手动日程</button>' +
    '</div>';
    var undo = qcState.lastUndo;
    var created = undo && (Array.isArray(undo.created) && undo.created.length ? undo.created : (Array.isArray(undo.modified) ? undo.modified : [])) || [];
    var undoHtml = created.length
      ? '<div class="wr-qc-undo-row">' +
          '<span class="wr-qc-undo-text">刚刚写入了 ' + Number(undo.count || created.length) + ' 项记录。</span>' +
          '<button type="button" class="glass-btn wr-qc-undo-btn" id="wr-qc-undo"' + (qcState.undoing ? ' disabled' : '') + '>' + (qcState.undoing ? '撤销中…' : '撤销本次添加') + '</button>' +
          '<button type="button" class="glass-btn wr-qc-undo-btn" data-qc-action="go-today">去今天查看</button>' +
          (created.some(function (x) { return x.type === 'event' || x.type === 'reminder'; }) ? '<button type="button" class="glass-btn wr-qc-undo-btn" data-qc-action="view-schedule">查看日程</button>' : '') +
          '<span class="wr-qc-undo-note">撤销只移除本批实际创建的记录，不会覆盖其他数据。</span>' +
        '</div>'
      : '';
    return '<div class="wr-qc-head">' +
        '<div class="wr-qc-title-wrap">' +
          '<span class="wr-qc-icon" aria-hidden="true">⚡</span>' +
          '<div><div class="wr-qc-title">一句话记录</div><div class="wr-qc-sub">自然语言 → 待办 / 日程 / 备忘 / 提醒 / 消费统一草案，确认后才写入</div></div>' +
        '</div>' +
      '</div>' +
      '<div class="wr-qc-input-row">' +
        '<textarea id="wr-qc-input" class="wr-qc-input" rows="2" maxlength="500" placeholder="例如：明天下午三点开会，晚上七点和朋友吃饭，提醒我买生日礼物，再记一下今天花了 28 元。" aria-label="一句话描述要记录的内容">' + wrEsc(qcState.text || '') + '</textarea>' +
        '<button type="button" class="glass-btn accent wr-qc-gen-btn" id="wr-qc-generate"' + (qcState.loading ? ' disabled' : '') + '>' + wrEsc(btnLabel) + '</button>' +
      '</div>' +
      '<div class="wr-qc-direct-row">' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-qc-direct-save" data-qc-action="direct-save">直接保存到本机（待办）</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-qc-inbox-open" data-qc-action="open-inbox">待整理收件箱 <span id="wr-qc-inbox-count">0</span></button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-qc-save-later" data-qc-action="save-later">暂时保存原文</button>' +
        '<span class="wr-qc-direct-note">不经过小智整理，原样保存为一条本机待办；可撤销。</span>' +
      '</div>' +
      '<div class="wr-qc-scope">' + wrEsc(scopeText) + '</div>' +
      loginNote + errHtml + noticeHtml + undoHtml + qcDraftHtml() + manualHtml;
  }

  /* task-009：快记不再内联注入首页，改为「记一笔」弹层（保留 #wr-quick-capture / #wr-qc-input 等既有标识与全部逻辑） */
  var qcSheetReturnFocus = null;
  function ensureQcSheet() {
    var mask = document.getElementById('wr-qc-mask');
    if (mask) return mask;
    mask = document.createElement('div');
    mask.id = 'wr-qc-mask';
    mask.className = 'wr-qc-mask hidden';
    mask.setAttribute('role', 'dialog');
    mask.setAttribute('aria-modal', 'true');
    mask.setAttribute('aria-label', '记一笔');
    mask.innerHTML =
      '<div class="glass-card wr-qc-sheet" id="wr-qc-sheet" role="document">' +
        '<div class="wr-qc-sheet-head">' +
          '<div class="wr-qc-sheet-title-wrap"><span class="wr-qc-sheet-icon" aria-hidden="true">✍️</span>' +
            '<div><div class="wr-qc-sheet-title">记一笔</div><div class="wr-qc-sheet-sub">一句话描述，小智帮你整理成草案；你确认后才会写入真实记录</div></div></div>' +
          '<button type="button" class="wr-auth-close wr-qc-sheet-close" id="wr-qc-sheet-close" aria-label="关闭记一笔">×</button>' +
        '</div>' +
        '<div class="wr-qc-sheet-body" id="wr-qc-sheet-body"></div>' +
      '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closeQuickCaptureSheet(); });
    var x = mask.querySelector('#wr-qc-sheet-close');
    if (x) x.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); closeQuickCaptureSheet(); });
    return mask;
  }
  function openQuickCaptureSheet(trigger) {
    var mask = ensureQcSheet();
    var active = document.activeElement;
    if (trigger && trigger !== document.body && trigger.focus) qcSheetReturnFocus = trigger;
    else if (active && active !== document.body && !mask.contains(active) && active.focus) qcSheetReturnFocus = active;
    mask.classList.remove('hidden');
    try { document.body.classList.add('wr-qc-open'); } catch (_) {}
    qcRender(true);
    setTimeout(function () {
      var ta = document.getElementById('wr-qc-input');
      if (ta) { try { ta.focus({ preventScroll: true }); } catch (_) { try { ta.focus(); } catch (_) {} } }
    }, 40);
  }
  function closeQuickCaptureSheet(restoreFocus) {
    var mask = document.getElementById('wr-qc-mask');
    if (!mask || mask.classList.contains('hidden')) return false;
    // task-014：关闭时作废进行中的生成请求，晚到响应不再覆盖
    qcCancelPendingGeneration();
    qcState.needLogin = false;
    qcState.pendingLogin = false;
    mask.classList.add('hidden');
    try { document.body.classList.remove('wr-qc-open'); } catch (_) {}
    var back = qcSheetReturnFocus;
    qcSheetReturnFocus = null;
    if (restoreFocus !== false && back && back.isConnected && back.focus) { try { back.focus({ preventScroll: true }); } catch (_) {} }
    return true;
  }
  function qcRender(force) {
    try {
      var body = document.getElementById('wr-qc-sheet-body');
      if (!body) { ensureQcSheet(); body = document.getElementById('wr-qc-sheet-body'); }
      if (!body) return;
      var existing = document.getElementById('wr-quick-capture');
      if (!force && !existing) force = true;
      var sig = String(qcState.version) + '|' + (getToken() ? '1' : '0') + '|' + (qcState.loading ? '1' : '0') + '|' + (qcState.confirming ? '1' : '0') + '|' + (qcState.undoing ? '1' : '0');
      if (!force && existing && existing.isConnected && body.contains(existing) && existing.dataset.wrQcSig === sig) {
        return;
      }
      var el = existing || document.createElement('section');
      el.id = 'wr-quick-capture';
      el.className = 'glass-card wr-quick-capture';
      el.dataset.wrQcSig = sig;
      el.setAttribute('aria-label', '一句话记录');
      el.innerHTML = qcBodyHtml();
      try { var ta = el.querySelector('#wr-qc-input'); if (ta && document.activeElement !== ta) ta.value = qcState.text || ''; } catch (_) {}
      var confirmBtn = el.querySelector('#wr-qc-confirm');
      if (confirmBtn) confirmBtn.disabled = qcNeedsClarify() || !qcIncludedCount();
      if (!el.isConnected || el.parentNode !== body) {
        body.appendChild(el);
      }
    } catch (_) {}
  }

  function qcStartLoginWatch() {
    try { if (qcState.loginTimer) clearInterval(qcState.loginTimer); } catch (_) {}
    var tries = 0;
    var seenModal = false;
    var closedCount = 0;
    qcState.loginTimer = setInterval(function () {
      tries++;
      if (getToken()) {
        clearInterval(qcState.loginTimer);
        qcState.loginTimer = null;
        if (qcState.pendingLogin) {
          qcState.pendingLogin = false;
          qcState.needLogin = false;
          qcGenerate();
        }
        return;
      }
      if (document.getElementById('wr-auth-mask')) { seenModal = true; closedCount = 0; }
      else if (seenModal) { closedCount++; }
      if (tries > 150 || (seenModal && closedCount >= 3)) {
        clearInterval(qcState.loginTimer);
        qcState.loginTimer = null;
        qcState.pendingLogin = false;
        qcState.version++;
        qcRender(true);
      }
    }, 700);
  }

  function qcCollectExistingForConflicts() {
    var existingEvents = [];
    try {
      scheduleEventsRead().map(scheduleNormalizeEvent).filter(Boolean).forEach(function (ev) {
        if (ev.cancelledAt) return;
        existingEvents.push({ id: ev.id, title: ev.title, startAt: ev.startAt, endAt: ev.endAt, source: '日程' });
      });
    } catch (_) {}
    var courses = [];
    try {
      var st = getStateSafe() || {};
      var wk = st.work && typeof st.work === 'object' ? st.work : {};
      var slots = Array.isArray(wk.slots) ? wk.slots : [];
      var starts = Array.isArray(wk.periodStarts) ? wk.periodStarts : [];
      var ends = Array.isArray(wk.periodEnds) ? wk.periodEnds : [];
      var mins = Number(wk.periodMinutes) || 45;
      var base = new Date(); base.setHours(0, 0, 0, 0);
      for (var d = 0; d < 14 && courses.length < 120; d++) {
        var day = new Date(base.getTime() + d * 86400000);
        var wd = day.getDay() === 0 ? 7 : day.getDay();
        var dayKey = occDateKey(day);
        for (var i = 0; i < slots.length && courses.length < 120; i++) {
          var s = slots[i];
          if (!s || Number(s.weekday) !== wd) continue;
          var idx = Math.max(1, Number(s.startPeriod) || 1) - 1;
          var stStr = starts[idx];
          if (!stStr || !/^\d{2}:\d{2}$/.test(stStr)) continue;
          var endStr = ends[idx] || '';
          var sm = /^(\d{2}):(\d{2})$/.exec(stStr);
          var sd = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Number(sm[1]), Number(sm[2]), 0, 0);
          var ed;
          if (/^\d{2}:\d{2}$/.test(endStr)) {
            var em = /^(\d{2}):(\d{2})$/.exec(endStr);
            ed = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Number(em[1]), Number(em[2]), 0, 0);
          } else ed = new Date(sd.getTime() + mins * 60000);
          if (ed.getTime() <= sd.getTime()) ed = new Date(sd.getTime() + mins * 60000);
          courses.push({ id: 'course:' + (s.id || i) + ':' + dayKey, title: String(s.name || '课程').slice(0, 40), startAt: sd.toISOString(), endAt: ed.toISOString(), source: '课表' });
        }
      }
    } catch (_) {}
    return { existingEvents: existingEvents.slice(0, 60), existingCourses: courses };
  }

  /* task-014：模型不可用 / 未登录时的本地解析（有把握的常见句式；不确定字段仍标记待确认） */
  function qcLpPad2(n) { return n < 10 ? '0' + n : '' + n; }
  function qcLpDateKey(d) { return d.getFullYear() + '-' + qcLpPad2(d.getMonth() + 1) + '-' + qcLpPad2(d.getDate()); }
  function qcLpTzLabel(offsetMin) {
    var tz = Number(offsetMin); if (!Number.isFinite(tz)) tz = new Date().getTimezoneOffset();
    var sign = tz <= 0 ? '+' : '-'; var abs = Math.abs(tz);
    return 'UTC' + sign + qcLpPad2(Math.floor(abs / 60)) + ':' + qcLpPad2(abs % 60);
  }
  var QC_LP_CN = { '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
  function qcLpCnNum(s) {
    s = String(s || '').trim();
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    if (s === '十') return 10;
    if (s.charAt(0) === '十') return 10 + (QC_LP_CN[s.charAt(1)] || 0);
    if (s.charAt(1) === '十') return (QC_LP_CN[s.charAt(0)] || 0) * 10 + (s.charAt(2) ? (QC_LP_CN[s.charAt(2)] || 0) : 0);
    if (s.length === 1) return QC_LP_CN[s];
    return NaN;
  }
  function qcLpParseDate(text, now) {
    var t = String(text || '');
    var base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    function keyAdd(days) { var d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days); return qcLpDateKey(d); }
    var m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return { date: qcLpDateKey(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))), matched: m[0], basis: m[0], confidence: 'high' };
    m = t.match(/(\d{1,2})月(\d{1,2})[日号]/);
    if (m) { var kk = base.getFullYear() + '-' + qcLpPad2(Number(m[1])) + '-' + qcLpPad2(Number(m[2])); return { date: kk, matched: m[0], basis: m[0] + '=' + kk, confidence: 'high' }; }
    m = t.match(/(大后天|后天|明晚|明早|明天|明日|今晚|今天|今日)/);
    if (m) {
      var off = (m[1] === '今天' || m[1] === '今日' || m[1] === '今晚') ? 0 : ((m[1] === '明天' || m[1] === '明日' || m[1] === '明晚' || m[1] === '明早') ? 1 : 2);
      var k = keyAdd(off);
      return { date: k, matched: m[0], basis: m[0] + '=' + k, confidence: 'high' };
    }
    m = t.match(/(下|这|本)?周末/);
    if (m) {
      var dowW = base.getDay() === 0 ? 7 : base.getDay();
      var diffW = (6 - dowW + 7) % 7;
      if (m[1] === '下') diffW += 7;
      var kW = keyAdd(diffW);
      return { date: kW, matched: m[0], basis: m[0] + '=' + kW + '（周六）', confidence: 'high' };
    }
    m = t.match(/(下+周|下+星期|本周|这周|周|星期)([一二三四五六日天])/);
    if (m) {
      var map = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7 };
      var targetP = map[m[2]]; var dow = base.getDay() === 0 ? 7 : base.getDay();
      var diff = (targetP - dow + 7) % 7;
      if (/^下/.test(m[1])) { var toMon = (8 - dow) % 7; if (toMon === 0) toMon = 7; diff = toMon + (targetP - 1); }
      var k2 = keyAdd(diff);
      return { date: k2, matched: m[0], basis: m[0] + '=' + k2, confidence: 'medium' };
    }
    return null;
  }
  function qcLpParseClock(text) {
    var t = String(text || '');
    var m = t.match(/(凌晨|清晨|早上|早晨|上午|中午|午后|下午|傍晚|晚上|夜里|今晚|明晚|明早)?\s*(\d{1,2}|[一二两三四五六七八九十]{1,3})\s*(?::|：|点|时)\s*(半|[0-5]?\d\s*分?)?/);
    if (!m) return null;
    var period = m[1] || '';
    var h = qcLpCnNum(m[2]);
    if (!isFinite(h)) return null;
    var minStr = (m[3] || '').trim(); var mi = 0;
    if (minStr === '半') mi = 30; else if (minStr) mi = parseInt(minStr, 10) || 0;
    if (/下午|傍晚|晚上|夜里|今晚|明晚/.test(period)) { if (h < 12) h += 12; }
    else if (/中午|午后/.test(period)) { if (h >= 1 && h <= 5) h += 12; }
    else if (/凌晨/.test(period)) { if (h === 12) h = 0; }
    if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
    return { time: qcLpPad2(h) + ':' + qcLpPad2(mi), matched: m[0], period: period };
  }
  function qcLpAddMin(hhmm, min) {
    var m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || '')); if (!m) return '';
    var total = (((Number(m[1]) * 60 + Number(m[2]) + min) % 1440) + 1440) % 1440;
    return qcLpPad2(Math.floor(total / 60)) + ':' + qcLpPad2(total % 60);
  }
  function qcLpIso(date, time, addDay) {
    var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
    if (!dm) return null;
    var tm = /^(\d{2}):(\d{2})$/.exec(String(time || ''));
    var hh = tm ? Number(tm[1]) : 23, mm = tm ? Number(tm[2]) : 59;
    var d = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]) + (addDay || 0), hh, mm, 0, 0);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  function qcLpCleanTitle(s, tokens) {
    var t = String(s || '');
    tokens.slice().sort(function (a, b) { return String(b || '').length - String(a || '').length; }).forEach(function (tok) { if (tok) t = t.split(tok).join(' '); });
    t = t.replace(/^(顺便|另外|还有|以及|然后|再)\s*/, '');
    t = t.replace(/^(记一下|记一笔|记下|记录一下|记录|备忘一下|备忘[：:]?|帮我记住|记住)\s*/, '');
    t = t.replace(/^(安排|组织|去|参加|开个|有个|做一个|做|要|需要|得)\s*/, '');
    t = t.replace(/[\s，,。；;：:]+/g, ' ').trim();
    t = t.replace(/\s*(的|吧|呀|哦)$/g, '');
    return t.slice(0, 80);
  }
  function qcLocalParse(text, now) {
    now = now || new Date();
    var tzOffset = now.getTimezoneOffset();
    var tz = qcLpTzLabel(tzOffset);
    var todayKey = qcLpDateKey(now);
    var raw = String(text || '').replace(/\r/g, '').trim();
    var segs = raw.split(/[，,；;。\n]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    var items = [];
    segs.slice(0, 12).forEach(function (seg, idx) {
      var s0 = seg;
      var dateInfo = qcLpParseDate(s0, now);
      var clockInfo = qcLpParseClock(s0);
      var amtM = s0.match(/(\d+(?:\.\d+)?)\s*(?:元|块|块钱|rmb)/i) || s0.match(/[花付]了?\s*(\d+(?:\.\d+)?)/);
      var isReminder = /提醒/.test(s0) && !/提醒过/.test(s0);
      var isExpense = !!amtM && /花|消费|付|买了|支出|花费/.test(s0) && !isReminder;
      var isStudy = !isReminder && !isExpense && /(学习计划|复习计划|备考计划|制定.*(学习|复习)|安排.*(学习计划|复习计划))/.test(s0);
      var isSleep = !isReminder && !isExpense && /(昨晚.*睡|今天.*睡|睡了|睡眠|睡够|失眠|\d+(?:\.\d+)?\s*(?:小时|h).*睡|睡.*\d+(?:\.\d+)?\s*(?:小时|h))/.test(s0);
      var isMood = !isReminder && !isExpense && /(心情|情绪).*(开心|平静|安心|元气|专注|累|困|低落|难过|焦虑)/
        .test(s0) || /^今天(很|好|有点|特别)?(开心|平静|安心|元气|累|困|低落|难过|焦虑)/.test(s0);
      var isWater = !isReminder && !isExpense && /(喝水|饮水|喝了.*水|\d+\s*杯水)/.test(s0);
      var isInspiration = !isReminder && !isExpense && /(灵感|点子|创意|好想法)/.test(s0);
      var isMeal = !isReminder && !isExpense && !isSleep && !isMood && /(早餐|早饭|午餐|午饭|晚餐|晚饭|夜宵|吃了|饮食记录)/.test(s0) && !/吃了.*(饭|面|餐)/.test(s0);
      var isMealLog = !isReminder && !isExpense && !isSleep && !isMood && /(早餐|早饭|午餐|午饭|晚餐|晚饭).*(吃了|记录|打卡)|记录.*(饮食|三餐)/.test(s0);
      isMeal = isMeal || isMealLog;
      var isFitnessWord = /(健身|跑步|运动|锻炼|瑜伽|训练|拉伸|游泳|骑行|散步)/.test(s0);
      var isMemo = /^(顺便|另外|还有)?\s*(记一下|记一笔|记下|记录一下|记录|备忘|帮我记住|记住)/.test(s0) || /备忘[：:]/.test(s0);
      var todoVerb = /(交|提交|完成|准备|买|购买|写|做|整理|打扫|记得)/.test(s0);
      var isEvent = !isReminder && !isExpense && !isStudy && !isSleep && !isMood && !isWater && !isInspiration && !isMeal && !isMemo && !!clockInfo && !todoVerb;
      var isFitness = !isReminder && !isExpense && !isStudy && !isSleep && !isMood && !isWater && !isInspiration && !isMeal && !isMemo && !isEvent && isFitnessWord;
      var type = 'todo';
      if (isReminder) type = 'reminder';
      else if (isExpense) type = 'expense';
      else if (isStudy) type = 'study';
      else if (isSleep) type = 'sleep';
      else if (isMood) type = 'mood';
      else if (isWater) type = 'water';
      else if (isInspiration) type = 'inspiration';
      else if (isEvent) type = 'event';
      else if (isFitness) type = 'fitness';
      else if (isMeal) type = 'meal';
      else if (isMemo) type = (isInspiration ? 'inspiration' : 'memo');
      else {
        // 无法可靠归类的原文保留为「待整理」，不硬塞进真实记录
        var todoCue = /(准备|交|提交|完成|买|购买|写|做|整理|打扫|记得|预约|申请|发送|发给|联系|回复|复习|学习|看|读|取|寄|带|拿|办|修|洗|订|付)/.test(s0);
        if (!todoCue && !dateInfo && !clockInfo) type = 'inbox';
      }
      var tokens = [];
      if (dateInfo) tokens.push(dateInfo.matched);
      if (clockInfo) tokens.push(clockInfo.matched);
      if (isReminder) tokens.push('提醒我', '提醒一下', '提醒');
      if (isMemo && !isInspiration) { var mm = s0.match(/^(顺便|另外|还有)?\s*(记一下|记一笔|记下|记录一下|记录|备忘一下|备忘[：:]?|帮我记住|记住)\s*/); if (mm) tokens.push(mm[0]); }
      if (isExpense) { tokens.push(amtM[0]); tokens.push('今天', '昨日', '昨天', '明天', '花了', '花费', '消费', '付了', '支出', '买了'); }
      if (type === 'todo') tokens.push('周末', '这周末', '下周末', '记得');
      var title = qcLpCleanTitle(s0, tokens);
      if (type === 'expense') {
        var catM = s0.match(/(早餐|早饭|午餐|午饭|晚餐|晚饭|夜宵|咖啡|奶茶|打车|地铁|公交|买菜|购物|房租|水电|水果|零食)/);
        title = catM ? catM[1] : '日常消费';
      } else if (type === 'inspiration') {
        title = title.replace(/^(灵感|点子|创意|好想法)[：:]?\s*/, '') || '灵感记录';
      } else if (type === 'inbox') {
        title = String(s0).slice(0, 80);
      }
      if (!title) {
        var defMap = { memo: '备忘', reminder: '提醒事项', event: '新日程', sleep: '睡眠记录', mood: '心情记录', water: '喝水记录', meal: '饮食记录', fitness: '运动记录', inspiration: '灵感记录', study: '学习计划', inbox: '待整理' };
        title = defMap[type] || '待办事项';
      }
      var date = dateInfo ? dateInfo.date : null;
      var startTime = clockInfo ? clockInfo.time : null;
      var endTime = null;
      var uncertainties = [];
      var needs = false;
      var basis = (dateInfo ? dateInfo.basis : '未说明日期') + (clockInfo ? '；' + clockInfo.matched + '=' + startTime : '');
      if (type === 'event') {
        // 只有时刻没有日期（如“晚上七点健身”）按今天安排，避免多意图一句话被“待确认”卡住
        if (!date && startTime) { date = todayKey; dateInfo = { date: todayKey, basis: '按今天' }; basis = '按今天；' + (clockInfo ? clockInfo.matched + '=' + startTime : ''); }
        if (startTime) { endTime = qcLpAddMin(startTime, 60); uncertainties.push('未说明结束时间，草案按 1 小时估算，可编辑'); }
        if (!date) { uncertainties.push('日程缺少明确日期，请补充'); needs = true; }
        if (!startTime) { uncertainties.push('日程缺少明确开始时间，请补充'); needs = true; }
      } else if (type === 'reminder') {
        if (!date || !startTime) { uncertainties.push('提醒时间不明确，请补充日期与时间或删除该提醒'); needs = true; }
      } else if (type === 'expense') {
        if (!date) uncertainties.push('未说明消费日期，确认时将按今天记录');
      } else if (type === 'todo') {
        if (date && !startTime) basis = dateInfo.basis + '（当天内截止）';
      } else if (type === 'fitness' || type === 'meal' || type === 'water' || type === 'sleep' || type === 'mood' || type === 'study' || type === 'inspiration') {
        if (!date) date = todayKey;
        basis = '本地规则识别为' + QC_TYPE_LABELS[type] + (dateInfo ? '；' + dateInfo.basis : '；按今天');
      } else if (type === 'inbox') {
        basis = '未可靠识别，保存到待整理收件箱';
      }
      var startAt = date && startTime ? qcLpIso(date, startTime) : null;
      var endAt = null;
      if (type === 'event' && startAt && endTime && startTime && endTime <= startTime) endAt = qcLpIso(date, endTime, 1);
      else if (type === 'event' && startAt && endTime) endAt = qcLpIso(date, endTime);
      var item = {
        draft_id: 'd_' + Date.now().toString(36) + '_' + idx + '_' + Math.random().toString(36).slice(2, 6),
        type: type, title: title,
        content: (type === 'memo' || type === 'inspiration') ? String(s0).replace(/^.*?(记下|记一下|备忘[：:]?|灵感[：:]?)/, '').trim() || title : (type === 'fitness' || type === 'meal' || type === 'sleep' || type === 'mood' || type === 'water' ? s0 : ''),
        date: date, start_time: startTime, end_time: endTime, time: startTime,
        start_at: startAt, end_at: endAt, cross_midnight: false,
        timezone: tz, timezone_offset_minutes: tzOffset,
        date_confidence: dateInfo ? dateInfo.confidence : 'high',
        time_confidence: clockInfo ? 'high' : 'high',
        confidence: (dateInfo && dateInfo.confidence === 'medium') ? 'medium' : 'high',
        needs_confirmation: needs, user_confirmed: false,
        basis: basis, source_text: String(s0).slice(0, 140), uncertainties: uncertainties,
        amount: type === 'expense' && amtM ? Math.round(Number(amtM[1]) * 100) / 100 : null,
        currency: 'CNY',
        category: type === 'expense' ? '其他' : '',
        include: true, lastError: '', local_parse: true
      };
      items.push(item);
    });
    // 标注与已有日程/课表的重叠（与在线结果同样的展示字段）
    try {
      var existing = qcCollectExistingForConflicts();
      var exAll = [].concat(existing.existingEvents || [], existing.existingCourses || []);
      items.forEach(function (it) {
        it.conflicts = [];
        if (it.type !== 'event' || !it.start_at || !it.end_at) return;
        var sMs = Date.parse(it.start_at), eMs = Date.parse(it.end_at);
        if (!isFinite(sMs) || !isFinite(eMs) || eMs <= sMs) return;
        exAll.forEach(function (ex) {
          var xs = Date.parse(ex.startAt), xe = Date.parse(ex.endAt);
          if (!isFinite(xs) || !isFinite(xe)) return;
          var os = Math.max(sMs, xs), oe = Math.min(eMs, xe);
          if (os < oe) it.conflicts.push({ with: 'existing', id: ex.id, title: ex.title, source: ex.source || '日程', startAt: ex.startAt, endAt: ex.endAt, overlap_start: new Date(os).toISOString(), overlap_end: new Date(oe).toISOString() });
        });
      });
    } catch (_) {}
    return { items: items };
  }

  function qcParkInbox(text, reason) {
    try {
      if (window.__wrInboxBridge && typeof window.__wrInboxBridge.add === 'function') {
        return window.__wrInboxBridge.add(String(text || '').slice(0, 500), { category: '未分类', reason: reason || '' });
      }
    } catch (_) {}
    return null;
  }

  async function qcGenerate() {
    var root = document.getElementById('wr-quick-capture');
    var ta = root ? root.querySelector('#wr-qc-input') : null;
    if (ta) qcState.text = String(ta.value || '');
    var text = String(qcState.text || '').trim();
    if (!text) {
      qcState.error = '请先输入一句话，例如：明天下午三点开会，提醒我买生日礼物';
      qcState.version++;
      qcRender(true);
      return;
    }
    if (text.length > 500) {
      qcState.error = '描述请控制在 500 字以内（当前 ' + text.length + ' 字）';
      qcState.version++;
      qcRender(true);
      return;
    }
    qcState.text = text;
    qcSaveInput(text);
    if (qcState.loading) return;
    var seq = (Number(qcState.genSeq) || 0) + 1;
    qcState.genSeq = seq;
    var tokenAtStart = getToken() || '';
    var ownerAtStart = qcOwnerKey();
    var now = new Date();
    qcState.needLogin = false;
    qcState.pendingLogin = false;
    qcState.loading = true;
    qcState.error = '';
    qcState.notice = '';
    qcState.unsupported = '';
    qcState.draft = null;
    qcPersistDraft();
    qcState.version++;
    qcRender(true);

    // 未登录：使用本地规则生成草案（不联网）；登录后可再点生成使用模型
    if (!tokenAtStart) {
      var local0 = null;
      try { local0 = qcLocalParse(text, now); } catch (_) { local0 = null; }
      if (qcState.genSeq !== seq) return;
      qcState.loading = false;
      if (local0 && local0.items && local0.items.length) {
        qcState.draft = { batchId: qcNewBatchId(), items: local0.items, clarificationQuestion: local0.items.some(qcIsPendingItem) ? '部分条目的时间/金额还不够明确，请检查标注「时间待确认」的条目：编辑字段、点击「确认这一项」，或取消勾选该项后再保存。' : '' };
        qcState.notice = '未登录：已用本地规则生成草案（仅保存在本机，确认前不会写入）。';
        qcPersistDraft();
      } else {
        var parkedG = qcParkInbox(text, '本地未识别');
        qcState.error = '没有解析出可用的草案。可以换一种说法重试，或使用下方手动记录（没有写入任何内容，输入已保留）。';
        if (parkedG) qcState.notice = '未能可靠识别，已把原文保存到待整理收件箱，稍后可继续整理。';
      }
      qcState.version++;
      qcRender(true);
      return;
    }

    var controller = new AbortController();
    qcState.genController = controller;
    var qcTimeoutMs = Number(window.__wrQcTimeoutMs) > 0 ? Number(window.__wrQcTimeoutMs) : 34000;
    var timer = setTimeout(function () { try { controller.abort(); } catch (_) {} }, qcTimeoutMs);
    try {
      var existing = qcCollectExistingForConflicts();
      var data = await apiFetch('/v1/agent/capture-draft', {
        method: 'POST',
        body: {
          text: text,
          now: now.toISOString(),
          timezoneOffsetMinutes: now.getTimezoneOffset(),
          existingEvents: existing.existingEvents,
          existingCourses: existing.existingCourses
        },
        signal: controller.signal
      });
      clearTimeout(timer);
      // 关闭弹层 / 新输入 / 重新生成 / 退出或切换账号后的晚到响应忽略
      if (qcState.genSeq !== seq) return;
      if ((getToken() || '') !== tokenAtStart || qcOwnerKey() !== ownerAtStart) return;
      qcState.genController = null;
      qcState.loading = false;
      qcState.unsupported = '';
      qcState.error = '';
      if (!data || data.supported === false) {
        qcState.unsupported = (data && data.message) || '目前一句话记录暂不支持这类内容；没有写入任何内容。';
        qcState.draft = null;
        var parkedU = qcParkInbox(text, (data && data.unsupported_reason) || '暂不支持');
        if (parkedU) qcState.notice = '原文已保存到待整理收件箱，可稍后修改分类或继续整理。';
        qcPersistDraft();
      } else {
        var items = (Array.isArray(data.items) ? data.items : []).map(function (it) {
          return Object.assign({}, it, { include: it.include !== false, lastError: '', user_confirmed: it.user_confirmed === true });
        });
        if (!items.length) {
          var localE = null;
          try { localE = qcLocalParse(text, now); } catch (_) { localE = null; }
          if (localE && localE.items && localE.items.length) {
            qcState.draft = { batchId: qcNewBatchId(), items: localE.items, clarificationQuestion: '' };
            qcState.notice = '模型没有返回可用条目，已用本地规则生成草案，请核对。';
            qcPersistDraft();
          } else {
            qcState.error = '没有解析出可用的草案，请换一种说法重试（没有写入任何内容，输入已保留）';
            var parkedE = qcParkInbox(text, '未解析出条目');
            if (parkedE) qcState.notice = '原文已保存到待整理收件箱，可稍后继续整理。';
            qcState.draft = null;
            qcPersistDraft();
          }
        } else {
          var pendingItems = items.filter(function (x) { return x.needs_confirmation && !x.user_confirmed; });
          qcState.draft = {
            batchId: qcNewBatchId(),
            items: items,
            clarificationQuestion: data.clarification_question || (pendingItems.length ? '部分条目的时间/信息待确认，请检查标注「时间待确认」的条目：编辑字段、点击「确认这一项」，或取消勾选该项后再保存。' : '')
          };
          qcPersistDraft();
        }
      }
      qcState.version++;
      qcRender(true);
    } catch (err) {
      clearTimeout(timer);
      if (qcState.genSeq !== seq) return;
      if ((getToken() || '') !== tokenAtStart || qcOwnerKey() !== ownerAtStart) return;
      qcState.genController = null;
      qcState.loading = false;
      if (err && err.status === 401) {
        clearAuth(); updateAuthUi();
        qcState.needLogin = true;
        qcState.pendingLogin = true;
        qcState.error = '登录已失效，请重新登录后继续（你的输入已保留）';
        qcState.version++;
        qcRender(true);
        openAuthModal();
        qcStartLoginWatch();
      } else {
        var localF = null;
        var failKind = (err && err.name === 'AbortError') ? '模型生成超时' : ((err && !err.status) ? '网络不可用' : ((err && err.status === 429) ? '请求太频繁' : '模型暂不可用'));
        try { localF = qcLocalParse(text, now); } catch (_) { localF = null; }
        if (localF && localF.items && localF.items.length) {
          var pendingLocal = localF.items.filter(function (x) { return x.needs_confirmation && !x.user_confirmed; });
          qcState.draft = { batchId: qcNewBatchId(), items: localF.items, clarificationQuestion: pendingLocal.length ? '部分条目的时间/金额还不够明确，请检查标注「时间待确认」的条目：编辑字段、点击「确认这一项」，或取消勾选该项后再保存。' : '' };
          qcState.error = '';
          qcState.notice = failKind + '：已改用本地规则生成草案（请核对），也可以再次点击生成重试在线模型，或使用下方手动记录。';
          qcPersistDraft();
        } else {
          if (err && err.name === 'AbortError') qcState.error = '生成超时了，请检查网络后重试（没有写入任何内容，输入已保留）';
          else if (err && err.status === 429) qcState.error = friendlyError(err) + '（没有写入任何内容，输入已保留）';
          else if (err && err.status && err.message && err.message.indexOf('HTTP ') !== 0) qcState.error = err.message + '（没有写入任何内容，输入已保留）';
          else qcState.error = friendlyError(err, '草案生成失败，请重试（没有写入任何内容，输入已保留）');
          var parkedF = qcParkInbox(text, failKind || '网络异常');
          if (parkedF) qcState.notice = '网络或模型不可用：原文已保留并保存到待整理收件箱，恢复后可继续整理。';
        }
        qcState.version++;
        qcRender(true);
      }
    }
  }

  function qcSyncDraftFromDom() {
    var root = document.getElementById('wr-quick-capture');
    if (!root || !qcState.draft) return;
    var inputs = root.querySelectorAll('[data-qc-field]');
    for (var i = 0; i < inputs.length; i++) {
      var inp = inputs[i];
      var id = inp.getAttribute('data-qc-id');
      var field = inp.getAttribute('data-qc-field');
      var item = qcFindItem(id);
      if (!item) continue;
      if (field === 'include') item.include = !!inp.checked;
      else if (field === 'type') item.type = String(inp.value || item.type || 'todo');
      else if (field === 'title') item.title = String(inp.value || '');
      else if (field === 'content') item.content = String(inp.value || '');
      else if (field === 'date') item.date = String(inp.value || '');
      else if (field === 'start_time') { item.start_time = String(inp.value || ''); item.time = item.start_time; }
      else if (field === 'end_time') item.end_time = String(inp.value || '');
      else if (field === 'amount') item.amount = inp.value === '' ? null : Number(inp.value);
      else if (field === 'currency') item.currency = String(inp.value || 'CNY');
      else if (field === 'category') item.category = String(inp.value || '');
    }
  }
  function qcMarkItemConfirmed(item) {
    if (!item) return false;
    if (item.type === 'event' || item.type === 'reminder') {
      if (!item.date || !item.start_time) return false;
      item.user_confirmed = true;
      return true;
    }
    if (item.type === 'expense') {
      if (!(Number(item.amount) > 0)) return false;
      item.user_confirmed = true;
      return true;
    }
    item.user_confirmed = true;
    return true;
  }
  function qcBatchSuffix(batchId, draftId) {
    return String(batchId).replace(/[^a-z0-9_]/gi, '') + '_' + String(draftId).replace(/[^a-z0-9_]/gi, '');
  }
  function qcSameTitle(a, b) {
    var x = String(a || '').replace(/\s+/g, '').toLowerCase();
    var y = String(b || '').replace(/\s+/g, '').toLowerCase();
    if (!x || !y) return false;
    return x === y || x.indexOf(y) >= 0 || y.indexOf(x) >= 0;
  }
  function qcValidateItem(it, date, startTime, endTime, amount) {
    var title = String(it.title || '').replace(/\s+/g, ' ').trim();
    if (!title || title.length > 80) return '标题不能为空且不超过 80 字';
    if (it.type === 'event') {
      if (!date) return '日程需要日期';
      if (!startTime) return '日程需要开始时间';
      if (endTime && !/^\d{2}:\d{2}$/.test(endTime)) return '结束时间格式不正确';
    } else if (it.type === 'reminder') {
      if (!date) return '提醒需要日期';
      if (!startTime) return '提醒需要时间';
    } else if (it.type === 'expense') {
      if (!Number.isFinite(amount) || amount <= 0) return '金额必须大于 0';
      if (!/^[A-Z]{3}$/.test(String(it.currency || 'CNY'))) return '币种格式不正确';
    }
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return '日期格式不正确';
    if (startTime && !/^\d{2}:\d{2}$/.test(startTime)) return '时间格式不正确';
    return '';
  }
  function qcDirectSaveLocal() {
    var root = document.getElementById('wr-quick-capture');
    var ta = root ? root.querySelector('#wr-qc-input') : null;
    if (ta) qcState.text = String(ta.value || '');
    var text = String(qcState.text || '').trim();
    if (!text) {
      qcState.error = '请先输入要保存的内容';
      qcState.version++;
      qcRender(true);
      return;
    }
    if (text.length > 500) {
      qcState.error = '描述请控制在 500 字以内（当前 ' + text.length + ' 字）';
      qcState.version++;
      qcRender(true);
      return;
    }
    var st = D.loadState() || {};
    if (!Array.isArray(st.tasks)) st.tasks = [];
    var now = Date.now();
    var tid = 't_qc_direct_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    var title = text.replace(/\s+/g, ' ').slice(0, 80);
    var task = { id: tid, title: title, category: 'life', priority: 2, done: false, dueAt: null };
    st.tasks.unshift(task);
    addExternalTasks([task]);
    try { D.saveState(st); } catch (_) {
      qcState.error = '保存失败，请检查本机存储空间后重试（输入已保留）';
      qcState.version++; qcRender(true); return;
    }
    var undo = { batchId: 'qc_direct_' + now.toString(36), created: [{ type: 'task', id: tid, snapshot: { title: task.title, dueAt: null, done: false } }], modified: [], count: 1, at: now, owner: qcOwnerKey() };
    qcWriteUndo(undo);
    qcState.lastUndo = undo;
    qcState.text = '';
    qcSaveInput('');
    qcState.draft = null;
    qcPersistDraft();
    qcState.error = '';
    qcState.unsupported = '';
    qcState.notice = '已直接保存到本机待办「' + title + '」。如不需要，可点击「撤销本次添加」。';
    qcState.version++;
    qcRender(true);
    try { if (typeof window.__wrAppReloadFromStorage === 'function') window.__wrAppReloadFromStorage(); } catch (_) {}
    wrToast('已保存到本机待办（可撤销）');
  }

  function qcParseDurationMinutes(text) {
    var t = String(text || '');
    var m = t.match(/(\d+)\s*(?:分钟|min)/i);
    if (m) return Math.max(1, parseInt(m[1], 10));
    m = t.match(/(\d+(?:\.\d+)?)\s*(?:小时|h)/i);
    if (m) return Math.max(1, Math.round(Number(m[1]) * 60));
    return null;
  }
  function qcParseSleepHours(text) {
    var t = String(text || '');
    var m = t.match(/(\d+(?:\.\d+)?)\s*(?:小时|h)/i);
    if (m) { var v = Number(m[1]); if (isFinite(v) && v > 0 && v <= 24) return v; }
    if (/睡够|充足|很好/.test(t)) return 8;
    return null;
  }
  function qcMoodKeyFromText(text) {
    var t = String(text || '');
    if (/低落|难过|郁闷|焦虑|不开心/.test(t)) return 'low';
    if (/困|累|疲惫|睡意/.test(t)) return 'sleepy';
    if (/专注|认真|心流/.test(t)) return 'focus';
    if (/元气|开心|高兴|快乐|兴奋|有活力/.test(t)) return 'energy';
    return 'calm';
  }
  function qcAllConfirmEnabled() {}

  function qcConfirmWrite(onlyId) {
    if (qcState.confirming || !qcState.draft) return;
    qcSyncDraftFromDom();
    var items = qcState.draft.items || [];
    if (!items.length) return;
    if (!items.some(function (x) { return x.include; })) { qcState.error = '请至少勾选一项要写入的草案'; qcState.version++; qcRender(true); return; }
    if (qcPendingIncluded()) { qcRefreshControls(); wrToast('有勾选的条目时间/信息待确认，请先确认或取消勾选'); return; }
    qcState.confirming = true;
    qcState.error = '';
    qcState.version++;
    qcRender(true);
    var batchId = qcState.draft.batchId;
    if (!batchId || qcState.confirmedBatches[batchId]) { qcState.confirming = false; return; }
    var nowIso = new Date().toISOString();
    var suffixBase = batchId.replace(/^qc_/, '');
    var st = D.loadState() || {};
    if (!Array.isArray(st.tasks)) st.tasks = [];
    if (!Array.isArray(st.memos)) st.memos = [];
    var events = scheduleEventsRead().map(scheduleNormalizeEvent).filter(Boolean);
    var expenses = expenseRecordsRead();
    var reminders = remindersRead();
    var newTasks = [], newMemos = [], newCreated = [];
    var failedItems = [];
    var succeededItems = [];
    var modifiedExisting = false;
    var modifiedChanges = [];
    // 预计算日程/待办，便于把同批提醒合并到对应条目
    var preIncluded = items.filter(function (it) { return it.include && (!onlyId || it.draft_id === onlyId); });
    var clean = function (s) { return String(s || '').replace(/\s+/g, ' ').trim(); };

    preIncluded.forEach(function (it) {
      if (!it || !it.include) return;
      try {
        var title = clean(it.title);
        var date = String(it.date || '').trim();
        var startTime = String(it.start_time || '').trim();
        var endTime = String(it.end_time || '').trim();
        var amount = it.amount === '' || it.amount == null ? NaN : Number(it.amount);
        var err = qcValidateItem(it, date, startTime, endTime, amount);
        if (err) { failedItems.push(Object.assign({}, it, { lastError: err })); return; }
        var sid = qcBatchSuffix(batchId, it.draft_id);
        if (it.type === 'todo') {
          var tid = 't_qc_' + sid;
          var dueAt = qcComputeClientDueAt(date, startTime);
          // 同批中匹配的提醒时间会应用到待办 dueAt（下面统一处理）
          var existingTask = st.tasks.filter(function (t) { return t && t.id === tid; })[0];
          var taskObj = existingTask || { id: tid, title: title, category: 'life', priority: 2, done: false, dueAt: dueAt || null };
          if (!existingTask) { st.tasks.push(taskObj); newTasks.push(taskObj); newCreated.push({ type: 'task', id: tid, snapshot: { title: taskObj.title, dueAt: taskObj.dueAt || null, done: !!taskObj.done } }); }
          succeededItems.push({ item: it, refType: 'task', refId: tid });
          return;
        }
        if (it.type === 'event') {
          var eid = 'ev_' + sid;
          var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
          var sm = /^(\d{2}):(\d{2})$/.exec(startTime);
          var sd = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(sm[1]), Number(sm[2]), 0, 0);
          var ed;
          if (endTime) {
            var em = /^(\d{2}):(\d{2})$/.exec(endTime);
            ed = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(em[1]), Number(em[2]), 0, 0);
            if (ed.getTime() <= sd.getTime()) ed = new Date(ed.getTime() + 24 * 3600 * 1000);
          } else ed = new Date(sd.getTime() + 60 * 60000);
          var ev = scheduleNormalizeEvent({
            id: eid, title: title, startAt: sd.toISOString(), endAt: ed.toISOString(),
            timezone: it.timezone || scheduleTzLabel(new Date().getTimezoneOffset()),
            source: 'capture', createdAt: nowIso, updatedAt: nowIso,
            reminder: { enabled: false }, cancelledAt: null
          });
          if (!events.some(function (x) { return x.id === eid; })) { events.push(ev); newCreated.push({ type: 'event', id: eid, snapshot: { title: ev.title, startAt: ev.startAt, endAt: ev.endAt, cancelledAt: ev.cancelledAt || null } }); }
          succeededItems.push({ item: it, refType: 'event', refId: eid });
          return;
        }
        if (it.type === 'memo' || it.type === 'inspiration') {
          var mid = 'm_' + sid;
          var memoObj = { id: mid, title: title, content: String(it.content || '').trim().slice(0, 300), pinned: false, updatedAt: nowIso };
          if (!st.memos.some(function (m) { return m && m.id === mid; })) { st.memos.unshift(memoObj); newMemos.push(memoObj); newCreated.push({ type: 'memo', id: mid, snapshot: { title: memoObj.title, content: memoObj.content, pinned: !!memoObj.pinned } }); }
          succeededItems.push({ item: it, refType: 'memo', refId: mid });
          return;
        }
        if (it.type === 'expense') {
          var xid = 'ex_' + sid;
          var expDate = date || occDateKey(new Date());
          var expObj = { id: xid, title: title, amount: Math.round(amount * 100) / 100, currency: String(it.currency || 'CNY').toUpperCase(), category: clean(it.category) || '其他', date: expDate, note: clean(it.content), source: 'capture', createdAt: nowIso, updatedAt: nowIso };
          if (!expenses.some(function (x) { return x.id === xid; })) { expenses.push(expObj); newCreated.push({ type: 'expense', id: xid, snapshot: { title: expObj.title, amount: expObj.amount, currency: expObj.currency, date: expObj.date } }); }
          succeededItems.push({ item: it, refType: 'expense', refId: xid });
          return;
        }
        if (it.type === 'reminder') {
          // 先尝试合并到同批的待办或日程（同一个动作的提醒不重复建档）
          var targetTodo = succeededItems.filter(function (x) { return x.refType === 'task' && qcSameTitle(x.item.title, title); })[0];
          var targetEv = succeededItems.filter(function (x) { return x.refType === 'event' && qcSameTitle(x.item.title, title); })[0];
          if (targetTodo) {
            var todoObj = st.tasks.filter(function (t) { return t && t.id === targetTodo.refId; })[0];
            var remAt = qcComputeClientDueAt(date, startTime);
            if (todoObj && remAt) {
              var prevDueAt = todoObj.dueAt || null;
              if (todoObj.dueAt !== remAt) { modifiedExisting = true; todoObj.dueAt = remAt; modifiedChanges.push({ type: 'task-due', id: todoObj.id, prev: prevDueAt, next: remAt }); }
              targetTodo.reminderMerged = true;
            }
            succeededItems.push({ item: it, refType: 'task_reminder', refId: targetTodo.refId });
            return;
          }
          if (targetEv) {
            var evObj = events.filter(function (x) { return x.id === targetEv.refId; })[0];
            if (evObj) {
              var prevRemEnabled = !!(evObj.reminder && evObj.reminder.enabled);
              evObj.reminder = { enabled: true, channel: 'in-page-or-system' }; evObj.updatedAt = nowIso; modifiedExisting = true;
              if (!prevRemEnabled) modifiedChanges.push({ type: 'event-reminder', id: evObj.id, prev: false, next: true });
            }
            succeededItems.push({ item: it, refType: 'event_reminder', refId: targetEv.refId });
            return;
          }
          var rid = 'rem_' + sid;
          var remAtIso = qcComputeClientDueAt(date, startTime);
          var remObj = { id: rid, title: title, remindAt: remAtIso, createdAt: nowIso, updatedAt: nowIso, done: false, source: 'capture' };
          if (!reminders.some(function (r) { return r && r.id === rid; })) { reminders.push(remObj); newCreated.push({ type: 'reminder', id: rid, snapshot: { title: remObj.title, remindAt: remObj.remindAt, done: !!remObj.done } }); }
          succeededItems.push({ item: it, refType: 'reminder', refId: rid });
          return;
        }
        var todayKeyQ = occDateKey(new Date());
        if (it.type === 'fitness') {
          st.sports = st.sports && typeof st.sports === 'object' ? st.sports : { prefs: {}, logs: {}, runs: [] };
          st.sports.logs = st.sports.logs && typeof st.sports.logs === 'object' ? st.sports.logs : {};
          var prevFit = st.sports.logs[todayKeyQ] ? JSON.parse(JSON.stringify(st.sports.logs[todayKeyQ])) : null;
          var fitMins = qcParseDurationMinutes(title + ' ' + (it.content || '')) || 30;
          var newFit = { activity: title || '运动', minutes: fitMins, note: clean(it.content || '') };
          st.sports.logs[todayKeyQ] = newFit;
          var fitId = 'sports:' + todayKeyQ + ':' + sid;
          newCreated.push({ type: 'sports-log', id: fitId, snapshot: { day: todayKeyQ, prev: prevFit, next: JSON.parse(JSON.stringify(newFit)) } });
          succeededItems.push({ item: it, refType: 'sports', refId: fitId });
          return;
        }
        if (it.type === 'meal') {
          st.meals = st.meals && typeof st.meals === 'object' ? st.meals : { logs: {} };
          st.meals.logs = st.meals.logs && typeof st.meals.logs === 'object' ? st.meals.logs : {};
          var prevMeal = st.meals.logs[todayKeyQ] ? JSON.parse(JSON.stringify(st.meals.logs[todayKeyQ])) : null;
          var curMeal = Object.assign({ breakfast: false, lunch: false, dinner: false, note: '' }, prevMeal || {});
          if (/早餐|早饭/.test(title)) curMeal.breakfast = true;
          if (/午餐|午饭/.test(title)) curMeal.lunch = true;
          if (/晚餐|晚饭/.test(title)) curMeal.dinner = true;
          var mealNote = clean(it.content || it.title || '饮食记录');
          curMeal.note = curMeal.note ? (String(curMeal.note).slice(0, 200) + '；' + mealNote).slice(0, 300) : mealNote.slice(0, 300);
          st.meals.logs[todayKeyQ] = curMeal;
          var mealId = 'meal:' + todayKeyQ + ':' + sid;
          newCreated.push({ type: 'meal-log', id: mealId, snapshot: { day: todayKeyQ, prev: prevMeal, next: JSON.parse(JSON.stringify(curMeal)) } });
          succeededItems.push({ item: it, refType: 'meal', refId: mealId });
          return;
        }
        if (it.type === 'water') {
          st.customModules = Array.isArray(st.customModules) ? st.customModules : [];
          var waterCm = st.customModules.filter(function (m) { return m && (m.id === 'cm_water' || /喝水|饮水/.test(String(m.name || ''))); })[0];
          var createdCm = false;
          if (!waterCm) {
            waterCm = { id: 'cm_water', name: '喝水', icon: 'water', color: '#0E7490', category: 'auto', plan: { tasks: [], dailyTips: [], reasons: [], conclusion: '', metrics: { items: [] }, safetyTips: [], alternatives: [] }, checkIns: {}, records: {}, taskDone: {}, progressLog: [] };
            st.customModules.unshift(waterCm);
            createdCm = true;
          }
          waterCm.records = waterCm.records && typeof waterCm.records === 'object' ? waterCm.records : {};
          var prevWater = waterCm.records[todayKeyQ] ? JSON.parse(JSON.stringify(waterCm.records[todayKeyQ])) : null;
          var newWater = { text: (clean(it.title || '喝水') + (it.content ? ' · ' + clean(it.content) : '')).slice(0, 200), at: nowIso };
          waterCm.records[todayKeyQ] = newWater;
          var waterId = 'water:' + todayKeyQ + ':' + sid;
          newCreated.push({ type: 'water-log', id: waterId, snapshot: { cmId: waterCm.id, cmCreated: createdCm, day: todayKeyQ, prev: prevWater, next: JSON.parse(JSON.stringify(newWater)) } });
          succeededItems.push({ item: it, refType: 'water', refId: waterId });
          return;
        }
        if (it.type === 'sleep') {
          st.sleep = st.sleep && typeof st.sleep === 'object' ? st.sleep : { logs: {} };
          st.sleep.logs = st.sleep.logs && typeof st.sleep.logs === 'object' ? st.sleep.logs : {};
          var prevSleep = st.sleep.logs[todayKeyQ] ? JSON.parse(JSON.stringify(st.sleep.logs[todayKeyQ])) : null;
          var curSleep = Object.assign({}, prevSleep || {});
          var hrsQ = qcParseSleepHours(title + ' ' + (it.content || ''));
          if (hrsQ != null) curSleep.hours = hrsQ;
          curSleep.note = clean(it.title || it.content || '睡眠记录').slice(0, 200);
          st.sleep.logs[todayKeyQ] = curSleep;
          var sleepId = 'sleep:' + todayKeyQ + ':' + sid;
          newCreated.push({ type: 'sleep-log', id: sleepId, snapshot: { day: todayKeyQ, prev: prevSleep, next: JSON.parse(JSON.stringify(curSleep)) } });
          succeededItems.push({ item: it, refType: 'sleep', refId: sleepId });
          return;
        }
        if (it.type === 'mood') {
          st.moods = st.moods && typeof st.moods === 'object' ? st.moods : {};
          var hadMood = Object.prototype.hasOwnProperty.call(st.moods, todayKeyQ);
          var prevMood = hadMood ? st.moods[todayKeyQ] : null;
          var mkQ = qcMoodKeyFromText(title + ' ' + (it.content || ''));
          st.moods[todayKeyQ] = mkQ;
          var moodId = 'mood:' + todayKeyQ + ':' + sid;
          newCreated.push({ type: 'mood-log', id: moodId, snapshot: { day: todayKeyQ, had: hadMood, prev: prevMood, next: mkQ } });
          succeededItems.push({ item: it, refType: 'mood', refId: moodId });
          return;
        }
        if (it.type === 'study') {
          var gidQ = 'gp_qc_' + sid;
          var plansQ = typeof goalPlansRead === 'function' ? goalPlansRead() : [];
          if (!plansQ.some(function (p) { return p && p.id === gidQ; })) {
            var targetQ = date || occDateKey(new Date(Date.now() + 7 * 86400000));
            var shortT = title.slice(0, 40) || '学习计划';
            var planQ = {
              id: gidQ, title: title.slice(0, 80), targetDate: targetQ,
              weeklyFrequency: '每周 3 次，每次 30 分钟', currentStatus: '', summary: '由一句话记录整理的本地学习计划',
              status: 'active', createdAt: nowIso, updatedAt: nowIso,
              first_action: { action_id: 'a_qc_' + sid, title: '先迈出第一步：' + shortT, reason: '从最小的一步开始', effort: '15 分钟', done: false, doneAt: null },
              phases: [{ phase_id: 'p_qc_' + sid, title: shortT, milestone: '完成「' + shortT.slice(0, 30) + '」', deliverable: '可检查的学习成果', reason: '来自一句话记录', effort: '1 周',
                steps: [{ step_id: 's_qc_' + sid, title: '完成「' + shortT + '」', reason: '', effort: '30 分钟', done: false, doneAt: null }] }],
              todoTaskIds: []
            };
            if (typeof goalPersistPlans === 'function') goalPersistPlans(plansQ.concat([planQ]));
            newCreated.push({ type: 'study-plan', id: gidQ, snapshot: { title: planQ.title } });
          }
          succeededItems.push({ item: it, refType: 'study', refId: gidQ });
          return;
        }
        if (it.type === 'inbox') {
          var inboxRec = null;
          try {
            if (window.__wrInboxBridge && typeof window.__wrInboxBridge.add === 'function') inboxRec = window.__wrInboxBridge.add(clean(it.source_text || it.title || ''), { category: '未分类' });
          } catch (_) {}
          if (inboxRec && inboxRec.id) newCreated.push({ type: 'inbox', id: inboxRec.id, snapshot: { text: inboxRec.text } });
          succeededItems.push({ item: it, refType: 'inbox', refId: inboxRec ? inboxRec.id : '' });
          return;
        }
      } catch (e) {
        failedItems.push(Object.assign({}, it, { lastError: '写入失败：' + (e && e.message ? e.message : '未知错误') + '，可重试' }));
      }
    });

    // 合并提醒对待办 dueAt 的更新
    succeededItems.forEach(function (x) { if (x.reminderMerged) { var t = st.tasks.filter(function (tt) { return tt && tt.id === x.refId; })[0]; if (t) { /* 已写入 todoObj */ } } });

    try {
      if (newCreated.length || modifiedExisting) {
        if (newTasks.length) addExternalTasks(newTasks);
        if (newMemos.length) addExternalMemos(newMemos);
        scheduleEventsWrite(events);
        expenseRecordsWrite(expenses);
        remindersWrite(reminders);
        st.scheduleEvents = events;
        st.expenseRecords = expenses;
        st.scheduleReminders = reminders;
        D.saveState(st);
        try { if (typeof window.__wrAppReloadFromStorage === 'function') window.__wrAppReloadFromStorage(); } catch (_) {}
      }
    } catch (e) {
      // 整体存储写入失败：把本次所有已处理的条目按失败保留在草案中，并撤销内存/保护层里预写的任务/备忘
      if (newTasks.length) removeExternalTasks(newTasks.map(function (x) { return x.id; }));
      if (newMemos.length) removeExternalMemos(newMemos.map(function (x) { return x.id; }));
      preIncluded.forEach(function (it) { failedItems.push(Object.assign({}, it, { lastError: '本机存储写入失败，请重试（未重复创建）' })); });
      newCreated = [];
    }

    var prevUndo = qcState.lastUndo && qcState.lastUndo.batchId === batchId ? qcState.lastUndo : null;
    var mergedCreated = prevUndo && Array.isArray(prevUndo.created) ? prevUndo.created.slice() : [];
    newCreated.forEach(function (c) { if (!mergedCreated.some(function (m) { return m.type === c.type && m.id === c.id; })) mergedCreated.push(c); });
    var mergedModified = prevUndo && Array.isArray(prevUndo.modified) ? prevUndo.modified.slice() : [];
    modifiedChanges.forEach(function (mc) { if (!mergedModified.some(function (m) { return m.type === mc.type && m.id === mc.id; })) mergedModified.push(mc); });
    if (mergedCreated.length || mergedModified.length) {
      var undo = { batchId: batchId, created: mergedCreated, modified: mergedModified, count: mergedCreated.length, at: Date.now(), owner: qcOwnerKey() };
      qcWriteUndo(undo);
      qcState.lastUndo = undo;
    }
    if (failedItems.length) {
      if (failedItems.length === preIncluded.length) {
        qcState.draft.items = failedItems;
        qcState.error = '没有写入任何条目：' + failedItems[0].lastError;
        qcPersistDraft();
        qcState.confirming = false;
        qcState.version++;
        qcRender(true);
        wrToast('写入失败：' + failedItems[0].lastError);
        return;
      }
      // 部分成功：只保留失败项与未选中项，成功项从草案移除
      var notIncluded = items.filter(function (it) { return !it.include || (onlyId && it.draft_id !== onlyId); });
      notIncluded.forEach(function (it) { it.include = true; });
      qcState.draft.items = notIncluded.concat(failedItems);
      qcState.notice = '已写入 ' + mergedCreated.length + ' 项；' + failedItems.length + ' 项未写入：' + failedItems.map(function (f) { return (QC_TYPE_LABELS[f.type] || f.type) + '「' + String(f.title || '').slice(0, 12) + '」' + f.lastError; }).join('；') + '。修正后点击「重试未完成的 N 项」。';
      qcPersistDraft();
      qcState.confirming = false;
      qcState.version++;
      qcRender(true);
      wrToast('部分写入完成：成功 ' + mergedCreated.length + ' 项，失败 ' + failedItems.length + ' 项');
      return;
    }
    // 全部成功
    qcState.confirmedBatches[batchId] = true;
    var totalCreated = mergedCreated.length;
    var typeNames = [];
    mergedCreated.forEach(function (c) {
      var label = c.type === 'task' ? '待办/提醒' : (c.type === 'event' ? '日程' : (c.type === 'memo' ? '备忘/灵感' : (c.type === 'expense' ? '消费' : (c.type === 'sports-log' ? '运动' : (c.type === 'meal-log' ? '饮食' : (c.type === 'water-log' ? '喝水' : (c.type === 'sleep-log' ? '睡眠' : (c.type === 'mood-log' ? '心情' : (c.type === 'study-plan' ? '学习计划' : (c.type === 'inbox' ? '待整理' : c.type))))))))));
      if (typeNames.indexOf(label) < 0) typeNames.push(label);
    });
    if (qcState.inboxItemId && window.__wrInboxBridge && typeof window.__wrInboxBridge.remove === 'function') {
      try { window.__wrInboxBridge.remove(qcState.inboxItemId); } catch (_) {}
    }
    qcState.inboxItemId = '';
    // 未选中的条目保留为下一批草案（支持只保存选中内容 / 单条确认，不会静默丢弃）
    var remainingItems = items.filter(function (it) {
      return !preIncluded.some(function (p) { return p.draft_id === it.draft_id; });
    });
    if (remainingItems.length) {
      remainingItems.forEach(function (it) { it.include = true; it.lastError = ''; });
      qcState.draft = { batchId: qcNewBatchId(), items: remainingItems, clarificationQuestion: qcState.draft && qcState.draft.clarificationQuestion ? qcState.draft.clarificationQuestion : '' };
      qcPersistDraft();
      qcState.notice = '已写入 ' + totalCreated + ' 项（' + typeNames.join('、') + '）；其余 ' + remainingItems.length + ' 项仍保留在草案中。可撤销本次添加。';
      qcState.confirming = false;
      qcState.version++;
      qcRender(true);
      wrToast('已写入 ' + totalCreated + ' 项，剩余 ' + remainingItems.length + ' 项待确认');
      return;
    }
    qcState.draft = null;
    qcState.text = '';
    qcSaveInput('');
    qcPersistDraft();
    qcState.notice = '已写入 ' + totalCreated + ' 项（' + typeNames.join('、') + '）。如不需要，可点击「撤销本次添加」；也可以去今天或日程查看。';
    qcState.confirming = false;
    qcState.version++;
    qcRender(true);
    wrToast('已写入 ' + totalCreated + ' 项（可撤销）');
  }
  function qcConfirmItem(id) {
    if (!id || !qcState.draft) return;
    qcSyncDraftFromDom();
    var it = qcFindItem(id);
    if (!it) return;
    it.include = true;
    qcConfirmWrite(id);
  }
  function qcConfirmAll() {
    if (!qcState.draft) return;
    qcSyncDraftFromDom();
    qcState.draft.items.forEach(function (it) { it.include = true; });
    qcConfirmWrite();
  }
  function qcPendingIncluded() {
    return (qcState.draft && Array.isArray(qcState.draft.items) ? qcState.draft.items : []).some(qcIsPendingItem);
  }

  function qcUndoLast() {
    if (qcState.undoing) return;
    var undo = qcState.lastUndo || qcReadUndo();
    var created = undo && Array.isArray(undo.created) ? undo.created : [];
    var modifiedList = undo && Array.isArray(undo.modified) ? undo.modified : [];
    if (!undo || (!created.length && !modifiedList.length)) {
      qcState.lastUndo = null;
      qcWriteUndo(null);
      qcState.version++;
      qcRender(true);
      return;
    }
    if (!undo.owner) undo.owner = '__local__';
    if (undo.owner !== qcOwnerKey()) {
      // 当前账号不是该撤销批次的归属账号：不操作数据
      qcState.lastUndo = null;
      qcState.version++;
      qcRender(true);
      return;
    }
    qcState.undoing = true;
    qcState.version++;
    qcRender(true);
    try {
      var st = D.loadState() || {};
      var removed = 0, restored = 0, skippedModified = 0;
      function same(a, b) { return a === b || (a == null && b == null) || (!!a === !!b && String(a) == String(b)); }
      function byType(tp) { return created.filter(function (c) { return c.type === tp; }); }

      // 待办（新建）
      var taskEntries = byType('task');
      if (taskEntries.length) {
        var tasks = Array.isArray(st.tasks) ? st.tasks : [];
        var removeTaskIds = [];
        var deletedTaskIds = [];
        taskEntries.forEach(function (ce) {
          var t = tasks.filter(function (x) { return x && x.id === ce.id; })[0];
          if (!t) { deletedTaskIds.push(ce.id); return; }
          var sn = ce.snapshot;
          if (sn && (!same(t.title, sn.title) || !same(t.dueAt || null, sn.dueAt || null) || !!t.done !== !!sn.done)) { skippedModified++; return; }
          removeTaskIds.push(ce.id);
        });
        if (removeTaskIds.length) {
          var idSet = {}; removeTaskIds.forEach(function (id) { idSet[id] = true; });
          var before = tasks.length;
          st.tasks = tasks.filter(function (t) { return !(t && idSet[t.id]); });
          removed += before - st.tasks.length;
          removeExternalTasks(removeTaskIds);
        }
        deletedTaskIds.forEach(function (id) { try { removeExternalTasks([id]); } catch (_) {} });
      }
      // 备忘（新建）
      var memoEntries = byType('memo');
      if (memoEntries.length) {
        var memos = Array.isArray(st.memos) ? st.memos : [];
        var removeMemoIds = [];
        memoEntries.forEach(function (ce) {
          var m = memos.filter(function (x) { return x && x.id === ce.id; })[0];
          if (!m) return;
          var sn = ce.snapshot;
          if (sn && (!same(m.title, sn.title) || !same(m.content || '', sn.content || '') || !!m.pinned !== !!sn.pinned)) { skippedModified++; return; }
          removeMemoIds.push(ce.id);
        });
        if (removeMemoIds.length) {
          var mSet = {}; removeMemoIds.forEach(function (id) { mSet[id] = true; });
          var bm = memos.length;
          st.memos = memos.filter(function (m) { return !(m && mSet[m.id]); });
          removed += bm - st.memos.length;
          removeExternalMemos(removeMemoIds);
        }
      }
      // 日程（新建）
      var evs = scheduleEventsRead();
      var evChanged = false;
      var eventEntries = byType('event');
      if (eventEntries.length) {
        var eSet = {};
        eventEntries.forEach(function (ce) {
          var ev = evs.filter(function (x) { return x && x.id === ce.id; })[0];
          if (!ev) return;
          var sn = ce.snapshot;
          if (sn && (!same(ev.title, sn.title) || !same(ev.startAt, sn.startAt) || !same(ev.endAt, sn.endAt) || !same(ev.cancelledAt || null, sn.cancelledAt || null))) { skippedModified++; return; }
          eSet[ce.id] = true;
        });
        var be = evs.length;
        evs = evs.filter(function (ev) { return !(ev && eSet[ev.id]); });
        removed += be - evs.length;
        evChanged = be !== evs.length;
      }
      // 消费（新建）
      var expenseEntries = byType('expense');
      if (expenseEntries.length) {
        var exs = expenseRecordsRead();
        var xSet = {};
        expenseEntries.forEach(function (ce) {
          var ex = exs.filter(function (x) { return x && x.id === ce.id; })[0];
          if (!ex) return;
          var sn = ce.snapshot;
          if (sn && (!same(ex.title, sn.title) || !same(Number(ex.amount), Number(sn.amount)) || !same(ex.currency || 'CNY', sn.currency || 'CNY') || !same(ex.date, sn.date))) { skippedModified++; return; }
          xSet[ce.id] = true;
        });
        var bx = exs.length;
        exs = exs.filter(function (ex) { return !(ex && xSet[ex.id]); });
        removed += bx - exs.length;
        expenseRecordsWrite(exs);
        st.expenseRecords = exs;
      }
      // 提醒（新建）
      var reminderEntries = byType('reminder');
      if (reminderEntries.length) {
        var rems = remindersRead();
        var rSet = {};
        reminderEntries.forEach(function (ce) {
          var rm = rems.filter(function (x) { return x && x.id === ce.id; })[0];
          if (!rm) return;
          var sn = ce.snapshot;
          if (sn && (!same(rm.title, sn.title) || !same(rm.remindAt, sn.remindAt) || !!rm.done !== !!sn.done)) { skippedModified++; return; }
          rSet[ce.id] = true;
        });
        var br = rems.length;
        rems = rems.filter(function (rm) { return !(rm && rSet[rm.id]); });
        removed += br - rems.length;
        remindersWrite(rems);
        st.scheduleReminders = rems;
      }
      // task-023：日志型记录（运动/饮食/喝水/睡眠/心情）、学习计划与待整理的撤销（修改过的记录保留）
      function qcSameObj(a, b) { return JSON.stringify(a == null ? null : a) === JSON.stringify(b == null ? null : b); }
      created.forEach(function (ce) {
        if (!ce || !ce.snapshot) return;
        if (ce.type === 'sports-log') {
          var sp = st.sports && st.sports.logs ? st.sports.logs : null;
          if (!sp || !ce.snapshot.day) return;
          if (!qcSameObj(sp[ce.snapshot.day], ce.snapshot.next)) { skippedModified++; return; }
          if (ce.snapshot.prev == null) delete sp[ce.snapshot.day]; else sp[ce.snapshot.day] = ce.snapshot.prev;
          restored++;
        } else if (ce.type === 'meal-log') {
          var ml = st.meals && st.meals.logs ? st.meals.logs : null;
          if (!ml || !ce.snapshot.day) return;
          if (!qcSameObj(ml[ce.snapshot.day], ce.snapshot.next)) { skippedModified++; return; }
          if (ce.snapshot.prev == null) delete ml[ce.snapshot.day]; else ml[ce.snapshot.day] = ce.snapshot.prev;
          restored++;
        } else if (ce.type === 'water-log') {
          var cms = Array.isArray(st.customModules) ? st.customModules : [];
          var wc = cms.filter(function (m) { return m && m.id === ce.snapshot.cmId; })[0];
          if (!wc) return;
          wc.records = wc.records && typeof wc.records === 'object' ? wc.records : {};
          if (!qcSameObj(wc.records[ce.snapshot.day], ce.snapshot.next)) { skippedModified++; return; }
          if (ce.snapshot.cmCreated && Object.keys(wc.records).filter(function (k) { return k !== ce.snapshot.day; }).length === 0) {
            st.customModules = cms.filter(function (m) { return m !== wc; });
          } else if (ce.snapshot.prev == null) delete wc.records[ce.snapshot.day];
          else wc.records[ce.snapshot.day] = ce.snapshot.prev;
          restored++;
        } else if (ce.type === 'sleep-log') {
          var sl = st.sleep && st.sleep.logs ? st.sleep.logs : null;
          if (!sl || !ce.snapshot.day) return;
          if (!qcSameObj(sl[ce.snapshot.day], ce.snapshot.next)) { skippedModified++; return; }
          if (ce.snapshot.prev == null) delete sl[ce.snapshot.day]; else sl[ce.snapshot.day] = ce.snapshot.prev;
          restored++;
        } else if (ce.type === 'mood-log') {
          if (!st.moods || !ce.snapshot.day) return;
          if (!qcSameObj(st.moods[ce.snapshot.day], ce.snapshot.next)) { skippedModified++; return; }
          if (!ce.snapshot.had) delete st.moods[ce.snapshot.day]; else st.moods[ce.snapshot.day] = ce.snapshot.prev;
          restored++;
        } else if (ce.type === 'study-plan') {
          var pls = typeof goalPlansRead === 'function' ? goalPlansRead() : [];
          var beforeN = pls.length;
          pls = pls.filter(function (p) { return !(p && p.id === ce.id); });
          if (pls.length !== beforeN) { if (typeof goalPersistPlans === 'function') goalPersistPlans(pls); restored++; }
        } else if (ce.type === 'inbox') {
          try { if (window.__wrInboxBridge && typeof window.__wrInboxBridge.remove === 'function') window.__wrInboxBridge.remove(ce.id); restored++; } catch (_) {}
        }
      });
      // 本批对已有记录的修改（提醒合并到待办截止/日程提醒开关）：恢复原值；若已被用户再次修改则保留
      modifiedList.forEach(function (mc) {
        if (!mc || !mc.id) return;
        if (mc.type === 'task-due') {
          var tasks2 = Array.isArray(st.tasks) ? st.tasks : [];
          var t2 = tasks2.filter(function (x) { return x && x.id === mc.id; })[0];
          if (!t2) return;
          if (same(t2.dueAt || null, mc.next || null)) { t2.dueAt = mc.prev || null; restored++; }
          else if (!same(t2.dueAt || null, mc.prev || null)) skippedModified++;
        } else if (mc.type === 'event-reminder') {
          var ev2 = evs.filter(function (x) { return x && x.id === mc.id; })[0];
          if (!ev2) return;
          var curEn = !!(ev2.reminder && ev2.reminder.enabled);
          if (curEn === !!mc.next) { ev2.reminder = Object.assign({}, ev2.reminder || {}, { enabled: !!mc.prev, channel: 'in-page-or-system' }); evChanged = true; restored++; }
          else if (curEn !== !!mc.prev) skippedModified++;
        }
      });
      if (evChanged) {
        scheduleEventsWrite(evs);
        st.scheduleEvents = evs;
      }
      D.saveState(st);
      try { if (typeof window.__wrAppReloadFromStorage === 'function') window.__wrAppReloadFromStorage(); } catch (_) {}
      qcState.lastUndo = null;
      qcWriteUndo(null);
      qcState.undoing = false;
      var msg = removed > 0
        ? ('已撤销：只移除了本批实际创建的 ' + removed + ' 项记录' + (restored ? '，恢复 ' + restored + ' 项本批修改' : '') + (skippedModified ? '；' + skippedModified + ' 项已被你修改，已保留修改' : '') + '，其他数据未受影响。')
        : (restored > 0 ? ('已撤销本批修改 ' + restored + ' 项' + (skippedModified ? '；' + skippedModified + ' 项已被你修改，已保留修改' : '') + '。') : (skippedModified > 0 ? ('本批 ' + skippedModified + ' 项记录已被你修改，已保留修改，未移除任何内容。') : '本批新增的记录已不存在，未改动其他数据。'));
      qcState.notice = msg;
      qcState.version++;
      qcRender(true);
      wrToast(removed > 0 ? ('已撤销本次添加（移除 ' + removed + ' 项新增记录）') : (restored > 0 ? '已撤销本批修改' : '没有可移除的本批记录'));
    } catch (_) {
      qcState.undoing = false;
      qcState.error = '撤销失败，请重试';
      qcState.version++;
      qcRender(true);
    }
  }

  (function bindQuickCaptureEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var root = document.getElementById('wr-quick-capture');
      if (!root || !root.contains(t)) return;
      if (t.closest('#wr-qc-generate')) {
        e.preventDefault(); e.stopPropagation();
        qcGenerate();
        return;
      }
      if (t.closest('#wr-qc-confirm')) {
        e.preventDefault(); e.stopPropagation();
        qcConfirmWrite();
        return;
      }
      if (t.closest('#wr-qc-confirm-all')) {
        e.preventDefault(); e.stopPropagation();
        qcConfirmAll();
        return;
      }
      var saveItemBtn = t.closest('[data-qc-action="save-item"]');
      if (saveItemBtn) {
        e.preventDefault(); e.stopPropagation();
        qcConfirmItem(saveItemBtn.getAttribute('data-qc-id') || '');
        return;
      }
      var editItemBtn = t.closest('[data-qc-action="edit-item"]');
      if (editItemBtn) {
        e.preventDefault(); e.stopPropagation();
        var editId = editItemBtn.getAttribute('data-qc-id') || '';
        var itemEl = root.querySelector('[data-qc-item="' + editId + '"]');
        if (itemEl) {
          var inp = itemEl.querySelector('[data-qc-field="title"]') || itemEl.querySelector('input, textarea');
          if (inp) { try { inp.scrollIntoView({ block: 'center' }); inp.focus(); inp.select && inp.select(); } catch (_) {} }
        }
        return;
      }
      if (t.closest('#wr-qc-cancel')) {
        e.preventDefault(); e.stopPropagation();
        qcState.draft = null;
        qcState.unsupported = '';
        qcState.error = '';
        qcPersistDraft();
        qcState.version++;
        qcRender(true);
        return;
      }
      if (t.closest('#wr-qc-undo')) {
        e.preventDefault(); e.stopPropagation();
        qcUndoLast();
        return;
      }
      if (t.closest('#wr-qc-direct-save') || t.closest('[data-qc-action="direct-save"]')) {
        e.preventDefault(); e.stopPropagation();
        qcDirectSaveLocal();
        return;
      }
      var manualBtn = t.closest('[data-qc-action="manual"]');
      if (manualBtn) {
        e.preventDefault(); e.stopPropagation();
        var kind = manualBtn.getAttribute('data-qc-manual');
        var originalText = String(qcState.text || '');
        // task-014：进入手动记录即作废旧请求，晚到响应不覆盖手动填写；
        // 先收起快记弹层，避免遮挡手动记录弹层（原文已保留并预填到手动表单）
        qcCancelPendingGeneration();
        qcState.error = '';
        qcState.version++;
        qcRender(true);
        try { if (typeof closeQuickCaptureSheet === 'function') closeQuickCaptureSheet(false); } catch (_) {}
        if (kind === 'schedule') {
          openScheduleModal(occDateKey(new Date()), { focusTitle: true });
          setTimeout(function () { var el = document.querySelector('#wr-sched-title'); if (el && !el.value && originalText) el.value = originalText.slice(0, 80); }, 60);
          return;
        }
        var b = document.createElement('button');
        b.type = 'button'; b.setAttribute('data-open-modal', kind === 'memo' ? 'memo' : 'tasks');
        b.style.position = 'fixed'; b.style.left = '-9999px'; b.setAttribute('aria-hidden', 'true'); b.tabIndex = -1;
        document.body.appendChild(b); b.click(); b.remove();
        setTimeout(function () {
          if (!originalText) return;
          if (kind === 'memo') {
            var mc = document.querySelector('#memo-add-form textarea[name="content"]');
            if (mc && !mc.value) mc.value = originalText.slice(0, 300);
          } else {
            var ti = document.querySelector('#task-add-form input[name="title"]');
            if (ti && !ti.value) ti.value = originalText.slice(0, 80);
          }
        }, 80);
        return;
      }
      var locateBtn = t.closest('[data-qc-action="locate-missing"]');
      if (locateBtn && qcState.draft) {
        e.preventDefault(); e.stopPropagation();
        qcSyncDraftFromDom();
        var lm = qcFindItem(locateBtn.getAttribute('data-qc-id') || '');
        if (lm) {
          var itemEl = root.querySelector('[data-qc-item="' + lm.draft_id + '"]');
          var target = null;
          if (itemEl) {
            if (!String(lm.title || '').trim()) target = itemEl.querySelector('[data-qc-field="title"]');
            if (!target && (lm.type === 'event' || lm.type === 'reminder')) {
              if (!lm.date) target = itemEl.querySelector('[data-qc-field="date"]');
              else if (!lm.start_time) target = itemEl.querySelector('[data-qc-field="start_time"]');
            }
            if (!target && lm.type === 'expense' && !(Number(lm.amount) > 0)) target = itemEl.querySelector('[data-qc-field="amount"]');
            if (!target) target = itemEl.querySelector('input, textarea, select');
          }
          if (target) { try { target.scrollIntoView({ block: 'center' }); target.focus(); } catch (_) {} }
        }
        return;
      }
      if (t.closest('[data-qc-action="go-today"]')) {
        e.preventDefault(); e.stopPropagation();
        closeQuickCaptureSheet(false);
        var dock = document.querySelector('.dock-item[data-tab="today"]');
        if (dock) dock.click();
        try { window.scrollTo(0, 0); } catch (_) {}
        return;
      }
      if (t.closest('[data-qc-action="view-schedule"]')) {
        e.preventDefault(); e.stopPropagation();
        openScheduleModal(occDateKey(new Date()), { focusTitle: false });
        return;
      }
      var confirmItemBtn = t.closest('[data-qc-action="confirm-item"]');
      if (confirmItemBtn && qcState.draft) {
        e.preventDefault(); e.stopPropagation();
        qcSyncDraftFromDom();
        var ci = qcFindItem(confirmItemBtn.getAttribute('data-qc-id') || '');
        if (ci) {
          var okc = qcMarkItemConfirmed(ci);
          if (!okc) { wrToast('请先补充该项的日期/时间或金额后再确认'); return; }
          ci.needs_confirmation = false;
          ci.uncertainties = (ci.uncertainties || []).filter(function (u) { return !/待确认|不明确|无法确认/.test(u); });
          qcPersistDraft();
          qcState.version++;
          qcRender(true);
          wrToast('已确认该项，可继续检查并写入');
        }
        return;
      }
      var delBtn = t.closest('[data-qc-action="delete-item"]');
      if (delBtn && qcState.draft) {
        e.preventDefault(); e.stopPropagation();
        var did = delBtn.getAttribute('data-qc-id') || '';
        qcSyncDraftFromDom();
        qcState.draft.items = qcState.draft.items.filter(function (x) { return x.draft_id !== did; });
        if (!qcState.draft.items.length) qcState.draft = null;
        qcPersistDraft();
        qcState.version++;
        qcRender(true);
      }
    }, true);
    document.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.id === 'wr-qc-input') {
        qcState.text = String(t.value || '').slice(0, 500);
        qcSaveInput(qcState.text);
        if (qcState.loading) {
          // task-014：进入新的输入时忽略旧请求响应
          qcCancelPendingGeneration();
          qcState.error = '';
          qcState.version++;
          try {
            var gb = document.getElementById('wr-qc-generate');
            if (gb) { gb.disabled = false; gb.textContent = getToken() ? '生成草案' : '生成草案（本地）'; }
            var loadingEl = document.querySelector('#wr-quick-capture .wr-qc-loading');
            if (loadingEl) loadingEl.remove();
          } catch (_) {}
        }
        return;
      }
      if (t.getAttribute && qcState.draft) {
        var field = t.getAttribute('data-qc-field');
        var item = qcFindItem(t.getAttribute('data-qc-id'));
        if (!item) return;
        if (field === 'title') { item.title = String(t.value || ''); item.lastError = ''; qcPersistDraft(); }
        else if (field === 'content') { item.content = String(t.value || ''); qcPersistDraft(); }
        else if (field === 'category') { item.category = String(t.value || ''); qcPersistDraft(); }
      }
    });
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.getAttribute) return;
      if (!qcState.draft) return;
      var field = t.getAttribute('data-qc-field');
      if (field !== 'include' && field !== 'type' && field !== 'date' && field !== 'start_time' && field !== 'end_time' && field !== 'amount' && field !== 'currency') return;
      var id = t.getAttribute('data-qc-id');
      var item = qcFindItem(id);
      if (!item) return;
      if (field === 'type') {
        qcSyncDraftFromDom();
        item.type = String(t.value || 'todo');
        item.lastError = '';
        item.user_confirmed = false;
        item.uncertainties = Array.isArray(item.uncertainties) ? item.uncertainties.filter(function (u) { return !/待确认|不明确|缺少/.test(u); }) : [];
        if (item.type === 'event' || item.type === 'reminder') {
          item.needs_confirmation = !(item.date && item.start_time);
          if (item.type === 'event' && item.start_time && !item.end_time) item.end_time = qcLpAddMin(item.start_time, 60);
          if (item.needs_confirmation) {
            item.uncertainties.push(item.type === 'event' ? '日程缺少明确日期或开始时间，请补充' : '提醒时间不明确，请补充日期与时间或删除该提醒');
          } else {
            item.user_confirmed = true;
          }
        } else if (item.type === 'expense') {
          item.needs_confirmation = !(Number(item.amount) > 0);
          if (item.needs_confirmation) item.uncertainties.push('金额无法确认，请手动填写正确的金额');
        } else {
          item.needs_confirmation = false;
          item.user_confirmed = true;
        }
        item.start_at = (item.type === 'event' && item.date && item.start_time) ? qcLpIso(item.date, item.start_time) : null;
        item.end_at = (item.type === 'event' && item.date && item.start_time && item.end_time) ? qcLpIso(item.date, item.end_time, (item.end_time <= item.start_time) ? 1 : 0) : null;
        qcPersistDraft();
        qcState.version++;
        qcRender(true);
        return;
      }
      if (field === 'include') {
        qcSyncDraftFromDom();
        item.include = !!t.checked;
        qcPersistDraft();
        qcRefreshControls();
        var rootI = document.getElementById('wr-quick-capture');
        if (rootI) {
          var btnI = rootI.querySelector('#wr-qc-confirm');
          var countI = qcIncludedCount();
          var needI = qcNeedsClarify();
          if (btnI) { btnI.disabled = !!(needI || !countI); btnI.textContent = needI ? ('还有 ' + qcUnresolvedItems().length + ' 项时间待确认') : ('确认写入 ' + countI + ' 项'); }
        }
        return;
      }
      qcSyncDraftFromDom();
      if (field === 'date') item.date = String(t.value || '');
      else if (field === 'start_time') { item.start_time = String(t.value || ''); item.time = item.start_time; }
      else if (field === 'end_time') item.end_time = String(t.value || '');
      else if (field === 'amount') item.amount = t.value === '' ? null : Number(t.value);
      else if (field === 'currency') item.currency = String(t.value || 'CNY');
      if (field === 'date' || field === 'start_time' || field === 'end_time' || field === 'amount') {
        // 用户手动编辑时间/金额后视为已确认该项；仍保留提示
        if (item.type === 'event' || item.type === 'reminder') {
          if (item.date && item.start_time) { item.user_confirmed = true; item.needs_confirmation = false; }
        } else if (item.type === 'expense' && Number.isFinite(Number(item.amount)) && Number(item.amount) > 0) {
          item.user_confirmed = true; item.needs_confirmation = false;
        } else if (item.date) { item.user_confirmed = true; item.needs_confirmation = false; }
      }
      item.lastError = '';
      qcPersistDraft();
      qcState.version++;
      qcRender(true);
    });
    document.addEventListener('keydown', function (e) {
      var t = e.target;
      if (!t || t.id !== 'wr-qc-input') return;
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault(); e.stopPropagation();
        qcGenerate();
      }
    });
  })();

  try { hydrateQuickCaptureState(); } catch (_) {}
  function renderQuickCapture(force) { qcRender(force); }


  /* ======================================================================
     一次性日程与提醒（本地存储 + 页面/系统提醒渠道说明；兼容旧课表与待办）
     ====================================================================== */
  function scheduleTzLabel(offsetMin) {
    var tz = Number(offsetMin);
    if (!Number.isFinite(tz)) tz = new Date().getTimezoneOffset();
    var sign = tz <= 0 ? '+' : '-';
    var abs = Math.abs(tz);
    return 'UTC' + sign + String(Math.floor(abs / 60)).padStart(2, '0') + ':' + String(abs % 60).padStart(2, '0');
  }
  function scheduleReminderChannelText() {
    try {
      if (!('Notification' in window)) return '当前渠道：页内提醒（浏览器不支持系统通知）';
      var perm = Notification.permission;
      if (perm === 'granted') return '当前渠道：页内提醒 + 系统通知（已授权）';
      if (perm === 'denied') return '当前渠道：仅页内提醒（系统通知权限已被拒绝）';
      return '当前渠道：仅页内提醒（系统通知尚未授权）';
    } catch (_) { return '当前渠道：页内提醒'; }
  }
  function scheduleNormalizeEvent(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var startMs = Date.parse(raw.startAt || '');
    if (!Number.isFinite(startMs)) return null;
    var endMs = Date.parse(raw.endAt || '');
    if (!Number.isFinite(endMs) || endMs < startMs) endMs = startMs + 60 * 60000;
    return {
      id: String(raw.id || '').slice(0, 60) || ('ev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
      title: String(raw.title || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80) || '未命名日程',
      startAt: new Date(startMs).toISOString(),
      endAt: new Date(endMs).toISOString(),
      timezone: String(raw.timezone || scheduleTzLabel(new Date().getTimezoneOffset())).slice(0, 20),
      source: String(raw.source || 'manual').slice(0, 30),
      createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString(),
      updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : new Date().toISOString(),
      reminder: {
        enabled: !!(raw.reminder && raw.reminder.enabled),
        channel: 'in-page-or-system'
      },
      cancelledAt: typeof raw.cancelledAt === 'string' && raw.cancelledAt ? raw.cancelledAt : null,
      // task-016：可选关联待办（旧记录无此字段时为空；读取/编辑/同步完整往返）
      taskId: typeof raw.taskId === 'string' ? raw.taskId.slice(0, 80) : '',
      taskOwner: typeof raw.taskOwner === 'string' ? raw.taskOwner.slice(0, 120) : ''
    };
  }
  function scheduleFormatRange(ev) {
    var s = new Date(ev.startAt), e = new Date(ev.endAt);
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    var day = s.getFullYear() + '-' + p(s.getMonth() + 1) + '-' + p(s.getDate());
    var t1 = p(s.getHours()) + ':' + p(s.getMinutes());
    var t2 = p(e.getHours()) + ':' + p(e.getMinutes());
    var sameDay = s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth() && s.getDate() === e.getDate();
    return day + ' ' + t1 + '–' + (sameDay ? t2 : ('次日 ' + t2));
  }
  /* task-016：待办 ↔ 日程稳定 ID 关联（按当前身份访问；旧记录无需补字段） */
  function scheduleFindTask(taskId) {
    try {
      var st = getStateSafe() || {};
      var tasks = Array.isArray(st.tasks) ? st.tasks : [];
      for (var i = 0; i < tasks.length; i++) if (tasks[i] && String(tasks[i].id) === String(taskId)) return tasks[i];
    } catch (_) {}
    return null;
  }
  function scheduleFindActiveForTask(taskId, owner) {
    if (!taskId) return null;
    var list = scheduleEventsRead().map(scheduleNormalizeEvent).filter(Boolean).filter(function (e) {
      return !e.cancelledAt && e.taskId === String(taskId) && ((e.taskOwner || '__local__') === (owner || qcOwnerKey()));
    }).sort(function (a, b) { return String(a.startAt).localeCompare(String(b.startAt)); });
    return list[0] || null;
  }
  function scheduleComputeConflicts(sDt, eDt, excludeId) {
    var out = [];
    var sMs = sDt.getTime(), eMs = eDt.getTime();
    scheduleEventsRead().map(scheduleNormalizeEvent).filter(Boolean).forEach(function (e) {
      if (e.cancelledAt || (excludeId && e.id === excludeId)) return;
      var xs = Date.parse(e.startAt), xe = Date.parse(e.endAt);
      if (!Number.isFinite(xs) || !Number.isFinite(xe)) return;
      var os = Math.max(sMs, xs), oe = Math.min(eMs, xe);
      if (os < oe) out.push({ title: e.title, source: '日程', overlapMin: Math.max(1, Math.round((oe - os) / 60000)) });
    });
    try {
      var c = qcCollectExistingForConflicts();
      (c.existingCourses || []).forEach(function (x) {
        var xs = Date.parse(x.startAt), xe = Date.parse(x.endAt);
        if (!Number.isFinite(xs) || !Number.isFinite(xe)) return;
        var os = Math.max(sMs, xs), oe = Math.min(eMs, xe);
        if (os < oe) out.push({ title: x.title || '课程', source: '课表', overlapMin: Math.max(1, Math.round((oe - os) / 60000)) });
      });
    } catch (_) {}
    return out;
  }
  function openTaskSchedule(taskId, trigger) {
    var tk = scheduleFindTask(taskId);
    if (!tk) { wrToast('待办不存在或已删除'); return; }
    var owner = qcOwnerKey();
    var existing = scheduleFindActiveForTask(taskId, owner);
    var dueDate = '';
    if (tk.dueAt) {
      var dd = new Date(tk.dueAt);
      if (!isNaN(dd.getTime())) dueDate = occDateKey(dd);
    }
    if (existing) {
      // 每条待办首版只有一个有效排期：重复操作打开已存在的记录，不新建
      openScheduleModal(dueDate || occDateKey(new Date(existing.startAt)), {
        locateId: existing.id, taskId: String(taskId), taskTitle: String(tk.title || ''),
        taskDueAt: tk.dueAt || '', locateNotice: '该待办已有有效排期，已打开原日程（未重复创建）'
      });
      return;
    }
    openScheduleModal(dueDate || occDateKey(new Date()), { taskId: String(taskId), taskTitle: String(tk.title || ''), taskDueAt: tk.dueAt || '' });
  }
  function openTaskScheduleLocate(taskId) {
    var tk = scheduleFindTask(taskId);
    if (!tk) { wrToast('待办不存在或已删除'); return; }
    var existing = scheduleFindActiveForTask(taskId, qcOwnerKey());
    if (!existing) { openTaskSchedule(taskId, null); return; }
    var dd = new Date(existing.startAt);
    openScheduleModal(occDateKey(dd), {
      locateId: existing.id, taskId: String(taskId), taskTitle: String(tk.title || ''),
      taskDueAt: tk.dueAt || '', locateNotice: '已定位到该待办对应的日程'
    });
  }
  function scheduleRefreshTasksUi() {
    try { if (window.__wrTasksApi && typeof window.__wrTasksApi.refresh === 'function') window.__wrTasksApi.refresh(); } catch (_) {}
  }

  function openScheduleModal(prefillDate, opts) {
    var old = document.getElementById('wr-schedule-mask');
    if (old) old.remove();
    opts = opts || {};
    var state = window.__wrScheduleState = {
      tab: opts.locateId ? 'all' : 'today', editingId: '', locateId: opts.locateId || '', saving: false,
      notice: opts.locateNotice || '', error: '', pendingConflicts: [],
      taskId: opts.taskId ? String(opts.taskId) : '', taskTitle: opts.taskTitle ? String(opts.taskTitle) : '',
      taskDueAt: opts.taskDueAt || '', taskOwner: opts.taskId ? qcOwnerKey() : '',
      form: { title: opts.taskTitle ? String(opts.taskTitle).slice(0, 80) : '', date: prefillDate || occDateKey(new Date()), start: '09:00', end: '10:00', reminder: false }
    };
    var mask = document.createElement('div');
    mask.id = 'wr-schedule-mask';
    mask.className = 'wr-auth-mask';
    document.body.appendChild(mask);
    function close() {
      if (mask.parentNode) mask.remove();
      try { window.__wrScheduleState = null; } catch (_) {}
      try { window.__wrScheduleModalRerender = null; } catch (_) {}
      scheduleRefreshTasksUi();
    }
    function readForm() {
      function v(id) { var el = mask.querySelector('#' + id); return el ? String(el.value == null ? '' : el.value) : ''; }
      var remEl = mask.querySelector('#wr-sched-reminder');
      return { title: v('wr-sched-title').trim().slice(0, 80), date: v('wr-sched-date').slice(0, 10), start: v('wr-sched-start'), end: v('wr-sched-end'), reminder: !!(remEl && remEl.checked) };
    }
    function p2(n) { return n < 10 ? '0' + n : '' + n; }
    function render() {
      var events = scheduleEventsRead().map(scheduleNormalizeEvent).filter(Boolean);
      var todayKey = occDateKey(new Date());
      var tm = new Date(); tm.setDate(tm.getDate() + 1);
      var tmKey = occDateKey(tm);
      var active = events.filter(function (e) { return !e.cancelledAt; }).sort(function (a, b) { return String(a.startAt).localeCompare(String(b.startAt)); });
      var list = active.filter(function (e) {
        var k = occDateKey(new Date(e.startAt));
        if (state.tab === 'today') return k === todayKey;
        if (state.tab === 'tomorrow') return k === tmKey;
        if (state.tab === 'upcoming') return k > tmKey;
        return true;
      });
      var tabs = [['today', '今天'], ['tomorrow', '明天'], ['upcoming', '之后'], ['all', '全部']].map(function (t) {
        return '<button type="button" class="glass-btn wr-report-tab' + (state.tab === t[0] ? ' active' : '') + '" data-wr-sched-tab="' + t[0] + '" aria-pressed="' + (state.tab === t[0] ? 'true' : 'false') + '">' + t[1] + '</button>';
      }).join('');
      var f = state.form;
      var listHtml = list.length ? list.map(function (e) {
        var located = !!(state.locateId && e.id === state.locateId);
        var taskLink = '';
        if (e.taskId) {
          if ((e.taskOwner || '__local__') !== qcOwnerKey()) taskLink = '<span class="wr-sched-task-missing">来源待办不可访问</span>';
          else if (!scheduleFindTask(e.taskId)) taskLink = '<span class="wr-sched-task-missing">原待办已删除</span>';
          else taskLink = '<button type="button" class="glass-btn wr-loop-small-btn" data-wr-sched-view-task="' + wrEsc(e.id) + '">查看待办</button>';
        }
        return '<div class="wr-sched-item' + (located ? ' is-located wr-focus-target' : '') + '" data-wr-sched-id="' + wrEsc(e.id) + '">' +
          '<div class="wr-sched-item-head"><strong>' + wrEsc(e.title) + '</strong><span class="wr-sched-time">' + wrEsc(scheduleFormatRange(e)) + '</span></div>' +
          '<div class="wr-sched-meta">时区：' + wrEsc(e.timezone) + ' · 来源：' + wrEsc(e.source) + (e.reminder && e.reminder.enabled ? ' · 开始时提醒（提前 3 分钟）' : '') + '</div>' +
          '<div class="wr-sched-actions">' +
            taskLink +
            '<button type="button" class="glass-btn wr-loop-small-btn" data-wr-sched-edit="' + wrEsc(e.id) + '">编辑</button>' +
            '<button type="button" class="glass-btn wr-loop-small-btn wr-loop-danger-btn" data-wr-sched-cancel="' + wrEsc(e.id) + '">取消日程</button>' +
          '</div>' +
        '</div>';
      }).join('') : '<div class="wr-wb-tmrw-empty">' + (state.tab === 'today' ? '今天暂无一性日程，可在下方添加。' : state.tab === 'tomorrow' ? '明天暂无一次性日程。' : state.tab === 'upcoming' ? '之后暂无一次性日程。' : '还没有一次性日程。') + '</div>';
      var taskCtx = '';
      if (state.taskId) {
        var dueText = '';
        if (state.taskDueAt) {
          var dd = new Date(state.taskDueAt);
          if (!isNaN(dd.getTime())) dueText = dd.getFullYear() + '-' + p2(dd.getMonth() + 1) + '-' + p2(dd.getDate()) + ' ' + p2(dd.getHours()) + ':' + p2(dd.getMinutes());
        }
        taskCtx = '<div class="wr-sched-task-ctx" id="wr-sched-task-ctx" data-sched-task-id="' + wrEsc(state.taskId) + '">' +
          '<div>关联待办：<b>' + wrEsc(state.taskTitle || '未命名待办') + '</b></div>' +
          '<div class="wr-sched-task-due">' + (dueText ? ('待办截止：' + wrEsc(dueText) + '（仅作参考，可单独修改日程时间）') : '该待办未设置截止日期，请手动确认日程日期与起止时间') + '</div>' +
        '</div>';
      }
      var conflictHtml = '';
      if (Array.isArray(state.pendingConflicts) && state.pendingConflicts.length) {
        conflictHtml = '<div class="wr-sched-conflict-box" role="alert">' +
          '<div class="wr-sched-conflict-title">存在时间重叠</div><ul>' +
          state.pendingConflicts.map(function (c) { return '<li>与「' + wrEsc(c.title) + '」（' + wrEsc(c.source) + '）重叠 ' + Number(c.overlapMin) + ' 分钟</li>'; }).join('') +
          '</ul><label class="wr-sched-conflict-ack"><input type="checkbox" id="wr-sched-conflict-ack"> 我已知晓重叠，仍然保存</label></div>';
      }
      mask.innerHTML =
        '<div class="wr-auth-card glass-card wr-sched-modal" role="dialog" aria-modal="true" aria-label="我的日程">' +
          '<div class="wr-auth-head"><div><div class="wr-auth-title">📅 我的日程</div><div class="wr-auth-sub">一次性日程与旧课表、待办分开保存；本地优先，随 state 云同步</div></div><button type="button" class="wr-auth-close" id="wr-sched-x" aria-label="关闭">×</button></div>' +
          '<div class="wr-sched-content">' +
            '<div class="wr-gen-root" data-gen-entry="schedule"></div>' +
            '<div class="wr-sched-tabs" role="group" aria-label="日程范围">' + tabs + '</div>' +
            '<div class="wr-sched-list">' + listHtml + '</div>' +
            '<div class="wr-sched-form">' +
              '<div class="wr-report-section-title">' + (state.editingId ? '编辑日程' : (state.taskId ? '为待办安排时间' : '手动添加日程')) + '</div>' +
              taskCtx +
              '<label class="wr-goal-meta-label">标题<input id="wr-sched-title" class="wr-auth-input wr-tl-input" maxlength="80" placeholder="例如：项目会议" value="' + wrEsc(f.title) + '"></label>' +
              '<div class="wr-sched-form-row">' +
                '<label class="wr-goal-meta-label">日期<input id="wr-sched-date" class="wr-auth-input wr-tl-input" type="date" value="' + wrEsc(f.date) + '"></label>' +
                '<label class="wr-goal-meta-label">开始<input id="wr-sched-start" class="wr-auth-input wr-tl-input" type="time" value="' + wrEsc(f.start) + '"></label>' +
                '<label class="wr-goal-meta-label">结束<input id="wr-sched-end" class="wr-auth-input wr-tl-input" type="time" value="' + wrEsc(f.end) + '"></label>' +
              '</div>' +
              '<label class="wr-sched-reminder-toggle"><input type="checkbox" id="wr-sched-reminder"' + (f.reminder ? ' checked' : '') + '> 开始时提醒（沿用已有提醒渠道：提前 3 分钟弹窗，系统通知可用时同时发送）</label>' +
              '<div class="wr-sched-channel" id="wr-sched-channel">' + wrEsc(scheduleReminderChannelText()) + '</div>' +
              conflictHtml +
              (state.error ? '<div class="wr-qc-error" role="alert">' + wrEsc(state.error) + '</div>' : '') +
              '<div class="wr-sched-form-actions">' +
                '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-sched-save">' + (state.editingId ? '保存修改' : (state.taskId ? '确认安排并保存' : '添加日程')) + '</button>' +
                (state.editingId ? '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-sched-edit-cancel">取消编辑</button>' : '') +
                '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-sched-close">' + (state.taskId ? '取消并返回待办' : '关闭') + '</button>' +
              '</div>' +
            '</div>' +
            (state.notice ? '<div class="wr-qc-notice" role="status">' + wrEsc(state.notice) + '</div>' : '') +
          '</div>' +
        '</div>';
      var x = mask.querySelector('#wr-sched-x'); if (x) x.addEventListener('click', close);
      var cl = mask.querySelector('#wr-sched-close'); if (cl) cl.addEventListener('click', close);
      if (state.locateId) {
        setTimeout(function () {
          try {
            var loc = mask.querySelector('.wr-sched-item.is-located');
            if (loc && loc.scrollIntoView) loc.scrollIntoView({ block: 'center' });
          } catch (_) {}
        }, 40);
      }
    }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var tabBtn = t.closest('[data-wr-sched-tab]');
      if (tabBtn) {
        e.preventDefault(); state.form = readForm(); state.tab = tabBtn.getAttribute('data-wr-sched-tab') || 'today'; state.notice = ''; state.error = ''; state.pendingConflicts = []; render(); return;
      }
      var viewTaskBtn = t.closest('[data-wr-sched-view-task]');
      if (viewTaskBtn) {
        e.preventDefault();
        var vev = scheduleEventsRead().map(scheduleNormalizeEvent).filter(Boolean).filter(function (x) { return x.id === viewTaskBtn.getAttribute('data-wr-sched-view-task'); })[0];
        if (!vev || !vev.taskId) return;
        var ownerOk = (vev.taskOwner || '__local__') === qcOwnerKey();
        var vtk = ownerOk ? scheduleFindTask(vev.taskId) : null;
        if (!vtk) { wrToast(ownerOk ? '原待办已删除，无法跳转' : '该待办不属于当前身份，无法跳转'); return; }
        close();
        setTimeout(function () {
          try { if (window.__wrTasksApi && typeof window.__wrTasksApi.openTask === 'function') window.__wrTasksApi.openTask(vtk.id); } catch (_) {}
        }, 80);
        return;
      }
      var editBtn = t.closest('[data-wr-sched-edit]');
      if (editBtn) {
        e.preventDefault();
        var ev = scheduleEventsRead().map(scheduleNormalizeEvent).filter(Boolean).filter(function (x) { return x.id === editBtn.getAttribute('data-wr-sched-edit'); })[0];
        if (!ev) return;
        var sd = new Date(ev.startAt), ed = new Date(ev.endAt);
        state.editingId = ev.id;
        state.locateId = ev.id;
        state.error = '';
        state.notice = '';
        state.pendingConflicts = [];
        state.form = { title: ev.title, date: occDateKey(sd), start: p2(sd.getHours()) + ':' + p2(sd.getMinutes()), end: p2(ed.getHours()) + ':' + p2(ed.getMinutes()), reminder: !!(ev.reminder && ev.reminder.enabled) };
        if (ev.taskId) {
          var tkE = scheduleFindTask(ev.taskId);
          state.taskId = ev.taskId;
          state.taskOwner = ev.taskOwner || '';
          state.taskTitle = tkE ? String(tkE.title || '') : ev.title;
          state.taskDueAt = tkE ? (tkE.dueAt || '') : '';
        } else {
          state.taskId = ''; state.taskOwner = ''; state.taskTitle = ''; state.taskDueAt = '';
        }
        render();
        return;
      }
      var cancelBtn = t.closest('[data-wr-sched-cancel]');
      if (cancelBtn) {
        e.preventDefault();
        var cid = cancelBtn.getAttribute('data-wr-sched-cancel') || '';
        var arr = scheduleEventsRead().map(scheduleNormalizeEvent).filter(Boolean);
        var nowIso = new Date().toISOString();
        arr = arr.map(function (x) { return x.id === cid ? Object.assign({}, x, { cancelledAt: nowIso, updatedAt: nowIso }) : x; });
        scheduleEventsWrite(arr);
        var stc = getStateSafe() || {}; stc.scheduleEvents = arr; D.saveState(stc);
        state.notice = '已取消该日程（cancelledAt 已记录，不再触发提醒；旧数据与其他日程不受影响）';
        state.pendingConflicts = [];
        state.error = '';
        render();
        scheduleRefreshTasksUi();
        try { if (typeof window.__wrAppRefresh === 'function') window.__wrAppRefresh('today'); } catch (_) {}
        wrToast('已取消日程（不再提醒）');
        return;
      }
      if (t.closest('#wr-sched-edit-cancel')) {
        e.preventDefault();
        state.editingId = ''; state.error = ''; state.pendingConflicts = [];
        state.taskId = ''; state.taskOwner = ''; state.taskTitle = ''; state.taskDueAt = '';
        state.form = { title: '', date: occDateKey(new Date()), start: '09:00', end: '10:00', reminder: false };
        render();
        return;
      }
      if (t.closest('#wr-sched-save')) {
        e.preventDefault();
        if (state.saving) return;
        var f = readForm();
        state.form = f;
        state.error = '';
        state.pendingConflicts = [];
        state.notice = '';
        if (!f.title) { state.error = '请填写日程标题'; render(); return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) { state.error = '请选择日程日期（YYYY-MM-DD）'; render(); return; }
        if (!/^\d{2}:\d{2}$/.test(f.start)) { state.error = '请选择开始时间（HH:mm）'; render(); return; }
        var end = /^\d{2}:\d{2}$/.test(f.end) ? f.end : f.start;
        var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(f.date);
        var sm = /^(\d{2}):(\d{2})$/.exec(f.start);
        var em = /^\d{2}:\d{2}$/.exec(end) ? /^(\d{2}):(\d{2})$/.exec(end) : null;
        if (!dm || !sm || !em) { state.error = '日期或时间格式不正确'; render(); return; }
        var sDt = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(sm[1]), Number(sm[2]), 0, 0);
        var eDt = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(em[1]), Number(em[2]), 0, 0);
        if (eDt.getTime() <= sDt.getTime()) eDt = new Date(eDt.getTime() + 24 * 3600 * 1000);
        var arr2 = scheduleEventsRead().map(scheduleNormalizeEvent).filter(Boolean);
        var isEdit = !!state.editingId;
        var old = isEdit ? arr2.filter(function (x) { return x.id === state.editingId; })[0] : null;
        // 冲突校验：与已有日程/课表重叠时展示来源并需用户确认（或调整时间）
        var conflicts = scheduleComputeConflicts(sDt, eDt, isEdit && old ? old.id : '');
        state.pendingConflicts = conflicts;
        var ackEl = mask.querySelector('#wr-sched-conflict-ack');
        if (conflicts.length && !(ackEl && ackEl.checked)) {
          state.error = '与已有安排时间重叠：' + conflicts.map(function (c) { return '「' + c.title + '」（' + c.source + '）重叠 ' + c.overlapMin + ' 分钟'; }).join('；') + '。可调整时间，或勾选「我已知晓重叠，仍然保存」。';
          render();
          return;
        }
        // 每条待办对应一个有效排期：保存前再次检查（重复操作不新增）
        if (!isEdit && state.taskId) {
          var dup = scheduleFindActiveForTask(state.taskId, qcOwnerKey());
          if (dup) {
            state.locateId = dup.id; state.tab = 'all'; state.error = ''; state.pendingConflicts = [];
            state.notice = '该待办已有有效排期，已打开原日程（未重复创建）';
            render();
            return;
          }
        }
        state.saving = true;
        var nowIso2 = new Date().toISOString();
        var linkedTaskId = state.taskId || (old && old.taskId) || '';
        var linkedOwner = linkedTaskId ? ((old && old.taskOwner) || (state.taskOwner || qcOwnerKey())) : '';
        var rec = scheduleNormalizeEvent({
          id: isEdit && old ? old.id : ('ev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
          title: f.title, startAt: sDt.toISOString(), endAt: eDt.toISOString(),
          timezone: scheduleTzLabel(new Date().getTimezoneOffset()),
          source: isEdit && old ? old.source : (linkedTaskId ? 'task' : 'manual'),
          createdAt: isEdit && old ? old.createdAt : nowIso2,
          updatedAt: nowIso2,
          reminder: { enabled: f.reminder },
          cancelledAt: isEdit && old ? old.cancelledAt : null,
          taskId: linkedTaskId,
          taskOwner: linkedOwner
        });
        if (isEdit && old) arr2 = arr2.map(function (x) { return x.id === old.id ? rec : x; });
        else arr2.push(rec);
        scheduleEventsWrite(arr2);
        var sts = getStateSafe() || {}; sts.scheduleEvents = arr2; D.saveState(sts);
        state.saving = false;
        state.editingId = '';
        state.locateId = rec.id;
        state.tab = 'all';
        state.pendingConflicts = [];
        state.taskId = ''; state.taskOwner = ''; state.taskTitle = ''; state.taskDueAt = '';
        state.notice = isEdit ? '日程已更新，提醒渠道：' + scheduleReminderChannelText().replace('当前渠道：', '') : (linkedTaskId ? '已为待办安排时间并保存，提醒渠道：' + scheduleReminderChannelText().replace('当前渠道：', '') : '已添加日程，提醒渠道：' + scheduleReminderChannelText().replace('当前渠道：', ''));
        state.form = { title: '', date: f.date, start: '09:00', end: '10:00', reminder: false };
        render();
        scheduleRefreshTasksUi();
        try { if (typeof window.__wrAppRefresh === 'function') window.__wrAppRefresh('today'); } catch (_) {}
        wrToast(isEdit ? '日程已更新' : (linkedTaskId ? '已安排时间' : '日程已添加'));
      }
    });
    render();
    window.__wrScheduleModalRerender = function () { try { if (mask && mask.isConnected && mask.parentNode) render(); } catch (_) {} };
    if (opts.focusTitle) setTimeout(function () { var el = mask.querySelector('#wr-sched-title'); if (el) try { el.focus(); } catch (_) {} }, 30);
  }

  /* ======================================================================
     目标拆解与计划管理（草案确认后保存；暂停/恢复/延期/调整/删除；进度只按实际勾选）
     ====================================================================== */
  var GOAL_FORM_KEY = 'wisdom_goal_form_v1';
  var goalTodoPick = null;
  var goalState = {
    version: 0,
    view: 'list', // list | draft
    loading: false,
    saving: false,
    error: '',
    notice: '',
    form: { goal: '', targetDate: '', weeklyFrequency: '', currentStatus: '' },
    moreInfo: null,
    draft: null,
    draftMode: 'new', // new | edit
    editingPlanId: '',
    postponeId: '',
    duplicateHint: '',
    convertSteps: false
  };

  function goalPlansRead() {
    try {
      var raw = localStorage.getItem(GOAL_PLANS_KEY);
      if (raw != null) {
        var arr = JSON.parse(raw);
        return Array.isArray(arr) ? arr.filter(function (p) { return p && typeof p === 'object' && p.id; }) : [];
      }
      var st = getStateSafe() || {};
      return Array.isArray(st.goalPlans) ? st.goalPlans.filter(function (p) { return p && typeof p === 'object' && p.id; }) : [];
    } catch (_) { return []; }
  }
  function goalPersistPlans(plans, extraMutate) {
    var arr = Array.isArray(plans) ? plans : [];
    try { localStorage.setItem(GOAL_PLANS_KEY, JSON.stringify(arr)); } catch (_) {}
    var st = getStateSafe() || {};
    st.goalPlans = arr;
    if (typeof extraMutate === 'function') extraMutate(st);
    D.saveState(st);
    return arr;
  }
  function goalSaveForm() {
    try { localStorage.setItem(GOAL_FORM_KEY, JSON.stringify(goalState.form || {})); } catch (_) {}
  }
  function goalHydrateForm() {
    try {
      var raw = localStorage.getItem(GOAL_FORM_KEY);
      if (!raw) return;
      var f = JSON.parse(raw);
      if (f && typeof f === 'object') {
        goalState.form = {
          goal: String(f.goal || '').slice(0, 120),
          targetDate: String(f.targetDate || '').slice(0, 10),
          weeklyFrequency: String(f.weeklyFrequency || '').slice(0, 80),
          currentStatus: String(f.currentStatus || '').slice(0, 120)
        };
      }
    } catch (_) {}
  }
  function goalTodayStr() {
    var d = new Date();
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }
  function goalIsValidDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return false;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
  }
  function goalNewId(prefix) {
    return prefix + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }
  function goalFindPlan(id) {
    var plans = goalPlansRead();
    for (var i = 0; i < plans.length; i++) if (plans[i].id === id) return plans[i];
    return null;
  }
  /* task-018：计划步骤 ↔ 待办稳定 ID 关联（t_gp_<planId>_<stepId>，兼容旧 todoTaskIds） */
  function goalTasksList() {
    try {
      var st = getStateSafe() || {};
      return Array.isArray(st.tasks) ? st.tasks : [];
    } catch (_) { return []; }
  }
  function goalStepTaskInfo(plan, step, tasks) {
    tasks = tasks || goalTasksList();
    var stepId = step && step.step_id ? String(step.step_id) : '';
    var tid = '';
    if (step && step.todoTaskId) tid = String(step.todoTaskId);
    else if (plan && plan.id && stepId) tid = 't_gp_' + plan.id + '_' + stepId;
    if (!tid) {
      return { linked: false, taskId: '', task: null, exists: false, missing: false, done: !!(step && step.done), doneAt: (step && step.doneAt) || null };
    }
    var ids = (plan && Array.isArray(plan.todoTaskIds)) ? plan.todoTaskIds.map(function (x) { return String(x); }) : [];
    var task = null;
    for (var i = 0; i < tasks.length; i++) if (tasks[i] && String(tasks[i].id) === tid) { task = tasks[i]; break; }
    var linked = ids.indexOf(tid) >= 0 || !!task || !!(step && step.todoTaskId);
    if (!linked) {
      return { linked: false, taskId: tid, task: null, exists: false, missing: false, done: !!(step && step.done), doneAt: (step && step.doneAt) || null };
    }
    if (task) {
      return { linked: true, taskId: tid, task: task, exists: true, missing: false, done: !!task.done, doneAt: (step && step.doneAt) || null };
    }
    // 关联待办已删除：保留步骤与计划记录，进度退回步骤原有记录
    return { linked: true, taskId: tid, task: null, exists: false, missing: true, done: !!(step && step.done), doneAt: (step && step.doneAt) || null };
  }
  function goalProgress(plan) {
    var total = 0, done = 0;
    var tasks = goalTasksList();
    (Array.isArray(plan && plan.phases) ? plan.phases : []).forEach(function (ph) {
      (Array.isArray(ph && ph.steps) ? ph.steps : []).forEach(function (stp) {
        if (!stp) return;
        total++;
        if (goalStepTaskInfo(plan, stp, tasks).done) done++;
      });
    });
    var pct = total ? Math.round((done / total) * 100) : 0;
    return { total: total, done: done, pct: pct };
  }
  function goalActiveSummary() {
    var plans = goalPlansRead();
    var active = plans.filter(function (p) { return p.status !== 'paused'; });
    if (!plans.length) return { text: '还没有目标计划。把长期愿望拆成可执行的阶段和小步骤。', count: 0, active: 0 };
    if (!active.length) return { text: '共 ' + plans.length + ' 个目标计划 · 目前都已暂停（暂停不会记录失败或断签）', count: plans.length, active: 0 };
    var sorted = active.slice().sort(function (a, b) { return String(a.targetDate || '9999').localeCompare(String(b.targetDate || '9999')); });
    var nearest = sorted[0];
    var pr = goalProgress(nearest);
    return {
      text: '进行中 ' + active.length + ' 个 · 最近目标「' + String(nearest.title || '').slice(0, 30) + '」· ' + (nearest.targetDate || '未设日期') + ' · 已完成 ' + pr.done + '/' + pr.total + ' 步',
      count: plans.length,
      active: active.length
    };
  }
  function goalCheckDuplicate(title, exceptId) {
    var key = String(title || '').trim().toLowerCase();
    if (!key) return '';
    var plans = goalPlansRead();
    for (var i = 0; i < plans.length; i++) {
      var p = plans[i];
      if (!p || p.id === exceptId) continue;
      if (String(p.title || '').trim().toLowerCase() === key) {
        return '你已有一个同名目标计划「' + String(p.title).slice(0, 40) + '」（' + (p.status === 'paused' ? '已暂停' : '进行中') + '）。可以继续新建，或返回列表在原计划上调整。';
      }
    }
    return '';
  }

  function goalCardRender(force) {
    try {
      var view = document.getElementById('view-today');
      var hero = view ? view.querySelector('.hero-grid') : null;
      var existing = document.getElementById('wr-goals-card');
      if (!hero) { if (existing) existing.remove(); return; }
      var qcEl = document.getElementById('wr-quick-capture');
      var adviceEl = document.getElementById('wr-daily-advice');
      var anchor = (qcEl && qcEl.isConnected) ? qcEl : ((adviceEl && adviceEl.isConnected) ? adviceEl : hero);
      var sum = goalActiveSummary();
      var sig = String(goalState.version) + '|' + sum.text;
      if (!force && !existing) force = true;
      if (!force && existing && existing.isConnected && existing.dataset.wrGoalSig === sig) {
        return;
      }
      var el = existing || document.createElement('section');
      el.id = 'wr-goals-card';
      el.className = 'glass-card wr-goals-card';
      el.dataset.wrGoalSig = sig;
      el.setAttribute('aria-label', '目标拆解与计划');
      el.innerHTML =
        '<div class="wr-goals-card-head">' +
          '<div class="wr-goals-card-title-wrap">' +
            '<span class="wr-goals-icon" aria-hidden="true">🎯</span>' +
            '<div><div class="wr-goals-card-title">目标拆解</div><div class="wr-goals-card-sub">' + wrEsc(sum.text) + '</div></div>' +
          '</div>' +
          '<button type="button" class="glass-btn wr-goals-open-btn" id="wr-goals-open-btn">' + (sum.count ? '打开目标计划' : '新建目标计划') + '</button>' +
        '</div>';
      if (!el.isConnected) {
        anchor.insertAdjacentElement('afterend', el);
      }
    } catch (_) {}
  }

  function goalMoreInfoHtml() {
    if (!goalState.moreInfo) return '';
    var qs = Array.isArray(goalState.moreInfo.questions) ? goalState.moreInfo.questions : [];
    return '<div class="wr-goal-question-box" role="alert">' +
      '<div class="wr-goal-question-title">还需要你补充一点信息</div>' +
      '<div class="wr-goal-question-note">信息不足时先询问，不会替你猜测空闲时间或能力。</div>' +
      '<ul class="wr-goal-question-list">' + qs.map(function (q) { return '<li>' + wrEsc(q) + '</li>'; }).join('') + '</ul>' +
    '</div>';
  }

  function goalCreateHtml() {
    var f = goalState.form;
    var loggedIn = !!getToken();
    return '<div class="wr-goal-scope">生成计划草案需要登录账号（未登录时会保留你填写的内容）。发送给模型的内容仅：目标、目标日期、每周可投入频率和可选现状；不读取画像、长期记忆或今日记录。生成的是草案，确认前不会保存。</div>' +
      '<div class="wr-goal-form">' +
        '<label class="wr-goal-label" for="wr-goal-input">目标</label>' +
        '<input id="wr-goal-input" class="wr-auth-input" maxlength="120" placeholder="例如：三个月内学会基础日语" value="' + wrEsc(f.goal) + '">' +
        '<div class="wr-goal-form-row">' +
          '<div class="wr-goal-col"><label class="wr-goal-label" for="wr-goal-date">目标日期</label><input id="wr-goal-date" class="wr-auth-input" type="date" value="' + wrEsc(f.targetDate) + '"></div>' +
          '<div class="wr-goal-col"><label class="wr-goal-label" for="wr-goal-freq">每周可投入频率</label><input id="wr-goal-freq" class="wr-auth-input" maxlength="80" placeholder="例如：每周 3 次，每次 30 分钟" value="' + wrEsc(f.weeklyFrequency) + '"></div>' +
        '</div>' +
        '<label class="wr-goal-label" for="wr-goal-status">当前情况（可选）</label>' +
        '<input id="wr-goal-status" class="wr-auth-input" maxlength="120" placeholder="例如：零基础 / 已有 2 个旧项目" value="' + wrEsc(f.currentStatus) + '">' +
      '</div>' +
      goalMoreInfoHtml() +
      (goalState.error ? '<div class="wr-qc-error" role="alert">' + wrEsc(goalState.error) + '</div>' : '') +
      (goalState.notice ? '<div class="wr-qc-notice" role="status">' + wrEsc(goalState.notice) + '</div>' : '') +
      '<div class="wr-goal-actions">' +
        '<button type="button" class="glass-btn accent" id="wr-goal-generate"' + (goalState.loading ? ' disabled' : '') + '>' + (goalState.loading ? '生成中…' : (loggedIn ? '生成计划草案' : '登录后生成草案')) + '</button>' +
        '<button type="button" class="glass-btn" id="wr-goal-back">返回列表</button>' +
      '</div>';
  }

  function goalDraftHtml() {
    var d = goalState.draft;
    if (!d) return '';
    var isEdit = goalState.draftMode === 'edit';
    var f = goalState.form;
    var phasesHtml = (d.phases || []).map(function (ph, pi) {
      var stepsHtml = (ph.steps || []).map(function (st, si) {
        return '<div class="wr-goal-step-edit" data-goal-step-row="' + pi + '-' + si + '">' +
          '<div class="wr-goal-step-edit-head"><span class="wr-goal-step-index">步骤 ' + (si + 1) + '</span>' +
            '<span class="wr-goal-step-moves">' +
              '<button type="button" class="wr-qc-link-btn" data-goal-action="move-step-up" data-pi="' + pi + '" data-si="' + si + '" aria-label="上移步骤第 ' + (si + 1) + ' 步"' + (si === 0 ? ' disabled' : '') + '>↑ 上移</button>' +
              '<button type="button" class="wr-qc-link-btn" data-goal-action="move-step-down" data-pi="' + pi + '" data-si="' + si + '" aria-label="下移步骤第 ' + (si + 1) + ' 步"' + ((ph.steps || []).length <= si + 1 ? ' disabled' : '') + '>↓ 下移</button>' +
            '</span>' +
            '<button type="button" class="wr-qc-link-btn danger" data-goal-action="del-step" data-pi="' + pi + '" data-si="' + si + '">删除步骤</button></div>' +
          '<input class="wr-auth-input wr-goal-mini-input" data-goal-field="step-title" data-pi="' + pi + '" data-si="' + si + '" maxlength="80" placeholder="步骤标题" value="' + wrEsc(st.title || '') + '">' +
          '<div class="wr-goal-form-row">' +
            '<div class="wr-goal-col"><input class="wr-auth-input wr-goal-mini-input" data-goal-field="step-reason" data-pi="' + pi + '" data-si="' + si + '" maxlength="160" placeholder="原因 / 依据" value="' + wrEsc(st.reason || '') + '"></div>' +
            '<div class="wr-goal-col wr-goal-col-effort"><input class="wr-auth-input wr-goal-mini-input" data-goal-field="step-effort" data-pi="' + pi + '" data-si="' + si + '" maxlength="40" placeholder="预估投入" value="' + wrEsc(st.effort || '') + '"></div>' +
          '</div>' +
        '</div>';
      }).join('');
      return '<div class="wr-goal-phase-edit" data-goal-phase-row="' + pi + '">' +
        '<div class="wr-goal-phase-edit-head"><span class="wr-goal-phase-title">阶段 ' + (pi + 1) + '</span>' +
          '<button type="button" class="wr-qc-link-btn danger" data-goal-action="del-phase" data-pi="' + pi + '">删除阶段</button></div>' +
        '<input class="wr-auth-input wr-goal-mini-input" data-goal-field="phase-title" data-pi="' + pi + '" maxlength="80" placeholder="阶段名称" value="' + wrEsc(ph.title || '') + '">' +
        '<input class="wr-auth-input wr-goal-mini-input" data-goal-field="phase-milestone" data-pi="' + pi + '" maxlength="100" placeholder="里程碑（可验证的完成标志）" value="' + wrEsc(ph.milestone || '') + '">' +
        '<input class="wr-auth-input wr-goal-mini-input" data-goal-field="phase-deliverable" data-pi="' + pi + '" maxlength="120" placeholder="可检查的成果（交付物，可选）" value="' + wrEsc(ph.deliverable || '') + '">' +
        '<div class="wr-goal-form-row">' +
          '<div class="wr-goal-col"><input class="wr-auth-input wr-goal-mini-input" data-goal-field="phase-reason" data-pi="' + pi + '" maxlength="160" placeholder="安排原因" value="' + wrEsc(ph.reason || '') + '"></div>' +
          '<div class="wr-goal-col wr-goal-col-effort"><input class="wr-auth-input wr-goal-mini-input" data-goal-field="phase-effort" data-pi="' + pi + '" maxlength="60" placeholder="预估投入" value="' + wrEsc(ph.effort || '') + '"></div>' +
        '</div>' +
        '<div class="wr-goal-steps-edit">' + stepsHtml + '</div>' +
        '<button type="button" class="glass-btn wr-goal-small-btn" data-goal-action="add-step" data-pi="' + pi + '">＋ 添加步骤</button>' +
      '</div>';
    }).join('');
    return '<div class="wr-goal-draft-banner"><span class="wr-qc-draft-badge">尚未保存</span> 下面是计划草案，可修改、删除或补充；只有点击「确认保存计划」后才会写入。</div>' +
      (goalState.duplicateHint ? '<div class="wr-qc-login-note" role="status">' + wrEsc(goalState.duplicateHint) + '</div>' : '') +
      '<div class="wr-goal-draft-meta">' +
        '<label class="wr-goal-meta-label">目标<input class="wr-auth-input wr-goal-mini-input" data-goal-field="meta-title" maxlength="120" value="' + wrEsc(d.title || f.goal || '') + '"></label>' +
        '<div class="wr-goal-form-row">' +
          '<div class="wr-goal-col"><label class="wr-goal-meta-label">目标日期<input class="wr-auth-input wr-goal-mini-input" type="date" data-goal-field="meta-date" value="' + wrEsc(d.targetDate || f.targetDate || '') + '"></label></div>' +
          '<div class="wr-goal-col"><label class="wr-goal-meta-label">每周可投入频率<input class="wr-auth-input wr-goal-mini-input" data-goal-field="meta-freq" maxlength="80" value="' + wrEsc(d.weeklyFrequency || f.weeklyFrequency || '') + '"></label></div>' +
        '</div>' +
      '</div>' +
      (d.summary ? '<div class="wr-goal-summary">' + wrEsc(d.summary) + '</div>' : '') +
      (Array.isArray(d.uncertainties) && d.uncertainties.length ? '<div class="wr-qc-uncertain">' + d.uncertainties.map(function (u) { return '<span class="wr-qc-uncertain-tag">待确认：' + wrEsc(u) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="wr-goal-first-action-edit">' +
        '<div class="wr-goal-section-title">第一个小行动</div>' +
        '<input class="wr-auth-input wr-goal-mini-input" data-goal-field="action-title" maxlength="80" placeholder="第一个小行动" value="' + wrEsc((d.first_action && d.first_action.title) || '') + '">' +
        '<div class="wr-goal-form-row">' +
          '<div class="wr-goal-col"><input class="wr-auth-input wr-goal-mini-input" data-goal-field="action-reason" maxlength="160" placeholder="原因" value="' + wrEsc((d.first_action && d.first_action.reason) || '') + '"></div>' +
          '<div class="wr-goal-col wr-goal-col-effort"><input class="wr-auth-input wr-goal-mini-input" data-goal-field="action-effort" maxlength="40" placeholder="预估投入" value="' + wrEsc((d.first_action && d.first_action.effort) || '') + '"></div>' +
        '</div>' +
      '</div>' +
      '<div class="wr-goal-section-title">阶段与步骤</div>' +
      '<div class="wr-goal-phases-edit">' + (phasesHtml || '<div class="wr-memory-empty">还没有阶段，请返回重新生成或取消。</div>') + '</div>' +
      (isEdit ? '' : '<label class="wr-goal-convert-toggle"><input type="checkbox" id="wr-goal-convert-toggle"' + (goalState.convertSteps ? ' checked' : '') + '> 确认后同时把各阶段步骤转换为待办</label>') +
      (goalState.error ? '<div class="wr-qc-error" role="alert">' + wrEsc(goalState.error) + '</div>' : '') +
      '<div class="wr-goal-actions">' +
        '<button type="button" class="glass-btn accent" id="wr-goal-save-draft"' + (goalState.saving ? ' disabled' : '') + '>' + (goalState.saving ? '保存中…' : (isEdit ? '保存修改' : '确认保存计划')) + '</button>' +
        '<button type="button" class="glass-btn" id="wr-goal-cancel-draft">取消草案</button>' +
      '</div>';
  }

  function goalPlanCardHtml(plan) {
    var pr = goalProgress(plan);
    var paused = plan.status === 'paused';
    var planTasks = goalTasksList();
    var linkedCount = 0;
    var stepsHtml = (Array.isArray(plan.phases) ? plan.phases : []).map(function (ph, pi) {
      var steps = (Array.isArray(ph.steps) ? ph.steps : []).map(function (st, si) {
        var info = goalStepTaskInfo(plan, st, planTasks);
        if (info.linked && info.exists) linkedCount++;
        var linkHtml = '';
        if (info.linked && info.exists) {
          linkHtml = '<button type="button" class="wr-goal-todo-chip" data-goal-action="open-task" data-todo-id="' + wrEsc(info.taskId) + '" title="打开已加入的待办">已加入 · 查看待办</button>';
        } else if (info.linked && info.missing) {
          linkHtml = '<span class="wr-goal-todo-missing" data-goal-todo-missing="' + wrEsc(info.taskId) + '">待办已删除</span>' +
            '<button type="button" class="wr-goal-todo-chip" data-goal-action="rejoin-step" data-plan-id="' + wrEsc(plan.id) + '" data-pi="' + pi + '" data-si="' + si + '">重新加入</button>';
        }
        return '<div class="wr-goal-step-row" data-goal-step-id="' + wrEsc(st.step_id || '') + '" data-goal-step-linked="' + (info.linked ? (info.exists ? 'yes' : 'missing') : 'no') + '">' +
          '<label class="wr-goal-step-item' + (info.done ? ' done' : '') + '">' +
            '<input type="checkbox" data-goal-action="toggle-step" data-plan-id="' + wrEsc(plan.id) + '" data-step-id="' + wrEsc(st.step_id || '') + '"' + (info.done ? ' checked' : '') + (info.linked && info.exists ? ' data-todo-id="' + wrEsc(info.taskId) + '"' : '') + '>' +
            '<span class="wr-goal-step-text">' + wrEsc(st.title || '') + (st.effort ? ' <em>· ' + wrEsc(st.effort) + '</em>' : '') + '</span>' +
          '</label>' +
          linkHtml +
        '</div>';
      }).join('');
      return '<div class="wr-goal-phase-view">' +
        '<div class="wr-goal-phase-head"><strong>' + wrEsc(ph.title || '') + '</strong>' + (ph.milestone ? '<span class="wr-goal-milestone">里程碑：' + wrEsc(ph.milestone) + '</span>' : '') + (ph.deliverable ? '<span class="wr-goal-milestone wr-goal-deliverable">成果：' + wrEsc(ph.deliverable) + '</span>' : '') + '</div>' +
        (ph.reason ? '<div class="wr-goal-basis">原因：' + wrEsc(ph.reason) + (ph.effort ? ' · 预估投入：' + wrEsc(ph.effort) : '') + '</div>' : (ph.effort ? '<div class="wr-goal-basis">预估投入：' + wrEsc(ph.effort) + '</div>' : '')) +
        '<div class="wr-goal-steps-view">' + steps + '</div>' +
      '</div>';
    }).join('');
    var fa = plan.first_action || {};
    var postponeRow = goalState.postponeId === plan.id
      ? '<div class="wr-goal-postpone-row">' +
          '<label class="wr-goal-label" for="wr-goal-postpone-date">新的目标日期</label>' +
          '<input id="wr-goal-postpone-date" class="wr-auth-input wr-goal-postpone-input" type="date" value="' + wrEsc(plan.targetDate || goalTodayStr()) + '">' +
          '<button type="button" class="glass-btn accent wr-goal-small-btn" data-goal-action="confirm-postpone" data-plan-id="' + wrEsc(plan.id) + '">确认延期</button>' +
          '<button type="button" class="glass-btn wr-goal-small-btn" data-goal-action="cancel-postpone" data-plan-id="' + wrEsc(plan.id) + '">取消</button>' +
        '</div>'
      : '';
    return '<div class="wr-goal-plan' + (paused ? ' wr-goal-plan-paused' : '') + '" data-goal-plan="' + wrEsc(plan.id) + '">' +
      '<div class="wr-goal-plan-head">' +
        '<div class="wr-goal-plan-title-wrap"><div class="wr-goal-plan-title">' + wrEsc(plan.title || '') + '</div>' +
          '<div class="wr-goal-plan-meta">目标日期：' + wrEsc(plan.targetDate || '未设置') + ' · 每周投入：' + wrEsc(plan.weeklyFrequency || '未填写') + ' · <span class="wr-goal-status-tag' + (paused ? ' paused' : '') + '">' + (paused ? '已暂停' : '进行中') + '</span></div></div>' +
      '</div>' +
      (plan.summary ? '<div class="wr-goal-summary">' + wrEsc(plan.summary) + '</div>' : '') +
      '<div class="wr-goal-progress"><div class="wr-goal-progress-bar"><span style="width:' + pr.pct + '%"></span></div>' +
        '<span class="wr-goal-progress-text">进度：已完成 ' + pr.done + ' / ' + pr.total + ' 步（仅按你实际勾选的完成记录统计）</span></div>' +
      (paused ? '<div class="wr-goal-paused-note">计划已暂停：不会催促、不记录失败，也不会降低任何等级。想继续时随时点击「继续」。</div>' : '') +
      (fa.title ? '<div class="wr-goal-first-action-view"><label class="wr-goal-step-item' + (fa.done ? ' done' : '') + '"><input type="checkbox" data-goal-action="toggle-first" data-plan-id="' + wrEsc(plan.id) + '"' + (fa.done ? ' checked' : '') + '><span class="wr-goal-step-text"><strong>第一个小行动：</strong>' + wrEsc(fa.title) + (fa.effort ? ' <em>· ' + wrEsc(fa.effort) + '</em>' : '') + '</span></label>' + (fa.reason ? '<div class="wr-goal-basis">原因：' + wrEsc(fa.reason) + '</div>' : '') + '</div>' : '') +
      '<div class="wr-goal-phases-view">' + (stepsHtml || '<div class="wr-goal-basis">暂无阶段</div>') + '</div>' +
      postponeRow +
      '<div class="wr-goal-plan-actions">' +
        '<button type="button" class="glass-btn wr-goal-small-btn" data-goal-action="edit" data-plan-id="' + wrEsc(plan.id) + '">修改计划</button>' +
        '<button type="button" class="glass-btn wr-goal-small-btn" data-goal-action="' + (paused ? 'resume' : 'pause') + '" data-plan-id="' + wrEsc(plan.id) + '">' + (paused ? '继续' : '暂停') + '</button>' +
        '<button type="button" class="glass-btn wr-goal-small-btn" data-goal-action="postpone" data-plan-id="' + wrEsc(plan.id) + '">延期</button>' +
        '<button type="button" class="glass-btn wr-goal-small-btn" data-goal-action="add-todos" data-plan-id="' + wrEsc(plan.id) + '">加入待办</button>' +
        (linkedCount ? '<span class="wr-goal-converted-note">已加入 ' + linkedCount + ' 项待办</span>' : '') +
        '<button type="button" class="glass-btn wr-goal-small-btn wr-goal-danger-btn" data-goal-action="delete" data-plan-id="' + wrEsc(plan.id) + '">删除</button>' +
      '</div>' +
    '</div>';
  }

  function goalModalBodyHtml() {
    if (goalState.view === 'draft') return goalDraftHtml();
    var plans = goalPlansRead();
    var listHtml = plans.length
      ? plans.map(goalPlanCardHtml).join('')
      : '<div class="wr-memory-empty">还没有目标计划。点击「＋ 新建目标计划」，填写目标、目标日期和每周可投入频率，小智会先给出可检查的计划草案，确认后才保存。</div>';
    return '<div class="wr-gen-root" data-gen-entry="study"></div>' +
      '<div class="wr-goal-top-actions"><button type="button" class="glass-btn accent" id="wr-goal-new-btn">＋ 新建目标计划</button>' +
      '<span class="wr-goal-scope-inline">计划保存在你的账号/本机状态中；进度只按你实际勾选的完成步骤统计，不显示失败惩罚或断签。</span></div>' +
      (goalState.error ? '<div class="wr-qc-error" role="alert">' + wrEsc(goalState.error) + '</div>' : '') +
      (goalState.notice ? '<div class="wr-qc-notice" role="status">' + wrEsc(goalState.notice) + '</div>' : '') +
      '<div class="wr-goal-list">' + listHtml + '</div>';
  }

  // 简化视图状态：modalView: 'list' | 'create' | 'draft'
  goalState.modalView = 'list';
  function renderGoalsModalV2() {
    var mask = document.getElementById('wr-goals-mask');
    if (!mask) return;
    var content = mask.querySelector('#wr-goals-content');
    if (!content) return;
    if (goalState.modalView === 'create') content.innerHTML = '<div class="wr-goal-view-title">新建目标计划</div>' + goalCreateHtml();
    else if (goalState.modalView === 'draft') content.innerHTML = '<div class="wr-goal-view-title">' + (goalState.draftMode === 'edit' ? '修改目标计划' : '检查计划草案') + '</div>' + goalDraftHtml();
    else content.innerHTML = goalModalBodyHtml();
    try { if (goalState.modalView === 'list' && typeof window.__wrGoalsInsightsMount === 'function') window.__wrGoalsInsightsMount(content); } catch (_) {}
  }

  function openGoalsModal() {
    var old = document.getElementById('wr-goals-mask');
    if (old) old.remove();
    var mask = document.createElement('div');
    mask.id = 'wr-goals-mask';
    mask.className = 'wr-auth-mask';
    mask.innerHTML =
      '<div class="wr-auth-card glass-card wr-goals-modal" role="dialog" aria-modal="true" aria-label="目标拆解与计划">' +
        '<div class="wr-auth-head"><div><div class="wr-auth-title">🎯 目标拆解与计划</div><div class="wr-auth-sub">把长期愿望拆成可执行的阶段和步骤；暂停、延期、删除都不会有失败惩罚</div></div><button type="button" class="wr-auth-close" id="wr-goals-close" aria-label="关闭">×</button></div>' +
        '<div class="wr-goals-content" id="wr-goals-content"></div>' +
      '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closeGoalsModal(); });
    mask.querySelector('#wr-goals-close').addEventListener('click', closeGoalsModal);
    goalState.error = '';
    goalState.notice = '';
    goalState.modalView = 'list';
    renderGoalsModalV2();
  }
  function closeGoalsModal() {
    var mask = document.getElementById('wr-goals-mask');
    if (mask) mask.remove();
    goalState.postponeId = '';
    goalCardRender(true);
  }

  function goalDraftFromDom() {
    var mask = document.getElementById('wr-goals-mask');
    if (!mask || !goalState.draft) return;
    if (goalState.modalView === 'create') {
      var gi = mask.querySelector('#wr-goal-input');
      if (gi) goalState.form.goal = String(gi.value || '');
      return;
    }
    var inputs = mask.querySelectorAll('[data-goal-field]');
    for (var i = 0; i < inputs.length; i++) {
      var inp = inputs[i];
      var field = inp.getAttribute('data-goal-field');
      var pi = inp.getAttribute('data-pi');
      var si = inp.getAttribute('data-si');
      var val = String(inp.value || '');
      if (field === 'action-title' || field === 'action-reason' || field === 'action-effort') {
        if (!goalState.draft.first_action) goalState.draft.first_action = { action_id: goalNewId('a_'), title: '', reason: '', effort: '' };
        goalState.draft.first_action[field.slice(7)] = val;
        continue;
      }
      if (field === 'meta-title') { goalState.draft.title = val; continue; }
      if (field === 'meta-date') { goalState.draft.targetDate = val; continue; }
      if (field === 'meta-freq') { goalState.draft.weeklyFrequency = val; continue; }
      if (pi == null) continue;
      var ph = goalState.draft.phases && goalState.draft.phases[Number(pi)];
      if (!ph) continue;
      if (field === 'phase-title') ph.title = val;
      else if (field === 'phase-milestone') ph.milestone = val;
      else if (field === 'phase-deliverable') ph.deliverable = val;
      else if (field === 'phase-reason') ph.reason = val;
      else if (field === 'phase-effort') ph.effort = val;
      else if (si != null) {
        var st = ph.steps && ph.steps[Number(si)];
        if (!st) continue;
        if (field === 'step-title') st.title = val;
        else if (field === 'step-reason') st.reason = val;
        else if (field === 'step-effort') st.effort = val;
      }
    }
  }

  async function goalGenerateDraft() {
    var mask = document.getElementById('wr-goals-mask');
    if (!mask) return;
    var g = mask.querySelector('#wr-goal-input');
    var dt = mask.querySelector('#wr-goal-date');
    var fq = mask.querySelector('#wr-goal-freq');
    var cs = mask.querySelector('#wr-goal-status');
    goalState.form = {
      goal: String(g && g.value || '').trim().slice(0, 120),
      targetDate: String(dt && dt.value || '').slice(0, 10),
      weeklyFrequency: String(fq && fq.value || '').trim().slice(0, 80),
      currentStatus: String(cs && cs.value || '').trim().slice(0, 120)
    };
    goalSaveForm();
    if (!goalState.form.goal) {
      goalState.error = '请先填写你想实现的目标';
      goalState.modalView = 'create';
      renderGoalsModalV2();
      return;
    }
    if (!getToken()) {
      goalState.error = '生成计划草案需要登录账号；你已经填写的内容已保留，登录后点击「生成计划草案」继续。';
      goalState.modalView = 'create';
      renderGoalsModalV2();
      openAuthModal();
      return;
    }
    if (goalState.loading) return;
    goalState.loading = true;
    goalState.error = '';
    goalState.moreInfo = null;
    goalState.modalView = 'create';
    renderGoalsModalV2();
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 38000);
    try {
      var now = new Date();
      var data = await apiFetch('/v1/agent/goal-plan-draft', {
        method: 'POST',
        body: {
          goal: goalState.form.goal,
          targetDate: goalState.form.targetDate,
          weeklyFrequency: goalState.form.weeklyFrequency,
          currentStatus: goalState.form.currentStatus,
          now: now.toISOString(),
          timezoneOffsetMinutes: now.getTimezoneOffset()
        },
        signal: controller.signal
      });
      clearTimeout(timer);
      goalState.loading = false;
      if (data && data.needs_more_info) {
        goalState.moreInfo = { missing_fields: data.missing_fields || [], questions: data.questions || [] };
        goalState.modalView = 'create';
        renderGoalsModalV2();
        return;
      }
      goalState.moreInfo = null;
      goalState.draft = {
        title: goalState.form.goal,
        targetDate: goalState.form.targetDate,
        weeklyFrequency: goalState.form.weeklyFrequency,
        currentStatus: goalState.form.currentStatus,
        summary: data.summary || '',
        uncertainties: Array.isArray(data.uncertainties) ? data.uncertainties : [],
        first_action: data.first_action ? Object.assign({ done: false, doneAt: null }, data.first_action) : null,
        phases: (Array.isArray(data.phases) ? data.phases : []).map(function (ph) {
          return {
            phase_id: ph.phase_id || goalNewId('p_'),
            title: ph.title || '',
            milestone: ph.milestone || '',
            deliverable: ph.deliverable || '',
            reason: ph.reason || '',
            effort: ph.effort || '',
            steps: (Array.isArray(ph.steps) ? ph.steps : []).map(function (st) {
              return { step_id: st.step_id || goalNewId('s_'), title: st.title || '', reason: st.reason || '', effort: st.effort || '', done: false, doneAt: null };
            })
          };
        })
      };
      goalState.draftMode = 'new';
      goalState.editingPlanId = '';
      goalState.convertSteps = false;
      goalState.duplicateHint = goalCheckDuplicate(goalState.draft.title, '');
      goalState.modalView = 'draft';
      renderGoalsModalV2();
    } catch (err) {
      clearTimeout(timer);
      goalState.loading = false;
      if (err && err.status === 401) {
        clearAuth(); updateAuthUi();
        goalState.error = '登录已失效，请重新登录后继续（你填写的内容已保留）';
        goalState.modalView = 'create';
        renderGoalsModalV2();
        openAuthModal();
      } else if (err && err.name === 'AbortError') {
        goalState.error = '生成超时了，请检查网络后重试（没有保存任何内容）';
        renderGoalsModalV2();
      } else if (err && err.status === 429) {
        goalState.error = friendlyError(err);
        renderGoalsModalV2();
      } else {
        goalState.error = (err && err.status && err.message && err.message.indexOf('HTTP ') !== 0) ? (err.message + '（没有保存任何内容）') : friendlyError(err, '计划草案生成失败，请重试（没有保存任何内容）');
        renderGoalsModalV2();
      }
    }
  }

  function goalSavePlanAndMaybeTasks(plan, convertSteps) {
    var st = getStateSafe() || {};
    var plans = goalPlansRead().slice();
    if (!Array.isArray(st.tasks)) st.tasks = [];
    var nowIso = new Date().toISOString();
    plan.updatedAt = nowIso;
    var createdTasks = [];
    if (convertSteps && (!Array.isArray(plan.todoTaskIds) || !plan.todoTaskIds.length)) {
      var ids = [];
      (plan.phases || []).forEach(function (ph) {
        (ph.steps || []).forEach(function (stp) {
          var sid = stp.step_id || goalNewId('s_');
          stp.step_id = sid;
          var tid = 't_gp_' + plan.id + '_' + sid;
          var exists = st.tasks.some(function (t) { return t && t.id === tid; });
          if (!exists) {
            var nt = { id: tid, title: String(stp.title || '').slice(0, 80), category: 'life', priority: 2, done: false, dueAt: null };
            st.tasks.push(nt);
            createdTasks.push(nt);
          }
          ids.push(tid);
        });
      });
      if (ids.length) plan.todoTaskIds = ids;
    }
    if (createdTasks.length) addExternalTasks(createdTasks);
    var idx = -1;
    for (var i = 0; i < plans.length; i++) if (plans[i] && plans[i].id === plan.id) { idx = i; break; }
    if (idx >= 0) plans[idx] = plan;
    else plans.unshift(plan);
    goalPersistPlans(plans);
  }

  function goalSaveDraft() {
    if (goalState.saving || !goalState.draft) return;
    goalDraftFromDom();
    var d = goalState.draft;
    var title = String(d.title || goalState.form.goal || '').trim();
    var targetDate = String(d.targetDate || goalState.form.targetDate || '').trim();
    var weeklyFrequency = String(d.weeklyFrequency || goalState.form.weeklyFrequency || '').trim();
    if (!title) { goalState.error = '目标不能为空'; renderGoalsModalV2(); return; }
    if (!goalIsValidDate(targetDate) || targetDate < goalTodayStr()) { goalState.error = '请设置今天或未来的目标日期'; renderGoalsModalV2(); return; }
    if (!weeklyFrequency) { goalState.error = '请填写每周可投入频率'; renderGoalsModalV2(); return; }
    var phases = (Array.isArray(d.phases) ? d.phases : []).map(function (ph) {
      return {
        phase_id: ph.phase_id || goalNewId('p_'),
        title: String(ph.title || '').trim(),
        milestone: String(ph.milestone || '').trim(),
        deliverable: String(ph.deliverable || '').trim(),
        reason: String(ph.reason || '').trim(),
        effort: String(ph.effort || '').trim(),
        steps: (Array.isArray(ph.steps) ? ph.steps : []).map(function (st) {
          return {
            step_id: st.step_id || goalNewId('s_'),
            title: String(st.title || '').trim(),
            reason: String(st.reason || '').trim(),
            effort: String(st.effort || '').trim(),
            done: !!st.done,
            doneAt: st.doneAt || null
          };
        })
      };
    }).filter(function (ph) { return ph.title || ph.milestone || ph.steps.length; });
    if (!phases.length) { goalState.error = '至少保留一个阶段'; renderGoalsModalV2(); return; }
    for (var i = 0; i < phases.length; i++) {
      var ph = phases[i];
      if (!ph.title) { goalState.error = '请填写第 ' + (i + 1) + ' 个阶段的名称'; renderGoalsModalV2(); return; }
      if (!ph.steps.length) { goalState.error = '阶段「' + ph.title + '」至少保留一个步骤，或删除该阶段'; renderGoalsModalV2(); return; }
      for (var j = 0; j < ph.steps.length; j++) {
        if (!ph.steps[j].title) { goalState.error = '请填写「' + ph.title + '」中第 ' + (j + 1) + ' 个步骤的标题'; renderGoalsModalV2(); return; }
      }
    }
    var fa = d.first_action || {};
    var faTitle = String(fa.title || '').trim();
    if (!faTitle) { goalState.error = '请填写第一个小行动'; renderGoalsModalV2(); return; }
    var isEdit = goalState.draftMode === 'edit';
    goalState.duplicateHint = goalCheckDuplicate(title, isEdit ? goalState.editingPlanId : '');
    goalState.saving = true;
    goalState.error = '';
    renderGoalsModalV2();
    try {
      var existing = isEdit ? goalFindPlan(goalState.editingPlanId) : null;
      var nowIso = new Date().toISOString();
      var plan = {
        id: existing ? existing.id : goalNewId('gp_'),
        title: title,
        targetDate: targetDate,
        weeklyFrequency: weeklyFrequency,
        currentStatus: String(d.currentStatus || goalState.form.currentStatus || '').trim(),
        summary: String(d.summary || '').trim(),
        status: existing ? (existing.status === 'paused' ? 'paused' : 'active') : 'active',
        createdAt: existing ? (existing.createdAt || nowIso) : nowIso,
        updatedAt: nowIso,
        first_action: {
          action_id: (fa && fa.action_id) || goalNewId('a_'),
          title: faTitle,
          reason: String(fa.reason || '').trim(),
          effort: String(fa.effort || '').trim(),
          done: !!(existing && existing.first_action && existing.first_action.done),
          doneAt: (existing && existing.first_action && existing.first_action.doneAt) || null
        },
        phases: phases,
        todoTaskIds: existing && Array.isArray(existing.todoTaskIds) ? existing.todoTaskIds : []
      };
      var convert = !isEdit && !!goalState.convertSteps;
      goalSavePlanAndMaybeTasks(plan, convert);
      goalState.saving = false;
      goalState.draft = null;
      goalState.modalView = 'list';
      goalState.editingPlanId = '';
      goalState.notice = isEdit ? '计划修改已保存。' : '计划已保存：' + plan.title + '。进度只按你实际勾选的完成步骤统计。';
      renderGoalsModalV2();
      goalCardRender(true);
      wrToast(isEdit ? '计划修改已保存' : '目标计划已保存');
    } catch (_) {
      goalState.saving = false;
      goalState.error = '保存失败，请重试（未修改你的数据）';
      renderGoalsModalV2();
    }
  }

  function goalUpdatePlan(planId, mutate, okMsg) {
    try {
      var plans = goalPlansRead().slice();
      var idx = -1;
      for (var i = 0; i < plans.length; i++) if (plans[i] && plans[i].id === planId) { idx = i; break; }
      if (idx < 0) return false;
      var plan = JSON.parse(JSON.stringify(plans[idx]));
      mutate(plan);
      plan.updatedAt = new Date().toISOString();
      plans[idx] = plan;
      goalPersistPlans(plans);
      if (okMsg) { goalState.notice = okMsg; wrToast(okMsg); }
      return true;
    } catch (_) { return false; }
  }

  /* task-018：从学习计划详情选择未完成步骤加入待办（增量、按稳定 ID 防重、取消零写入） */
  function goalTodoPickSetDefault() {
    if (!goalTodoPick) return;
    var plan = goalFindPlan(goalTodoPick.planId);
    if (!plan) return;
    var tasks = goalTasksList();
    goalTodoPick.selected = {};
    var phases = Array.isArray(plan.phases) ? plan.phases : [];
    for (var pi = 0; pi < phases.length; pi++) {
      var steps = Array.isArray(phases[pi].steps) ? phases[pi].steps : [];
      for (var si = 0; si < steps.length; si++) {
        var info = goalStepTaskInfo(plan, steps[si], tasks);
        if (info.done) continue;
        if (!(info.linked && info.exists)) {
          // 默认选中首个未完成且尚未有效关联的步骤
          goalTodoPick.selected[pi + ':' + si] = true;
          return;
        }
      }
    }
  }
  function goalOpenTodoPicker(planId) {
    var plan = goalFindPlan(planId);
    if (!plan) { wrToast('计划不存在'); return; }
    goalTodoPick = { planId: planId, selected: {}, result: null };
    goalTodoPickSetDefault();
    renderGoalTodoPicker();
  }
  function closeGoalTodoPicker() {
    var m = document.getElementById('wr-goal-todo-pick');
    if (m) m.remove();
    goalTodoPick = null;
  }
  function renderGoalTodoPicker() {
    if (!goalTodoPick) return;
    var plan = goalFindPlan(goalTodoPick.planId);
    if (!plan) { closeGoalTodoPicker(); return; }
    var mask = document.getElementById('wr-goal-todo-pick');
    if (!mask) {
      mask = document.createElement('div');
      mask.id = 'wr-goal-todo-pick';
      mask.className = 'wr-auth-mask wr-goal-pick-mask';
      document.body.appendChild(mask);
      mask.addEventListener('mousedown', function (e) { if (e.target === mask) closeGoalTodoPicker(); });
      mask.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || !t.closest) return;
        if (t.closest('#wr-goal-pick-cancel')) { e.preventDefault(); closeGoalTodoPicker(); return; }
        if (t.closest('#wr-goal-pick-confirm')) { e.preventDefault(); goalTodoPickerConfirm(); return; }
        var openBtn = t.closest('[data-pick-open-task]');
        if (openBtn) {
          e.preventDefault();
          var tidO = openBtn.getAttribute('data-pick-open-task') || '';
          closeGoalTodoPicker();
          closeGoalsModal();
          setTimeout(function () { try { if (window.__wrTasksApi && window.__wrTasksApi.openTask) window.__wrTasksApi.openTask(tidO); } catch (_) {} }, 80);
          return;
        }
        var viewBtn = t.closest('#wr-goal-pick-view-todos');
        if (viewBtn) {
          e.preventDefault();
          var firstId = viewBtn.getAttribute('data-first-task') || '';
          closeGoalTodoPicker();
          closeGoalsModal();
          setTimeout(function () {
            try {
              if (window.__wrTasksApi && firstId && window.__wrTasksApi.openTask) window.__wrTasksApi.openTask(firstId);
              else if (window.__wrTasksApi && window.__wrTasksApi.openTasks) window.__wrTasksApi.openTasks();
            } catch (_) {}
          }, 80);
          return;
        }
      });
      mask.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); closeGoalTodoPicker(); }
      });
      mask.addEventListener('change', function (e) {
        var t = e.target;
        if (!t || !t.getAttribute || t.getAttribute('data-pick-step') == null) return;
        if (!goalTodoPick) return;
        var key = t.getAttribute('data-pick-step');
        if (t.checked) goalTodoPick.selected[key] = true;
        else delete goalTodoPick.selected[key];
        var btn = mask.querySelector('#wr-goal-pick-confirm');
        var n = Object.keys(goalTodoPick.selected).length;
        if (btn) { btn.textContent = '加入 ' + n + ' 项待办'; btn.disabled = n === 0; }
      });
    }
    var tasks = goalTasksList();
    var body = '';
    if (goalTodoPick.result) {
      body = '<div class="wr-goal-pick-result" role="status">' +
        '<div class="wr-goal-pick-result-title">已加入 ' + goalTodoPick.result.count + ' 项待办</div>' +
        '<div class="wr-goal-pick-result-sub">步骤与待办已按稳定 ID 关联；在待办里勾选完成，计划进度会同步更新。</div>' +
        '<div class="wr-goal-actions"><button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-goal-pick-view-todos" data-first-task="' + wrEsc(goalTodoPick.result.firstTaskId || '') + '">查看待办</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-goal-pick-cancel">关闭</button></div></div>';
    } else {
      var rows = [];
      (plan.phases || []).forEach(function (ph, pi) {
        (ph.steps || []).forEach(function (st, si) {
          var info = goalStepTaskInfo(plan, st, tasks);
          if (info.done) return; // 未完成步骤清单
          var key = pi + ':' + si;
          if (info.linked && info.exists) {
            rows.push('<div class="wr-goal-pick-row is-linked" data-pick-row="' + key + '">' +
              '<span class="wr-goal-pick-title">' + wrEsc(st.title || '未命名步骤') + '</span>' +
              '<span class="wr-goal-pick-tag">已加入</span>' +
              '<button type="button" class="mini-chip-btn" data-pick-open-task="' + wrEsc(info.taskId) + '">查看待办</button>' +
            '</div>');
          } else {
            rows.push('<label class="wr-goal-pick-row" data-pick-row="' + key + '">' +
              '<input type="checkbox" data-pick-step="' + key + '"' + (goalTodoPick.selected[key] ? ' checked' : '') + '>' +
              '<span class="wr-goal-pick-title">' + wrEsc(st.title || '未命名步骤') + '</span>' +
              (info.missing ? '<span class="wr-goal-pick-tag is-missing">待办已删除 · 重新加入</span>' : '') +
            '</label>');
          }
        });
      });
      var nSel = Object.keys(goalTodoPick.selected).length;
      body = '<div class="wr-goal-pick-list" role="group" aria-label="未完成步骤">' + (rows.length ? rows.join('') : '<div class="wr-memory-empty">这份计划没有未完成的步骤。</div>') + '</div>' +
        (rows.length ? '<div class="wr-goal-actions"><button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-goal-pick-confirm"' + (nSel ? '' : ' disabled') + '>加入 ' + nSel + ' 项待办</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-goal-pick-cancel">取消</button></div>' : '<div class="wr-goal-actions"><button type="button" class="glass-btn wr-loop-small-btn" id="wr-goal-pick-cancel">关闭</button></div>');
      if (rows.length && !Object.keys(goalTodoPick.selected).length) {
        // 若没有可新增项（全部已加入），按钮显示为 0 项并禁用；仍可查看待办
      }
    }
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-goal-pick-card" role="dialog" aria-modal="true" aria-label="加入待办">' +
      '<div class="wr-auth-head"><div><div class="wr-auth-title">加入待办</div><div class="wr-auth-sub">计划「' + wrEsc(String(plan.title || '').slice(0, 30)) + '」：选择要执行的未完成步骤</div></div>' +
      '<button type="button" class="wr-auth-close" id="wr-goal-pick-x" aria-label="关闭">×</button></div>' +
      '<div class="wr-goal-pick-body">' + body + '</div></div>';
    var xBtn = mask.querySelector('#wr-goal-pick-x');
    if (xBtn) xBtn.addEventListener('click', function (e) { e.preventDefault(); closeGoalTodoPicker(); });
  }
  function goalTodoPickerConfirm() {
    if (!goalTodoPick) return;
    var planId = goalTodoPick.planId;
    var keys = Object.keys(goalTodoPick.selected || {});
    if (!keys.length) return;
    var plans = goalPlansRead().slice();
    var idx = -1;
    for (var i = 0; i < plans.length; i++) if (plans[i] && plans[i].id === planId) { idx = i; break; }
    if (idx < 0) { closeGoalTodoPicker(); return; }
    var plan = JSON.parse(JSON.stringify(plans[idx]));
    var st = getStateSafe() || {};
    var tasks = Array.isArray(st.tasks) ? st.tasks.slice() : [];
    var ids = Array.isArray(plan.todoTaskIds) ? plan.todoTaskIds.map(String) : [];
    var createdTasks = [];
    var firstTaskId = '';
    keys.forEach(function (key) {
      var parts = key.split(':');
      var ph = plan.phases && plan.phases[Number(parts[0])];
      var stp = ph && ph.steps && ph.steps[Number(parts[1])];
      if (!stp) return;
      var info = goalStepTaskInfo(plan, stp, tasks);
      if (info.linked && info.exists) return; // 已有有效关联：不重复创建
      var sid = stp.step_id || goalNewId('s_');
      stp.step_id = sid;
      var tid = 't_gp_' + plan.id + '_' + sid;
      var existing = tasks.filter(function (t) { return t && String(t.id) === tid; })[0];
      if (!existing) {
        var nt = { id: tid, title: String(stp.title || '').slice(0, 80), category: 'life', priority: 2, done: false, dueAt: null };
        tasks.push(nt);
        createdTasks.push(nt);
      }
      if (ids.indexOf(tid) < 0) ids.push(tid);
      if (!firstTaskId) firstTaskId = tid;
    });
    if (!firstTaskId) { goalTodoPick.result = { count: 0, firstTaskId: '' }; renderGoalTodoPicker(); return; }
    plan.todoTaskIds = ids;
    plan.updatedAt = new Date().toISOString();
    plans[idx] = plan;
    if (createdTasks.length) addExternalTasks(createdTasks);
    try {
      goalPersistPlans(plans, function (stateObj) { stateObj.tasks = tasks; });
    } catch (_) { wrToast('加入待办失败，请重试'); return; }
    try { if (typeof window.__wrAppReloadFromStorage === 'function') window.__wrAppReloadFromStorage(); } catch (_) {}
    goalTodoPick.result = { count: createdTasks.length, firstTaskId: firstTaskId };
    goalState.notice = '已加入 ' + createdTasks.length + ' 项待办';
    try { renderGoalsModalV2(); goalCardRender(true); } catch (_) {}
    wrToast('已加入 ' + createdTasks.length + ' 项待办');
    renderGoalTodoPicker();
  }
  function goalRejoinStep(planId, pi, si) {
    var plans = goalPlansRead().slice();
    var idx = -1;
    for (var i = 0; i < plans.length; i++) if (plans[i] && plans[i].id === planId) { idx = i; break; }
    if (idx < 0) return;
    var plan = JSON.parse(JSON.stringify(plans[idx]));
    var ph = plan.phases && plan.phases[Number(pi)];
    var stp = ph && ph.steps && ph.steps[Number(si)];
    if (!stp) return;
    var sid = stp.step_id || goalNewId('s_');
    stp.step_id = sid;
    var tid = 't_gp_' + plan.id + '_' + sid;
    var st = getStateSafe() || {};
    var tasks = Array.isArray(st.tasks) ? st.tasks.slice() : [];
    var created = [];
    if (!tasks.some(function (t) { return t && String(t.id) === tid; })) {
      var nt = { id: tid, title: String(stp.title || '').slice(0, 80), category: 'life', priority: 2, done: false, dueAt: null };
      tasks.push(nt); created.push(nt);
    }
    var ids = Array.isArray(plan.todoTaskIds) ? plan.todoTaskIds.map(String) : [];
    if (ids.indexOf(tid) < 0) ids.push(tid);
    plan.todoTaskIds = ids;
    plan.updatedAt = new Date().toISOString();
    plans[idx] = plan;
    if (created.length) addExternalTasks(created);
    try {
      goalPersistPlans(plans, function (stateObj) { stateObj.tasks = tasks; });
      try { if (typeof window.__wrAppReloadFromStorage === 'function') window.__wrAppReloadFromStorage(); } catch (_) {}
      goalState.notice = '已重新加入待办：' + String(stp.title || '').slice(0, 30);
      renderGoalsModalV2(); goalCardRender(true);
      wrToast('已重新加入待办');
    } catch (_) { wrToast('重新加入失败，请重试'); }
  }

  function goalHandleAction(action, el) {
    var planId = el.getAttribute('data-plan-id') || '';
    if (action === 'toggle-first') {
      goalUpdatePlan(planId, function (p) {
        if (!p.first_action) p.first_action = {};
        p.first_action.done = !!el.checked;
        p.first_action.doneAt = el.checked ? new Date().toISOString() : null;
      }, '');
      renderGoalsModalV2(); goalCardRender(true);
      return;
    }
    if (action === 'toggle-step') {
      var stepId = el.getAttribute('data-step-id') || '';
      var desired = !!el.checked;
      var planT = goalFindPlan(planId);
      var stepObj = null, infoT = null;
      if (planT) {
        (planT.phases || []).forEach(function (ph) {
          (ph.steps || []).forEach(function (st) { if (st.step_id === stepId) stepObj = st; });
        });
        if (stepObj) infoT = goalStepTaskInfo(planT, stepObj, goalTasksList());
      }
      if (infoT && infoT.linked && infoT.exists) {
        // 已关联且待办仍存在：勾选/取消完成走待办更新动作，再刷新计划进度
        var updated = false;
        try {
          if (window.__wrTasksApi && typeof window.__wrTasksApi.setDone === 'function') updated = window.__wrTasksApi.setDone(infoT.taskId, desired);
        } catch (_) {}
        if (!updated) {
          try {
            var stL = getStateSafe() || {};
            if (!Array.isArray(stL.tasks)) stL.tasks = [];
            var tL = stL.tasks.filter(function (t) { return t && String(t.id) === infoT.taskId; })[0];
            if (tL) { tL.done = desired; setExternalTaskPatch(infoT.taskId, { done: desired }); D.saveState(stL); updated = true; }
          } catch (_) {}
        }
        goalUpdatePlan(planId, function (p) {
          (p.phases || []).forEach(function (ph) {
            (ph.steps || []).forEach(function (st) {
              if (st.step_id === stepId) { st.done = desired; st.doneAt = desired ? new Date().toISOString() : null; }
            });
          });
        }, '');
        renderGoalsModalV2(); goalCardRender(true);
        return;
      }
      goalUpdatePlan(planId, function (p) {
        (p.phases || []).forEach(function (ph) {
          (ph.steps || []).forEach(function (st) {
            if (st.step_id === stepId) { st.done = desired; st.doneAt = desired ? new Date().toISOString() : null; }
          });
        });
      }, '');
      renderGoalsModalV2(); goalCardRender(true);
      return;
    }
    if (action === 'pause') {
      goalUpdatePlan(planId, function (p) { p.status = 'paused'; p.pausedAt = new Date().toISOString(); }, '计划已暂停：不会催促或记录失败，想继续时随时点「继续」');
      renderGoalsModalV2(); goalCardRender(true);
      return;
    }
    if (action === 'resume') {
      goalUpdatePlan(planId, function (p) { p.status = 'active'; delete p.pausedAt; }, '计划已恢复，按你自己的节奏继续');
      renderGoalsModalV2(); goalCardRender(true);
      return;
    }
    if (action === 'postpone') {
      goalState.postponeId = planId;
      renderGoalsModalV2();
      return;
    }
    if (action === 'cancel-postpone') {
      goalState.postponeId = '';
      renderGoalsModalV2();
      return;
    }
    if (action === 'confirm-postpone') {
      var inp = document.querySelector('#wr-goal-postpone-date');
      var val = inp ? String(inp.value || '') : '';
      if (!goalIsValidDate(val) || val < goalTodayStr()) { wrToast('请选择今天或未来的日期（格式 YYYY-MM-DD）'); return; }
      goalUpdatePlan(planId, function (p) { p.targetDate = val; p.postponedAt = new Date().toISOString(); p.postponeCount = (Number(p.postponeCount) || 0) + 1; }, '目标日期已延期至 ' + val + '（不会记录失败或断签）');
      goalState.postponeId = '';
      renderGoalsModalV2(); goalCardRender(true);
      return;
    }
    if (action === 'edit') {
      var plan = goalFindPlan(planId);
      if (!plan) return;
      goalState.draft = JSON.parse(JSON.stringify(plan));
      goalState.form = { goal: plan.title || '', targetDate: plan.targetDate || '', weeklyFrequency: plan.weeklyFrequency || '', currentStatus: plan.currentStatus || '' };
      goalState.draftMode = 'edit';
      goalState.editingPlanId = planId;
      goalState.error = '';
      goalState.notice = '';
      goalState.duplicateHint = goalCheckDuplicate(plan.title, planId);
      goalState.modalView = 'draft';
      renderGoalsModalV2();
      return;
    }
    if (action === 'delete') {
      var pl = goalFindPlan(planId);
      if (!pl) return;
      if (!window.confirm('确定删除目标计划「' + pl.title + '」吗？\n\n删除后计划阶段与勾选记录会被移除；不会有失败惩罚或断签；已转换到待办的条目会保留。')) return;
      try {
        goalPersistPlans(goalPlansRead().filter(function (p) { return p && p.id !== planId; }));
        goalState.notice = '目标计划已删除（不会影响你的其他记录）';
        renderGoalsModalV2(); goalCardRender(true);
        wrToast('目标计划已删除');
      } catch (_) { wrToast('删除失败，请重试'); }
      return;
    }
    if (action === 'convert') {
      var pl2 = goalFindPlan(planId);
      if (!pl2) return;
      if (Array.isArray(pl2.todoTaskIds) && pl2.todoTaskIds.length) return;
      try {
        var plansC = goalPlansRead().slice();
        var idxC = -1;
        for (var ci = 0; ci < plansC.length; ci++) if (plansC[ci] && plansC[ci].id === planId) { idxC = ci; break; }
        if (idxC >= 0) {
          var stc = getStateSafe() || {};
          var tasksC = Array.isArray(stc.tasks) ? stc.tasks.slice() : [];
          var pc = JSON.parse(JSON.stringify(plansC[idxC]));
          var idsC = [];
          var createdC = [];
          (pc.phases || []).forEach(function (ph) {
            (ph.steps || []).forEach(function (stp) {
              var sidC = stp.step_id || goalNewId('s_');
              stp.step_id = sidC;
              var tidC = 't_gp_' + pc.id + '_' + sidC;
              if (!tasksC.some(function (t) { return t && t.id === tidC; })) {
                var ntC = { id: tidC, title: String(stp.title || '').slice(0, 80), category: 'life', priority: 2, done: false, dueAt: null };
                tasksC.push(ntC);
                createdC.push(ntC);
              }
              idsC.push(tidC);
            });
          });
          pc.todoTaskIds = idsC;
          pc.updatedAt = new Date().toISOString();
          plansC[idxC] = pc;
          if (createdC.length) addExternalTasks(createdC);
          goalPersistPlans(plansC, function (st) { st.tasks = tasksC; });
          goalState.notice = '已把阶段步骤加入待办（共 ' + idsC.length + ' 项）';
          wrToast('已把阶段步骤加入待办');
        }
      } catch (_) { wrToast('转为待办失败，请重试'); }
      renderGoalsModalV2(); goalCardRender(true);
      return;
    }
    if (action === 'add-todos') {
      goalOpenTodoPicker(planId);
      return;
    }
    if (action === 'open-task') {
      var tidOpen = el.getAttribute('data-todo-id') || '';
      if (!tidOpen) return;
      var stO = getStateSafe() || {};
      var tkO = (Array.isArray(stO.tasks) ? stO.tasks : []).filter(function (t) { return t && String(t.id) === tidOpen; })[0];
      if (!tkO) { wrToast('关联待办已删除，可点击「重新加入」'); return; }
      closeGoalsModal();
      setTimeout(function () { try { if (window.__wrTasksApi && window.__wrTasksApi.openTask) window.__wrTasksApi.openTask(tidOpen); } catch (_) {} }, 80);
      return;
    }
    if (action === 'rejoin-step') {
      goalRejoinStep(planId, el.getAttribute('data-pi'), el.getAttribute('data-si'));
      return;
    }
    if (action === 'view-todos') {
      closeGoalsModal();
      setTimeout(function () { try { if (window.__wrTasksApi && window.__wrTasksApi.openTasks) window.__wrTasksApi.openTasks(); } catch (_) {} }, 80);
      return;
    }
    if (action === 'move-step-up' || action === 'move-step-down') {
      goalDraftFromDom();
      var mpi = Number(el.getAttribute('data-pi')), msi = Number(el.getAttribute('data-si'));
      if (goalState.draft && goalState.draft.phases[mpi]) {
        var arrS = goalState.draft.phases[mpi].steps || [];
        var nsi = action === 'move-step-up' ? msi - 1 : msi + 1;
        if (nsi >= 0 && nsi < arrS.length) {
          var tmpS = arrS[msi]; arrS[msi] = arrS[nsi]; arrS[nsi] = tmpS;
          goalState.draft.phases[mpi].steps = arrS;
          renderGoalsModalV2();
        }
      }
      return;
    }
    if (action === 'del-step') {
      goalDraftFromDom();
      var pi = Number(el.getAttribute('data-pi')), si = Number(el.getAttribute('data-si'));
      if (goalState.draft && goalState.draft.phases[pi]) {
        goalState.draft.phases[pi].steps.splice(si, 1);
        renderGoalsModalV2();
      }
      return;
    }
    if (action === 'del-phase') {
      goalDraftFromDom();
      var pidx = Number(el.getAttribute('data-pi'));
      if (goalState.draft && goalState.draft.phases[pidx]) {
        goalState.draft.phases.splice(pidx, 1);
        renderGoalsModalV2();
      }
      return;
    }
    if (action === 'add-step') {
      goalDraftFromDom();
      var pidx2 = Number(el.getAttribute('data-pi'));
      if (goalState.draft && goalState.draft.phases[pidx2]) {
        goalState.draft.phases[pidx2].steps.push({ step_id: goalNewId('s_'), title: '', reason: '', effort: '', done: false, doneAt: null });
        renderGoalsModalV2();
      }
    }
  }

  (function bindGoalsEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-goals-open-btn')) {
        e.preventDefault(); e.stopPropagation();
        openGoalsModal();
        return;
      }
      var mask = document.getElementById('wr-goals-mask');
      if (!mask || !mask.contains(t)) return;
      if (t.closest('#wr-goal-new-btn')) {
        e.preventDefault(); e.stopPropagation();
        goalState.modalView = 'create';
        goalState.error = ''; goalState.notice = ''; goalState.moreInfo = null; goalState.duplicateHint = '';
        goalState.form = { goal: '', targetDate: '', weeklyFrequency: '', currentStatus: '' };
        renderGoalsModalV2();
        setTimeout(function () { var gi = document.querySelector('#wr-goal-input'); if (gi) gi.focus(); }, 30);
        return;
      }
      if (t.closest('#wr-goal-back')) {
        e.preventDefault(); e.stopPropagation();
        goalState.modalView = 'list'; goalState.error = ''; goalState.notice = '';
        renderGoalsModalV2();
        return;
      }
      if (t.closest('#wr-goal-generate')) {
        e.preventDefault(); e.stopPropagation();
        goalGenerateDraft();
        return;
      }
      if (t.closest('#wr-goal-save-draft')) {
        e.preventDefault(); e.stopPropagation();
        goalSaveDraft();
        return;
      }
      if (t.closest('#wr-goal-cancel-draft')) {
        e.preventDefault(); e.stopPropagation();
        goalState.draft = null; goalState.error = '';
        goalState.modalView = 'list'; goalState.draftMode = 'new'; goalState.editingPlanId = '';
        renderGoalsModalV2();
        return;
      }
      var actEl = t.closest('[data-goal-action]');
      if (actEl) {
        e.preventDefault(); e.stopPropagation();
        goalHandleAction(actEl.getAttribute('data-goal-action'), actEl);
      }
    }, true);
    document.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var mask = document.getElementById('wr-goals-mask');
      if (!mask || !mask.contains(t)) return;
      if (t.id === 'wr-goal-input') goalState.form.goal = String(t.value || '').slice(0, 120);
      else if (t.id === 'wr-goal-date') goalState.form.targetDate = String(t.value || '').slice(0, 10);
      else if (t.id === 'wr-goal-freq') goalState.form.weeklyFrequency = String(t.value || '').slice(0, 80);
      else if (t.id === 'wr-goal-status') goalState.form.currentStatus = String(t.value || '').slice(0, 120);
      if (t.id === 'wr-goal-input' || t.id === 'wr-goal-date' || t.id === 'wr-goal-freq' || t.id === 'wr-goal-status') goalSaveForm();
    });
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || t.id !== 'wr-goal-convert-toggle') return;
      goalState.convertSteps = !!t.checked;
    });
  })();

  try { goalHydrateForm(); } catch (_) {}

  /* ======================================================================
     考试倒计时与复习进度（仅基于本机真实记录；记录不足时不编造倒计时或复习数据）
     ====================================================================== */
  var EXAM_KEYWORDS_RE = /考试|测验|模考|期末|期中|考研|中考|高考|四六级|四级|六级|雅思|托福|教资|资格证|驾照|科目[一二三四]|面试/;
  var EXAM_REVIEW_RE = /复习|真题|刷题|背单词|错题|模考|考试|自习/;
  function examParseDay(str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(str || '').slice(0, 10));
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return null;
    return d;
  }
  function examDayDiff(dateStr, now) {
    var d = examParseDay(dateStr);
    if (!d) return null;
    var base = now || new Date();
    var n = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    return Math.round((d.getTime() - n.getTime()) / 86400000);
  }
  function examBuildModel(nowMs) {
    var now = nowMs ? new Date(nowMs) : new Date();
    var today = occDateKey(now);
    var st = getStateSafe() || {};
    var candidates = [];
    try {
      goalPlansRead().forEach(function (p) {
        if (!p || p.status === 'paused') return;
        var title = String(p.title || '').trim();
        var text = title + ' ' + String(p.category || '') + ' ' + String(p.goal || '');
        if (!EXAM_KEYWORDS_RE.test(text)) return;
        var dateStr = String(p.targetDate || '').slice(0, 10);
        var diff = examDayDiff(dateStr, now);
        if (diff == null || diff < 0) return;
        candidates.push({ title: (title || '考试').slice(0, 40), date: dateStr, daysLeft: diff, source: '目标计划', sourceId: 'plan:' + String(p.id || ''), planId: String(p.id || ''), kind: 'plan' });
      });
    } catch (_) {}
    try {
      scheduleEventsRead().map(scheduleNormalizeEvent).filter(Boolean).forEach(function (ev) {
        if (!ev || ev.cancelledAt) return;
        if (!EXAM_KEYWORDS_RE.test(String(ev.title || ''))) return;
        var dateStr = occDateKey(new Date(ev.startAt));
        var diff = examDayDiff(dateStr, now);
        if (diff == null || diff < 0) return;
        candidates.push({ title: String(ev.title || '考试').slice(0, 40), date: dateStr, daysLeft: diff, source: '日程安排', sourceId: 'event:' + String(ev.id || ''), kind: 'event' });
      });
    } catch (_) {}
    (Array.isArray(st.tasks) ? st.tasks : []).forEach(function (t) {
      if (!t || t.done || !t.dueAt) return;
      if (!EXAM_KEYWORDS_RE.test(String(t.title || ''))) return;
      var ms = Date.parse(t.dueAt);
      if (!Number.isFinite(ms)) return;
      var dateStr = occDateKey(new Date(ms));
      var diff = examDayDiff(dateStr, now);
      if (diff == null || diff < 0) return;
      candidates.push({ title: String(t.title || '考试').slice(0, 40), date: dateStr, daysLeft: diff, source: '待办记录', sourceId: 'task:' + String(t.id || ''), kind: 'task' });
    });
    candidates.sort(function (a, b) { return (a.daysLeft - b.daysLeft) || String(a.date).localeCompare(String(b.date)) || String(a.sourceId).localeCompare(String(b.sourceId)); });
    var exam = candidates[0] || null;
    var recs = [];
    try {
      recs = focusRecordsRead().filter(function (r) {
        if (!r || !r.id) return false;
        if (Number(r.actualMinutes) <= 0 && Number(r.actualSeconds) <= 0) return false;
        var txt = String(r.label || '') + ' ' + String(r.goalTitle || '');
        if (EXAM_REVIEW_RE.test(txt)) return true;
        if (exam && exam.planId && String(r.goalId || '') === exam.planId) return true;
        return false;
      }).slice().sort(function (a, b) {
        var ta = Date.parse(a.endAt || a.createdAt || '') || 0;
        var tb = Date.parse(b.endAt || b.createdAt || '') || 0;
        return ta - tb;
      });
    } catch (_) {}
    var todayReviews = 0, minutes = 0;
    recs.forEach(function (r) {
      minutes += Number(r.actualMinutes) || 0;
      if (String(r.date || '') === today) todayReviews++;
    });
    var last = recs.length ? recs[recs.length - 1] : null;
    var idleDays = null;
    if (last) {
      var lastMs = Date.parse(last.endAt || last.createdAt || '');
      if (Number.isFinite(lastMs)) {
        var ln = new Date(lastMs);
        var lday = new Date(ln.getFullYear(), ln.getMonth(), ln.getDate());
        var n0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        idleDays = Math.max(0, Math.round((n0.getTime() - lday.getTime()) / 86400000));
      }
    }
    return {
      exam: exam,
      candidates: candidates,
      reviews: {
        count: recs.length,
        minutes: Math.round(minutes * 10) / 10,
        todayCount: todayReviews,
        last: last,
        lastCompleted: last ? last.completed !== false : null,
        lastDate: last ? String(last.date || '').slice(0, 10) : '',
        idleDays: idleDays
      }
    };
  }
  function examCardRender(force) {
    try {
      var view = document.getElementById('view-today');
      var hero = view ? view.querySelector('.hero-grid') : null;
      var existing = document.getElementById('wr-exam-card');
      if (!hero) { if (existing) existing.remove(); return; }
      var now = new Date();
      var model = examBuildModel(now.getTime());
      var ex = model.exam, rv = model.reviews;
      var html;
      if (!ex) {
        html = '<div class="wr-exam-head"><div class="wr-exam-title-wrap"><span class="wr-exam-icon" aria-hidden="true">📝</span>' +
          '<div><div class="wr-exam-title">考试倒计时与复习进度</div><div class="wr-exam-sub">只根据你写下的考试日期与保存的复习记录统计</div></div></div></div>' +
          '<div class="wr-exam-empty" id="wr-exam-empty">记录不足：还没有在目标计划、日程安排或待办中写下未来的考试日期。写下后，这里会自动显示倒计时和复习记录，不会编造日期。</div>';
      } else {
        var daysText = ex.daysLeft === 0 ? '就是今天' : ('还有 ' + ex.daysLeft + ' 天');
        var rvText = rv.count
          ? ('已复习 ' + rv.count + ' 次 · 累计 ' + rv.minutes + ' 分钟' + (rv.todayCount ? (' · 今天已复习 ' + rv.todayCount + ' 次') : ''))
          : '复习记录不足：还没有保存的复习记录（可以用专注空间或待办记录）';
        var lastText = rv.last
          ? ('上次复习：' + (rv.lastDate || '未知日期') + ' · ' + (rv.lastCompleted ? '已完成' : '未完成（提前结束）'))
          : '上次复习：暂无记录';
        var idleText = '';
        if (rv.count && !rv.todayCount && rv.idleDays != null && rv.idleDays >= 3) idleText = '已经 ' + rv.idleDays + ' 天没有新的复习记录（记录有些空闲，不代表失败）。';
        else if (rv.last && !rv.lastCompleted) idleText = '上次复习未完成，可以在方便时再开始一小段。';
        html = '<div class="wr-exam-head"><div class="wr-exam-title-wrap"><span class="wr-exam-icon" aria-hidden="true">📝</span>' +
            '<div><div class="wr-exam-title">考试倒计时与复习进度</div><div class="wr-exam-sub">来自你的' + wrEsc(ex.source) + ' · 考试日期 ' + wrEsc(ex.date) + '</div></div></div>' +
            '<span class="wr-exam-badge">' + wrEsc(daysText) + '</span></div>' +
          '<div class="wr-exam-name">' + wrEsc(ex.title) + '</div>' +
          '<div class="wr-exam-countdown" id="wr-exam-countdown">' + (ex.daysLeft === 0 ? '考试就是今天' : ('距考试还有 ' + ex.daysLeft + ' 天')) + '</div>' +
          '<div class="wr-exam-review" id="wr-exam-review">' + wrEsc(rvText) + '</div>' +
          '<div class="wr-exam-last" id="wr-exam-last">' + wrEsc(lastText) + '</div>' +
          (idleText ? '<div class="wr-exam-idle">' + wrEsc(idleText) + '</div>' : '') +
          '<div class="wr-exam-actions"><button type="button" class="glass-btn accent wr-exam-btn" data-wr-exam-action="focus">开始一次专注复习</button></div>';
      }
      var sig = String(html);
      if (!force && existing && existing.isConnected && existing.dataset.wrExamSig === sig) return;
      var el = existing || document.createElement('section');
      el.id = 'wr-exam-card';
      el.className = 'glass-card wr-exam-card';
      el.dataset.wrExamSig = sig;
      el.setAttribute('aria-label', '考试倒计时与复习进度');
      el.innerHTML = html;
      if (!el.isConnected) hero.insertAdjacentElement('afterend', el);
    } catch (_) {}
  }
  (function bindExamEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('[data-wr-exam-action="focus"]')) {
        e.preventDefault(); e.stopPropagation();
        try { openFocusModal(); } catch (_) {}
      }
    }, true);
  })();

  /* ======================================================================
     有依据的主动洞察（纯本地规则；数据不足不触发；可反馈/暂不提醒/关闭；冷却防打扰）
     ====================================================================== */
  var INSIGHTS_PREFS_KEY = 'wisdom_insights_prefs_v1';
  var INSIGHT_TASK_HISTORY_KEY = 'wisdom_task_due_history_v1';
  var INSIGHT_COOLDOWN_MS = 12 * 60 * 60 * 1000;      // 同一洞察再次出现的最小间隔
  var INSIGHT_SNOOZE_MS = 24 * 60 * 60 * 1000;        // 暂不提醒 24 小时
  var INSIGHT_IRRELEVANT_MS = 7 * 24 * 60 * 60 * 1000; // 不相关：7 天内不重复
  var INSIGHT_MIN_SLEEP_DAYS = 3;
  var INSIGHT_MIN_MOOD_DAYS = 3;
  var INSIGHT_OVERLOAD_MIN = 4;
  var INSIGHT_CONFLICT_WINDOW_MS = 30 * 60 * 1000;
  var INSIGHT_DEFER_MIN = 2;
  var INSIGHT_TYPE_LABELS = {
    mood_support: '心情变化',
    sleep_change: '睡眠变化',
    schedule_conflict: '日程冲突',
    task_overload: '任务过多',
    task_deferred: '反复延期',
    goal_stalled: '目标无进展',
    exam_countdown: '考试倒计时',
    spending_observation: '消费观察'
  };
  var insightRuntime = { version: 0, sessionShown: {}, lowMood: false, lastSig: '', dataKey: '' };

  function insightReadPrefs() {
    try {
      var raw = localStorage.getItem(INSIGHTS_PREFS_KEY);
      var p = raw ? JSON.parse(raw) : {};
      if (!p || typeof p !== 'object' || Array.isArray(p)) p = {};
      ['disabled', 'snooze', 'suppress', 'lastShown', 'feedback'].forEach(function (k) {
        if (!p[k] || typeof p[k] !== 'object' || Array.isArray(p[k])) p[k] = {};
      });
      return p;
    } catch (_) { return { disabled: {}, snooze: {}, suppress: {}, lastShown: {}, feedback: {} }; }
  }
  function insightWritePrefs(p) {
    try { localStorage.setItem(INSIGHTS_PREFS_KEY, JSON.stringify(p || {})); } catch (_) {}
  }
  function insightDayKey(offsetDays) {
    var d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + (offsetDays || 0));
    return occDateKey(d);
  }
  function insightReadTaskHistory() {
    try {
      var raw = localStorage.getItem(INSIGHT_TASK_HISTORY_KEY);
      var o = raw ? JSON.parse(raw) : {};
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (_) { return {}; }
  }
  function insightTrackTaskDeferrals(st, nowMs) {
    var tasks = Array.isArray(st && st.tasks) ? st.tasks : [];
    var hist = insightReadTaskHistory();
    var changed = false;
    tasks.forEach(function (t) {
      if (!t || !t.id) return;
      var cur = t.dueAt || null;
      if (!cur) return;
      var curMs = Date.parse(cur);
      if (!Number.isFinite(curMs)) return;
      var h = hist[t.id];
      if (!h) {
        hist[t.id] = { dueAt: cur, deferrals: 0, lastAt: nowMs };
        changed = true;
        return;
      }
      var oldMs = Date.parse(h.dueAt || '');
      if (Number.isFinite(oldMs) && curMs > oldMs + 60000) {
        h.deferrals = (Number(h.deferrals) || 0) + 1;
        h.dueAt = cur;
        h.lastAt = nowMs;
        changed = true;
      } else if (h.dueAt !== cur && Number.isFinite(oldMs) && curMs < oldMs) {
        // 截止时间提前不算延期，只更新基准
        h.dueAt = cur;
        changed = true;
      }
    });
    if (changed) { try { localStorage.setItem(INSIGHT_TASK_HISTORY_KEY, JSON.stringify(hist)); } catch (_) {} }
    return hist;
  }
  function insightFmtTime(ms) {
    var d = new Date(ms);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function buildInsightCandidates(st, hist, nowMs) {
    var now = new Date(nowMs);
    var todayKey = occDateKey(now);
    var out = [];
    var tasks = Array.isArray(st && st.tasks) ? st.tasks : [];

    // 1) 日程冲突 / 任务过多（只依据待办截止时间，不改动任务）
    var todayTasks = [];
    var pendingDueTodayOrOverdue = [];
    tasks.forEach(function (t) {
      if (!t || t.done || !t.dueAt) return;
      var ms = Date.parse(t.dueAt);
      if (!Number.isFinite(ms)) return;
      var key = occDateKey(new Date(ms));
      if (key === todayKey) todayTasks.push({ t: t, ms: ms });
      if (key <= todayKey) pendingDueTodayOrOverdue.push(t);
    });
    todayTasks.sort(function (a, b) { return a.ms - b.ms; });
    for (var i = 0; i < todayTasks.length - 1; i++) {
      var diff = todayTasks[i + 1].ms - todayTasks[i].ms;
      if (diff >= 0 && diff <= INSIGHT_CONFLICT_WINDOW_MS) {
        var a = todayTasks[i], b = todayTasks[i + 1];
        var mins = Math.round(diff / 60000);
        out.push({
          sig: 'schedule_conflict:' + todayKey + ':' + a.t.id + ':' + b.t.id,
          type: 'schedule_conflict',
          title: '今天有两项安排时间很接近',
          text: '今天 ' + insightFmtTime(a.ms) + '「' + String(a.t.title || '').slice(0, 30) + '」与 ' + insightFmtTime(b.ms) + '「' + String(b.t.title || '').slice(0, 30) + '」' + (mins === 0 ? '截止时间相同' : '只相差 ' + mins + ' 分钟') + '，可能冲突，建议先确认先后顺序。',
          evidence: ['统计区间：今天（' + todayKey + '） · 记录：2 项待办截止时间 · 来源：待办记录 · 触发原因：两项截止时间相差 ≤ 30 分钟'],
          source: '待办记录（截止时间）', timeRange: '今天（' + todayKey + '）',
          trigger: '两项待办截止时间相差 ≤ 30 分钟', recommendation: '先确认先后顺序，或把其中一项调整到你方便的截止时间',
          action: null
        });
        break;
      }
    }
    if (pendingDueTodayOrOverdue.length >= INSIGHT_OVERLOAD_MIN) {
      var overdue = pendingDueTodayOrOverdue.filter(function (t) { return Date.parse(t.dueAt) < nowMs; }).length;
      out.push({
        sig: 'task_overload:' + todayKey + ':' + pendingDueTodayOrOverdue.length,
        type: 'task_overload',
        title: '今天到期的待办比较多',
        text: '今天到期或已过截止的未完成待办有 ' + pendingDueTodayOrOverdue.length + ' 项' + (overdue ? '（其中 ' + overdue + ' 项已过截止）' : '') + '。可以考虑只保留最重要的 1~2 项，其余晚点再处理；小智不会自动改动你的排序。',
        evidence: ['统计区间：今天（' + todayKey + '） · 记录：' + pendingDueTodayOrOverdue.length + ' 项未完成待办 · 来源：待办记录 · 触发原因：今日到期/已过截止的未完成待办 ≥ ' + INSIGHT_OVERLOAD_MIN + ' 项'],
        source: '待办记录', timeRange: '今天（' + todayKey + '）',
        trigger: '今日到期/已过截止的未完成待办 ≥ ' + INSIGHT_OVERLOAD_MIN + ' 项',
        recommendation: '只保留最重要的 1~2 项先做，其余晚点再处理；小智不会自动改动你的待办',
        action: null
      });
    }

    // 2) 反复延期（需要至少 2 次截止时间延后记录）
    var deferred = [];
    tasks.forEach(function (t) {
      if (!t || t.done || !t.id) return;
      var h = hist && hist[t.id];
      if (h && Number(h.deferrals) >= INSIGHT_DEFER_MIN) deferred.push({ t: t, n: Number(h.deferrals) });
    });
    deferred.sort(function (a, b) { return b.n - a.n; });
    if (deferred.length) {
      var d0 = deferred[0];
      out.push({
        sig: 'task_deferred:' + d0.t.id + ':' + d0.n,
        type: 'task_deferred',
        title: '有一项待办被反复延后',
        text: '「' + String(d0.t.title || '').slice(0, 40) + '」的截止时间已被调整 ' + d0.n + ' 次，可以考虑拆成 2~3 个更小的步骤，先完成最小的一步。',
        evidence: ['统计区间：任务创建至今 · 记录：' + d0.n + ' 次截止时间改期 · 来源：你修改待办截止时间的记录 · 触发原因：同一待办改期次数 ≥ ' + INSIGHT_DEFER_MIN + ' 次'],
        source: '待办改期记录', timeRange: '任务创建至今',
        trigger: '同一待办改期次数 ≥ ' + INSIGHT_DEFER_MIN + ' 次',
        recommendation: '把这件事拆成 2~3 个更小的步骤，先完成最小的一步',
        action: null
      });
    }

    // 3) 目标无进展（创建 ≥ 3 天且没有任何完成记录）
    var plans = goalPlansRead();
    for (var pi = 0; pi < plans.length; pi++) {
      var plan = plans[pi];
      if (!plan || plan.status === 'paused') continue;
      var createdMs = Date.parse(plan.createdAt || plan.updatedAt || '');
      if (!Number.isFinite(createdMs)) continue;
      var ageDays = Math.floor((nowMs - createdMs) / 86400000);
      if (ageDays < 3) continue;
      var total = 0, done = 0;
      (plan.phases || []).forEach(function (ph) {
        (ph.steps || []).forEach(function (stp) { if (stp) { total++; if (stp.done) done++; } });
      });
      if (!total || done > 0) continue;
      var fa = plan.first_action || {};
      out.push({
        sig: 'goal_stalled:' + plan.id + ':' + ageDays,
        type: 'goal_stalled',
        title: '有个目标停了一段时间',
        text: '目标「' + String(plan.title || '').slice(0, 40) + '」已创建 ' + ageDays + ' 天，还没有勾选完成任何步骤。可以从第一个小行动' + (fa.title ? '「' + String(fa.title).slice(0, 30) + '」' : '') + '重新开始，也可以暂停或延期，都不会有惩罚。',
        evidence: ['统计区间：创建至今 ' + ageDays + ' 天 · 记录：0 / ' + total + ' 步已完成 · 来源：目标计划记录 · 触发原因：创建 ≥ 3 天且无完成记录'],
        source: '目标计划记录', timeRange: '创建至今 ' + ageDays + ' 天',
        trigger: '目标创建 ≥ 3 天且还没有完成任何步骤',
        recommendation: '从第一个小行动重新开始，也可以暂停或延期，都不会有惩罚',
        action: { id: 'restart-goal', planId: plan.id, label: '重新开始（从第一个小行动）' }
      });
      break;
    }

    // 4) 睡眠变化（仅用户主动记录且近 7 天样本 ≥ 3 天；不作医疗诊断）
    var sleepLogs = st && st.sleep && st.sleep.logs && typeof st.sleep.logs === 'object' ? st.sleep.logs : {};
    var sleepDaySet = {};
    for (var si = 0; si < 7; si++) sleepDaySet[insightDayKey(-si)] = true;
    var sleepVals = [];
    Object.keys(sleepLogs).forEach(function (k) {
      if (!sleepDaySet[k]) return;
      var h = sleepLogs[k] && Number(sleepLogs[k].hours);
      if (Number.isFinite(h) && h > 0 && h <= 24) sleepVals.push(h);
    });
    if (sleepVals.length >= INSIGHT_MIN_SLEEP_DAYS) {
      var avgSleep = Math.round((sleepVals.reduce(function (a, b) { return a + b; }, 0) / sleepVals.length) * 10) / 10;
      if (avgSleep < 6.5) {
        var target = Number(st.sleep.targetHours) || 8;
        out.push({
          sig: 'sleep_change:' + todayKey + ':' + sleepVals.length + ':' + avgSleep,
          type: 'sleep_change',
          title: '近 7 天睡眠偏少',
          text: '近 7 天你记录了 ' + sleepVals.length + ' 天睡眠，平均 ' + avgSleep + ' 小时，低于你的计划目标 ' + target + ' 小时。今晚可以考虑提前一点收尾；这只是基于你主动记录的数据，不构成医疗建议。',
          evidence: ['统计区间：近 7 天 · 记录：' + sleepVals.length + ' 天睡眠记录 · 来源：睡眠记录（你主动记录） · 触发原因：平均睡眠 < 6.5 小时且记录 ≥ ' + INSIGHT_MIN_SLEEP_DAYS + ' 天'],
          source: '睡眠记录（你主动记录）', timeRange: '近 7 天',
          trigger: '平均睡眠 < 6.5 小时且记录 ≥ ' + INSIGHT_MIN_SLEEP_DAYS + ' 天',
          recommendation: '今晚可以考虑提前一点收尾；这只是基于记录的数据，不构成医疗建议',
          action: null
        });
      }
    }

    // 5) 情绪支持（仅用户主动记录且近 7 天样本 ≥ 3 天；低落时降低非必要提醒）
    var moods = st && st.moods && typeof st.moods === 'object' ? st.moods : {};
    var moodDays7 = 0;
    var lowRecent = 0;
    for (var mi = 0; mi < 7; mi++) {
      var mk = insightDayKey(-mi);
      var mv = moods[mk];
      if (mv) moodDays7++;
      if (mi < 3 && (mv === 'low' || mv === 'sleepy')) lowRecent++;
    }
    var todayMoodLow = moods[todayKey] === 'low';
    var lowMoodActive = todayMoodLow || lowRecent >= 2;
    if (moodDays7 >= INSIGHT_MIN_MOOD_DAYS && lowRecent >= 2) {
      out.push({
        sig: 'mood_support:' + todayKey + ':' + lowRecent,
        type: 'mood_support',
        title: '最近心情有些低落或疲惫',
        text: '近 3 天你有 ' + lowRecent + ' 天记录了低落/犯困。今天小智会降低非必要提醒，只保留你需要的；如果只是累了，先休息一下也没关系。',
        evidence: ['统计区间：近 7 天（重点近 3 天） · 记录：近 7 天 ' + moodDays7 + ' 天心情记录，其中近 3 天 ' + lowRecent + ' 天低落/犯困 · 来源：心情记录（你主动记录） · 触发原因：近 3 天低落/犯困 ≥ 2 天且记录 ≥ ' + INSIGHT_MIN_MOOD_DAYS + ' 天'],
        source: '心情记录（你主动记录）', timeRange: '近 7 天（重点近 3 天）',
        trigger: '近 3 天低落/犯困 ≥ 2 天且记录 ≥ ' + INSIGHT_MIN_MOOD_DAYS + ' 天',
        recommendation: '今天降低非必要提醒，先喝水、看看远处或休息一下',
        action: null
      });
    }
    // 6) 考试倒计时与复习进度（真实考试日期 + 你主动保存的复习专注记录；记录不足时明确说明）
    try {
      var examM = examBuildModel(nowMs);
      if (examM && examM.exam && examM.exam.daysLeft <= 45) {
        var ex0 = examM.exam, rv0 = examM.reviews;
        var daysLabel = ex0.daysLeft === 0 ? '考试就是今天' : ('距「' + ex0.title + '」还有 ' + ex0.daysLeft + ' 天');
        var rvText0 = rv0.count
          ? ('已保存复习记录 ' + rv0.count + ' 次（累计 ' + rv0.minutes + ' 分钟）')
          : '复习记录不足：还没有保存的复习记录';
        var lastText0 = rv0.last
          ? ('上次复习：' + (rv0.lastDate || '未知日期') + (rv0.lastCompleted ? '（已完成）' : '（未完成，提前结束）'))
          : '上次复习：暂无记录';
        var idle0 = (rv0.count && !rv0.todayCount && rv0.idleDays != null && rv0.idleDays >= 3) ? ('已经 ' + rv0.idleDays + ' 天没有新的复习记录，') : '';
        out.push({
          sig: 'exam_countdown:' + ex0.sourceId + ':' + ex0.date + ':' + todayKey,
          type: 'exam_countdown',
          title: daysLabel,
          text: daysLabel + '（' + ex0.date + '，来自' + ex0.source + '）。' + rvText0 + '；' + lastText0 + '。' + idle0 + '可以先安排一次 25 分钟专注复习并保存记录；小智只统计你主动保存的真实记录。',
          evidence: ['统计区间：今天（' + todayKey + '）· 考试日期 ' + ex0.date + ' · 来源：' + ex0.source + ' · 触发原因：未来 45 天内有考试记录'],
          source: ex0.source + '（你主动记录）',
          timeRange: '今天（' + todayKey + '）· 考试日期 ' + ex0.date,
          trigger: '未来 45 天内有考试记录（' + ex0.source + '）',
          recommendation: rv0.count ? '安排一次 25 分钟专注复习并保存记录；可按自己的节奏调整' : '先开始一次 25 分钟专注复习；没有复习记录不代表失败',
          action: null
        });
      }
    } catch (_) {}
    // 7) 消费观察（只用结构化消费记录；按币种分开不换算；缺分类降级为未分类；样本不足不触发）
    try {
      var daySetSp = {};
      for (var sd = 0; sd < 7; sd++) {
        var dd = new Date(nowMs); dd.setHours(12, 0, 0, 0); dd.setDate(dd.getDate() - sd);
        daySetSp[occDateKey(dd)] = true;
      }
      var spFrom = (function () { var d = new Date(nowMs); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - 6); return occDateKey(d); })();
      var spTo = todayKey;
      var spRecs = expenseRecordsRead().filter(function (x) {
        if (!x || typeof x !== 'object') return false;
        var day = String(x.date || '').slice(0, 10);
        if (!daySetSp[day]) return false;
        var amt = Number(x.amount);
        return Number.isFinite(amt) && amt > 0;
      });
      if (spRecs.length >= 3) {
        var byCur = {}, uncatCount = 0, catCounts = {}, spMin = null, spMax = null;
        spRecs.forEach(function (x) {
          var amt = Math.round(Number(x.amount) * 100) / 100;
          var cur = String(x.currency || 'CNY').trim().toUpperCase() || 'CNY';
          if (!/^[A-Z]{3}$/.test(cur)) cur = '未标明币种';
          if (!byCur[cur]) byCur[cur] = { sum: 0, count: 0 };
          byCur[cur].sum = Math.round((byCur[cur].sum + amt) * 100) / 100;
          byCur[cur].count++;
          var cat = String(x.category || '').trim();
          if (!cat) uncatCount++;
          else catCounts[cat] = (catCounts[cat] || 0) + 1;
          var day2 = String(x.date || '').slice(0, 10);
          if (!spMin || day2 < spMin) spMin = day2;
          if (!spMax || day2 > spMax) spMax = day2;
        });
        var curKeys = Object.keys(byCur).sort();
        var curText = curKeys.map(function (c) { return c + ' 合计 ' + byCur[c].sum + '（' + byCur[c].count + ' 笔）'; }).join('；');
        var topCat = Object.keys(catCounts).sort(function (a, b) { return catCounts[b] - catCounts[a] || a.localeCompare(b); })[0];
        var topCatCount = topCat ? catCounts[topCat] : 0;
        var topCatText = (topCat && topCatCount >= 2) ? ('已填写分类中「' + topCat + '」出现最多（' + topCatCount + ' 笔）。') : '';
        var uncatText = uncatCount ? ('其中 ' + uncatCount + ' 笔缺少分类，已降级按「未分类」计入合计，不推断用途。') : '';
        out.push({
          sig: 'spending_observation:' + spFrom + ':' + spTo + ':' + spRecs.length + ':' + curKeys.map(function (c) { return c + byCur[c].sum + '/' + byCur[c].count; }).join(','),
          type: 'spending_observation',
          title: '近 7 天消费记录汇总（按币种分开）',
          text: '近 7 天（' + spFrom + ' ~ ' + spTo + '）你记录了 ' + spRecs.length + ' 笔结构化消费：' + curText + '。不同币种分别列示，不换算、不混算。' + uncatText + topCatText + '这只是你主动记录的花费汇总，不作消费评价或预算推断。',
          evidence: ['统计区间：近 7 天（' + spFrom + ' ~ ' + spTo + '） · 记录：' + spRecs.length + ' 笔有效结构化消费记录 · 来源：一句话记录/记一笔的消费记录 · 触发原因：近 7 天有效记录 ≥ 3 笔'],
          source: '结构化消费记录（你主动记录）', timeRange: '近 7 天（' + spFrom + ' ~ ' + spTo + '）',
          trigger: '近 7 天有效结构化消费记录 ≥ 3 笔',
          recommendation: '继续按自己的节奏记录即可；需要回看时可在回顾与报告中按币种查看明细',
          action: null
        });
      }
    } catch (_) {}
    if (lowMoodActive) {
      // 低落场景：降低非必要提醒，只保留情绪支持与温和的睡眠提示
      out = out.filter(function (it) { return it.type === 'mood_support' || it.type === 'sleep_change'; });
    }
    var order = { mood_support: 0, sleep_change: 1, exam_countdown: 2, schedule_conflict: 3, task_overload: 4, task_deferred: 5, goal_stalled: 6, spending_observation: 7 };
    out.sort(function (x, y) { return (order[x.type] || 9) - (order[y.type] || 9); });
    return { list: out.slice(0, 3), lowMoodActive: lowMoodActive };
  }

  function insightVisibleList(st, hist, nowMs) {
    var prefs = insightReadPrefs();
    var built = buildInsightCandidates(st, hist, nowMs);
    insightRuntime.lowMood = built.lowMoodActive;
    var visible = built.list.filter(function (c) {
      if (prefs.disabled[c.type]) return false;
      if (Number(prefs.snooze[c.type] || 0) > nowMs) return false;
      if (Number(prefs.suppress[c.sig] || 0) > nowMs) return false;
      var shownAt = Number(prefs.lastShown[c.sig] || 0);
      if (shownAt && nowMs - shownAt < INSIGHT_COOLDOWN_MS && !insightRuntime.sessionShown[c.sig]) return false;
      return true;
    });
    return { list: visible, prefs: prefs, lowMoodActive: built.lowMoodActive };
  }

  function insightItemHtml(it, prefs) {
    var fb = prefs.feedback && prefs.feedback[it.sig] ? prefs.feedback[it.sig] : null;
    var status = fb && fb.action === 'helpful' ? '已记录：有帮助（仅保存在本机）' : '';
    var actionHtml = '';
    if (it.action && it.action.id === 'restart-goal') {
      actionHtml = '<div class="wr-insight-action-row"><button type="button" class="glass-btn wr-insight-small-btn" data-wr-insight-action="restart-goal" data-wr-insight-plan="' + wrEsc(it.action.planId || '') + '">' + wrEsc(it.action.label || '重新开始') + '</button></div>';
    }
    return '<div class="wr-insight-item" data-wr-insight-type="' + wrEsc(it.type) + '" data-wr-insight-sig="' + wrEsc(it.sig) + '">' +
      '<div class="wr-insight-item-head"><span class="wr-insight-type-tag">' + wrEsc(INSIGHT_TYPE_LABELS[it.type] || '洞察') + '</span><span class="wr-insight-item-title">' + wrEsc(it.title) + '</span></div>' +
      '<div class="wr-insight-text">' + wrEsc(it.text) + '</div>' +
      ((it.source || it.timeRange || it.trigger || it.recommendation) ? '<div class="wr-insight-meta">' +
        (it.timeRange ? '<div class="wr-insight-meta-row">🗓️ 时间范围：' + wrEsc(it.timeRange) + '</div>' : '') +
        (it.source ? '<div class="wr-insight-meta-row">📁 数据来源：' + wrEsc(it.source) + '</div>' : '') +
        (it.trigger ? '<div class="wr-insight-meta-row">⚡ 触发原因：' + wrEsc(it.trigger) + '</div>' : '') +
        (it.recommendation ? '<div class="wr-insight-meta-row">✅ 推荐动作：' + wrEsc(it.recommendation) + '</div>' : '') +
      '</div>' : '') +
      '<div class="wr-insight-evidence">' + (it.evidence || []).map(function (e) { return '<div>📊 ' + wrEsc(e) + '</div>'; }).join('') + '</div>' +
      actionHtml +
      '<div class="wr-insight-feedback-row">' +
        '<span class="wr-insight-feedback-label">这条洞察有帮助吗？</span>' +
        '<button type="button" class="mini-chip-btn wr-insight-fb-btn" data-wr-insight-action="helpful" data-wr-insight-type="' + wrEsc(it.type) + '" data-wr-insight-sig="' + wrEsc(it.sig) + '">👍 有帮助</button>' +
        '<button type="button" class="mini-chip-btn wr-insight-fb-btn" data-wr-insight-action="irrelevant" data-wr-insight-type="' + wrEsc(it.type) + '" data-wr-insight-sig="' + wrEsc(it.sig) + '">忽略（不太相关）</button>' +
        '<button type="button" class="mini-chip-btn wr-insight-fb-btn" data-wr-insight-action="snooze" data-wr-insight-type="' + wrEsc(it.type) + '" data-wr-insight-sig="' + wrEsc(it.sig) + '">暂不提醒 24h</button>' +
        '<button type="button" class="mini-chip-btn wr-insight-fb-btn" data-wr-insight-action="disable" data-wr-insight-type="' + wrEsc(it.type) + '" data-wr-insight-sig="' + wrEsc(it.sig) + '">关闭此类</button>' +
        (status ? '<span class="wr-insight-feedback-status">' + wrEsc(status) + '</span>' : '') +
      '</div>' +
    '</div>';
  }

  function renderInsights(force) {
    try {
      var view = document.getElementById('view-today');
      var hero = view ? view.querySelector('.hero-grid') : null;
      var existing = document.getElementById('wr-insights-card');
      if (!hero) { if (existing) existing.remove(); return; }
      var nowMs = Date.now();
      var st = getStateSafe() || {};
      var dataKey = JSON.stringify({
        tasks: (st.tasks || []).map(function (t) { return t && [t.id, t.title, t.dueAt, t.done]; }),
        sleep: st.sleep && st.sleep.logs,
        moods: st.moods,
        plans: (st.goalPlans || []).map(function (p) { return p && [p.id, p.status, p.createdAt, p.targetDate]; })
      });
      var hist = insightTrackTaskDeferrals(st, nowMs);
      var res = insightVisibleList(st, hist, nowMs);
      var prefs = res.prefs;
      var now = new Date(nowMs);
      var todayKey = occDateKey(now);
      var list = res.list;
      var disabledTypes = Object.keys(prefs.disabled).filter(function (k) { return prefs.disabled[k]; });
      if (!list.length && !disabledTypes.length) { if (existing) existing.remove(); return; }
      var sig = [insightRuntime.version, list.map(function (x) { return x.sig; }).join(','), disabledTypes.join(','), res.lowMoodActive ? '1' : '0', JSON.stringify(prefs.feedback || {})].join('|');
      var goalsEl = document.getElementById('wr-goals-card');
      var qcEl = document.getElementById('wr-quick-capture');
      var adviceEl = document.getElementById('wr-daily-advice');
      var anchor = (goalsEl && goalsEl.isConnected) ? goalsEl : ((qcEl && qcEl.isConnected) ? qcEl : ((adviceEl && adviceEl.isConnected) ? adviceEl : hero));
      if (!force && existing && existing.isConnected && existing.dataset.wrInsightsSig === sig) {
        return;
      }
      var el = existing || document.createElement('section');
      el.id = 'wr-insights-card';
      el.className = 'glass-card wr-insights-card';
      el.dataset.wrInsightsSig = sig;
      el.setAttribute('aria-label', '小智洞察');
      // 首次展示时记录冷却时间（同一页面会话内保持可见，刷新/下次打开不受重复打扰）
      var prefsDirty = false;
      list.forEach(function (it) {
        if (!insightRuntime.sessionShown[it.sig]) {
          insightRuntime.sessionShown[it.sig] = true;
          prefs.lastShown[it.sig] = nowMs;
          prefsDirty = true;
        }
      });
      if (prefsDirty) insightWritePrefs(prefs);
      var restoreBtn = disabledTypes.length
        ? '<button type="button" class="glass-btn wr-insight-restore-btn" id="wr-insights-restore">恢复已关闭的洞察' + '（' + disabledTypes.length + ' 类）</button>'
        : '';
      el.innerHTML =
        '<div class="wr-insights-head">' +
          '<div class="wr-insights-title-wrap">' +
            '<span class="wr-insights-icon" aria-hidden="true">💡</span>' +
            '<div><div class="wr-insights-title">小智洞察 <span class="wr-insights-sub">基于你的真实记录 · 仅本机计算</span></div>' +
            (res.lowMoodActive ? '<div class="wr-insights-low-mood-note">已根据你近期的心情记录降低非必要提醒，只保留温和、必要的内容。</div>' : '') +
            '</div>' +
          '</div>' + restoreBtn +
        '</div>' +
        '<div class="wr-insights-list">' + list.map(function (it) { return insightItemHtml(it, prefs); }).join('') + '</div>';
      if (!list.length) {
        el.querySelector('.wr-insights-list').innerHTML = '<div class="wr-insight-empty">已关闭部分洞察类型；可点击右上角「恢复已关闭的洞察」重新开启。</div>';
      }
      if (!el.isConnected) {
        anchor.insertAdjacentElement('afterend', el);
      }
    } catch (_) {}
  }

  function insightHandleAction(action, el) {
    var nowMs = Date.now();
    var prefs = insightReadPrefs();
    var sig = el.getAttribute('data-wr-insight-sig') || '';
    var type = el.getAttribute('data-wr-insight-type') || '';
    if (action === 'helpful') {
      prefs.feedback[sig] = { action: 'helpful', at: nowMs };
      insightWritePrefs(prefs);
      insightRuntime.version++;
      renderInsights(true);
      wrToast('已记录：有帮助（仅保存在本机）');
      return;
    }
    if (action === 'irrelevant') {
      prefs.feedback[sig] = { action: 'irrelevant', at: nowMs };
      prefs.suppress[sig] = nowMs + INSIGHT_IRRELEVANT_MS;
      insightWritePrefs(prefs);
      insightRuntime.version++;
      renderInsights(true);
      wrToast('已记录：不太相关，7 天内不再重复这条洞察（仅保存在本机）');
      return;
    }
    if (action === 'snooze') {
      if (type) prefs.snooze[type] = nowMs + INSIGHT_SNOOZE_MS;
      insightWritePrefs(prefs);
      insightRuntime.version++;
      renderInsights(true);
      wrToast('已暂不提醒「' + (INSIGHT_TYPE_LABELS[type] || '此类洞察') + '」24 小时');
      return;
    }
    if (action === 'disable') {
      if (type) prefs.disabled[type] = true;
      insightWritePrefs(prefs);
      insightRuntime.version++;
      renderInsights(true);
      wrToast('已关闭「' + (INSIGHT_TYPE_LABELS[type] || '此类洞察') + '」，可点击「恢复已关闭的洞察」重新开启');
      return;
    }
    if (action === 'restart-goal') {
      var planId = el.getAttribute('data-wr-insight-plan') || '';
      if (!planId) return;
      if (!window.confirm('要从第一个小行动重新开始吗？\n\n不会扣除经验、清空记录或降低等级，只会把「第一个小行动」重新标为待完成。')) return;
      try {
        var plans = goalPlansRead().slice();
        var changed = false;
        plans.forEach(function (p) {
          if (p && p.id === planId) {
            if (!p.first_action) p.first_action = { action_id: goalNewId('a_'), title: '', reason: '', effort: '' };
            p.first_action.done = false;
            p.first_action.doneAt = null;
            p.updatedAt = new Date().toISOString();
            changed = true;
          }
        });
        if (changed) {
          goalPersistPlans(plans);
          goalCardRender(true);
          insightRuntime.version++;
          renderInsights(true);
          wrToast('已把第一个小行动重新标为待完成，从最小的一步开始就好');
        }
      } catch (_) { wrToast('操作失败，请重试'); }
    }
  }

  (function bindInsightEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var card = document.getElementById('wr-insights-card');
      if (!card || !card.contains(t)) return;
      if (t.closest('#wr-insights-restore')) {
        e.preventDefault(); e.stopPropagation();
        var prefs = insightReadPrefs();
        var had = Object.keys(prefs.disabled);
        had.forEach(function (k) { delete prefs.disabled[k]; delete prefs.snooze[k]; });
        Object.keys(prefs.suppress).forEach(function (k) { delete prefs.suppress[k]; });
        Object.keys(prefs.lastShown).forEach(function (k) { delete prefs.lastShown[k]; });
        insightWritePrefs(prefs);
        insightRuntime.sessionShown = {};
        insightRuntime.version++;
        renderInsights(true);
        wrToast('已恢复已关闭的洞察（冷却时间也已重置）');
        return;
      }
      var actBtn = t.closest('[data-wr-insight-action]');
      if (actBtn) {
        e.preventDefault(); e.stopPropagation();
        var act = actBtn.getAttribute('data-wr-insight-action');
        if (act === 'restart-goal') { insightHandleAction(act, actBtn); return; }
        if (act === 'helpful' || act === 'irrelevant' || act === 'snooze' || act === 'disable') insightHandleAction(act, actBtn);
      }
    }, true);
  })();

  /* ======================================================================
     本地周报 / 月报 / 年度回顾（纯本地统计；不编造数字；可排除类别/删除/关闭自动生成）
     ====================================================================== */
  var REPORT_PREFS_KEY = 'wisdom_report_prefs_v1';
  var REPORT_CACHE_KEY = 'wisdom_report_cache_v1';
  var REPORT_TASK_DONE_KEY = 'wisdom_task_done_history_v1';
  var REPORT_CATEGORIES = [
    { key: 'tasks', label: '待办完成' },
    { key: 'goals', label: '目标进展' },
    { key: 'sleep', label: '睡眠记录' },
    { key: 'fitness', label: '运动记录' },
    { key: 'moods', label: '心情记录' },
    { key: 'custom', label: '自定义模块' },
    { key: 'spending', label: '消费记录' },
    { key: 'focus', label: '专注记录' }
  ];
  var REPORT_MOOD_LABELS = { calm: '平静', energy: '元气', focus: '专注', sleepy: '犯困', low: '低落' };
  var reportState = { period: 'week', version: 0, notice: '' };

  function reportReadPrefs() {
    try {
      var raw = localStorage.getItem(REPORT_PREFS_KEY);
      var p = raw ? JSON.parse(raw) : {};
      if (!p || typeof p !== 'object' || Array.isArray(p)) p = {};
      if (!p.excluded || typeof p.excluded !== 'object' || Array.isArray(p.excluded)) p.excluded = {};
      if (typeof p.autoGenerate !== 'boolean') p.autoGenerate = true;
      return p;
    } catch (_) { return { excluded: {}, autoGenerate: true }; }
  }
  function reportWritePrefs(p) {
    try { localStorage.setItem(REPORT_PREFS_KEY, JSON.stringify(p || {})); } catch (_) {}
  }
  function reportReadCache() {
    try {
      var raw = localStorage.getItem(REPORT_CACHE_KEY);
      var o = raw ? JSON.parse(raw) : {};
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (_) { return {}; }
  }
  function reportWriteCache(c) {
    try {
      var keys = Object.keys(c || {});
      if (!keys.length) localStorage.removeItem(REPORT_CACHE_KEY);
      else localStorage.setItem(REPORT_CACHE_KEY, JSON.stringify(c));
    } catch (_) {}
  }
  function reportReadTaskDone() {
    try {
      var raw = localStorage.getItem(REPORT_TASK_DONE_KEY);
      var o = raw ? JSON.parse(raw) : {};
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (_) { return {}; }
  }
  function reportTrackTaskCompletion(st, nowMs) {
    var tasks = Array.isArray(st && st.tasks) ? st.tasks : [];
    var hist = reportReadTaskDone();
    var changed = false;
    tasks.forEach(function (t) {
      if (!t || !t.id) return;
      if (t.done) {
        if (!hist[t.id]) {
          hist[t.id] = { doneAt: new Date(nowMs).toISOString(), title: String(t.title || '').slice(0, 80) };
          changed = true;
        } else if (t.title && hist[t.id].title !== String(t.title).slice(0, 80)) {
          hist[t.id].title = String(t.title).slice(0, 80);
          changed = true;
        }
      } else if (hist[t.id]) {
        // 已重新取消完成的待办不计入完成记录
        delete hist[t.id];
        changed = true;
      }
    });
    if (changed) { try { localStorage.setItem(REPORT_TASK_DONE_KEY, JSON.stringify(hist)); } catch (_) {} }
    return hist;
  }
  function reportPad(n) { return n < 10 ? '0' + n : '' + n; }
  function reportDateKey(d) { return d.getFullYear() + '-' + reportPad(d.getMonth() + 1) + '-' + reportPad(d.getDate()); }
  function reportRange(period, now) {
    var y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
    if (period === 'month') {
      var mStart = reportDateKey(new Date(y, m, 1));
      var mEnd = reportDateKey(new Date(y, m + 1, 0));
      return { start: mStart, end: mEnd, label: '月报', interval: mStart + ' ~ ' + mEnd };
    }
    if (period === 'year') {
      var yStart = y + '-01-01';
      var yEnd = y + '-12-31';
      return { start: yStart, end: yEnd, label: '年度回顾', interval: yStart + ' ~ ' + yEnd };
    }
    var dow = now.getDay() === 0 ? 7 : now.getDay();
    var mon = new Date(y, m, d - (dow - 1));
    var sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
    return { start: reportDateKey(mon), end: reportDateKey(sun), label: '周报', interval: reportDateKey(mon) + ' ~ ' + reportDateKey(sun) };
  }
  function reportInRange(key, range) {
    return typeof key === 'string' && key >= range.start && key <= range.end;
  }
  function reportIsoDayKey(iso) {
    var ms = Date.parse(iso || '');
    if (!Number.isFinite(ms)) return '';
    return occDateKey(new Date(ms));
  }

  function computeReportStats(st, period, now, taskDoneHist) {
    var range = reportRange(period, now || new Date());
    var tasks = Array.isArray(st && st.tasks) ? st.tasks : [];
    var hist = taskDoneHist || reportReadTaskDone();
    var stats = [];

    // 待办完成（完成时间来自本机记录）
    var doneList = [];
    Object.keys(hist).forEach(function (id) {
      var h = hist[id];
      if (!h || !h.doneAt) return;
      // 当前待办若已被重新取消完成，则不计入
      var cur = null;
      for (var i = 0; i < tasks.length; i++) if (tasks[i] && tasks[i].id === id) { cur = tasks[i]; break; }
      if (cur && !cur.done) return;
      if (reportInRange(reportIsoDayKey(h.doneAt), range)) doneList.push({ id: id, title: String(h.title || (cur && cur.title) || '待办').slice(0, 40), doneAt: h.doneAt });
    });
    doneList.sort(function (a, b) { return String(a.doneAt).localeCompare(String(b.doneAt)); });
    stats.push({
      key: 'tasks',
      label: '完成待办',
      hasData: doneList.length > 0,
      value: doneList.length ? (doneList.length + ' 项') : '暂无记录',
      detail: doneList.length ? ('如：' + doneList.slice(0, 3).map(function (x) { return x.title; }).join('、')) : '统计区间内没有待办完成记录',
      source: '待办完成记录（完成时间按本机记录）',
      interval: range.interval,
      evidence: doneList.map(function (x) { return { date: reportIsoDayKey(x.doneAt), text: x.title, id: x.id }; })
    });

    // 目标进展（步骤 doneAt）
    var doneSteps = [];
    var plans = typeof goalPlansRead === 'function' ? goalPlansRead() : (Array.isArray(st.goalPlans) ? st.goalPlans : []);
    plans.forEach(function (p) {
      if (!p) return;
      (p.phases || []).forEach(function (ph) {
        (ph.steps || []).forEach(function (stp) {
          if (!stp) return;
          // 与 goalProgress 同一规则：已关联且待办仍存在时从待办读取完成状态
          var infoR = goalStepTaskInfo(p, stp, tasks);
          if (!infoR.done) return;
          var doneAtIso = stp.doneAt || '';
          if (infoR.linked && infoR.exists && hist && hist[infoR.taskId] && hist[infoR.taskId].doneAt) doneAtIso = hist[infoR.taskId].doneAt;
          var doneDay = reportIsoDayKey(doneAtIso || new Date().toISOString());
          if (doneDay && reportInRange(doneDay, range)) {
            doneSteps.push({ title: String(stp.title || '').slice(0, 40), phase: String((ph && ph.title) || '').slice(0, 30), date: doneDay });
          }
        });
      });
    });
    stats.push({
      key: 'goals',
      label: '目标进展',
      hasData: doneSteps.length > 0,
      value: doneSteps.length ? (doneSteps.length + ' 个步骤完成') : '暂无记录',
      detail: doneSteps.length ? ('如：' + doneSteps.slice(0, 3).map(function (x) { return (x.phase ? x.phase + ' · ' : '') + x.title; }).join('；')) : '统计区间内没有勾选完成的目标步骤',
      source: '目标计划记录（步骤勾选完成时间）',
      interval: range.interval,
      evidence: doneSteps.map(function (x) { return { date: x.date, text: (x.phase ? x.phase + ' · ' : '') + x.title }; })
    });

    // 睡眠（只统计用户主动记录）
    var sleepLogs = st && st.sleep && st.sleep.logs && typeof st.sleep.logs === 'object' ? st.sleep.logs : {};
    var sleepVals = [];
    var sleepEvidence = [];
    Object.keys(sleepLogs).forEach(function (k) {
      if (!reportInRange(k, range)) return;
      var h = sleepLogs[k] && Number(sleepLogs[k].hours);
      if (Number.isFinite(h) && h > 0 && h <= 24) { sleepVals.push(h); sleepEvidence.push({ date: k, text: '睡眠 ' + h + ' 小时' }); }
    });
    var sleepAvg = sleepVals.length ? Math.round((sleepVals.reduce(function (a, b) { return a + b; }, 0) / sleepVals.length) * 10) / 10 : 0;
    stats.push({
      key: 'sleep',
      label: '睡眠记录',
      hasData: sleepVals.length > 0,
      value: sleepVals.length ? (sleepVals.length + ' 天记录 · 平均 ' + sleepAvg + ' 小时') : '暂无记录',
      detail: sleepVals.length ? ('你的计划睡眠目标：' + (Number(st.sleep && st.sleep.targetHours) || 8) + ' 小时（仅统计，不作医疗判断）') : '统计区间内没有睡眠记录',
      source: '睡眠记录（你主动记录）',
      interval: range.interval,
      evidence: sleepEvidence
    });

    // 运动（健身 + 其他运动）
    var fitLogs = st && st.fitness && st.fitness.logs && typeof st.fitness.logs === 'object' ? st.fitness.logs : {};
    var sportLogs = st && st.sports && st.sports.logs && typeof st.sports.logs === 'object' ? st.sports.logs : {};
    var fitDays = 0, fitMins = 0, sportDays = 0, sportMins = 0;
    var fitEvidence = [];
    Object.keys(fitLogs).forEach(function (k) {
      if (!reportInRange(k, range) || !fitLogs[k]) return;
      fitDays++;
      var m = Number(fitLogs[k].minutes);
      if (Number.isFinite(m) && m > 0) fitMins += m;
      fitEvidence.push({ date: k, text: '健身' + (Number.isFinite(m) && m > 0 ? ' ' + m + ' 分钟' : '') });
    });
    Object.keys(sportLogs).forEach(function (k) {
      if (!reportInRange(k, range) || !sportLogs[k]) return;
      sportDays++;
      var m2 = Number(sportLogs[k].minutes);
      if (Number.isFinite(m2) && m2 > 0) sportMins += m2;
      fitEvidence.push({ date: k, text: '其他运动' + (Number.isFinite(m2) && m2 > 0 ? ' ' + m2 + ' 分钟' : '') });
    });
    var moveDays = fitDays + sportDays;
    var moveMins = Math.round(fitMins + sportMins);
    stats.push({
      key: 'fitness',
      label: '运动记录',
      hasData: moveDays > 0,
      value: moveDays ? (moveDays + ' 天记录' + (moveMins ? ' · 累计 ' + moveMins + ' 分钟' : '')) : '暂无记录',
      detail: moveDays ? ('健身 ' + fitDays + ' 天、其他运动 ' + sportDays + ' 天') : '统计区间内没有运动记录',
      source: '健身/运动记录（你主动记录）',
      interval: range.interval,
      evidence: fitEvidence.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); })
    });

    // 心情
    var moods = st && st.moods && typeof st.moods === 'object' ? st.moods : {};
    var moodCount = 0;
    var moodDist = {};
    var moodEvidence = [];
    Object.keys(moods).forEach(function (k) {
      if (!reportInRange(k, range) || !moods[k]) return;
      moodCount++;
      var mk = String(moods[k]);
      moodDist[mk] = (moodDist[mk] || 0) + 1;
      moodEvidence.push({ date: k, text: '心情：' + (REPORT_MOOD_LABELS[mk] || mk) });
    });
    moodEvidence.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    var moodKeys = Object.keys(moodDist).sort(function (a, b) { return moodDist[b] - moodDist[a]; });
    stats.push({
      key: 'moods',
      label: '心情记录',
      hasData: moodCount > 0,
      value: moodCount ? (moodCount + ' 天有心情记录') : '暂无记录',
      detail: moodCount ? ('分布：' + moodKeys.map(function (k) { return (REPORT_MOOD_LABELS[k] || k) + ' ' + moodDist[k] + ' 天'; }).join(' · ')) : '统计区间内没有心情记录',
      source: '心情记录（你主动记录）',
      interval: range.interval,
      evidence: moodEvidence
    });

    // 自定义模块打卡/记录
    var cms = Array.isArray(st && st.customModules) ? st.customModules : [];
    var customTotal = 0;
    var perModule = [];
    var customEvidence = [];
    var spendItems = [];
    cms.forEach(function (cm) {
      if (!cm || !cm.name) return;
      var cnt = 0;
      if (cm.checkIns && typeof cm.checkIns === 'object') {
        Object.keys(cm.checkIns).forEach(function (k) {
          if (reportInRange(k, range) && cm.checkIns[k]) { cnt++; customEvidence.push({ date: k, text: String(cm.name).slice(0, 20) + ' · 打卡' }); }
        });
      }
      if (cm.records && typeof cm.records === 'object') {
        Object.keys(cm.records).forEach(function (k) {
          if (!reportInRange(k, range)) return;
          cnt++;
          var rec = cm.records[k];
          var txt = rec && typeof rec === 'object' ? String(rec.text || rec.note || '').trim().slice(0, 30) : String(rec || '').trim().slice(0, 30);
          customEvidence.push({ date: k, text: String(cm.name).slice(0, 20) + (txt ? ' · ' + txt : ' · 记录'), moduleId: cm.id });
          var cost = rec && typeof rec === 'object' ? Number(rec.cost) : NaN;
          if (Number.isFinite(cost) && cost > 0) {
            spendItems.push({ date: k, module: String(cm.name).slice(0, 20), moduleId: cm.id, cost: cost, text: txt });
          }
        });
      }
      if (cnt > 0) { customTotal += cnt; perModule.push({ name: String(cm.name).slice(0, 20), count: cnt }); }
    });
    customEvidence.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    perModule.sort(function (a, b) { return b.count - a.count; });
    stats.push({
      key: 'custom',
      label: '自定义模块',
      hasData: customTotal > 0,
      value: customTotal ? (customTotal + ' 次打卡/记录') : '暂无记录',
      detail: customTotal ? ('如：' + perModule.slice(0, 3).map(function (x) { return x.name + ' ' + x.count + ' 次'; }).join('、')) : '统计区间内没有自定义模块打卡或记录',
      source: '自定义模块打卡与记录（你主动记录）',
      interval: range.interval,
      evidence: customEvidence
    });

    // 消费（自定义模块金额字段 + 一句话记录保存的结构化消费；按币种分开，不混算不换算）
    try {
      expenseRecordsRead().forEach(function (x) {
        if (!x || !reportInRange(x.date, range)) return;
        var amt = Number(x.amount);
        if (!Number.isFinite(amt) || amt <= 0) return;
        spendItems.push({ date: x.date, module: String(x.title || x.category || '消费').slice(0, 20), cost: amt, currency: String(x.currency || 'CNY').toUpperCase(), text: String(x.category || '').slice(0, 20), moduleId: x.id });
      });
    } catch (_) {}
    spendItems.forEach(function (x) { if (!x.currency) x.currency = 'CNY'; });
    spendItems.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    var cnyItems = spendItems.filter(function (x) { return x.currency === 'CNY'; });
    var otherItems = spendItems.filter(function (x) { return x.currency !== 'CNY'; });
    var spendTotal = Math.round(cnyItems.reduce(function (a, b) { return a + b.cost; }, 0) * 100) / 100;
    var spendByModule = {};
    cnyItems.forEach(function (x) { spendByModule[x.module] = (spendByModule[x.module] || 0) + x.cost; });
    var spendNames = Object.keys(spendByModule).sort(function (a, b) { return spendByModule[b] - spendByModule[a]; });
    var otherByCur = {};
    otherItems.forEach(function (x) { otherByCur[x.currency] = Math.round(((otherByCur[x.currency] || 0) + x.cost) * 100) / 100; });
    var otherCurNames = Object.keys(otherByCur);
    var otherText = otherCurNames.length ? ('其他币种（不换算）：' + otherCurNames.map(function (c) { return c + ' ' + otherByCur[c]; }).join('、')) : '';
    var spendValue = cnyItems.length ? ('¥' + spendTotal + ' · ' + cnyItems.length + ' 笔') : (otherCurNames.length ? ('其他币种 ' + otherItems.length + ' 笔（不换算）') : '暂无记录');
    var spendDetailParts = [];
    if (cnyItems.length) spendDetailParts.push('人民币按来源：' + spendNames.slice(0, 3).map(function (n) { return n + ' ¥' + Math.round(spendByModule[n] * 100) / 100; }).join('、'));
    if (otherText) spendDetailParts.push(otherText);
    if (!spendItems.length) spendDetailParts.push('统计区间内没有填写金额的结构化消费记录（资料不足时不作推断）');
    if (spendItems.some(function (x) { return !x.currency; })) spendDetailParts.push('未标注币种按人民币处理');
    stats.push({
      key: 'spending',
      label: '消费记录',
      hasData: spendItems.length > 0,
      value: spendValue,
      detail: spendDetailParts.join('；'),
      source: '一句话消费记录与自定义模块金额字段（你主动记录；人民币汇总，其他币种仅列示不换算）',
      interval: range.interval,
      evidence: spendItems.map(function (x) { return { date: x.date, text: x.module + ' ' + (x.currency || 'CNY') + ' ' + x.cost + (x.text ? ' · ' + x.text : ''), moduleId: x.moduleId }; })
    });

    // 专注空间记录（仅用户主动保存）
    var focusRecs = [];
    try {
      var focusSeen = {};
      focusRecordsRead().forEach(function (r) {
        if (!r || typeof r !== 'object' || !reportInRange(r.date, range) || !(Number(r.actualMinutes) > 0)) return;
        // 每次会话只计一次（按记录 ID 去重）
        if (r.id) { if (focusSeen[r.id]) return; focusSeen[r.id] = true; }
        focusRecs.push(r);
      });
    } catch (_) {}
    focusRecs.sort(function (a, b) { return String(a.startAt || '').localeCompare(String(b.startAt || '')); });
    var focusTotalMin = Math.round(focusRecs.reduce(function (a, b) { return a + Number(b.actualMinutes || 0); }, 0) * 10) / 10;
    var focusCompleted = focusRecs.filter(function (r) { return r.completed === true; }).length;
    var focusEarly = focusRecs.length - focusCompleted;
    stats.push({
      key: 'focus',
      label: '专注记录',
      hasData: focusRecs.length > 0,
      value: focusRecs.length ? (focusRecs.length + ' 次 · 累计 ' + focusTotalMin + ' 分钟') : '暂无记录',
      detail: focusRecs.length ? ('已完成 ' + focusCompleted + ' 次 · 提前结束 ' + focusEarly + ' 次（仅统计你主动保存的专注记录）') : '统计区间内没有保存的专注记录',
      source: '专注空间记录（你主动保存）',
      interval: range.interval,
      evidence: focusRecs.map(function (r) {
        function hm(iso) { var d = new Date(iso); if (isNaN(d.getTime())) return ''; return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
        return { date: r.date, text: '专注 ' + r.actualMinutes + ' 分钟' + (r.completed ? '（已完成）' : '（提前结束）') + (r.label ? ' · ' + String(r.label).slice(0, 30) : '') + ' · ' + (r.goalTitle ? '目标：' + String(r.goalTitle).slice(0, 24) : '未关联目标') };
      })
    });

    return { period: period, range: range, stats: stats };
  }

  function reportMaybeAutoGenerate(st, nowMs) {
    var prefs = reportReadPrefs();
    if (!prefs.autoGenerate) return;
    var now = new Date(nowMs || Date.now());
    var range = reportRange('week', now);
    var cache = reportReadCache();
    if (cache.week && cache.week.startKey === range.start) return;
    if (prefs.deletedWeek === range.start) return;
    var hist = reportTrackTaskCompletion(st, nowMs || Date.now());
    var computed = computeReportStats(st, 'week', now, hist);
    cache.week = {
      period: 'week',
      startKey: range.start,
      endKey: range.end,
      generatedAt: new Date(nowMs || Date.now()).toISOString(),
      stats: computed.stats.map(function (s) { return { key: s.key, label: s.label, value: s.value, hasData: s.hasData }; })
    };
    reportWriteCache(cache);
  }

  function reportCardRender(force) {
    try {
      var view = document.getElementById('view-today');
      var hero = view ? view.querySelector('.hero-grid') : null;
      var existing = document.getElementById('wr-report-card');
      if (!hero) { if (existing) existing.remove(); return; }
      var st = getStateSafe() || {};
      var nowMs = Date.now();
      var prefs = reportReadPrefs();
      var hist = reportTrackTaskCompletion(st, nowMs);
      reportMaybeAutoGenerate(st, nowMs);
      var cache = reportReadCache();
      var range = reportRange('week', new Date(nowMs));
      var week = computeReportStats(st, 'week', new Date(nowMs), hist);
      var active = week.stats.filter(function (s) { return !prefs.excluded[s.key]; });
      var parts = active.filter(function (s) { return s.hasData; }).slice(0, 2).map(function (s) { return s.label + '：' + s.value; });
      var sub = active.length && parts.length ? ('本周 ' + parts.join(' · ')) : '统计区间内暂无足够记录（不会编造数字）';
      if (cache.week && cache.week.startKey === range.start) sub += ' · 本周周报已生成本机缓存';
      var sig = [reportState.version, sub, prefs.autoGenerate ? '1' : '0'].join('|');
      var insEl = document.getElementById('wr-insights-card');
      var goalsEl = document.getElementById('wr-goals-card');
      var qcEl = document.getElementById('wr-quick-capture');
      var adviceEl = document.getElementById('wr-daily-advice');
      var anchor = (insEl && insEl.isConnected) ? insEl : ((goalsEl && goalsEl.isConnected) ? goalsEl : ((qcEl && qcEl.isConnected) ? qcEl : ((adviceEl && adviceEl.isConnected) ? adviceEl : hero)));
      if (!force && existing && existing.isConnected && existing.dataset.wrReportSig === sig) {
        return;
      }
      var el = existing || document.createElement('section');
      el.id = 'wr-report-card';
      el.className = 'glass-card wr-report-card';
      el.dataset.wrReportSig = sig;
      el.setAttribute('aria-label', '回顾与报告');
      el.innerHTML =
        '<div class="wr-report-card-head">' +
          '<div class="wr-report-card-title-wrap">' +
            '<span class="wr-report-icon" aria-hidden="true">📊</span>' +
            '<div><div class="wr-report-card-title">回顾与报告</div><div class="wr-report-card-sub">' + wrEsc(sub) + '</div></div>' +
          '</div>' +
          '<button type="button" class="glass-btn wr-report-open-btn" id="wr-report-open-btn">查看周报 / 月报</button>' +
        '</div>';
      if (!el.isConnected) {
        anchor.insertAdjacentElement('afterend', el);
      }
    } catch (_) {}
  }

  function reportEvidenceHtml(s) {
    var ev = Array.isArray(s.evidence) ? s.evidence : [];
    if (!ev.length) return '';
    var items = ev.slice(0, 30).map(function (e) {
      return '<li><span class="wr-report-ev-date">' + wrEsc(e.date || '') + '</span><span class="wr-report-ev-text">' + wrEsc(e.text || '') + '</span></li>';
    }).join('');
    if (ev.length > 30) items += '<li class="wr-report-ev-more">… 还有 ' + (ev.length - 30) + ' 条来源记录</li>';
    return '<details class="wr-report-evidence"><summary>查看来源记录（' + ev.length + '）</summary>' +
      '<ul class="wr-report-ev-list">' + items + '</ul>' +
      '<button type="button" class="wb-link-btn" data-wr-report-jump="' + wrEsc(s.key) + '">去查看来源</button></details>';
  }
  function reportStatHtml(s, excluded) {
    if (excluded[s.key]) return '';
    return '<div class="wr-report-stat' + (s.hasData ? '' : ' wr-report-stat-empty') + '" data-wr-report-stat="' + wrEsc(s.key) + '">' +
      '<div class="wr-report-stat-head"><span class="wr-report-stat-label">' + wrEsc(s.label) + '</span><span class="wr-report-stat-value">' + wrEsc(s.value) + '</span></div>' +
      '<div class="wr-report-stat-detail">' + wrEsc(s.detail) + '</div>' +
      '<div class="wr-report-stat-source">来源：' + wrEsc(s.source) + ' · 统计区间：' + wrEsc(s.interval) + '</div>' +
      reportEvidenceHtml(s) +
    '</div>';
  }

  function renderReportModal() {
    var mask = document.getElementById('wr-report-mask');
    if (!mask) return;
    var content = mask.querySelector('#wr-report-content');
    if (!content) return;
    var st = getStateSafe() || {};
    var nowMs = Date.now();
    var prefs = reportReadPrefs();
    var hist = reportTrackTaskCompletion(st, nowMs);
    var computed = computeReportStats(st, reportState.period, new Date(nowMs), hist);
    var tabs = [['week', '周报'], ['month', '月报'], ['year', '年度回顾']].map(function (t) {
      return '<button type="button" class="glass-btn wr-report-tab' + (reportState.period === t[0] ? ' active' : '') + '" data-wr-report-period="' + t[0] + '" aria-pressed="' + (reportState.period === t[0] ? 'true' : 'false') + '">' + t[1] + '</button>';
    }).join('');
    var excludedKeys = REPORT_CATEGORIES.filter(function (c) { return prefs.excluded[c.key]; }).map(function (c) { return c.label; });
    var statsHtml = computed.stats.map(function (s) { return reportStatHtml(s, prefs.excluded); }).join('');
    if (excludedKeys.length) statsHtml += '<div class="wr-report-excluded-note">已排除类别：' + wrEsc(excludedKeys.join('、')) + '（不会出现在报告与导出内容中）</div>';
    var toggles = REPORT_CATEGORIES.map(function (c) {
      var on = !prefs.excluded[c.key];
      return '<label class="wr-report-cat-toggle"><input type="checkbox" data-wr-report-cat="' + c.key + '"' + (on ? ' checked' : '') + '> ' + wrEsc(c.label) + '</label>';
    }).join('');
    content.innerHTML =
      '<div class="wr-report-tabs" role="group" aria-label="报告周期">' + tabs + '</div>' +
      '<div class="wr-report-interval">统计区间：' + wrEsc(computed.range.interval) + ' · 数据来源：仅你的本机记录</div>' +
      '<div class="wr-report-stats">' + (statsHtml || '<div class="wr-memory-empty">所有类别都已排除，因此没有可显示的统计。</div>') + '</div>' +
      '<div class="wr-report-controls">' +
        '<div class="wr-report-section-title">包含的类别（可排除）</div>' +
        '<div class="wr-report-cat-row">' + toggles + '</div>' +
        '<label class="wr-report-auto-toggle"><input type="checkbox" id="wr-report-auto"' + (prefs.autoGenerate ? ' checked' : '') + '> 每周一自动生成本周周报并仅保存在本机（不上传、不主动推送）</label>' +
      '</div>' +
      '<div class="wr-report-note">所有数字都来自你的真实记录；没有记录的类别显示「暂无记录」，小智不会编造数字、原因或心理结论。</div>' +
      (reportState.notice ? '<div class="wr-qc-notice" role="status">' + wrEsc(reportState.notice) + '</div>' : '') +
      '<div class="wr-report-actions">' +
        '<button type="button" class="glass-btn accent" id="wr-report-export">导出长图</button>' +
        '<button type="button" class="glass-btn wr-report-danger-btn" id="wr-report-delete">删除本地保存的报告</button>' +
        '<button type="button" class="glass-btn" id="wr-report-close-btn">关闭</button>' +
      '</div>';
  }

  /* task-009：弹层关闭后把焦点还给触发入口，并通知应用刷新「今天 / 回顾」状态 */
  function wrOverlayTrigger(trigger, fallbackSel) {
    try {
      if (trigger && trigger.isConnected && trigger.focus) return trigger;
      var ae = document.activeElement;
      if (ae && ae !== document.body && ae.isConnected && ae.focus && !(ae.closest && ae.closest('.wr-auth-mask, #modal-backdrop'))) return ae;
      var f = fallbackSel ? document.querySelector(fallbackSel) : null;
      if (f && f.focus) return f;
    } catch (_) {}
    return null;
  }
  function wrRestoreFocus(el, fallbackSel) {
    try {
      if (el && el.isConnected && typeof el.focus === 'function') { el.focus({ preventScroll: true }); return true; }
      // 弹层内操作触发了页面重绘（如完成复盘后回顾页刷新）：按稳定入口重新定位可见的触发按钮
      if (fallbackSel) {
        var f = document.querySelector(fallbackSel);
        if (f && f.isConnected && f.offsetParent !== null && typeof f.focus === 'function') { f.focus({ preventScroll: true }); return true; }
      }
    } catch (_) {}
    return false;
  }
  function wrNotifyAppRefresh() {
    try { if (typeof window.__wrAppRefresh === 'function') window.__wrAppRefresh(); } catch (_) {}
  }

  function openReportModal(trigger) {
    var old = document.getElementById('wr-report-mask');
    if (old) old.remove();
    var openerFocus = wrOverlayTrigger(trigger, '#wr-review-report-btn, #wr-report-open-btn');
    reportState.notice = '';
    var mask = document.createElement('div');
    mask.id = 'wr-report-mask';
    mask.className = 'wr-auth-mask';
    mask.innerHTML =
      '<div class="wr-auth-card glass-card wr-report-modal" role="dialog" aria-modal="true" aria-label="个人回顾与报告">' +
        '<div class="wr-auth-head"><div><div class="wr-auth-title">📊 个人回顾</div><div class="wr-auth-sub">本地生成，只基于你的真实记录；上传与分享由你决定</div></div><button type="button" class="wr-auth-close" id="wr-report-x" aria-label="关闭">×</button></div>' +
        '<div class="wr-report-content" id="wr-report-content"></div>' +
      '</div>';
    document.body.appendChild(mask);
    // task-009：打开报告即按当前记录生成/更新本周周报缓存（仅本机）
    try { reportMaybeAutoGenerate(getStateSafe() || {}, Date.now()); } catch (_) {}
    function close() {
      if (mask.parentNode) mask.remove();
      reportCardRender(true);
      wrRestoreFocus(openerFocus, '#wr-review-report-btn, #wr-report-open-btn');
      wrNotifyAppRefresh();
    }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.querySelector('#wr-report-x').addEventListener('click', close);
    renderReportModal();
  }

  /* ---------------- 报告来源跳转与本地长图导出 ---------------- */
  var reportExportState = { hideName: true, hideAmounts: true, hideDates: true, excluded: {}, current: null };
  function reportJumpToSource(key) {
    var st = getStateSafe() || {};
    var mask = document.getElementById('wr-report-mask');
    if (mask) mask.remove();
    reportCardRender(true);
    setTimeout(function () {
      try {
        if (key === 'goals') { openGoalsModal(); return; }
        if (key === 'focus') { openFocusModal(); return; }
        if (key === 'spending') { reportShowSpendingSource(); return; }
        if (key === 'tasks' || key === 'sleep' || key === 'fitness') {
          var attr = key === 'tasks' ? 'tasks' : (key === 'sleep' ? 'sleep' : 'fitness');
          var b = document.createElement('button');
          b.type = 'button'; b.setAttribute('data-open-modal', attr);
          b.style.position = 'fixed'; b.style.left = '-9999px'; b.setAttribute('aria-hidden', 'true'); b.tabIndex = -1;
          document.body.appendChild(b); b.click(); b.remove();
          return;
        }
        if (key === 'moods') {
          var dock = document.querySelector('.dock-item[data-tab="today"]');
          if (dock) dock.click();
          setTimeout(function () {
            try { var ms = document.querySelector('#view-today .mood-strip'); if (ms && ms.scrollIntoView) ms.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
          }, 120);
          return;
        }
        // custom / spending：跳到对应的自定义模块
        var cms = Array.isArray(st.customModules) ? st.customModules : [];
        if (cms.length) {
          var b2 = document.createElement('button');
          b2.type = 'button'; b2.setAttribute('data-open-modal', 'custom:' + cms[0].id);
          b2.style.position = 'fixed'; b2.style.left = '-9999px'; b2.setAttribute('aria-hidden', 'true'); b2.tabIndex = -1;
          document.body.appendChild(b2); b2.click(); b2.remove();
        }
      } catch (_) {}
    }, 60);
  }
  function reportShowSpendingSource() {
    var old = document.getElementById('wr-report-source-mask');
    if (old) old.remove();
    var list = [];
    try { list = expenseRecordsRead().slice().sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); }); } catch (_) {}
    var mask = document.createElement('div');
    mask.id = 'wr-report-source-mask';
    mask.className = 'wr-auth-mask';
    var rows = list.length ? list.map(function (x) {
      var amt = Number(x.amount);
      return '<li class="wr-report-source-item"><span class="wr-report-source-date">' + wrEsc(String(x.date || '').slice(0, 10)) + '</span>' +
        '<span class="wr-report-source-title">' + wrEsc(String(x.title || x.category || '消费').slice(0, 40)) + '</span>' +
        '<span class="wr-report-source-meta">' + wrEsc((String(x.category || '').trim() || '未分类')) + ' · ' + wrEsc(String(x.currency || 'CNY').toUpperCase() || 'CNY') + ' ' + (Number.isFinite(amt) ? amt : 0) + '</span></li>';
    }).join('') : '<li class="wr-report-source-empty">还没有结构化消费记录。可以在「一句话记录」或「记一笔」中记录。</li>';
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-report-source-modal" role="dialog" aria-modal="true" aria-label="消费来源记录">' +
      '<div class="wr-auth-head"><div><div class="wr-auth-title">🧾 消费来源记录</div><div class="wr-auth-sub">以下是你主动保存的结构化消费记录；不同币种分别显示，不换算</div></div><button type="button" class="wr-auth-close" id="wr-report-source-x" aria-label="关闭">×</button></div>' +
      '<ul class="wr-report-source-list">' + rows + '</ul>' +
      '<div class="wr-report-actions"><button type="button" class="glass-btn accent" id="wr-report-source-ok">关闭</button></div>' +
    '</div>';
    document.body.appendChild(mask);
    function close() { if (mask.parentNode) mask.remove(); }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.querySelector('#wr-report-source-x').addEventListener('click', close);
    mask.querySelector('#wr-report-source-ok').addEventListener('click', close);
  }
  function reportBuildExportData(opts) {
    var st = getStateSafe() || {};
    var nowMs = Date.now();
    var prefs = reportReadPrefs();
    var hist = reportTrackTaskCompletion(st, nowMs);
    var computed = computeReportStats(st, reportState.period, new Date(nowMs), hist);
    var profileName = '';
    try { var p = JSON.parse(localStorage.getItem('wisdom_profile_v1') || '{}') || {}; profileName = String(p.name || '').trim().slice(0, 20); } catch (_) {}
    var displayName = opts.hideName ? '我' : (profileName || '我');
    var blocks = [];
    computed.stats.forEach(function (s) {
      if (prefs.excluded[s.key]) return;
      if (opts.excluded && opts.excluded[s.key]) return;
      var value = String(s.value || '');
      var detail = String(s.detail || '');
      var ev = (Array.isArray(s.evidence) ? s.evidence : []).map(function (e) { return { date: String(e.date || ''), text: String(e.text || '') }; });
      if (opts.hideAmounts) {
        value = value.replace(/¥[\d.,]+/g, '¥已隐藏');
        detail = detail.replace(/¥[\d.,]+/g, '¥已隐藏');
        ev = ev.map(function (e) { return { date: e.date, text: e.text.replace(/¥[\d.,]+/g, '¥已隐藏') }; });
      }
      var intervalText = String(s.interval || '');
      if (opts.hideDates) {
        intervalText = '统计区间已隐藏';
        ev = ev.map(function (e) { return { date: '', text: e.text }; });
      }
      blocks.push({ key: s.key, label: s.label, value: value, detail: detail, source: s.source, interval: intervalText, evidence: ev, hasData: !!s.hasData });
    });
    return {
      title: computed.range.label + ' · 个人回顾',
      name: displayName,
      rangeText: opts.hideDates ? '统计区间已隐藏' : computed.range.interval,
      dateLabel: opts.hideDates ? '' : occDateKey(new Date(nowMs)),
      generatedAt: opts.hideDates ? '' : new Date(nowMs).toISOString(),
      blocks: blocks,
      footer: '仅来自本机的真实记录 · 由我主动导出 · 不含任何未在预览中显示的内容'
    };
  }
  function reportCanvasRoundRect(ctx, x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }
  function reportWrapLines(ctx, text, maxWidth) {
    var out = [];
    String(text == null ? '' : text).split(/\n/).forEach(function (para) {
      if (!para) { out.push(''); return; }
      var line = '';
      for (var i = 0; i < para.length; i++) {
        var test = line + para[i];
        if (ctx.measureText(test).width > maxWidth && line) {
          out.push(line);
          line = para[i];
        } else {
          line = test;
        }
      }
      if (line) out.push(line);
    });
    return out.length ? out : [''];
  }
  function reportDrawExportCanvas(data) {
    var W = 750, PAD = 40, DPR = 2;
    var contentW = W - PAD * 2;
    var measure = document.createElement('canvas').getContext('2d');
    var accent = '#0e7490';
    try { var cv = getComputedStyle(document.body).getPropertyValue('--accent').trim(); if (cv) accent = cv; } catch (_) {}
    function setFont(ctx, size, weight) { ctx.font = (weight || 500) + ' ' + size + 'px "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "Segoe UI", sans-serif'; }
    var layouts = [];
    data.blocks.forEach(function (b) {
      setFont(measure, 25, 750);
      var valueLines = reportWrapLines(measure, b.value, contentW - 40);
      setFont(measure, 15, 450);
      var detailLines = reportWrapLines(measure, b.detail, contentW - 40);
      setFont(measure, 12.5, 500);
      var sourceLines = reportWrapLines(measure, '来源：' + b.source + ' · ' + b.interval, contentW - 40);
      var evLines = [];
      setFont(measure, 12.5, 400);
      (b.evidence || []).slice(0, 12).forEach(function (e) {
        var txt = (e.date ? e.date + ' · ' : '') + e.text;
        reportWrapLines(measure, txt, contentW - 64).forEach(function (l) { evLines.push(l); });
      });
      if ((b.evidence || []).length > 12) evLines.push('… 还有 ' + (b.evidence.length - 12) + ' 条来源记录');
      var h = 20 + valueLines.length * 33 + 6 + detailLines.length * 23 + 6 + sourceLines.length * 19 + (evLines.length ? 10 + evLines.length * 20 + 8 : 0) + 20;
      layouts.push({ b: b, valueLines: valueLines, detailLines: detailLines, sourceLines: sourceLines, evLines: evLines, h: h });
    });
    var headerH = 132;
    var bodyH = layouts.reduce(function (a, x) { return a + x.h + 14; }, 0);
    if (!layouts.length) bodyH = 86;
    var footerH = 56;
    var totalH = Math.ceil(headerH + 20 + bodyH + footerH + PAD);
    var canvas = document.createElement('canvas');
    canvas.width = W * DPR;
    canvas.height = totalH * DPR;
    var ctx = canvas.getContext('2d');
    ctx.scale(DPR, DPR);
    var bg = ctx.createLinearGradient(0, 0, W, totalH);
    bg.addColorStop(0, '#f4f7fb');
    bg.addColorStop(0.55, '#f1f7fa');
    bg.addColorStop(1, '#eef5f7');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, totalH);
    // header card
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    reportCanvasRoundRect(ctx, PAD, 30, contentW, 88, 20); ctx.fill();
    ctx.strokeStyle = 'rgba(20,30,50,0.09)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = accent;
    reportCanvasRoundRect(ctx, PAD, 30, 6, 88, 3); ctx.fill();
    setFont(ctx, 28, 800); ctx.fillStyle = '#16202e';
    ctx.fillText(reportWrapLines(ctx, data.title, contentW - 190)[0], PAD + 24, 72);
    setFont(ctx, 13.5, 500); ctx.fillStyle = '#51607a';
    var sub = ((data.dateLabel ? data.dateLabel + ' · ' : '') + data.rangeText);
    ctx.fillText(reportWrapLines(ctx, sub, contentW - 190)[0], PAD + 24, 100);
    ctx.textAlign = 'right';
    setFont(ctx, 13.5, 650); ctx.fillStyle = '#334155';
    ctx.fillText(reportWrapLines(ctx, '记录人：' + data.name, 140)[0], W - PAD - 14, 44);
    setFont(ctx, 11, 500); ctx.fillStyle = '#64748b';
    ctx.fillText('本地生成 · 非上传', W - PAD - 14, 64);
    ctx.textAlign = 'left';
    // blocks
    var y = headerH + 22;
    if (!layouts.length) {
      ctx.fillStyle = 'rgba(255,255,255,0.86)';
      reportCanvasRoundRect(ctx, PAD, y, contentW, 72, 16); ctx.fill();
      ctx.strokeStyle = 'rgba(20,30,50,0.09)'; ctx.stroke();
      setFont(ctx, 15, 500); ctx.fillStyle = '#64748b';
      ctx.fillText('没有包含任何板块：所有类别都已排除或隐藏。', PAD + 20, y + 42);
      y += 72 + 14;
    }
    layouts.forEach(function (L) {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      reportCanvasRoundRect(ctx, PAD, y, contentW, L.h, 18); ctx.fill();
      ctx.strokeStyle = 'rgba(20,30,50,0.09)'; ctx.stroke();
      var x = PAD + 20;
      var yy = y + 26;
      setFont(ctx, 13.5, 750); ctx.fillStyle = accent;
      ctx.fillText(L.b.label, x, yy);
      yy += 12;
      setFont(ctx, 25, 750); ctx.fillStyle = '#16202e';
      L.valueLines.forEach(function (l) { ctx.fillText(l, x, yy + 17); yy += 33; });
      yy += 4;
      setFont(ctx, 15, 450); ctx.fillStyle = '#334155';
      L.detailLines.forEach(function (l) { ctx.fillText(l, x, yy + 12); yy += 23; });
      yy += 4;
      setFont(ctx, 12.5, 500); ctx.fillStyle = '#64748b';
      L.sourceLines.forEach(function (l) { ctx.fillText(l, x, yy + 10); yy += 19; });
      if (L.evLines.length) {
        yy += 6;
        ctx.strokeStyle = 'rgba(20,30,50,0.08)';
        ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(PAD + contentW - 20, yy); ctx.stroke();
        yy += 16;
        setFont(ctx, 12.5, 400); ctx.fillStyle = '#475569';
        L.evLines.forEach(function (l) { ctx.fillText(l, x, yy + 9); yy += 20; });
      }
      y += L.h + 14;
    });
    // footer
    setFont(ctx, 12, 500); ctx.fillStyle = '#64748b';
    ctx.fillText(reportWrapLines(ctx, data.footer, contentW - 170)[0], PAD, totalH - 28);
    ctx.textAlign = 'right';
    setFont(ctx, 11.5, 500); ctx.fillStyle = '#94a3b8';
    ctx.fillText('个人智慧平台', W - PAD, totalH - 28);
    ctx.textAlign = 'left';
    return {
      dataUrl: canvas.toDataURL('image/png'),
      width: W * DPR, height: totalH * DPR,
      logicalWidth: W, logicalHeight: totalH,
      contentBottom: y, padding: PAD,
      lineCount: layouts.reduce(function (a, x) { return a + x.valueLines.length + x.detailLines.length + x.sourceLines.length + x.evLines.length; }, 0)
    };
  }
  function reportExportOptionsHtml() {
    var prefs = reportReadPrefs();
    var cats = REPORT_CATEGORIES.filter(function (c) { return !prefs.excluded[c.key]; }).map(function (c) {
      var on = !reportExportState.excluded[c.key];
      return '<label class="wr-report-cat-toggle"><input type="checkbox" data-wr-report-exp-cat="' + c.key + '"' + (on ? ' checked' : '') + '> ' + wrEsc(c.label) + '</label>';
    }).join('');
    return '<div class="wr-report-export-options">' +
      '<div class="wr-report-section-title">导出板块（可取消勾选）</div>' +
      '<div class="wr-report-cat-row">' + (cats || '<span class="wr-group-empty">所有类别都已在报告中排除。</span>') + '</div>' +
      '<div class="wr-report-section-title">分享前隐藏敏感项（默认全部隐藏）</div>' +
      '<div class="wr-report-cat-row">' +
        '<label class="wr-report-cat-toggle"><input type="checkbox" id="wr-report-exp-name"' + (reportExportState.hideName ? ' checked' : '') + '> 隐藏姓名（显示为「我」）</label>' +
        '<label class="wr-report-cat-toggle"><input type="checkbox" id="wr-report-exp-amounts"' + (reportExportState.hideAmounts ? ' checked' : '') + '> 隐藏金额</label>' +
        '<label class="wr-report-cat-toggle"><input type="checkbox" id="wr-report-exp-dates"' + (reportExportState.hideDates ? ' checked' : '') + '> 隐藏具体日期与区间</label>' +
      '</div>' +
      '<div class="wr-report-note">预览与最终下载使用同一份裁剪后的数据；预览中隐藏或取消的内容不会写入导出的 PNG。图片仅在本机生成并下载，不会上传。</div>' +
    '</div>';
  }
  function renderReportExportPreview() {
    var img = document.getElementById('wr-report-preview-img');
    var metaEl = document.getElementById('wr-report-export-meta');
    var data = reportBuildExportData(reportExportState);
    var res = reportDrawExportCanvas(data);
    reportExportState.current = { data: data, dataUrl: res.dataUrl, width: res.width, height: res.height, logicalWidth: res.logicalWidth, logicalHeight: res.logicalHeight, contentBottom: res.contentBottom, padding: res.padding, lineCount: res.lineCount };
    try { window.__wrReportExportCurrent = reportExportState.current; } catch (_) {}
    if (img) img.src = res.dataUrl;
    if (metaEl) metaEl.textContent = '预览尺寸：' + res.logicalWidth + ' × ' + res.logicalHeight + ' · 包含 ' + data.blocks.length + ' 个板块 · 仅本机生成';
  }
  function openReportExportModal() {
    var old = document.getElementById('wr-report-export-mask');
    if (old) old.remove();
    reportExportState.hideName = true;
    reportExportState.hideAmounts = true;
    reportExportState.hideDates = true;
    reportExportState.excluded = {};
    reportExportState.current = null;
    var mask = document.createElement('div');
    mask.id = 'wr-report-export-mask';
    mask.className = 'wr-auth-mask';
    mask.innerHTML =
      '<div class="wr-auth-card glass-card wr-report-export-modal" role="dialog" aria-modal="true" aria-label="导出报告长图">' +
        '<div class="wr-auth-head"><div><div class="wr-auth-title">🖼️ 导出报告长图</div><div class="wr-auth-sub">本地生成；分享前可预览并选择隐藏内容</div></div><button type="button" class="wr-auth-close" id="wr-report-export-x" aria-label="关闭">×</button></div>' +
        '<div class="wr-report-export-body">' +
          '<div class="wr-report-preview-wrap"><img id="wr-report-preview-img" class="wr-report-preview-img" alt="报告长图预览"></div>' +
          '<div class="wr-report-export-meta" id="wr-report-export-meta" role="status"></div>' +
          '<div id="wr-report-export-options-wrap">' + reportExportOptionsHtml() + '</div>' +
          '<div class="wr-report-actions">' +
            '<button type="button" class="glass-btn accent" id="wr-report-export-download">下载长图 PNG</button>' +
            '<button type="button" class="glass-btn" id="wr-report-export-cancel">取消</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);
    function close() { if (mask.parentNode) mask.remove(); }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.querySelector('#wr-report-export-x').addEventListener('click', close);
    mask.querySelector('#wr-report-export-cancel').addEventListener('click', close);
    mask.querySelector('#wr-report-export-download').addEventListener('click', function () {
      if (!reportExportState.current) renderReportExportPreview();
      var cur = reportExportState.current;
      try { window.__wrLastExportData = cur.data; } catch (_) {}
      try {
        var a = document.createElement('a');
        a.href = cur.dataUrl;
        var fileDate = cur.data.dateLabel || 'private';
        a.download = 'wisdom-report-' + reportState.period + '-' + fileDate + '.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
        wrToast('报告长图已生成并下载（仅本机，不会上传）');
      } catch (_) { wrToast('下载失败，请重试'); }
    });
    mask.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.getAttribute) return;
      var cat = t.getAttribute('data-wr-report-exp-cat');
      if (cat) {
        if (t.checked) delete reportExportState.excluded[cat];
        else reportExportState.excluded[cat] = true;
      } else if (t.id === 'wr-report-exp-name') reportExportState.hideName = !!t.checked;
      else if (t.id === 'wr-report-exp-amounts') reportExportState.hideAmounts = !!t.checked;
      else if (t.id === 'wr-report-exp-dates') reportExportState.hideDates = !!t.checked;
      renderReportExportPreview();
    });
    renderReportExportPreview();
  }

  (function bindReportEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-report-open-btn')) {
        e.preventDefault(); e.stopPropagation();
        openReportModal();
        return;
      }
      var mask = document.getElementById('wr-report-mask');
      if (!mask || !mask.contains(t)) return;
      var periodBtn = t.closest('[data-wr-report-period]');
      if (periodBtn) {
        e.preventDefault(); e.stopPropagation();
        reportState.period = periodBtn.getAttribute('data-wr-report-period') || 'week';
        reportState.notice = '';
        renderReportModal();
        return;
      }
      if (t.closest('#wr-report-export')) {
        e.preventDefault(); e.stopPropagation();
        openReportExportModal();
        return;
      }
      var jumpBtn = t.closest('[data-wr-report-jump]');
      if (jumpBtn) {
        e.preventDefault(); e.stopPropagation();
        reportJumpToSource(jumpBtn.getAttribute('data-wr-report-jump') || '');
        return;
      }
      if (t.closest('#wr-report-delete')) {
        e.preventDefault(); e.stopPropagation();
        reportWriteCache({});
        var prefsDel = reportReadPrefs();
        prefsDel.deletedWeek = reportRange('week', new Date()).start;
        reportWritePrefs(prefsDel);
        reportState.notice = '已删除本地保存的报告（不会删除你的原始记录）';
        reportState.version++;
        renderReportModal();
        reportCardRender(true);
        wrToast('已删除本地保存的报告（原始记录保留）');
        return;
      }
      if (t.closest('#wr-report-close-btn')) {
        e.preventDefault(); e.stopPropagation();
        var m = document.getElementById('wr-report-mask');
        if (m) m.remove();
        reportCardRender(true);
      }
    }, true);
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.getAttribute) return;
      var mask = document.getElementById('wr-report-mask');
      if (!mask || !mask.contains(t)) return;
      if (t.id === 'wr-report-auto') {
        var prefs = reportReadPrefs();
        prefs.autoGenerate = !!t.checked;
        reportWritePrefs(prefs);
        if (prefs.autoGenerate) reportMaybeAutoGenerate(getStateSafe() || {}, Date.now());
        reportState.version++;
        renderReportModal();
        reportCardRender(true);
        wrToast(prefs.autoGenerate ? '已开启每周自动生成本地周报' : '已关闭自动生成周报（仍可随时手动查看）');
        return;
      }
      var cat = t.getAttribute('data-wr-report-cat');
      if (cat) {
        var p2 = reportReadPrefs();
        if (t.checked) delete p2.excluded[cat];
        else p2.excluded[cat] = true;
        reportWritePrefs(p2);
        reportState.version++;
        renderReportModal();
        reportCardRender(true);
      }
    });
  })();

  /* ======================================================================
     今日节奏：晨间概览 / 日间调整草案 / 晚间回顾（本地规则，不主动打断）
     ====================================================================== */
  var LOOP_PHASE_OVERRIDE_KEY = 'wisdom_loop_phase_override_v1';
  var LOOP_UNDO_KEY = 'wisdom_loop_undo_v1';
  var LOOP_UNDO_TTL_MS = 30 * 60 * 1000;
  var LOOP_MOOD_LABELS = { calm: '平静', energy: '元气', focus: '专注', sleepy: '犯困', low: '低落' };
  var loopState = { version: 0, notice: '' };

  function loopNow() { return new Date(); }
  function loopTodayKey(now) { return occDateKey(now || loopNow()); }
  function loopPad(n) { return n < 10 ? '0' + n : '' + n; }
  function loopTimeStr(ms) {
    var d = new Date(ms);
    return loopPad(d.getHours()) + ':' + loopPad(d.getMinutes());
  }
  function loopPhase() {
    try {
      var ov = localStorage.getItem(LOOP_PHASE_OVERRIDE_KEY);
      if (ov === 'morning' || ov === 'day' || ov === 'evening') return ov;
    } catch (_) {}
    var h = loopNow().getHours();
    if (h < 11) return 'morning';
    if (h < 18) return 'day';
    return 'evening';
  }
  function loopPendingTodayTasks(st, now) {
    var today = loopTodayKey(now);
    var out = [];
    var tasks = Array.isArray(st && st.tasks) ? st.tasks : [];
    tasks.forEach(function (t) {
      if (!t || t.done || t.archived || !t.dueAt) return;
      var ms = Date.parse(t.dueAt);
      if (!Number.isFinite(ms)) return;
      if (occDateKey(new Date(ms)) > today) return;
      out.push({ task: t, ms: ms, time: loopTimeStr(ms), overdue: ms < (now || loopNow()).getTime() });
    });
    out.sort(function (a, b) { return a.ms - b.ms; });
    return out;
  }
  function loopTodayCourses(st, now) {
    var wk = st && st.work && typeof st.work === 'object' ? st.work : {};
    var weekday = (now || loopNow()).getDay() === 0 ? 7 : (now || loopNow()).getDay();
    var starts = Array.isArray(wk.periodStarts) ? wk.periodStarts : [];
    var slots = Array.isArray(wk.slots) ? wk.slots : [];
    var out = [];
    slots.forEach(function (s) {
      if (!s || !s.name) return;
      if (Number(s.weekday) !== weekday) return;
      var sp = Number(s.startPeriod) || 1;
      var time = starts[Math.max(0, sp - 1)] || '';
      out.push({ name: String(s.name).slice(0, 30), time: time, startPeriod: sp });
    });
    out.sort(function (a, b) { return a.startPeriod - b.startPeriod; });
    return out;
  }
  function loopWeatherText(st) {
    var w = st && st.weather && typeof st.weather === 'object' ? st.weather : null;
    if (!w) return '';
    var parts = [];
    if (w.city) parts.push(String(w.city).slice(0, 30));
    if (w.condition) parts.push(String(w.condition).slice(0, 12));
    if (w.temperature != null && w.temperature !== '') parts.push(String(w.temperature) + '°C');
    return parts.join(' ');
  }
  function loopMorningSnapshot(st, now) {
    var tasks = loopPendingTodayTasks(st, now);
    var courses = loopTodayCourses(st, now);
    var weatherText = loopWeatherText(st);
    var summaryParts = [];
    if (tasks.length) summaryParts.push('今天有 ' + tasks.length + ' 项待办待完成');
    if (courses.length) summaryParts.push('今天有 ' + courses.length + ' 节课');
    if (weatherText) summaryParts.push('天气：' + weatherText);
    var top = null;
    if (tasks.length) {
      var t0 = tasks[0];
      top = {
        text: '「' + String(t0.task.title || '').slice(0, 40) + '」' + (t0.overdue ? '（已过截止时间）' : '（' + t0.time + ' 截止）'),
        source: '待办记录（截止时间 ' + t0.time + '）'
      };
    } else if (courses.length) {
      var c0 = courses[0];
      top = {
        text: '「' + c0.name + '」' + (c0.time ? '（' + c0.time + ' 第 ' + c0.startPeriod + ' 节）' : ''),
        source: '课表记录（今天第 ' + c0.startPeriod + ' 节）'
      };
    } else if (weatherText) {
      top = { text: weatherText, source: '天气记录（你所在城市）' };
    }
    return { tasks: tasks, courses: courses, weatherText: weatherText, summaryParts: summaryParts, top: top };
  }
  function loopCompletedToday(st, now) {
    reportTrackTaskCompletion(st, (now || loopNow()).getTime());
    var hist = reportReadTaskDone();
    var today = loopTodayKey(now);
    var tasks = Array.isArray(st && st.tasks) ? st.tasks : [];
    var out = [];
    Object.keys(hist).forEach(function (id) {
      var h = hist[id];
      if (!h || !h.doneAt) return;
      var day = occDateKey(new Date(Date.parse(h.doneAt)));
      if (day !== today) return;
      var cur = null;
      for (var i = 0; i < tasks.length; i++) if (tasks[i] && tasks[i].id === id) { cur = tasks[i]; break; }
      if (cur && !cur.done) return;
      out.push({ id: id, title: String(h.title || (cur && cur.title) || '待办').slice(0, 40), doneAt: h.doneAt });
    });
    return out;
  }
  function loopReadUndo() {
    try {
      var raw = localStorage.getItem(LOOP_UNDO_KEY);
      if (!raw) return null;
      var u = JSON.parse(raw);
      if (!u || typeof u !== 'object' || !u.type) return null;
      if (Date.now() - Number(u.at || 0) > LOOP_UNDO_TTL_MS) { localStorage.removeItem(LOOP_UNDO_KEY); return null; }
      return u;
    } catch (_) { return null; }
  }
  function loopWriteUndo(u) {
    try {
      if (u) localStorage.setItem(LOOP_UNDO_KEY, JSON.stringify(u));
      else localStorage.removeItem(LOOP_UNDO_KEY);
    } catch (_) {}
  }
  function loopTomorrowDueIso(dueIso, now) {
    var d = new Date(dueIso);
    if (isNaN(d.getTime())) return dueIso;
    var base = now || loopNow();
    // “移到明天”始终指相对今天的明天，保留原截止时刻（已过期的旧待办也会移到明天而不是今天）
    var nd = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, d.getHours(), d.getMinutes(), 0, 0);
    return nd.toISOString();
  }
  function loopUndoHtml() {
    var u = loopReadUndo();
    if (!u) return '';
    return '<div class="wr-loop-undo-row"><span class="wr-loop-undo-text">' + wrEsc(u.label || '刚刚调整了待办') + '</span>' +
      '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-loop-undo">撤销</button></div>';
  }

  function loopMorningHtml(st, now) {
    var snap = loopMorningSnapshot(st, now);
    var summary = snap.summaryParts.length ? snap.summaryParts.join(' · ') : '今天还没有待办、课表或天气记录（不会编造内容）';
    var topHtml = snap.top
      ? '<div class="wr-loop-top"><div class="wr-loop-top-label">最重要的一项</div><div class="wr-loop-top-text">' + wrEsc(snap.top.text) + '</div><div class="wr-loop-top-source">来源：' + wrEsc(snap.top.source) + '</div></div>'
      : '<div class="wr-loop-empty">暂无可汇总的最重要事项；有记录时才会出现在这里。</div>';
    return '<div class="wr-loop-head"><div class="wr-loop-title-wrap"><span class="wr-loop-icon" aria-hidden="true">☀️</span><div><div class="wr-loop-title">早上好 · 今日概览</div><div class="wr-loop-sub">' + wrEsc(loopTodayKey(now)) + ' · 只汇总今天已有的记录</div></div></div></div>' +
      '<div class="wr-loop-text">' + wrEsc(summary) + '</div>' + topHtml + loopUndoHtml();
  }
  function loopDayHtml() {
    return '<div class="wr-loop-head"><div class="wr-loop-title-wrap"><span class="wr-loop-icon" aria-hidden="true">🌤️</span><div><div class="wr-loop-title">日间调整</div><div class="wr-loop-sub">需要时再计算，不会自动打断你</div></div></div></div>' +
      '<div class="wr-loop-text">如果今天的事情有变化，可以生成一份重新安排草案：确认前不会修改任何待办，确认后也可以撤销。</div>' +
      '<div class="wr-loop-actions"><button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-loop-open-draft">计算剩余事项并生成草案</button></div>' + loopUndoHtml();
  }
  function loopEveningHtml(st, now) {
    var done = loopCompletedToday(st, now);
    var pending = loopPendingTodayTasks(st, now);
    var today = loopTodayKey(now);
    var mood = st && st.moods && st.moods[today] ? (LOOP_MOOD_LABELS[st.moods[today]] || String(st.moods[today]).slice(0, 10)) : '';
    var lines = [];
    lines.push(done.length ? ('今天完成了 ' + done.length + ' 项待办。') : '今天还没有记录完成的待办。');
    if (pending.length) lines.push('还有 ' + pending.length + ' 项没做完，这没关系，可以移到明天、保留或删除。');
    else lines.push('今天没有未完成的待办。');
    if (done.length) lines.push('今天已完成：' + done.slice(0, 3).map(function (x) { return '「' + String(x.title || '待办').slice(0, 30) + '」'; }).join('、') + (done.length > 3 ? (' 等 ' + done.length + ' 项') : '') + '。');
    if (mood) lines.push('今天的心情记录：' + mood + '。');
    var focusMinToday = 0, focusCountToday = 0;
    try {
      var fRecsToday = focusRecordsRead().filter(function (r) { return r && r.date === today && Number(r.actualMinutes) > 0; });
      if (fRecsToday.length) {
        focusCountToday = fRecsToday.length;
        focusMinToday = Math.round(fRecsToday.reduce(function (a, b) { return a + Number(b.actualMinutes || 0); }, 0) * 10) / 10;
        lines.push('今天专注了 ' + focusMinToday + ' 分钟（' + fRecsToday.length + ' 次，按你主动保存的专注记录统计）。');
      } else {
        lines.push('今天没有保存的专注记录。');
      }
    } catch (_) {}
    var rawMood = st && st.moods ? st.moods[today] : '';
    var gentleMood = rawMood === 'low' || rawMood === 'sleepy';
    var tomorrowTip;
    if (gentleMood) tomorrowTip = '先照顾好状态，明天只选一件最重要的小事开始就好，其余可以慢慢来。';
    else if (pending.length) tomorrowTip = '今天没做完的 ' + pending.length + ' 项可以按需移到明天或保留，明天不用一次安排太满。';
    else if (focusCountToday) tomorrowTip = '今天已有 ' + focusMinToday + ' 分钟专注，明天保留一段不被打扰的时间即可，不必给自己加码。';
    else tomorrowTip = '可以提前写下明天最重要的一件事（仅作为提醒，不会自动创建待办）。';
    lines.push('明天建议：' + tomorrowTip);
    var pendingHtml = pending.length
      ? '<div class="wr-loop-pending">' + pending.map(function (p) {
          return '<div class="wr-loop-pending-item" data-wr-loop-item="' + wrEsc(p.task.id) + '">' +
            '<div class="wr-loop-pending-info"><span class="wr-loop-pending-title">' + wrEsc(String(p.task.title || '').slice(0, 50)) + '</span>' +
            '<span class="wr-loop-pending-meta">' + wrEsc(p.time) + (p.overdue ? ' · 已过截止' : ' 截止') + '</span></div>' +
            '<div class="wr-loop-pending-actions">' +
              '<button type="button" class="glass-btn wr-loop-small-btn" data-wr-loop-action="move" data-wr-loop-task="' + wrEsc(p.task.id) + '">移到明天</button>' +
              '<button type="button" class="glass-btn wr-loop-small-btn" data-wr-loop-action="keep" data-wr-loop-task="' + wrEsc(p.task.id) + '">保留</button>' +
              '<button type="button" class="glass-btn wr-loop-small-btn" data-wr-loop-action="archive" data-wr-loop-task="' + wrEsc(p.task.id) + '">归档</button>' +
              '<button type="button" class="glass-btn wr-loop-small-btn wr-loop-danger-btn" data-wr-loop-action="delete" data-wr-loop-task="' + wrEsc(p.task.id) + '">删除</button>' +
            '</div>' +
          '</div>';
        }).join('') + '</div>'
      : '';
    return '<div class="wr-loop-head"><div class="wr-loop-title-wrap"><span class="wr-loop-icon" aria-hidden="true">🌙</span><div><div class="wr-loop-title">晚间回顾</div><div class="wr-loop-sub">只按今天的真实记录汇总，不把未完成说成失败</div></div></div></div>' +
      '<div class="wr-loop-text">' + lines.map(function (l) { return wrEsc(l); }).join('<br>') + '</div>' +
      pendingHtml + loopUndoHtml();
  }

  function dailyLoopRender(force) {
    try {
      var view = document.getElementById('view-today');
      var hero = view ? view.querySelector('.hero-grid') : null;
      var existing = document.getElementById('wr-daily-loop-card');
      if (!hero) { if (existing) existing.remove(); return; }
      var st = getStateSafe() || {};
      var now = loopNow();
      var phase = loopPhase();
      var html;
      if (phase === 'morning') html = loopMorningHtml(st, now);
      else if (phase === 'evening') html = loopEveningHtml(st, now);
      else html = loopDayHtml();
      var repEl = document.getElementById('wr-report-card');
      var insEl = document.getElementById('wr-insights-card');
      var goalsEl = document.getElementById('wr-goals-card');
      var qcEl = document.getElementById('wr-quick-capture');
      var adviceEl = document.getElementById('wr-daily-advice');
      var anchor = (repEl && repEl.isConnected) ? repEl : ((insEl && insEl.isConnected) ? insEl : ((goalsEl && goalsEl.isConnected) ? goalsEl : ((qcEl && qcEl.isConnected) ? qcEl : ((adviceEl && adviceEl.isConnected) ? adviceEl : hero))));
      var sig = [loopState.version, phase, html, loopState.notice].join('|');
      if (!force && existing && existing.isConnected && existing.dataset.wrLoopSig === sig) {
        return;
      }
      var el = existing || document.createElement('section');
      el.id = 'wr-daily-loop-card';
      el.className = 'glass-card wr-daily-loop-card';
      el.dataset.wrLoopSig = sig;
      el.setAttribute('aria-label', '今日节奏');
      el.innerHTML = html + (loopState.notice ? '<div class="wr-qc-notice" role="status">' + wrEsc(loopState.notice) + '</div>' : '');
      if (!el.isConnected) {
        anchor.insertAdjacentElement('afterend', el);
      }
    } catch (_) {}
  }

  function loopApplyMoves(moves, label) {
    // moves: [{id, prevDueAt, newDueAt, title}]
    var st = getStateSafe() || {};
    var tasks = Array.isArray(st.tasks) ? st.tasks : [];
    var applied = [];
    moves.forEach(function (m) {
      for (var i = 0; i < tasks.length; i++) {
        if (tasks[i] && tasks[i].id === m.id) {
          tasks[i].dueAt = m.newDueAt;
          setExternalTaskPatch(m.id, { dueAt: m.newDueAt });
          applied.push({ id: m.id, prevDueAt: m.prevDueAt, title: m.title || tasks[i].title });
          break;
        }
      }
    });
    if (applied.length) {
      st.tasks = tasks;
      D.saveState(st);
      loopWriteUndo({ type: 'move', items: applied, label: label || ('已调整 ' + applied.length + ' 项待办'), at: Date.now() });
    }
    return applied.length;
  }

  function loopOpenDraftModal() {
    var old = document.getElementById('wr-loop-mask');
    if (old) old.remove();
    var st = getStateSafe() || {};
    var now = loopNow();
    var pending = loopPendingTodayTasks(st, now);
    var mask = document.createElement('div');
    mask.id = 'wr-loop-mask';
    mask.className = 'wr-auth-mask';
    var bodyHtml;
    if (!pending.length) {
      bodyHtml = '<div class="wr-memory-empty">按当前记录，今天没有剩余待办需要重新安排。你可以直接关闭这个窗口。</div>' +
        '<div class="wr-report-actions" style="margin-top:10px;"><button type="button" class="glass-btn accent" id="wr-loop-draft-close">关闭</button></div>';
    } else {
      var rows = pending.map(function (p) {
        var suggest = p.overdue ? 'tomorrow' : 'today';
        return '<div class="wr-loop-draft-item" data-wr-loop-draft="' + wrEsc(p.task.id) + '">' +
          '<div class="wr-loop-draft-info"><div class="wr-loop-draft-title">' + wrEsc(String(p.task.title || '').slice(0, 60)) + '</div>' +
          '<div class="wr-loop-draft-meta">当前截止：' + wrEsc(occDateKey(new Date(p.ms)) + ' ' + p.time) + (p.overdue ? ' · 已过截止' : '') + '</div></div>' +
          '<label class="wr-loop-draft-select-label">建议<select class="wr-auth-input wr-loop-draft-select" data-wr-loop-select="' + wrEsc(p.task.id) + '" aria-label="调整方式">' +
            '<option value="today"' + (suggest === 'today' ? ' selected' : '') + '>今天保留</option>' +
            '<option value="tomorrow"' + (suggest === 'tomorrow' ? ' selected' : '') + '>移到明天（同一时间）</option>' +
          '</select></label>' +
        '</div>';
      }).join('');
      bodyHtml = '<div class="wr-loop-draft-note">以下是重新安排草案，<strong>尚未修改你的待办</strong>。你可以逐项选择「今天保留」或「移到明天」，点击「确认调整」后才会生效，并且可以撤销。</div>' +
        '<div class="wr-loop-draft-list">' + rows + '</div>' +
        '<div class="wr-report-actions" style="margin-top:10px;">' +
          '<button type="button" class="glass-btn accent" id="wr-loop-draft-confirm">确认调整</button>' +
          '<button type="button" class="glass-btn" id="wr-loop-draft-cancel">取消</button>' +
        '</div>';
    }
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-loop-modal" role="dialog" aria-modal="true" aria-label="重新安排剩余事项草案">' +
      '<div class="wr-auth-head"><div><div class="wr-auth-title">🌤️ 日间调整草案</div><div class="wr-auth-sub">由你主动打开；确认前不会修改任何数据</div></div><button type="button" class="wr-auth-close" id="wr-loop-draft-x" aria-label="关闭">×</button></div>' +
      '<div class="wr-loop-draft-content">' + bodyHtml + '</div></div>';
    document.body.appendChild(mask);
    function close() { if (mask.parentNode) mask.remove(); }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.querySelector('#wr-loop-draft-x').addEventListener('click', close);
    var emptyClose = mask.querySelector('#wr-loop-draft-close');
    if (emptyClose) emptyClose.addEventListener('click', close);
    var cancel = mask.querySelector('#wr-loop-draft-cancel');
    if (cancel) cancel.addEventListener('click', function () { close(); wrToast('已取消，待办没有任何改动'); });
    var confirmBtn = mask.querySelector('#wr-loop-draft-confirm');
    if (confirmBtn) confirmBtn.addEventListener('click', function () {
      var stNow = getStateSafe() || {};
      var pendNow = loopPendingTodayTasks(stNow, loopNow());
      var moves = [];
      pendNow.forEach(function (p) {
        var sel = mask.querySelector('[data-wr-loop-select="' + p.task.id + '"]');
        if (sel && sel.value === 'tomorrow') {
          moves.push({ id: p.task.id, prevDueAt: p.task.dueAt, newDueAt: loopTomorrowDueIso(p.task.dueAt, loopNow()), title: String(p.task.title || '').slice(0, 40) });
        }
      });
      if (!moves.length) {
        close();
        loopState.notice = '草案中没有需要调整的待办，未修改任何数据。';
        loopState.version++;
        dailyLoopRender(true);
        wrToast('没有需要调整的待办');
        return;
      }
      var applied = loopApplyMoves(moves, '已按草案把 ' + moves.length + ' 项待办移到明天');
      close();
      loopState.notice = '已按草案把 ' + applied + ' 项待办移到明天（其余保持原样），可以点击「撤销」恢复。';
      loopState.version++;
      reportCardRender(true);
      dailyLoopRender(true);
      wrToast('已按草案调整 ' + applied + ' 项待办（可撤销）');
    });
  }

  function loopHandleAction(action, el) {
    var id = el.getAttribute('data-wr-loop-task') || '';
    var st = getStateSafe() || {};
    var tasks = Array.isArray(st.tasks) ? st.tasks : [];
    var task = null;
    for (var i = 0; i < tasks.length; i++) if (tasks[i] && tasks[i].id === id) { task = tasks[i]; break; }
    if (!task) { wrToast('这条待办已经不存在，未做修改'); loopState.version++; dailyLoopRender(true); return; }
    if (action === 'keep') {
      wrToast('已保留该待办，不会催促或标记失败');
      return;
    }
    if (action === 'move') {
      var newDue = loopTomorrowDueIso(task.dueAt, loopNow());
      var applied = loopApplyMoves([{ id: id, prevDueAt: task.dueAt, newDueAt: newDue, title: String(task.title || '').slice(0, 40) }], '已把「' + String(task.title || '').slice(0, 24) + '」移到明天');
      if (applied) {
        loopState.notice = '已把「' + String(task.title || '').slice(0, 30) + '」移到明天 ' + loopTimeStr(Date.parse(newDue)) + '，可以点击「撤销」恢复。';
        loopState.version++;
        reportCardRender(true);
        dailyLoopRender(true);
        wrToast('已移到明天 ' + loopTimeStr(Date.parse(newDue)));
      }
      return;
    }
    if (action === 'archive') {
      var stA = getStateSafe() || {};
      var tasksA = Array.isArray(stA.tasks) ? stA.tasks : [];
      for (var ai = 0; ai < tasksA.length; ai++) {
        if (tasksA[ai] && tasksA[ai].id === id) { tasksA[ai].archived = true; break; }
      }
      setExternalTaskPatch(id, { archived: true });
      D.saveState(stA);
      loopWriteUndo({ type: 'archive', items: [{ id: id, title: String(task.title || '').slice(0, 40) }], label: '已归档「' + String(task.title || '').slice(0, 24) + '」', at: Date.now() });
      loopState.notice = '已把「' + String(task.title || '').slice(0, 30) + '」归档：移出今日待办，不标记完成、也不记录失败，可点击「撤销」恢复。';
      loopState.version++;
      reportCardRender(true);
      dailyLoopRender(true);
      wrToast('已归档该待办（可撤销）');
      return;
    }
    if (action === 'delete') {
      if (!window.confirm('确定删除待办「' + String(task.title || '').slice(0, 40) + '」吗？\n\n只会删除这一条待办，不影响其他记录；不会记录失败或断签。')) return;
      var prevTask = JSON.parse(JSON.stringify(task));
      st.tasks = tasks.filter(function (t) { return !(t && t.id === id); });
      removeExternalTasks([id]);
      setExternalTaskPatch(id, { deleted: true });
      D.saveState(st);
      loopWriteUndo({ type: 'delete', tasks: [prevTask], label: '已删除「' + String(prevTask.title || '').slice(0, 24) + '」', at: Date.now() });
      loopState.notice = '已删除「' + String(prevTask.title || '').slice(0, 30) + '」，可以点击「撤销」恢复。';
      loopState.version++;
      reportCardRender(true);
      dailyLoopRender(true);
      wrToast('已删除该待办（可撤销）');
    }
  }

  function loopUndoLast() {
    var undo = loopReadUndo();
    if (!undo) { loopState.version++; dailyLoopRender(true); return; }
    try {
      var st = getStateSafe() || {};
      if (!Array.isArray(st.tasks)) st.tasks = [];
      if (undo.type === 'archive' && Array.isArray(undo.items)) {
        undo.items.forEach(function (m) {
          for (var ai = 0; ai < st.tasks.length; ai++) {
            if (st.tasks[ai] && st.tasks[ai].id === m.id) {
              try { delete st.tasks[ai].archived; } catch (_) { st.tasks[ai].archived = false; }
              setExternalTaskPatch(m.id, { archived: false });
              break;
            }
          }
        });
        D.saveState(st);
        loopState.notice = '已撤销归档，' + undo.items.length + ' 项待办已恢复到今日待办。';
      } else if (undo.type === 'delete' && Array.isArray(undo.tasks)) {
        var restored = [];
        undo.tasks.forEach(function (t) {
          if (!t || !t.id) return;
          removeExternalTaskPatch(t.id);
          addExternalTasks([t]);
          if (!st.tasks.some(function (x) { return x && x.id === t.id; })) { st.tasks.push(t); restored.push(t.title); }
        });
        D.saveState(st);
        loopState.notice = '已撤销删除，恢复 ' + restored.length + ' 项待办。';
      } else if (Array.isArray(undo.items)) {
        undo.items.forEach(function (m) {
          for (var i = 0; i < st.tasks.length; i++) {
            if (st.tasks[i] && st.tasks[i].id === m.id) {
              st.tasks[i].dueAt = m.prevDueAt;
              setExternalTaskPatch(m.id, { dueAt: m.prevDueAt });
              break;
            }
          }
        });
        D.saveState(st);
        loopState.notice = '已撤销上一次调整，' + undo.items.length + ' 项待办的截止时间已恢复原样。';
      }
      loopWriteUndo(null);
      loopState.version++;
      reportCardRender(true);
      dailyLoopRender(true);
      wrToast('已撤销，待办恢复原样');
    } catch (_) { wrToast('撤销失败，请重试'); }
  }

  (function bindLoopEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-loop-open-draft')) {
        e.preventDefault(); e.stopPropagation();
        loopOpenDraftModal();
        return;
      }
      var card = document.getElementById('wr-daily-loop-card');
      if (card && card.contains(t)) {
        if (t.closest('#wr-loop-undo')) {
          e.preventDefault(); e.stopPropagation();
          loopUndoLast();
          return;
        }
        var actBtn = t.closest('[data-wr-loop-action]');
        if (actBtn) {
          e.preventDefault(); e.stopPropagation();
          loopHandleAction(actBtn.getAttribute('data-wr-loop-action'), actBtn);
          return;
        }
      }
      var mask = document.getElementById('wr-loop-mask');
      if (mask && mask.contains(t) && t.closest('#wr-loop-draft-confirm')) {
        // handled by direct listener
      }
    }, true);
  })();

  /* ======================================================================
     人生时间轴（首版只收录用户主动创建/确认的记录；可筛选搜索编辑删除导出）
     ====================================================================== */
  var TIMELINE_TYPES = [
    { key: 'event', label: '事件' },
    { key: 'goal', label: '目标' },
    { key: 'achievement', label: '成就' },
    { key: 'mood', label: '心情' },
    { key: 'review', label: '复盘' }
  ];
  function timelineIsType(t) {
    for (var i = 0; i < TIMELINE_TYPES.length; i++) if (TIMELINE_TYPES[i].key === t) return true;
    return false;
  }
  var timelineState = { version: 0, filterType: 'all', search: '', editingId: '', error: '', notice: '' };

  function timelineTypeLabel(t) {
    for (var i = 0; i < TIMELINE_TYPES.length; i++) if (TIMELINE_TYPES[i].key === t) return TIMELINE_TYPES[i].label;
    return '记录';
  }
  function timelineNormalize(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var date = String(raw.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    var type = timelineIsType(raw.type) ? raw.type : 'event';
    var title = String(raw.title == null ? '' : raw.title).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!title) return null;
    var content = String(raw.content == null ? '' : raw.content).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500);
    return {
      id: String(raw.id || '').slice(0, 60),
      date: date,
      type: type,
      title: title,
      content: content,
      source: String(raw.source || 'user').slice(0, 30),
      created_at: typeof raw.created_at === 'string' ? raw.created_at : new Date().toISOString(),
      updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : new Date().toISOString()
    };
  }
  function timelineRead() {
    try {
      var raw = localStorage.getItem(TIMELINE_KEY);
      var arr = null;
      if (raw != null) arr = JSON.parse(raw);
      else {
        var st = getStateSafe() || {};
        arr = Array.isArray(st.timelineEvents) ? st.timelineEvents : [];
      }
      if (!Array.isArray(arr)) return [];
      return arr.map(timelineNormalize).filter(function (x) { return x && x.id; });
    } catch (_) { return []; }
  }
  function timelinePersist(arr) {
    var clean = (Array.isArray(arr) ? arr : []).map(timelineNormalize).filter(function (x) { return x && x.id; });
    try { localStorage.setItem(TIMELINE_KEY, JSON.stringify(clean)); } catch (_) {}
    try {
      var st = getStateSafe() || {};
      st.timelineEvents = clean;
      D.saveState(st);
    } catch (_) {}
    timelineState.version++;
    wrNotifyAppRefresh();
    return clean;
  }
  function timelineSorted(list) {
    return (Array.isArray(list) ? list : []).slice().sort(function (a, b) {
      var dc = String(b.date).localeCompare(String(a.date));
      if (dc !== 0) return dc;
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });
  }
  function timelineFiltered() {
    var type = timelineState.filterType || 'all';
    var q = String(timelineState.search || '').trim().toLowerCase();
    return timelineSorted(timelineRead().filter(function (e) {
      if (type !== 'all' && e.type !== type) return false;
      if (q && (e.title + ' ' + e.content).toLowerCase().indexOf(q) < 0) return false;
      return true;
    }));
  }
  function timelineTodayKey() { return occDateKey(new Date()); }
  function timelineNewId() { return 'tl_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7); }

  function timelineCardRender(force) {
    try {
      var view = document.getElementById('view-today');
      var hero = view ? view.querySelector('.hero-grid') : null;
      var existing = document.getElementById('wr-timeline-card');
      if (!hero) { if (existing) existing.remove(); return; }
      var list = timelineSorted(timelineRead());
      var latest = list[0];
      var sub = latest
        ? ('已记录 ' + list.length + ' 条 · 最近：' + latest.date + ' · ' + timelineTypeLabel(latest.type) + ' · ' + String(latest.title).slice(0, 24))
        : '记录你主动创建的事件、目标、成就与心情，之后可以按时间回看';
      var loopEl = document.getElementById('wr-daily-loop-card');
      var repEl = document.getElementById('wr-report-card');
      var insEl = document.getElementById('wr-insights-card');
      var goalsEl = document.getElementById('wr-goals-card');
      var qcEl = document.getElementById('wr-quick-capture');
      var adviceEl = document.getElementById('wr-daily-advice');
      var anchor = (loopEl && loopEl.isConnected) ? loopEl : ((repEl && repEl.isConnected) ? repEl : ((insEl && insEl.isConnected) ? insEl : ((goalsEl && goalsEl.isConnected) ? goalsEl : ((qcEl && qcEl.isConnected) ? qcEl : ((adviceEl && adviceEl.isConnected) ? adviceEl : hero)))));
      var sig = [timelineState.version, sub].join('|');
      if (!force && existing && existing.isConnected && existing.dataset.wrTimelineSig === sig) {
        return;
      }
      var el = existing || document.createElement('section');
      el.id = 'wr-timeline-card';
      el.className = 'glass-card wr-timeline-card';
      el.dataset.wrTimelineSig = sig;
      el.setAttribute('aria-label', '人生时间轴');
      el.innerHTML =
        '<div class="wr-timeline-card-head">' +
          '<div class="wr-timeline-card-title-wrap">' +
            '<span class="wr-timeline-icon" aria-hidden="true">🕰️</span>' +
            '<div><div class="wr-timeline-card-title">人生时间轴</div><div class="wr-timeline-card-sub">' + wrEsc(sub) + '</div></div>' +
          '</div>' +
          '<button type="button" class="glass-btn wr-timeline-open-btn" id="wr-timeline-open-btn">打开时间轴</button>' +
        '</div>';
      if (!el.isConnected) {
        anchor.insertAdjacentElement('afterend', el);
      }
    } catch (_) {}
  }

  function timelineItemHtml(e) {
    if (timelineState.editingId === e.id) {
      return '<div class="wr-timeline-item wr-timeline-item-editing" data-wr-tl-id="' + wrEsc(e.id) + '">' +
        '<div class="wr-timeline-edit-grid">' +
          '<label class="wr-goal-meta-label">日期<input class="wr-auth-input wr-goal-mini-input" type="date" data-wr-tl-edit="date" value="' + wrEsc(e.date) + '"></label>' +
          '<label class="wr-goal-meta-label">类型<select class="wr-auth-input wr-goal-mini-input" data-wr-tl-edit="type">' +
            TIMELINE_TYPES.map(function (t) { return '<option value="' + t.key + '"' + (e.type === t.key ? ' selected' : '') + '>' + t.label + '</option>'; }).join('') +
          '</select></label>' +
        '</div>' +
        '<input class="wr-auth-input wr-goal-mini-input" data-wr-tl-edit="title" maxlength="60" placeholder="标题" value="' + wrEsc(e.title) + '">' +
        '<textarea class="wr-auth-input wr-goal-mini-input wr-timeline-textarea" data-wr-tl-edit="content" maxlength="500" rows="3" placeholder="正文（可选）">' + wrEsc(e.content) + '</textarea>' +
        '<div class="wr-timeline-item-actions">' +
          '<button type="button" class="glass-btn accent wr-loop-small-btn" data-wr-tl-action="save" data-wr-tl-id="' + wrEsc(e.id) + '">保存</button>' +
          '<button type="button" class="glass-btn wr-loop-small-btn" data-wr-tl-action="cancel" data-wr-tl-id="' + wrEsc(e.id) + '">取消</button>' +
        '</div>' +
      '</div>';
    }
    return '<div class="wr-timeline-item" data-wr-tl-id="' + wrEsc(e.id) + '">' +
      '<div class="wr-timeline-item-head">' +
        '<span class="wr-timeline-type-tag wr-timeline-type-' + wrEsc(e.type) + '">' + wrEsc(timelineTypeLabel(e.type)) + '</span>' +
        '<span class="wr-timeline-date">' + wrEsc(e.date) + '</span>' +
        '<span class="wr-timeline-item-title">' + wrEsc(e.title) + '</span>' +
      '</div>' +
      (e.content ? '<div class="wr-timeline-item-content">' + wrEsc(e.content) + '</div>' : '') +
      '<div class="wr-timeline-item-meta">' + (e.source === 'evening_review' ? '来源：晚间回顾（你点击确认后记入）' : '来源：你主动创建') + ' · 更新于 ' + wrEsc(fmtTimelineTime(e.updated_at)) + '</div>' +
      '<div class="wr-timeline-item-actions">' +
        '<button type="button" class="wr-memory-link-btn" data-wr-tl-action="edit" data-wr-tl-id="' + wrEsc(e.id) + '">编辑</button>' +
        '<button type="button" class="wr-memory-link-btn danger" data-wr-tl-action="delete" data-wr-tl-id="' + wrEsc(e.id) + '">删除</button>' +
      '</div>' +
    '</div>';
  }
  function fmtTimelineTime(iso) {
    var d = new Date(iso || '');
    if (isNaN(d.getTime())) return '';
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function renderTimelineList() {
    var mask = document.getElementById('wr-timeline-mask');
    if (!mask) return;
    var list = timelineFiltered();
    var all = timelineRead();
    var listEl = mask.querySelector('#wr-tl-list');
    var countEl = mask.querySelector('#wr-tl-count');
    if (countEl) countEl.textContent = '共 ' + all.length + ' 条记录' + ((timelineState.filterType !== 'all' || timelineState.search) ? ('，当前显示 ' + list.length + ' 条') : '');
    if (!listEl) return;
    if (!list.length) {
      listEl.innerHTML = '<div class="wr-memory-empty">' + (all.length ? '没有匹配的记录，试试更换筛选或搜索词。' : '还没有时间轴记录。记录下重要的事件、目标、成就或心情，之后可以按时间回看。') + '</div>';
    } else {
      listEl.innerHTML = list.map(timelineItemHtml).join('');
    }
    var btns = mask.querySelectorAll('[data-wr-tl-filter]');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-wr-tl-filter') === (timelineState.filterType || 'all');
      btns[i].classList.toggle('active', on);
      btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function timelineShowNotice(msg, isError) {
    timelineState.notice = isError ? '' : (msg || '');
    timelineState.error = isError ? (msg || '') : '';
    var mask = document.getElementById('wr-timeline-mask');
    if (!mask) return;
    var el = mask.querySelector('#wr-tl-feedback');
    if (el) {
      el.innerHTML = timelineState.error
        ? '<div class="wr-qc-error" role="alert">' + wrEsc(timelineState.error) + '</div>'
        : (timelineState.notice ? '<div class="wr-qc-notice" role="status">' + wrEsc(timelineState.notice) + '</div>' : '');
    }
  }

  function openTimelineModal(trigger, opts) {
    var old = document.getElementById('wr-timeline-mask');
    if (old) old.remove();
    var openerFocus = wrOverlayTrigger(trigger, '#wr-review-timeline-btn, #wr-timeline-open-btn');
    opts = opts || {};
    timelineState.editingId = '';
    timelineState.error = '';
    timelineState.notice = '';
    timelineState.search = '';
    timelineState.filterType = 'all';
    timelineState.locateId = opts.locateId ? String(opts.locateId) : '';
    var mask = document.createElement('div');
    mask.id = 'wr-timeline-mask';
    mask.className = 'wr-auth-mask';
    mask.innerHTML =
      '<div class="wr-auth-card glass-card wr-timeline-modal" role="dialog" aria-modal="true" aria-label="人生时间轴">' +
        '<div class="wr-auth-head"><div><div class="wr-auth-title">🕰️ 人生时间轴</div><div class="wr-auth-sub">只收录你主动创建或确认的记录；默认私人保存，不上传不公开</div></div><button type="button" class="wr-auth-close" id="wr-timeline-x" aria-label="关闭">×</button></div>' +
        '<div class="wr-timeline-content">' +
          '<div class="wr-timeline-form">' +
            '<div class="wr-timeline-form-row">' +
              '<label class="wr-goal-meta-label">日期<input class="wr-auth-input wr-tl-input" type="date" id="wr-tl-date" value="' + wrEsc(timelineTodayKey()) + '"></label>' +
              '<label class="wr-goal-meta-label">类型<select class="wr-auth-input wr-tl-input" id="wr-tl-type">' + TIMELINE_TYPES.map(function (t) { return '<option value="' + t.key + '">' + t.label + '</option>'; }).join('') + '</select></label>' +
            '</div>' +
            '<input class="wr-auth-input wr-tl-input" id="wr-tl-title" maxlength="60" placeholder="标题（必填，例如：通过驾照考试）">' +
            '<textarea class="wr-auth-input wr-tl-input wr-timeline-textarea" id="wr-tl-content" maxlength="500" rows="2" placeholder="正文（可选，写下当时发生了什么、你的感受或收获）"></textarea>' +
            '<div class="wr-timeline-form-actions"><button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-tl-add">添加记录</button><span class="wr-timeline-hint">首版不会自动扫描照片、短信、邮件或聊天记录。</span></div>' +
          '</div>' +
          '<div id="wr-tl-feedback"></div>' +
          '<div class="wr-timeline-toolbar">' +
            '<input class="wr-auth-input wr-tl-search" id="wr-tl-search" type="search" placeholder="搜索标题或内容" aria-label="搜索时间轴">' +
            '<div class="wr-timeline-filters" role="group" aria-label="按类型筛选">' +
              '<button type="button" class="glass-btn wr-timeline-filter-btn active" data-wr-tl-filter="all" aria-pressed="true">全部</button>' +
              TIMELINE_TYPES.map(function (t) { return '<button type="button" class="glass-btn wr-timeline-filter-btn" data-wr-tl-filter="' + t.key + '" aria-pressed="false">' + t.label + '</button>'; }).join('') +
            '</div>' +
            '<div class="wr-timeline-toolbar-right"><span class="wr-timeline-count" id="wr-tl-count"></span><button type="button" class="glass-btn wr-loop-small-btn" id="wr-tl-export">导出 JSON</button><button type="button" class="glass-btn wr-loop-small-btn" id="wr-tl-export-txt">导出文本</button></div>' +
          '</div>' +
          '<div class="wr-tl-list" id="wr-tl-list"></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);
    function close() {
      if (mask.parentNode) mask.remove();
      timelineCardRender(true);
      wrRestoreFocus(openerFocus, '#wr-review-timeline-btn, #wr-timeline-open-btn');
      wrNotifyAppRefresh();
    }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.querySelector('#wr-timeline-x').addEventListener('click', close);
    renderTimelineList();
    // 从回顾记录行进入时，滚动并短暂高亮对应记录
    if (timelineState.locateId) {
      setTimeout(function () {
        try {
          var id = timelineState.locateId;
          var el = mask.querySelector('[data-wr-tl-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
          if (!el) return;
          el.classList.add('wr-tl-located');
          if (el.scrollIntoView) el.scrollIntoView({ block: 'center' });
          var focusable = el.querySelector('button, [tabindex]');
          if (focusable && focusable.focus) { try { focusable.focus({ preventScroll: true }); } catch (_) {} }
          setTimeout(function () { try { el.classList.remove('wr-tl-located'); } catch (_) {} }, 2600);
        } catch (_) {}
      }, 60);
    }
  }

  function timelineAddFromForm() {
    var mask = document.getElementById('wr-timeline-mask');
    if (!mask) return;
    var dateEl = mask.querySelector('#wr-tl-date');
    var typeEl = mask.querySelector('#wr-tl-type');
    var titleEl = mask.querySelector('#wr-tl-title');
    var contentEl = mask.querySelector('#wr-tl-content');
    var date = String(dateEl && dateEl.value || '');
    var type = String(typeEl && typeEl.value || 'event');
    var title = String(titleEl && titleEl.value || '').replace(/\s+/g, ' ').trim();
    var content = String(contentEl && contentEl.value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { timelineShowNotice('请选择日期（YYYY-MM-DD）', true); return; }
    if (!title) { timelineShowNotice('请填写记录标题', true); if (titleEl) titleEl.focus(); return; }
    if (title.length > 60) { timelineShowNotice('标题请控制在 60 字以内', true); return; }
    if (content.length > 500) { timelineShowNotice('正文请控制在 500 字以内', true); return; }
    var nowIso = new Date().toISOString();
    var arr = timelineRead();
    arr.push({ id: timelineNewId(), date: date, type: timelineIsType(type) ? type : 'event', title: title, content: content, source: 'user', created_at: nowIso, updated_at: nowIso });
    timelinePersist(arr);
    if (titleEl) titleEl.value = '';
    if (contentEl) contentEl.value = '';
    timelineState.notice = '已添加到时间轴（仅保存在你的记录中）';
    timelineState.error = '';
    timelineShowNotice(timelineState.notice, false);
    renderTimelineList();
    timelineCardRender(true);
    wrToast('已添加到时间轴');
  }

  function timelineHandleAction(action, el, e) {
    var id = el.getAttribute('data-wr-tl-id') || '';
    var mask = document.getElementById('wr-timeline-mask');
    if (action === 'edit') {
      timelineState.editingId = id;
      timelineShowNotice('', false);
      renderTimelineList();
      return;
    }
    if (action === 'cancel') {
      timelineState.editingId = '';
      renderTimelineList();
      return;
    }
    if (action === 'save') {
      var row = el.closest ? el.closest('.wr-timeline-item') : null;
      if (!row) return;
      var dateIn = row.querySelector('[data-wr-tl-edit="date"]');
      var typeIn = row.querySelector('[data-wr-tl-edit="type"]');
      var titleIn = row.querySelector('[data-wr-tl-edit="title"]');
      var contentIn = row.querySelector('[data-wr-tl-edit="content"]');
      var date = String(dateIn && dateIn.value || '');
      var title = String(titleIn && titleIn.value || '').replace(/\s+/g, ' ').trim();
      var content = String(contentIn && contentIn.value || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { timelineShowNotice('请选择有效日期（YYYY-MM-DD）', true); return; }
      if (!title) { timelineShowNotice('标题不能为空', true); return; }
      if (title.length > 60) { timelineShowNotice('标题请控制在 60 字以内', true); return; }
      if (content.length > 500) { timelineShowNotice('正文请控制在 500 字以内', true); return; }
      var arr = timelineRead();
      var changed = false;
      arr = arr.map(function (x) {
        if (x.id !== id) return x;
        changed = true;
        return Object.assign({}, x, {
          date: date,
          type: timelineIsType(typeIn && typeIn.value) ? typeIn.value : x.type,
          title: title,
          content: content,
          updated_at: new Date().toISOString()
        });
      });
      if (!changed) { timelineShowNotice('这条记录已不存在', true); return; }
      timelinePersist(arr);
      timelineState.editingId = '';
      timelineState.notice = '已保存修改';
      timelineState.error = '';
      timelineShowNotice(timelineState.notice, false);
      renderTimelineList();
      timelineCardRender(true);
      wrToast('时间轴记录已保存');
      return;
    }
    if (action === 'delete') {
      var all = timelineRead();
      var target = null;
      for (var i = 0; i < all.length; i++) if (all[i].id === id) { target = all[i]; break; }
      if (!target) { renderTimelineList(); return; }
      if (!window.confirm('确定删除这条时间轴记录吗？\n\n「' + target.title + '」\n\n删除后不可恢复，不会影响其他数据。')) return;
      timelinePersist(all.filter(function (x) { return x.id !== id; }));
      if (timelineState.editingId === id) timelineState.editingId = '';
      timelineState.notice = '已删除该条时间轴记录';
      timelineState.error = '';
      timelineShowNotice(timelineState.notice, false);
      renderTimelineList();
      timelineCardRender(true);
      wrToast('已删除该条记录');
    }
  }

  function timelineExport() {
    var list = timelineFiltered();
    var payload = {
      exported_at: new Date().toISOString(),
      app: '个人智慧平台',
      note: '仅包含当前筛选显示的时间轴记录；由用户主动导出到本机',
      count: list.length,
      records: list
    };
    try {
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'wisdom-timeline-' + timelineTodayKey() + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (_) {} }, 1500);
      timelineShowNotice('已导出 ' + list.length + ' 条记录为 JSON（仅下载到本机，不会上传）', false);
      wrToast('已导出时间轴 JSON（仅本机下载）');
    } catch (_) { timelineShowNotice('导出失败，请重试', true); }
  }

  function timelineExportText() {
    var list = timelineFiltered();
    var lines = ['个人智慧平台 · 人生时间轴', '导出时间：' + new Date().toISOString(), '说明：仅包含当前筛选显示的时间轴记录；由用户主动导出到本机', ''];
    if (!list.length) lines.push('（当前筛选下没有记录）');
    list.forEach(function (e) {
      lines.push('[' + e.date + '] ' + timelineTypeLabel(e.type) + ' · ' + e.title);
      if (e.content) lines.push(e.content);
      lines.push('');
    });
    try {
      var blob = new Blob([lines.join('\r\n')], { type: 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'wisdom-timeline-' + timelineTodayKey() + '.txt';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (_) {} }, 1500);
      timelineShowNotice('已导出 ' + list.length + ' 条记录为文本（仅下载到本机，不会上传）', false);
      wrToast('已导出时间轴文本（仅本机下载）');
    } catch (_) { timelineShowNotice('导出失败，请重试', true); }
  }

  (function bindTimelineEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-timeline-open-btn')) {
        e.preventDefault(); e.stopPropagation();
        openTimelineModal();
        return;
      }
      var mask = document.getElementById('wr-timeline-mask');
      if (!mask || !mask.contains(t)) return;
      if (t.closest('#wr-tl-add')) {
        e.preventDefault(); e.stopPropagation();
        timelineAddFromForm();
        return;
      }
      if (t.closest('#wr-tl-export')) {
        e.preventDefault(); e.stopPropagation();
        timelineExport();
        return;
      }
      if (t.closest('#wr-tl-export-txt')) {
        e.preventDefault(); e.stopPropagation();
        timelineExportText();
        return;
      }
      var filterBtn = t.closest('[data-wr-tl-filter]');
      if (filterBtn) {
        e.preventDefault(); e.stopPropagation();
        timelineState.filterType = filterBtn.getAttribute('data-wr-tl-filter') || 'all';
        renderTimelineList();
        return;
      }
      var actBtn = t.closest('[data-wr-tl-action]');
      if (actBtn) {
        e.preventDefault(); e.stopPropagation();
        timelineHandleAction(actBtn.getAttribute('data-wr-tl-action'), actBtn, e);
      }
    }, true);
    document.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || t.id !== 'wr-tl-search') return;
      timelineState.search = String(t.value || '');
      renderTimelineList();
    });
  })();

  /* ======================================================================
     通知偏好与主动通知（默认关闭；类型/时间/频率/免打扰；可关闭同类；不重复已忽略）
     ====================================================================== */
  var NOTIFY_PREFS_KEY = 'wisdom_notify_prefs_v1';
  var NOTIFY_TYPES = [
    { key: 'morning', label: '晨间概览', icon: '☀️', hasTime: true, defaultTime: '08:00', defaultEnabled: true, desc: '到点汇总今天的待办、课表与天气' },
    { key: 'evening', label: '晚间回顾', icon: '🌙', hasTime: true, defaultTime: '21:30', defaultEnabled: true, desc: '汇总今天完成与未完成的待办' },
    { key: 'weekly', label: '每周回顾（周一）', icon: '📊', hasTime: true, defaultTime: '09:00', defaultEnabled: true, desc: '周一提醒查看上周本地周报' },
    { key: 'insights', label: '小智洞察', icon: '💡', hasTime: true, defaultTime: '12:30', defaultEnabled: false, desc: '有数据依据的洞察才提醒' },
    { key: 'dueReminders', label: '到点提醒（待办/服药/课表/睡前）', icon: '⏰', hasTime: false, defaultEnabled: true, desc: '沿用原有提前 3 分钟提醒，可在此关闭' }
  ];
  var notifyRuntime = { version: 0, shown: {} };

  function notifyDefaultPrefs() {
    return {
      masterEnabled: false,
      types: {
        morning: { enabled: true, time: '08:00' },
        evening: { enabled: true, time: '21:30' },
        weekly: { enabled: true, time: '09:00' },
        insights: { enabled: false, time: '12:30', frequency: 'daily' },
        dueReminders: { enabled: true }
      },
      quietHours: { enabled: true, start: '22:00', end: '07:30' },
      lastSent: {},
      ignored: {}
    };
  }
  function notifyValidHHMM(s) {
    var m = /^(\d{2}):(\d{2})$/.exec(String(s || ''));
    if (!m) return false;
    var h = Number(m[1]), mm = Number(m[2]);
    return h >= 0 && h <= 23 && mm >= 0 && mm <= 59;
  }
  function notifyReadPrefs() {
    var def = notifyDefaultPrefs();
    try {
      var raw = localStorage.getItem(NOTIFY_PREFS_KEY);
      if (!raw) return def;
      var p = JSON.parse(raw);
      if (!p || typeof p !== 'object' || Array.isArray(p)) return def;
      var out = notifyDefaultPrefs();
      out.masterEnabled = p.masterEnabled === true;
      NOTIFY_TYPES.forEach(function (t) {
        var cur = p.types && typeof p.types === 'object' ? p.types[t.key] : null;
        if (cur && typeof cur === 'object') {
          out.types[t.key].enabled = typeof cur.enabled === 'boolean' ? cur.enabled : t.defaultEnabled;
          if (t.hasTime && notifyValidHHMM(cur.time)) out.types[t.key].time = cur.time;
          if (t.key === 'insights') out.types.insights.frequency = cur.frequency === 'weekly' ? 'weekly' : 'daily';
        } else {
          out.types[t.key].enabled = t.defaultEnabled;
          if (t.hasTime) out.types[t.key].time = t.defaultTime;
        }
      });
      // 兼容未写出的默认启用项：dueReminders 默认 true
      if (p.types && typeof p.types === 'object' && p.types.dueReminders && typeof p.types.dueReminders.enabled === 'boolean') {
        out.types.dueReminders.enabled = p.types.dueReminders.enabled;
      }
      var q = p.quietHours && typeof p.quietHours === 'object' ? p.quietHours : {};
      out.quietHours.enabled = q.enabled !== false;
      if (notifyValidHHMM(q.start)) out.quietHours.start = q.start;
      if (notifyValidHHMM(q.end)) out.quietHours.end = q.end;
      out.lastSent = p.lastSent && typeof p.lastSent === 'object' && !Array.isArray(p.lastSent) ? p.lastSent : {};
      out.ignored = p.ignored && typeof p.ignored === 'object' && !Array.isArray(p.ignored) ? p.ignored : {};
      return out;
    } catch (_) { return def; }
  }
  function notifyWritePrefs(p) {
    try { localStorage.setItem(NOTIFY_PREFS_KEY, JSON.stringify(p || {})); } catch (_) {}
  }
  function notifyHHMMToMin(s) {
    var m = /^(\d{2}):(\d{2})$/.exec(String(s || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
  }
  function notifyDateKey(now) { return occDateKey(now || new Date()); }
  function notifyWeekKey(now) {
    var r = reportRange('week', now || new Date());
    return r.start;
  }
  function notifyPeriodKey(type, now) {
    var prefs = notifyReadPrefs();
    if (type === 'weekly') return notifyWeekKey(now);
    if (type === 'insights') return prefs.types.insights.frequency === 'weekly' ? notifyWeekKey(now) : notifyDateKey(now);
    return notifyDateKey(now);
  }
  function notifyInQuietHours(prefs, now) {
    var q = prefs.quietHours || {};
    if (q.enabled === false) return false;
    var cur = now.getHours() * 60 + now.getMinutes();
    var start = notifyHHMMToMin(q.start || '22:00');
    var end = notifyHHMMToMin(q.end || '07:30');
    if (start === end) return false;
    if (start < end) return cur >= start && cur < end;
    return cur >= start || cur < end; // 跨天（如 22:00–07:30）
  }
  function notifyPermissionText() {
    if (!('Notification' in window)) return '当前浏览器不支持系统通知，仅使用页内提醒。';
    var perm = Notification.permission;
    if (perm === 'granted') return '系统通知已开启（到点提醒可在系统通知中出现）。';
    if (perm === 'denied') return '系统通知权限已被拒绝：仅使用页内提醒，不影响其他功能；可在浏览器站点设置中重新允许。';
    return '系统通知尚未授权（仅页内提醒）；需要时点击右侧按钮授权，即使拒绝也不影响页内提醒。';
  }
  function notifyBodyForType(type, st, now) {
    if (type === 'morning') {
      var snap = loopMorningSnapshot(st, now);
      var parts = snap.summaryParts.length ? snap.summaryParts.join(' · ') : '今天还没有待办、课表或天气记录';
      return parts + (snap.top ? ('。最重要的一项：' + snap.top.text) : '');
    }
    if (type === 'evening') {
      var done = loopCompletedToday(st, now);
      var pending = loopPendingTodayTasks(st, now);
      if (!done.length && !pending.length) return '今天还没有待办记录；可以休息一下，或记录一件今天完成的小事。';
      return '今天完成了 ' + done.length + ' 项待办，' + (pending.length ? ('还有 ' + pending.length + ' 项未完成，可按你的节奏移到明天、保留或删除。') : '没有未完成的待办。');
    }
    if (type === 'weekly') {
      var hist = reportTrackTaskCompletion(st, now.getTime());
      var stats = computeReportStats(st, 'week', now, hist).stats;
      var tasks = stats.filter(function (x) { return x.key === 'tasks'; })[0];
      var sleep = stats.filter(function (x) { return x.key === 'sleep'; })[0];
      var partsW = [];
      if (tasks) partsW.push('待办：' + tasks.value);
      if (sleep) partsW.push('睡眠：' + sleep.value);
      return '上周/本周回顾已生成：' + (partsW.length ? partsW.join('；') : '暂无记录') + '。打开「回顾与报告」查看详情。';
    }
    if (type === 'insights') {
      var built = buildInsightCandidates(st, insightReadTaskHistory(), now.getTime());
      if (!built.list.length) return '';
      var top = built.list[0];
      return top.title + '：' + top.text + '（依据：' + (top.evidence && top.evidence[0] ? top.evidence[0] : '你的真实记录') + '）';
    }
    return '';
  }
  function notifyComputeDue(st, prefs, now) {
    var out = [];
    if (!prefs.masterEnabled) return out;
    if (notifyInQuietHours(prefs, now)) return out;
    try {
      if (typeof window.__wrReminderSuppressed === 'function' && window.__wrReminderSuppressed()) return out;
      if (typeof window.__wrReminderHold === 'function' && window.__wrReminderHold()) return out;
    } catch (_) {}
    var curMin = now.getHours() * 60 + now.getMinutes();
    NOTIFY_TYPES.forEach(function (t) {
      if (t.key === 'dueReminders') return;
      var cfg = prefs.types[t.key];
      if (!cfg || cfg.enabled !== true) return;
      try {
        if (typeof window.__wrReminderSuggestionAllowed === 'function' && !window.__wrReminderSuggestionAllowed(t.key, now)) return;
      } catch (_) {}
      if (t.hasTime) {
        if (!notifyValidHHMM(cfg.time)) return;
        if (curMin < notifyHHMMToMin(cfg.time)) return;
      }
      if (t.key === 'weekly' && now.getDay() !== 1) return;
      var period = notifyPeriodKey(t.key, now);
      if (prefs.lastSent[t.key] === period) return;
      if (prefs.ignored[t.key] === period) return;
      var body = notifyBodyForType(t.key, st, now);
      if (!body) return;
      out.push({ type: t.key, period: period, icon: t.icon, title: t.label, body: body });
    });
    return out;
  }
  function notifyDismissRuntime(type) {
    try { delete notifyRuntime.shown[type]; } catch (_) {}
  }
  function renderProactiveNotifications(force) {
    try {
      try {
        if (typeof window.__wrReminderSuppressed === 'function' && window.__wrReminderSuppressed()) { var pe = document.getElementById('wr-proactive-notify'); if (pe) pe.remove(); return; }
        if (typeof window.__wrReminderHold === 'function' && window.__wrReminderHold()) return;
      } catch (_) {}
      var view = document.getElementById('view-today');
      var hero = view ? view.querySelector('.hero-grid') : null;
      var existing = document.getElementById('wr-proactive-notify');
      if (!hero) { if (existing) existing.remove(); return; }
      var now = new Date();
      var st = getStateSafe() || {};
      var prefs = notifyReadPrefs();
      // 清理跨周期的会话展示
      Object.keys(notifyRuntime.shown).forEach(function (type) {
        var item = notifyRuntime.shown[type];
        if (!item || item.period !== notifyPeriodKey(type, now)) delete notifyRuntime.shown[type];
      });
      var due = notifyComputeDue(st, prefs, now);
      var changed = false;
      due.forEach(function (n) {
        if (notifyRuntime.shown[n.type]) return;
        notifyRuntime.shown[n.type] = n;
        prefs.lastSent[n.type] = n.period;
        changed = true;
      });
      if (changed) notifyWritePrefs(prefs);
      var shownList = Object.keys(notifyRuntime.shown).map(function (k) { return notifyRuntime.shown[k]; });
      if (!shownList.length) { if (existing) existing.remove(); return; }
      var adviceEl = document.getElementById('wr-daily-advice');
      var anchor = hero;
      var sig = [notifyRuntime.version, JSON.stringify(shownList)].join('|');
      if (!force && existing && existing.isConnected && existing.dataset.wrNotifySig === sig) return;
      var el = existing || document.createElement('section');
      el.id = 'wr-proactive-notify';
      el.className = 'wr-proactive-notify';
      el.dataset.wrNotifySig = sig;
      el.setAttribute('aria-label', '页内通知');
      el.innerHTML = shownList.map(function (n) {
        var ignoreLabel = n.type === 'weekly' ? '本期不再提醒' : '今天不再提醒';
        return '<div class="glass-card wr-notify-item" data-wr-notify-type="' + wrEsc(n.type) + '">' +
          '<div class="wr-notify-item-head"><span class="wr-notify-item-icon" aria-hidden="true">' + wrEsc(n.icon) + '</span><span class="wr-notify-item-title">' + wrEsc(n.title) + '</span><span class="wr-notify-item-sub">页内提醒 · 仅本机</span></div>' +
          '<div class="wr-notify-item-body">' + wrEsc(n.body) + '</div>' +
          '<div class="wr-notify-item-actions">' +
            '<button type="button" class="mini-chip-btn wr-notify-btn" data-wr-notify-action="dismiss" data-wr-notify-type="' + wrEsc(n.type) + '">知道了</button>' +
            '<button type="button" class="mini-chip-btn wr-notify-btn" data-wr-notify-action="ignore" data-wr-notify-type="' + wrEsc(n.type) + '">' + ignoreLabel + '</button>' +
            '<button type="button" class="mini-chip-btn wr-notify-btn" data-wr-notify-action="disable" data-wr-notify-type="' + wrEsc(n.type) + '">关闭同类提醒</button>' +
          '</div>' +
        '</div>';
      }).join('');
      if (!existing || !el.isConnected) {
        hero.insertAdjacentElement('afterend', el);
      }
    } catch (_) {}
  }
  function checkProactiveNotifications() {
    try { renderProactiveNotifications(true); } catch (_) {}
  }

  function notifySettingsHtml() {
    var prefs = notifyReadPrefs();
    var rows = NOTIFY_TYPES.map(function (t) {
      var cfg = prefs.types[t.key] || {};
      var timeHtml = t.hasTime
        ? '<input type="time" class="wr-auth-input wr-notify-time" data-wr-notify-time="' + t.key + '" value="' + wrEsc(cfg.time || t.defaultTime) + '" aria-label="' + wrEsc(t.label) + ' 提醒时间">'
        : '';
      var freqHtml = t.key === 'insights'
        ? '<select class="wr-auth-input wr-notify-freq" id="wr-notify-insight-freq" aria-label="洞察提醒频率"><option value="daily"' + ((cfg.frequency || 'daily') === 'daily' ? ' selected' : '') + '>每天一次</option><option value="weekly"' + (cfg.frequency === 'weekly' ? ' selected' : '') + '>每周一次</option></select>'
        : '';
      return '<div class="wr-notify-setting-row" data-wr-notify-row="' + t.key + '">' +
        '<label class="wr-notify-setting-main"><input type="checkbox" data-wr-notify-type="' + t.key + '"' + (cfg.enabled ? ' checked' : '') + '><span class="wr-notify-setting-title">' + wrEsc(t.icon + ' ' + t.label) + '</span><span class="wr-notify-setting-desc">' + wrEsc(t.desc) + '</span></label>' +
        '<div class="wr-notify-setting-extra">' + timeHtml + freqHtml + '</div>' +
      '</div>';
    }).join('');
    var q = prefs.quietHours || {};
    return '<div class="wr-notify-master-row"><label class="wr-notify-master-label"><input type="checkbox" id="wr-notify-master"' + (prefs.masterEnabled ? ' checked' : '') + '> 开启主动通知（默认关闭；仅在打开页面时显示页内提醒，不发送后台推送）</label></div>' +
      '<div class="wr-notify-settings-list">' + rows + '</div>' +
      '<div class="wr-notify-quiet-row">' +
        '<label class="wr-notify-quiet-label"><input type="checkbox" id="wr-notify-quiet-enabled"' + (q.enabled !== false ? ' checked' : '') + '> 免打扰时段</label>' +
        '<input type="time" class="wr-auth-input wr-notify-quiet-input" id="wr-notify-quiet-start" value="' + wrEsc(q.start || '22:00') + '" aria-label="免打扰开始时间">' +
        '<span class="wr-notify-quiet-sep">至</span>' +
        '<input type="time" class="wr-auth-input wr-notify-quiet-input" id="wr-notify-quiet-end" value="' + wrEsc(q.end || '07:30') + '" aria-label="免打扰结束时间">' +
        '<span class="wr-notify-quiet-note">支持跨天（如 22:00–07:30），期间不显示主动通知</span>' +
      '</div>' +
      '<div class="wr-notify-perm-row">' +
        '<span class="wr-notify-perm-status" id="wr-notify-perm-status">' + wrEsc(notifyPermissionText()) + '</span>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-notify-perm-btn">开启系统通知</button>' +
      '</div>' +
      '<div class="wr-notify-note">主动通知默认关闭；不会重复通知已经忽略的内容；每类通知都可在卡片上直接「关闭同类提醒」。所有偏好仅保存在本机。</div>' +
      '<div class="wr-report-actions">' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-notify-reset">恢复默认（主动通知关闭）</button>' +
        '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-notify-close-btn">关闭</button>' +
      '</div>';
  }
  function refreshNotifySettingsBody() {
    var mask = document.getElementById('wr-notify-mask');
    if (!mask) return;
    var bodyEl = mask.querySelector('#wr-notify-content');
    if (bodyEl) bodyEl.innerHTML = notifySettingsHtml();
  }
  function openNotifySettingsModal() {
    var old = document.getElementById('wr-notify-mask');
    if (old) old.remove();
    var mask = document.createElement('div');
    mask.id = 'wr-notify-mask';
    mask.className = 'wr-auth-mask';
    mask.innerHTML =
      '<div class="wr-auth-card glass-card wr-notify-modal" role="dialog" aria-modal="true" aria-label="通知偏好">' +
        '<div class="wr-auth-head"><div><div class="wr-auth-title">🔔 通知偏好</div><div class="wr-auth-sub">主动通知默认关闭；类型、时间、频率与免打扰都由你决定</div></div><button type="button" class="wr-auth-close" id="wr-notify-x" aria-label="关闭">×</button></div>' +
        '<div class="wr-notify-content" id="wr-notify-content">' + notifySettingsHtml() + '</div>' +
      '</div>';
    document.body.appendChild(mask);
    function close() { if (mask.parentNode) mask.remove(); }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.querySelector('#wr-notify-x').addEventListener('click', close);
    mask.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-notify-close-btn')) { close(); return; }
      if (t.closest('#wr-notify-reset')) {
        notifyWritePrefs(notifyDefaultPrefs());
        notifyRuntime.shown = {};
        notifyRuntime.version++;
        refreshNotifySettingsBody();
        renderProactiveNotifications(true);
        wrToast('已恢复默认通知设置（主动通知关闭）');
        return;
      }
      if (t.closest('#wr-notify-perm-btn')) {
        try { requestReminderPermission(); } catch (_) {}
        setTimeout(function () {
          var s = document.getElementById('wr-notify-perm-status');
          if (s) s.textContent = notifyPermissionText();
        }, 500);
      }
    });
    mask.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.getAttribute) return;
      var prefs = notifyReadPrefs();
      if (t.id === 'wr-notify-master') {
        prefs.masterEnabled = !!t.checked;
        notifyWritePrefs(prefs);
        notifyRuntime.version++;
        if (prefs.masterEnabled) renderProactiveNotifications(true);
        else { notifyRuntime.shown = {}; renderProactiveNotifications(true); }
        wrToast(prefs.masterEnabled ? '已开启主动通知（仅页内提醒，遵守免打扰时段）' : '已关闭主动通知（不再显示主动提醒）');
        return;
      }
      if (t.id === 'wr-notify-quiet-enabled') {
        prefs.quietHours.enabled = !!t.checked;
        notifyWritePrefs(prefs);
        notifyRuntime.version++;
        renderProactiveNotifications(true);
        return;
      }
      if (t.id === 'wr-notify-quiet-start' || t.id === 'wr-notify-quiet-end') {
        if (!notifyValidHHMM(t.value)) return;
        if (t.id === 'wr-notify-quiet-start') prefs.quietHours.start = t.value;
        else prefs.quietHours.end = t.value;
        notifyWritePrefs(prefs);
        notifyRuntime.version++;
        renderProactiveNotifications(true);
        return;
      }
      if (t.id === 'wr-notify-insight-freq') {
        prefs.types.insights.frequency = t.value === 'weekly' ? 'weekly' : 'daily';
        notifyWritePrefs(prefs);
        notifyRuntime.version++;
        renderProactiveNotifications(true);
        return;
      }
      var typeKey = t.getAttribute('data-wr-notify-type');
      if (typeKey && prefs.types[typeKey]) {
        prefs.types[typeKey].enabled = !!t.checked;
        notifyWritePrefs(prefs);
        notifyRuntime.version++;
        if (!t.checked) notifyDismissRuntime(typeKey);
        renderProactiveNotifications(true);
        wrToast((t.checked ? '已开启「' : '已关闭「') + (NOTIFY_TYPES.filter(function (x) { return x.key === typeKey; })[0] || {}).label + '」');
        return;
      }
      var timeKey = t.getAttribute('data-wr-notify-time');
      if (timeKey && prefs.types[timeKey]) {
        if (!notifyValidHHMM(t.value)) { wrToast('时间格式不正确'); return; }
        prefs.types[timeKey].time = t.value;
        notifyWritePrefs(prefs);
        notifyRuntime.version++;
        renderProactiveNotifications(true);
      }
    });
  }

  (function bindNotifyEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-notify-settings-btn')) {
        e.preventDefault(); e.stopPropagation();
        openNotifySettingsModal();
        return;
      }
      var box = document.getElementById('wr-proactive-notify');
      if (box && box.contains(t)) {
        var btn = t.closest('[data-wr-notify-action]');
        if (!btn) return;
        e.preventDefault(); e.stopPropagation();
        var action = btn.getAttribute('data-wr-notify-action');
        var type = btn.getAttribute('data-wr-notify-type') || '';
        var prefs = notifyReadPrefs();
        var now = new Date();
        if (action === 'dismiss') {
          try { if (typeof window.__wrReminderFeedback === 'function') window.__wrReminderFeedback(type, 'dismiss'); } catch (_) {}
          notifyDismissRuntime(type);
          notifyRuntime.version++;
          renderProactiveNotifications(true);
          return;
        }
        if (action === 'ignore') {
          try { if (typeof window.__wrReminderFeedback === 'function') window.__wrReminderFeedback(type, 'ignore'); } catch (_) {}
          prefs.ignored[type] = notifyPeriodKey(type, now);
          notifyWritePrefs(prefs);
          notifyDismissRuntime(type);
          notifyRuntime.version++;
          renderProactiveNotifications(true);
          wrToast(type === 'weekly' ? '本期不再提醒这类内容' : '今天不再提醒这类内容');
          return;
        }
        if (action === 'disable') {
          if (prefs.types[type]) prefs.types[type].enabled = false;
          notifyWritePrefs(prefs);
          notifyDismissRuntime(type);
          notifyRuntime.version++;
          renderProactiveNotifications(true);
          wrToast('已关闭此类提醒，可在设置「通知偏好」中重新开启');
        }
      }
    }, true);
  })();

  function initProactiveNotifyScheduler() {
    try {
      setTimeout(function () { try { checkProactiveNotifications(); } catch (_) {} }, 1600);
      setInterval(function () { try { checkProactiveNotifications(); } catch (_) {} }, 60000);
    } catch (_) {}
  }

  /* ======================================================================
     完整主题（浮光/森屿/海盐/暮霞/星夜/极简）+ 本地壁纸
     ====================================================================== */
  var FULL_THEME_KEY = 'wisdom_full_theme_v1';
  var WALLPAPER_KEY = 'wisdom_wallpaper_v1';
  var FULL_THEMES = [
    { key: 'fuguang', label: '浮光', desc: '纯净通透的液态玻璃（默认）' },
    { key: 'senyu', label: '森屿', desc: '自然松绿、治愈安静' },
    { key: 'haiyan', label: '海盐', desc: '清凉蓝白、清爽通透' },
    { key: 'muxia', label: '暮霞', desc: '日落暖色、柔和浪漫' },
    { key: 'xingye', label: '星夜', desc: '深色星空、静谧专注' },
    { key: 'jijian', label: '极简', desc: '黑白克制、商务利落' }
  ];
  function normalizeFullTheme(v) {
    var s = String(v == null ? '' : v).trim().toLowerCase();
    for (var i = 0; i < FULL_THEMES.length; i++) if (FULL_THEMES[i].key === s) return s;
    return 'fuguang';
  }
  function fullThemeLabel(key) {
    var k = normalizeFullTheme(key);
    for (var i = 0; i < FULL_THEMES.length; i++) if (FULL_THEMES[i].key === k) return FULL_THEMES[i].label;
    return '浮光';
  }
  function readFullTheme() {
    try { return normalizeFullTheme(localStorage.getItem(FULL_THEME_KEY)); } catch (_) { return 'fuguang'; }
  }
  function applyFullTheme() {
    try {
      var t = readFullTheme();
      if (t === 'fuguang') document.body.removeAttribute('data-wr-theme');
      else document.body.setAttribute('data-wr-theme', t);
    } catch (_) {}
  }
  function writeFullTheme(key) {
    var t = normalizeFullTheme(key);
    try { localStorage.setItem(FULL_THEME_KEY, t); } catch (_) {}
    try {
      var st = D.loadState() || {};
      if (t === 'fuguang') delete st.fullTheme;
      else st.fullTheme = t;
      D.saveState(st);
    } catch (_) {}
    applyFullTheme();
    updateFullThemeUi();
    return t;
  }
  function hydrateFullThemeFromState() {
    try {
      if (localStorage.getItem(FULL_THEME_KEY) != null) return;
      var raw = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}');
      var t = normalizeFullTheme(raw && raw.fullTheme);
      localStorage.setItem(FULL_THEME_KEY, t);
    } catch (_) {}
  }
  function updateFullThemeUi() {
    var cur = readFullTheme();
    var btns = document.querySelectorAll('[data-wr-full-theme]');
    for (var i = 0; i < btns.length; i++) {
      var on = normalizeFullTheme(btns[i].getAttribute('data-wr-full-theme')) === cur;
      btns[i].classList.toggle('active', on);
      btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var sub = document.getElementById('wr-full-theme-sub');
    if (sub) sub.textContent = '当前：' + fullThemeLabel(cur) + ' · 切换主题不会修改你的业务记录';
    var clearBtn = document.getElementById('wr-wallpaper-clear');
    if (clearBtn) {
      var hasWp = false;
      var rawWp = null;
      try { rawWp = localStorage.getItem(WALLPAPER_KEY); } catch (_) {}
      hasWp = !!rawWp;
      clearBtn.style.display = hasWp ? '' : 'none';
      clearBtn.disabled = !hasWp;
    }
  }
  function fullThemeRowHtml() {
    var chips = FULL_THEMES.map(function (t) {
      return '<button type="button" class="glass-btn wr-theme-chip" data-wr-full-theme="' + wrEsc(t.key) + '" title="' + wrEsc(t.desc) + '" aria-pressed="false">' + wrEsc(t.label) + '</button>';
    }).join('');
    return '<div class="setting-row" style="flex-wrap:wrap;gap:8px;">' +
      '<div class="setting-text" style="flex:1;min-width:160px;">' +
        '<div class="setting-title">🎨 界面主题与壁纸</div>' +
        '<div class="setting-sub" id="wr-full-theme-sub">当前：浮光 · 切换主题不会修改你的业务记录</div>' +
      '</div>' +
      '<div class="wr-theme-controls">' +
        '<div class="wr-theme-chips" role="group" aria-label="界面主题">' + chips + '</div>' +
        '<div class="wr-wallpaper-actions">' +
          '<input type="file" id="wr-wallpaper-file" accept="image/*" style="display:none;">' +
          '<button type="button" class="glass-btn wr-theme-action-btn" id="wr-wallpaper-pick">上传本地壁纸</button>' +
          '<button type="button" class="glass-btn wr-theme-action-btn" id="wr-wallpaper-clear" style="display:none;">清除壁纸</button>' +
        '</div>' +
        '<div class="wr-theme-note">主题提供完整的背景、卡片、文字、边框与状态色；壁纸仅保存在本机浏览器，不会上传云端，可随时清除。</div>' +
      '</div>' +
    '</div>';
  }
  var wallpaperLoadToken = 0;
  function applyWallpaperFromStorage() {
    try {
      var dataUrl = '';
      try { dataUrl = localStorage.getItem(WALLPAPER_KEY) || ''; } catch (_) {}
      var layer = document.getElementById('wr-wallpaper-layer');
      var drop = function () {
        var cur = document.getElementById('wr-wallpaper-layer');
        if (cur) cur.remove();
        document.documentElement.classList.remove('wr-has-wallpaper');
      };
      if (!dataUrl || dataUrl.indexOf('data:image/') !== 0) { drop(); return; }
      // 真正解码校验：损坏/无法解析的本地图片不再显示破图，直接回退到主题背景（保留原值，可手动清除或重新上传）
      var token = ++wallpaperLoadToken;
      var probe = new Image();
      probe.onload = function () {
        if (token !== wallpaperLoadToken) return;
        try {
          if (!probe.naturalWidth || !probe.naturalHeight) { drop(); return; }
          var el = document.getElementById('wr-wallpaper-layer');
          if (!el) {
            el = document.createElement('div');
            el.id = 'wr-wallpaper-layer';
            el.setAttribute('aria-hidden', 'true');
            document.body.appendChild(el);
          }
          el.style.backgroundImage = 'url("' + dataUrl.replace(/"/g, '%22') + '")';
          document.documentElement.classList.add('wr-has-wallpaper');
        } catch (_) { drop(); }
      };
      probe.onerror = function () {
        if (token !== wallpaperLoadToken) return;
        drop();
      };
      probe.src = dataUrl;
    } catch (_) {}
  }
  function setWallpaperFromFile(file) {
    if (!file) return;
    if (!/^image\//.test(String(file.type || ''))) { wrToast('请选择图片文件作为壁纸'); return; }
    if (file.size > 2.5 * 1024 * 1024) { wrToast('壁纸图片请控制在 2.5MB 以内'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var dataUrl = String(reader.result || '');
        if (dataUrl.indexOf('data:image/') !== 0) { wrToast('读取图片失败，请换一张重试'); return; }
        // 保存前先解码校验，损坏图片不写入本地壁纸
        var probeImg = new Image();
        probeImg.onload = function () {
          try {
            if (!probeImg.naturalWidth || !probeImg.naturalHeight) { wrToast('图片无法解码，未保存为壁纸'); return; }
            localStorage.setItem(WALLPAPER_KEY, dataUrl);
            applyWallpaperFromStorage();
            updateFullThemeUi();
            wrToast('壁纸已应用（仅保存在本机，可随时清除）');
          } catch (_) { wrToast('壁纸保存失败，可能本机存储空间不足'); }
        };
        probeImg.onerror = function () { wrToast('图片无法解码，未保存为壁纸'); };
        probeImg.src = dataUrl;
      } catch (_) { wrToast('读取图片失败，请重试'); }
    };
    reader.onerror = function () { wrToast('读取图片失败，请重试'); };
    reader.readAsDataURL(file);
  }

  (function bindFullThemeEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var chip = t.closest('[data-wr-full-theme]');
      if (chip) {
        e.preventDefault(); e.stopPropagation();
        var next = writeFullTheme(chip.getAttribute('data-wr-full-theme') || 'fuguang');
        wrToast('已切换主题：' + fullThemeLabel(next) + '（不影响你的记录）');
        return;
      }
      if (t.closest('#wr-wallpaper-pick')) {
        e.preventDefault(); e.stopPropagation();
        var inp = document.getElementById('wr-wallpaper-file');
        if (inp) inp.click();
        return;
      }
      if (t.closest('#wr-wallpaper-clear')) {
        e.preventDefault(); e.stopPropagation();
        try { localStorage.removeItem(WALLPAPER_KEY); } catch (_) {}
        applyWallpaperFromStorage();
        updateFullThemeUi();
        wrToast('已清除本地壁纸');
      }
    }, true);
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (t && t.id === 'wr-wallpaper-file' && t.files && t.files[0]) {
        setWallpaperFromFile(t.files[0]);
        try { t.value = ''; } catch (_) {}
      }
    });
  })();

  /* ======================================================================
     小黑成长与专属小屋（奖励现实行动；不按使用时长；无断签/降级）
     ====================================================================== */
  var XH_GROWTH_KEY = 'wisdom_xiaohei_growth_v1';
  var XH_DECOR_KEY = 'wisdom_xiaohei_decor_v1';
  var XH_HIDDEN_KEY = 'wisdom_pet_hidden_v1';
  var XH_QUIET_KEY = 'wisdom_xh_quiet_v1';
  var XH_CELEBRATE_MS = 2000;
  var XH_LEVELS = [0, 10, 30, 60, 100, 150];
  var xhRuntime = { celebrateUntil: 0, celebrateKey: '', celebrateTimer: null, bootAt: Date.now(), bootGrowthKey: '', bootGrowthTimer: null };
  var XH_DECOR_GROUPS = [
    { key: 'outfit', label: '服饰', items: [
      { id: 'leaf', label: '绿叶发饰', icon: '🍃', need: 0 },
      { id: 'scarf', label: '小围巾', icon: '🧣', need: 10 },
      { id: 'badge', label: '成长徽章', icon: '🏅', need: 30 }
    ] },
    { key: 'furniture', label: '家具', items: [
      { id: 'none', label: '简约小屋', icon: '🏠', need: 0 },
      { id: 'rug', label: '小地毯', icon: '🧶', need: 15 },
      { id: 'shelf', label: '小书架', icon: '📚', need: 40 },
      { id: 'lamp', label: '落地灯', icon: '🪔', need: 70 }
    ] },
    { key: 'memento', label: '纪念品', items: [
      { id: 'none', label: '暂无纪念品', icon: '✨', need: 0 },
      { id: 'star', label: '星星灯', icon: '🌟', need: 60 },
      { id: 'postcard', label: '纪念明信片', icon: '💌', need: 100 }
    ] }
  ];

  function xhReadGrowth() {
    try {
      var raw = localStorage.getItem(XH_GROWTH_KEY);
      var o = raw ? JSON.parse(raw) : {};
      return { maxExp: Math.max(0, Number(o && o.maxExp) || 0), baseline: Math.max(0, Number(o && o.baseline) || 0), updatedAt: (o && o.updatedAt) || null };
    } catch (_) { return { maxExp: 0, baseline: 0, updatedAt: null }; }
  }
  function xhWriteGrowth(g) {
    try { localStorage.setItem(XH_GROWTH_KEY, JSON.stringify(g || {})); } catch (_) {}
  }
  function xhReadDecor() {
    var def = { outfit: 'leaf', furniture: 'none', memento: 'none' };
    try {
      var raw = localStorage.getItem(XH_DECOR_KEY);
      var o = raw ? JSON.parse(raw) : {};
      XH_DECOR_GROUPS.forEach(function (grp) {
        var v = o && typeof o[grp.key] === 'string' ? o[grp.key] : def[grp.key];
        if (!grp.items.some(function (it) { return it.id === v; })) v = def[grp.key];
        def[grp.key] = v;
      });
      return def;
    } catch (_) { return def; }
  }
  function xhWriteDecor(d) {
    try { localStorage.setItem(XH_DECOR_KEY, JSON.stringify(d || {})); } catch (_) {}
  }
  function xhHidden() {
    try { return localStorage.getItem(XH_HIDDEN_KEY) === '1'; } catch (_) { return false; }
  }
  function xhQuietEnabled() {
    try { return localStorage.getItem(XH_QUIET_KEY) !== '0'; } catch (_) { return true; }
  }
  function xhWriteQuiet(on) {
    try {
      if (on) localStorage.removeItem(XH_QUIET_KEY);
      else localStorage.setItem(XH_QUIET_KEY, '0');
    } catch (_) {}
  }
  // 复用工作台已有「简洁模式」：只收起小黑的主动反馈与庆祝动作，不改场景优先级与设置本身
  function xhConciseOn() {
    try { return document.body.classList.contains('wr-wb-concise') || document.body.classList.contains('wb-concise'); } catch (_) { return false; }
  }
  function xhPetHiddenNow(st) {
    if (xhHidden()) return true;
    try {
      if (!st) st = getStateSafe() || {};
      return !!(st && st.pet && st.pet.hidden);
    } catch (_) { return false; }
  }
  // 专注状态：番茄钟（运行/暂停）与独立专注空间（运行/暂停）的合并视图；只读现有状态，不新增计时器
  function xhFocusState() {
    var running = false, paused = false;
    try {
      var pill = document.getElementById('pet-pomo-pill');
      if (pill && String(pill.textContent || '').trim()) running = true;
    } catch (_) {}
    try {
      var root = document.getElementById('pet-root');
      var ds = root && root.getAttribute('data-pet-pomo');
      if (ds === 'running') running = true;
      else if (ds === 'paused') paused = true;
    } catch (_) {}
    try {
      var raw = localStorage.getItem('wisdom_focus_active_v1');
      if (raw) {
        var a = JSON.parse(raw);
        if (a && typeof a === 'object' && a.id) {
          if (a.running === true) running = true;
          else paused = true;
        }
      }
    } catch (_) {}
    if (running) return 'running';
    if (paused) return 'paused';
    return '';
  }
  // 真实完成反馈：≤2 秒、单一定时器槽位；同一时刻只保留一次，不叠加不延长
  function xhStartCelebrate(key, ms) {
    try {
      if (xhPetHiddenNow()) return false;
      if (!xhQuietEnabled()) return false;
      if (xhConciseOn()) return false;
      if (xhFocusState()) return false;
      var now = Date.now();
      key = String(key == null ? '' : key);
      if (xhRuntime.celebrateUntil && now < xhRuntime.celebrateUntil - 300 && xhRuntime.celebrateKey && xhRuntime.celebrateKey !== key) return true;
      if (xhRuntime.celebrateKey === key && now < xhRuntime.celebrateUntil) return true;
      var dur = Math.max(600, Math.min(XH_CELEBRATE_MS, Number(ms) || XH_CELEBRATE_MS));
      xhRuntime.celebrateUntil = now + dur;
      xhRuntime.celebrateKey = key;
      if (xhRuntime.celebrateTimer) clearTimeout(xhRuntime.celebrateTimer);
      xhRuntime.celebrateTimer = setTimeout(function () {
        xhRuntime.celebrateTimer = null;
        xhRuntime.celebrateUntil = 0;
        xhRuntime.celebrateKey = '';
        try { applyXiaoheiGrowthAndScene(); } catch (_) {}
      }, dur);
      return true;
    } catch (_) { return false; }
  }
  // 待办完成必须带来新的真实成长（高水位之上）才反馈；撤销后再勾选不重复庆祝
  function xhRealCompletionAllowed(key) {
    if (typeof key === 'string' && key.indexOf('task:') === 0) {
      try {
        var cur = xhComputeExp(getStateSafe() || {}).exp;
        var prev = xhReadGrowth();
        var rel = Math.max(0, cur - (prev.baseline || 0));
        if (rel <= (prev.maxExp || 0)) return false;
      } catch (_) {}
    }
    return true;
  }
  function xhSyncPetScene() {
    try { if (window.__wrPetCtl && typeof window.__wrPetCtl.refresh === 'function') window.__wrPetCtl.refresh(); } catch (_) {}
    try { applyXiaoheiGrowthAndScene(); } catch (_) {}
    try { updateXhSettingsUi(); } catch (_) {}
  }
  function xhApplyAll() {
    try { if (window.__wrPetCtl && typeof window.__wrPetCtl.refresh === 'function') window.__wrPetCtl.refresh(); } catch (_) {}
    try { applyXiaoheiGrowthAndScene(); } catch (_) {}
    try { updateXhSettingsUi(); } catch (_) {}
  }
  function xhSetHidden(hidden) {
    try {
      if (hidden) localStorage.setItem(XH_HIDDEN_KEY, '1');
      else localStorage.removeItem(XH_HIDDEN_KEY);
    } catch (_) {}
    try {
      var st = D.loadState() || {};
      st.pet = st.pet || {};
      var changed = !!st.pet.hidden !== !!hidden;
      st.pet.hidden = !!hidden;
      if (changed) D.saveState(st);
    } catch (_) {}
    if (!hidden) {
      try { if (window.__wrPetCtl && typeof window.__wrPetCtl.restore === 'function') window.__wrPetCtl.restore(); } catch (_) {}
    }
    xhApplyAll();
  }
  window.__wrXiaoheiSetHidden = function (hidden) {
    try { xhSetHidden(!!hidden); return true; } catch (_) { return false; }
  };
  window.__wrXiaoheiIsHiddenNow = function () {
    try { return !!xhPetHiddenNow(); } catch (_) { return false; }
  };
  function updateXhSettingsUi() {
    try {
      var q = document.getElementById('wr-xh-quiet');
      if (q) q.checked = xhQuietEnabled();
      var btn = document.getElementById('wr-xh-settings-show');
      if (btn) {
        var hidden = xhPetHiddenNow();
        var txt = hidden ? '恢复显示小黑' : '小黑显示中';
        if (btn.textContent !== txt) btn.textContent = txt;
        if (btn.disabled !== !hidden) btn.disabled = !hidden;
        var aria = hidden ? 'false' : 'true';
        if (btn.getAttribute('aria-disabled') !== aria) btn.setAttribute('aria-disabled', aria);
      }
    } catch (_) {}
  }
  function xhComputeExp(st) {
    var hist = reportTrackTaskCompletion(st, Date.now());
    var tasksDone = Object.keys(hist).length;
    var stepsDone = 0;
    var plans = typeof goalPlansRead === 'function' ? goalPlansRead() : [];
    plans.forEach(function (p) { (p && p.phases || []).forEach(function (ph) { (ph.steps || []).forEach(function (stp) { if (stp && stp.done) stepsDone++; }); }); });
    var tl = timelineRead();
    var achievements = tl.filter(function (e) { return e.type === 'achievement'; }).length;
    var goals = tl.filter(function (e) { return e.type === 'goal'; }).length;
    var exp = tasksDone * 5 + stepsDone * 10 + achievements * 15 + goals * 10;
    return { exp: exp, tasksDone: tasksDone, stepsDone: stepsDone, achievements: achievements, goals: goals };
  }
  function xhLevelInfo(exp) {
    var lvl = 1;
    for (var i = 0; i < XH_LEVELS.length; i++) if (exp >= XH_LEVELS[i]) lvl = i + 1;
    var curBase = XH_LEVELS[lvl - 1] || 0;
    var next = lvl < XH_LEVELS.length ? XH_LEVELS[lvl] : null;
    var pct = next == null ? 100 : Math.max(0, Math.min(100, Math.round(((exp - curBase) / (next - curBase)) * 100)));
    return { level: lvl, currentBase: curBase, next: next, pct: pct };
  }
  function xhSyncGrowth(st) {
    var now = xhComputeExp(st || {});
    var prev = xhReadGrowth();
    var rel = Math.max(0, now.exp - (prev.baseline || 0));
    var maxExp = Math.max(prev.maxExp || 0, rel);
    if (maxExp !== prev.maxExp) {
      xhWriteGrowth({ maxExp: maxExp, baseline: prev.baseline || 0, updatedAt: new Date().toISOString() });
      if (maxExp > (prev.maxExp || 0)) {
        var gkey = 'growth:' + maxExp;
        // 首次载入时读到既有真实记录：等首屏稳定后再反馈一次（≤2 秒）；运行中的完成事件立即反馈
        if (Date.now() - xhRuntime.bootAt < 1500 && !xhRuntime.celebrateUntil) {
          xhRuntime.bootGrowthKey = gkey;
          if (!xhRuntime.bootGrowthTimer) {
            xhRuntime.bootGrowthTimer = setTimeout(function () {
              xhRuntime.bootGrowthTimer = null;
              var k = xhRuntime.bootGrowthKey;
              xhRuntime.bootGrowthKey = '';
              if (k && xhStartCelebrate(k, XH_CELEBRATE_MS)) { try { applyXiaoheiGrowthAndScene(); } catch (_) {} }
            }, 400);
          }
        } else {
          xhStartCelebrate(gkey, XH_CELEBRATE_MS);
        }
      }
    }
    return { maxExp: maxExp, now: now, prev: prev };
  }
  // 场景优先级：隐藏/静默限制 → 专注（含暂停等待）→ 真实完成反馈 → 天气 → 时段 → 默认
  function xhSceneName(st) {
    try {
      if (xhPetHiddenNow(st)) return 'hidden';
      if (!xhQuietEnabled()) return 'silent';
      var fs = xhFocusState();
      if (fs === 'running') return 'focus';
      if (fs === 'paused') return 'wait';
      if (Date.now() < (xhRuntime.celebrateUntil || 0)) return 'celebrate';
      var cond = String(st && st.weather && st.weather.condition || '');
      if (/雨|雷/.test(cond)) return 'rain';
      if (/雪/.test(cond)) return 'snow';
      var h = new Date().getHours();
      if (h >= 22 || h < 5) return 'night';
      if (h < 11) return 'morning';
      return 'work';
    } catch (_) { return 'work'; }
  }
  function applyXiaoheiGrowthAndScene() {
    try {
      var root = document.getElementById('pet-root');
      var st = getStateSafe() || {};
      var growth = xhSyncGrowth(st);
      if (document.body) document.body.classList.toggle('wr-pet-hidden', xhHidden());
      if (!root) return;
      var scene = xhSceneName(st);
      root.setAttribute('data-xh-scene', scene);
      root.setAttribute('data-xh-quiet', xhQuietEnabled() ? 'on' : 'off');
      root.setAttribute('data-pet-hidden', xhPetHiddenNow(st) ? '1' : '0');
      var actionMap = { hidden: '已隐藏', silent: '安静陪伴已关闭', wait: '安静等待', morning: '伸个懒腰', work: '陪你工作', focus: '戴上耳机专注', rain: '撑起小雨伞', snow: '看看雪', night: '打个哈欠', celebrate: '完成庆祝！' };
      var actionText = actionMap[scene] || '';
      root.setAttribute('data-xh-action', actionText);
      var actionEl = root.querySelector('#wr-xh-action-label');
      if (!actionEl) {
        actionEl = document.createElement('span');
        actionEl.id = 'wr-xh-action-label';
        actionEl.className = 'wr-xh-action-label';
        actionEl.setAttribute('aria-hidden', 'true');
        root.appendChild(actionEl);
      }
      if (actionEl.textContent !== actionText) actionEl.textContent = actionText;
      var decor = xhReadDecor();
      root.setAttribute('data-xh-outfit', decor.outfit || 'leaf');
      root.setAttribute('data-xh-furniture', decor.furniture || 'none');
      root.setAttribute('data-xh-memento', decor.memento || 'none');
      if (!root.querySelector('#wr-xh-scene-badge')) {
        root.insertAdjacentHTML('beforeend', '<span id="wr-xh-scene-badge" class="wr-xh-scene-badge" aria-hidden="true"></span><span id="wr-xh-decor-badge" class="wr-xh-decor-badge" aria-hidden="true"></span>');
      }
      var sub = document.getElementById('wr-xiaohei-setting-sub');
      if (sub) {
        var subTxt = '小黑等级 Lv.' + xhLevelInfo(growth.maxExp).level + ' · 成长值 ' + growth.maxExp + '（只来自现实完成记录，不会降级）';
        if (sub.textContent !== subTxt) sub.textContent = subTxt;
      }
    } catch (_) {}
  }

  function xhCabinHtml() {
    var st = getStateSafe() || {};
    var growth = xhSyncGrowth(st);
    var info = xhLevelInfo(growth.maxExp);
    var decor = xhReadDecor();
    var hidden = xhHidden();
    var outfitItem = XH_DECOR_GROUPS[0].items.filter(function (x) { return x.id === decor.outfit; })[0] || XH_DECOR_GROUPS[0].items[0];
    var furnItem = XH_DECOR_GROUPS[1].items.filter(function (x) { return x.id === decor.furniture; })[0] || XH_DECOR_GROUPS[1].items[0];
    var memItem = XH_DECOR_GROUPS[2].items.filter(function (x) { return x.id === decor.memento; })[0] || XH_DECOR_GROUPS[2].items[0];
    var groupsHtml = XH_DECOR_GROUPS.map(function (grp) {
      var items = grp.items.map(function (it) {
        var unlocked = growth.maxExp >= it.need;
        var active = decor[grp.key] === it.id;
        return '<button type="button" class="glass-btn wr-cabin-item' + (active ? ' active' : '') + (unlocked ? '' : ' locked') + '" data-xh-decor-group="' + grp.key + '" data-xh-decor-id="' + it.id + '"' + (unlocked ? '' : ' disabled') + ' aria-pressed="' + (active ? 'true' : 'false') + '">' +
          '<span class="wr-cabin-item-icon">' + it.icon + '</span><span>' + wrEsc(it.label) + '</span>' +
          (unlocked ? '' : '<span class="wr-cabin-item-need">未解锁 · 成长值 ' + it.need + '</span>') +
        '</button>';
      }).join('');
      return '<div class="wr-cabin-group"><div class="wr-cabin-group-title">' + wrEsc(grp.label) + '</div><div class="wr-cabin-items">' + items + '</div></div>';
    }).join('');
    return '<div class="wr-cabin-growth">' +
        '<div class="wr-cabin-growth-head"><span class="wr-cabin-level">Lv.' + info.level + '</span><span class="wr-cabin-exp">成长值 ' + growth.maxExp + (info.next != null ? (' / ' + info.next + ' 升下一级') : '（已满级）') + '</span></div>' +
        '<div class="wr-cabin-progress"><span style="width:' + info.pct + '%"></span></div>' +
        '<div class="wr-cabin-growth-note">成长只来自你在现实中完成并主动记录的事情：已完成待办 ' + growth.now.tasksDone + ' 项 · 目标步骤 ' + growth.now.stepsDone + ' 步 · 成就 ' + growth.now.achievements + ' 条 · 目标 ' + growth.now.goals + ' 条。不按使用 App 的时长计算，不设断签惩罚，也不会降级。</div>' +
      '</div>' +
      '<div class="wr-cabin-stage' + (hidden ? ' wr-cabin-hidden-pet' : '') + '" aria-label="小黑的小屋预览">' +
        '<div class="wr-cabin-room">' +
          '<div class="wr-cabin-room-furn">' + furnItem.icon + '</div>' +
          '<div class="wr-cabin-room-memento">' + memItem.icon + '</div>' +
          '<div class="wr-cabin-pet"><svg class="wr-cabin-pet-svg" viewBox="0 0 80 84" aria-hidden="true"><ellipse cx="40" cy="48" rx="25" ry="23" fill="#1b1b22"/><path d="M16 34 L21 10 L39 25 Z" fill="#1b1b22"/><path d="M64 34 L59 10 L41 25 Z" fill="#1b1b22"/><path d="M22 29 L25 17 L34 25 Z" fill="#6ee7b7"/><path d="M58 29 L55 17 L46 25 Z" fill="#6ee7b7"/><circle cx="30" cy="46" r="6" fill="#ffffff"/><circle cx="50" cy="46" r="6" fill="#ffffff"/><circle cx="30" cy="46" r="3.2" fill="#1e293b"/><circle cx="50" cy="46" r="3.2" fill="#1e293b"/><ellipse cx="40" cy="56" rx="3.2" ry="2.2" fill="#6ee7b7"/><path d="M40 25 q4 -11 11 -13 q-1 9 -8 13" fill="#34d399"/><path d="M36 66 q4 4 8 0" stroke="#6ee7b7" stroke-width="2" fill="none" stroke-linecap="round"/></svg><span class="wr-cabin-pet-outfit">' + outfitItem.icon + '</span></div>' +
          '<div class="wr-cabin-room-caption">' + wrEsc(furnItem.label + ' · ' + memItem.label + (hidden ? ' · 小黑已隐藏' : '')) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="wr-cabin-decor">' + groupsHtml + '</div>' +
      '<label class="wr-cabin-hide-toggle"><input type="checkbox" id="wr-xh-hidden"' + (hidden ? ' checked' : '') + '> 完全隐藏小黑（可随时在这里恢复；隐藏后不影响小智和其他功能）</label>' +
      '<label class="wr-cabin-hide-toggle"><input type="checkbox" id="wr-xh-quiet-cabin"' + (xhQuietEnabled() ? ' checked' : '') + '> 安静陪伴（开启后只用简短表情与动作；关闭后保持安静、不主动反馈；可随时由设置恢复）</label>' +
      '<div class="wr-notify-note">服饰、家具与纪念品都只是本地装饰，仅保存在本机；成长值与装扮可随时重置。小屋是独立弹层，不会遮挡首页工作流。</div>' +
      '<div class="wr-report-actions">' +
        '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-xh-focus-btn">🎧 进入专注空间</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-xh-reset">重置小黑成长与装扮</button>' +
        '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-xh-close-btn">关闭</button>' +
      '</div>';
  }
  function refreshXhCabinBody() {
    var mask = document.getElementById('wr-xiaohei-mask');
    if (!mask) return;
    var bodyEl = mask.querySelector('#wr-xh-content');
    if (bodyEl) bodyEl.innerHTML = xhCabinHtml();
  }
  function openXiaoheiCabin() {
    var old = document.getElementById('wr-xiaohei-mask');
    if (old) old.remove();
    var mask = document.createElement('div');
    mask.id = 'wr-xiaohei-mask';
    mask.className = 'wr-auth-mask';
    mask.innerHTML =
      '<div class="wr-auth-card glass-card wr-cabin-modal" role="dialog" aria-modal="true" aria-label="小黑的小屋">' +
        '<div class="wr-auth-head"><div><div class="wr-auth-title">🐾 小黑的小屋</div><div class="wr-auth-sub">陪你记录现实里的成长；不因离开而扣分，也不鼓励一直停留在 App</div></div><button type="button" class="wr-auth-close" id="wr-xh-x" aria-label="关闭">×</button></div>' +
        '<div class="wr-cabin-content" id="wr-xh-content">' + xhCabinHtml() + '</div>' +
      '</div>';
    document.body.appendChild(mask);
    function close() {
      var had = !!(mask.parentNode);
      if (mask.parentNode) mask.remove();
      if (had) {
        try {
          var back = document.getElementById('wr-xiaohei-cabin-btn');
          if (back && back.isConnected) back.focus({ preventScroll: true });
        } catch (_) {}
      }
    }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.querySelector('#wr-xh-x').addEventListener('click', close);
    // 打开后把焦点移入弹层（关闭按钮），关闭时归还给触发按钮
    try { mask.querySelector('#wr-xh-x').focus({ preventScroll: true }); } catch (_) {}
    mask.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-xh-focus-btn')) { e.preventDefault(); close(); openFocusModal(); return; }
      if (t.closest('#wr-xh-close-btn')) { close(); return; }
      if (t.closest('#wr-xh-reset')) {
        if (!window.confirm('确定重置小黑的成长值与装扮吗？\n\n只会重置小黑小屋的本地成长记录、服饰/家具/纪念品选择与隐藏状态；不会删除你的待办、目标、时间轴或其他记录。')) return;
        try {
          // 重置不是回滚历史：以当前记录为基线把成长值归零，之后新的现实完成才会重新累积
          var curExp = xhComputeExp(getStateSafe() || {}).exp;
          xhWriteGrowth({ maxExp: 0, baseline: curExp, updatedAt: new Date().toISOString() });
          localStorage.removeItem(XH_DECOR_KEY);
          localStorage.removeItem(XH_HIDDEN_KEY);
        } catch (_) {}
        applyXiaoheiGrowthAndScene();
        refreshXhCabinBody();
        wrToast('已重置小黑成长与装扮（其他记录未受影响）');
        return;
      }
      var item = t.closest('[data-xh-decor-group]');
      if (item && !item.disabled) {
        var grp = item.getAttribute('data-xh-decor-group');
        var id = item.getAttribute('data-xh-decor-id');
        var d = xhReadDecor();
        d[grp] = id;
        xhWriteDecor(d);
        applyXiaoheiGrowthAndScene();
        refreshXhCabinBody();
        wrToast('已更换小黑的小屋装饰（仅保存在本机）');
      }
    });
    mask.addEventListener('change', function (e) {
      var t = e.target;
      if (!t) return;
      if (t.id === 'wr-xh-hidden') {
        xhSetHidden(!!t.checked);
        refreshXhCabinBody();
        wrToast(t.checked ? '已隐藏小黑，可随时在小屋或设置中恢复' : '已重新显示小黑');
        return;
      }
      if (t.id === 'wr-xh-quiet-cabin') {
        xhWriteQuiet(!!t.checked);
        xhApplyAll();
        refreshXhCabinBody();
        wrToast(t.checked ? '已开启安静陪伴：小黑只用简短表情与动作陪伴' : '已关闭安静陪伴：小黑保持安静，不再主动反馈（已保存在本机）');
      }
    });
  }

  (function bindXiaoheiEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-xiaohei-cabin-btn')) {
        e.preventDefault(); e.stopPropagation();
        openXiaoheiCabin();
        return;
      }
      if (t.closest('#wr-xh-settings-show')) {
        e.preventDefault(); e.stopPropagation();
        if (xhPetHiddenNow()) {
          xhSetHidden(false);
          wrToast('已恢复显示小黑');
        }
      }
    }, true);
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || t.id !== 'wr-xh-quiet') return;
      xhWriteQuiet(!!t.checked);
      xhApplyAll();
      wrToast(t.checked ? '已开启安静陪伴：小黑只用简短表情与动作陪伴' : '已关闭安静陪伴：小黑保持安静，不再主动反馈（已保存在本机）');
    });
    document.addEventListener('wr:pet-state', function () {
      try { xhSyncPetScene(); } catch (_) {}
    });
  })();
  // 只暴露给现有桌宠控制器（app.js）的事件入口：不创建第二个小黑实例
  window.__wrXiaoheiCelebrate = function (key, ms) {
    try {
      if (!xhQuietEnabled()) return false;
      if (xhFocusState()) return false;
      if (!xhRealCompletionAllowed(key)) return false;
      var ok = xhStartCelebrate(key, ms);
      if (ok) applyXiaoheiGrowthAndScene();
      return ok;
    } catch (_) { return false; }
  };

  /* ======================================================================
     隐私与数据说明（用户可理解的说明 + 本机数据导出 + 删除路径指引）
     ====================================================================== */
  function privacyExportPayload() {
    var data = {};
    var skipped = [TOKEN_KEY, EMAIL_KEY, 'wisdom_restore_pending_v1'];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('wisdom_') !== 0) continue;
        if (skipped.indexOf(k) >= 0) continue;
        var raw = localStorage.getItem(k);
        if (raw == null) continue;
        try { data[k] = JSON.parse(raw); } catch (_) { data[k] = raw; }
      }
    } catch (_) {}
    return {
      exported_at: new Date().toISOString(),
      app: '个人智慧平台',
      note: '本文件由用户主动导出，仅包含本机浏览器中的个人记录与偏好；不包含登录令牌、邮箱、密码或任何模型密钥。',
      localStorage: data
    };
  }
  function privacyDownloadAll() {
    try {
      var payload = privacyExportPayload();
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      var d = new Date();
      var p = function (n) { return n < 10 ? '0' + n : '' + n; };
      a.download = 'wisdom-my-data-' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (_) {} }, 1500);
      wrToast('已导出本机数据 JSON（仅下载到本机，不含登录令牌与密钥）');
    } catch (_) { wrToast('导出失败，请重试'); }
  }
  function privacyNoticeHtml() {
    return '<div class="wr-privacy-intro">你的数据默认属于你：本地优先、默认私有、不公开、不用于广告，也不接入第三方追踪或外部 CDN。</div>' +
      '<div class="wr-privacy-section"><div class="wr-privacy-title">1. 数据存放在哪里</div>' +
        '<ul class="wr-privacy-list">' +
          '<li><strong>本机浏览器（localStorage）：</strong>首页记录、模块、目标计划、时间轴、洞察/通知偏好、主题与壁纸、小智本地聊天记录等。未登录或未开启云同步时不会上传。</li>' +
          '<li><strong>云端账号（登录并同步后）：</strong>邮箱与密码哈希（scrypt，不保存明文密码）、画像、同步状态（记录/模块/目标计划/时间轴等）、长期记忆条目、聊天记录、推荐反馈，保存在自建后端数据库。</li>' +
          '<li><strong>仅本机：</strong>上传的壁纸、小黑成长/装扮、通知偏好与本地报告缓存只保存在当前浏览器，不会随云端同步。</li>' +
        '</ul></div>' +
      '<div class="wr-privacy-section"><div class="wr-privacy-title">2. 什么时候会发送给模型</div>' +
        '<ul class="wr-privacy-list">' +
          '<li><strong>小智对话：</strong>仅在你发送消息时调用后端模型；会附带最近对话历史，以及在未暂停记忆时的画像摘要、长期记忆摘要和今日数据摘要（待办、睡眠、心情、课表、自定义模块完成数、天气）。暂停小智记忆后，只发送对话本身与通用提示，不附带个人画像、长期记忆与今日摘要。</li>' +
          '<li><strong>一句话记录 / 目标拆解草案：</strong>只发送你输入的文字、目标日期、每周可投入频率等字段与当前时间；不读取画像、长期记忆或今日记录，服务端只返回草案、不写入数据。</li>' +
          '<li><strong>模块/职业推荐：</strong>发送模块名称、需求与未暂停记忆时的偏好摘要；暂停记忆时不发送个人上下文。</li>' +
          '<li><strong>不会发送：</strong>密码、登录令牌、模型密钥；不会自动扫描照片、短信、邮件或通讯录。</li>' +
        '</ul></div>' +
      '<div class="wr-privacy-section"><div class="wr-privacy-title">3. 日志与保留时间</div>' +
        '<ul class="wr-privacy-list">' +
          '<li>服务端请求日志只记录时间、方法、路径、状态码和耗时，不记录消息正文、密码、密钥或聊天内容。</li>' +
          '<li>本机数据保留到你主动清除；云端数据保留到你删除对应内容或注销账号。长期记忆删除后会保留删除标记，不会在同步或旧设备恢复时自动复活。</li>' +
        '</ul></div>' +
      '<div class="wr-privacy-section"><div class="wr-privacy-title">4. 你的数据权利与删除方式</div>' +
        '<ul class="wr-privacy-list">' +
          '<li>导出本机数据：点击下方「导出本机数据 JSON」（仅下载，不含登录令牌与密钥）。</li>' +
          '<li>清空本机数据：我的/画像 → 数据管理 →「清空本机数据」。</li>' +
          '<li>删除小智记忆或聊天：小智记忆面板「🧠」→ 逐条删除 / 删除长期记忆 / 清空聊天记录。</li>' +
          '<li>删除壁纸或小黑装扮：我的 → 界面主题与壁纸 / 小黑的小屋 → 清除或重置。</li>' +
          '<li>注销账号：我的 → 账号与云同步 →「注销账号」（需密码与二次确认，永久删除全部云端数据）。</li>' +
        '</ul></div>' +
      '<div class="wr-privacy-foot">本说明为产品内可读摘要，后续上线前会随隐私政策与用户协议一起完善。</div>' +
      '<div class="wr-report-actions">' +
        '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-privacy-export">导出本机数据 JSON</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-privacy-close-btn">关闭</button>' +
      '</div>';
  }
  function openPrivacyModal() {
    var old = document.getElementById('wr-privacy-mask');
    if (old) old.remove();
    var mask = document.createElement('div');
    mask.id = 'wr-privacy-mask';
    mask.className = 'wr-auth-mask';
    mask.innerHTML =
      '<div class="wr-auth-card glass-card wr-privacy-modal" role="dialog" aria-modal="true" aria-label="隐私与数据说明">' +
        '<div class="wr-auth-head"><div><div class="wr-auth-title">🔐 隐私与数据说明</div><div class="wr-auth-sub">你的数据属于你：可查看、可导出、可删除</div></div><button type="button" class="wr-auth-close" id="wr-privacy-x" aria-label="关闭">×</button></div>' +
        '<div class="wr-privacy-content">' + privacyNoticeHtml() + '</div>' +
      '</div>';
    document.body.appendChild(mask);
    function close() { if (mask.parentNode) mask.remove(); }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.querySelector('#wr-privacy-x').addEventListener('click', close);
    mask.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-privacy-close-btn')) close();
      else if (t.closest('#wr-privacy-export')) { e.preventDefault(); privacyDownloadAll(); }
    });
  }
  (function bindPrivacyEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-privacy-open-btn')) {
        e.preventDefault(); e.stopPropagation();
        openPrivacyModal();
      }
    }, true);
  })();

  /* ======================================================================
     动态效果 / 低功耗 / 震动 独立开关（声音沿用右上角声音按钮；尊重系统减少动态效果）
     ====================================================================== */
  var FX_PREFS_KEY = 'wisdom_fx_prefs_v1';
  function fxReadPrefs() {
    var def = { motion: true, vibration: true, lowPower: false, scene: true, festival: true };
    try {
      var raw = localStorage.getItem(FX_PREFS_KEY);
      if (!raw) return def;
      var p = JSON.parse(raw);
      if (!p || typeof p !== 'object') return def;
      return { motion: p.motion !== false, vibration: p.vibration !== false, lowPower: p.lowPower === true, scene: p.scene !== false, festival: p.festival !== false };
    } catch (_) { return def; }
  }
  function fxWritePrefs(p) {
    try { localStorage.setItem(FX_PREFS_KEY, JSON.stringify(p || {})); } catch (_) {}
  }
  function fxSystemReduceMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) { return false; }
  }
  function fxVibrationAllowed() {
    try { return fxReadPrefs().vibration === true; } catch (_) { return true; }
  }
  function fxApply() {
    try {
      var p = fxReadPrefs();
      var reduce = !p.motion || fxSystemReduceMotion();
      if (document.body) {
        document.body.classList.toggle('wr-reduce-motion', reduce);
        document.body.classList.toggle('wr-low-power', p.lowPower === true);
        document.body.classList.toggle('wr-no-vibrate', p.vibration === false);
        document.body.classList.toggle('wr-no-scene', p.scene === false);
        document.body.dataset.wrMotion = reduce ? 'reduced' : 'full';
      }
      try { applyTimeWeatherScene(); } catch (_) {}
      try { applyFestivalDecor(); } catch (_) {}
      try { dynWpSync(); } catch (_) {}
    } catch (_) {}
  }
  var FESTIVAL_FIXED = { '01-01': { name: '元旦', icon: '🎊' }, '05-01': { name: '劳动节', icon: '🌿' }, '10-01': { name: '国庆节', icon: '🎏' }, '12-25': { name: '圣诞节', icon: '🎄' } };
  var FESTIVAL_LUNAR = { '2025-01-29': { name: '春节', icon: '🧧' }, '2025-05-31': { name: '端午', icon: '🍙' }, '2025-10-06': { name: '中秋', icon: '🥮' }, '2026-02-17': { name: '春节', icon: '🧧' }, '2026-06-19': { name: '端午', icon: '🍙' }, '2026-09-25': { name: '中秋', icon: '🥮' }, '2027-02-06': { name: '春节', icon: '🧧' }, '2027-06-09': { name: '端午', icon: '🍙' }, '2027-09-15': { name: '中秋', icon: '🥮' } };
  function festivalToday(now) {
    var d = now || new Date();
    var mmdd = String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    var key = d.getFullYear() + '-' + mmdd;
    return FESTIVAL_LUNAR[key] || FESTIVAL_FIXED[mmdd] || null;
  }
  function applyFestivalDecor() {
    try {
      if (!document.body) return;
      var p = fxReadPrefs();
      var old = document.getElementById('wr-festival-deco');
      var fest = festivalToday(new Date());
      var on = fest && p.festival !== false && p.lowPower !== true && p.scene !== false;
      if (!on) {
        if (old) old.remove();
        document.body.removeAttribute('data-wr-festival');
        return;
      }
      document.body.setAttribute('data-wr-festival', fest.name);
      if (!old) {
        old = document.createElement('div');
        old.id = 'wr-festival-deco';
        old.className = 'wr-festival-deco';
        old.setAttribute('aria-hidden', 'true');
        document.body.appendChild(old);
      }
      old.innerHTML = '<span class="wr-festival-icon">' + fest.icon + '</span><span class="wr-festival-name">' + wrEsc(fest.name) + '</span>';
    } catch (_) {}
  }
  function applyTimeWeatherScene() {
    try {
      if (!document.body) return;
      var p = fxReadPrefs();
      var enabled = p.scene !== false && p.lowPower !== true;
      var layer = document.getElementById('wr-scene-bg');
      if (!enabled) {
        if (layer) layer.remove();
        document.body.removeAttribute('data-wr-time-scene');
        document.body.removeAttribute('data-wr-weather-scene');
        updateSceneLabel('');
        return;
      }
      var now = new Date();
      var h = now.getHours();
      var timeScene, timeLabel;
      if (h >= 5 && h < 8) { timeScene = 'dawn'; timeLabel = '清晨'; }
      else if (h >= 8 && h < 11) { timeScene = 'morning'; timeLabel = '上午'; }
      else if (h >= 11 && h < 17) { timeScene = 'day'; timeLabel = '午后'; }
      else if (h >= 17 && h < 20) { timeScene = 'dusk'; timeLabel = '傍晚'; }
      else { timeScene = 'night'; timeLabel = '深夜'; }
      var weatherScene = 'clear', weatherLabel = '晴';
      var cond = '';
      try { var st = D.loadState() || {}; cond = String(st.weather && st.weather.condition || ''); } catch (_) {}
      if (/雨|雷/.test(cond)) { weatherScene = 'rain'; weatherLabel = '雨'; }
      else if (/雪/.test(cond)) { weatherScene = 'snow'; weatherLabel = '雪'; }
      else if (/阴|雾|霾|沙|尘/.test(cond)) { weatherScene = 'overcast'; weatherLabel = '阴'; }
      else if (/云/.test(cond) && !/晴/.test(cond)) { weatherScene = 'overcast'; weatherLabel = '阴'; }
      document.body.setAttribute('data-wr-time-scene', timeScene);
      document.body.setAttribute('data-wr-weather-scene', weatherScene);
      if (!layer) {
        layer = document.createElement('div');
        layer.id = 'wr-scene-bg';
        layer.setAttribute('aria-hidden', 'true');
        var shell = document.querySelector('.app-shell');
        if (shell && shell.parentNode) shell.parentNode.insertBefore(layer, shell);
        else document.body.appendChild(layer);
      }
      var fest = festivalToday(now);
      var festOn = fest && p.festival !== false;
      updateSceneLabel(timeLabel + ' · ' + weatherLabel + (festOn ? (' · ' + fest.name + '轻量点缀') : ''));
      // 随时段/天气模式的动态壁纸跟随同一次分钟级刷新重算（不额外新增轮询）
      try { dynWpSync(); } catch (_) {}
    } catch (_) {}
  }
  function updateSceneLabel(text) {
    try {
      var el = document.getElementById('wr-fx-scene-current');
      if (el) el.textContent = text ? ('当前氛围：' + text) : '当前氛围：已关闭';
    } catch (_) {}
  }
  window.__wrFxBridge = {
    get: function () { try { return fxReadPrefs(); } catch (_) { return { motion: true, vibration: true, lowPower: false, scene: true, festival: true }; } },
    set: function (patch) {
      try {
        var p = fxReadPrefs();
        Object.assign(p, patch || {});
        fxWritePrefs(p);
        fxApply();
        updateFxUi();
        return p;
      } catch (_) { return null; }
    }
  };
  function updateFxUi() {
    var p = fxReadPrefs();
    var m = document.getElementById('wr-fx-motion');
    var l = document.getElementById('wr-fx-lowpower');
    var v = document.getElementById('wr-fx-vibration');
    var sc = document.getElementById('wr-fx-scene');
    var fs = document.getElementById('wr-fx-festival');
    if (m) m.checked = p.motion !== false;
    if (l) l.checked = p.lowPower === true;
    if (v) v.checked = p.vibration !== false;
    if (sc) sc.checked = p.scene !== false;
    if (fs) fs.checked = p.festival !== false;
    try { applyTimeWeatherScene(); } catch (_) {}
  }
  function fxRowHtml() {
    return '<div class="setting-row" style="flex-wrap:wrap;gap:8px;">' +
      '<div class="setting-text" style="flex:1;min-width:160px;">' +
        '<div class="setting-title">✨ 动态与无障碍</div>' +
        '<div class="setting-sub">动画、低功耗环境粒子、震动可分别关闭；声音可使用右上角声音按钮单独关闭。系统开启“减少动态效果”时会自动降级。</div>' +
        '<div class="setting-sub" id="wr-fx-scene-current" aria-live="polite"></div>' +
      '</div>' +
      '<div class="wr-fx-controls">' +
        '<label class="wr-fx-toggle"><input type="checkbox" id="wr-fx-motion"> 动画与过渡</label>' +
        '<label class="wr-fx-toggle"><input type="checkbox" id="wr-fx-lowpower"> 低功耗模式（关闭环境粒子/极光/特效画布）</label>' +
        '<label class="wr-fx-toggle"><input type="checkbox" id="wr-fx-vibration"> 震动反馈</label>' +
        '<label class="wr-fx-toggle"><input type="checkbox" id="wr-fx-scene"> 背景氛围（按时段/天气的静态光影）</label>' +
        '<label class="wr-fx-toggle"><input type="checkbox" id="wr-fx-festival"> 节日轻量点缀（可随时关闭）</label>' +
      '</div>' +
    '</div>';
  }
  (function bindFxEvents() {
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.id) return;
      if (t.id !== 'wr-fx-motion' && t.id !== 'wr-fx-lowpower' && t.id !== 'wr-fx-vibration' && t.id !== 'wr-fx-scene' && t.id !== 'wr-fx-festival') return;
      var p = fxReadPrefs();
      if (t.id === 'wr-fx-motion') p.motion = !!t.checked;
      else if (t.id === 'wr-fx-lowpower') p.lowPower = !!t.checked;
      else if (t.id === 'wr-fx-vibration') p.vibration = !!t.checked;
      else if (t.id === 'wr-fx-scene') p.scene = !!t.checked;
      else if (t.id === 'wr-fx-festival') p.festival = !!t.checked;
      fxWritePrefs(p);
      fxApply();
      updateFxUi();
      if (t.id === 'wr-fx-lowpower') wrToast(p.lowPower ? '已开启低功耗模式：环境粒子、极光、特效画布与背景氛围已暂停' : '已关闭低功耗模式');
      else if (t.id === 'wr-fx-motion') wrToast(p.motion ? '已开启动画与过渡' : '已减少动画与过渡效果');
      else if (t.id === 'wr-fx-scene') wrToast(p.scene ? '已开启时段与天气背景氛围' : '已关闭背景氛围，仅保留基础主题背景');
      else if (t.id === 'wr-fx-festival') wrToast(p.festival ? '已开启节日轻量点缀（静态、不打扰）' : '已关闭节日轻量点缀');
      else wrToast(p.vibration ? '已开启震动反馈' : '已关闭震动反馈');
    });
    try {
      if (window.matchMedia) {
        var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        if (mq && mq.addEventListener) mq.addEventListener('change', function () { fxApply(); });
      }
    } catch (_) {}
  })();

  function syncAdditions() {
    try {
      injectCustomButtons();
      syncModalUi();
      injectOccCardVisuals();
      injectSettingsAccountCard();
      injectHubEntryButton();
      injectWorkTimeEnhance();
      injectCustomOccupationSettings();
      try {
        var ts = document.getElementById('toast-stack');
        if (ts && !ts.getAttribute('aria-live')) { ts.setAttribute('aria-live', 'polite'); ts.setAttribute('role', 'status'); }
      } catch (_) {}
      injectSortModeControl();
      applySmartModuleOrder();
      try { updateMemoryPauseUi(); } catch (_) {}
      applyModuleCollapse();
      applyHomeFolding();
      injectXiaoheiPet();
      renderDailyAdvice();
      renderQuickCapture();
      focusEntryRender();
      goalCardRender();
      renderInsights();
      reportCardRender();
      dailyLoopRender();
      timelineCardRender();
      renderProactiveNotifications();
      examCardRender();
      homeLayoutRender();
      applyXiaoheiGrowthAndScene();
      try { if (typeof window.__wrWorkbenchSync === 'function') window.__wrWorkbenchSync(); } catch (_) {}
    } catch (_) {}
  }

  function scheduleSync() {
    if (syncScheduled) return;
    syncScheduled = true;
    var run = function () {
      syncScheduled = false;
      syncAdditions();
    };
    if (window.requestAnimationFrame) window.requestAnimationFrame(run);
    else setTimeout(run, 16);
  }

  function initObserver() {
    if (!window.MutationObserver) return;
    var mo = new MutationObserver(scheduleSync);
    var main = document.getElementById('main-stage');
    var modal = document.getElementById('modal-backdrop');
    var petRoot = document.getElementById('pet-root');
    if (main) mo.observe(main, { childList: true, subtree: true });
    if (modal) mo.observe(modal, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    if (petRoot) mo.observe(petRoot, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  }

  /* ======================================================================
     增量：个人画像 + 模块模板库（沿用你喜欢的旧界面布局，接入 web36 数据与正式后端）
     ====================================================================== */
  var HUB_PROFILE_KEY = 'wisdom_profile_v1';
  var HUB_TEMPLATES = [
    { id: 'diet', name: '饮食记录', icon: '🥗', category: '健康', desc: '记录今天是否认真吃饭，可写下饮食备注。', keywords: ['饮食', '吃饭', '营养', '减肥'] },
    { id: 'reading', name: '阅读学习', icon: '📖', category: '成长', desc: '读书、看课程、练习技能都可以记录。', keywords: ['阅读', '读书', '学习', '成长', '考试'] },
    { id: 'finance', name: '消费记账', icon: '💰', category: '财务', desc: '今天记下一笔消费或存钱进度，培养金钱感知。', keywords: ['记账', '财务', '存钱', '理财', '消费'] },
    { id: 'photo', name: '生活摄影', icon: '📷', category: '生活', desc: '随手拍下今天喜欢的画面，记录普通日子的光。', keywords: ['拍照', '摄影', '照片', '记录生活', '旅行', '旅游'] },
    { id: 'tidy', name: '整理收纳', icon: '🧹', category: '生活', desc: '花几分钟收拾一个小区域，让环境更清爽。', keywords: ['整理', '收纳', '打扫', '家务', '断舍离'] },
    { id: 'hobby', name: '兴趣时间', icon: '🎨', category: '生活', desc: '留一点时间给喜欢的事：画画、游戏、音乐、发呆都可以。', keywords: ['兴趣', '爱好', '放松', '娱乐', '游戏'] },
    { id: 'lesson_prep', name: '备课助手', icon: '🧑‍🏫', category: '职业', desc: '记录一次备课或教学准备，聚焦内容而不是堆时数。', keywords: ['备课', '教学', '课程', '教师'], careerRoles: ['teacher'] },
    { id: 'classroom', name: '课堂管理', icon: '🏫', category: '职业', desc: '记录课堂观察或管理小记，慢慢积累自己的教学节奏。', keywords: ['课堂', '学生', '班级', '教学'], careerRoles: ['teacher'] },
    { id: 'exam_review', name: '考试复习', icon: '📚', category: '职业', desc: '按计划推进复习任务，记录今天投入的时间。', keywords: ['复习', '考试', '作业', '学生'], careerRoles: ['student'] },
    { id: 'paper_reading', name: '论文阅读', icon: '🔬', category: '职业', desc: '读论文、做摘录，积累研究材料。', keywords: ['论文', '科研', '文献', '研究'], careerRoles: ['student', 'researcher'] },
    { id: 'meeting_notes', name: '会议纪要', icon: '🗂️', category: '职业', desc: '记录一次会议要点与后续行动，避免信息丢失。', keywords: ['会议', '纪要', '汇报'], careerRoles: ['office', 'lawyer'] },
    { id: 'project_track', name: '项目推进', icon: '🚀', category: '职业', desc: '记录项目关键进展或下一步动作。', keywords: ['项目', '推进', '进度', '交付'], careerRoles: ['office', 'freelance', 'researcher', 'lawyer', 'programmer', 'designer', 'product', 'media'] },
    { id: 'doctor_shift', name: '值班排班', icon: '🗓️', category: '职业', desc: '记录值班/排班与交接事项，避免遗漏。', keywords: ['值班', '排班', '夜班', '交接'], careerRoles: ['doctor'] },
    { id: 'doctor_study', name: '医学学习', icon: '📚', category: '职业', desc: '记录病例学习、指南更新与继续教育。', keywords: ['医学', '病例', '指南', '学习'], careerRoles: ['doctor'] },
    { id: 'desk_health', name: '久坐健康', icon: '🧘', category: '健康', desc: '提醒久坐拉伸、喝水与护眼。', keywords: ['久坐', '拉伸', '护眼', '颈椎'], careerRoles: ['office', 'programmer', 'designer', 'product', 'finance', 'sales', 'media', 'civil', 'doctor'] },
    { id: 'code_focus', name: '代码专注', icon: '💻', category: '职业', desc: '记录一次无打扰的编码/调试专注块。', keywords: ['代码', '编程', '开发', '调试'], careerRoles: ['programmer'] },
    { id: 'tech_learning', name: '技术学习', icon: '🧠', category: '职业', desc: '记录技术文档/课程学习与笔记。', keywords: ['技术', '文档', '学习', '课程'], careerRoles: ['programmer'] },
    { id: 'design_inspiration', name: '设计灵感', icon: '💡', category: '职业', desc: '收集灵感、参考与设计思考。', keywords: ['灵感', '参考', '配色', '设计'], careerRoles: ['designer'] },
    { id: 'portfolio', name: '作品集推进', icon: '🖼️', category: '职业', desc: '记录作品集/案例整理与输出进度。', keywords: ['作品集', '案例', '输出'], careerRoles: ['designer'] },
    { id: 'req_notes', name: '需求梳理', icon: '🧩', category: '职业', desc: '梳理需求、优先级与验收标准。', keywords: ['需求', 'PRD', '优先级', '产品'], careerRoles: ['product'] },
    { id: 'data_review', name: '数据复盘', icon: '📈', category: '职业', desc: '记录关键数据变化与复盘结论。', keywords: ['数据', '复盘', '指标', '运营'], careerRoles: ['product', 'finance', 'sales'] },
    { id: 'client_followup', name: '客户跟进', icon: '📞', category: '职业', desc: '记录客户沟通、承诺事项与下次跟进。', keywords: ['客户', '跟进', '商务', '销售'], careerRoles: ['sales', 'freelance', 'designer'] },
    { id: 'finance_check', name: '账务核对', icon: '🧾', category: '职业', desc: '记录对账、报销或记账核对。', keywords: ['账务', '对账', '报销', '财务', '会计'], careerRoles: ['finance'] },
    { id: 'content_topic', name: '内容选题', icon: '📝', category: '职业', desc: '记录选题灵感、素材与发布计划。', keywords: ['选题', '内容', '素材', '发布'], careerRoles: ['media'] },
    { id: 'daily_plan', name: '每日计划', icon: '📌', category: '效率', desc: '列出今天最重要的三件事与时间安排。', keywords: ['计划', '待办', '效率'], careerRoles: ['civil', 'office', 'product', 'sales', 'media'] },
    { id: 'weekly_review', name: '每周复盘', icon: '🧭', category: '成长', desc: '回顾本周完成与下周重点。', keywords: ['复盘', '周报', '总结'], careerRoles: ['office', 'freelance', 'product', 'media', 'civil'] }
  ];
  var HUB_ROLES = [
    { key: 'teacher', label: '老师', icon: '🧑‍🏫', webPreset: 'teacher', keywords: ['老师', '教师', '讲师', '班主任'] },
    { key: 'student', label: '学生', icon: '🎓', webPreset: 'student', keywords: ['学生', '在读', '研究生', '本科', '高中生', '大学生'] },
    { key: 'researcher', label: '科研工作者', icon: '🔬', webPreset: 'researcher', keywords: ['科研', '研究员', '博士', '教授', '研究'] },
    { key: 'lawyer', label: '律师', icon: '⚖️', webPreset: 'lawyer', keywords: ['律师', '法务', '法律'] },
    { key: 'office', label: '上班族', icon: '💼', webPreset: 'office', keywords: ['公司', '职场', '员工', '上班族', '白领'] },
    { key: 'freelance', label: '自由职业', icon: '🧑‍💻', webPreset: 'freelance', keywords: ['自由职业', '自由', '创业', '自媒体', '独立'] },
    { key: 'doctor', label: '医生/医护', icon: '🩺', webPreset: 'doctor', keywords: ['医生', '护士', '医护', '医师', '药师'] },
    { key: 'programmer', label: '程序员/开发', icon: '💻', webPreset: 'programmer', keywords: ['程序员', '开发', '工程师', '前端', '后端', '算法', '软件'] },
    { key: 'designer', label: '设计师', icon: '🎨', webPreset: 'designer', keywords: ['设计师', '设计', '插画', 'UI', '平面'] },
    { key: 'product', label: '产品/运营', icon: '🧭', webPreset: 'product', keywords: ['产品经理', '产品', '运营'] },
    { key: 'finance', label: '财务/会计', icon: '📊', webPreset: 'finance', keywords: ['财务', '会计', '审计', '出纳'] },
    { key: 'sales', label: '销售/商务', icon: '🤝', webPreset: 'sales', keywords: ['销售', '商务', '客户经理', 'BD'] },
    { key: 'media', label: '内容/媒体', icon: '✍️', webPreset: 'media', keywords: ['媒体', '内容', '编辑', '文案', '主播', '博主'] },
    { key: 'civil', label: '公务员/事业单位', icon: '🏛️', webPreset: 'civil', keywords: ['公务员', '事业单位', '体制', '政府'] },
    { key: 'other', label: '其他/自定义', icon: '✨', webPreset: 'other', keywords: [] }
  ];
  function findHubRoleByText(text) {
    var t = String(text || '').toLowerCase();
    if (!t.trim()) return null;
    // 优先匹配更长的关键词（避免 产品 匹配到 产品设计师 等歧义时先试精确 label）
    for (var i = 0; i < HUB_ROLES.length; i++) {
      var r = HUB_ROLES[i];
      if (r.key !== 'other' && t.indexOf(String(r.label).toLowerCase()) >= 0) return r;
    }
    for (var j = 0; j < HUB_ROLES.length; j++) {
      var role = HUB_ROLES[j];
      if (role.key === 'other') continue;
      for (var k = 0; k < role.keywords.length; k++) {
        if (t.indexOf(String(role.keywords[k]).toLowerCase()) >= 0) return role;
      }
    }
    return null;
  }
  var hubTab = 'profile';
  var hubAiTemplates = [];
  var hubAiLoading = false;
  var hubAiError = '';
  var hubAiOccupation = '';
  var hubRolesExpanded = false;
  var settingsOccExpanded = false;

  function loadHubProfile() {
    try {
      var p = JSON.parse(localStorage.getItem(HUB_PROFILE_KEY) || '{}') || {};
      ['tools', 'goals', 'constraints'].forEach(function (k) { if (!Array.isArray(p[k])) p[k] = []; });
      if (!Array.isArray(p.occupations)) p.occupations = p.occupation ? [p.occupation] : [];
      p.occupations = p.occupations.filter(function (x) { return typeof x === 'string' && x.trim(); }).map(function (x) { return x.trim(); });
      if (p.occupation && p.occupations.indexOf(p.occupation) < 0) p.occupations.unshift(p.occupation);
      if (!p.occupation && p.occupations.length) p.occupation = p.occupations[0];
      return p;
    } catch (_) { return { name: '', identity: '', occupation: '', occupations: [], major: '', city: '', tools: [], goals: [], constraints: [] }; }
  }
  function saveHubProfileLocal(p) {
    try {
      var clean = Object.assign({}, p || {});
      delete clean._autoFilled;
      localStorage.setItem(HUB_PROFILE_KEY, JSON.stringify(clean));
    } catch (_) {}
  }
  function webStateProfileHints() {
    var out = { name: '', occupation: '', city: '' };
    try {
      var st = D.loadState() || {};
      out.name = String(st.userName || (st.user && st.user.name) || '').trim();
      var occId = String(st.occupationId || '').trim();
      if (occId && occId !== 'office' && occId !== 'other' && typeof D.getOccupationPreset === 'function') {
        var preset = D.getOccupationPreset(occId);
        var label = preset && preset.name ? String(preset.name).trim() : '';
        if (label && label !== '其他 / 自定义') out.occupation = label;
      }
      if (st.weather && st.weather.city) {
        out.city = String(st.weather.city).split(/[·•|,，/]/)[0].trim();
      }
    } catch (_) {}
    return out;
  }
  // 画像为空时自动带入原站本机数据（称呼 / 已选职业 / 天气城市），不覆盖用户已保存的画像
  function getEffectiveHubProfile() {
    var p = loadHubProfile();
    var hints = webStateProfileHints();
    var auto = [];
    var rawProfile = null;
    try { rawProfile = JSON.parse(localStorage.getItem(HUB_PROFILE_KEY) || 'null'); } catch (_) { rawProfile = null; }
    // 用户已经在画像里显式管理过职业（包括故意清空/移除），就不再从原站状态回填职业，避免删不掉
    var occExplicit = !!(rawProfile && typeof rawProfile === 'object' && (
      Object.prototype.hasOwnProperty.call(rawProfile, 'occupations') ||
      Object.prototype.hasOwnProperty.call(rawProfile, 'occupation')
    ));
    if (!String(p.name || '').trim() && hints.name) { p.name = hints.name; auto.push('称呼'); }
    if (!occExplicit && !hubProfileOccList(p).length && hints.occupation) {
      p.occupation = hints.occupation;
      p.occupations = [hints.occupation];
      auto.push('职业');
    }
    if (!String(p.city || '').trim() && hints.city) { p.city = hints.city; auto.push('城市'); }
    p._autoFilled = auto;
    return p;
  }
  function syncHubProfileFromWebState(p) {
    var hints = webStateProfileHints();
    var changed = [];
    if (hints.name) { p.name = hints.name; changed.push('称呼'); }
    if (hints.occupation) {
      var list = hubProfileOccList(p).filter(function (x) { return x !== hints.occupation; });
      p.occupations = [hints.occupation].concat(list);
      p.occupation = hints.occupation;
      changed.push('职业');
    }
    if (hints.city) { p.city = hints.city; changed.push('城市'); }
    return changed;
  }
  function hubSplitList(text) {
    return String(text || '').split(/[,，、;\n]+/).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function hubJoinList(arr) { return (arr || []).join('，'); }
  function hubCompleteness(p) {
    var fields = [p.name, p.identity || p.occupation, p.occupation, p.major, p.city, (p.tools || []).length ? '1' : '', (p.goals || []).length ? '1' : '', (p.constraints || []).length ? '1' : ''];
    return Math.round(fields.filter(Boolean).length / fields.length * 100);
  }
  function hubProfileOccList(p) {
    var list = [];
    if (p && Array.isArray(p.occupations)) {
      p.occupations.forEach(function (x) { x = String(x || '').trim(); if (x && list.indexOf(x) < 0) list.push(x); });
    }
    if (p && p.occupation) {
      var prim = String(p.occupation).trim();
      if (prim && list.indexOf(prim) < 0) list.unshift(prim);
    }
    if (!list.length && p && p.identity) {
      var idt = String(p.identity).trim();
      if (idt) list.push(idt);
    }
    return list;
  }
  function hubRoleKey(p) {
    var list = hubProfileOccList(p);
    for (var i = 0; i < list.length; i++) {
      var role = findHubRoleByText(list[i]);
      if (role && role.key !== 'other') return role.key;
    }
    var role2 = findHubRoleByText([p.occupation, p.identity].join(' '));
    return role2 && role2.key !== 'other' ? role2.key : '';
  }
  function hubRoleKeys(p) {
    var list = hubProfileOccList(p);
    var keys = [];
    list.forEach(function (occ) {
      var r = findHubRoleByText(occ);
      if (r && r.key !== 'other' && keys.indexOf(r.key) < 0) keys.push(r.key);
    });
    if (!keys.length && p && p.identity) {
      var r2 = findHubRoleByText(p.identity);
      if (r2 && r2.key !== 'other') keys.push(r2.key);
    }
    return keys;
  }
  function hubRecommendedRanked(profile, st, limit, includeInstalled) {
    var installed = {};
    (st.customModules || []).forEach(function (c) { if (c && c.name) installed[c.name] = true; });
    var occList = hubProfileOccList(profile);
    var text = [profile.goals || [], profile.tools || [], profile.constraints || [], occList.join(' '), profile.major].join(' ').toString().toLowerCase();
    var roleKeys = hubRoleKeys(profile);
    var list = [];
    HUB_TEMPLATES.forEach(function (t) {
      if (installed[t.name] && !includeInstalled) return;
      var score = 0;
      if (t.careerRoles && t.careerRoles.length) {
        var matchedIdx = -1;
        for (var i = 0; i < roleKeys.length; i++) {
          if (t.careerRoles.indexOf(roleKeys[i]) >= 0) { matchedIdx = i; break; }
        }
        if (matchedIdx < 0) return;
        score += matchedIdx === 0 ? 5 : 3;
      }
      (t.keywords || []).forEach(function (kw) { if (text.indexOf(String(kw).toLowerCase()) >= 0) score += 2; });
      list.push({ tpl: t, score: score, installed: !!installed[t.name] });
    });
    list.sort(function (a, b) { return b.score - a.score; });
    return list.slice(0, limit || 4);
  }
  function hubRecommended(profile, st, limit) {
    return hubRecommendedRanked(profile, st, limit, false).map(function (x) { return x.tpl; });
  }
  function hubTemplateCard(tpl, compact, alreadyAdded) {
    return '<div class="wr-hub-tpl">' +
      '<div class="wr-hub-tpl-ico">' + wrEsc(tpl.icon) + '</div>' +
      '<div class="wr-hub-tpl-main">' +
        '<div class="wr-hub-tpl-title">' + wrEsc(tpl.name) + ' <span class="soft-tag">' + wrEsc(tpl.category) + '</span></div>' +
        '<div class="wr-hub-tpl-desc">' + wrEsc(tpl.desc) + '</div>' +
      '</div>' +
      '<button type="button" class="glass-btn ' + (alreadyAdded ? 'done-pill' : 'accent') + ' wr-hub-tpl-add" data-wr-hub-add="' + wrEsc(tpl.id) + '"' + (alreadyAdded ? ' disabled' : '') + '>' + (alreadyAdded ? '已添加' : '添加') + '</button>' +
    '</div>';
  }
  function exportHubData() {
    try {
      var st = D.loadState();
      var blob = new Blob([JSON.stringify(st, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'wisdom-web36-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      wrToast('已导出本机数据 JSON');
    } catch (_) { wrToast('导出失败'); }
  }
  function importHubDataFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result || '{}'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('bad');
        try { localStorage.setItem(RESTORE_PENDING_KEY, JSON.stringify(parsed)); } catch (_) {}
        D.saveState(parsed);
        wrToast('数据导入成功，正在刷新…');
        reloadAfterSync(250);
      } catch (_) { wrToast('导入失败：文件不是有效 JSON'); }
    };
    reader.readAsText(file, 'utf-8');
  }
  function clearHubLocalData() {
    // 不覆盖/不干扰尚未完成的云端恢复流程
    var hasPendingRestore = false;
    try { hasPendingRestore = !!localStorage.getItem(RESTORE_PENDING_KEY); } catch (_) {}
    if (hasPendingRestore) {
      wrToast('有待恢复的云端数据尚未完成，请刷新页面或完成恢复后再清空本机数据');
      return;
    }
    if (!window.confirm('确定清空本机数据吗？\n\n将清空本机：首页模块、待办/睡眠/心情/课表等本地记录、本机画像、本机小智聊天记录与本地记忆标记、排序模式与手动顺序、隐藏/折叠偏好、主题点缀、使用统计与偏好、工作台账、本地采纳记录、职业模块缓存、提醒记录和每日轻建议偏好/反馈。\n\n将保留：当前登录凭据（token 与邮箱）和云端账号数据（不会自动删除）。\n\n此操作不可恢复。')) return;
    var syncCloud = false;
    if (getToken()) {
      // 已登录时，只有用户在这里明确点击“确定”才会把空 state 同步到云端
      syncCloud = window.confirm('当前已登录账号：是否同时用空状态覆盖云端同步数据？\n\n点击“确定”：仅把这份空的本机状态同步到云端（覆盖云端首页状态/记录）；不会删除云端账号、画像、聊天记录和小智长期记忆。\n点击“取消”：仅清空本机数据，不改动云端数据，并暂停本机自动同步，直到重新登录或在设置里点击「上传本机到云端」。');
    }
    try {
      // 取消之前尚未触发的自动云同步计时器
      try { if (cloudSyncTimer) { clearTimeout(cloudSyncTimer); cloudSyncTimer = null; } } catch (_) {}
      // 仅清除以 wisdom_ 开头的数据，保留登录凭据与页面上的无关数据
      var toRemove = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k) continue;
        if (k.indexOf('wisdom_') === 0 && k !== TOKEN_KEY && k !== EMAIL_KEY) toRemove.push(k);
      }
      toRemove.forEach(function (key) { try { localStorage.removeItem(key); } catch (_) {} });
      var empty = (typeof D.createEmptyState === 'function') ? D.createEmptyState() : {};
      if (getToken() && syncCloud) {
        try { localStorage.removeItem(CLOUD_SYNC_PAUSED_KEY); } catch (_) {}
        wrToast('已清空本机数据并同步空状态到云端，正在刷新…');
      } else if (getToken()) {
        // 仅清本机：标记暂停自动云同步，避免刷新/后续保存把空 state 悄悄推到云端
        try { localStorage.setItem(CLOUD_SYNC_PAUSED_KEY, '1'); } catch (_) {}
        wrToast('已清空本机数据（云端未改动，自动同步已暂停），正在刷新…');
      } else {
        wrToast('已清空本机数据，正在刷新…');
      }
      try { localStorage.setItem(RESTORE_PENDING_KEY, JSON.stringify(empty)); } catch (_) {}
      D.saveState(empty);
      reloadAfterSync(250);
    } catch (_) { wrToast('清空失败'); }
  }
  /* ======================================================================
     任意职业首页优先模块：AI 生成 + 本地兜底 + 缓存 + 动态职业预设
     ====================================================================== */
  var OCC_MODULE_CACHE_KEY = 'wisdom_occ_module_cache_v1';

  function occHash(str) {
    var h = 5381;
    str = String(str || '');
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }
  function occCacheKey(text) { return String(text || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
  function normalizeOccText(text) { return String(text || '').trim().replace(/\s+/g, ' ').slice(0, 40); }
  function customOccPresetId(name) { return 'custom_' + occHash(occCacheKey(name)); }
  function readOccModuleCache() {
    try {
      var o = JSON.parse(localStorage.getItem(OCC_MODULE_CACHE_KEY) || '{}');
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (_) { return {}; }
  }
  function writeOccModuleCache(cache) {
    try { localStorage.setItem(OCC_MODULE_CACHE_KEY, JSON.stringify(cache || {})); } catch (_) {}
  }
  var OCC_ICON_KEYS = ['sun', 'meal', 'fitness', 'sport', 'sleep', 'heart', 'pill', 'check', 'note', 'school', 'shirt', 'game', 'water', 'star'];
  // 本地兜底：覆盖常见非内置职业；任何未命中的职业也会生成与该职业名字绑定的核心工作模块
  function localOccModulesFor(occName) {
    var occ = normalizeOccText(occName) || '我的职业';
    var rules = [
      // ===== 公共安全 / 执法 / 纪律部队：工作模块全部置前 =====
      { re: /刑侦|刑警|侦查|经侦|禁毒|网安|刑事技术/, mods: [
        { name: '案件线索梳理', desc: '梳理在办案件的线索、证据链、涉案人员与待核查事项', category: '职业', icon: 'note', color: '#4A78C2', kind: 'table', cols: ['案件/线索编号', '线索/证据', '核实状态', '下一步'] },
        { name: '走访与取证记录', desc: '登记走访对象、取证时间地点、证据清单与合法性要点', category: '职业', icon: 'check', color: '#60798C', kind: 'table', cols: ['日期', '对象/地点', '取证内容', '移交/备注'] },
        { name: '审讯与笔录整理', desc: '整理讯问/询问要点、笔录时间与待补证细节', category: '职业', icon: 'note', color: '#8A6BA8', kind: 'table', cols: ['案件', '时间/地点', '关键供述/陈述', '待核实'] },
        { name: '案卷与呈批文书', desc: '跟进案卷材料、侦查期限、呈请审批与法律文书', category: '职业', icon: 'check', color: '#3F7FA6', kind: 'table', cols: ['案卷/文书', '当前阶段', '法定期限', '备注'] },
        { name: '值班备勤与交接', desc: '记录值班时段、备勤力量、警情交接与待办', category: '职业', icon: 'check', color: '#6B57D6', kind: 'table', cols: ['时段', '值班/备勤', '交接事项', '跟进人'] }
      ]},
      { re: /公安|警察|民警|辅警|交警|治安|特警|狱警|边检|海关|司法警察|警务|派出所/, mods: [
        { name: '警情与案件记录', desc: '登记接处警、案件进展、处理结果与待跟进事项', category: '职业', icon: 'note', color: '#4A78C2', kind: 'table', cols: ['日期/时间', '警情/案件', '处理状态', '下一步'], tasks: [
          { title: '整理今日接处警与案件', desc: '补齐警情编号、时间、地点、当事人与处理结果', amountOrDuration: '10 分钟', tips: '记录要素齐全、客观准确' },
          { title: '跟进未结警情与案件', desc: '逐项核对未结事项的下一步、责任人和时限', amountOrDuration: '10 分钟', tips: '需要移交或上报的及时按流程办理' },
          { title: '台账与保密自查', desc: '检查工作记录是否完整，敏感信息是否妥善保管', amountOrDuration: '2 分钟', tips: '遵守单位保密与数据规范' }
        ] },
        { name: '巡逻执勤排班', desc: '记录巡逻路线、执勤岗位、时段安排与交接事项', category: '职业', icon: 'check', color: '#60798C', kind: 'table', cols: ['日期/时段', '区域/岗位', '执勤人员', '交接事项'], tasks: [
          { title: '确认今日巡逻/执勤任务', desc: '核对班次、路线、重点部位与装备携带', amountOrDuration: '5 分钟', tips: '出发前检查执法记录仪、对讲机与证件' },
          { title: '完成执勤与巡逻记录', desc: '按路线巡查并登记发现的问题、处置情况', amountOrDuration: '按班次', tips: '重点区域多看一眼，异常情况及时上报' },
          { title: '下班交接', desc: '在台账写明未处理完的事项与下一班注意点', amountOrDuration: '5 分钟', tips: '交接清楚，责任到人' }
        ] },
        { name: '案卷与文书整理', desc: '整理案卷材料、行政/刑事文书、期限与归档', category: '职业', icon: 'note', color: '#3F7FA6', kind: 'table', cols: ['案卷/文书', '当前阶段', '办理期限', '备注'], tasks: [
          { title: '梳理待办文书与案卷', desc: '列出今天需要制作、补正或归档的文书清单', amountOrDuration: '10 分钟', tips: '优先处理临近法定期限的事项' },
          { title: '补齐材料与核对要素', desc: '检查签名、日期、证据目录与附件是否齐全', amountOrDuration: '15 分钟', tips: '对照规范逐项核对，避免退回补正' },
          { title: '登记归档与期限', desc: '把办理进度和下一步写进台账', amountOrDuration: '5 分钟', tips: '注明经办人与截止时间' }
        ] },
        { name: '群众沟通与回访', desc: '记录群众求助、矛盾纠纷调处、回访反馈与满意度', category: '职业', icon: 'heart', color: '#C77B8C', kind: 'table', cols: ['对象/事项', '诉求/问题', '处理结果', '回访情况'], tasks: [
          { title: '梳理今日群众事项', desc: '列出报警人、求助群众或当事人的待回复事项', amountOrDuration: '5 分钟', tips: '区分紧急程度，先回应最急的' },
          { title: '沟通与调处并记录', desc: '按流程耐心解释、依法调处，记录双方意见与结果', amountOrDuration: '15 分钟', tips: '保持客观中立，注意方式方法' },
          { title: '回访与满意度记录', desc: '对已处理事项做一次回访，登记反馈', amountOrDuration: '5 分钟', tips: '未解决的写明原因和下一步' }
        ] },
        { name: '体能技能训练', desc: '记录体能锻炼、警务技能、应急演练与恢复（工作优先后的体能保障）', category: '健康', icon: 'fitness', color: '#6B9B6E', kind: 'trend', tasks: [
          { title: '完成今日体能训练', desc: '按训练计划完成力量、耐力或柔韧练习', amountOrDuration: '20 分钟', tips: '训练前热身，量力而行' },
          { title: '警务技能/应急演练', desc: '练习队列、控制技能、应急处置或装备使用', amountOrDuration: '15 分钟', tips: '按教学规范练习，注意安全' },
          { title: '拉伸恢复与记录', desc: '记录训练内容和身体感受，保证睡眠恢复', amountOrDuration: '5 分钟', tips: '高强度训练后注意补水和拉伸' }
        ] }
      ]},
      { re: /消防|应急救援|救援队/, mods: [
        { name: '出警与救援记录', desc: '记录接警时间、事故类型、处置过程与复盘要点', category: '职业', icon: 'note', color: '#B45309', kind: 'table', cols: ['时间', '警情/事故', '处置结果', '复盘要点'] },
        { name: '装备与车辆检查', desc: '检查消防车辆、器材装备、防护装具与库存', category: '职业', icon: 'check', color: '#4A78C2', kind: 'table', cols: ['装备/车辆', '检查结果', '问题', '处理'] },
        { name: '训练与演练', desc: '记录体技能训练、实战演练与安全要点', category: '职业', icon: 'fitness', color: '#6B9B6E', kind: 'trend' },
        { name: '值班备勤交接', desc: '记录值班力量、车辆在位与交接事项', category: '职业', icon: 'check', color: '#6B57D6', kind: 'table', cols: ['时段', '值班人员', '车辆/装备状态', '交接事项'] }
      ]},
      { re: /军人|部队|士兵|士官|军官|武警|军校/, mods: [
        { name: '训练与体能记录', desc: '记录今日训练科目、成绩与身体状态', category: '职业', icon: 'fitness', color: '#6B9B6E', kind: 'trend' },
        { name: '执勤值班记录', desc: '记录岗哨、值班、公差与交接事项', category: '职业', icon: 'check', color: '#60798C', kind: 'table', cols: ['日期/时段', '岗位/任务', '人员', '交接事项'] },
        { name: '装备维护', desc: '检查个人装具、武器装备与维护保养情况', category: '职业', icon: 'check', color: '#4A78C2', kind: 'table', cols: ['装备', '状态', '保养/维修', '备注'] },
        { name: '学习与复盘', desc: '政治教育、条令学习与训练复盘', category: '成长', icon: 'star', color: '#6B57D6', kind: 'trend' }
      ]},
      { re: /法官|检察官|法院|检察院|书记员|司法|仲裁/, mods: [
        { name: '案件排期与期限', desc: '跟进在办案件排期、审限/诉期与待办事项', category: '职业', icon: 'check', color: '#4A78C2', kind: 'table', cols: ['案件/案号', '当前阶段', '期限节点', '下一步'] },
        { name: '庭审与笔录记录', desc: '整理庭审要点、争议焦点、笔录与当庭决定', category: '职业', icon: 'note', color: '#60798C', kind: 'table', cols: ['案件', '开庭/询问时间', '争议焦点', '待办'] },
        { name: '法律文书处理', desc: '起草、校对判决/起诉/审查等法律文书', category: '职业', icon: 'note', color: '#3F7FA6', kind: 'table', cols: ['文书', '案件', '完成进度', '校对/送达'] },
        { name: '案卷归档与学习', desc: '案卷装订归档、类案检索与业务学习', category: '成长', icon: 'star', color: '#6B57D6', kind: 'trend' }
      ]},
      { re: /社工|社区|网格员|街道|民政/, mods: [
        { name: '居民走访记录', desc: '记录入户走访、重点人群情况与需求', category: '职业', icon: 'heart', color: '#C77B8C', kind: 'table', cols: ['日期', '走访对象/楼栋', '情况/需求', '跟进'] },
        { name: '居民诉求台账', desc: '登记居民反映的问题、办理进度与回访结果', category: '职业', icon: 'note', color: '#4A78C2', kind: 'table', cols: ['诉求事项', '来源', '办理状态', '回访'] },
        { name: '活动组织', desc: '策划和记录社区活动、志愿者与场地物资安排', category: '职业', icon: 'check', color: '#6B9B6E', kind: 'table', cols: ['活动/事项', '时间地点', '负责人', '进展'] },
        { name: '政策学习与复盘', desc: '学习民政/社区政策并复盘工作', category: '成长', icon: 'star', color: '#6B57D6', kind: 'trend' }
      ]},
      // ===== 常见非预置职业 =====
      { re: /摄影|摄像|拍照|录像|剪辑|视频|影视|后期/, mods: [
        ['拍摄排期与计划', '记录约拍/拍摄档期、地点、客户要求与准备清单'],
        ['作品集与修图', '整理精选作品、修图进度与发布渠道'],
        ['器材与素材备份', '检查相机镜头电池、存储卡与照片备份'],
        ['客户沟通与报价', '记录客户需求、报价、定金与交付节点']
      ]},
      { re: /宠物|兽医|训犬|美容师/, mods: [
        ['服务预约管理', '记录预约时间、客户联系方式与服务项目'],
        ['客户宠物档案', '记录宠物品种、性格、健康与护理偏好'],
        ['护理与诊疗记录', '记录每次护理/诊疗内容、用药与注意事项'],
        ['技能与案例积累', '沉淀技术要点、案例作品与进修学习']
      ]},
      { re: /健身|瑜伽|普拉提|教练|运动康复/, mods: [
        ['训练计划与排课', '安排今日训练内容、课程与强度'],
        ['学员档案与跟进', '记录学员目标、身体情况与反馈'],
        ['体测与进度', '记录体重体脂、力量或柔韧度变化'],
        ['饮食与恢复', '记录饮食建议、睡眠与拉伸恢复']
      ]},
      { re: /主播|博主|自媒体|UP主|up主|播客|直播|网红/, mods: [
        ['内容选题库', '收集选题灵感、素材与参考账号'],
        ['发布与直播排期', '安排拍摄、剪辑、直播与发布时间'],
        ['粉丝互动记录', '记录评论、私信、社群反馈与回访'],
        ['数据复盘', '复盘播放、互动、涨粉与转化数据']
      ]},
      { re: /咖啡|烘焙|餐饮|厨师|调酒|茶艺|甜品/, mods: [
        ['出品与配方记录', '记录今日出品、配方调整与口味反馈'],
        ['食材库存', '盘点原料、保质期与采购清单'],
        ['新品研发', '记录新品测试、成本与改进方向'],
        ['顾客反馈', '收集顾客评价、复购与建议']
      ]},
      { re: /司机|配送|骑手|货运|网约车|快递/, mods: [
        ['出车与路线', '记录出车时间、路线、订单与行程'],
        ['收入与流水', '记录今日流水、油电成本与平台奖励'],
        ['车辆保养', '检查车况、保养、保险与证件到期'],
        ['安全与休息', '提醒不疲劳驾驶、按时休息与防护']
      ]},
      { re: /房产|中介|经纪|置业/, mods: [
        ['房源跟进', '记录房源状态、价格与钥匙信息'],
        ['客户带看', '记录客户需求、带看反馈与意向'],
        ['成交与合同', '跟进签约、贷款、过户与佣金'],
        ['市场学习', '记录片区行情、政策与竞品']
      ]},
      { re: /翻译|写作|编辑|文案|撰稿|作者/, mods: [
        ['稿件进度', '记录选题、字数进度、截稿与修改'],
        ['术语与素材库', '积累常用术语、金句、参考资料'],
        ['客户交稿', '记录客户需求、交稿时间与反馈'],
        ['阅读积累', '记录阅读、输入与灵感摘抄']
      ]},
      { re: /音乐|乐手|歌手|编曲|作曲|录音|乐器/, mods: [
        ['练习计划', '记录今天练琴/练声内容与时长'],
        ['曲目与作品', '整理原创、翻唱、Demo 与作品进度'],
        ['演出录音排期', '记录排练、演出、录音与设备检查'],
        ['乐理与听感学习', '记录乐理、编曲技巧与赏析笔记']
      ]},
      { re: /舞蹈|演员|模特|表演|播音|主持/, mods: [
        ['训练计划', '记录基本功、台词、形体与排练内容'],
        ['试镜与作品', '整理试镜机会、作品集与投递进度'],
        ['形体与嗓音', '记录护嗓、拉伸、体态与状态管理'],
        ['演出排期', '记录排练、演出、通告与行程']
      ]},
      { re: /美发|美甲|化妆|造型|纹绣/, mods: [
        ['客户预约', '记录预约时间、项目与服务进度'],
        ['作品集', '整理前后对比作品与发布平台'],
        ['工具与耗材', '检查工具消毒、耗材库存与补货'],
        ['客户偏好档案', '记录客户风格偏好、过敏与注意事项']
      ]},
      { re: /手工|手作|陶艺|木工|刺绣|编织|皮具/, mods: [
        ['作品进度', '记录当前作品步骤、耗时与难点'],
        ['材料库存', '盘点材料、工具与补货清单'],
        ['订单与发货', '跟进定制订单、包装与物流'],
        ['灵感与款式', '收集款式参考、配色与新创意']
      ]},
      { re: /电商|淘宝|店铺|微商|带货/, mods: [
        ['商品与库存', '记录商品上架、库存与补货'],
        ['订单处理', '跟进订单、发货、售后与异常'],
        ['数据复盘', '复盘流量、转化、客单价与退款'],
        ['客服反馈', '整理高频问题、评价与改进']
      ]},
      { re: /空乘|航空|飞行|机组|机场/, mods: [
        ['航班排班', '记录航班、时区、航前准备与签到'],
        ['客舱服务要点', '整理服务流程、特殊旅客与应急要点'],
        ['时差与休息', '管理倒时差、睡眠与体能恢复'],
        ['应急演练', '记录安全演练、设备检查与复训']
      ]},
      { re: /建筑|工程|施工|土木|造价|监理|测绘/, mods: [
        ['项目进度', '记录施工/设计节点、进度与阻碍'],
        ['现场安全', '检查安全交底、隐患与整改'],
        ['图纸与规范', '记录图纸变更、规范标准与交底'],
        ['验收与签证', '跟进验收、签证、计量与资料归档']
      ]},
      { re: /农业|种植|养殖|园艺|花艺|农场/, mods: [
        ['农事日历', '记录播种、浇水、施肥与采收安排'],
        ['水肥与饲料', '记录水肥/饲料用量与库存'],
        ['病虫害观察', '记录异常情况、处理方式与效果'],
        ['收成与销售', '记录产量、品质、价格与销售渠道']
      ]},
      { re: /金融|投资|证券|理财|基金|银行/, mods: [
        ['行情与复盘', '记录市场变化、交易与复盘结论'],
        ['持仓与风险', '检查仓位、风险敞口与止损计划'],
        ['客户与交易记录', '记录客户需求、沟通与产品配置'],
        ['行业学习', '记录研报、政策与专业知识学习']
      ]},
      { re: /人事|HR|hr|招聘|猎头/, mods: [
        ['招聘进度', '跟进岗位需求、候选人 Pipeline 与面试'],
        ['候选人跟进', '记录沟通、Offer 与入职安排'],
        ['员工事务', '记录入离职、考勤、社保与员工关系'],
        ['培训与制度', '整理培训计划、制度更新与宣导']
      ]},
      { re: /行政|文员|助理|秘书|前台/, mods: [
        ['日程与会议', '安排日程、会议室、会议纪要与待办'],
        ['文件与归档', '整理文件、合同、证照与归档'],
        ['采购与报销', '跟进办公用品、采购与报销'],
        ['待办跟进', '记录领导交办与跨部门待办']
      ]},
      { re: /物流|仓库|采购|供应链|外贸|跟单/, mods: [
        ['库存盘点', '核对库存数量、库位与差异'],
        ['订单与发货', '跟进订单、备货、发货与签收'],
        ['供应商跟进', '记录询价、交期、质量与对账'],
        ['成本核对', '核对采购成本、运费与损耗']
      ]},
      { re: /保险|咨询|顾问|规划师/, mods: [
        ['客户需求', '记录客户情况、需求分析与方案要点'],
        ['方案与跟进', '跟进方案讲解、异议处理与签约'],
        ['案例复盘', '复盘咨询/成交案例与经验'],
        ['专业知识', '记录产品条款、政策与专业学习']
      ]},
      { re: /旅游|导游|民宿|酒店|旅行规划/, mods: [
        ['行程与预订', '记录行程、预订、门票与交通'],
        ['客户沟通', '跟进客户需求、变更与反馈'],
        ['亮点与介绍', '整理路线/房源亮点与讲解词'],
        ['评价复盘', '记录评价、投诉与改进措施']
      ]},
      { re: /讲师|培训|家教|助教/, mods: [
        ['备课与课程', '准备课程内容、课件与练习'],
        ['学员管理', '记录学员出勤、进度与问题'],
        ['学习反馈', '整理作业、测评与家长/学员反馈'],
        ['课程排期', '安排上课时间、场地与资料']
      ]},
      { re: /产品经理|项目经理|PM|pm|管理/, mods: [
        ['需求与优先级', '梳理需求、验收标准与优先级'],
        ['项目推进', '记录里程碑、风险与待协调事项'],
        ['会议与决策', '整理会议结论、决策与待办'],
        ['数据复盘', '记录关键指标变化与复盘结论']
      ]}
    ];
    for (var i = 0; i < rules.length; i++) {
      if (rules[i].re.test(occ)) {
        return rules[i].mods.map(function (m) {
          if (Array.isArray(m)) return { name: m[0], desc: m[1], category: '职业', icon: '', color: '', kind: '' };
          return Object.assign({ category: '职业', icon: '', color: '' }, m);
        });
      }
    }
    // 通用兜底：任意职业都生成以职业名命名的核心工作模块（工作相关优先）
    var shortName = occ.length > 6 ? occ.slice(0, 6) : occ;
    return [
      { name: shortName + '核心工作', desc: '记录今天与' + occ + '相关的核心任务、办理进度与待跟进事项', category: '职业', icon: 'note', color: '#4A78C2', kind: 'table', cols: ['日期', '工作事项', '进展', '下一步'] },
      { name: shortName + '专业能力', desc: '学习与' + occ + '相关的知识、技能、案例与规范，持续积累', category: '成长', icon: 'star', color: '#6B57D6', kind: 'trend' },
      { name: shortName + '服务协作', desc: '记录与服务对象、同事或合作方的沟通、交接与回访', category: '职业', icon: 'heart', color: '#C77B8C', kind: 'table', cols: ['对象/事项', '沟通要点', '处理结果', '下一步'] },
      { name: shortName + '工作复盘', desc: '复盘当天' + occ + '工作的完成情况、问题与改进', category: '成长', icon: 'check', color: '#60798C', kind: 'trend' }
    ];
  }

  function occModuleKind(name, def) {
    if (def && (def.kind === 'table' || def.kind === 'trend' || def.kind === 'tasks')) return def.kind;
    var n = String(name || '');
    if (/体能|训练|练习|学习|技能|复盘|进度|专注|阅读|分析|数据|行情|体测|考核|产出|收入|成本|作品|案例|研究|灵感|复盘/.test(n) && !/记录|登记|台账|整理|档案|案卷|文书|排期|排班|预约|库存|账单/.test(n)) return 'trend';
    if (/记录|台账|登记|档案|案卷|文书|排期|排班|预约|库存|盘点|订单|工单|流水|账务|对账|客户|线索|跟进|取证|笔录|配方|选题|素材|房源|行程|名单|值班|警情|案件|交接|器材|工具|材料|设备|回访|持仓|协作|沟通|报价|反馈|归档|审批|办理|排查|测评|评测|库$/.test(n)) return 'table';
    return 'tasks';
  }
  function inferOccTableCols(name) {
    var n = String(name || '');
    if (/案卷|文书|归档/.test(n)) return ['案卷/文书', '当前阶段', '期限', '备注'];
    if (/排班|排期|值班|日程|行程|演练/.test(n)) return ['日期/时段', '岗位/事项', '负责人', '交接备注'];
    if (/库存|盘点|材料|器材|工具|装备|车辆/.test(n)) return ['物品/装备', '数量/状态', '问题', '处理/补货'];
    if (/客户|线索|跟进|预约|回访|协作|沟通|群众|走访|反馈/.test(n)) return ['对象/事项', '时间', '进展', '下一步'];
    if (/账务|流水|收入|成本|价格|报价/.test(n)) return ['日期', '项目', '金额/数量', '备注'];
    if (/警情|案件|取证|审讯|笔录|线索/.test(n)) return ['日期', '事项', '状态', '下一步'];
    return ['日期', '事项', '进展', '备注'];
  }
  function pickOccModuleStyle(name, def, idx) {
    var n = String(name || '');
    var validIcon = function (ic) { return ic && OCC_ICON_KEYS.indexOf(ic) >= 0; };
    if (def && validIcon(def.icon)) return { icon: def.icon, color: def.color || '#0E7490' };
    if (/体能|训练|健身|运动|健康|恢复|护理/.test(n)) return { icon: 'fitness', color: '#6B9B6E' };
    if (/案卷|文书|档案|台账|线索|笔记|选题|素材|学习|研究|论文|文档|配方|记录|登记|报价/.test(n)) return { icon: 'note', color: '#4A78C2' };
    if (/排班|排期|值班|日程|行程|预约|计划|清单|盘点|核对|账务|审核|排查|交接/.test(n)) return { icon: 'check', color: '#60798C' };
    if (/客户|沟通|回访|服务|群众|协作|粉丝|学员|患者|宠物|照护|反馈/.test(n)) return { icon: 'heart', color: '#C77B8C' };
    var defs = [{ icon: 'note', color: '#4A78C2' }, { icon: 'check', color: '#60798C' }, { icon: 'star', color: '#6B57D6' }, { icon: 'heart', color: '#C77B8C' }];
    return defs[(idx || 0) % defs.length];
  }
  function enrichOccModuleDef(def, idx) {
    var name = String(def && def.name || '').trim();
    if (!name) return null;
    var out = {
      name: name.slice(0, 24),
      desc: String(def.desc || '').trim().slice(0, 200),
      category: String(def.category || '职业').trim().slice(0, 10) || '职业',
      icon: String(def.icon || '').slice(0, 8),
      color: String(def.color || '').slice(0, 20)
    };
    out.kind = occModuleKind(out.name, def);
    out.cols = Array.isArray(def.cols) && def.cols.length ? def.cols.slice(0, 5).map(function (c) { return String(c).slice(0, 16); }) : (out.kind === 'table' ? inferOccTableCols(out.name) : []);
    if (Array.isArray(def.tasks) && def.tasks.length) {
      out.tasks = def.tasks.slice(0, 4).map(function (t) {
        return typeof t === 'string' ? { title: t.slice(0, 40), desc: '', amountOrDuration: '10 分钟', tips: '' } : {
          title: String(t.title || '').slice(0, 40),
          desc: String(t.desc || '').slice(0, 160),
          amountOrDuration: String(t.amountOrDuration || t.durationOrAmount || '10 分钟').slice(0, 20),
          tips: String(t.tips || '').slice(0, 120)
        };
      }).filter(function (t) { return t.title; });
    }
    if (out.kind === 'table' && !out.cols.length) out.cols = inferOccTableCols(out.name);
    var style = pickOccModuleStyle(out.name, null, idx || 0);
    if (!OCC_ICON_KEYS.includes(out.icon)) out.icon = style.icon;
    if (!out.color) out.color = style.color;
    return out;
  }
  function normalizeOccModuleDefs(raw, occName) {
    var list = Array.isArray(raw) ? raw : [];
    var out = [];
    var seen = {};
    list.forEach(function (m) {
      if (!m) return;
      var def = enrichOccModuleDef(typeof m === 'string' ? { name: m } : m, out.length);
      if (!def) return;
      var k = def.name.toLowerCase();
      if (seen[k]) return;
      seen[k] = true;
      out.push(def);
    });
    if (!out.length) {
      return localOccModulesFor(occName).map(function (m, idx) { return enrichOccModuleDef(m, idx); }).filter(Boolean);
    }
    return out.slice(0, 5);
  }

  function getOccupationModulesQuick(occName) {
    var occ = normalizeOccText(occName);
    if (!occ) return { source: 'local', modules: [] };
    var cache = readOccModuleCache();
    var key = occCacheKey(occ);
    var entry = cache[key];
    if (entry && entry.v === 2 && Array.isArray(entry.modules) && entry.modules.length) {
      return { source: entry.source === 'ai' ? 'ai' : 'local', modules: normalizeOccModuleDefs(entry.modules, occ) };
    }
    var local = normalizeOccModuleDefs(localOccModulesFor(occ), occ);
    cache[key] = { source: 'local', modules: local, ts: Date.now(), v: 2 };
    writeOccModuleCache(cache);
    return { source: 'local', modules: local };
  }

  async function ensureOccupationModules(occName) {
    var occ = normalizeOccText(occName);
    if (!occ) return { source: 'local', modules: [] };
    var cache = readOccModuleCache();
    var key = occCacheKey(occ);
    var entry = cache[key];
    if (entry && entry.v === 2 && entry.source === 'ai' && Array.isArray(entry.modules) && entry.modules.length && (Date.now() - (entry.ts || 0) < 30 * 86400000)) {
      return { source: 'ai', modules: normalizeOccModuleDefs(entry.modules, occ) };
    }
    if (getToken()) {
      try {
        var controller = new AbortController();
        var timer = setTimeout(function () { controller.abort(); }, 14000);
        var data;
        try {
          data = await apiFetch('/v1/agent/occupation-modules', {
            method: 'POST',
            body: { occupation: occ, profile: getEffectiveHubProfile(), existingModules: [], memoryPaused: isMemoryPaused() },
            signal: controller.signal
          });
        } finally { clearTimeout(timer); }
        var rawAi = data && Array.isArray(data.modules) ? data.modules : [];
        if (rawAi.length) {
          var aiMods = normalizeOccModuleDefs(rawAi, occ);
          cache = readOccModuleCache();
          cache[key] = { source: 'ai', modules: aiMods, ts: Date.now(), v: 2 };
          writeOccModuleCache(cache);
          return { source: 'ai', modules: aiMods };
        }
      } catch (_) {}
    }
    return getOccupationModulesQuick(occ);
  }

  function registerDynamicOccupationPreset(meta) {
    if (!window.WisdomData || !meta || !meta.id) return;
    var DD = window.WisdomData;
    if (!Array.isArray(DD.OCCUPATION_PRESETS)) return;
    var preset = {
      id: meta.id,
      occupationId: meta.id,
      name: String(meta.name || '自定义职业').slice(0, 40),
      icon: meta.icon || 'star',
      color: meta.color || '#6B57D6',
      desc: meta.desc || '自定义职业专属优先模块',
      moduleOrder: ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment', 'work'],
      cardOrder: ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment'],
      defaultEnabled: ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals'],
      welcomeTemplate: '{greeting}，{name}，今天 {pending} 项待办',
      isCustomDynamic: true
    };
    var existing = DD.OCCUPATION_PRESETS.find(function (x) { return x && x.id === meta.id; });
    if (existing) {
      existing.name = preset.name;
      existing.desc = preset.desc;
      if (!existing.moduleOrder) existing.moduleOrder = preset.moduleOrder;
      if (!existing.cardOrder) existing.cardOrder = preset.cardOrder;
      if (!existing.defaultEnabled) existing.defaultEnabled = preset.defaultEnabled;
      if (!existing.welcomeTemplate) existing.welcomeTemplate = preset.welcomeTemplate;
    } else {
      DD.OCCUPATION_PRESETS.push(preset);
    }
  }

  function buildOccWorkPlan(occName, def, idx) {
    var occ = normalizeOccText(occName) || '我的职业';
    var safeDef = enrichOccModuleDef(def || {}, idx || 0) || { name: '工作记录', desc: '', category: '职业', icon: 'note', color: '#4A78C2', kind: 'tasks', cols: [] };
    var name = safeDef.name;
    var kind = safeDef.kind || 'tasks';
    var icon = OCC_ICON_KEYS.indexOf(safeDef.icon) >= 0 ? safeDef.icon : pickOccModuleStyle(name, null, idx || 0).icon;
    var color = safeDef.color || pickOccModuleStyle(name, null, idx || 0).color;
    var cols = kind === 'table' ? (Array.isArray(safeDef.cols) && safeDef.cols.length ? safeDef.cols : inferOccTableCols(name)) : [];
    var tasks = [];
    if (Array.isArray(safeDef.tasks) && safeDef.tasks.length) {
      tasks = safeDef.tasks.map(function (t) {
        return { title: t.title, desc: t.desc || '', amountOrDuration: t.amountOrDuration || '10 分钟', tips: t.tips || t.desc || '', alternatives: [], done: false };
      });
    } else if (kind === 'table') {
      tasks = [
        { title: '梳理今日台账重点', desc: '结合' + occ + '当天安排，从「' + name + '」中明确 1~3 项需要登记或跟进的事项', amountOrDuration: '5 分钟', tips: '先列要点，再逐项处理', alternatives: [], done: false },
        { title: '处理并登记台账', desc: safeDef.desc + '；处理完及时在下方工作台账记一行', amountOrDuration: '20 分钟', tips: '写清时间、对象、结果与下一步', alternatives: [], done: false },
        { title: '核对与交接', desc: '下班前检查待跟进事项是否遗漏，必要时同步给同事', amountOrDuration: '5 分钟', tips: '确保信息准确，敏感内容妥善保管', alternatives: [], done: false }
      ];
    } else if (/复盘|总结/.test(name)) {
      tasks = [
        { title: '回顾今日完成事项', desc: '对照任务记录，列出完成的重点与未完成原因', amountOrDuration: '5 分钟', tips: '只写事实，不急着评价', alternatives: [], done: false },
        { title: '找出 1 个可改进点', desc: '围绕' + occ + '工作，找出明天可以做得更好的一个环节', amountOrDuration: '5 分钟', tips: '一次只改一件事', alternatives: [], done: false },
        { title: '写下明日最重要的一件事', desc: '为明天定一个清晰可执行的重点', amountOrDuration: '3 分钟', tips: '具体到动作和时间', alternatives: [], done: false }
      ];
    } else if (/学习|技能|专业|案例|研究|阅读|灵感|作品/.test(name)) {
      tasks = [
        { title: '确定今天的学习重点', desc: '从「' + name + '」中选一个与' + occ + '工作最相关的小主题', amountOrDuration: '5 分钟', tips: '主题越小越容易完成', alternatives: [], done: false },
        { title: '学习 / 练习 20 分钟', desc: safeDef.desc + '；边学边记下关键要点', amountOrDuration: '20 分钟', tips: '看完马上用自己的话复述一遍', alternatives: [], done: false },
        { title: '总结并记录', desc: '写下 1~3 条收获和 1 个明天想验证的问题', amountOrDuration: '5 分钟', tips: '记录到下方，方便回看', alternatives: [], done: false }
      ];
    } else if (/体能|训练|练习|健身|运动/.test(name)) {
      tasks = [
        { title: '热身 5 分钟', desc: '活动关节、动态拉伸，避免拉伤', amountOrDuration: '5 分钟', tips: '循序渐进，量力而行', alternatives: [], done: false },
        { title: '完成主训练', desc: safeDef.desc + '；按计划完成 15~20 分钟', amountOrDuration: '20 分钟', tips: '关注动作质量，不盲目加量', alternatives: [], done: false },
        { title: '拉伸恢复与记录', desc: '记录训练内容和身体感受，保证休息', amountOrDuration: '5 分钟', tips: '高强度后注意补水与睡眠', alternatives: [], done: false }
      ];
    } else {
      tasks = [
        { title: '明确今日重点', desc: '从「' + name + '」中选出今天最重要的 1 件事', amountOrDuration: '5 分钟', tips: '具体到可执行的动作', alternatives: [], done: false },
        { title: '推进核心工作', desc: safeDef.desc + '；专注推进 20 分钟', amountOrDuration: '20 分钟', tips: '先完成最关键的一步', alternatives: [], done: false },
        { title: '记录与安排下一步', desc: '在下方记录结果、待跟进事项与下次时间', amountOrDuration: '5 分钟', tips: '写清下一步和截止时间', alternatives: [], done: false }
      ];
    }
    tasks = tasks.slice(0, 4);
    var conclusion = '今天先完成「' + name + '」：' + tasks[0].title + (tasks[0].amountOrDuration ? '（' + tasks[0].amountOrDuration + '）' : '');
    var safety = [];
    if (/公安|警察|民警|辅警|交警|治安|特警|狱警|边检|海关|刑侦|刑警|侦查|消防|军人|部队|司法|法官|检察/.test(occ)) {
      safety.push('遵守单位执法/执勤程序、保密规定与数据安全要求，不在模块中记录涉密或敏感个人信息原文');
      safety.push('涉及现场处置、执法办案或应急救援，以单位规范、上级指令与专业人员意见为准');
    } else {
      safety.push('遵守所在单位的流程与保密要求，不在模块中记录敏感个人信息');
      safety.push('涉及法律、医疗、安全等专业判断，请以单位规范和专业人员意见为准');
    }
    var details = [
      { heading: '执行步骤', items: tasks.map(function (t, i) { return (i + 1) + '. ' + t.title + '：' + (t.desc || t.tips || ''); }) },
      { heading: '记录与可视化', items: (cols.length ? cols.map(function (c) { return c + '：在工作台账中逐条登记，便于交接与复盘'; }) : ['完成进度：勾选任务或打卡，自动生成近 7 天趋势', '过程记录：在下方写下关键进展、问题与下一步', '复盘要点：每周回看完成率，调整工作节奏']) }
    ];
    return {
      title: name,
      name: name,
      type: 'habit',
      category: safeDef.category || '职业',
      subtitle: (safeDef.category || '职业') + ' · ' + occ + '工作专属',
      icon: icon,
      color: color,
      conclusion: conclusion,
      cardConclusion: conclusion,
      cardReason: safeDef.desc,
      userGoal: safeDef.desc || name,
      reasons: [
        '针对「' + occ + '」的岗位工作优先设计',
        safeDef.desc || ('围绕' + name + '沉淀每天的关键进展'),
        '拆成 ' + tasks.length + ' 个可执行步骤，并配套' + (kind === 'table' ? '工作台账表格' : (kind === 'trend' ? '近 7 天趋势图' : '任务进度可视化'))
      ],
      tasks: tasks,
      dailyTips: tasks.map(function (t) { return { title: t.title, durationOrAmount: t.amountOrDuration, keyPoint: t.desc || t.tips }; }),
      safetyTips: safety,
      details: details,
      alternatives: [
        { title: '忙碌精简版', desc: '时间不够时只做第一步，保持记录不断档', tips: tasks.slice(0, 1).map(function (t) { return { title: t.title, durationOrAmount: '5 分钟', keyPoint: t.tips || t.desc }; }) },
        { title: '完整推进版', desc: '按完整流程推进三项任务并留下台账', tips: tasks.slice(0, 3).map(function (t) { return { title: t.title, durationOrAmount: t.amountOrDuration || '10 分钟', keyPoint: t.tips || t.desc }; }) }
      ],
      metrics: {
        items: [
          { label: '工作模块', value: name },
          { label: '今日任务', value: tasks.length + ' 项' },
          { label: '记录方式', value: kind === 'table' ? '工作台账表格' : (kind === 'trend' ? '7 天趋势图' : '任务打卡') }
        ],
        dailyTarget: tasks.length,
        unit: '项',
        track: 'tasks'
      },
      visualization: {
        type: kind === 'table' ? 'table' : (kind === 'trend' ? 'trend' : 'tasks'),
        title: name + (kind === 'table' ? ' 工作台账' : ' 近 7 天趋势'),
        note: '在下方记录或勾选任务后自动更新'
      },
      recordFields: { placeholder: '记录今天在「' + name + '」上的进展、数据或待跟进事项…' },
      library: [],
      keyPrompts: tasks.slice(0, 3).map(function (t) { return ('执行「' + t.title + '」：' + (t.tips || t.desc || '按要点完成')).slice(0, 80); }),
      examples: tasks.slice(0, 2).map(function (t) { return t.title + '：' + (t.desc || t.tips || '').slice(0, 60); }),
      parsed: { raw: occ + ' · ' + name, inferred: ['职业专属工作模块（' + occ + '）'], defaults: [] },
      sourceNotes: [],
      altIndex: 0,
      planVersion: 2,
      _occPlanV2: true,
      occKind: kind,
      occName: occ,
      occTable: { cols: cols }
    };
  }

  function createOccCustomModule(occId, def, token, occName) {
    var enriched = enrichOccModuleDef(def || {}, 0);
    if (!enriched) return null;
    var name = enriched.name;
    var plan = buildOccWorkPlan(occName || (def && def.occName) || '', enriched, 0);
    return {
      id: 'occ_' + occId + '_' + token,
      presetId: token,
      occupationId: occId,
      presetVersion: 2,
      occAuto: true,
      occMeta: { occ: plan.occName, kind: plan.occKind },
      name: name,
      icon: plan.icon || enriched.icon || 'star',
      color: plan.color || enriched.color || '#0E7490',
      category: plan.category || enriched.category || '职业',
      goalInput: enriched.desc,
      plan: plan,
      checkIns: {},
      records: {},
      taskDone: {}
    };
  }

  function addOccupationModulesToState(st, occId, defs, prefix, usedNames, careerTokens, occName) {
    if (!st || !occId || !Array.isArray(defs)) return;
    st.customModules = Array.isArray(st.customModules) ? st.customModules : [];
    defs.forEach(function (def, idx) {
      if (!def || !def.name) return;
      var enriched = enrichOccModuleDef(def, idx);
      if (!enriched) return;
      var name = enriched.name;
      var dedupe = name.toLowerCase();
      if (usedNames[dedupe]) return;
      var token = prefix + occHash(dedupe);
      var existing = null;
      for (var i = 0; i < st.customModules.length; i++) {
        var c = st.customModules[i];
        if (c && c.occupationId === occId && c.name === name) { existing = c; break; }
      }
      if (existing) {
        if (!existing.presetId) existing.presetId = token;
        existing.occAuto = true;
        if (!existing.plan || !existing.plan._occPlanV2) {
          existing.plan = buildOccWorkPlan(occName || (existing.occMeta && existing.occMeta.occ) || '', enriched, idx);
          existing.icon = existing.plan.icon;
          existing.color = existing.plan.color;
          existing.category = existing.plan.category;
          if (!existing.goalInput) existing.goalInput = enriched.desc;
        }
        existing.occMeta = { occ: (existing.plan && existing.plan.occName) || occName || '', kind: (existing.plan && existing.plan.occKind) || enriched.kind };
        usedNames[dedupe] = true;
        if (careerTokens.indexOf(existing.presetId) < 0) careerTokens.push(existing.presetId);
        return;
      }
      var cm = createOccCustomModule(occId, enriched, token, occName);
      if (!cm) return;
      st.customModules.push(cm);
      usedNames[dedupe] = true;
      if (careerTokens.indexOf(token) < 0) careerTokens.push(token);
    });
  }

  function applyCustomOccupationProfileToWeb36(profile, opts) {
    try {
      var occ = normalizeOccText(opts.primaryCustom);
      if (!occ) return false;
      var mods = normalizeOccModuleDefs(opts.primaryModules && opts.primaryModules.modules || [], occ);
      var presetId = customOccPresetId(occ);
      var meta = {
        id: presetId,
        name: occ,
        icon: 'star',
        color: '#6B57D6',
        desc: occ + ' 专属优先模块'
      };
      registerDynamicOccupationPreset(meta);
      var st = D.loadState() || {};
      st.customModules = Array.isArray(st.customModules) ? st.customModules : [];
      function snap() {
        return JSON.stringify({
          occ: st.occupationId,
          co: st.cardOrder || [],
          en: st.enabledModules || {},
          cm: (st.customModules || []).map(function (c) { return [c && c.id, c && c.occupationId, c && c.presetId, c && c.name, !!(c && c.plan && c.plan._occPlanV2)]; }),
          tasks: (st.tasks || []).map(function (t) { return t && t.title; }),
          filt: st.homeFilter
        });
      }
      var prevSnap = snap();
      var regIds = D.MODULE_REGISTRY.map(function (m) { return m.id; });
      var preset = D.getOccupationPreset(presetId);
      var enabled = (preset && Array.isArray(preset.defaultEnabled) ? preset.defaultEnabled : ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals']).slice();
      var order = [];
      ((preset && preset.moduleOrder) || []).forEach(function (x) { if (regIds.indexOf(x) >= 0 && order.indexOf(x) < 0) order.push(x); });
      regIds.forEach(function (x) { if (order.indexOf(x) < 0) order.push(x); });
      st.occupationId = presetId;
      st.occupationChosen = true;
      st.moduleOrder = order;
      st.enabledModules = st.enabledModules || {};
      regIds.forEach(function (x) { st.enabledModules[x] = enabled.indexOf(x) >= 0; });
      st.homeFilter = 'all';

      var usedNames = {};
      var careerTokens = [];
      // 清理该职业下过时的自动占位模块（如旧版「公安每日重点」这类泛化模块）；有用户记录的一律保留
      var desiredNames = {};
      mods.forEach(function (m) { if (m && m.name) desiredNames[String(m.name).toLowerCase()] = true; });
      function occModHasRecords(c) {
        try {
          if (c.records && Object.keys(c.records).length) return true;
          if (c.checkIns && Object.keys(c.checkIns).some(function (k) { return !!c.checkIns[k]; })) return true;
          if (c.taskDone && Object.keys(c.taskDone).some(function (k) { var o = c.taskDone[k] || {}; return Object.keys(o).some(function (j) { return !!o[j]; }); })) return true;
        } catch (_) {}
        return false;
      }
      st.customModules = st.customModules.filter(function (c) {
        if (!c || c.occupationId !== presetId) return true;
        if (c.occMeta && c.occMeta.occ && occCacheKey(c.occMeta.occ) !== occCacheKey(occ)) return true;
        if (desiredNames[String(c.name || '').toLowerCase()]) return true;
        var isOldPlaceholder = /(每日重点|技能积累|协作沟通|复盘提升|核心任务|专业能力|服务协作|工作复盘)$/.test(String(c.name || '')) && !c.occAuto;
        var isEmpty = !occModHasRecords(c);
        if (isOldPlaceholder && isEmpty) return false;
        return true;
      });
      // 主职业（自定义）：AI 生成或本地兜底的专属模块，全部排到首页最前
      addOccupationModulesToState(st, presetId, mods, 'c_', usedNames, careerTokens, occ);
      // 其他自定义副职业（本地/缓存模块）
      (opts.otherCustoms || []).forEach(function (otherOcc) {
        var res = getOccupationModulesQuick(otherOcc);
        addOccupationModulesToState(st, presetId, res.modules, 'cy' + occHash(occCacheKey(otherOcc)) + '_', usedNames, careerTokens, otherOcc);
      });
      // 同时存在的内置副职业模块
      (opts.builtinRoles || []).forEach(function (role) {
        var roleMods = [];
        try { roleMods = D.buildOccupationPresetModules(role.webPreset) || []; } catch (_) { roleMods = []; }
        var defs = roleMods.map(function (pm) {
          return { name: pm && pm.name, desc: (pm && (pm.goalInput || (pm.plan && pm.plan.userReason))) || '', category: (pm && pm.plan && pm.plan.category) || '职业' };
        });
        addOccupationModulesToState(st, presetId, defs, role.key + '_', usedNames, careerTokens, role.label || occ);
      });

      var builtinTokens = {};
      var builtinOrder = [];
      ((preset && (preset.cardOrder || preset.moduleOrder)) || []).forEach(function (tok) {
        if (String(tok).indexOf('preset:') === 0) return;
        if (regIds.indexOf(tok) >= 0 && !builtinTokens[tok] && enabled.indexOf(tok) >= 0) { builtinTokens[tok] = true; builtinOrder.push(tok); }
      });
      regIds.forEach(function (id) {
        if (!builtinTokens[id] && enabled.indexOf(id) >= 0) { builtinTokens[id] = true; builtinOrder.push(id); }
      });
      st.cardOrder = careerTokens.map(function (t) { return 'preset:' + t; }).concat(builtinOrder);

      // 首页「今日三件要紧事」默认任务也贴合新职业
      var firstModName = (mods[0] && mods[0].name) || (occ + '每日重点');
      var secondModName = (mods[1] && mods[1].name) || (occ + '技能积累');
      var taskTitles = [
        '打开「' + firstModName + '」，完成今天最重要的 1 件事',
        '记录一次「' + secondModName + '」进展',
        '花 10 分钟复盘今天的' + occ + '收获与明日重点'
      ];
      st.tasks = st.tasks || [];
      var baseTs = Date.now();
      taskTitles.forEach(function (title, i) {
        if (!st.tasks.some(function (x) { return x && x.title === title; })) {
          st.tasks.push({ id: 't_occ_' + presetId + '_' + baseTs + '_' + i, title: title, category: 'work', priority: i === 0 ? 1 : 2, done: false, dueAt: null });
        }
      });

      st.customOccupationPresets = st.customOccupationPresets || {};
      st.customOccupationPresets[presetId] = meta;
      if (snap() === prevSnap) return false;
      var serialized = JSON.stringify(st);
      try { localStorage.setItem(RESTORE_PENDING_KEY, serialized); } catch (_) {}
      D.saveState(st);
      return true;
    } catch (_) { return false; }
  }

  function appendCustomModulesToBuiltinState(customOccs) {
    try {
      if (!customOccs || !customOccs.length) return false;
      var st = D.loadState() || {};
      var occId = st.occupationId;
      if (!occId) return false;
      st.customModules = Array.isArray(st.customModules) ? st.customModules : [];
      var usedNames = {};
      (st.customModules || []).forEach(function (c) {
        if (c && c.occupationId === occId && c.name) usedNames[String(c.name).toLowerCase()] = true;
      });
      var newTokens = [];
      customOccs.forEach(function (occ) {
        var res = getOccupationModulesQuick(occ);
        addOccupationModulesToState(st, occId, res.modules, 'cy' + occHash(occCacheKey(occ)) + '_', usedNames, newTokens, occ);
      });
      if (!newTokens.length) return false;
      var order = Array.isArray(st.cardOrder) ? st.cardOrder.slice() : [];
      var addTokens = newTokens.map(function (t) { return 'preset:' + t; });
      order = order.filter(function (t) { return addTokens.indexOf(t) < 0; });
      var insertAt = 0;
      while (insertAt < order.length && String(order[insertAt]).indexOf('preset:') === 0) insertAt++;
      st.cardOrder = order.slice(0, insertAt).concat(addTokens, order.slice(insertAt));
      var serialized = JSON.stringify(st);
      try { localStorage.setItem(RESTORE_PENDING_KEY, serialized); } catch (_) {}
      D.saveState(st);
      return true;
    } catch (_) { return false; }
  }

  // 统一入口：根据画像里的所有职业（内置 + 自定义），把对应优先模块置顶到首页
  async function applyProfileOccupationModules(profile) {
    var occList = hubProfileOccList(profile);
    var roles = [];
    var customOccs = [];
    function addRole(r) {
      if (!r || r.key === 'other') return;
      if (!roles.some(function (x) { return x.key === r.key; })) roles.push(r);
    }
    function addCustom(text) {
      var nm = normalizeOccText(text);
      if (!nm) return;
      var key = occCacheKey(nm);
      if (!customOccs.some(function (x) { return occCacheKey(x) === key; })) customOccs.push(nm);
    }
    occList.forEach(function (occText) {
      var r = findHubRoleByText(occText);
      if (r && r.key !== 'other') addRole(r);
      else if (!r || r.key === 'other') addCustom(occText);
    });
    if (!occList.length && profile && profile.identity) {
      var idtRole = findHubRoleByText(profile.identity);
      if (idtRole && idtRole.key !== 'other') addRole(idtRole);
      else addCustom(profile.identity);
    }
    if (!roles.length && !customOccs.length) return false;

    var primaryIsBuiltin = false;
    var primaryText = occList.length ? occList[0] : ((profile && profile.identity) || '');
    var pr = findHubRoleByText(primaryText);
    primaryIsBuiltin = !!(pr && pr.key !== 'other');

    if (primaryIsBuiltin && roles.length) {
      var applied = applyHubRoleToWeb36(profile);
      if (customOccs.length) {
        var extra = appendCustomModulesToBuiltinState(customOccs);
        applied = applied || extra;
      }
      return applied;
    }
    // 主职业是自定义职业：等待 AI 生成（已登录）/ 立即使用本地兜底（未登录或失败），再整体置顶
    if (customOccs.length) {
      var primaryCustom = customOccs[0];
      var primaryRes = await ensureOccupationModules(primaryCustom);
      var otherCustoms = customOccs.slice(1);
      // 若主职业自定义但画像排在首位匹配到了内置职业，roles 里可能包含该职业；此处 roles 为空或来自后面的副职业
      return applyCustomOccupationProfileToWeb36(profile, {
        primaryCustom: primaryCustom,
        primaryModules: primaryRes,
        otherCustoms: otherCustoms,
        builtinRoles: roles
      });
    }
    return applyHubRoleToWeb36(profile);
  }

  function applyHubRoleToWeb36(profile) {
    try {
      var occList = hubProfileOccList(profile);
      var roles = [];
      occList.forEach(function (occText) {
        var r = findHubRoleByText(occText);
        if (r && r.key !== 'other' && !roles.some(function (x) { return x.key === r.key; })) roles.push(r);
      });
      if (!roles.length && profile && profile.identity) {
        var idtRole = findHubRoleByText(profile.identity);
        if (idtRole && idtRole.key !== 'other') roles.push(idtRole);
      }
      if (!roles.length) return false;
      var primaryRole = roles[0];
      var preset = D.getOccupationPreset(primaryRole.webPreset);
      if (!preset) return false;
      var st = D.loadState() || {};
      st.customModules = Array.isArray(st.customModules) ? st.customModules : [];
      function snap() {
        return JSON.stringify({
          occ: st.occupationId,
          co: st.cardOrder || [],
          en: st.enabledModules || {},
          cm: (st.customModules || []).map(function (c) { return [c && c.id, c && c.presetId, c && c.occupationId, c && c.name]; }),
          tasks: (st.tasks || []).map(function (t) { return t && t.title; })
        });
      }
      var prevSnap = snap();
      var baseId = preset.id;
      st.occupationId = baseId;
      st.occupationChosen = true;
      var regIds = D.MODULE_REGISTRY.map(function (m) { return m.id; });
      var order = [];
      (preset.moduleOrder || []).forEach(function (x) { if (regIds.indexOf(x) >= 0 && order.indexOf(x) < 0) order.push(x); });
      regIds.forEach(function (x) { if (order.indexOf(x) < 0) order.push(x); });
      st.moduleOrder = order;

      // 收集所有职业的相关模块（主职业在前，副职业在后；同名模块去重）
      var careerTokens = [];
      var usedTokens = {};
      var addedNames = {};
      roles.forEach(function (role) {
        var mods = [];
        try { mods = D.buildOccupationPresetModules(role.webPreset) || []; } catch (_) { mods = []; }
        mods.forEach(function (pm) {
          if (!pm || !pm.name) return;
          if (addedNames[pm.name]) return;
          var existing = st.customModules.find(function (c) {
            return c && String(c.occupationId || '') === baseId && c.name === pm.name;
          });
          if (existing) {
            addedNames[pm.name] = true;
            var existingToken = existing.presetId || (role.key + '_' + (pm.presetId || pm.id));
            if (!existing.presetId) existing.presetId = existingToken;
            if (!usedTokens[existingToken]) { usedTokens[existingToken] = true; careerTokens.push(existingToken); }
            return;
          }
          var baseToken = String(pm.presetId || ('mod_' + role.key + '_' + careerTokens.length));
          var token = usedTokens[baseToken] ? (role.key + '_' + baseToken) : baseToken;
          while (usedTokens[token]) token = token + '_';
          usedTokens[token] = true;
          addedNames[pm.name] = true;
          var clone = Object.assign({}, pm, {
            id: 'multi_' + baseId + '_' + role.key + '_' + token,
            occupationId: baseId,
            presetId: token,
            presetVersion: 2
          });
          if (!clone.checkIns) clone.checkIns = {};
          if (!clone.records) clone.records = {};
          if (!clone.taskDone) clone.taskDone = {};
          st.customModules.push(clone);
          careerTokens.push(token);
        });
      });

      // 内置模块顺序沿用主职业预设（去掉原预设 token），职业模块全部置前
      var builtinTokens = {};
      var builtinOrder = [];
      (preset.cardOrder || preset.moduleOrder || []).forEach(function (tok) {
        if (String(tok).indexOf('preset:') === 0) return;
        if (regIds.indexOf(tok) >= 0 && !builtinTokens[tok]) { builtinTokens[tok] = true; builtinOrder.push(tok); }
      });
      order.forEach(function (id) { if (!builtinTokens[id]) { builtinTokens[id] = true; builtinOrder.push(id); } });
      st.cardOrder = careerTokens.map(function (t) { return 'preset:' + t; }).concat(builtinOrder);
      st.enabledModules = st.enabledModules || {};
      var enabled = (preset.defaultEnabled || []).slice();
      if (roles.some(function (r) { return r.key === 'teacher' || r.key === 'student'; })) {
        if (enabled.indexOf('work') < 0) enabled.push('work');
      }
      regIds.forEach(function (x) { st.enabledModules[x] = enabled.indexOf(x) >= 0; });

      if (Array.isArray(preset.tasksTemplate)) {
        st.tasks = st.tasks || [];
        var baseTs = Date.now();
        preset.tasksTemplate.forEach(function (t, i) {
          if (!st.tasks.some(function (x) { return x && x.title === t.title; })) {
            st.tasks.push({ id: 't_occ_' + baseId + '_' + baseTs + '_' + i, title: t.title, category: 'work', priority: t.priority || 2, done: false, dueAt: null });
          }
        });
      }
      if (snap() === prevSnap) return false;
      var serialized = JSON.stringify(st);
      try { localStorage.setItem(RESTORE_PENDING_KEY, serialized); } catch (_) {}
      D.saveState(st);
      return true;
    } catch (_) { return false; }
  }

  function findHubTemplateById(tid) {
    return HUB_TEMPLATES.find(function (t) { return t.id === tid; }) ||
      hubAiTemplates.find(function (t) { return t.id === tid; }) || null;
  }
  async function fetchHubOccupationModules() {
    if (hubAiLoading) return;
    if (!getToken()) { pendingHubAiLogin = true; openAuthModal(); return; }
    var profile = getEffectiveHubProfile();
    var occList = hubProfileOccList(profile);
    var customFirst = occList.find(function (o) { var rr = findHubRoleByText(o); return !rr || rr.key === 'other'; });
    var occ = String(customFirst || profile.occupation || occList[0] || '').trim();
    if (!occ) { wrToast('请先填写职业'); return; }
    hubAiLoading = true; hubAiError = ''; hubAiOccupation = occ;
    renderHub();
    try {
      var st = {};
      try { st = D.loadState() || {}; } catch (_) { st = {}; }
      var existing = (st.customModules || []).map(function (c) { return c && c.name; }).filter(Boolean);
      var data = await apiFetch('/v1/agent/occupation-modules', {
        method: 'POST',
        body: { occupation: occ, profile: profile, existingModules: existing, memoryPaused: isMemoryPaused() }
      });
      var list = Array.isArray(data.modules) ? data.modules : [];
      hubAiTemplates = list.map(function (m, i) {
        return {
          id: 'ai_occ_' + Date.now() + '_' + i,
          name: m.name,
          icon: m.icon || '✨',
          category: m.category || '职业',
          desc: m.desc || '',
          keywords: Array.isArray(m.keywords) ? m.keywords : [],
          ai: true
        };
      });
      hubAiLoading = false;
      if (!hubAiTemplates.length) hubAiError = '推荐生成失败，请重试';
      renderHub();
    } catch (_) {
      hubAiLoading = false;
      hubAiError = '推荐生成失败，请重试';
      renderHub();
      wrToast('推荐生成失败，请重试');
    }
  }

  function applyAllHubAiTemplates() {
    if (!hubAiTemplates.length) { wrToast('还没有可添加的职业推荐'); return; }
    try {
      var st = D.loadState() || {};
      st.customModules = Array.isArray(st.customModules) ? st.customModules : [];
      st.cardOrder = Array.isArray(st.cardOrder) ? st.cardOrder : [];
      var profile = getEffectiveHubProfile();
      var occList = hubProfileOccList(profile);
      var customOcc = occList.some(function (o) { var r = findHubRoleByText(o); return !r || r.key === 'other'; });
      var basePreset = D.getOccupationPreset(st.occupationId || 'office');
      var occId = basePreset ? basePreset.id : 'office';
      var addedTokens = [];
      var added = 0;
      hubAiTemplates.forEach(function (tpl) {
        if (st.customModules.some(function (c) { return c && c.name === tpl.name; })) return;
        var plan = D.buildCustomModulePlan({ name: tpl.name, category: 'auto', extra: tpl.desc || '', userGoal: tpl.desc || tpl.name });
        var cm = {
          id: 'cm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          name: tpl.name,
          icon: (plan && plan.icon) || 'star',
          color: (plan && plan.color) || '#0E7490',
          category: (plan && plan.category) || tpl.category || 'auto',
          tplId: null,
          goalInput: tpl.desc || '',
          plan: plan,
          checkIns: {},
          records: {},
          taskDone: {}
        };
        if (customOcc) {
          cm.occupationId = occId;
          cm.presetId = tpl.id;
          cm.presetVersion = 2;
          var token = 'preset:' + tpl.id;
          if (addedTokens.indexOf(token) < 0) addedTokens.push(token);
        }
        st.customModules.push(cm);
        added++;
      });
      if (customOcc && addedTokens.length) {
        st.cardOrder = addedTokens.concat(st.cardOrder.filter(function (t) { return addedTokens.indexOf(t) < 0; }));
      }
      if (!added) { wrToast('这些职业模块已经在你的模块里了'); return; }
      var serialized = JSON.stringify(st);
      try { localStorage.setItem(RESTORE_PENDING_KEY, serialized); } catch (_) {}
      D.saveState(st);
      wrToast('已添加 ' + added + ' 个职业模块并置前，正在刷新…');
      reloadAfterSync(250);
    } catch (_) { wrToast('添加失败，请重试'); }
  }

  function addHubTemplate(tid, opts) {
    var tpl = findHubTemplateById(tid);
    if (!tpl) return false;
    try {
      var st = D.loadState() || {};
      st.customModules = Array.isArray(st.customModules) ? st.customModules : [];
      if (st.customModules.some(function (c) { return c && c.name === tpl.name; })) {
        wrToast('「' + tpl.name + '」已在你的自定义模块中');
        return false;
      }
      var plan = D.buildCustomModulePlan({ name: tpl.name, category: 'auto', extra: tpl.desc || '', userGoal: tpl.desc || tpl.name });
      var cm = {
        id: 'cm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        name: tpl.name,
        icon: (plan && plan.icon) || 'star',
        color: (plan && plan.color) || '#0E7490',
        category: (plan && plan.category) || tpl.category || 'auto',
        tplId: null,
        goalInput: tpl.desc || '',
        plan: plan,
        checkIns: {},
        records: {},
        taskDone: {}
      };
      if (tpl.ai) {
        var profileNow = loadHubProfile();
        var roleNow = findHubRoleByText([profileNow.occupation, profileNow.identity].join(' '));
        var isCustomOcc = !!(profileNow.occupation && (!roleNow || roleNow.key === 'other'));
        if (isCustomOcc) {
          var occId = (st.occupationId && typeof D.getOccupationPreset === 'function' ? D.getOccupationPreset(st.occupationId).id : (st.occupationId || 'office'));
          cm.occupationId = occId;
          cm.presetId = tpl.id;
          cm.presetVersion = 2;
          st.cardOrder = Array.isArray(st.cardOrder) ? st.cardOrder : [];
          var frontToken = 'preset:' + tpl.id;
          if (st.cardOrder.indexOf(frontToken) < 0) st.cardOrder.unshift(frontToken);
        }
      }
      st.customModules.push(cm);
      var serialized = JSON.stringify(st);
      try { localStorage.setItem(RESTORE_PENDING_KEY, serialized); } catch (_) {}
      D.saveState(st);
      if (opts && opts.noReload) {
        try { localStorage.removeItem(RESTORE_PENDING_KEY); } catch (_) {}
        try { if (typeof window.__wrAppSetState === 'function') window.__wrAppSetState(st); } catch (_) {}
        try { if (typeof window.__wrWorkbenchSync === 'function') window.__wrWorkbenchSync(true); } catch (_) {}
        wrToast('已添加「' + tpl.name + '」');
        return true;
      }
      wrToast('已添加「' + tpl.name + '」，正在刷新…');
      reloadAfterSync(250);
      return true;
    } catch (_) { wrToast('添加模板失败，请重试'); return false; }
  }

  function closeHub() {
    var mask = document.getElementById('wr-hub-mask');
    if (mask && mask.parentNode) mask.parentNode.removeChild(mask);
  }
  var ACCENT_THEME_KEY = 'wisdom_accent_theme_v1';
  var ACCENT_THEMES = [
    { key: 'default', label: '默认青紫', grad: 'linear-gradient(135deg,#6b57d6,#0e7490)' },
    { key: 'ocean', label: '海盐蓝', grad: 'linear-gradient(135deg,#4f46e5,#0ea5e9)' },
    { key: 'forest', label: '松林青', grad: 'linear-gradient(135deg,#2dd4bf,#0f766e)' },
    { key: 'sunset', label: '暖霞橘', grad: 'linear-gradient(135deg,#f59e0b,#ea580c)' },
    { key: 'rose', label: '樱雾粉', grad: 'linear-gradient(135deg,#ec4899,#8b5cf6)' }
  ];
  function readAccentTheme() {
    try {
      var k = localStorage.getItem(ACCENT_THEME_KEY) || 'default';
      return ACCENT_THEMES.some(function (t) { return t.key === k; }) ? k : 'default';
    } catch (_) { return 'default'; }
  }
  function applyAccentTheme() {
    try {
      var k = readAccentTheme();
      if (k === 'default') document.body.removeAttribute('data-wr-accent');
      else document.body.setAttribute('data-wr-accent', k);
    } catch (_) {}
  }
  function writeAccentTheme(k) {
    try { localStorage.setItem(ACCENT_THEME_KEY, k || 'default'); } catch (_) {}
  }
  function hydrateAccentThemeFromState() {
    try {
      if (localStorage.getItem(ACCENT_THEME_KEY)) return;
      var raw = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}');
      var t = raw && raw.accentTheme;
      if (t && ACCENT_THEMES.some(function (x) { return x.key === t; })) localStorage.setItem(ACCENT_THEME_KEY, t);
    } catch (_) {}
  }
  function accentPickerHtml() {
    var cur = readAccentTheme();
    var curTheme = ACCENT_THEMES.find(function (t) { return t.key === cur; }) || ACCENT_THEMES[0];
    return '<div class="wr-accent-row">' +
      '<span class="wr-accent-row-label">主题点缀</span>' +
      '<div class="wr-accent-dots">' + ACCENT_THEMES.map(function (t) {
        return '<button type="button" class="wr-accent-dot' + (t.key === cur ? ' active' : '') + '" data-wr-accent-pick="' + t.key + '" title="' + wrEsc(t.label) + '" aria-label="' + wrEsc(t.label) + '" style="--dot-grad:' + t.grad + '"><i></i></button>';
      }).join('') + '</div>' +
      '<span class="wr-accent-name" id="wr-accent-name">' + wrEsc(curTheme.label) + '</span>' +
    '</div>';
  }

  function buildGrowthPanelHtml(st) {
    st = st || {};
    var now = new Date();
    function dkey(offsetDays) {
      var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offsetDays);
      return occDateKey(d);
    }
    var days = [];
    for (var i = 27; i >= 0; i--) {
      var dd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      days.push({ key: occDateKey(dd), day: dd.getDate(), wd: '日一二三四五六'[dd.getDay()], isToday: i === 0 });
    }
    var countMap = {};
    function bump(key, n) { if (!key) return; countMap[key] = (countMap[key] || 0) + (n || 1); }
    function keysOf(obj) {
      if (!obj || typeof obj !== 'object') return [];
      return Array.isArray(obj) ? obj : Object.keys(obj);
    }
    try {
      if (st.tasks) {
        var doneToday = (st.tasks || []).filter(function (t) { return t && t.done; }).length;
        if (doneToday > 0) bump(dkey(0), doneToday);
      }
      var meds = Array.isArray(st.medicines) ? st.medicines : [];
      meds.forEach(function (m) {
        if (!m || !m.takenDates || typeof m.takenDates !== 'object') return;
        Object.keys(m.takenDates).forEach(function (k) { if (m.takenDates[k]) bump(k, 1); });
      });
      if (st.sleep && st.sleep.logs && typeof st.sleep.logs === 'object') Object.keys(st.sleep.logs).forEach(function (k) { bump(k, 1); });
      if (st.meals && st.meals.logs && typeof st.meals.logs === 'object') Object.keys(st.meals.logs).forEach(function (k) {
        var v = st.meals.logs[k]; if (!v) return;
        if (typeof v === 'object' && (v.breakfast != null || v.lunch != null || v.dinner != null)) {
          if (v.breakfast || v.lunch || v.dinner) bump(k, 1);
        } else bump(k, 1);
      });
      if (st.fitness && st.fitness.logs && typeof st.fitness.logs === 'object') Object.keys(st.fitness.logs).forEach(function (k) { if (st.fitness.logs[k]) bump(k, 1); });
      if (st.sports) {
        if (st.sports.logs && typeof st.sports.logs === 'object') Object.keys(st.sports.logs).forEach(function (k) { if (st.sports.logs[k]) bump(k, 1); });
        (Array.isArray(st.sports.runs) ? st.sports.runs : []).forEach(function (r) {
          if (r && typeof r.date === 'string') bump(r.date.slice(0, 10), 1);
        });
      }
      if (st.entertainment && st.entertainment.logs && typeof st.entertainment.logs === 'object') Object.keys(st.entertainment.logs).forEach(function (k) { if (st.entertainment.logs[k]) bump(k, 1); });
      if (st.period && st.period.lastStartDate) bump(String(st.period.lastStartDate).slice(0, 10), 1);
      (Array.isArray(st.customModules) ? st.customModules : []).forEach(function (cm) {
        if (!cm) return;
        if (cm.checkIns && typeof cm.checkIns === 'object') Object.keys(cm.checkIns).forEach(function (k) { if (cm.checkIns[k]) bump(k, 1); });
        if (cm.records && typeof cm.records === 'object') Object.keys(cm.records).forEach(function (k) { if (cm.records[k]) bump(k, 1); });
        if (cm.taskDone && typeof cm.taskDone === 'object') Object.keys(cm.taskDone).forEach(function (k) {
          var o = cm.taskDone[k] || {};
          var n = Object.keys(o).filter(function (j) { return o[j]; }).length;
          if (n) bump(k, Math.min(3, n));
        });
      });
    } catch (_) {}
    days.forEach(function (x) { x.count = countMap[x.key] || 0; });
    function active(key) { return (countMap[key] || 0) > 0; }
    var streak = 0;
    var startOffset = 0;
    if (active(dkey(0))) startOffset = 0;
    else if (active(dkey(1))) startOffset = 1;
    else startOffset = -1;
    if (startOffset >= 0) {
      for (var s = startOffset; s < 60; s++) {
        if (active(dkey(s))) streak++;
        else break;
      }
    }
    var last7 = days.slice(-7);
    var weekActive = last7.filter(function (x) { return x.count > 0; }).length;
    var weekSum = last7.reduce(function (a, x) { return a + x.count; }, 0);
    var todayCount = countMap[dkey(0)] || 0;
    // 最常打开模块
    var topName = '';
    try {
      var usage = readModuleUsage();
      var best = null, bestScore = 0;
      Object.keys(usage).forEach(function (k) {
        var u = usage[k] || {};
        var sc = (Number(u.opens) || 0) + (Number(u.completes) || 0) * 2;
        if (sc > bestScore) { bestScore = sc; best = k; }
      });
      if (best) {
        if (best.indexOf('custom:') === 0) {
          var cmid = best.slice(7);
          var cm = (Array.isArray(st.customModules) ? st.customModules : []).find(function (c) { return c && c.id === cmid; });
          topName = cm && cm.name ? cm.name : '';
        } else if (BUILTIN_MODULE_META[best] && BUILTIN_MODULE_META[best].name) {
          topName = BUILTIN_MODULE_META[best].name;
        }
      }
    } catch (_) {}
    var activeDays28 = days.filter(function (x) { return x.count > 0; }).length;
    var stability = Math.round(activeDays28 / 28 * 100);
    var MOOD_META = {
      calm: { icon: '😌', label: '平静' },
      energy: { icon: '⚡', label: '元气' },
      focus: { icon: '🔥', label: '专注' },
      sleepy: { icon: '😴', label: '犯困' },
      low: { icon: '🌧', label: '低落' }
    };
    var moodStripHtml = last7.map(function (x) {
      var mk = (st.moods && st.moods[x.key]) || '';
      var mm = MOOD_META[mk] || null;
      var tip = x.key + ' · ' + (mm ? mm.label : '未记录心情');
      return '<span class="wr-mood-day' + (x.isToday ? ' today' : '') + '" title="' + wrEsc(tip) + '">' +
        '<em>' + x.wd + '</em>' +
        '<i>' + (mm ? mm.icon : '·') + '</i>' +
      '</span>';
    }).join('');
    var hour = now.getHours();
    var line;
    if (streak >= 3) line = '已经连续记录 ' + streak + ' 天，稳定的节奏正在慢慢形成。';
    else if (todayCount > 0) line = '今天已经留下 ' + todayCount + ' 条小足迹，按自己的节奏来就好。';
    else if (hour >= 22 || hour < 5) line = '夜深了，今天辛苦了，记得早点休息。';
    else if (hour < 11) line = '新的一天，先完成一件小事就很好。';
    else line = '不用和别人比较，今天比昨天多一点点就很好。';
    var cellsHtml = days.map(function (x) {
      var lvl = x.count <= 0 ? 0 : (x.count === 1 ? 1 : (x.count <= 3 ? 2 : (x.count <= 5 ? 3 : 4)));
      var tip = x.key + ' · ' + (x.count > 0 ? ('完成/记录 ' + x.count + ' 项') : '暂无记录');
      return '<div class="wr-heat-cell" data-level="' + lvl + '"' + (x.isToday ? ' data-today="1"' : '') + ' title="' + wrEsc(tip) + '"><span>' + x.day + '</span></div>';
    }).join('');
    return '<section class="glass-card wr-hub-panel wr-growth-panel">' +
      '<div class="wr-growth-head">' +
        '<div class="wr-hub-panel-title" style="margin:0;">成长足迹</div>' +
        '<span class="wr-growth-streak">' + (streak > 0 ? ('🔥 连续 ' + streak + ' 天') : '🌱 开始记录') + '</span>' +
      '</div>' +
      '<div class="wr-growth-body">' +
        '<div class="wr-growth-heat-wrap">' +
          '<div class="wr-growth-heat">' + cellsHtml + '</div>' +
          '<div class="wr-growth-legend"><span>少</span><i data-level="0"></i><i data-level="1"></i><i data-level="2"></i><i data-level="3"></i><i data-level="4"></i><span>多</span></div>' +
        '</div>' +
        '<div class="wr-growth-side">' +
          '<div class="wr-growth-stats">' +
            '<div class="wr-growth-stat"><span>近 7 天活跃</span><b>' + weekActive + ' 天</b></div>' +
            '<div class="wr-growth-stat"><span>近 7 天记录</span><b>' + weekSum + ' 项</b></div>' +
            '<div class="wr-growth-stat"><span>近 28 天稳定度</span><b>' + stability + '%</b></div>' +
            '<div class="wr-growth-stat"><span>最常打开</span><b>' + wrEsc(topName || '—') + '</b></div>' +
          '</div>' +
          '<div class="wr-mood-strip">' +
            '<span class="wr-mood-strip-label">本周心情</span>' +
            '<div class="wr-mood-days">' + moodStripHtml + '</div>' +
          '</div>' +
          '<p class="wr-growth-note">' + wrEsc(line) + '</p>' +
        '</div>' +
      '</div>' +
    '</section>';
  }

  function renderHub() {
    var mask = document.getElementById('wr-hub-mask');
    if (!mask) return;
    var body = mask.querySelector('.wr-hub-body');
    var tabs = mask.querySelectorAll('[data-wr-hub-tab]');
    tabs.forEach(function (b) { b.classList.toggle('active', b.dataset.wrHubTab === hubTab); });
    var st = {};
    try { st = D.loadState() || {}; } catch (_) { st = {}; }
    var profile = getEffectiveHubProfile();
    if (hubTab === 'templates') {
      var installed = {};
      (st.customModules || []).forEach(function (c) { if (c && c.name) installed[c.name] = true; });
      body.innerHTML =
        '<p class="wr-hub-note">选择模板添加为你的自定义模块；职业相关模块仅在匹配职业时优先推荐，普通生活模块按你的需求添加。</p>' +
        '<div class="wr-hub-tpl-grid">' + HUB_TEMPLATES.map(function (t) { return hubTemplateCard(t, false, !!installed[t.name]); }).join('') + '</div>';
      body.querySelectorAll('[data-wr-hub-add]').forEach(function (btn) {
        btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); addHubTemplate(btn.dataset.wrHubAdd); });
      });
      return;
    }

    var pct = hubCompleteness(profile);
    var recs = hubRecommended(profile, st, 4);
    var occList = hubProfileOccList(profile);
    var roleNow = hubRoleKey(profile);
    var customOccTexts = hubProfileOccList(profile).filter(function (o) { var rr = findHubRoleByText(o); return !rr || rr.key === 'other'; });
    var isCustomOcc = customOccTexts.length > 0;
    var aiRecHtml = '';
    if (isCustomOcc) {
      var customOccLabel = customOccTexts[0] || profile.occupation || '';
      aiRecHtml += '<div class="wr-hub-ai-occ">' +
        '<button type="button" class="glass-btn accent" id="wr-hub-ai-occ-btn"' + (hubAiLoading ? ' disabled' : '') + '>' + (hubAiLoading ? '小智正在生成…' : '✨ 按职业生成模块推荐') + '</button>' +
        '<span class="wr-hub-note">' + (getToken() ? ('针对「' + wrEsc(customOccLabel) + '」由真实 AI 生成相关模块') : '当前未登录：点按钮登录后即可用真实 AI 生成') + '</span>' +
        '</div>';
      if (hubAiLoading) {
        aiRecHtml += '<div class="wr-hub-empty">小智正在思考适合你的职业模块…</div>';
      } else if (hubAiError) {
        aiRecHtml += '<div class="wr-hub-empty">' + wrEsc(hubAiError) + ' <button type="button" class="mini-chip-btn" id="wr-hub-ai-retry-btn" style="cursor:pointer;">重试</button></div>';
      } else if (hubAiTemplates.length && hubAiOccupation && occList.indexOf(hubAiOccupation) >= 0) {
        aiRecHtml += '<div class="wr-hub-ai-occ" style="margin-top:4px;"><button type="button" class="glass-btn accent" id="wr-hub-ai-apply-all">＋ 全部添加到首页（优先展示）</button><span class="wr-hub-note">添加后刷新，职业模块会排在首页前面</span></div>';
        aiRecHtml += '<div class="wr-hub-tpl-grid">' + hubAiTemplates.map(function (t) { return hubTemplateCard(t, false, false); }).join('') + '</div>';
      }
    }
    var growthHtml = buildGrowthPanelHtml(st);
    var displayName = profile.name || '还没有填写称呼';
    var occDisplayList = hubProfileOccList(profile);
    var subLine = occDisplayList.length ? occDisplayList.join(' / ') : (profile.identity || '填写画像后，建议会更贴合你');
    var recHtml = recs.length ? recs.map(function (tpl) {
      return hubTemplateCard(tpl, true, false);
    }).join('') : '<div class="wr-hub-empty">暂无更多推荐，去「模块模板库」看看吧。</div>';

    var selectedRoleKeys = {};
    occList.forEach(function (o) { var r = findHubRoleByText(o); if (r && r.key !== 'other') selectedRoleKeys[r.key] = true; });
    var selectedOccHtml = occList.length ? occList.map(function (occ, i) {
      return '<span class="wr-selected-occ' + (i === 0 ? ' primary' : '') + '" data-occ="' + wrEsc(occ) + '">' +
        (i === 0 ? '<span class="wr-occ-badge">主</span>' : '') +
        '<span>' + wrEsc(occ) + '</span>' +
        (i > 0 ? '<button type="button" class="wr-occ-act" data-wr-occ-primary="' + wrEsc(occ) + '" title="设为主职业">★</button>' : '') +
        '<button type="button" class="wr-occ-act" data-wr-occ-remove="' + wrEsc(occ) + '" title="移除职业">×</button>' +
      '</span>';
    }).join('') : '<span class="wr-hub-note">还没有选择职业；一般一个主职业即可，多职业可继续添加</span>';
    var showAllRoles = hubRolesExpanded || !occList.length;
    var roleChipsHtml = showAllRoles
      ? HUB_ROLES.map(function (r) {
          var active = r.key !== 'other' && !!selectedRoleKeys[r.key];
          return '<button type="button" class="mini-chip-btn wr-role-chip' + (active ? ' active' : '') + '" data-hub-role="' + r.key + '">' + r.icon + ' ' + r.label + (active ? ' ✓' : '') + '</button>';
        }).join('') + (occList.length ? '<button type="button" class="mini-chip-btn wr-role-more" id="wr-hub-role-toggle">收起职业 ▴</button>' : '')
      : '<button type="button" class="mini-chip-btn wr-role-more" id="wr-hub-role-toggle">＋ 添加 / 切换职业 ▾</button>';

    body.innerHTML =
      '<div class="wr-hub-top">' +
        '<section class="glass-card wr-hub-panel">' +
          '<div class="wr-hub-profile-head">' +
            '<div class="wr-hub-avatar">' + wrEsc((profile.name || '我').slice(0, 1)) + '</div>' +
            '<div><div class="wr-hub-name">' + wrEsc(displayName) + '</div><div class="wr-hub-sub">' + wrEsc(subLine) + '</div></div>' +
          '</div>' +
          '<div class="wr-hub-progress-label">画像完整度 ' + pct + '%</div>' +
          '<div class="wr-hub-progress"><i style="width:' + pct + '%"></i></div>' +
          (profile._autoFilled && profile._autoFilled.length ? '<p class="wr-hub-auto-note">已从原站本机数据自动带入：' + wrEsc(profile._autoFilled.join(' / ')) + '，点击「保存画像」后写入账号。</p>' : '') +
          '<p class="wr-hub-note" style="margin-top:10px;">原则：职业只对明确相关的模块提建议；拍照、旅行、兴趣等普通模块不会被硬套职业标签。</p>' +
        '</section>' +
        '<section class="glass-card wr-hub-panel">' +
          '<div class="wr-hub-panel-title">数据管理</div>' +
          '<div class="wr-hub-actions">' +
            '<button type="button" class="glass-btn" id="wr-hub-export-btn">导出数据 JSON</button>' +
            '<label class="glass-btn" style="position:relative;overflow:hidden;cursor:pointer;">导入数据<input type="file" id="wr-hub-import-file" accept=".json,application/json" style="position:absolute;inset:0;opacity:0;cursor:pointer;"></label>' +
            '<button type="button" class="glass-btn" id="wr-hub-sync-state-btn" title="把原站里的称呼、当前职业和天气城市同步到画像">↻ 同步原站本机数据</button>' +
            '<button type="button" class="glass-btn" id="wr-hub-clear-today-btn" style="color:var(--danger);">清空今日记录</button>' +
            '<button type="button" class="glass-btn" id="wr-hub-clear-btn" style="color:var(--danger);">清空本机数据</button>' +
          '</div>' +
          accentPickerHtml() +
          '<p class="wr-hub-note" style="margin-top:10px;">AI 接口地址：<code>' + wrEsc(API_BASE || '未配置') + '</code><br>当前登录：' + (getToken() ? wrEsc(getAuthEmail() || '已登录') : '未登录（登录后画像可同步到账号）') + '</p>' +
        '</section>' +
      '</div>' +
      growthHtml +

      '<section class="glass-card wr-hub-panel">' +
        '<div class="wr-hub-panel-title">个人画像</div>' +
        '<form id="wr-hub-profile-form" class="wr-hub-profile-grid">' +
          '<div class="wr-hub-field"><label>称呼</label><input class="glass-input" id="hpName" maxlength="20" value="' + wrEsc(profile.name || '') + '" placeholder="希望我怎么称呼你"></div>' +
          '<div class="wr-hub-field"><label>身份</label><input class="glass-input" id="hpIdentity" maxlength="30" value="' + wrEsc(profile.identity || '') + '" placeholder="例如：产品经理 / 学生 / 自由职业"></div>' +
          '<div class="wr-hub-field wr-hub-full"><label>职业 / 方向（可添加多个；第一个为主职业，其余可折叠管理）</label>' +
            '<div class="wr-selected-occ-list" id="hpSelectedOcc">' + selectedOccHtml + '</div>' +
            '<div class="wr-hub-occ-add-row">' +
              '<input class="glass-input" id="hpOccupation" maxlength="30" value="" placeholder="输入自定义职业，例如：摄影师 / 主播 / 宠物美容师">' +
              '<button type="button" class="mini-chip-btn primary" id="wr-hub-add-occ-btn">＋ 添加职业</button>' +
            '</div>' +
            '<div class="wr-hub-role-chips" id="hpRoleChips">' + roleChipsHtml + '</div>' +
          '</div>' +
          '<div class="wr-hub-field"><label>专业 / 领域（可选）</label><input class="glass-input" id="hpMajor" maxlength="40" value="' + wrEsc(profile.major || '') + '" placeholder="例如：汉语言文学 / 计算机"></div>' +
          '<div class="wr-hub-field"><label>所在城市（可选）</label><input class="glass-input" id="hpCity" maxlength="30" value="' + wrEsc(profile.city || '') + '" placeholder="例如：广州"></div>' +
          '<div class="wr-hub-field"><label>常用工具（逗号分隔）</label><input class="glass-input" id="hpTools" maxlength="120" value="' + wrEsc(hubJoinList(profile.tools)) + '" placeholder="例如：相机，笔记本，计时器"></div>' +
          '<div class="wr-hub-field wr-hub-full"><label>目标与想养成的习惯（逗号分隔）</label><input class="glass-input" id="hpGoals" maxlength="200" value="' + wrEsc(hubJoinList(profile.goals)) + '" placeholder="例如：早睡，运动，阅读，拍照"></div>' +
          '<div class="wr-hub-field wr-hub-full"><label>限制 / 需要照顾的情况（逗号分隔）</label><input class="glass-input" id="hpConstraints" maxlength="200" value="' + wrEsc(hubJoinList(profile.constraints)) + '" placeholder="例如：经常加班，容易失眠，久坐"></div>' +
          '<div class="wr-hub-full wr-hub-actions">' +
            '<button type="submit" class="glass-btn accent" id="wr-hub-save-btn">保存画像</button>' +
            '<button type="button" class="glass-btn" id="wr-hub-save-rec-btn">保存并查看推荐</button>' +
          '</div>' +
        '</form>' +
      '</section>' +

      '<section class="glass-card wr-hub-panel">' +
        '<div class="wr-hub-panel-title">智能推荐</div>' +
        aiRecHtml +
        '<div class="wr-hub-tpl-grid">' + recHtml + '</div>' +
      '</section>';

    body.querySelectorAll('[data-wr-hub-add]').forEach(function (btn) {
      btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); addHubTemplate(btn.dataset.wrHubAdd); });
    });
    function domOccList() {
      return Array.from(body.querySelectorAll('#hpSelectedOcc .wr-selected-occ')).map(function (el) { return el.dataset.occ; }).filter(Boolean);
    }
    function collectProfile() {
      var list = domOccList();
      var extra = (body.querySelector('#hpOccupation').value || '').trim();
      if (extra && list.indexOf(extra) < 0) list.push(extra);
      return {
        name: (body.querySelector('#hpName').value || '').trim(),
        identity: (body.querySelector('#hpIdentity').value || '').trim(),
        occupation: list[0] || '',
        occupations: list,
        major: (body.querySelector('#hpMajor').value || '').trim(),
        city: (body.querySelector('#hpCity').value || '').trim(),
        tools: hubSplitList(body.querySelector('#hpTools').value),
        goals: hubSplitList(body.querySelector('#hpGoals').value),
        constraints: hubSplitList(body.querySelector('#hpConstraints').value)
      };
    }
    function saveDraftWithList(list) {
      var prof = collectProfile();
      prof.occupations = list.slice();
      prof.occupation = list[0] || '';
      try { saveHubProfileLocal(prof); } catch (_) {}
      return prof;
    }
    function markRoleChips() {
      var list = domOccList();
      var selected = {};
      list.forEach(function (o) { var r = findHubRoleByText(o); if (r && r.key !== 'other') selected[r.key] = true; });
      body.querySelectorAll('#hpRoleChips [data-hub-role]').forEach(function (b) {
        if (b.dataset.hubRole === 'other') { b.classList.toggle('active', false); return; }
        b.classList.toggle('active', !!selected[b.dataset.hubRole]);
      });
    }
    var selBox = body.querySelector('#hpSelectedOcc');
    if (selBox) selBox.addEventListener('click', function (e) {
      var rm = e.target.closest('[data-wr-occ-remove]');
      var pr = e.target.closest('[data-wr-occ-primary]');
      if (!rm && !pr) return;
      e.preventDefault(); e.stopPropagation();
      var list = domOccList();
      if (rm) {
        var occ = rm.dataset.wrOccRemove;
        list = list.filter(function (x) { return x !== occ; });
        saveDraftWithList(list);
        renderHub();
        wrToast('已移除职业「' + occ + '」');
      } else if (pr) {
        var target = pr.dataset.wrOccPrimary;
        list = [target].concat(list.filter(function (x) { return x !== target; }));
        saveDraftWithList(list);
        renderHub();
        wrToast('已设为主职业「' + target + '」');
      }
    });
    var addOccBtn = body.querySelector('#wr-hub-add-occ-btn');
    var occInputEl = body.querySelector('#hpOccupation');
    function addCustomOcc() {
      if (!occInputEl) return;
      var v = String(occInputEl.value || '').trim();
      if (!v) { wrToast('先输入一个职业名称'); occInputEl.focus(); return; }
      var list = domOccList();
      if (list.indexOf(v) >= 0) { wrToast('「' + v + '」已经在职业列表里了'); return; }
      list.push(v);
      saveDraftWithList(list);
      occInputEl.value = '';
      hubRolesExpanded = false;
      renderHub();
      wrToast('已添加职业「' + v + '」；点击「保存画像」应用到首页');
    }
    if (addOccBtn) addOccBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); addCustomOcc(); });
    if (occInputEl) occInputEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addCustomOcc(); }
    });
    var chips = body.querySelector('#hpRoleChips');
    if (chips) chips.addEventListener('click', function (e) {
      var toggle = e.target.closest('#wr-hub-role-toggle');
      if (toggle) {
        e.preventDefault(); e.stopPropagation();
        hubRolesExpanded = !hubRolesExpanded;
        renderHub();
        return;
      }
      var btn = e.target.closest('[data-hub-role]');
      if (!btn) return;
      var r = HUB_ROLES.find(function (x) { return x.key === btn.dataset.hubRole; });
      if (!r) return;
      if (r.key === 'other') {
        var inp = body.querySelector('#hpOccupation');
        if (inp) { inp.value = ''; inp.placeholder = '直接输入你的职业，例如：兽医 / 摄影师 / 研究生'; inp.focus(); }
        wrToast('请在输入框输入自定义职业，然后点「＋ 添加职业」');
        return;
      }
      var list = domOccList();
      var alreadyIdx = -1;
      for (var i = 0; i < list.length; i++) {
        var rr = findHubRoleByText(list[i]);
        if (rr && rr.key === r.key) { alreadyIdx = i; break; }
      }
      var wasExpanded = hubRolesExpanded;
      if (alreadyIdx >= 0) list.splice(alreadyIdx, 1);
      else list.push(r.label);
      saveDraftWithList(list);
      if (!wasExpanded) hubRolesExpanded = false;
      renderHub();
      wrToast(alreadyIdx >= 0 ? ('已移除「' + r.label + '」') : (list.length > 1 ? ('已添加职业「' + r.label + '」') : ('已选择「' + r.label + '」；可点「＋ 添加 / 切换职业」继续添加多职业，点保存画像应用')));
    });
    var idInputEl = body.querySelector('#hpIdentity');
    if (idInputEl) idInputEl.addEventListener('input', markRoleChips);

    async function submitProfile(scrollRec) {
      var saveBtn = body.querySelector('#wr-hub-save-btn');
      var saveRecBtn = body.querySelector('#wr-hub-save-rec-btn');
      if ((saveBtn && saveBtn.disabled) || (saveRecBtn && saveRecBtn.disabled)) return;
      var p = collectProfile();
      var occList = hubProfileOccList(p);
      var primaryOcc = occList[0] || '';
      var primaryRole = primaryOcc ? findHubRoleByText(primaryOcc) : null;
      var primaryIsCustom = !!(primaryOcc && (!primaryRole || primaryRole.key === 'other'));
      saveHubProfileLocal(p);
      if (saveBtn) saveBtn.disabled = true;
      if (saveRecBtn) saveRecBtn.disabled = true;
      var oldSaveText = saveBtn ? saveBtn.textContent : '';
      var oldRecText = saveRecBtn ? saveRecBtn.textContent : '';
      try {
        if (getToken()) {
          try {
            await apiFetch('/v1/me/profile', { method: 'PUT', body: { profile: p } });
            wrToast('画像已保存并同步到账号');
          } catch (_) { wrToast('画像已保存到本机，云端同步失败'); }
        } else {
          wrToast('画像已保存到本机；登录后可同步到账号');
        }
        if (primaryIsCustom) {
          if (saveBtn) saveBtn.textContent = '正在准备专属模块…';
          if (saveRecBtn) saveRecBtn.textContent = '正在准备…';
          wrToast('正在为「' + primaryOcc + '」准备专属优先模块…');
        }
        var applied = await applyProfileOccupationModules(p);
        if (applied) {
          wrToast(primaryIsCustom ? ('已为「' + primaryOcc + '」展示专属优先模块，正在刷新…') : '已按职业更新首页优先模块，正在刷新…');
          reloadAfterSync(250);
          return;
        }
      } finally {
        if (saveBtn && saveBtn.isConnected) { saveBtn.disabled = false; saveBtn.textContent = oldSaveText; }
        if (saveRecBtn && saveRecBtn.isConnected) { saveRecBtn.disabled = false; saveRecBtn.textContent = oldRecText; }
      }
      renderHub();
      if (scrollRec) {
        var panels = body.querySelectorAll('.wr-hub-panel');
        if (panels.length) panels[panels.length - 1].scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      var roleAfter = findHubRoleByText([p.occupation, p.identity].join(' '));
      var customAfter = !!(p.occupation && (!roleAfter || roleAfter.key === 'other'));
      if (customAfter && getToken()) fetchHubOccupationModules();
    }
    var form = body.querySelector('#wr-hub-profile-form');
    if (form) form.addEventListener('submit', function (e) { e.preventDefault(); submitProfile(false); });
    var saveRecBtn = body.querySelector('#wr-hub-save-rec-btn');
    if (saveRecBtn) saveRecBtn.addEventListener('click', function (e) { e.preventDefault(); submitProfile(true); });
    var exportBtn = body.querySelector('#wr-hub-export-btn');
    if (exportBtn) exportBtn.addEventListener('click', exportHubData);
    var importFile = body.querySelector('#wr-hub-import-file');
    if (importFile) importFile.addEventListener('change', function () {
      var f = importFile.files && importFile.files[0];
      if (f) importHubDataFile(f);
    });
    var clearBtn = body.querySelector('#wr-hub-clear-btn');
    if (clearBtn) clearBtn.addEventListener('click', clearHubLocalData);
    var clearTodayBtn = body.querySelector('#wr-hub-clear-today-btn');
    if (clearTodayBtn) clearTodayBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); clearTodayRecords(true); });
    body.querySelectorAll('[data-wr-accent-pick]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var k = btn.dataset.wrAccentPick || 'default';
        var t = ACCENT_THEMES.find(function (x) { return x.key === k; }) || ACCENT_THEMES[0];
        writeAccentTheme(k);
        applyAccentTheme();
        wrAudio.click();
        var nameEl = document.getElementById('wr-accent-name');
        if (nameEl) nameEl.textContent = t.label;
        body.querySelectorAll('[data-wr-accent-pick]').forEach(function (b) { b.classList.toggle('active', b.dataset.wrAccentPick === k); });
        wrToast('主题点缀已切换：' + t.label);
      });
    });
    var syncStateBtn = body.querySelector('#wr-hub-sync-state-btn');
    if (syncStateBtn) syncStateBtn.addEventListener('click', async function (e) {
      e.preventDefault(); e.stopPropagation();
      var p = Object.assign({}, getEffectiveHubProfile());
      delete p._autoFilled;
      var changed = syncHubProfileFromWebState(p);
      if (!changed.length) { wrToast('原站里还没有可同步的称呼、职业或城市'); return; }
      saveHubProfileLocal(p);
      if (getToken()) {
        try { await apiFetch('/v1/me/profile', { method: 'PUT', body: { profile: p } }); } catch (_) {}
      }
      renderHub();
      wrToast('已同步原站' + changed.join('、') + '；点「保存画像」可同时更新首页模块');
    });
    var aiOccBtn = body.querySelector('#wr-hub-ai-occ-btn');
    if (aiOccBtn) aiOccBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); fetchHubOccupationModules(); });
    var aiRetryBtn = body.querySelector('#wr-hub-ai-retry-btn');
    if (aiRetryBtn) aiRetryBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); fetchHubOccupationModules(); });
    var aiApplyAll = body.querySelector('#wr-hub-ai-apply-all');
    if (aiApplyAll) aiApplyAll.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); applyAllHubAiTemplates(); });
  }

  function openHub(tab) {
    hubTab = tab || hubTab || 'profile';
    var old = document.getElementById('wr-hub-mask');
    if (old) old.remove();
    var mask = document.createElement('div');
    mask.id = 'wr-hub-mask';
    mask.className = 'wr-hub-mask';
    mask.innerHTML =
      '<div class="glass-card wr-hub-card" role="dialog" aria-modal="true" aria-label="个人画像与模块模板库">' +
        '<div class="wr-hub-head">' +
          '<div class="wr-hub-head-left"><div class="wr-hub-icon">◎</div><div><div class="wr-hub-title">个人画像与模块模板库</div><div class="wr-hub-sub">保留 web36 原站体验 · 画像会用于智能体推荐</div></div></div>' +
          '<button type="button" class="wr-hub-close" id="wr-hub-close" aria-label="关闭">×</button>' +
        '</div>' +
        '<div class="wr-hub-tabs">' +
          '<button type="button" class="wr-hub-tab active" data-wr-hub-tab="profile">我的画像</button>' +
          '<button type="button" class="wr-hub-tab" data-wr-hub-tab="templates">模块模板库</button>' +
        '</div>' +
        '<div class="wr-hub-body"></div>' +
      '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closeHub(); });
    mask.querySelector('#wr-hub-close').addEventListener('click', closeHub);
    mask.querySelectorAll('[data-wr-hub-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        hubTab = btn.dataset.wrHubTab === 'templates' ? 'templates' : 'profile';
        renderHub();
      });
    });
    renderHub();
    // 已登录且本机画像为空时，尝试拉取云端画像
    if (getToken()) {
      try {
        var local = loadHubProfile();
        var emptyLocal = !local.name && !local.occupation && !local.identity && !(local.goals && local.goals.length);
        if (emptyLocal) {
          apiFetch('/v1/me/profile').then(function (data) {
            if (data && data.profile && Object.keys(data.profile).length && document.getElementById('wr-hub-mask')) {
              var merged = Object.assign({}, local, data.profile);
              saveHubProfileLocal(merged);
              if (hubTab === 'profile') renderHub();
            }
          }).catch(function () {});
        }
      } catch (_) {}
    }
  }

  function applyCustomOccupationToWeb36(occupationText) {
    try {
      var st = D.loadState() || {};
      st.occupationId = 'other';
      st.occupationChosen = true;
      var preset = D.getOccupationPreset('other');
      var regIds = D.MODULE_REGISTRY.map(function (m) { return m.id; });
      var order = [];
      (preset.moduleOrder || []).forEach(function (x) { if (x !== 'work' && regIds.indexOf(x) >= 0 && order.indexOf(x) < 0) order.push(x); });
      order.push('work');
      regIds.forEach(function (x) { if (order.indexOf(x) < 0) order.push(x); });
      st.moduleOrder = order;
      var builtinTokens = {};
      var cardOrder = [];
      (preset.cardOrder || preset.moduleOrder || []).forEach(function (tok) {
        if (tok === 'work') return;
        if (String(tok).indexOf('preset:') === 0) cardOrder.push(tok);
        else if (regIds.indexOf(tok) >= 0 && !builtinTokens[tok]) { builtinTokens[tok] = true; cardOrder.push(tok); }
      });
      order.forEach(function (id) { if (!builtinTokens[id]) { builtinTokens[id] = true; cardOrder.push(id); } });
      st.cardOrder = cardOrder;
      st.enabledModules = st.enabledModules || {};
      var enabled = (preset.defaultEnabled || []).filter(function (x) { return x !== 'work'; });
      regIds.forEach(function (x) { st.enabledModules[x] = enabled.indexOf(x) >= 0; });
      try {
        (D.buildOccupationPresetModules('other') || []).forEach(function (pm) {
          st.customModules = Array.isArray(st.customModules) ? st.customModules : [];
          var existing = st.customModules.find(function (c) { return c && c.presetId === pm.presetId && c.occupationId === 'other'; });
          if (!existing) st.customModules.push(pm);
        });
      } catch (_) {}
      var serialized = JSON.stringify(st);
      try { localStorage.setItem(RESTORE_PENDING_KEY, serialized); } catch (_) {}
      D.saveState(st);
      return true;
    } catch (_) { return false; }
  }

  function injectCustomOccupationSettings() {
    var view = document.getElementById('view-settings');
    if (!view) return;
    var grid = view.querySelector('.occupation-grid');
    if (!grid) return;
    function updateOccCollapse() {
      var activeCard = grid.querySelector('.occupation-card.active');
      var hasActive = !!activeCard;
      grid.classList.toggle('wr-occ-collapsed', hasActive && !settingsOccExpanded);
      var toggle = document.querySelector('#wr-occ-toggle-btn');
      if (toggle) toggle.textContent = (hasActive && !settingsOccExpanded) ? ('切换职业 / 展开其他职业（' + grid.querySelectorAll('.occupation-card').length + ' 个）▾') : '收起其他职业 ▴';
    }
    if (grid.parentNode && grid.parentNode.querySelector('.wr-custom-occ-wrap')) {
      var inpOld = grid.parentNode.querySelector('#wr-custom-occ-input');
      if (inpOld && document.activeElement !== inpOld) {
        var lp = loadHubProfile();
        if (lp.occupation && !inpOld.value) inpOld.value = lp.occupation;
      }
      updateOccCollapse();
      return;
    }
    var wrap = document.createElement('div');
    wrap.className = 'wr-custom-occ-wrap';
    var lp = loadHubProfile();
    wrap.innerHTML =
      '<div class="wr-occ-toggle-row"><button type="button" class="mini-chip-btn" id="wr-occ-toggle-btn">切换职业 / 展开其他职业 ▾</button><span class="wr-hub-note">一般只需一个主职业；选择后其他职业自动收起</span></div>' +
      '<div class="wr-custom-occ-row">' +
        '<input class="glass-input" id="wr-custom-occ-input" maxlength="30" placeholder="自定义职业，例如：兽医 / 摄影师 / 主播 / 宠物美容师" value="' + wrEsc(lp.occupation || '') + '">' +
        '<button type="button" class="glass-btn accent" id="wr-custom-occ-apply">使用这个职业</button>' +
      '</div>' +
      '<p class="wr-hub-note" style="margin:6px 0 0;">支持输入任意职业；如需同时添加多个职业（多职业/副业），请到右上角「👤 画像」里点击「＋ 添加职业」。</p>';
    grid.insertAdjacentElement('afterend', wrap);
    wrap.querySelector('#wr-occ-toggle-btn').addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      settingsOccExpanded = !settingsOccExpanded;
      updateOccCollapse();
    });
    // 点击原站职业卡片切换后自动收起其他职业
    grid.addEventListener('click', function (e) {
      var occCard = e.target.closest('[data-set-occupation]');
      if (occCard) {
        settingsOccExpanded = false;
        var role = HUB_ROLES.find(function (r) { return r.webPreset === occCard.dataset.setOccupation; });
        if (role && role.key !== 'other') {
          var profNow = loadHubProfile();
          profNow.occupation = role.label;
          profNow.occupations = [role.label];
          saveHubProfileLocal(profNow);
          if (getToken()) {
            try { apiFetch('/v1/me/profile', { method: 'PUT', body: { profile: profNow } }).catch(function () {}); } catch (_) {}
          }
        }
        setTimeout(function () {
          var g = view.querySelector('.occupation-grid');
          if (g) {
            g.classList.add('wr-occ-collapsed');
            var t = document.querySelector('#wr-occ-toggle-btn');
            if (t) t.textContent = '切换职业 / 展开其他职业（' + g.querySelectorAll('.occupation-card').length + ' 个）▾';
          }
        }, 120);
      }
    });
    updateOccCollapse();
    var input = wrap.querySelector('#wr-custom-occ-input');
    var applyBtn = wrap.querySelector('#wr-custom-occ-apply');
    async function apply() {
      if (applyBtn.disabled) return;
      var occ = normalizeOccText(input.value);
      if (!occ) { wrToast('请先输入职业名称'); input.focus(); return; }
      var prof = loadHubProfile();
      // 设置页是「切换当前主职业」：与内置职业卡片一致，只保留这一个主职业；多职业/副业请到画像里管理
      prof.occupation = occ;
      prof.occupations = [occ];
      saveHubProfileLocal(prof);
      if (getToken()) {
        try { await apiFetch('/v1/me/profile', { method: 'PUT', body: { profile: prof } }); } catch (_) {}
      }
      var role = findHubRoleByText(occ);
      var isCustom = !(role && role.webPreset && role.key !== 'other');
      applyBtn.disabled = true;
      var oldText = applyBtn.textContent;
      try {
        if (isCustom) {
          applyBtn.textContent = '正在生成专属模块…';
          wrToast('正在为「' + occ + '」准备专属优先模块…');
        }
        var applied = await applyProfileOccupationModules(prof);
        if (applied) {
          wrToast(isCustom ? ('已为「' + occ + '」展示专属优先模块，正在刷新…') : ('已按「' + occ + '」更新首页职业模块，正在刷新…'));
          reloadAfterSync(250);
        } else {
          wrToast('已保存职业「' + occ + '」');
        }
      } finally {
        applyBtn.disabled = false;
        applyBtn.textContent = oldText;
      }
    }
    applyBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); apply(); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); apply(); } });
  }

  function injectHubEntryButton() {
    var actions = document.querySelector('.topbar-actions');
    if (!actions) return;
    if (document.getElementById('wr-profile-entry-btn')) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'wr-profile-entry-btn';
    btn.className = 'icon-pill-btn';
    btn.title = '个人画像与模块模板库';
    btn.innerHTML = '<span aria-hidden="true">👤</span><span class="hide-sm">画像</span>';
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      openHub('profile');
    });
    actions.insertBefore(btn, actions.firstChild);
  }

  /* ======================================================================
     增量：天气城市/区域显示增强
     ====================================================================== */
  function patchWeatherGeo() {
    if (!D) return;
    if (typeof D.reverseGeocodeCity === 'function' && !D.__wrGeoPatched) {
      D.__wrGeoPatched = true;
      var origReverse = D.reverseGeocodeCity.bind(D);
      D.reverseGeocodeCity = async function (lat, lon) {
        // 原站用 Open-Meteo 的 lat/lon 反查会 400；改用 BigDataCloud 免 Key 反查（含城市/省/区）
        try {
          var url = 'https://api-bdc.io/data/reverse-geocode-client?latitude=' + encodeURIComponent(lat) + '&longitude=' + encodeURIComponent(lon) + '&localityLanguage=zh';
          var res = await fetch(url, { signal: AbortSignal.timeout(6000) });
          if (res.ok) {
            var j = await res.json();
            var city = String(j.city || j.locality || '').trim();
            var prov = String(j.principalSubdivision || '').trim();
            var district = String(j.locality || '').trim();
            var uniq = [];
            [city, prov, district].forEach(function (x) { x = x.replace(/區/g, '区'); if (x && uniq.indexOf(x) < 0) uniq.push(x); });
            if (uniq.length) return uniq.join(' · ');
          }
        } catch (_) {}
        try { return await origReverse(lat, lon); } catch (_) { return null; }
      };
    }
    if (typeof D.ipLocation === 'function' && !D.__wrIpPatched) {
      D.__wrIpPatched = true;
      var origIp = D.ipLocation.bind(D);
      D.ipLocation = async function () {
        var loc = await origIp();
        if (loc && loc.lat != null && loc.lon != null) {
          try {
            var cn = await D.reverseGeocodeCity(loc.lat, loc.lon);
            if (cn) loc.city = cn;
            else if (loc.city && loc.region && String(loc.city).indexOf(String(loc.region)) < 0) loc.city = loc.city + ' · ' + loc.region;
          } catch (_) {}
        }
        return loc;
      };
    }
  }

  /* ======================================================================
     增量：定时提醒（提前 3 分钟弹窗 + 震动 + 系统通知）
     支持：待办 dueAt / 服药 time / 课表开始 / 计划睡觉时间
     ====================================================================== */
  var REMINDER_FIRED_KEY = 'wisdom_reminder_fired_v1';
  var REMINDER_SNOOZE_KEY = 'wisdom_reminder_snooze_v1';
  var reminderQueue = [];
  var reminderShowing = false;
  var pomoPreAlerted = false;

  function readJsonMap(key) {
    try { var o = JSON.parse(localStorage.getItem(key) || '{}'); return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {}; } catch (_) { return {}; }
  }
  function writeJsonMap(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj || {})); } catch (_) {}
  }
  function parseHHMM(str) {
    var m = String(str || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    var h = Number(m[1]), min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return { h: h, m: min };
  }
  function dateAtTime(day, hm) {
    var d = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hm.h, hm.m, 0, 0);
    return d;
  }
  function hhmmOfDate(d) {
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function courseOccurs(weeks, weekNum) {
    try { if (typeof D.courseOccursInWeek === 'function') return D.courseOccursInWeek(weeks, weekNum); } catch (_) {}
    return true;
  }
  function buildReminders(st, now) {
    var list = [];
    var pad2 = function (n) { return String(n).padStart(2, '0'); };
    var today = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
    var triggerAheadMs = 3 * 60 * 1000;
    try {
      var _lead = window.__wrReminderTaskLeadMin && Number(window.__wrReminderTaskLeadMin());
      if (Number.isFinite(_lead) && _lead >= 0 && _lead <= 60) triggerAheadMs = _lead * 60000;
    } catch (_) {}
    var expireLateMs = 10 * 60 * 1000;

    function add(key, icon, title, body, dueMs) {
      // task-032：首次试玩/示例状态中的示例待办与示例睡眠不触发真实提醒
      try {
        var demoLike = !!(st && (st.demoMode === true || st.userName === '小黄同学'));
        if (demoLike && /^(task:t[1-4]:|med:med[12]:|sleep:)/.test(String(key || ''))) return;
      } catch (_) {}
      var triggerAt = dueMs - triggerAheadMs;
      if (now.getTime() < triggerAt || now.getTime() > dueMs + expireLateMs) return;
      var mins = Math.ceil((dueMs - now.getTime()) / 60000);
      var lead = mins > 0 ? ('还有 ' + mins + ' 分钟') : '时间到了';
      list.push({
        key: key,
        icon: icon,
        title: title,
        body: body,
        lead: lead,
        timeText: hhmmOfDate(new Date(dueMs)),
        dueMs: dueMs
      });
    }

    // 1) 待办
    (Array.isArray(st.tasks) ? st.tasks : []).forEach(function (t) {
      if (!t || t.done || !t.dueAt) return;
      var due = Date.parse(t.dueAt);
      if (!Number.isFinite(due)) return;
      add('task:' + (t.id || t.title) + ':' + t.dueAt, '📌', '待办提醒', (t.title || '待办') + ' · ' + hhmmOfDate(new Date(due)), due);
    });

    // 2) 服药
    (Array.isArray(st.medicines) ? st.medicines : []).forEach(function (m) {
      if (!m || !m.time) return;
      if (m.takenDates && m.takenDates[today]) return;
      var hm = parseHHMM(m.time);
      if (!hm) return;
      var due = dateAtTime(now, hm).getTime();
      add('med:' + (m.id || m.name) + ':' + today + ':' + m.time, '💊', '服药提醒', (m.name || '用药') + (m.dose ? '（' + m.dose + '）' : '') + ' · ' + m.time, due);
    });

    // 3) 课表
    var wk = st.work || {};
    var starts = Array.isArray(wk.periodStarts) ? wk.periodStarts : [];
    var weekday = now.getDay() === 0 ? 7 : now.getDay();
    (Array.isArray(wk.slots) ? wk.slots : []).forEach(function (s) {
      if (!s || Number(s.weekday) !== weekday) return;
      if (!courseOccurs(s.weeks, wk.weekNumber)) return;
      var idx = Math.max(1, Number(s.startPeriod) || 1) - 1;
      var hm = parseHHMM(starts[idx]);
      if (!hm) return;
      var due = dateAtTime(now, hm).getTime();
      var endsArr = Array.isArray(wk.periodEnds) ? wk.periodEnds : [];
      var endTxt = endsArr[Math.max(0, (Number(s.endPeriod) || Number(s.startPeriod) || 1) - 1)] || '';
      var courseTime = String(starts[idx]) + (endTxt ? '~' + endTxt : '');
      add('course:' + (s.id || s.name) + ':' + today, '📚', '上课提醒', (s.name || '课程') + (s.location ? ' · ' + s.location : '') + ' · 第' + (s.startPeriod || 1) + '节 ' + courseTime, due);
    });

    // 3.5) 一次性日程提醒与独立提醒
    try {
      scheduleEventsRead().map(scheduleNormalizeEvent).filter(Boolean).forEach(function (ev) {
        if (ev.cancelledAt || !(ev.reminder && ev.reminder.enabled)) return;
        var dueMs = Date.parse(ev.startAt);
        if (!Number.isFinite(dueMs)) return;
        add('evt:' + ev.id + ':' + ev.startAt, '📅', '日程提醒', ev.title + ' · ' + ev.startAt, dueMs);
      });
      remindersRead().forEach(function (rm) {
        if (!rm || rm.done || !rm.remindAt) return;
        var rms = Date.parse(rm.remindAt);
        if (!Number.isFinite(rms)) return;
        add('rem:' + (rm.id || '') + ':' + rm.remindAt, '⏰', '提醒', (rm.title || '提醒') + ' · ' + hhmmOfDate(new Date(rms)), rms);
      });
    } catch (_) {}

    // 4) 睡觉时间
    var bedRaw = st.sleep && st.sleep.bedTime;
    var bedHm = parseHHMM(bedRaw);
    if (bedHm) {
      var bedDue = dateAtTime(now, bedHm).getTime();
      // 若已过当天时间很久（比如凌晨看第二天），不提醒
      if (bedDue < now.getTime() - 2 * 3600 * 1000) bedDue += 24 * 3600 * 1000;
      add('sleep:' + today + ':' + bedRaw, '🌙', '准备睡觉提醒', '距离计划睡觉时间 ' + bedRaw + ' 还有一会儿，放下手机，做 3 次深呼吸准备休息。', bedDue);
    }
    return list;
  }

  function updateReminderUi() {
    var status = document.getElementById('wr-reminder-status');
    var btn = document.getElementById('wr-reminder-perm-btn');
    if (!status && !btn) return;
    var supported = ('Notification' in window);
    var perm = supported ? Notification.permission : 'unsupported';
    if (status) {
      status.textContent = '待办 / 服药 / 课表 / 睡前 / 番茄专注提醒：提前 3 分钟弹窗 + 尝试震动（手机建议部署 HTTPS 后开启系统通知）' +
        (perm === 'granted' ? '（系统通知已开启）' : (supported ? '（点右侧开启系统通知）' : '（当前浏览器不支持系统通知，仍会页面弹窗）'));
    }
    if (btn) {
      btn.textContent = perm === 'granted' ? '系统通知已开启' : (supported ? '开启手机通知' : '仅页面提醒');
      btn.disabled = perm === 'granted' || !supported;
    }
  }

  function vibrateReminder() {
    try {
      if (typeof fxVibrationAllowed === 'function' && !fxVibrationAllowed()) return;
      if (navigator.vibrate) navigator.vibrate([260, 120, 260]);
      else if (navigator.webkitVibrate) navigator.webkitVibrate([260, 120, 260]);
    } catch (_) {}
  }

  function showReminderPopup(item) {
    var old = document.getElementById('wr-reminder-mask');
    if (old) old.remove();
    var items = Array.isArray(item.items) && item.items.length ? item.items : [item];
    var mask = document.createElement('div');
    mask.id = 'wr-reminder-mask';
    mask.className = 'wr-reminder-mask';
    var bodyHtml = items.length > 1
      ? items.map(function (it) { return '<div class="wr-reminder-merged-row">' + wrEsc((it.icon || '⏰') + ' ' + (it.title || '') + '：' + (it.body || '')) + '</div>'; }).join('')
      : wrEsc(item.body || '');
    var snoozeMin = Number(item.snoozeMin) || 0;
    if (!snoozeMin && typeof window.__wrReminderSnoozeMin === 'function') { try { snoozeMin = Number(window.__wrReminderSnoozeMin(items[0])) || 0; } catch (_) {} }
    if (!snoozeMin) snoozeMin = 3;
    mask.innerHTML =
      '<div class="glass-card wr-reminder-card" role="alertdialog" aria-modal="true" aria-label="定时提醒">' +
        '<div class="wr-reminder-head">' +
          '<div class="wr-reminder-ico">' + wrEsc(item.icon || '⏰') + '</div>' +
          '<div class="wr-reminder-title-wrap"><div class="wr-reminder-title">' + wrEsc(item.title) + '</div><div class="wr-reminder-time">' + wrEsc((item.lead || '') + ' · ' + (item.timeText || '')) + '</div></div>' +
          '<button type="button" class="wr-reminder-close" id="wr-reminder-close" aria-label="关闭提醒">×</button>' +
        '</div>' +
        '<div class="wr-reminder-body">' + bodyHtml + '</div>' +
        '<div class="wr-reminder-actions">' +
          '<button type="button" class="glass-btn accent" id="wr-reminder-ok">知道了</button>' +
          '<button type="button" class="mini-chip-btn" id="wr-reminder-snooze">' + snoozeMin + ' 分钟后再提醒</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);
    try { wrAudio.reminder(); } catch (_) {}
    vibrateReminder();
    var allowSystem = !item.noSystem && item.method !== 'inpage';
    if (item.method == null && typeof window.__wrReminderCenterMethod === 'function') {
      try { allowSystem = !item.noSystem && window.__wrReminderCenterMethod(item) !== 'inpage'; } catch (_) {}
    }
    if (allowSystem && ('Notification' in window) && Notification.permission === 'granted') {
      try {
        var n = new Notification((item.icon || '⏰') + ' ' + (item.lead || '') + ' · ' + item.title, { body: (item.body || '').slice(0, 300), tag: item.key || 'wr-reminder', vibrate: [260, 120, 260] });
        n.onclick = function () { try { window.focus(); } catch (_) {} n.close(); };
      } catch (_) {}
    }
    function finish(snooze) {
      mask.remove();
      reminderShowing = false;
      if (snooze) {
        var fired = readJsonMap(REMINDER_FIRED_KEY);
        var snoozeMap = readJsonMap(REMINDER_SNOOZE_KEY);
        items.forEach(function (it) {
          if (!it || !it.key) return;
          delete fired[it.key];
          snoozeMap[it.key] = Date.now() + snoozeMin * 60 * 1000;
        });
        writeJsonMap(REMINDER_FIRED_KEY, fired);
        writeJsonMap(REMINDER_SNOOZE_KEY, snoozeMap);
        try { if (typeof window.__wrReminderSnoozed === 'function') window.__wrReminderSnoozed(items, snoozeMin); } catch (_) {}
      }
      try { if (typeof window.__wrReminderDismissed === 'function') window.__wrReminderDismissed(items, !!snooze); } catch (_) {}
      setTimeout(flushReminderQueue, 150);
    }
    mask.querySelector('#wr-reminder-close').addEventListener('click', function () { finish(false); });
    mask.querySelector('#wr-reminder-ok').addEventListener('click', function () { finish(false); });
    mask.querySelector('#wr-reminder-snooze').addEventListener('click', function () { finish(true); });
    reminderShowing = true;
  }

  function flushReminderQueue() {
    if (reminderShowing) return;
    if (!reminderQueue.length) return;
    var group = reminderQueue.splice(0, reminderQueue.length).filter(Boolean);
    if (!group.length) return;
    var item;
    if (group.length > 1) {
      item = {
        key: 'merged:' + Date.now(), items: group, icon: '🔔', title: '你有 ' + group.length + ' 条提醒',
        body: group.map(function (x) { return '· ' + (x.title || '提醒') + '：' + (x.body || ''); }).join('\n'),
        lead: '集中提醒', timeText: ''
      };
      try { if (typeof window.__wrReminderSnoozeMin === 'function') item.snoozeMin = Number(window.__wrReminderSnoozeMin(group[0])) || 3; } catch (_) {}
    } else item = group[0];
    showReminderPopup(item);
  }

  window.__wrPushReminder = function (item) { try { if (item) reminderQueue.push(item); flushReminderQueue(); } catch (_) {} };
  window.__wrPushReminderBatch = function (items) { try { (Array.isArray(items) ? items : [items]).forEach(function (x) { if (x) reminderQueue.push(x); }); flushReminderQueue(); } catch (_) {} };
  window.__wrShowReminderPopup = function (item) { try { showReminderPopup(item); } catch (_) {} };
  window.__wrReminderQueueLen = function () { try { return reminderQueue.length; } catch (_) { return 0; } };

  function checkReminders() {
    try {
      // task-032：欢迎/引导/登录弹层期间不叠加提醒；打字/编辑/专注时延后普通提醒
      try {
        if (typeof window.__wrReminderSuppressed === 'function' && window.__wrReminderSuppressed()) return;
        if (typeof window.__wrReminderHold === 'function' && window.__wrReminderHold()) { window.__wrReminderDeferred = true; return; }
      } catch (_) {}
      try {
        var _np = notifyReadPrefs();
        if (!_np || !_np.types || !_np.types.dueReminders || _np.types.dueReminders.enabled === false) return;
      } catch (_) {}
      var st = {};
      try { st = D.loadState() || {}; } catch (_) { st = {}; }
      var now = new Date();
      var list = buildReminders(st, now);
      var fired = readJsonMap(REMINDER_FIRED_KEY);
      var snoozeMap = readJsonMap(REMINDER_SNOOZE_KEY);
      var changed = false;
      // 清理 2 天前的记录
      var cutoff = Date.now() - 2 * 24 * 3600 * 1000;
      Object.keys(fired).forEach(function (k) { if (typeof fired[k] === 'number' && fired[k] < cutoff) { delete fired[k]; changed = true; } });
      Object.keys(snoozeMap).forEach(function (k) { if (typeof snoozeMap[k] === 'number' && snoozeMap[k] < cutoff) { delete snoozeMap[k]; changed = true; } });
      list.forEach(function (item) {
        if (fired[item.key]) return;
        if (snoozeMap[item.key] && Date.now() < snoozeMap[item.key]) return;
        fired[item.key] = Date.now();
        delete snoozeMap[item.key];
        changed = true;
        reminderQueue.push(item);
      });
      if (changed) {
        writeJsonMap(REMINDER_FIRED_KEY, fired);
        writeJsonMap(REMINDER_SNOOZE_KEY, snoozeMap);
      }
      // 番茄专注剩余 3 分钟提醒（通过原站桌宠番茄胶囊读取剩余时间）
      try {
        var pill = document.getElementById('pet-pomo-pill');
        if (pill) {
          var pm = String(pill.textContent || '').match(/(\d{1,2}):(\d{2})/);
          if (pm) {
            var remainSec = Number(pm[1]) * 60 + Number(pm[2]);
            if (remainSec > 180) pomoPreAlerted = false;
            else if (remainSec > 0 && remainSec <= 180 && !pomoPreAlerted) {
              pomoPreAlerted = true;
              reminderQueue.push({
                key: 'pomo:' + Date.now(),
                icon: '🍅',
                title: '专注提醒',
                body: '番茄专注还剩约 3 分钟，准备收个尾吧。',
                lead: '还有 3 分钟',
                timeText: hhmmOfDate(new Date(now.getTime() + remainSec * 1000))
              });
            }
          }
        } else {
          pomoPreAlerted = false;
        }
      } catch (_) {}
      flushReminderQueue();
    } catch (_) {}
  }

  function openTestReminder() {
    vibrateReminder();
    showReminderPopup({
      key: 'test:' + Date.now(),
      icon: '⏰',
      title: '测试提醒',
      body: '正式提醒会在待办、服药、课表、睡前时间前 3 分钟这样弹出，并尝试震动/系统通知。',
      lead: '还有 3 分钟',
      timeText: hhmmOfDate(new Date(Date.now() + 3 * 60000)),
      noSystem: false
    });
  }

  function requestReminderPermission() {
    if (!('Notification' in window)) {
      wrToast('当前浏览器不支持系统通知，仍会显示页面弹窗并尝试震动');
      vibrateReminder();
      updateReminderUi();
      return;
    }
    if (Notification.permission === 'granted') {
      wrToast('系统通知已开启');
      updateReminderUi();
      return;
    }
    try {
      Notification.requestPermission().then(function (perm) {
        updateReminderUi();
        if (perm === 'granted') {
          wrToast('系统通知已开启');
          try { new Notification('个人智慧平台 · 定时提醒已开启', { body: '会在任务/课程/服药/睡前前 3 分钟提醒你' }); } catch (_) {}
        } else {
          wrToast('未获得通知权限，仍会显示页面弹窗并尝试震动');
        }
      }).catch(function () { wrToast('通知权限请求失败'); });
      vibrateReminder();
    } catch (_) {
      wrToast('通知权限请求失败，仍会页面弹窗提醒');
    }
  }

  function initReminders() {
    patchWeatherGeo();
    setTimeout(function () { checkReminders(); updateReminderUi(); }, 1200);
    setInterval(checkReminders, 15000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) checkReminders(); });
    try { window.__wrCheckReminders = checkReminders; } catch (_) {}
  }

  /* ======================================================================
     增量：课表自定义上下课时间 + 晚自习时段扩展（在原站课表弹窗内注入）
     ====================================================================== */
  function ttToMin(str) {
    var m = String(str || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    var h = Number(m[1]), mi = Number(m[2]);
    if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
    return h * 60 + mi;
  }
  function ttFmt(min) {
    var m = ((Math.round(min) % 1440) + 1440) % 1440;
    return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  }
  function ttDefaultRows(wk) {
    var starts = Array.isArray(wk.periodStarts) && wk.periodStarts.length ? wk.periodStarts.slice() : ['08:00', '08:55', '10:00', '10:55', '14:00', '14:55', '16:00', '16:55'];
    var minutes = Number(wk.periodMinutes) || 45;
    var ends = Array.isArray(wk.periodEnds) ? wk.periodEnds.slice() : [];
    return starts.map(function (st, i) {
      var sm = ttToMin(st);
      var end = ends[i];
      if (!end || ttToMin(end) == null) end = sm == null ? '' : ttFmt(sm + minutes);
      return { start: st, end: end };
    });
  }
  function injectWorkTimeEnhance() {
    var body = document.getElementById('modal-body');
    if (!body) return;
    var backdrop = document.getElementById('modal-backdrop');
    if (!backdrop || backdrop.classList.contains('hidden')) return;
    if (!body.querySelector('#course-add-form') && !body.querySelector('.course-grid')) return;
    if (body.querySelector('#wr-work-time-enhance')) return;
    var st = {};
    try { st = D.loadState() || {}; } catch (_) { st = {}; }
    var wk = st.work || {};
    var rows = ttDefaultRows(wk);
    var section = document.createElement('div');
    section.id = 'wr-work-time-enhance';
    section.className = 'detail-section wr-tt-enhance';
    section.innerHTML =
      '<h4>⏰ 自定义上下课时间 / 晚自习</h4>' +
      '<p class="wr-hub-note" style="margin:0 0 8px;">每一节都可以单独填写开始和结束时间，支持晚自习；最多 14 节。保存后课表、提醒和首页时间轴都会使用新时间。</p>' +
      '<div class="wr-tt-editor" id="wr-tt-editor"></div>' +
      '<div class="wr-hub-actions" style="margin-top:10px;">' +
        '<button type="button" class="glass-btn" id="wr-tt-add-row">＋ 添加一节</button>' +
        '<button type="button" class="glass-btn" id="wr-tt-add-evening">＋ 添加晚自习（4 节）</button>' +
        '<button type="button" class="glass-btn accent" id="wr-tt-save">保存课节时间</button>' +
      '</div>';

    function renderRows() {
      var host = section.querySelector('#wr-tt-editor');
      host.innerHTML = rows.map(function (r, i) {
        return '<div class="wr-tt-row" data-wr-tt-row="' + i + '">' +
          '<span class="wr-tt-index">第' + (i + 1) + '节</span>' +
          '<input class="glass-input wr-tt-input" type="time" data-wr-tt-start="' + i + '" value="' + wrEsc(r.start || '') + '" aria-label="第' + (i + 1) + '节开始时间">' +
          '<span class="wr-tt-sep">至</span>' +
          '<input class="glass-input wr-tt-input" type="time" data-wr-tt-end="' + i + '" value="' + wrEsc(r.end || '') + '" aria-label="第' + (i + 1) + '节结束时间">' +
          '<button type="button" class="mini-chip-btn wr-tt-del" data-wr-tt-del="' + i + '" title="删除这一节">×</button>' +
        '</div>';
      }).join('');
      host.querySelectorAll('[data-wr-tt-start]').forEach(function (inp) {
        inp.addEventListener('input', function () { rows[Number(inp.dataset.wrTtStart)].start = inp.value; });
      });
      host.querySelectorAll('[data-wr-tt-end]').forEach(function (inp) {
        inp.addEventListener('input', function () { rows[Number(inp.dataset.wrTtEnd)].end = inp.value; });
      });
      host.querySelectorAll('[data-wr-tt-del]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (rows.length <= 4) { wrToast('至少保留 4 节'); return; }
          rows.splice(Number(btn.dataset.wrTtDel), 1);
          renderRows();
        });
      });
    }
    renderRows();

    section.querySelector('#wr-tt-add-row').addEventListener('click', function () {
      if (rows.length >= 14) { wrToast('最多 14 节，已经够用了'); return; }
      var last = rows[rows.length - 1] || { start: '19:00', end: '19:45' };
      var lastEnd = ttToMin(last.end);
      var startMin = lastEnd == null ? 19 * 60 : lastEnd + 10;
      rows.push({ start: ttFmt(startMin), end: ttFmt(startMin + 45) });
      renderRows();
    });
    section.querySelector('#wr-tt-add-evening').addEventListener('click', function () {
      var presets = [
        { start: '19:00', end: '19:45' },
        { start: '19:55', end: '20:40' },
        { start: '20:50', end: '21:35' },
        { start: '21:45', end: '22:30' }
      ];
      var added = 0;
      presets.forEach(function (p) {
        if (rows.length >= 14) return;
        var exists = rows.some(function (r) { return r.start === p.start && r.end === p.end; });
        if (!exists) { rows.push({ start: p.start, end: p.end }); added++; }
      });
      if (!added) wrToast('晚自习时段已经添加过了');
      renderRows();
      if (added) wrToast('已添加 ' + added + ' 节晚自习时段，可自行修改时间');
    });
    section.querySelector('#wr-tt-save').addEventListener('click', function () {
      if (rows.length < 4 || rows.length > 14) { wrToast('课节数量需要在 4~14 节之间'); return; }
      var starts = [], ends = [], mins = [];
      for (var i = 0; i < rows.length; i++) {
        var sm = ttToMin(rows[i].start), em = ttToMin(rows[i].end);
        if (sm == null || em == null) { wrToast('第' + (i + 1) + '节时间没填完整'); return; }
        if (em <= sm) { wrToast('第' + (i + 1) + '节下课时间必须晚于上课时间'); return; }
        if (i > 0 && sm < mins[i - 1]) { wrToast('第' + (i + 1) + '节开始时间不能早于上一节'); return; }
        starts.push(rows[i].start);
        ends.push(rows[i].end);
        mins.push(sm);
      }
      try {
        var fresh = D.loadState() || {};
        fresh.work = fresh.work || {};
        fresh.work.periodStarts = starts;
        fresh.work.periodEnds = ends;
        fresh.work.periodMinutes = Math.round((ttToMin(ends[0]) - ttToMin(starts[0])) || 45);
        // 如果现有课程节次超过新节数，提醒并保留课程数据
        var maxPeriod = 0;
        (fresh.work.slots || []).forEach(function (s) {
          var endP = Math.max(Number(s.startPeriod) || 1, Number(s.endPeriod) || 1);
          if (endP > maxPeriod) maxPeriod = endP;
        });
        if (maxPeriod > starts.length) {
          wrToast('有课程在第' + maxPeriod + '节，当前只保存了' + starts.length + '节，请补足节数或调整课程');
          return;
        }
        var serialized = JSON.stringify(fresh);
        try { localStorage.setItem(RESTORE_PENDING_KEY, serialized); } catch (_) {}
        D.saveState(fresh);
        wrToast('课节时间已保存，正在刷新…');
        reloadAfterSync(250);
      } catch (_) { wrToast('保存失败，请重试'); }
    });

    var grid = body.querySelector('.course-grid');
    if (grid && grid.parentNode) {
      if (grid.parentNode.parentNode === body) grid.parentNode.insertAdjacentElement('afterend', section);
      else grid.insertAdjacentElement('afterend', section);
    } else {
      var form = body.querySelector('#course-add-form');
      if (form && form.parentNode) form.insertAdjacentElement('beforebegin', section);
      else body.appendChild(section);
    }
  }

  /* ---------- 启动（只初始化 UI，绝不自动调用 AI） ---------- */
  try { hydrateAccentThemeFromState(); applyAccentTheme(); } catch (_) {}
  try { hydrateMemoryPausedFromState(); } catch (_) {}
  try { hydrateMemoryDeletedFromState(); } catch (_) {}
  try { hydrateAgentStyleFromState(); } catch (_) {}
  try { hydrateAgentStyleDetailsFromState(); } catch (_) {}
  try { hydrateFullThemeFromState(); applyFullTheme(); applyWallpaperFromStorage(); } catch (_) {}
  try { initProactiveNotifyScheduler(); } catch (_) {}
  try { fxApply(); } catch (_) {}
  try { setInterval(function () { try { applyTimeWeatherScene(); } catch (_) {} }, 60000); } catch (_) {}
  try { hydrateExternalTasksLedger(); } catch (_) {}
  try { hydrateExternalTaskPatches(); } catch (_) {}
  try { hydrateExternalMemosLedger(); } catch (_) {}
  try { hydrateAuxStateKeys(); } catch (_) {}
  try { hydrateGoalPlansKeyFromState(); } catch (_) {}
  try { (function(){ try { if (localStorage.getItem(TIMELINE_KEY) != null) return; var raw = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}'); if (raw && Array.isArray(raw.timelineEvents)) localStorage.setItem(TIMELINE_KEY, JSON.stringify(raw.timelineEvents)); } catch (_) {} })(); } catch (_) {}
  try { hydrateSortPrefsFromState(); } catch (_) {}
  try { hydrateOccTablesFromState(); } catch (_) {}
  try { hydrateSmartStateFromState(); } catch (_) {}
  try { initSmartTracking(); } catch (_) {}
  try { initSortModeTracking(); } catch (_) {}
  try { initMicroInteractions(); } catch (_) {}
  try { initAmbientMotes(); } catch (_) {}
  // 通过 URL 参数触发一次「清空今日记录」：index.html?v=36&wr_clear_today=1
  try {
    var _u = new URL(location.href);
    if (_u.searchParams.get('wr_clear_today') === '1') {
      _u.searchParams.delete('wr_clear_today');
      var _cleanUrl = _u.pathname + (_u.searchParams.toString() ? '?' + _u.searchParams.toString() : '') + _u.hash;
      try { history.replaceState(null, '', _cleanUrl); } catch (_) {}
      setTimeout(function () { clearTodayRecords(false); }, 120);
    }
  } catch (_) {}
  var _wrOccUpgraded = false;
  try { _wrOccUpgraded = migrateCurrentCustomOccupationV2(); } catch (_) {}
  buildAgentUi();
  var _wrFab = document.getElementById('wr-agent-fab');
  if (_wrFab) _wrFab.remove();
  initPetAgentHook();
  initReminders();
  initObserver();
  syncAdditions();
  // task-009：扩展脚本就绪后再刷新一次首页/回顾（首页的回顾入口与回顾页数据依赖本脚本的桥接）
  setTimeout(function () { try { if (typeof window.__wrAppRefresh === 'function') window.__wrAppRefresh(); } catch (_) {} }, 30);
  /* 工作台场景复用的既有能力：晚间回顾（增量弹层，不改原功能）与明日概览 */
  function wrTriggerOpenModalAttr(attr) {
    try {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-open-modal', attr);
      b.style.position = 'fixed';
      b.style.left = '-9999px';
      b.setAttribute('aria-hidden', 'true');
      b.tabIndex = -1;
      document.body.appendChild(b);
      b.click();
      b.remove();
    } catch (_) {}
  }
  function openWorkbenchEveningModal(trigger) {
    var old = document.getElementById('wr-evening-mask');
    if (old) old.remove();
    var openerFocus = wrOverlayTrigger(trigger, '#wr-review-evening-btn');
    var EVENING_DRAFT_KEY = 'wisdom_evening_draft_v1';
    var EVENING_DRAFT_TTL = 7 * 24 * 60 * 60 * 1000;
    function readDraft() {
      try {
        var o = JSON.parse(localStorage.getItem(EVENING_DRAFT_KEY) || 'null');
        if (!o || typeof o !== 'object') return null;
        var text = String(o.text || '').trim();
        if (!text) return null;
        var ts = Date.parse(o.updatedAt || '');
        if (Number.isFinite(ts) && Date.now() - ts > EVENING_DRAFT_TTL) return null;
        return { text: text.slice(0, 500), updatedAt: o.updatedAt || '' };
      } catch (_) { return null; }
    }
    var savedDraft = readDraft();
    var editingText = savedDraft ? savedDraft.text : '';
    var draftStatus = '';
    var mask = document.createElement('div');
    mask.id = 'wr-evening-mask';
    mask.className = 'wr-auth-mask';
    function captureDraftInput() {
      var ta = document.getElementById('wr-evening-draft-input');
      if (ta) editingText = String(ta.value || '').slice(0, 500);
    }
    function render() {
      var st = getStateSafe() || {};
      mask.innerHTML =
        '<div class="wr-auth-card glass-card wr-wb-evening-modal" role="dialog" aria-modal="true" aria-label="晚间回顾">' +
          '<div class="wr-auth-head"><div><div class="wr-auth-title">🌙 晚间回顾</div><div class="wr-auth-sub">只按今天的真实记录汇总，不把未完成说成失败</div></div><button type="button" class="wr-auth-close" id="wr-evening-x" aria-label="关闭">×</button></div>' +
          '<div class="wr-wb-evening-body">' + loopEveningHtml(st, new Date()).replace('id="wr-loop-undo"', 'id="wr-evening-loop-undo"') + '</div>' +
          '<div class="wr-wb-evening-draft">' +
            '<label class="wr-wb-evening-draft-label" for="wr-evening-draft-input">留一句今晚的复盘草稿（仅保存在本机，最多 500 字；也可以直接完成回顾记入时间轴）</label>' +
            '<textarea id="wr-evening-draft-input" class="wr-wb-evening-draft-input" maxlength="500" rows="2" placeholder="例如：今天完成了什么、明天想先做哪一件事…">' + wrEsc(editingText) + '</textarea>' +
            '<div class="wr-wb-evening-draft-preview" id="wr-evening-draft-preview">收录预览：' + wrEsc(editingText.trim() ? ('“' + editingText.trim().slice(0, 80) + '” 将作为「' + occDateKey(new Date()) + ' · 晚间回顾（复盘）」收录到人生时间轴（点击「完成这次回顾」后才会写入）') : '写完一句后会在这里预览将收录到人生时间轴的内容；只有点击「完成这次回顾」后才会写入，不点击不会创建记录') + '</div>' +
            '<div class="wr-wb-evening-draft-actions">' +
              '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-evening-draft-save">保存草稿</button>' +
              '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-evening-draft-done">完成这次回顾</button>' +
              '<span class="wr-wb-evening-draft-status" id="wr-evening-draft-status" role="status" aria-live="polite">' + wrEsc(draftStatus) + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="wr-report-actions" style="margin-top:10px;"><button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-evening-ok">关闭</button></div>' +
        '</div>';
      var ta = mask.querySelector('#wr-evening-draft-input');
      if (ta) {
        ta.addEventListener('input', function () {
          editingText = String(ta.value || '').slice(0, 500);
          var pv = document.getElementById('wr-evening-draft-preview');
          if (pv) {
            var tx = editingText.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
            pv.textContent = '收录预览：' + (tx ? ('“' + tx.slice(0, 80) + '” 将作为「' + occDateKey(new Date()) + ' · 晚间回顾（复盘）」收录到人生时间轴（点击「完成这次回顾」后才会写入）') : '写完一句后会在这里预览将收录到人生时间轴的内容；点击「完成这次回顾」确认后才写入');
          }
        });
      }
    }
    render();
    document.body.appendChild(mask);
    function close() {
      if (mask.parentNode) mask.remove();
      wrRestoreFocus(openerFocus, '#wr-review-evening-btn');
      wrNotifyAppRefresh();
    }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-evening-x') || t.closest('#wr-evening-ok')) { close(); return; }
      if (t.closest('#wr-evening-draft-save')) {
        e.preventDefault();
        captureDraftInput();
        var val = String(editingText || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
        if (!val) { wrToast('草稿为空，还没有可保存的内容'); draftStatus = '草稿为空，未保存'; render(); return; }
        try {
          localStorage.setItem(EVENING_DRAFT_KEY, JSON.stringify({ text: val.slice(0, 500), updatedAt: new Date().toISOString() }));
          editingText = val.slice(0, 500);
          draftStatus = '已保存草稿（仅保存在本机，可在模块工作台继续）';
          wrToast('晚间回顾草稿已保存（仅本机）');
        } catch (_) { draftStatus = '保存失败，请重试'; wrToast('保存草稿失败，请重试'); }
        render();
        return;
      }
      if (t.closest('#wr-evening-draft-done')) {
        e.preventDefault();
        captureDraftInput();
        var val2 = String(editingText || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
        if (val2) {
          try {
            var nowIso = new Date().toISOString();
            var arr = typeof timelineRead === 'function' ? timelineRead() : [];
            arr.push({
              id: 'tl_ev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
              date: occDateKey(new Date()),
              type: 'review',
              title: '晚间回顾',
              content: val2.slice(0, 500),
              source: 'evening_review',
              created_at: nowIso,
              updated_at: nowIso
            });
            if (typeof timelinePersist === 'function') timelinePersist(arr);
          } catch (_) {}
          try { localStorage.removeItem(EVENING_DRAFT_KEY); } catch (_) {}
          editingText = '';
          draftStatus = val2 ? '已完成这次回顾：内容已记入时间轴，草稿已清除' : '草稿已清除';
          wrToast('已完成晚间回顾，内容已记入时间轴');
        } else {
          try { localStorage.removeItem(EVENING_DRAFT_KEY); } catch (_) {}
          editingText = '';
          draftStatus = '本次回顾已完成（没有文字记录），草稿已清除';
          wrToast('已结束本次回顾');
        }
        render();
        wrNotifyAppRefresh();
        return;
      }
      if (t.closest('#wr-loop-undo') || t.closest('#wr-evening-loop-undo')) { e.preventDefault(); captureDraftInput(); loopUndoLast(); render(); return; }
      var btn = t.closest('[data-wr-loop-action]');
      if (btn) { e.preventDefault(); captureDraftInput(); loopHandleAction(btn.getAttribute('data-wr-loop-action'), btn); render(); }
    });
  }
  function openWorkbenchTomorrowModal() {
    var old = document.getElementById('wr-tomorrow-mask');
    if (old) old.remove();
    var st = getStateSafe() || {};
    var now = new Date();
    var tmr = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    var tKey = occDateKey(tmr);
    var wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][tmr.getDay()];
    var courses = loopTodayCourses(st, tmr);
    var tasks = [];
    (Array.isArray(st.tasks) ? st.tasks : []).forEach(function (t) {
      if (!t || t.done || !t.dueAt) return;
      var ms = Date.parse(t.dueAt);
      if (!Number.isFinite(ms)) return;
      if (occDateKey(new Date(ms)) === tKey) tasks.push({ t: t, ms: ms });
    });
    tasks.sort(function (a, b) { return a.ms - b.ms; });
    var coursesHtml = courses.length
      ? '<div class="wr-wb-tmrw-sub">课表（来源：课表记录）</div>' + courses.map(function (c) {
          return '<div class="wr-wb-tmrw-item"><span>' + wrEsc(c.name) + '</span><span class="wr-wb-tmrw-meta">' + wrEsc((c.time ? c.time + ' · ' : '') + '第 ' + c.startPeriod + ' 节') + '</span></div>';
        }).join('')
      : '';
    var tasksHtml = tasks.length
      ? '<div class="wr-wb-tmrw-sub">待办截止（来源：待办记录）</div>' + tasks.map(function (x) {
          return '<div class="wr-wb-tmrw-item"><span>' + wrEsc(String(x.t.title || '').slice(0, 50)) + '</span><span class="wr-wb-tmrw-meta">' + wrEsc(loopTimeStr(x.ms) + ' 截止') + '</span></div>';
        }).join('')
      : '';
    var empty = !courses.length && !tasks.length;
    var mask = document.createElement('div');
    mask.id = 'wr-tomorrow-mask';
    mask.className = 'wr-auth-mask';
    mask.innerHTML =
      '<div class="wr-auth-card glass-card wr-wb-tomorrow-modal" role="dialog" aria-modal="true" aria-label="明天安排">' +
        '<div class="wr-auth-head"><div><div class="wr-auth-title">📅 明天安排</div><div class="wr-auth-sub">' + wrEsc(tKey + ' · ' + wd) + ' · 按本地日期计算，只汇总已有记录</div></div><button type="button" class="wr-auth-close" id="wr-tomorrow-x" aria-label="关闭">×</button></div>' +
        '<div class="wr-wb-tmrw-body">' +
          (empty ? '<div class="wr-wb-tmrw-empty">明天暂无课表或待办安排。你可以在课表或事项里提前添加。</div>' : coursesHtml + tasksHtml) +
        '</div>' +
        '<div class="wr-report-actions" style="margin-top:10px;">' +
          '<button type="button" class="glass-btn wr-loop-small-btn" data-wr-tmrw-open="work">打开课表</button>' +
          '<button type="button" class="glass-btn wr-loop-small-btn" data-wr-tmrw-open="tasks">打开事项</button>' +
          '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-tomorrow-ok">关闭</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);
    function close() { if (mask.parentNode) mask.remove(); }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-tomorrow-x') || t.closest('#wr-tomorrow-ok')) { close(); return; }
      var openBtn = t.closest('[data-wr-tmrw-open]');
      if (openBtn) {
        var attr = openBtn.getAttribute('data-wr-tmrw-open');
        close();
        setTimeout(function () { wrTriggerOpenModalAttr(attr); }, 30);
      }
    });
  }

  /* ===================== 人生模拟规划（本地规则，方案对比 → 现有目标草案） ===================== */
  var SIM_SCENARIO_DEFS = [
    { id: 'steady', name: '稳健低负担', ratio: 0.6, efficiency: 0.9, buffer: 0.25, sessions: 2, color: '#2f8f6b' },
    { id: 'balanced', name: '均衡推荐', ratio: 0.85, efficiency: 1.0, buffer: 0.15, sessions: 3, color: '#3b82c4' },
    { id: 'sprint', name: '集中冲刺', ratio: 1.0, efficiency: 1.12, buffer: 0.05, sessions: 4, color: '#c25b3f' }
  ];
  function simBaseWorkload(type) {
    if (type === 'skill') return 30;
    if (type === 'project') return 24;
    return 36;
  }
  function simTypeLabel(type) {
    return type === 'skill' ? '技能' : (type === 'project' ? '个人项目' : '学习');
  }
  function simParseUnavailable(text) {
    var out = [];
    var map = { '一': '周一', '二': '周二', '三': '周三', '四': '周四', '五': '周五', '六': '周六', '日': '周日', '天': '周日' };
    String(text || '').replace(/周([一二三四五六日天])/g, function (_, ch) { if (out.indexOf(map[ch]) < 0) out.push(map[ch]); return ''; });
    return out;
  }
  function simTodayStart() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function simValidDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return null;
    return d;
  }
  function simRound1(n) { return Math.round(n * 10) / 10; }
  function simComputeScenario(def, inputs) {
    var availDays = 7 - inputs.unavailableDays.length;
    var hours = Number(inputs.weeklyHours);
    var pctOfAvail = inputs.weeklyHours > 0 ? Math.round((hours / inputs.weeklyHours) * 100) : 0;
    var remaining = simRound1(simBaseWorkload(inputs.type) * (1 - inputs.progress / 100));
    var effective = hours * def.efficiency * (1 - def.buffer);
    var weeks = effective > 0 ? Math.max(1, Math.ceil(remaining / effective)) : 999;
    var endDate = new Date(simTodayStart().getTime() + weeks * 7 * 86400000);
    var today = simTodayStart();
    var deadlineDiffDays = Math.floor((inputs.deadlineDate.getTime() - today.getTime()) / 86400000);
    var deadlineWeeks = Math.max(0, Math.ceil(deadlineDiffDays / 7));
    var onTime = weeks <= deadlineWeeks;
    var conflict = availDays < def.sessions;
    var overAvailable = hours > inputs.weeklyHours + 0.0001;
    var milestones = [
      '里程碑 1：完成基础梳理，并开始第一个小行动',
      '里程碑 2：完成核心练习 / 阶段成果',
      '里程碑 3：完成整体目标并复盘'
    ];
    var uncertainties = ['进度与每周投入来自你的填写，实际会因状态和难度波动', '参考工作量按「' + simTypeLabel(inputs.type) + '」类型估算，并非承诺结果'];
    if (overAvailable) uncertainties.push('每周计划 ' + hours + ' 小时超过你填写的可用时间 ' + inputs.weeklyHours + ' 小时');
    if (conflict) uncertainties.push('每周需要约 ' + def.sessions + ' 次安排，但避开不可用时段后只剩 ' + availDays + ' 天可用，可能需要调整时段或减少次数');
    return {
      def: def, weeklyHours: hours, pctOfAvail: pctOfAvail, remaining: remaining,
      effective: simRound1(effective), weeks: weeks, endDate: endDate, deadlineWeeks: deadlineWeeks,
      onTime: onTime, conflict: conflict, availDays: availDays, overAvailable: overAvailable,
      bufferWeeks: Math.max(0, deadlineWeeks - weeks),
      milestones: milestones, uncertainties: uncertainties
    };
  }
  function simFormatDate(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function simFormHtml(sim) {
    var v = sim.form;
    return '<div class="wr-sim-form">' +
      '<label class="wr-sim-label" for="wr-sim-goal">目标名称</label>' +
      '<input id="wr-sim-goal" class="wr-auth-input wr-sim-input" maxlength="120" placeholder="例如：三个月内学会数据分析基础" value="' + wrEsc(v.goal) + '">' +
      '<div class="wr-sim-row">' +
        '<label class="wr-sim-label" for="wr-sim-type">目标类型</label>' +
        '<select id="wr-sim-type" class="wr-auth-input wr-sim-input">' +
          '<option value="study"' + (v.type === 'study' ? ' selected' : '') + '>学习（课程 / 考试）</option>' +
          '<option value="skill"' + (v.type === 'skill' ? ' selected' : '') + '>技能（练习 / 熟练度）</option>' +
          '<option value="project"' + (v.type === 'project' ? ' selected' : '') + '>个人项目</option>' +
        '</select>' +
      '</div>' +
      '<div class="wr-sim-row">' +
        '<div class="wr-sim-col"><label class="wr-sim-label" for="wr-sim-deadline">目标期限</label><input id="wr-sim-deadline" class="wr-auth-input wr-sim-input" type="date" value="' + wrEsc(v.deadline) + '"></div>' +
        '<div class="wr-sim-col"><label class="wr-sim-label" for="wr-sim-hours">每周可投入时间（小时）</label><input id="wr-sim-hours" class="wr-auth-input wr-sim-input" type="number" min="0.5" max="80" step="0.5" value="' + wrEsc(v.weeklyHours) + '" placeholder="例如：6"></div>' +
        '<div class="wr-sim-col"><label class="wr-sim-label" for="wr-sim-progress">已有进度（%，可选）</label><input id="wr-sim-progress" class="wr-auth-input wr-sim-input" type="number" min="0" max="100" step="1" value="' + wrEsc(v.progress) + '" placeholder="0"></div>' +
      '</div>' +
      '<label class="wr-sim-label" for="wr-sim-unavailable">不可用时段（可选，例如：周三晚上、周日）</label>' +
      '<input id="wr-sim-unavailable" class="wr-auth-input wr-sim-input" maxlength="120" placeholder="用逗号分隔：周三、周日" value="' + wrEsc(v.unavailable) + '">' +
      '<div class="wr-sim-actions">' +
        '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-sim-generate">生成可对比方案</button>' +
        '<span class="wr-sim-hint">仅根据你填写的信息与本地公式估算，不调用模型、不读取其他记录，也不构成成功保证。</span>' +
      '</div>' +
      (sim.error ? '<div class="wr-qc-error" role="alert">' + wrEsc(sim.error) + '</div>' : '') +
    '</div>';
  }
  function simScenarioCardHtml(sc, idx, sim) {
    var d = sc.derived;
    var onTimeText = d.onTime
      ? ('预计可按期完成（剩余缓冲约 ' + d.bufferWeeks + ' 周）')
      : ('按当前节奏预计需要 ' + d.weeks + ' 周，而期限只有 ' + d.deadlineWeeks + ' 周：无法按期完成，可提高每周投入、延长期限或换成更聚焦的里程碑');
    return '<div class="wr-sim-card" data-wr-sim-card="' + wrEsc(sc.id) + '" style="--sim-color:' + wrEsc(sc.def.color) + '">' +
      '<div class="wr-sim-card-head"><span class="wr-sim-card-name">' + wrEsc(sc.def.name) + '</span>' +
        '<span class="wr-sim-badge ' + (d.onTime && !d.conflict && !d.overAvailable ? 'ok' : 'warn') + '">' + (d.onTime && !d.conflict && !d.overAvailable ? '可行' : '需注意') + '</span></div>' +
      '<div class="wr-sim-summary" data-wr-sim-summary="1">' +
        '<div>每周负荷：约 <strong>' + wrEsc(d.weeklyHours) + ' 小时</strong>（占可用时间 ' + wrEsc(d.pctOfAvail) + '%）· 每周约 ' + sc.def.sessions + ' 次安排</div>' +
        '<div>预计周期：约 <strong>' + d.weeks + ' 周</strong> · 预计结束：' + wrEsc(simFormatDate(d.endDate)) + '</div>' +
        '<div class="' + (d.onTime ? 'wr-sim-ok-text' : 'wr-sim-warn-text') + '">' + wrEsc(onTimeText) + '</div>' +
      '</div>' +
      '<label class="wr-sim-label" for="wr-sim-hours-' + sc.id + '">调整每周投入小时（会重新计算）</label>' +
      '<input id="wr-sim-hours-' + sc.id + '" class="wr-auth-input wr-sim-input" type="number" min="0.5" max="80" step="0.5" data-wr-sim-hours="' + sc.id + '" value="' + wrEsc(d.weeklyHours) + '">' +
      '<div class="wr-sim-assumptions"><strong>假设与依据</strong><ul>' +
        '<li>目标类型：' + wrEsc(simTypeLabel(sim.inputs.type)) + '（参考总投入约 ' + simBaseWorkload(sim.inputs.type) + ' 小时）</li>' +
        '<li>已有进度 ' + wrEsc(sim.inputs.progress) + '% → 剩余参考工作量约 ' + wrEsc(d.remaining) + ' 小时</li>' +
        '<li>节奏系数：效率 ' + sc.def.efficiency + ' × 预留缓冲 ' + Math.round(sc.def.buffer * 100) + '% → 每周有效推进约 ' + wrEsc(d.effective) + ' 小时</li>' +
        '<li>不可用时段：' + (sim.inputs.unavailableDays.length ? wrEsc(sim.inputs.unavailableDays.join('、')) + '（每周剩 ' + d.availDays + ' 天可用）' : '未填写') + '</li>' +
      '</ul></div>' +
      '<div class="wr-sim-ms"><div class="wr-sim-label">里程碑（可编辑）</div>' +
        sc.milestones.map(function (m, mi) {
          return '<input class="wr-auth-input wr-sim-input wr-sim-ms-input" data-wr-sim-ms="' + sc.id + '" data-ms-idx="' + mi + '" maxlength="80" value="' + wrEsc(m) + '" aria-label="' + wrEsc(sc.def.name + ' 里程碑 ' + (mi + 1)) + '">';
        }).join('') +
      '</div>' +
      '<div class="wr-sim-uncertain"><strong>不确定项</strong><ul>' + d.uncertainties.map(function (u) { return '<li>' + wrEsc(u) + '</li>'; }).join('') + '</ul></div>' +
      '<div class="wr-sim-card-actions"><button type="button" class="glass-btn accent wr-loop-small-btn" data-wr-sim-trial="' + wrEsc(sc.id) + '">试行一周（转为目标草案）</button></div>' +
    '</div>';
  }
  function simRenderModal() {
    var mask = document.getElementById('wr-sim-mask');
    if (!mask) return;
    var sim = window.__wrSimState;
    var content = mask.querySelector('#wr-sim-content');
    if (!content) return;
    content.innerHTML = simFormHtml(sim) +
      (sim.scenarios.length ? '<div class="wr-sim-scenarios">' + sim.scenarios.map(function (sc, i) { return simScenarioCardHtml(sc, i, sim); }).join('') + '</div>' : '<div class="wr-sim-empty">填写目标、期限和每周可投入时间后，会在这里生成 3 个可编辑、可对比的方案。</div>');
  }
  function openLifeSimulatorModal() {
    var old = document.getElementById('wr-sim-mask');
    if (old) old.remove();
    var today = simTodayStart();
    var defaultDeadline = simFormatDate(new Date(today.getTime() + 8 * 7 * 86400000));
    window.__wrSimState = {
      form: { goal: '', type: 'study', deadline: defaultDeadline, weeklyHours: '6', progress: '0', unavailable: '' },
      inputs: null, scenarios: [], error: ''
    };
    var mask = document.createElement('div');
    mask.id = 'wr-sim-mask';
    mask.className = 'wr-auth-mask';
    mask.innerHTML =
      '<div class="wr-auth-card glass-card wr-sim-modal" role="dialog" aria-modal="true" aria-label="人生模拟规划">' +
        '<div class="wr-auth-head"><div><div class="wr-auth-title">🧭 人生模拟规划</div><div class="wr-auth-sub">只做学习、技能和个人项目的方案对比：先看假设和负荷，再决定是否试行</div></div><button type="button" class="wr-auth-close" id="wr-sim-x" aria-label="关闭">×</button></div>' +
        '<div class="wr-sim-content" id="wr-sim-content"></div>' +
      '</div>';
    document.body.appendChild(mask);
    function close() { if (mask.parentNode) mask.remove(); try { window.__wrSimState = null; } catch (_) {} }
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    mask.querySelector('#wr-sim-x').addEventListener('click', close);
    mask.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-sim-cancel')) { close(); return; }
      if (t.closest('#wr-sim-generate')) { simGenerateFromForm(); return; }
      var trial = t.closest('[data-wr-sim-trial]');
      if (trial) {
        e.preventDefault();
        var sc = (window.__wrSimState && window.__wrSimState.scenarios || []).filter(function (x) { return x.id === trial.getAttribute('data-wr-sim-trial'); })[0];
        if (!sc) return;
        simTrialToGoalDraft(sc, close);
      }
    });
    mask.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !window.__wrSimState) return;
      var sim = window.__wrSimState;
      var msId = t.getAttribute && t.getAttribute('data-wr-sim-ms');
      if (msId) {
        var sc = sim.scenarios.filter(function (x) { return x.id === msId; })[0];
        if (sc) sc.milestones[Number(t.getAttribute('data-ms-idx')) || 0] = String(t.value || '').slice(0, 80);
      }
    });
    mask.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !window.__wrSimState) return;
      var sim = window.__wrSimState;
      var hid = t.getAttribute && t.getAttribute('data-wr-sim-hours');
      if (hid) {
        var sc = sim.scenarios.filter(function (x) { return x.id === hid; })[0];
        if (sc) {
          var hv = Number(t.value);
          if (!Number.isFinite(hv) || hv <= 0) hv = 0.5;
          if (hv > 80) hv = 80;
          sc.weeklyHours = simRound1(hv);
          sc.derived = simComputeScenario(sc.def, Object.assign({}, sim.inputs, { weeklyHours: sc.weeklyHours }));
          simRenderModal();
        }
      }
    });
    simRenderModal();
  }
  function simReadForm() {
    function val(id) { var el = document.getElementById(id); return el ? String(el.value == null ? '' : el.value) : ''; }
    var f = {
      goal: val('wr-sim-goal').trim().slice(0, 120),
      type: val('wr-sim-type') || 'study',
      deadline: val('wr-sim-deadline').slice(0, 10),
      weeklyHours: val('wr-sim-hours').trim(),
      progress: val('wr-sim-progress').trim(),
      unavailable: val('wr-sim-unavailable').trim().slice(0, 120)
    };
    return f;
  }
  function simGenerateFromForm() {
    var sim = window.__wrSimState;
    if (!sim) return;
    var f = simReadForm();
    sim.form = f;
    sim.error = '';
    if (!f.goal) { sim.error = '请先填写目标名称'; simRenderModal(); return; }
    if (['study', 'skill', 'project'].indexOf(f.type) < 0) f.type = 'study';
    var dl = simValidDate(f.deadline);
    if (!f.deadline) { sim.error = '请填写目标期限（缺少日期时无法估算方案）'; simRenderModal(); return; }
    if (!dl) { sim.error = '目标期限格式不正确，请重新选择日期'; simRenderModal(); return; }
    if (dl.getTime() < simTodayStart().getTime()) { sim.error = '目标期限需要是今天或未来的日期'; simRenderModal(); return; }
    var hours = Number(f.weeklyHours);
    if (!f.weeklyHours || !Number.isFinite(hours) || hours <= 0) { sim.error = '请填写每周可投入时间（大于 0 小时）'; simRenderModal(); return; }
    if (hours > 80) { sim.error = '每周可投入时间请控制在 80 小时以内'; simRenderModal(); return; }
    var progress = f.progress === '' ? 0 : Number(f.progress);
    if (!Number.isFinite(progress)) progress = 0;
    progress = Math.max(0, Math.min(100, Math.round(progress)));
    var unavailableDays = simParseUnavailable(f.unavailable);
    sim.inputs = { goal: f.goal, type: f.type, deadlineDate: dl, deadline: f.deadline, weeklyHours: simRound1(hours), progress: progress, unavailableDays: unavailableDays };
    sim.scenarios = SIM_SCENARIO_DEFS.map(function (def) {
      var sh = Math.max(0.5, simRound1(simRound1(hours) * def.ratio));
      if (sh > simRound1(hours)) sh = simRound1(hours);
      var sc = { id: def.id, def: def, weeklyHours: sh, milestones: null };
      sc.derived = simComputeScenario(def, Object.assign({}, sim.inputs, { weeklyHours: sh }));
      sc.milestones = sc.derived.milestones.slice();
      return sc;
    });
    simRenderModal();
  }
  function simTrialToGoalDraft(sc, closeSim) {
    var sim = window.__wrSimState;
    if (!sim || !sim.inputs) return;
    var d = sc.derived;
    var inp = sim.inputs;
    var nowIso = new Date().toISOString();
    var ms = sc.milestones.map(function (m, i) { return String(m || '').trim() || ('里程碑 ' + (i + 1)); });
    var phases = ms.map(function (m, i) {
      var startWeek = Math.max(1, Math.round((d.weeks * i / 3) + 1));
      var endWeek = Math.max(startWeek, Math.round(d.weeks * (i + 1) / 3));
      return {
        phase_id: 'p_' + Date.now().toString(36) + '_' + i + '_' + Math.random().toString(36).slice(2, 5),
        title: '阶段 ' + (i + 1) + ' · ' + m.slice(0, 30),
        milestone: m,
        reason: '来自「' + sc.def.name + '」模拟方案：预计第 ' + startWeek + '–' + endWeek + ' 周',
        effort: '每周约 ' + d.weeklyHours + ' 小时 · 预计 ' + d.weeks + ' 周',
        steps: [{
          step_id: 's_' + Date.now().toString(36) + '_' + i + '_' + Math.random().toString(36).slice(2, 5),
          title: (i === 0 ? '开始第一步：' : '推进：') + m.slice(0, 40),
          reason: i === 0 ? '先试行一周，确认节奏是否合适' : '按模拟方案的节奏推进',
          effort: i === 0 ? '本周内 · 约 ' + d.weeklyHours + ' 小时' : '约 ' + d.weeklyHours + ' 小时 / 周',
          done: false, doneAt: null
        }]
      };
    });
    var draft = {
      title: inp.goal,
      targetDate: inp.deadline,
      weeklyFrequency: '每周约 ' + d.weeklyHours + ' 小时（试行：' + sc.def.name + '）',
      currentStatus: '已投入进度 ' + inp.progress + '%' + (inp.unavailableDays.length ? '；避开 ' + inp.unavailableDays.join('、') : ''),
      summary: '人生模拟规划「' + sc.def.name + '」：预计 ' + d.weeks + ' 周完成，每周约 ' + d.weeklyHours + ' 小时（' + (d.onTime ? '预计可按期' : '按当前投入无法按期') + '）。这只是草案，确认后才会保存到目标计划。',
      first_action: {
        action_id: 'a_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        title: ms[0], reason: '试行一周：先完成第一个里程碑的最小行动，再根据实际状态调整',
        effort: '本周内 · 约 ' + d.weeklyHours + ' 小时', done: false, doneAt: null
      },
      phases: phases,
      uncertainties: d.uncertainties.slice()
    };
    try { closeSim && closeSim(); } catch (_) {}
    try {
      openGoalsModal();
      goalState.draft = draft;
      goalState.form = { goal: draft.title, targetDate: draft.targetDate, weeklyFrequency: draft.weeklyFrequency, currentStatus: draft.currentStatus };
      goalState.draftMode = 'new';
      goalState.editingPlanId = '';
      goalState.convertSteps = false;
      goalState.error = '';
      goalState.notice = '来自「人生模拟规划」的目标草案：确认前不会保存；可修改后点击「确认保存计划」。';
      goalState.duplicateHint = goalCheckDuplicate(draft.title, '');
      goalState.modalView = 'draft';
      renderGoalsModalV2();
      wrToast('已转换为目标草案，请检查并确认保存');
    } catch (_) { wrToast('转换失败，请重试'); }
  }

  /* ======================================================================
     独立专注空间（时间戳计时；刷新/后台恢复；用户确认后保存记录）
     复用 wrAudio Web Audio 轻雨声，尊重声音/震动/动效/小黑/简洁/低功耗设置
     ====================================================================== */
  var FOCUS_ACTIVE_KEY = 'wisdom_focus_active_v1';
  var focusUi = { open: false, tick: null, result: null, saved: null, rainOn: false, notice: '', error: '', entryTick: null, pendingTask: null, blockedTask: null, saving: false };

  function focusReadActive() {
    try {
      var raw = localStorage.getItem(FOCUS_ACTIVE_KEY);
      if (!raw) return null;
      var a = JSON.parse(raw);
      if (!a || typeof a !== 'object' || !a.id || !Number.isFinite(Number(a.plannedMs))) return null;
      var plannedMs = Math.max(60000, Number(a.plannedMs));
      return {
        id: String(a.id),
        plannedMinutes: Math.max(1, Math.round(plannedMs / 60000)),
        plannedMs: plannedMs,
        accumulatedMs: Math.max(0, Number(a.accumulatedMs) || 0),
        running: a.running === true,
        segmentStartedAt: a.running && Number.isFinite(Number(a.segmentStartedAt)) ? Number(a.segmentStartedAt) : null,
        startAt: typeof a.startAt === 'string' && a.startAt ? a.startAt : new Date().toISOString(),
        date: typeof a.date === 'string' && a.date ? a.date : occDateKey(new Date()),
        goalId: typeof a.goalId === 'string' ? a.goalId : '',
        goalTitle: typeof a.goalTitle === 'string' ? a.goalTitle : '',
        label: typeof a.label === 'string' ? a.label.slice(0, 60) : '',
        // task-017：可选关联待办（开始/暂停/恢复/刷新/提前结束/保存结果全程保留）
        taskId: typeof a.taskId === 'string' ? a.taskId.slice(0, 80) : '',
        taskTitle: typeof a.taskTitle === 'string' ? a.taskTitle.slice(0, 80) : '',
        taskOwner: typeof a.taskOwner === 'string' ? a.taskOwner.slice(0, 120) : '',
        timeUp: a.timeUp === true
      };
    } catch (_) { return null; }
  }
  function focusTaskAccessible(taskId, taskOwner) {
    if (!taskId) return false;
    if ((taskOwner || '__local__') !== qcOwnerKey()) return false;
    return !!scheduleFindTask(taskId);
  }
  function focusTaskStateText(taskId, taskOwner) {
    if (!taskId) return '';
    if ((taskOwner || '__local__') !== qcOwnerKey()) return '来源待办不可访问';
    return scheduleFindTask(taskId) ? '待办可打开' : '原待办已删除';
  }
  function openTaskFocus(taskId, trigger) {
    var tk = scheduleFindTask(taskId);
    if (!tk) { wrToast('待办不存在或已删除'); return; }
    openFocusModal({ task: { id: String(tk.id), title: String(tk.title || '') } });
  }
  function focusWriteActive(a) {
    try {
      if (a) localStorage.setItem(FOCUS_ACTIVE_KEY, JSON.stringify(a));
      else localStorage.removeItem(FOCUS_ACTIVE_KEY);
    } catch (_) {}
    try { if (typeof window.__wrRefreshHomeContinue === 'function') window.__wrRefreshHomeContinue(true); } catch (_) {}
  }
  function focusElapsedMs(a, nowMs) {
    if (!a) return 0;
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    var extra = (a.running && a.segmentStartedAt) ? Math.max(0, now - a.segmentStartedAt) : 0;
    return Math.min(a.plannedMs, Math.max(0, a.accumulatedMs + extra));
  }
  function focusRemainingMs(a, nowMs) {
    if (!a) return 0;
    return Math.max(0, a.plannedMs - focusElapsedMs(a, nowMs));
  }
  function focusFmtMs(ms) {
    var total = Math.max(0, Math.ceil(Number(ms) / 1000));
    var mm = Math.floor(total / 60), ss = total % 60;
    return (mm < 10 ? '0' + mm : '' + mm) + ':' + (ss < 10 ? '0' + ss : '' + ss);
  }
  function focusFreezeIfTimeUp(a, nowMs) {
    if (!a) return null;
    var elapsed = focusElapsedMs(a, nowMs);
    if (elapsed >= a.plannedMs) {
      a.accumulatedMs = a.plannedMs;
      a.running = false;
      a.segmentStartedAt = null;
      a.timeUp = true;
      focusWriteActive(a);
    }
    return a;
  }
  function focusMotionAllowed() {
    try {
      if (document.body.classList.contains('wr-reduce-motion') || document.body.classList.contains('wr-low-power')) return false;
      var fx = fxReadPrefs();
      if (fx.motion === false || fx.lowPower === true) return false;
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
      return true;
    } catch (_) { return false; }
  }
  function focusXiaoheiVisible() {
    try {
      if (document.body.classList.contains('wr-wb-concise') || document.body.classList.contains('wr-pet-hidden')) return false;
      if (localStorage.getItem('wisdom_pet_hidden_v1') === '1') return false;
      try { var p = JSON.parse(localStorage.getItem('wisdom_workbench_v1') || '{}'); var idents = Object.keys((p && p.profiles) || {}); for (var i = 0; i < idents.length; i++) { if (p.profiles[idents[i]] && p.profiles[idents[i]].settings && p.profiles[idents[i]].settings.concise === true) return false; } } catch (_) {}
      return true;
    } catch (_) { return true; }
  }
  function focusGoalOptionsHtml() {
    var plans = typeof goalPlansRead === 'function' ? goalPlansRead() : [];
    var opts = '<option value="">不关联目标</option>';
    plans.forEach(function (p) {
      if (!p || !p.id) return;
      opts += '<option value="' + wrEsc(p.id) + '">' + wrEsc(String(p.title || '目标').slice(0, 40)) + '</option>';
    });
    return opts;
  }
  function focusTodaySummary() {
    var list = focusRecordsRead();
    var today = occDateKey(new Date());
    var seen = {};
    var todays = list.filter(function (r) {
      if (!r || r.date !== today) return false;
      if (r.id) { if (seen[r.id]) return false; seen[r.id] = true; }
      return true;
    });
    var mins = todays.reduce(function (a, b) { return a + (Number(b.actualMinutes) || 0); }, 0);
    return { count: todays.length, minutes: Math.round(mins * 10) / 10 };
  }
  function focusStopRain() {
    try { wrAudio.ambientRain(false); } catch (_) {}
    focusUi.rainOn = false;
  }
  function focusTickUi() {
    if (!focusUi.open) return;
    var mask = document.getElementById('wr-focus-mask');
    if (!mask) return;
    var a = focusReadActive();
    if (a && !focusUi.result && !focusUi.saved) {
      var now = Date.now();
      if (a.running && focusElapsedMs(a, now) >= a.plannedMs) {
        focusFreezeIfTimeUp(a, now);
        focusUi.result = { completed: true, actualMs: a.plannedMs, plannedMs: a.plannedMs };
        focusUi.rainOn = false;
        try { wrAudio.ambientRain(false); } catch (_) {}
        try { wrAudio.success(); } catch (_) {}
        try { if (fxVibrationAllowed()) { if (navigator.vibrate) navigator.vibrate([180, 80, 180]); } } catch (_) {}
        renderFocusModal();
        try { xhSyncPetScene(); } catch (_) {}
        return;
      }
      var rem = focusRemainingMs(a, now);
      var clock = mask.querySelector('#wr-focus-clock');
      if (clock) clock.textContent = focusFmtMs(rem);
      var bar = mask.querySelector('#wr-focus-progress-bar');
      if (bar) bar.style.width = Math.round((focusElapsedMs(a, now) / a.plannedMs) * 100) + '%';
      var status = mask.querySelector('#wr-focus-status-text');
      if (status) status.textContent = a.running ? ('专注中 · ' + (a.label ? '「' + a.label + '」' : '保持专注')) : '已暂停 · 可继续或提前结束';
    }
    // 声明确认：若右上角声音被关闭，同时停止雨声
    if (focusUi.rainOn) {
      try {
        if (typeof wrAudio.soundEnabled === 'function' && !wrAudio.soundEnabled()) {
          wrAudio.ambientRain(false); focusUi.rainOn = false;
          var rb = mask.querySelector('#wr-focus-rain-btn');
          if (rb) rb.textContent = '🌧 轻雨声：关（声音已关闭）';
        }
      } catch (_) {}
    }
  }
  function focusModalHtml() {
    var a = focusReadActive();
    var todaySum = focusTodaySummary();
    if (focusUi.saved) {
      var rec = focusUi.saved;
      var xh = focusXiaoheiVisible();
      var anim = focusMotionAllowed();
      return '<div class="wr-auth-head"><div><div class="wr-auth-title">🎧 专注空间</div><div class="wr-auth-sub">专注记录已保存（仅本机并按账号同步）</div></div><button type="button" class="wr-auth-close" id="wr-focus-x" aria-label="关闭">×</button></div>' +
        '<div class="wr-focus-success" role="status">' +
          '<div class="wr-focus-success-title">' + (rec.completed ? '完成了一次专注' : '已提前结束本次专注') + '</div>' +
          '<div class="wr-focus-success-sub">计划 ' + rec.plannedMinutes + ' 分钟 · 实际 ' + rec.actualMinutes + ' 分钟（' + (rec.completed ? '已完成' : '提前结束') + '）' + (rec.label ? ' · ' + wrEsc(rec.label) : '') + '</div>' +
          (rec.taskId ? '<div class="wr-focus-task-link">关联待办：' + wrEsc(rec.taskTitle || (focusTaskAccessible(rec.taskId, rec.taskOwner) ? String(scheduleFindTask(rec.taskId).title || '') : '原待办')) + ' · ' + wrEsc(focusTaskStateText(rec.taskId, rec.taskOwner)) + '</div>' : '') +
          (xh ? '<div class="wr-focus-pet' + (anim ? ' wr-focus-pet-anim' : '') + '" role="status"><span aria-hidden="true">🐾</span> 小黑：' + (rec.completed ? '完成了一次专注，真棒！' : '提前收尾也没关系，下次继续。') + '</div>' : '') +
          '<div class="wr-focus-actions">' +
            '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-focus-view-record" data-focus-record-id="' + wrEsc(rec.id) + '">查看本次专注</button>' +
            (rec.taskId && focusTaskAccessible(rec.taskId, rec.taskOwner) ? '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-focus-back-task" data-focus-task-id="' + wrEsc(rec.taskId) + '">返回待办</button>' : '') +
            '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-focus-close-done">关闭</button>' +
          '</div>' +
        '</div>';
    }
    if (focusUi.result && a) {
      var res = focusUi.result;
      var mins = Math.max(0.1, Math.round((res.actualMs / 60000) * 10) / 10);
      return '<div class="wr-auth-head"><div><div class="wr-auth-title">🎧 专注空间 · ' + (res.completed ? '计时完成' : '提前结束') + '</div><div class="wr-auth-sub">是否保存本次专注记录由你决定；不保存不会写入任何统计</div></div><button type="button" class="wr-auth-close" id="wr-focus-x" aria-label="关闭">×</button></div>' +
        '<div class="wr-focus-result" role="status">' +
          '<div class="wr-focus-result-clock">' + focusFmtMs(res.actualMs) + '</div>' +
          '<div class="wr-focus-result-meta">计划 ' + a.plannedMinutes + ' 分钟 · 实际约 ' + mins + ' 分钟 · ' + (res.completed ? '已完成' : '提前结束') + (a.label ? ' · ' + wrEsc(a.label) : '') + (a.taskId ? ' · 关联待办：' + wrEsc(a.taskTitle || '') : '') + '</div>' +
          (focusUi.blockedTask ? '<div class="wr-focus-task-notice" role="status">当前正在执行' + (a.taskId ? ('待办「' + wrEsc(a.taskTitle || a.label || '未命名待办') + '」') : ('「' + wrEsc(a.label || '未命名专注') + '」')) + '。请先保存或结束本次专注，再为「' + wrEsc(focusUi.blockedTask.title) + '」开始新的专注。</div>' : '') +
          (res.completed ? '<div class="wr-qc-notice">计时已到，但没有自动计入完成次数或成长值；需要你确认保存。</div>' : '') +
          '<label class="wr-focus-save-toggle"><input type="checkbox" id="wr-focus-save-record" checked> 保存到专注记录（可在晚间回顾和周报中统计）</label>' +
          '<div class="wr-focus-actions">' +
            '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-focus-result-save">保存并结束</button>' +
            '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-focus-result-skip">不保存，直接结束</button>' +
          '</div>' +
        '</div>';
    }
    if (a) {
      var now = Date.now();
      var rem = focusRemainingMs(a, now);
      var pct = Math.round((focusElapsedMs(a, now) / a.plannedMs) * 100);
      var rainLabel = focusUi.rainOn ? '🌧 轻雨声：开' : (wrAudio.soundEnabled() ? '🌧 轻雨声：关' : '🌧 轻雨声：关（声音已关闭）');
      return '<div class="wr-auth-head"><div><div class="wr-auth-title">🎧 专注空间</div><div class="wr-auth-sub">基于时间戳计时，切到后台或刷新也会按真实时间恢复；不会自动保存记录</div></div><button type="button" class="wr-auth-close" id="wr-focus-x" aria-label="关闭">×</button></div>' +
        '<div class="wr-focus-active">' +
          '<div class="wr-focus-clock" id="wr-focus-clock" aria-live="off">' + focusFmtMs(rem) + '</div>' +
          '<div class="wr-focus-progress"><span id="wr-focus-progress-bar" style="width:' + pct + '%"></span></div>' +
          '<div class="wr-focus-status" id="wr-focus-status-text">' + (a.running ? ('专注中 · ' + (a.label ? '「' + wrEsc(a.label) + '」' : '保持专注')) : '已暂停 · 可继续或提前结束') + '</div>' +
          (focusUi.blockedTask ? '<div class="wr-focus-task-notice" role="status">当前正在执行' + (a.taskId ? ('待办「' + wrEsc(a.taskTitle || a.label || '未命名待办') + '」') : ('「' + wrEsc(a.label || '未命名专注') + '」')) + '，原会话的时间与来源保持不变。请先结束或放弃当前专注，再为「' + wrEsc(focusUi.blockedTask.title) + '」开始新的专注。</div>' : '') +
          '<div class="wr-focus-meta">计划 ' + a.plannedMinutes + ' 分钟' + (a.goalTitle ? ' · 关联目标：' + wrEsc(a.goalTitle) : '') + (a.taskId ? ' · 关联待办：' + wrEsc(a.taskTitle || '') : '') + ' · 开始于 ' + wrEsc(new Date(a.startAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })) + '</div>' +
          '<div class="wr-focus-actions">' +
            (a.running
              ? '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-focus-pause">⏸ 暂停</button>'
              : '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-focus-resume">▶ 继续</button>') +
            '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-focus-rain-btn">' + rainLabel + '</button>' +
            '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-focus-end-early">提前结束</button>' +
            '<button type="button" class="glass-btn wr-loop-small-btn wr-loop-danger-btn" id="wr-focus-abandon">放弃</button>' +
          '</div>' +
          '<div class="wr-focus-hint">可以关闭此窗口，计时会继续在后台按时间戳进行；再次从「专注空间」进入可继续或结束。轻雨声不会自动播放。</div>' +
        '</div>';
    }
    var durations = [15, 25, 45, 60];
    var focusDefaultMin = 25;
    try { var mfm = Number(window.__wrModeFocusMinutes && window.__wrModeFocusMinutes()); if (Number.isFinite(mfm) && mfm >= 1 && mfm <= 180) focusDefaultMin = Math.round(mfm); } catch (_) {}
    return '<div class="wr-auth-head"><div><div class="wr-auth-title">🎧 专注空间</div><div class="wr-auth-sub">学习、工作或短暂休息的低干扰环境；时长、暂停、结束都由你掌控</div></div><button type="button" class="wr-auth-close" id="wr-focus-x" aria-label="关闭">×</button></div>' +
      '<div class="wr-focus-setup">' +
        '<div class="wr-focus-section-title">选择专注时长</div>' +
        '<div class="wr-focus-durations" role="group" aria-label="专注时长">' +
          durations.map(function (m) { return '<button type="button" class="glass-btn wr-focus-dur' + (m === focusDefaultMin ? ' active' : '') + '" data-wr-focus-dur="' + m + '" aria-pressed="' + (m === focusDefaultMin ? 'true' : 'false') + '">' + m + ' 分钟</button>'; }).join('') +
          '<label class="wr-focus-custom">自定义 <input type="number" id="wr-focus-custom-min" min="1" max="180" step="1" value="' + focusDefaultMin + '" aria-label="自定义专注分钟数"> 分钟</label>' +
        '</div>' +
        '<label class="wr-goal-meta-label">关联目标（可选）<select id="wr-focus-goal" class="wr-auth-input wr-tl-input">' + focusGoalOptionsHtml() + '</select></label>' +
        (focusUi.pendingTask ? '<div class="wr-focus-task-ctx" id="wr-focus-pending-task" data-focus-task-id="' + wrEsc(focusUi.pendingTask.id) + '">为待办专注：<b>' + wrEsc(focusUi.pendingTask.title) + '</b><div class="wr-focus-task-due">已预填到下方「本次专注内容」，可修改时长与内容；保存的记录会关联这条待办。</div></div>' : '') +
        '<label class="wr-goal-meta-label">本次专注内容（可选）<input id="wr-focus-label" class="wr-auth-input wr-tl-input" maxlength="60" placeholder="例如：复习第三章 / 写周报" value="' + wrEsc(focusUi.pendingTask ? String(focusUi.pendingTask.title || '').slice(0, 60) : '') + '"></label>' +
        '<div class="wr-focus-setup-note">轻雨声默认关闭，不会自动播放；声音、震动、动效分别遵守已有开关。</div>' +
        (focusUi.error ? '<div class="wr-qc-error" role="alert">' + wrEsc(focusUi.error) + '</div>' : '') +
        '<div class="wr-focus-actions">' +
          '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-focus-start">开始专注</button>' +
          '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-focus-close-idle">关闭</button>' +
        '</div>' +
        '<div class="wr-focus-today">' + (todaySum.count ? ('今天已保存专注 ' + todaySum.minutes + ' 分钟（' + todaySum.count + ' 次）。') : '今天还没有保存的专注记录。') + '</div>' +
      '</div>';
  }
  function focusPauseActiveSilently() {
    var a = focusReadActive();
    if (!a || !a.running) return;
    a.accumulatedMs = focusElapsedMs(a, Date.now());
    a.running = false; a.segmentStartedAt = null;
    focusWriteActive(a);
  }
  function renderFocusModal() {
    var mask = document.getElementById('wr-focus-mask');
    if (!mask) return;
    var content = mask.querySelector('#wr-focus-content');
    if (!content) return;
    content.innerHTML = focusModalHtml();
    // 与旧版心流护幕协调：护幕有未结束的专注时给出明确返回入口，不静默丢弃
    try {
      var zb = window.__wrZenBridge;
      if (zb && zb.isActive && zb.isActive()) {
        var note = document.createElement('div');
        note.className = 'wr-focus-zen-note';
        note.setAttribute('role', 'status');
        note.innerHTML = '<span>🎧 心流护幕有未结束的专注（' + wrEsc(zb.label ? zb.label() : '') + '），已暂停护幕计时，避免两份计时同时进行。</span>' +
          '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-focus-return-zen">↩ 返回心流护幕</button>';
        content.insertBefore(note, content.firstChild);
      }
    } catch (_) {}
  }
  function focusStopTick() {
    if (focusUi.tick) { clearInterval(focusUi.tick); focusUi.tick = null; }
  }
  function focusStartTick() {
    focusStopTick();
    focusUi.tick = setInterval(function () { try { focusTickUi(); } catch (_) {} }, 500);
  }
  function closeFocusModal() {
    var mask = document.getElementById('wr-focus-mask');
    if (mask) mask.remove();
    focusUi.open = false;
    focusUi.result = null;
    focusUi.saved = null;
    focusUi.notice = '';
    focusUi.pendingTask = null;
    focusUi.blockedTask = null;
    focusUi.saving = false;
    focusStopTick();
    focusStopRain();
    focusEntryRender(true);
    // 先通知首页刷新重点卡，再把焦点还给入口，避免重绘把刚聚焦的按钮替换掉
    wrNotifyAppRefresh();
    // 关闭/退出后把焦点还给专注空间的入口（旧版入口卡已不在首页时，回落到首页「今天先做」的按钮）
    try {
      var back = document.getElementById('wr-focus-entry-btn') || document.getElementById('wr-today-focus-btn');
      if (back && back.isConnected) back.focus({ preventScroll: true });
    } catch (_) {}
  }
  function openFocusModal(opts) {
    opts = opts || {};
    var old = document.getElementById('wr-focus-mask');
    if (old) old.remove();
    // 重新进入时检查进行中的专注：若时间已到，冻结为待用户确认状态，不自动保存/增加次数
    var a = focusReadActive();
    if (a) focusFreezeIfTimeUp(a, Date.now());
    a = focusReadActive();
    focusUi.open = true;
    focusUi.saved = null;
    focusUi.error = '';
    focusUi.saving = false;
    focusUi.pendingTask = null;
    focusUi.blockedTask = null;
    if (opts.task && opts.task.id) {
      if (!a) {
        focusUi.pendingTask = { id: String(opts.task.id), title: String(opts.task.title || '').slice(0, 80) };
      } else if (a.taskId && String(a.taskId) === String(opts.task.id)) {
        focusUi.pendingTask = null; // 同一待办：打开原会话，保留来源与时间
      } else {
        focusUi.pendingTask = null;
        focusUi.blockedTask = { id: String(opts.task.id), title: String(opts.task.title || '').slice(0, 80) };
      }
    }
    if (a && a.timeUp) {
      focusUi.result = { completed: true, actualMs: a.plannedMs, plannedMs: a.plannedMs };
    } else if (a) {
      focusUi.result = null;
    } else {
      focusUi.result = null;
    }
    // 进入专注空间时，若旧版心流护幕仍在计时，先暂停护幕（Banner 中明确告知并可返回）
    try { var zbOpen = window.__wrZenBridge; if (zbOpen && zbOpen.isRunning && zbOpen.isRunning()) zbOpen.pause(); } catch (_) {}
    focusUi.rainOn = false;
    try { wrAudio.ambientRain(false); } catch (_) {}
    var mask = document.createElement('div');
    mask.id = 'wr-focus-mask';
    mask.className = 'wr-auth-mask';
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-focus-modal" role="dialog" aria-modal="true" aria-label="专注空间"><div class="wr-focus-content" id="wr-focus-content"></div></div>';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closeFocusModal(); });
    mask.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-focus-x') || t.closest('#wr-focus-close-idle') || t.closest('#wr-focus-close-done')) { e.preventDefault(); closeFocusModal(); return; }
      if (t.closest('#wr-focus-return-zen')) {
        e.preventDefault();
        focusPauseActiveSilently();
        var zbReturn = window.__wrZenBridge;
        closeFocusModal();
        if (zbReturn && zbReturn.returnToCurtain) { try { zbReturn.returnToCurtain(); } catch (_) {} }
        return;
      }
      var durBtn = t.closest('[data-wr-focus-dur]');
      if (durBtn) {
        e.preventDefault();
        var val = String(durBtn.getAttribute('data-wr-focus-dur') || '25');
        var ci = mask.querySelector('#wr-focus-custom-min'); if (ci) ci.value = val;
        mask.querySelectorAll('[data-wr-focus-dur]').forEach(function (b) { var on = b === durBtn; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
        return;
      }
      if (t.closest('#wr-focus-start')) {
        e.preventDefault();
        var minEl = mask.querySelector('#wr-focus-custom-min');
        var minutes = Number(minEl && minEl.value);
        if (!Number.isFinite(minutes) || minutes < 1 || minutes > 180) { focusUi.error = '专注时长请填写 1~180 分钟'; renderFocusModal(); return; }
        minutes = Math.round(minutes);
        var gSel = mask.querySelector('#wr-focus-goal');
        var gId = gSel ? String(gSel.value || '') : '';
        var gTitle = '';
        if (gId && gSel) { var opt = gSel.options[gSel.selectedIndex]; gTitle = opt ? String(opt.textContent || '').slice(0, 40) : ''; }
        var lblEl = mask.querySelector('#wr-focus-label');
        var now = Date.now();
        var plannedMs = minutes * 60000;
        var pendingTk = focusUi.pendingTask;
        var labelVal = lblEl ? String(lblEl.value || '').trim().slice(0, 60) : '';
        if (!labelVal && pendingTk) labelVal = String(pendingTk.title || '').slice(0, 60);
        var active = {
          id: 'fs_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 6),
          plannedMinutes: minutes, plannedMs: plannedMs, accumulatedMs: 0,
          running: true, segmentStartedAt: now,
          startAt: new Date(now).toISOString(), date: occDateKey(new Date(now)),
          goalId: gId, goalTitle: gTitle, label: labelVal,
          // task-017：从待办发起时保存可选来源（暂停/恢复/刷新/提前结束/结果保存均保留）
          taskId: pendingTk ? String(pendingTk.id) : '',
          taskTitle: pendingTk ? String(pendingTk.title || '').slice(0, 80) : '',
          taskOwner: pendingTk ? qcOwnerKey() : '',
          timeUp: false
        };
        focusUi.pendingTask = null;
        focusUi.blockedTask = null;
        focusWriteActive(active);
        try { var zbStart = window.__wrZenBridge; if (zbStart && zbStart.isRunning && zbStart.isRunning()) zbStart.pause(); } catch (_) {}
        focusUi.result = null; focusUi.saved = null; focusUi.error = ''; focusUi.rainOn = false;
        renderFocusModal();
        focusStartTick();
        focusEntryRender(true);
        try { xhSyncPetScene(); } catch (_) {}
        wrToast('已开始专注 ' + minutes + ' 分钟（不会自动播放声音）');
        return;
      }
      if (t.closest('#wr-focus-pause')) {
        e.preventDefault();
        var pa = focusReadActive(); if (!pa) return;
        var nowP = Date.now();
        pa.accumulatedMs = focusElapsedMs(pa, nowP);
        pa.running = false; pa.segmentStartedAt = null;
        focusWriteActive(pa);
        renderFocusModal();
        focusEntryRender(true);
        try { xhSyncPetScene(); } catch (_) {}
        wrToast('专注已暂停');
        return;
      }
      if (t.closest('#wr-focus-resume')) {
        e.preventDefault();
        var ra = focusReadActive(); if (!ra) return;
        if (ra.timeUp || focusElapsedMs(ra, Date.now()) >= ra.plannedMs) {
          focusFreezeIfTimeUp(ra, Date.now());
          focusUi.result = { completed: true, actualMs: ra.plannedMs, plannedMs: ra.plannedMs };
          renderFocusModal();
          return;
        }
        ra.running = true; ra.segmentStartedAt = Date.now();
        focusWriteActive(ra);
        try { var zbRes = window.__wrZenBridge; if (zbRes && zbRes.isRunning && zbRes.isRunning()) zbRes.pause(); } catch (_) {}
        renderFocusModal();
        focusStartTick();
        focusEntryRender(true);
        try { xhSyncPetScene(); } catch (_) {}
        wrToast('继续专注');
        return;
      }
      if (t.closest('#wr-focus-rain-btn')) {
        e.preventDefault();
        var a2 = focusReadActive();
        if (!focusUi.rainOn) {
          var ok = false;
          try { ok = wrAudio.ambientRain(true); } catch (_) {}
          if (!ok) {
            wrToast('声音已在右上角关闭，或当前浏览器不支持音频；未播放雨声');
            renderFocusModal();
            return;
          }
          focusUi.rainOn = true;
          wrToast('已开启轻雨声（可随时关闭）');
        } else {
          focusStopRain();
          wrToast('已关闭轻雨声');
        }
        renderFocusModal();
        void a2;
        return;
      }
      if (t.closest('#wr-focus-end-early')) {
        e.preventDefault();
        var ea = focusReadActive(); if (!ea) return;
        var actMs = focusElapsedMs(ea, Date.now());
        ea.accumulatedMs = actMs; ea.running = false; ea.segmentStartedAt = null;
        focusWriteActive(ea);
        focusUi.result = { completed: false, actualMs: actMs, plannedMs: ea.plannedMs };
        focusStopRain();
        renderFocusModal();
        try { xhSyncPetScene(); } catch (_) {}
        return;
      }
      if (t.closest('#wr-focus-abandon')) {
        e.preventDefault();
        if (!window.confirm('确定放弃本次专注吗？\n\n不会保存记录，也不会增加完成次数或成长值。')) return;
        focusWriteActive(null);
        focusStopRain();
        focusUi.result = null; focusUi.saved = null;
        closeFocusModal();
        try { xhSyncPetScene(); } catch (_) {}
        wrToast('已放弃本次专注（未保存记录）');
        return;
      }
      if (t.closest('#wr-focus-view-record')) {
        e.preventDefault();
        var btnV = t.closest('#wr-focus-view-record');
        var recIdV = btnV.getAttribute('data-focus-record-id') || (focusUi.saved && focusUi.saved.id) || '';
        closeFocusModal();
        // 若专注是从待办弹层进入的，切到回顾前先关闭该弹层，避免遮挡
        try {
          var mb = document.getElementById('modal-backdrop');
          var mc = document.getElementById('modal-close-btn');
          if (mb && !mb.classList.contains('hidden') && mc) mc.click();
        } catch (_) {}
        if (recIdV) {
          // 从工作台打开待办弹层时，工作台会在弹层关闭后自动恢复原 tab；稍后切到回顾并定位
          setTimeout(function () {
            var dockR = document.querySelector('.dock-item[data-tab="review"]');
            if (dockR) dockR.click();
            setTimeout(function () {
              if (!document.querySelector('.dock-item[data-tab="review"].active')) {
                var dockR2 = document.querySelector('.dock-item[data-tab="review"]');
                if (dockR2) dockR2.click();
              }
              setTimeout(function () {
                try { if (window.__wrReviewBridge && typeof window.__wrReviewBridge.locateRecord === 'function') window.__wrReviewBridge.locateRecord('focus', recIdV, dockR); } catch (_) {}
              }, 160);
            }, 260);
          }, 420);
        }
        return;
      }
      if (t.closest('#wr-focus-back-task')) {
        e.preventDefault();
        var btnT = t.closest('#wr-focus-back-task');
        var tidBack = btnT.getAttribute('data-focus-task-id') || '';
        closeFocusModal();
        if (tidBack) setTimeout(function () { try { if (window.__wrTasksApi && typeof window.__wrTasksApi.openTask === 'function') window.__wrTasksApi.openTask(tidBack); } catch (_) {} }, 80);
        return;
      }
      if (t.closest('#wr-focus-result-save')) {
        e.preventDefault();
        if (focusUi.saving) return;
        var sa = focusReadActive();
        if (!sa || !focusUi.result) return;
        focusUi.saving = true;
        var saveEl = mask.querySelector('#wr-focus-save-record');
        var wantSave = !saveEl || !!saveEl.checked;
        var nowIso = new Date().toISOString();
        var actualMs = Math.max(0, Math.min(sa.plannedMs, Number(focusUi.result.actualMs) || 0));
        var actualMinutes = Math.max(0.1, Math.round((actualMs / 60000) * 10) / 10);
        // 按会话标识防重：同一会话只写入一次，重复保存返回原记录
        var recId = 'fr_' + String(sa.id || '').replace(/[^a-z0-9_]/gi, '');
        var rec = {
          id: recId,
          sessionId: sa.id || '',
          date: sa.date || occDateKey(new Date(sa.startAt)),
          startAt: sa.startAt,
          endAt: nowIso,
          plannedMinutes: sa.plannedMinutes,
          actualMinutes: actualMinutes,
          actualSeconds: Math.round(actualMs / 1000),
          completed: !!focusUi.result.completed,
          goalId: sa.goalId || '',
          goalTitle: sa.goalTitle || '',
          label: sa.label || '',
          taskId: sa.taskId || '',
          taskTitle: sa.taskTitle || '',
          taskOwner: sa.taskOwner || '',
          source: 'focus_space',
          createdAt: nowIso
        };
        var saved = false;
        if (wantSave) {
          try {
            var arr = focusRecordsRead();
            var existingRec = arr.filter(function (x) { return x && x.id === recId; })[0];
            if (existingRec) {
              rec = existingRec;
            } else {
              arr.push(rec);
              focusRecordsWrite(arr);
              var st = D.loadState() || {};
              st.focusRecords = arr;
              D.saveState(st);
            }
            saved = true;
          } catch (_) { focusUi.saving = false; wrToast('保存专注记录失败，请重试'); return; }
        }
        focusUi.saving = false;
        focusUi.pendingTask = null;
        focusUi.blockedTask = null;
        focusWriteActive(null);
        focusStopRain();
        focusStopTick();
        focusUi.result = null;
        if (saved) {
          focusUi.saved = rec;
          renderFocusModal();
          focusEntryRender(true);
          wrNotifyAppRefresh();
          reportCardRender(true);
          try { wrAudio.success(); } catch (_) {}
          try { if (fxVibrationAllowed()) { if (navigator.vibrate) navigator.vibrate([180, 80, 180]); } } catch (_) {}
          // 仅用户主动保存了「已完成」的专注记录才反馈一次；提前结束/不保存不庆祝
          if (rec.completed) { try { if (typeof window.__wrXiaoheiCelebrate === 'function') window.__wrXiaoheiCelebrate('focus:' + rec.id, 1800); } catch (_) {} }
          try { xhSyncPetScene(); } catch (_) {}
          wrToast('已保存专注记录（可在晚间回顾与周报查看）');
        } else {
          closeFocusModal();
          try { xhSyncPetScene(); } catch (_) {}
          wrToast('本次专注已结束，未保存记录');
        }
        return;
      }
      if (t.closest('#wr-focus-result-skip')) {
        e.preventDefault();
        focusUi.pendingTask = null;
        focusUi.blockedTask = null;
        focusUi.saving = false;
        focusWriteActive(null);
        focusStopRain();
        focusStopTick();
        focusUi.result = null;
        closeFocusModal();
        try { xhSyncPetScene(); } catch (_) {}
        wrToast('本次专注已结束，未保存记录');
        return;
      }
    });
    renderFocusModal();
    focusStartTick();
    try { xhSyncPetScene(); } catch (_) {}
    // 按钮/状态焦点：让打开后的主要按钮可见
    setTimeout(function () {
      var f = mask.querySelector('#wr-focus-pause, #wr-focus-resume, #wr-focus-result-save, #wr-focus-start');
      if (f) { try { f.focus({ preventScroll: true }); } catch (_) {} }
    }, 30);
  }
  function focusEntryRender(force) {
    try {
      var view = document.getElementById('view-today');
      var hero = view ? view.querySelector('.hero-grid') : null;
      var existing = document.getElementById('wr-focus-entry-card');
      if (!hero) { if (existing) existing.remove(); return; }
      var a = focusReadActive();
      var sum = focusTodaySummary();
      var sub;
      if (a) {
        var rem = focusRemainingMs(a, Date.now());
        sub = a.timeUp || rem <= 0 ? '上次专注计时已到，正在等待你确认保存或结束' : ('进行中：剩余 ' + focusFmtMs(rem) + (a.label ? ' · ' + a.label : '') + ' · 点击继续或结束');
      } else if (sum.count) {
        sub = '今天已保存专注 ' + sum.minutes + ' 分钟（' + sum.count + ' 次）· 用户主动保存';
      } else {
        sub = '开始一次低干扰的专注；轻雨声默认关闭，不自动播放声音';
      }
      var goalsEl = document.getElementById('wr-goals-card');
      var qcEl = document.getElementById('wr-quick-capture');
      var reportEl = document.getElementById('wr-report-card');
      var adviceEl = document.getElementById('wr-daily-advice');
      var anchor = (goalsEl && goalsEl.isConnected) ? goalsEl : ((qcEl && qcEl.isConnected) ? qcEl : ((reportEl && reportEl.isConnected) ? reportEl : ((adviceEl && adviceEl.isConnected) ? adviceEl : hero)));
      var sig = [focusUi.open ? '1' : '0', sub, a ? a.id : '', a ? Math.ceil(focusRemainingMs(a, Date.now()) / 1000) : 0].join('|');
      if (!force && existing && existing.isConnected && existing.dataset.wrFocusSig === sig) return;
      var el = existing || document.createElement('section');
      el.id = 'wr-focus-entry-card';
      el.className = 'glass-card wr-focus-entry-card';
      el.dataset.wrFocusSig = sig;
      el.setAttribute('aria-label', '专注空间');
      el.innerHTML =
        '<div class="wr-focus-entry-head">' +
          '<div class="wr-focus-entry-title-wrap"><span class="wr-focus-entry-icon" aria-hidden="true">🎧</span>' +
            '<div><div class="wr-focus-entry-title">专注空间</div><div class="wr-focus-entry-sub">' + wrEsc(sub) + '</div></div></div>' +
          '<button type="button" class="glass-btn accent wr-focus-entry-btn" id="wr-focus-entry-btn">' + (a ? (a.timeUp ? '处理上次专注' : '继续专注') : '进入专注空间') + '</button>' +
        '</div>';
      if (!el.isConnected) anchor.insertAdjacentElement('afterend', el);
    } catch (_) {}
  }
  (function bindFocusEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-focus-entry-btn') || t.closest('#wr-focus-open-link')) {
        e.preventDefault(); e.stopPropagation();
        openFocusModal();
      }
    }, true);
    try {
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) { try { focusTickUi(); } catch (_) {} try { focusEntryRender(true); } catch (_) {} }
      });
      window.addEventListener('focus', function () { try { focusTickUi(); } catch (_) {} });
    } catch (_) {}
    try {
      focusUi.entryTick = setInterval(function () {
        try {
          if (document.getElementById('wr-focus-entry-card')) focusEntryRender(false);
        } catch (_) {}
      }, 1500);
    } catch (_) {}
  })();



  /* ======================================================================
     阶段 3：首页精简（今日聚焦三件事 + 更多今日信息折叠 + 继续上次最多一条）
     - 今天状态 / 现在最适合做什么 / 接下来有什么，全部只读本机真实记录
     - 下一件事、今日重点、每日轻建议、小智洞察统一收进「更多今日信息」，只保留一个主动作
     - 不删除任何已有卡片功能，原有渲染函数继续更新节点内容
     ====================================================================== */
  function homePad2(n) { return n < 10 ? '0' + n : '' + n; }
  function homeClock(ms) { var d = new Date(ms); return homePad2(d.getHours()) + ':' + homePad2(d.getMinutes()); }
  function homeNormKey(s) {
    return String(s == null ? '' : s).replace(/[「」『』\s·:：()（）\[\]【】]/g, '').slice(0, 24);
  }
  // 今日时间刻度：只根据真实待办/课程/日程与今天已完成的记录绘制；没有任何计划数据时不渲染
  function homeRhythmHtml(m) {
    var nodes = [];
    (m.done || []).forEach(function (d) {
      var ms = Date.parse((d && d.doneAt) || '');
      if (Number.isFinite(ms)) nodes.push({ ms: ms, time: homeClock(ms), title: String((d && d.title) || '待办'), kind: '已完成', done: true });
    });
    (m.upcoming || []).forEach(function (it) {
      nodes.push({ ms: it.ms || 0, time: it.time || '', title: it.title || '', kind: it.kind || '', done: false, overdue: !!it.overdue, ongoing: !!it.ongoing });
    });
    nodes.sort(function (a, b) { return (a.ms || 0) - (b.ms || 0); });
    if (!nodes.length) return '';
    var shown = nodes.slice(0, 5);
    var rest = nodes.length - shown.length;
    return '<div class="wr-home-rhythm" role="list" aria-label="今日时间刻度">' + shown.map(function (n) {
      var cls = 'wr-home-rhythm-row' + (n.done ? ' is-done' : '') + (n.ongoing ? ' is-now' : '') + (n.overdue ? ' is-overdue' : '');
      return '<div class="' + cls + '" role="listitem"><span class="wr-home-rhythm-dot" aria-hidden="true"></span>' +
        '<span class="wr-home-rhythm-time">' + wrEsc(n.time) + '</span>' +
        '<span class="wr-home-rhythm-kind">' + wrEsc(n.kind) + '</span>' +
        '<span class="wr-home-rhythm-title">' + wrEsc(n.title) + '</span></div>';
    }).join('') + (rest > 0 ? '<div class="wr-home-rhythm-more">今天还有 ' + rest + ' 项记录</div>' : '') + '</div>';
  }
  function homeIsFolded(el) {
    try { var b = document.getElementById('wr-home-more-body'); return !!(b && el && el.parentNode === b); } catch (_) { return false; }
  }
  function homeUpcomingItems(st, now) {
    var today = occDateKey(now);
    var nowMs = now.getTime();
    var out = [];
    try {
      loopPendingTodayTasks(st, now).forEach(function (t) {
        out.push({
          ms: t.ms, sortMs: t.overdue ? t.ms : t.ms,
          time: t.overdue ? '已过截止 （' + t.time + '）' : t.time,
          title: String(t.task.title || '待办').slice(0, 36),
          kind: '待办', moduleId: 'tasks', overdue: !!t.overdue
        });
      });
    } catch (_) {}
    try {
      loopTodayCourses(st, now).forEach(function (c) {
        var ms = 0;
        if (c.time) {
          var parts = /^(\d{1,2}):(\d{2})$/.exec(c.time);
          if (parts) ms = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(parts[1]), Number(parts[2]), 0, 0).getTime();
        }
        out.push({ ms: ms || (nowMs + 600000), time: (c.time || '今天') + ' · 第' + c.startPeriod + '节', title: String(c.name || '课程').slice(0, 36), kind: '课程', moduleId: 'work' });
      });
    } catch (_) {}
    try {
      scheduleEventsRead().map(scheduleNormalizeEvent).filter(Boolean).forEach(function (ev) {
        if (ev.cancelledAt) return;
        var startMs = Date.parse(ev.startAt), endMs = Date.parse(ev.endAt);
        if (!Number.isFinite(startMs) || occDateKey(new Date(startMs)) !== today) return;
        if (endMs < nowMs) return;
        out.push({
          ms: startMs, time: homeClock(startMs) + '–' + homeClock(endMs),
          title: String(ev.title || '日程').slice(0, 36), kind: '日程', moduleId: 'schedule',
          ongoing: startMs <= nowMs && endMs >= nowMs
        });
      });
    } catch (_) {}
    out.sort(function (a, b) { return (a.ms || 0) - (b.ms || 0); });
    return out;
  }
  function homeBuildModel() {
    var now = new Date();
    var nowMs = now.getTime();
    var today = occDateKey(now);
    var st = getStateSafe() || {};
    var pending = [], done = [];
    try { pending = loopPendingTodayTasks(st, now); } catch (_) {}
    try { done = loopCompletedToday(st, now); } catch (_) {}
    var focusSum = { count: 0, minutes: 0 };
    try { focusSum = focusTodaySummary(); } catch (_) {}
    var mood = st.moods && st.moods[today] ? (LOOP_MOOD_LABELS[st.moods[today]] || String(st.moods[today]).slice(0, 10)) : '';
    var upcoming = homeUpcomingItems(st, now);
    var focusActive = null;
    try { focusActive = focusReadActive(); } catch (_) {}
    // 唯一主动作：先在进行的专注 > 接下来最近的事项 > 用户开启的每日轻建议 > 小智洞察 > 温和空状态
    var primary = null;
    if (focusActive) {
      var remMs = 0, elMs = 0;
      try { remMs = Math.max(0, focusRemainingMs(focusActive, nowMs)); elMs = focusElapsedMs(focusActive, nowMs); } catch (_) {}
      primary = {
        eyebrow: '现在最适合做什么', action: 'focus', cta: focusActive.timeUp ? '处理上次专注' : '继续专注',
        title: '继续「' + (focusActive.label || '上次专注') + '」',
        sub: (focusActive.timeUp || remMs <= 0) ? '计时已到，等待你确认保存或结束' : ('已专注 ' + focusFmtMs(elMs) + ' · 剩余 ' + focusFmtMs(remMs) + ' · 点一下回到专注空间'),
        source: '专注记录', mergeKeys: [homeNormKey(focusActive.label || '')]
      };
    }
    if (!primary && upcoming.length) {
      var it0 = upcoming[0];
      primary = {
        eyebrow: '现在最适合做什么', action: (it0.moduleId === 'schedule' ? 'events' : ('module-' + it0.moduleId)), cta: (it0.ongoing ? '查看进行中日程' : '查看安排'),
        title: it0.title, sub: it0.kind + ' · ' + it0.time + (it0.ongoing ? ' · 正在进行' : ''),
        source: '接下来最近的事项 · 来自你的' + it0.kind + '记录', moduleId: it0.moduleId,
        itemKey: it0.kind === '待办' ? homeNormKey(it0.title) : ''
      };
    }
    if (!primary) {
      // 今天没有任何真实记录（待办/课程/日程/专注/心情）时，不生成建议，直接引导快速记录
      var hasTodayRecords = pending.length > 0 || done.length > 0 || upcoming.length > 0 || !!focusActive || !!mood || (focusSum && focusSum.count > 0);
      var advice = null;
      if (hasTodayRecords) {
        try {
          var ap = readDailyAdvicePrefs();
          var ad = readDailyAdviceDay(today);
          if (ap.enabled && !ad.ignored) advice = pickDailyAdvice(st, readDailyAdviceFeedback());
        } catch (_) {}
      }
      if (advice && advice.kind && advice.kind !== 'neutral') {
        primary = { eyebrow: '现在最适合做什么', action: 'advice-details', cta: '查看建议详情', title: advice.text, sub: advice.basis, source: '每日轻建议' };
      } else {
        var topIns = null;
        if (hasTodayRecords) {
          try {
            var hist = insightTrackTaskDeferrals(st, nowMs);
            var iv = insightVisibleList(st, hist, nowMs);
            topIns = iv.list && iv.list.length ? iv.list[0] : null;
          } catch (_) {}
        }
        if (topIns) {
          primary = { eyebrow: '现在最适合做什么', action: 'insight-details', cta: '查看洞察详情', title: topIns.title, sub: topIns.text, source: '小智洞察 · 基于真实记录' };
        } else {
          // 没有任何真实记录数据时，直接给出快速记录入口，不编造建议内容
          primary = {
            eyebrow: '现在最适合做什么', action: 'quick', cta: '直接记一句',
            title: '想到什么，直接记一句', sub: '不用先分类：例如「明天下午三点开会」，小智会帮你整理成待办、日程或笔记。',
            source: '快速记录 · 只保存在本机', empty: true
          };
        }
      }
    }
    // 继续上次：最多显示 1 条；与当前重点指向同一任务时合并进重点，不再单独占一行
    var contCands = [];
    if (primary.action !== 'quick') {
      try {
        var rawDraft = localStorage.getItem(QC_PENDING_DRAFT_KEY);
        if (rawDraft) {
          var pd = JSON.parse(rawDraft);
          var nItems = pd && pd.draft && Array.isArray(pd.draft.items) ? pd.draft.items.length : 0;
          if (nItems > 0) contCands.push({ text: '上次的一句话记录草稿还有 ' + nItems + ' 项待确认（已保存在本机）', cta: '继续处理草稿', action: 'quick' });
        }
      } catch (_) {}
    }
    if (primary.action !== 'focus' && focusActive) {
      contCands.push({ text: '上次专注还没结束：' + (focusActive.label || '未命名专注'), cta: '继续专注', action: 'focus', taskKey: homeNormKey(focusActive.label || '') });
    }
    if (primary.action !== 'goals') {
      try {
        var plans = goalPlansRead().filter(function (p) { return p && p.status !== 'paused'; });
        if (plans.length) {
          var sorted = plans.slice().sort(function (a, b) { return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')); });
          var p0 = sorted[0];
          var pr = goalProgress(p0);
          contCands.push({ text: '继续目标「' + String(p0.title || '我的目标').slice(0, 24) + '」· 已完成 ' + pr.done + '/' + pr.total + ' 步', cta: '打开目标', action: 'goals', taskKey: homeNormKey(p0.title || '') });
        }
      } catch (_) {}
    }
    var cont = null, mergedCont = null;
    var primaryKeys = [];
    if (primary.mergeKeys && primary.mergeKeys.length) primaryKeys = primary.mergeKeys.slice();
    if (primary.itemKey) primaryKeys.push(primary.itemKey);
    if (primary.action === 'focus' && focusActive) primaryKeys.push(homeNormKey(focusActive.label || ''));
    var pkTitle = homeNormKey(primary.title);
    if (pkTitle && primaryKeys.indexOf(pkTitle) < 0) primaryKeys.push(pkTitle);
    primaryKeys = primaryKeys.filter(Boolean);
    for (var ci = 0; ci < contCands.length; ci++) {
      var cc = contCands[ci];
      if (cc.taskKey && primaryKeys.indexOf(cc.taskKey) >= 0) { if (!mergedCont) mergedCont = cc; continue; }
      if (!cont) cont = cc;
    }
    if (mergedCont) {
      primary.note = mergedCont.action === 'focus'
        ? '上次的专注还没结束，同一件事已合并在这一条里，不再单独重复。'
        : (mergedCont.action === 'goals' ? '同一件事的目标计划已合并在这一条里，不再单独重复。' : ('继续上次：' + mergedCont.text));
      primary.merged = true;
    }
    return {
      now: now, today: today, pending: pending, done: done, focusSum: focusSum, mood: mood,
      upcoming: upcoming, primary: primary, cont: cont, focusActive: focusActive
    };
  }
  function homeFocusHtml() {
    var m = homeBuildModel();
    var d = m.now;
    var week = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()];
    var dateStr = (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日 · ' + week;
    var chips = [];
    chips.push('<span class="wr-home-chip"><span aria-hidden="true">✅</span> 待办：已完成 ' + m.done.length + ' 项 · 还有 ' + m.pending.length + ' 项</span>');
    chips.push('<span class="wr-home-chip"><span aria-hidden="true">🎧</span> ' + (m.focusSum.count ? ('专注 ' + m.focusSum.minutes + ' 分钟（' + m.focusSum.count + ' 次）') : '专注：今天还没有保存记录') + '</span>');
    if (m.mood) chips.push('<span class="wr-home-chip"><span aria-hidden="true">🌤️</span> 心情：' + wrEsc(m.mood) + '</span>');
    var p = m.primary;
    var nextHtml = '';
    var rhythm = homeRhythmHtml(m);
    if (rhythm) {
      nextHtml = '<div class="wr-home-next" aria-label="接下来有什么"><div class="wr-home-block-title">接下来有什么</div>' + rhythm + '</div>';
    }
    var contHtml = m.cont
      ? '<div class="wr-home-continue" id="wr-home-continue"><span class="wr-home-continue-label"><span aria-hidden="true">↩️</span> 继续上次</span><span class="wr-home-continue-text">' + wrEsc(m.cont.text) + '</span><button type="button" class="glass-btn wr-home-small-btn" data-wr-home-action="' + wrEsc(m.cont.action) + '">' + wrEsc(m.cont.cta) + '</button></div>'
      : '';
    return '<div class="wr-home-focus-head">' +
        '<div class="wr-home-focus-title-wrap"><span class="wr-home-focus-icon" aria-hidden="true">✨</span>' +
          '<div><div class="wr-home-focus-title">今日聚焦</div><div class="wr-home-focus-date">' + wrEsc(dateStr) + ' · 只汇总本机真实记录</div></div></div>' +
        '<button type="button" class="glass-btn wr-home-small-btn" id="wr-home-details-btn" aria-expanded="false" aria-controls="wr-home-more">查看详情</button>' +
      '</div>' +
      '<div class="wr-home-state-wrap"><div class="wr-home-block-title">今天状态</div><div class="wr-home-state" aria-label="今天状态">' + chips.join('') + '</div></div>' +
      '<div class="wr-home-primary" data-wr-home-empty="' + (p.empty ? '1' : '0') + '">' +
        '<div class="wr-home-primary-eyebrow">' + wrEsc(p.eyebrow) + '</div>' +
        '<div class="wr-home-primary-title">' + wrEsc(p.title) + '</div>' +
        '<div class="wr-home-primary-sub">' + wrEsc(p.sub) + '</div>' +
        (p.note ? '<div class="wr-home-primary-note">' + wrEsc(p.note) + '</div>' : '') +
        '<div class="wr-home-primary-foot"><span class="wr-home-primary-source">' + wrEsc(p.source) + '</span>' +
          '<button type="button" class="glass-btn accent wr-home-primary-btn" data-wr-home-action="' + wrEsc(p.action) + '"' + (p.moduleId ? ' data-wr-home-module="' + wrEsc(p.moduleId) + '"' : '') + '>' + wrEsc(p.cta) + '</button></div>' +
      '</div>' +
      nextHtml +
      contHtml;
  }
  function homeLayoutRender() {
    try {
      var view = document.getElementById('view-today');
      var hero = view ? view.querySelector('.hero-grid') : null;
      if (!hero) return;
      if (!hero.classList.contains('wr-home-slim')) hero.classList.add('wr-home-slim');
      var focusCard = document.getElementById('wr-home-focus');
      if (!focusCard) {
        focusCard = document.createElement('section');
        focusCard.id = 'wr-home-focus';
        focusCard.className = 'glass-card wr-home-focus';
        focusCard.setAttribute('aria-label', '今日聚焦');
      }
      var html = homeFocusHtml();
      if (focusCard.dataset.wrHomeHtml !== html) {
        focusCard.innerHTML = html;
        focusCard.dataset.wrHomeHtml = html;
      }
      focusCard.classList.toggle('wr-home-focus-empty', html.indexOf('data-wr-home-empty="1"') >= 0);
      var more = document.getElementById('wr-home-more');
      if (!more) {
        more = document.createElement('details');
        more.id = 'wr-home-more';
        more.className = 'glass-card wr-home-more';
        more.innerHTML = '<summary class="wr-home-more-summary" id="wr-home-more-summary"><span class="wr-home-more-title">更多今日信息</span><span class="wr-home-more-sub">轻建议 · 洞察 · 复盘 · 目标与报告</span><span class="wr-home-more-arrow" aria-hidden="true">▾</span></summary><div class="wr-home-more-body" id="wr-home-more-body"></div>';
      }
      var moreBody = more.querySelector('#wr-home-more-body');
      // 位置：hero -> 今日聚焦 -> 一句话记录 -> 专注空间 -> 更多今日信息
      var parent = hero.parentNode;
      if (hero.nextElementSibling !== focusCard) parent.insertBefore(focusCard, hero.nextElementSibling);
      var prev = focusCard;
      var seqIds = ['wr-quick-capture', 'wr-focus-entry-card'];
      for (var i = 0; i < seqIds.length; i++) {
        var n = document.getElementById(seqIds[i]);
        if (!n || n === prev) continue;
        if (prev.nextElementSibling !== n) parent.insertBefore(n, prev.nextElementSibling);
        prev = n;
      }
      if (prev.nextElementSibling !== more) parent.insertBefore(more, prev.nextElementSibling);
      // 折叠区固定顺序，保持已有节点与状态
      var foldedSels = ['wr-exam-card', 'wr-daily-loop-card', 'mustdo-card', 'wr-daily-advice', 'wr-insights-card', 'wr-goals-card', 'wr-report-card', 'wr-timeline-card'];
      var desired = [];
      foldedSels.forEach(function (sel) {
        var node = sel === 'mustdo-card' ? view.querySelector('.mustdo-card') : document.getElementById(sel);
        if (node && desired.indexOf(node) < 0) desired.push(node);
      });
      for (var j = 0; j < desired.length; j++) {
        if (moreBody.children[j] !== desired[j]) moreBody.insertBefore(desired[j], moreBody.children[j] || null);
      }
      var titleEl = more.querySelector('.wr-home-more-title');
      if (titleEl) titleEl.textContent = '更多今日信息（' + desired.length + '）';
      var subEl = more.querySelector('.wr-home-more-sub');
      if (subEl) subEl.textContent = more.open ? '已展开 · 再点一次收起' : '轻建议 · 洞察 · 复盘 · 目标与报告';
      var dBtn = focusCard.querySelector('#wr-home-details-btn');
      if (dBtn) dBtn.setAttribute('aria-expanded', more.open ? 'true' : 'false');
    } catch (_) {}
  }
  function homeScrollTo(sel) {
    try {
      var el = document.querySelector(sel);
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } catch (_) {}
  }
  function homeOpenMoreThen(sel) {
    try {
      var more = document.getElementById('wr-home-more');
      if (more) { more.open = true; more.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
      homeLayoutRender();
      if (sel) setTimeout(function () { homeScrollTo(sel); }, 120);
    } catch (_) {}
  }
  (function bindHomeFocusEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#wr-home-details-btn')) {
        e.preventDefault(); e.stopPropagation();
        var more = document.getElementById('wr-home-more');
        if (!more) return;
        if (!more.open) { more.open = true; more.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
        else { more.open = false; more.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
        homeLayoutRender();
        return;
      }
      var act = t.closest('[data-wr-home-action]');
      if (!act) return;
      e.preventDefault(); e.stopPropagation();
      var action = act.getAttribute('data-wr-home-action') || '';
      if (action === 'focus') { try { openFocusModal(); } catch (_) {} return; }
      if (action === 'quick') {
        var ta = document.getElementById('wr-qc-input');
        if (ta) { try { ta.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {} try { ta.focus(); } catch (_) {} }
        return;
      }
      if (action === 'events') { try { openScheduleModal(occDateKey(new Date()), { focusTitle: false }); } catch (_) {} return; }
      if (action === 'advice-details') { homeOpenMoreThen('#wr-daily-advice'); return; }
      if (action === 'insight-details') { homeOpenMoreThen('#wr-insights-card'); return; }
      if (action === 'goals') { homeOpenMoreThen('#wr-goals-card'); return; }
      if (action.indexOf('module-') === 0) {
        var mid = action.slice(7);
        var btn = document.querySelector('#view-today [data-open-modal="' + mid + '"]') || document.querySelector('[data-open-modal="' + mid + '"]');
        if (btn) { btn.click(); return; }
        homeOpenMoreThen('#wr-home-more');
        return;
      }
    }, true);
    try {
      document.addEventListener('toggle', function (ev) {
        if (ev && ev.target && ev.target.id === 'wr-home-more') { try { homeLayoutRender(); } catch (_) {} }
      }, true);
    } catch (_) {}
  })();

  /* task-014：首页续接读取专注状态（只读取/打开，不自动恢复计时） */
  window.__wrContinueBridge = {
    focusActive: function () { try { return focusReadActive(); } catch (_) { return null; } },
    openFocus: function () { try { openFocusModal(); } catch (_) {} }
  };

  // task-016：待办行上的「安排时间 / 查看日程」入口
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var sBtn = t.closest('[data-task-schedule]');
    if (sBtn) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      openTaskSchedule(sBtn.getAttribute('data-task-schedule'), sBtn);
      return;
    }
    var vBtn = t.closest('[data-task-view-schedule]');
    if (vBtn) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      openTaskScheduleLocate(vBtn.getAttribute('data-task-view-schedule'));
      return;
    }
    var fBtn = t.closest('[data-task-focus]');
    if (fBtn) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      openTaskFocus(fBtn.getAttribute('data-task-focus'), fBtn);
      return;
    }
  }, true);
  window.__wrTaskScheduleBridge = {
    openForTask: openTaskSchedule,
    findActiveForTask: function (taskId) { return scheduleFindActiveForTask(taskId, qcOwnerKey()); },
    computeConflicts: function (sIso, eIso, excludeId) { try { return scheduleComputeConflicts(new Date(sIso), new Date(eIso), excludeId || ''); } catch (_) { return []; } }
  };

  /* task-013：日程 / 学习计划生成结果的保存桥接与接口透传 */
  window.__wrApiFetch = function (path, opt) { return apiFetch(path, opt); };
  window.__wrHasAuth = function () { return !!getToken(); };
  function closeCmdIfOpen() { try { var c = document.getElementById('cmd-backdrop'); if (c) c.classList.add('hidden'); } catch (_) {} }
  window.__wrScheduleApi = {
    open: function (id) {
      try { closeCmdIfOpen(); openScheduleModal(occDateKey(new Date()), { locateId: id ? String(id) : '', locateNotice: id ? '已定位到搜索结果对应的日程' : '' }); return true; } catch (_) { return false; }
    },
    list: function () { return scheduleEventsRead().map(scheduleNormalizeEvent).filter(Boolean); },
    conflicts: function () {
      try {
        var c = qcCollectExistingForConflicts();
        var out = [];
        (c.existingEvents || []).forEach(function (x) { out.push({ id: x.id, title: x.title, source: x.source || '日程', startAt: x.startAt, endAt: x.endAt }); });
        (c.existingCourses || []).forEach(function (x) { out.push({ id: x.id, title: x.title, source: x.source || '课表', startAt: x.startAt, endAt: x.endAt }); });
        return out;
      } catch (_) { return []; }
    },
    addMany: function (items) {
      var arr = scheduleEventsRead().map(scheduleNormalizeEvent).filter(Boolean);
      var st = getStateSafe() || {};
      var nowIso = new Date().toISOString();
      var created = [];
      (Array.isArray(items) ? items : []).forEach(function (it) {
        if (!it || !it.title || !it.date || !it.start || !it.end) return;
        var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(it.date));
        var sm = /^(\d{2}):(\d{2})$/.exec(String(it.start));
        var em = /^(\d{2}):(\d{2})$/.exec(String(it.end));
        if (!dm || !sm || !em) return;
        var sDt = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(sm[1]), Number(sm[2]), 0, 0);
        var eDt = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(em[1]), Number(em[2]), 0, 0);
        if (eDt.getTime() <= sDt.getTime()) eDt = new Date(eDt.getTime() + 24 * 3600 * 1000);
        var rec = scheduleNormalizeEvent({
          id: 'ev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
          title: String(it.title).slice(0, 80),
          startAt: sDt.toISOString(), endAt: eDt.toISOString(),
          timezone: scheduleTzLabel(new Date().getTimezoneOffset()),
          source: 'generated',
          createdAt: nowIso, updatedAt: nowIso,
          reminder: { enabled: !!it.reminder },
          cancelledAt: null
        });
        arr.push(rec);
        created.push(rec);
      });
      if (created.length) {
        scheduleEventsWrite(arr);
        st.scheduleEvents = arr;
        D.saveState(st);
        try { if (typeof window.__wrScheduleModalRerender === 'function') window.__wrScheduleModalRerender(); } catch (_) {}
        try { if (typeof window.__wrAppRefresh === 'function') window.__wrAppRefresh('today'); } catch (_) {}
      }
      return created;
    },
    remove: function (ids) {
      try {
        var set = {};
        (Array.isArray(ids) ? ids : [ids]).forEach(function (id) { if (id != null) set[String(id)] = true; });
        var arr = scheduleEventsRead().map(scheduleNormalizeEvent).filter(Boolean);
        var before = arr.length;
        var next = arr.filter(function (ev) { return !(ev && set[String(ev.id)]); });
        if (next.length === before) return 0;
        scheduleEventsWrite(next);
        var st = getStateSafe() || {};
        st.scheduleEvents = next;
        D.saveState(st);
        try { if (typeof window.__wrScheduleModalRerender === 'function') window.__wrScheduleModalRerender(); } catch (_) {}
        try { if (typeof window.__wrAppRefresh === 'function') window.__wrAppRefresh('today'); } catch (_) {}
        return before - next.length;
      } catch (_) { return 0; }
    }
  };
  window.__wrGoalsApi = {
    list: function () { return goalPlansRead(); },
    saveLearningPlan: function (draft) {
      var st = getStateSafe() || {};
      var plans = goalPlansRead().slice();
      var nowIso = new Date().toISOString();
      var d = draft || {};
      var phases = (Array.isArray(d.phases) ? d.phases : []).map(function (ph) {
        return {
          phase_id: goalNewId('p_'),
          title: String(ph.title || '').trim(),
          milestone: String(ph.milestone || '').trim(),
          deliverable: String(ph.deliverable || '').trim(),
          reason: String(ph.reason || '').trim(),
          effort: String(ph.effort || '').trim(),
          steps: (Array.isArray(ph.steps) ? ph.steps : []).map(function (stp) {
            return { step_id: goalNewId('s_'), title: String(stp.title || '').trim(), reason: String(stp.reason || '').trim(), effort: String(stp.effort || '').trim(), done: false, doneAt: null };
          })
        };
      });
      var plan = {
        id: goalNewId('gp_'),
        title: String(d.title || '').trim(),
        targetDate: String(d.targetDate || '').trim(),
        weeklyFrequency: String(d.weeklyFrequency || '').trim(),
        currentStatus: String(d.currentStatus || '').trim(),
        summary: String(d.summary || '').trim(),
        status: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
        first_action: {
          action_id: goalNewId('a_'),
          title: String((d.first_action && d.first_action.title) || '').trim(),
          reason: String((d.first_action && d.first_action.reason) || '').trim(),
          effort: String((d.first_action && d.first_action.effort) || '').trim(),
          done: false,
          doneAt: null
        },
        phases: phases,
        todoTaskIds: []
      };
      goalSavePlanAndMaybeTasks(plan, false);
      goalState.modalView = 'list';
      goalState.draft = null;
      goalState.error = '';
      goalState.notice = '学习计划已保存：' + plan.title + '。进度只按你实际勾选的完成步骤统计。';
      try { renderGoalsModalV2(); goalCardRender(true); } catch (_) {}
      try { if (typeof window.__wrAppRefresh === 'function') window.__wrAppRefresh('today'); } catch (_) {}
      return plan;
    },
    open: function () { openGoalsModal(); }
  };

  /* 模块工作台桥接：只暴露必要的打开动作与模板能力，工作台逻辑独立在 workbench.js */
  window.__wrWorkbenchBridge = {
    toast: wrToast,
    templates: HUB_TEMPLATES,
    addHubTemplate: addHubTemplate,
    hubRecommended: function (limit) {
      try { return hubRecommended(getEffectiveHubProfile(), D.loadState() || {}, limit || 20); } catch (_) { return []; }
    },
    hubRecommendedAll: function (limit) {
      try { return hubRecommendedRanked(getEffectiveHubProfile(), D.loadState() || {}, limit || 30, true).map(function (x) { return { tpl: x.tpl, score: x.score, installed: x.installed }; }); } catch (_) { return []; }
    },
    hubProfile: function () { try { return getEffectiveHubProfile(); } catch (_) { return {}; } },
    hubOccupationTemplates: function () { try { return hubAiTemplates.slice(); } catch (_) { return []; } },
    openHubProfile: function () { try { openHub('profile'); return true; } catch (_) { return false; } },
    openHubTemplates: function () { try { openHub('templates'); return true; } catch (_) { return false; } },
    openGoals: openGoalsModal,
    openReport: openReportModal,
    openTimeline: openTimelineModal,
    openPrivacy: openPrivacyModal,
    openEveningReview: openWorkbenchEveningModal,
    openTomorrow: openWorkbenchTomorrowModal,
    openSimulator: openLifeSimulatorModal,
    openSchedule: function () { openScheduleModal(occDateKey(new Date()), { focusTitle: false }); },
    openFocus: openFocusModal,
    openInbox: function () { try { if (typeof window.__wrOpenInbox === 'function') window.__wrOpenInbox(); } catch (_) {} },
    openWorkflows: function () { try { if (typeof window.__wrOpenWorkflows === 'function') window.__wrOpenWorkflows(); } catch (_) {} },
    openQuickCapture: function (trigger) {
      try { openQuickCaptureSheet(trigger || null); } catch (_) {}
    }
  };

  /* task-009：回顾页数据快照与记录定位桥接（数据仍来自原有本地键，不新增第二份存储） */
  function reviewVisibilitySnapshot() {
    var now = new Date();
    var today = occDateKey(now);
    var st = getStateSafe() || {};
    var done = [], pending = [];
    try { done = loopCompletedToday(st, now); } catch (_) {}
    try { pending = loopPendingTodayTasks(st, now); } catch (_) {}
    var focusSum = { count: 0, minutes: 0 };
    try { focusSum = focusTodaySummary(); } catch (_) {}
    var focusRecs = [];
    try {
      var rawRecs = focusRecordsRead().filter(function (r) { return r && r.id; });
      var curOwner = qcOwnerKey();
      var curTasks = Array.isArray(st.tasks) ? st.tasks : [];
      focusRecs = rawRecs.slice(-12).reverse().map(function (r) {
        var tid = r.taskId ? String(r.taskId).slice(0, 80) : '';
        var tTitle = r.taskTitle ? String(r.taskTitle).slice(0, 60) : '';
        var taskAccessible = false, taskMissing = false, taskInaccessible = false;
        if (tid) {
          var ownerOk = ((r.taskOwner || '__local__') === curOwner);
          var tkF = null;
          if (ownerOk) { for (var ti = 0; ti < curTasks.length; ti++) { if (curTasks[ti] && String(curTasks[ti].id) === tid) { tkF = curTasks[ti]; break; } } }
          if (!ownerOk) taskInaccessible = true;
          else if (!tkF) taskMissing = true;
          else { taskAccessible = true; if (!tTitle) tTitle = String(tkF.title || '').slice(0, 60); }
        }
        var whenIso = r.startAt || r.createdAt || '';
        var wd = new Date(whenIso);
        var timeLabel = isNaN(wd.getTime()) ? '' : (qcLpPad2(wd.getHours()) + ':' + qcLpPad2(wd.getMinutes()));
        return {
          id: String(r.id),
          title: String(r.label || r.title || '未命名专注').slice(0, 60),
          minutes: Math.round((Number(r.actualMinutes) || 0) * 10) / 10,
          completed: r.completed === true,
          date: String(r.date || today).slice(0, 10),
          timeLabel: timeLabel,
          startAt: whenIso,
          taskId: tid,
          taskTitle: tTitle,
          taskAccessible: taskAccessible,
          taskMissing: taskMissing,
          taskInaccessible: taskInaccessible
        };
      });
    } catch (_) {}
    var tlArr = [];
    try { tlArr = timelineSorted(timelineRead()); } catch (_) {}
    var archived = false;
    try {
      archived = tlArr.some(function (e) { return e && e.date === today && (e.type === 'review' || e.source === 'evening_review'); });
    } catch (_) {}
    var tlItems = tlArr.slice(0, 5).map(function (e) {
      return { id: String(e.id), date: String(e.date || ''), type: String(e.type || ''), typeLabel: timelineTypeLabel(e.type), title: String(e.title || '').slice(0, 40) };
    });
    var rp = { generated: false, generatedAt: '', autoGenerate: true };
    try {
      var prefs = reportReadPrefs();
      var cache = reportReadCache();
      var range = reportRange('week', now);
      rp.autoGenerate = prefs.autoGenerate !== false;
      if (cache && cache.week && cache.week.startKey === range.start) {
        rp.generated = true;
        var ga = String(cache.week.generatedAt || '');
        if (ga) {
          var gd = new Date(ga);
          if (!isNaN(gd.getTime())) {
            rp.generatedAt = (gd.getMonth() + 1) + '-' + (gd.getDate() < 10 ? '0' : '') + gd.getDate() + ' ' + ('0' + gd.getHours()).slice(-2) + ':' + ('0' + gd.getMinutes()).slice(-2);
          }
        }
      }
    } catch (_) {}
    return {
      available: true,
      today: today,
      evening: { archived: archived, done: done.length, pending: pending.length, focusMin: focusSum.minutes, focusCount: focusSum.count },
      focusToday: focusRecs,
      timeline: { count: tlArr.length, items: tlItems },
      report: rp
    };
  }
  function locateReviewRecord(kind, id, trigger) {
    id = String(id || '');
    if (!id) return false;
    if (kind === 'timeline') {
      openTimelineModal(trigger, { locateId: id });
      return true;
    }
    if (kind === 'report') { openReportModal(trigger); return true; }
    if (kind === 'focus') {
      try {
        if (typeof window.__wrAppRefresh === 'function') window.__wrAppRefresh('review');
        var el = document.querySelector('#view-review [data-review-focus-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
        if (!el) return false;
        if (el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        var prev = document.querySelectorAll('#view-review .review-focus-item.is-located');
        for (var i = 0; i < prev.length; i++) prev[i].classList.remove('is-located');
        el.classList.add('is-located');
        try { el.focus({ preventScroll: true }); } catch (_) {}
        return true;
      } catch (_) { return false; }
    }
    return false;
  }
  window.__wrReviewBridge = {
    snapshot: reviewVisibilitySnapshot,
    openEvening: function (trigger) { openWorkbenchEveningModal(trigger); },
    openTimeline: function (trigger, opts) { openTimelineModal(trigger, opts); },
    openReport: function (trigger) { openReportModal(trigger); },
    locateRecord: locateReviewRecord,
    refresh: function () { wrNotifyAppRefresh(); }
  };

  /* task-009：首页「记一笔」按钮入口（app.js 委托调用），无 EC 时由 app.js 兜底提示 */
  window.__wrOpenQuickCapture = function (trigger) {
    try { return openQuickCaptureSheet(trigger || null); } catch (_) { return false; }
  };

  /* ======================================================================
     task-012 · 我的 → 反馈与建议
     - 读取 task-011 契约：POST /v1/product-feedback（requestId UUID + 幂等）
     - editing → sending → sent；草稿按账号归属保存在页内内存（关闭重开/登录返回保留）
     - 仅用户点击提交才发送；未登录先写草稿再登录；重试沿用同一 requestId
     ====================================================================== */
  var FB_APP_VERSION = '1.2';
  var FB_DRAFTS = {}; // accountKey -> draft（页内内存，关闭弹层保留；不写 localStorage）
  var fb = {
    open: false,
    state: 'editing', // editing | sending | sent
    ownerKey: '__anon__',
    account: null, // 当前展示的草稿对象
    sendSeq: 0,
    countdown: 0,
    countdownTimer: null,
    loginWatchTimer: null,
    authExpired: false,
    retryLabel: false,
    error: '',
    status: '',
    ticketId: '',
    copyMsg: '',
    trigger: null
  };

  function fbAccountKey() {
    if (!getToken()) return '__anon__';
    return String(getAuthEmail() || 'account').trim().toLowerCase() || 'account';
  }
  function fbNewDraft() {
    return { category: 'suggestion', message: '', steps: '', expected: '', actual: '', attach: false, pending: null };
  }
  function fbNormalizeDraft(d) {
    var base = fbNewDraft();
    if (!d || typeof d !== 'object') return base;
    base.category = (d.category === 'bug' || d.category === 'other') ? d.category : 'suggestion';
    base.message = String(d.message || '');
    base.steps = String(d.steps || '');
    base.expected = String(d.expected || '');
    base.actual = String(d.actual || '');
    base.attach = d.attach === true;
    base.pending = (d.pending && typeof d.pending === 'object' && d.pending.requestId) ? d.pending : null;
    return base;
  }
  function fbSaveCurrent() {
    if (fb.account && fb.ownerKey) FB_DRAFTS[fb.ownerKey] = fb.account;
  }
  function fbLoadFor(key) {
    fbSaveCurrent();
    fb.ownerKey = key;
    fb.account = fbNormalizeDraft(FB_DRAFTS[key] || fbNewDraft());
    FB_DRAFTS[key] = fb.account;
  }
  function fbDraftHasContent(d) {
    if (!d) return false;
    return !!(String(d.message || '').trim() || String(d.steps || '').trim() || String(d.expected || '').trim() || String(d.actual || '').trim() || d.attach);
  }
  function fbPlatform() {
    try {
      if (window.Capacitor && typeof window.Capacitor.getPlatform === 'function') {
        var cp = String(window.Capacitor.getPlatform() || '').toLowerCase();
        if (cp === 'android' || cp === 'ios' || cp === 'web') return cp;
      }
    } catch (_) {}
    try {
      var ua = navigator.userAgent || '';
      if (/Android/i.test(ua)) return 'android';
      if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
      if (/Windows/i.test(ua)) return 'windows';
      if (/Mac OS X|Macintosh/i.test(ua)) return 'macos';
      if (/Linux/i.test(ua)) return 'linux';
    } catch (_) {}
    return 'web';
  }
  function fbPageId() {
    var allowed = { today: 1, ai: 1, modules: 1, settings: 1, workbench: 1, review: 1, other: 1 };
    var tab = '';
    try {
      var el = document.querySelector('.dock-item.active[data-tab]');
      tab = el ? String(el.getAttribute('data-tab') || '') : '';
    } catch (_) {}
    return allowed[tab] ? tab : 'other';
  }
  function fbPageLabel(id) {
    var map = { today: '今天', ai: '小智', modules: '模块', settings: '我的', workbench: '工作台', review: '回顾', other: '其他页面' };
    return (map[id] || id) + '（' + id + '）';
  }
  function fbContextObj() {
    return { appVersion: FB_APP_VERSION, pageId: fbPageId(), platform: fbPlatform() };
  }
  function fbUuid() {
    try { if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID(); } catch (_) {}
    var b = new Uint8Array(16);
    try {
      if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(b);
      else for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    } catch (_) { for (var j = 0; j < 16; j++) b[j] = Math.floor(Math.random() * 256); }
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var h = [];
    for (var k = 0; k < 16; k++) h.push((b[k] < 16 ? '0' : '') + b[k].toString(16));
    return h[0] + h[1] + h[2] + h[3] + '-' + h[4] + h[5] + '-' + h[6] + h[7] + '-' + h[8] + h[9] + '-' + h[10] + h[11] + h[12] + h[13] + h[14] + h[15];
  }
  function fbReadForm() {
    var a = fb.account;
    var msg = document.getElementById('wr-fb-message');
    if (msg) a.message = String(msg.value || '');
    var st = document.getElementById('wr-fb-steps'); if (st) a.steps = String(st.value || '');
    var ex = document.getElementById('wr-fb-expected'); if (ex) a.expected = String(ex.value || '');
    var ac = document.getElementById('wr-fb-actual'); if (ac) a.actual = String(ac.value || '');
    var at = document.getElementById('wr-fb-attach'); if (at) a.attach = !!at.checked;
    return a;
  }
  function fbPayload(a, requestId) {
    var p = { requestId: requestId, category: a.category, message: String(a.message || '').trim() };
    if (a.category === 'bug') {
      var steps = String(a.steps || '').trim();
      var expected = String(a.expected || '').trim();
      var actual = String(a.actual || '').trim();
      if (steps) p.steps = steps;
      if (expected) p.expected = expected;
      if (actual) p.actual = actual;
    }
    if (a.attach) p.context = fbContextObj();
    return p;
  }
  function fbContentKey(a) {
    var p = fbPayload(a, '');
    return JSON.stringify([p.category, p.message, p.steps || '', p.expected || '', p.actual || '', p.context ? p.context.appVersion : '', p.context ? p.context.pageId : '', p.context ? p.context.platform : '']);
  }
  function fbEnsureRequestId(a) {
    var key = fbContentKey(a);
    if (!a.pending || a.pending.accountKey !== fb.ownerKey || a.pending.contentKey !== key) {
      a.pending = { requestId: fbUuid(), accountKey: fb.ownerKey, contentKey: key };
    }
    return a.pending.requestId;
  }
  function fbValidate(a) {
    var errs = {};
    var msgLen = String(a.message || '').trim().length;
    if (msgLen < 10) errs.message = '正文至少 10 个字（当前 ' + msgLen + ' 字）';
    else if (msgLen > 1500) errs.message = '正文最多 1500 字（当前 ' + msgLen + ' 字）';
    if (a.category === 'bug') {
      if (String(a.steps || '').trim().length > 800) errs.steps = '复现步骤最多 800 字（当前 ' + String(a.steps || '').trim().length + ' 字）';
      if (String(a.expected || '').trim().length > 300) errs.expected = '“你预期发生什么”最多 300 字（当前 ' + String(a.expected || '').trim().length + ' 字）';
      if (String(a.actual || '').trim().length > 300) errs.actual = '“实际发生什么”最多 300 字（当前 ' + String(a.actual || '').trim().length + ' 字）';
    }
    return { ok: Object.keys(errs).length === 0, errors: errs };
  }

  function fbSyncFieldState() {
    var a = fb.account;
    if (!a) return { ok: true, errors: {} };
    var hasInput = !!document.getElementById('wr-fb-message');
    if (hasInput) fbReadForm();
    var v = fbValidate(a);
    function setTxt(id, text) { var el = document.getElementById(id); if (el) el.textContent = text; }
    function setErr(id, text) {
      var el = document.getElementById(id);
      if (el) el.textContent = text || '';
    }
    setTxt('wr-fb-msg-count', String(String(a.message || '').trim().length) + ' / 1500 字 · 至少 10 字');
    setErr('wr-fb-msg-err', v.errors.message || '');
    var msgEl = document.getElementById('wr-fb-message');
    if (msgEl) {
      if (v.errors.message) msgEl.setAttribute('aria-invalid', 'true'); else msgEl.removeAttribute('aria-invalid');
    }
    setTxt('wr-fb-steps-count', String(String(a.steps || '').trim().length) + ' / 800 字');
    setErr('wr-fb-steps-err', v.errors.steps || '');
    setTxt('wr-fb-expected-count', String(String(a.expected || '').trim().length) + ' / 300 字');
    setErr('wr-fb-expected-err', v.errors.expected || '');
    setTxt('wr-fb-actual-count', String(String(a.actual || '').trim().length) + ' / 300 字');
    setErr('wr-fb-actual-err', v.errors.actual || '');
    // 分类展示与复现字段显隐（输入值保留在草稿里）
    var catBtns = document.querySelectorAll('#wr-fb-cats [data-fb-cat]');
    for (var i = 0; i < catBtns.length; i++) {
      var on = catBtns[i].getAttribute('data-fb-cat') === a.category;
      catBtns[i].setAttribute('aria-checked', on ? 'true' : 'false');
      catBtns[i].classList.toggle('active', on);
    }
    var bugBox = document.getElementById('wr-fb-bug-fields');
    if (bugBox) bugBox.hidden = a.category !== 'bug';
    var ta = document.getElementById('wr-fb-message');
    if (ta) {
      var ph = a.category === 'bug' ? '遇到了什么问题？' : (a.category === 'other' ? '想告诉我们什么？' : '你希望改进什么？');
      if (ta.getAttribute('placeholder') !== ph) ta.setAttribute('placeholder', ph);
    }
    var vis = document.getElementById('wr-fb-ctx-preview');
    if (vis) vis.hidden = !a.attach;
    var btn = document.getElementById('wr-fb-submit');
    if (btn) {
      var bstate = fbButtonState();
      btn.disabled = !!bstate.disabled;
      btn.textContent = bstate.label;
      btn.classList.toggle('accent', !bstate.disabled);
    }
    return v;
  }
  function fbButtonState() {
    if (fb.state === 'sending') return { label: '发送中…', disabled: true };
    if (fb.countdown > 0) return { label: '请等待 ' + fb.countdown + ' 秒后重试', disabled: true };
    if (!getToken()) return { label: '登录后发送', disabled: false };
    if (fb.authExpired) return { label: '重新登录', disabled: false };
    if (fb.retryLabel) return { label: '重试', disabled: false };
    return { label: '发送反馈', disabled: false };
  }
  function fbSetStatus(msg, isError) {
    fb.status = msg || '';
    fb.error = isError ? (msg || '') : fb.error;
    var st = document.getElementById('wr-fb-form-status');
    var er = document.getElementById('wr-fb-form-error');
    if (st) st.textContent = isError ? '' : (msg || '');
    if (er) er.textContent = isError ? (msg || '') : (fb.error || '');
  }
  function fbClearMessages() {
    fb.error = ''; fb.status = ''; fb.retryLabel = false;
    var st = document.getElementById('wr-fb-form-status'); if (st) st.textContent = '';
    var er = document.getElementById('wr-fb-form-error'); if (er) er.textContent = '';
  }

  function fbEnsureMask() {
    var mask = document.getElementById('wr-fb-mask');
    if (mask) return mask;
    mask = document.createElement('div');
    mask.id = 'wr-fb-mask';
    mask.className = 'wr-fb-mask';
    mask.innerHTML =
      '<div class="glass-card wr-fb-card" id="wr-fb-card" role="dialog" aria-modal="true" aria-labelledby="wr-fb-title" tabindex="-1">' +
        '<div class="wr-auth-head wr-fb-head">' +
          '<div><div class="wr-auth-title" id="wr-fb-title">反馈与建议</div><div class="wr-auth-sub" id="wr-fb-sub">把你的想法或遇到的问题直接告诉开发者</div></div>' +
          '<button type="button" class="wr-auth-close" id="wr-fb-close" aria-label="关闭反馈与建议">×</button>' +
        '</div>' +
        '<div class="wr-fb-body" id="wr-fb-body"></div>' +
      '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) fbClose(); });
    return mask;
  }

  function fbEditingHtml() {
    var a = fb.account;
    var ctx = fbContextObj();
    function catBtn(id, label) {
      var on = a.category === id;
      return '<button type="button" class="wr-fb-cat' + (on ? ' active' : '') + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" data-fb-cat="' + id + '">' + wrEsc(label) + '</button>';
    }
    return '' +
      '<form id="wr-fb-form" novalidate>' +
        '<div class="wr-fb-field">' +
          '<div class="wr-fb-label" id="wr-fb-cat-label">分类</div>' +
          '<div class="wr-fb-cats" id="wr-fb-cats" role="radiogroup" aria-labelledby="wr-fb-cat-label">' +
            catBtn('suggestion', '功能建议') + catBtn('bug', '遇到问题') + catBtn('other', '其他') +
          '</div>' +
        '</div>' +
        '<div class="wr-fb-field">' +
          '<label class="wr-fb-label" for="wr-fb-message">反馈内容</label>' +
          '<textarea id="wr-fb-message" class="wr-fb-textarea" rows="5" maxlength="1500" placeholder="' + (a.category === 'bug' ? '遇到了什么问题？' : (a.category === 'other' ? '想告诉我们什么？' : '你希望改进什么？')) + '" aria-describedby="wr-fb-msg-count wr-fb-msg-err">' + wrEsc(a.message) + '</textarea>' +
          '<div class="wr-fb-meta"><span id="wr-fb-msg-count"></span><span id="wr-fb-msg-err" class="wr-fb-err" role="alert"></span></div>' +
        '</div>' +
        '<div class="wr-fb-bug-fields" id="wr-fb-bug-fields"' + (a.category === 'bug' ? '' : ' hidden') + '>' +
          '<div class="wr-fb-field">' +
            '<label class="wr-fb-label" for="wr-fb-steps">复现步骤（可选）</label>' +
            '<textarea id="wr-fb-steps" class="wr-fb-textarea" rows="2" maxlength="800" placeholder="例如：打开回顾页 → 下滑 → 点返回" aria-describedby="wr-fb-steps-count wr-fb-steps-err">' + wrEsc(a.steps) + '</textarea>' +
            '<div class="wr-fb-meta"><span id="wr-fb-steps-count"></span><span id="wr-fb-steps-err" class="wr-fb-err" role="alert"></span></div>' +
          '</div>' +
          '<div class="wr-fb-field">' +
            '<label class="wr-fb-label" for="wr-fb-expected">你预期发生什么（可选）</label>' +
            '<input id="wr-fb-expected" class="wr-fb-input" type="text" maxlength="300" placeholder="原本应该怎样" aria-describedby="wr-fb-expected-count wr-fb-expected-err" value="' + wrEsc(a.expected) + '">' +
            '<div class="wr-fb-meta"><span id="wr-fb-expected-count"></span><span id="wr-fb-expected-err" class="wr-fb-err" role="alert"></span></div>' +
          '</div>' +
          '<div class="wr-fb-field">' +
            '<label class="wr-fb-label" for="wr-fb-actual">实际发生什么（可选）</label>' +
            '<input id="wr-fb-actual" class="wr-fb-input" type="text" maxlength="300" placeholder="实际看到了什么" aria-describedby="wr-fb-actual-count wr-fb-actual-err" value="' + wrEsc(a.actual) + '">' +
            '<div class="wr-fb-meta"><span id="wr-fb-actual-count"></span><span id="wr-fb-actual-err" class="wr-fb-err" role="alert"></span></div>' +
          '</div>' +
        '</div>' +
        '<label class="wr-fb-check" for="wr-fb-attach"><input type="checkbox" id="wr-fb-attach"' + (a.attach ? ' checked' : '') + '> 附上应用版本和当前页面（可选，默认不附带）</label>' +
        '<div class="wr-fb-hint">仅勾选后附带应用版本、当前页面、平台三项；不会附带你的记录、聊天、账号或设备标识。</div>' +
        '<div class="wr-fb-ctx-preview" id="wr-fb-ctx-preview"' + (a.attach ? '' : ' hidden') + '>' +
          '<div class="wr-fb-ctx-title">将随反馈附带以下信息，帮助开发者定位问题：</div>' +
          '<ul class="wr-fb-ctx-list">' +
            '<li>应用版本：<b>' + wrEsc(ctx.appVersion) + '</b></li>' +
            '<li>当前页面：<b>' + wrEsc(fbPageLabel(ctx.pageId)) + '</b></li>' +
            '<li>平台：<b>' + wrEsc(ctx.platform) + '</b></li>' +
          '</ul>' +
          '<div class="wr-fb-hint">仅以上三项；不会附带你的记录、聊天、账号或设备标识。</div>' +
        '</div>' +
        '<div class="wr-fb-form-status" id="wr-fb-form-status" role="status" aria-live="polite">' + wrEsc(fb.status || '') + '</div>' +
        '<div class="wr-fb-form-error" id="wr-fb-form-error" role="alert">' + wrEsc(fb.error || '') + '</div>' +
        '<div class="wr-fb-actions">' +
          '<button type="submit" class="glass-btn accent wr-fb-submit" id="wr-fb-submit">发送反馈</button>' +
        '</div>' +
        '<div class="wr-fb-foot-note">只有你点击发送才会提交；草稿保存在当前页面，关闭后重开仍可继续。</div>' +
      '</form>';
  }

  function fbSentHtml() {
    return '' +
      '<div class="wr-fb-sent" id="wr-fb-sent">' +
        '<div class="wr-fb-sent-icon" aria-hidden="true">✓</div>' +
        '<div class="wr-fb-sent-title" role="status" aria-live="polite">已发送</div>' +
        '<div class="wr-fb-sent-sub">感谢你的反馈！请保留反馈编号，开发者可凭编号查阅。</div>' +
        '<label class="wr-fb-label" for="wr-fb-ticket">反馈编号</label>' +
        '<input id="wr-fb-ticket" class="wr-fb-ticket" type="text" readonly value="' + wrEsc(fb.ticketId) + '" aria-label="反馈编号">' +
        '<div class="wr-fb-sent-status" id="wr-fb-copy-status" role="status" aria-live="polite">' + wrEsc(fb.copyMsg || '') + '</div>' +
        '<div class="wr-fb-actions wr-fb-sent-actions">' +
          '<button type="button" class="glass-btn wr-fb-submit" id="wr-fb-copy">复制编号</button>' +
          '<button type="button" class="glass-btn accent wr-fb-submit" id="wr-fb-done" data-fb-autofocus>完成</button>' +
        '</div>' +
      '</div>';
  }

  function fbRenderBody(focusSel) {
    var mask = fbEnsureMask();
    var body = mask.querySelector('#wr-fb-body');
    if (!body) return;
    var sub = mask.querySelector('#wr-fb-sub');
    if (sub) {
      sub.textContent = fb.state === 'sent'
        ? '已成功发送给开发者'
        : (getToken() ? '已登录：' + (getAuthEmail() || '当前账号') : '未登录也可以先写，登录后再发送');
    }
    body.innerHTML = fb.state === 'sent' ? fbSentHtml() : fbEditingHtml();
    if (fb.state !== 'sent') {
      bindFbForm(mask);
      fbSyncFieldState();
    } else {
      bindFbSent(mask);
    }
    if (focusSel) {
      setTimeout(function () {
        var el = mask.querySelector(focusSel);
        if (el) { try { el.focus({ preventScroll: true }); } catch (_) {} }
      }, 30);
    }
  }

  function bindFbForm(mask) {
    var form = mask.querySelector('#wr-fb-form');
    if (!form) return;
    form.addEventListener('submit', function (e) { e.preventDefault(); fbSubmit(); });
    var cats = mask.querySelector('#wr-fb-cats');
    if (cats) {
      cats.addEventListener('click', function (e) {
        var b = e.target.closest('[data-fb-cat]');
        if (!b) return;
        e.preventDefault();
        fbReadForm();
        fb.account.category = b.getAttribute('data-fb-cat');
        FB_DRAFTS[fb.ownerKey] = fb.account;
        fb.status = ''; fb.error = '';
        fbSyncFieldState();
        var st = mask.querySelector('#wr-fb-form-status'); if (st) st.textContent = '';
        var er = mask.querySelector('#wr-fb-form-error'); if (er) er.textContent = '';
        if (fb.account.category === 'bug') {
          var steps = mask.querySelector('#wr-fb-steps');
          if (steps && !steps.value) { try { steps.focus(); } catch (_) {} }
        }
      });
    }
    var onInput = function () {
      fbReadForm();
      FB_DRAFTS[fb.ownerKey] = fb.account;
      // 修改内容后清除旧错误/重试文案，下一次发送会分配新 requestId（由 fbEnsureRequestId 判断内容）
      if (fb.retryLabel) { fb.retryLabel = false; }
      fbSyncFieldState();
    };
    ['wr-fb-message', 'wr-fb-steps', 'wr-fb-expected', 'wr-fb-actual'].forEach(function (id) {
      var el = mask.querySelector('#' + id);
      if (el) el.addEventListener('input', onInput);
    });
    var attach = mask.querySelector('#wr-fb-attach');
    if (attach) attach.addEventListener('change', function () { fbReadForm(); fbSyncFieldState(); });
    mask.querySelector('#wr-fb-close').onclick = function (e) { e.preventDefault(); fbClose(); };
  }

  function bindFbSent(mask) {
    mask.querySelector('#wr-fb-close').onclick = function (e) { e.preventDefault(); fbClose(); };
    var cp = mask.querySelector('#wr-fb-copy');
    if (cp) cp.addEventListener('click', function (e) { e.preventDefault(); fbCopyTicket(); });
    var dn = mask.querySelector('#wr-fb-done');
    if (dn) dn.addEventListener('click', function (e) { e.preventDefault(); fbDone(); });
  }

  function fbCopyTicket() {
    var id = fb.ticketId;
    var statusEl = document.getElementById('wr-fb-copy-status');
    function ok() { fb.copyMsg = '编号已复制'; if (statusEl) statusEl.textContent = fb.copyMsg; }
    function fail() {
      fb.copyMsg = '复制失败，请选中编号后手动复制';
      if (statusEl) statusEl.textContent = fb.copyMsg;
      try {
        var inp = document.getElementById('wr-fb-ticket');
        if (inp) { inp.focus(); inp.select(); }
      } catch (_) {}
    }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(id).then(ok).catch(function () {
          try {
            var inp = document.getElementById('wr-fb-ticket');
            if (inp) { inp.focus(); inp.select(); }
            var done = document.execCommand && document.execCommand('copy');
            if (done) ok(); else fail();
          } catch (_) { fail(); }
        });
      } else fail();
    } catch (_) { fail(); }
  }

  function fbDone() {
    // 成功后恢复初始状态，可提交另一份反馈
    var owner = fb.ownerKey;
    fb.account = fbNewDraft();
    FB_DRAFTS[owner] = fb.account;
    fb.state = 'editing';
    fb.ticketId = '';
    fb.copyMsg = '';
    fb.authExpired = false;
    fb.retryLabel = false;
    fb.countdown = 0;
    fb.error = ''; fb.status = '';
    fb.ownerKey = owner;
    fbClose(true);
    wrToast('感谢你的反馈');
  }

  function fbOpen(trigger) {
    if (fb.open) return;
    fb.open = true;
    fb.trigger = trigger || document.getElementById('wr-setting-feedback') || document.activeElement;
    fb.state = 'editing';
    fb.authExpired = false;
    fb.retryLabel = false;
    fb.error = ''; fb.status = ''; fb.ticketId = ''; fb.copyMsg = '';
    fb.countdown = 0;
    if (fb.countdownTimer) { clearInterval(fb.countdownTimer); fb.countdownTimer = null; }
    fbLoadFor(fbAccountKey());
    var mask = fbEnsureMask();
    fbRenderBody('#wr-fb-message');
    try { var card = mask.querySelector('#wr-fb-card'); if (card) card.focus({ preventScroll: true }); } catch (_) {}
  }

  function fbClose(skipSave) {
    if (!fb.open) return;
    if (!skipSave) fbSaveCurrent();
    fb.open = false;
    fb.state = 'editing';
    if (fb.countdownTimer) { clearInterval(fb.countdownTimer); fb.countdownTimer = null; }
    if (fb.loginWatchTimer) { clearInterval(fb.loginWatchTimer); fb.loginWatchTimer = null; }
    fb.sendSeq++;
    var mask = document.getElementById('wr-fb-mask');
    if (mask) mask.remove();
    var back = fb.trigger;
    fb.trigger = null;
    try {
      if (back && back.isConnected && typeof back.focus === 'function') {
        if (!back.matches('button, a[href], input, select, textarea, summary, [tabindex]')) back.setAttribute('tabindex', '-1');
        back.focus({ preventScroll: true });
      } else {
        var row = document.getElementById('wr-setting-feedback');
        if (row) { if (!row.matches('button, a[href], input, select, textarea, summary, [tabindex]')) row.setAttribute('tabindex', '-1'); row.focus({ preventScroll: true }); }
      }
    } catch (_) {}
  }

  function fbStartLoginWatch() {
    if (fb.loginWatchTimer) clearInterval(fb.loginWatchTimer);
    var tries = 0, sawAuth = false, closedCount = 0;
    fb.loginWatchTimer = setInterval(function () {
      tries++;
      if (!fb.open) { clearInterval(fb.loginWatchTimer); fb.loginWatchTimer = null; return; }
      var authOpen = !!document.getElementById('wr-auth-mask');
      if (authOpen) { sawAuth = true; closedCount = 0; return; }
      if (sawAuth) closedCount++;
      if (getToken() && sawAuth && closedCount >= 1) {
        clearInterval(fb.loginWatchTimer); fb.loginWatchTimer = null;
        fbAfterAuthChange();
        return;
      }
      if (sawAuth && closedCount >= 3) {
        clearInterval(fb.loginWatchTimer); fb.loginWatchTimer = null;
        fbAfterAuthCancel();
        return;
      }
      if (tries > 600) { clearInterval(fb.loginWatchTimer); fb.loginWatchTimer = null; }
    }, 200);
  }
  function fbAfterAuthChange() {
    if (!fb.open) return;
    fbSaveCurrent();
    var newKey = fbAccountKey();
    var oldKey = fb.ownerKey;
    if (newKey === '__anon__') {
      // 仍未登录（不应发生）
      fb.authExpired = false;
      fb.authExpired = false;
      fbRenderBody('#wr-fb-submit');
      return;
    }
    if (newKey !== oldKey) {
      // 匿名草稿 → 登录账号：把用户刚写的内容交给该账号（仅当目标账号没有自己的草稿）
      if (oldKey === '__anon__' && fbDraftHasContent(fb.account) && !FB_DRAFTS[newKey]) {
        FB_DRAFTS[newKey] = fb.account;
        if (fb.account.pending && fb.account.pending.accountKey !== newKey) fb.account.pending = null;
        delete FB_DRAFTS[oldKey];
      }
      fb.ownerKey = newKey;
      fb.account = fbNormalizeDraft(FB_DRAFTS[newKey] || fbNewDraft());
      FB_DRAFTS[newKey] = fb.account;
    }
    fb.authExpired = false;
    fb.retryLabel = false;
    fb.error = ''; fb.status = '';
    fbRenderBody(fb.account.message ? '#wr-fb-submit' : '#wr-fb-message');
  }
  function fbAfterAuthCancel() {
    if (!fb.open) return;
    fb.authExpired = false;
    fbRenderBody('#wr-fb-submit');
  }

  async function fbSubmit() {
    if (!fb.open || fb.state === 'sending' || fb.state === 'sent') return;
    if (fb.countdown > 0) return;
    // 账号若在外部变化，先切换到当前账号的草稿，避免把旧账号内容发到新账号
    var curKey = fbAccountKey();
    if (curKey !== fb.ownerKey) {
      if (fb.authExpired) {
        // 401 后重新登录了另一个账号：旧账号草稿保留归属
        fbSaveCurrent();
        fb.ownerKey = curKey;
        fb.account = fbNormalizeDraft(FB_DRAFTS[curKey] || fbNewDraft());
        FB_DRAFTS[curKey] = fb.account;
        fb.authExpired = false;
        fbRenderBody('#wr-fb-message');
        return;
      }
      fbLoadFor(curKey);
      fbRenderBody('#wr-fb-message');
      return;
    }
    fbReadForm();
    FB_DRAFTS[fb.ownerKey] = fb.account;
    if (!getToken()) {
      fbSaveCurrent();
      if (typeof openAuthModal === 'function') openAuthModal('login');
      fbStartLoginWatch();
      return;
    }
    if (fb.authExpired) {
      fbSaveCurrent();
      if (typeof openAuthModal === 'function') openAuthModal('login');
      fbStartLoginWatch();
      return;
    }
    var v = fbValidate(fb.account);
    if (!v.ok) {
      fbSyncFieldState();
      var firstErr = v.errors.message ? 'wr-fb-message' : (v.errors.steps ? 'wr-fb-steps' : (v.errors.expected ? 'wr-fb-expected' : 'wr-fb-actual'));
      var fe = document.getElementById('wr-fb-form-error');
      if (fe) fe.textContent = '请先修正上面的提示再发送';
      var fel = document.getElementById(firstErr);
      if (fel) { try { fel.focus(); } catch (_) {} }
      return;
    }
    var requestId = fbEnsureRequestId(fb.account);
    FB_DRAFTS[fb.ownerKey] = fb.account;
    var payload = fbPayload(fb.account, requestId);
    var seq = ++fb.sendSeq;
    var owner = fb.ownerKey;
    fb.state = 'sending';
    fb.error = ''; fb.status = '正在发送…'; fb.retryLabel = false;
    fbSyncFieldState();
    var stEl = document.getElementById('wr-fb-form-status'); if (stEl) stEl.textContent = '正在发送…';
    var erEl = document.getElementById('wr-fb-form-error'); if (erEl) erEl.textContent = '';
    var controller = null, timer = null;
    var fbTimeoutMs = Number(window.__wrFbTimeoutMs) > 0 ? Number(window.__wrFbTimeoutMs) : 12000;
    try {
      controller = new AbortController();
      timer = setTimeout(function () { try { controller.abort(); } catch (_) {} }, fbTimeoutMs);
    } catch (_) {}
    var data = null, err = null;
    try {
      data = await apiFetch('/v1/product-feedback', { method: 'POST', body: payload, signal: controller ? controller.signal : undefined });
    } catch (e) {
      err = e || new Error('send failed');
    } finally {
      if (timer) clearTimeout(timer);
    }
    // 晚到响应保护：关闭弹层 / 切换账号 / 已有更新的发送请求时忽略
    if (seq !== fb.sendSeq) return;
    if (!fb.open) return;
    if (fbAccountKey() !== owner) {
      // 旧账号响应不能覆盖当前账号表单，也不能把结果记成新账号已提交
      if (err) { /* ignore */ }
      return;
    }
    fb.state = 'editing';
    if (!err && data && data.ticketId) {
      fb.ticketId = String(data.ticketId);
      fb.copyMsg = '';
      fb.error = ''; fb.status = '';
      fb.state = 'sent';
      // 成功后清空该账号草稿对象本身（避免关闭/重开时旧草稿被重新保存回来）
      fb.account = fbNewDraft();
      FB_DRAFTS[owner] = fb.account;
      fbRenderBody('#wr-fb-done');
      return;
    }
    var status = err && err.status ? err.status : 0;
    var name = err && err.name ? String(err.name) : '';
    if (status === 401) {
      fb.authExpired = true;
      fb.retryLabel = false;
      fbCopyFieldErrors(fb.account);
      fbSyncFieldState();
      fbSetStatus('登录已过期，请重新登录后继续发送（草稿已保留）', true);
    } else if (status === 429) {
      var sec = Math.max(1, Number(err.retryAfterSeconds) || 60);
      fbStartCountdown(sec);
      fbSyncFieldState();
      fbSetStatus('操作太频繁，请 ' + sec + ' 秒后再试（草稿已保留）', true);
    } else if (status === 409) {
      fb.account.pending = null;
      fb.retryLabel = false;
      fbSyncFieldState();
      fbSetStatus('这条请求此前已提交过不同内容，请修改正文后重试', true);
    } else if (status === 400) {
      fb.retryLabel = false;
      fbSyncFieldState();
      fbSetStatus((err && err.message) || '提交内容未通过校验，请检查后重试', true);
    } else if (status === 503 || status >= 500) {
      fb.retryLabel = true;
      fbSyncFieldState();
      fbSetStatus(status === 503 ? '服务暂时不可用，已保留草稿，请稍后重试' : '服务返回异常，已保留草稿，请稍后重试', true);
    } else if (name === 'AbortError' || !status) {
      fb.retryLabel = true;
      fbSyncFieldState();
      fbSetStatus('发送失败，请稍后重试（草稿已保留）', true);
    } else {
      fb.retryLabel = true;
      fbSyncFieldState();
      fbSetStatus(friendlyError(err, '发送失败，请稍后重试') + '（草稿已保留）', true);
    }
  }
  function fbCopyFieldErrors(a) {
    var v = fbValidate(a);
    var fe = document.getElementById('wr-fb-form-error');
    if (fe && v.ok) fe.textContent = '';
  }
  function fbStartCountdown(sec) {
    if (fb.countdownTimer) clearInterval(fb.countdownTimer);
    fb.countdown = sec;
    var tick = function () {
      if (!fb.open) { if (fb.countdownTimer) clearInterval(fb.countdownTimer); fb.countdownTimer = null; return; }
      fb.countdown = Math.max(0, fb.countdown - 1);
      var er = document.getElementById('wr-fb-form-error');
      if (fb.countdown > 0) {
        if (er) er.textContent = '操作太频繁，请 ' + fb.countdown + ' 秒后再试（草稿已保留）';
        var btn = document.getElementById('wr-fb-submit');
        if (btn) { btn.disabled = true; btn.textContent = '请等待 ' + fb.countdown + ' 秒后重试'; btn.classList.remove('accent'); }
      } else {
        clearInterval(fb.countdownTimer); fb.countdownTimer = null;
        fb.retryLabel = true;
        if (er) er.textContent = '等待结束，可以再次发送（沿用同一请求编号）';
        fbSyncFieldState();
      }
    };
    fb.countdownTimer = setInterval(tick, 1000);
  }

  // 表单键盘：Esc 关闭、Tab 焦点陷阱、分类单选用左右方向键切换
  window.addEventListener('keydown', function (e) {
    if (!fb.open) return;
    var key = e.key;
    if (key === 'Escape' || key === 'Esc') {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      fbClose();
      return;
    }
    if (key === 'Tab') {
      var card = document.getElementById('wr-fb-card');
      if (!card) return;
      var nodes = Array.prototype.slice.call(card.querySelectorAll('button:not([disabled]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(function (n) {
        return n.offsetParent !== null || n.getClientRects().length;
      });
      if (!nodes.length) { e.preventDefault(); return; }
      var first = nodes[0], last = nodes[nodes.length - 1];
      var active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !card.contains(active)) { e.preventDefault(); last.focus(); }
      } else {
        if (active === last || !card.contains(active)) { e.preventDefault(); first.focus(); }
      }
      return;
    }
    if ((key === 'ArrowLeft' || key === 'ArrowRight') && document.activeElement && document.activeElement.closest && document.activeElement.closest('#wr-fb-cats')) {
      e.preventDefault();
      var order = ['suggestion', 'bug', 'other'];
      var cur = order.indexOf(fb.account.category);
      var nxt = order[(cur + (key === 'ArrowRight' ? 1 : order.length - 1)) % order.length];
      var btn = document.querySelector('#wr-fb-cats [data-fb-cat="' + nxt + '"]');
      if (btn) btn.click();
      var nb = document.querySelector('#wr-fb-cats [data-fb-cat="' + nxt + '"]');
      if (nb) { try { nb.focus(); } catch (_) {} }
    }
  }, true);

  // 入口：我的 → 反馈与建议
  window.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('[data-action="open-feedback"], #wr-setting-feedback')) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      fbOpen(t.closest('#wr-setting-feedback') || t);
    }
  }, true);

  window.__wrOpenFeedback = function (trigger) { try { fbOpen(trigger || null); } catch (_) {} };
  window.__wrFeedbackDebug = function () {
    return {
      open: fb.open, state: fb.state, ownerKey: fb.ownerKey,
      draft: fb.account ? { category: fb.account.category, message: fb.account.message, steps: fb.account.steps, expected: fb.account.expected, actual: fb.account.actual, attach: fb.account.attach, pending: fb.account.pending } : null,
      drafts: Object.keys(FB_DRAFTS), ticketId: fb.ticketId, countdown: fb.countdown, authExpired: fb.authExpired, retryLabel: fb.retryLabel, error: fb.error, status: fb.status
    };
  };

  /* task-014：小智页 / 首页续接复用一句话记录草稿链路 */
  window.__wrQuickCaptureBridge = {
    open: function (trigger) { if (typeof openQuickCaptureSheet === 'function') return openQuickCaptureSheet(trigger || null); return false; },
    openWithText: function (text, trigger, opts) {
      try {
        openQuickCaptureSheet(trigger || null);
        qcState.text = String(text || '').slice(0, 500);
        qcState.inboxItemId = (opts && opts.inboxId) ? String(opts.inboxId) : '';
        qcSaveInput(qcState.text);
        qcState.error = ''; qcState.notice = ''; qcState.unsupported = '';
        qcState.version++;
        qcRender(true);
        var auto = !(opts && opts.autoGenerate === false);
        if (auto) setTimeout(function () { try { if (document.getElementById('wr-quick-capture')) qcGenerate(); } catch (_) {} }, 40);
        return true;
      } catch (_) { return false; }
    },
    close: function () { return closeQuickCaptureSheet(); },
    confirmItem: function (id) { try { qcState.inboxItemId = ''; qcConfirmItem(id); } catch (_) {} },
    confirmAll: function () { try { qcConfirmAll(); } catch (_) {} },
    confirmSelected: function () { try { qcConfirmWrite(); } catch (_) {} },
    debug: function () {
      return {
        text: qcState.text, loading: qcState.loading, error: qcState.error, notice: qcState.notice,
        unsupported: qcState.unsupported, draft: qcState.draft, lastUndo: qcState.lastUndo,
        owner: qcOwnerKey(), genSeq: qcState.genSeq, inboxItemId: qcState.inboxItemId || ''
      };
    }
  };

  /* task-010：供新手引导等既有弹层入口复用登录弹层与轻提示 */
  window.__wrOpenAuthModal = function (mode) { try { return openAuthModal(mode || 'login'); } catch (_) {} };
  window.__wrToast = function (msg) { try { wrToast(msg); } catch (_) {} };
  window.__wrIsLoggedIn = function () { return !!getToken(); };

  /* ======================================================================
     动态壁纸：四种原创分层环境场景（浮光 / 雨窗 / 星夜 / 森屿）
     - 单个 canvas，原创程序化分层素材（无外链、无视频、无依赖）
     - 默认关闭，保留用户原外观；预览不写入，应用后本机保持
     - 低功耗 / 减少动态 / 页面隐藏 / 表单聚焦时立即停止循环
     ====================================================================== */
  var DYN_WP_KEY = 'wisdom_dyn_wallpaper_v1';
  var DYN_WP_SCENES = [
    { key: 'fuguang', name: '浮光', desc: '窗格投影缓缓移过桌面' },
    { key: 'yuchuang', name: '雨窗', desc: '远处屋檐与玻璃雨痕分层' },
    { key: 'xingye', name: '星夜', desc: '山脊之上疏星慢慢漂移' },
    { key: 'senyu', name: '森屿', desc: '林间叶影随风轻摆' }
  ];
  var DYN_WP_LEVEL = { home: { speed: 1, amp: 1 }, weaker: { speed: 0.55, amp: 0.72 }, focus: { speed: 0.3, amp: 0.8 } };
  var dynWp = { prefs: null, preview: null, draft: 'fuguang', raf: 0, clock: 0, last: 0, lastEval: 0, level: 'home', w: 0, h: 0, dpr: 1, bound: false };

  function dynWpNormalizeScene(k) {
    var s = String(k || '');
    for (var i = 0; i < DYN_WP_SCENES.length; i++) if (DYN_WP_SCENES[i].key === s) return s;
    return 'fuguang';
  }
  var DYN_WP_EXTRA = { xuejing: { key: 'xuejing', name: '雪霁', desc: '雪天静态冷色景' } };
  function dynWpSceneMeta(k) {
    var s = String(k || '');
    if (DYN_WP_EXTRA[s]) return DYN_WP_EXTRA[s];
    for (var i = 0; i < DYN_WP_SCENES.length; i++) if (DYN_WP_SCENES[i].key === s) return DYN_WP_SCENES[i];
    return DYN_WP_SCENES[0];
  }
  function dynWpSeed(k) {
    var keys = ['fuguang', 'yuchuang', 'xingye', 'senyu', 'xuejing'];
    for (var i = 0; i < keys.length; i++) if (keys[i] === k) return k;
    return 'fuguang';
  }
  function dynWpClamp(v, lo, hi, dft) { v = Number(v); if (!isFinite(v)) return dft; return Math.max(lo, Math.min(hi, v)); }
  function dynWpRand(seed) { var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function dynWpReadPrefs() {
    var p = { enabled: false, scene: 'fuguang', mode: 'manual', intensity: 0.6, speed: 1, opacity: 0.9, blur: 0, still: false, paused: false };
    try {
      var raw = localStorage.getItem(DYN_WP_KEY);
      var o = raw ? JSON.parse(raw) : null;
      if (o && typeof o === 'object') {
        p.enabled = o.enabled === true;
        p.scene = dynWpNormalizeScene(o.scene);
        p.mode = (o.mode === 'time' || o.mode === 'weather') ? o.mode : 'manual';
        p.intensity = dynWpClamp(o.intensity, 0.2, 1, 0.6);
        p.speed = dynWpClamp(o.speed, 0.4, 2.5, 1);
        p.opacity = dynWpClamp(o.opacity, 0.2, 1, 0.9);
        p.blur = dynWpClamp(o.blur, 0, 8, 0);
        p.still = o.still === true;
        p.paused = o.still === true ? false : (o.paused === true);
      }
    } catch (_) {}
    return p;
  }
  function dynWpWritePrefs(p) {
    try { localStorage.setItem(DYN_WP_KEY, JSON.stringify(p || {})); } catch (_) {}
  }
  function dynWpIsDark() {
    try {
      var b = document.body;
      return b.getAttribute('data-theme') === 'dark' || b.getAttribute('data-wr-theme') === 'xingye';
    } catch (_) { return false; }
  }

  /* ---------- 四个原创分层场景（全部相对坐标，按 w/h 自适应） ---------- */
  function dynWpDrawFuguang(ctx, w, h, t, o) {
    var dark = o.dark, a = o.amp, dusk = o.tone === 'dusk';
    var g = ctx.createLinearGradient(0, 0, w * 0.6, h);
    if (dark) { g.addColorStop(0, dusk ? '#33201a' : '#2b211c'); g.addColorStop(0.55, dusk ? '#251712' : '#1f1815'); g.addColorStop(1, dusk ? '#1a100c' : '#171210'); }
    else if (dusk) { g.addColorStop(0, '#fff0de'); g.addColorStop(0.55, '#fbdfc6'); g.addColorStop(1, '#f2c8a6'); }
    else { g.addColorStop(0, '#fff7ea'); g.addColorStop(0.55, '#f9eddb'); g.addColorStop(1, '#f1e2cc'); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // 右上角暖阳光晕（主体靠边）
    var gx = w * 0.93, gy = h * 0.06, gr = Math.max(w, h) * 0.46;
    var gl = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
    if (dark) { gl.addColorStop(0, dusk ? 'rgba(255,150,92,0.40)' : 'rgba(255,178,104,0.34)'); gl.addColorStop(0.45, dusk ? 'rgba(255,150,92,0.12)' : 'rgba(255,178,104,0.10)'); }
    else if (dusk) { gl.addColorStop(0, 'rgba(255,162,96,0.90)'); gl.addColorStop(0.45, 'rgba(255,176,118,0.36)'); }
    else { gl.addColorStop(0, 'rgba(255,204,132,0.82)'); gl.addColorStop(0.45, 'rgba(255,214,150,0.30)'); }
    gl.addColorStop(1, 'rgba(255,214,150,0)');
    ctx.fillStyle = gl; ctx.fillRect(0, 0, w, h);
    // 斜射光束（右侧为主，左侧留静）
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < 3; i++) {
      var breathe = 0.72 + 0.28 * Math.sin(t * 0.42 + i * 1.37);
      var tx = w * (1.02 - i * 0.05), ty = -h * 0.06;
      var bx1 = w * (0.50 - i * 0.11) + Math.sin(t * 0.2 + i * 0.9) * 14 * a;
      var bx2 = w * (0.64 - i * 0.11) + Math.sin(t * 0.2 + i * 0.9) * 14 * a;
      var by = h * 0.98;
      var bg = ctx.createLinearGradient(tx, ty, bx1, by);
      var al = (dark ? 0.10 : 0.20) * breathe * a;
      bg.addColorStop(0, 'rgba(255,224,166,' + al.toFixed(3) + ')');
      bg.addColorStop(1, 'rgba(255,224,166,0)');
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx + w * 0.13, ty); ctx.lineTo(bx2, by); ctx.lineTo(bx1, by); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    // 桌面（底部斜切木面）
    var deskY = h * 0.715;
    var dg = ctx.createLinearGradient(0, deskY, 0, h);
    if (dark) { dg.addColorStop(0, 'rgba(88,64,46,0.72)'); dg.addColorStop(1, 'rgba(42,31,23,0.94)'); }
    else { dg.addColorStop(0, 'rgba(224,190,146,0.62)'); dg.addColorStop(1, 'rgba(203,163,116,0.78)'); }
    ctx.fillStyle = dg;
    ctx.beginPath(); ctx.moveTo(0, deskY + h * 0.035); ctx.lineTo(w, deskY - h * 0.012); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fill();
    // 木纹（底部几道，不抢正文）
    ctx.save(); ctx.globalAlpha = dark ? 0.16 : 0.14; ctx.strokeStyle = dark ? '#c9a27a' : '#8a6038'; ctx.lineWidth = Math.max(1, h * 0.0022);
    for (var k = 0; k < 4; k++) {
      var yy = deskY + h * (0.075 + k * 0.06);
      ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(w, yy - h * 0.012); ctx.stroke();
    }
    ctx.restore();
    // 窗格投影：在桌面上缓慢来回移动
    var drift = Math.sin(t * 0.11) * 0.085 * (0.5 + a * 0.5);
    var baseX = w * (0.20 + drift);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, deskY, w, h - deskY); ctx.clip();
    ctx.translate(baseX, deskY + h * 0.015);
    ctx.transform(1, -0.02, -0.52, 0.62, 0, 0);
    var pw = w * 0.215, ph = h * 0.26, gap = w * 0.028;
    ctx.fillStyle = dark ? 'rgba(20,14,10,' + (0.30 * (0.75 + 0.25 * a)).toFixed(3) + ')' : 'rgba(120,84,48,' + (0.24 * (0.75 + 0.25 * a)).toFixed(3) + ')';
    for (var r = 0; r < 2; r++) for (var c = 0; c < 2; c++) {
      var px = c * (pw + gap), py = r * (ph + gap * 0.8);
      ctx.fillRect(px, py, pw, ph);
    }
    ctx.strokeStyle = dark ? 'rgba(20,14,10,0.28)' : 'rgba(120,84,48,0.20)';
    ctx.lineWidth = gap * 0.5;
    ctx.strokeRect(-gap * 0.5, -gap * 0.5, pw * 2 + gap * 2, ph * 2 + gap * 1.6);
    ctx.restore();
    // 中心柔和薄纱，正文区安静可读
    var veil = ctx.createLinearGradient(0, 0, 0, h);
    veil.addColorStop(0, dark ? 'rgba(20,15,12,0)' : 'rgba(255,250,240,0.10)');
    veil.addColorStop(0.6, dark ? 'rgba(22,17,13,0.22)' : 'rgba(255,248,236,0.20)');
    veil.addColorStop(1, dark ? 'rgba(16,12,9,0.05)' : 'rgba(255,248,236,0.02)');
    ctx.fillStyle = veil; ctx.fillRect(0, 0, w, h);
  }

  function dynWpDrawYuchuang(ctx, w, h, t, o) {
    var dark = o.dark, a = o.amp;
    var g = ctx.createLinearGradient(0, 0, 0, h);
    if (dark) { g.addColorStop(0, '#1b2733'); g.addColorStop(0.55, '#16212b'); g.addColorStop(1, '#101920'); }
    else { g.addColorStop(0, '#e3ecf4'); g.addColorStop(0.55, '#cfdde9'); g.addColorStop(1, '#b9cbd9'); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // 远景层：屋檐剪影（左右上角，主体靠边）
    var far = dark ? 'rgba(30,44,58,0.85)' : 'rgba(96,118,138,0.62)';
    var far2 = dark ? 'rgba(24,36,48,0.9)' : 'rgba(78,100,122,0.5)';
    ctx.fillStyle = far2;
    ctx.beginPath(); ctx.moveTo(-w * 0.02, h * 0.02); ctx.lineTo(w * 0.30, h * 0.02); ctx.lineTo(w * 0.30, h * 0.085); ctx.lineTo(w * 0.27, h * 0.085); ctx.lineTo(w * 0.245, h * 0.13); ctx.lineTo(w * 0.225, h * 0.14); ctx.lineTo(w * 0.20, h * 0.105); ctx.lineTo(-w * 0.02, h * 0.105); ctx.closePath(); ctx.fill();
    ctx.fillStyle = far;
    ctx.beginPath(); ctx.moveTo(w * 0.16, h * 0.10); ctx.lineTo(w * 0.40, h * 0.115); ctx.lineTo(w * 0.39, h * 0.20); ctx.lineTo(w * 0.16, h * 0.185); ctx.closePath(); ctx.fill();
    ctx.fillStyle = far2;
    ctx.beginPath(); ctx.moveTo(w * 1.02, h * 0.03); ctx.lineTo(w * 0.68, h * 0.03); ctx.lineTo(w * 0.68, h * 0.10); ctx.lineTo(w * 0.70, h * 0.10); ctx.lineTo(w * 0.725, h * 0.145); ctx.lineTo(w * 0.745, h * 0.155); ctx.lineTo(w * 0.77, h * 0.115); ctx.lineTo(w * 1.02, h * 0.115); ctx.closePath(); ctx.fill();
    ctx.fillStyle = far;
    ctx.beginPath(); ctx.moveTo(w * 0.60, h * 0.12); ctx.lineTo(w * 0.86, h * 0.105); ctx.lineTo(w * 0.86, h * 0.215); ctx.lineTo(w * 0.61, h * 0.20); ctx.closePath(); ctx.fill();
    // 中景层：玻璃雾化边角 + 窗框
    var fog = ctx.createRadialGradient(w * 0.5, h * 0.46, Math.min(w, h) * 0.18, w * 0.5, h * 0.46, Math.max(w, h) * 0.62);
    fog.addColorStop(0, 'rgba(255,255,255,0)');
    fog.addColorStop(1, dark ? 'rgba(180,205,225,0.10)' : 'rgba(255,255,255,0.35)');
    ctx.fillStyle = fog; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = dark ? 'rgba(12,18,24,0.55)' : 'rgba(70,92,112,0.35)';
    ctx.fillRect(0, 0, w * 0.035, h); ctx.fillRect(w * 0.965, 0, w * 0.035, h);
    ctx.fillStyle = dark ? 'rgba(12,18,24,0.4)' : 'rgba(70,92,112,0.25)';
    ctx.fillRect(0, h * 0.90, w, h * 0.10);
    // 近景层：玻璃雨珠（静态水珠 + 个别缓滑）
    for (var i = 0; i < 26; i++) {
      var rx0 = dynWpRand(i * 7.13 + 1);
      var x = rx0 < 0.5 ? rx0 * w * 0.62 : w * (0.62 + (rx0 - 0.5) * 0.76);
      var y = dynWpRand(i * 3.71 + 2) * h * 0.86;
      var rr = 1.2 + dynWpRand(i * 5.17 + 3) * 2.6;
      if (i % 5 === 0) y = ((y / (h * 0.86) + t * (0.012 + dynWpRand(i) * 0.012)) % 1) * h * 0.86;
      ctx.fillStyle = dark ? 'rgba(200,225,245,0.30)' : 'rgba(255,255,255,0.62)';
      ctx.beginPath(); ctx.ellipse(x, y, rr * 0.82, rr * 1.25, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = dark ? 'rgba(240,250,255,0.35)' : 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.ellipse(x - rr * 0.25, y - rr * 0.35, rr * 0.26, rr * 0.4, 0, 0, Math.PI * 2); ctx.fill();
    }
    // 近景层：下滑雨痕（分层更长更淡）
    for (var j = 0; j < 11; j++) {
      var sx0 = dynWpRand(j * 9.31 + 4);
      var bx = sx0 < 0.5 ? sx0 * w * 0.60 : w * (0.64 + (sx0 - 0.5) * 0.66);
      var len = h * (0.10 + dynWpRand(j * 2.9 + 5) * 0.14);
      var spd = 0.035 + dynWpRand(j * 4.3 + 6) * 0.05;
      var ph0 = dynWpRand(j * 6.7 + 7);
      var head = ((ph0 + t * spd) % 1.12) * (h * 1.12) - h * 0.06;
      var wob = Math.sin(t * 0.5 + j) * 2.4 * a;
      var lg = ctx.createLinearGradient(0, head - len, 0, head);
      lg.addColorStop(0, 'rgba(230,244,255,0)');
      lg.addColorStop(0.7, dark ? 'rgba(205,230,250,0.26)' : 'rgba(255,255,255,0.55)');
      lg.addColorStop(1, dark ? 'rgba(220,240,255,0.45)' : 'rgba(255,255,255,0.82)');
      ctx.strokeStyle = lg; ctx.lineWidth = 1.3 + dynWpRand(j * 1.7 + 8) * 1.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(bx, head - len);
      ctx.quadraticCurveTo(bx + wob, head - len * 0.5, bx + wob * 0.4, head);
      ctx.stroke();
      ctx.fillStyle = dark ? 'rgba(226,244,255,0.5)' : 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.ellipse(bx + wob * 0.4, head, 1.8, 2.4, 0, 0, Math.PI * 2); ctx.fill();
    }
    // 中心安静薄雾
    var veil = ctx.createRadialGradient(w * 0.5, h * 0.48, 0, w * 0.5, h * 0.48, Math.max(w, h) * 0.52);
    veil.addColorStop(0, dark ? 'rgba(18,28,38,0.30)' : 'rgba(235,244,251,0.40)');
    veil.addColorStop(1, 'rgba(235,244,251,0)');
    ctx.fillStyle = veil; ctx.fillRect(0, 0, w, h);
  }

  function dynWpDrawXingye(ctx, w, h, t, o) {
    var a = o.amp;
    var g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#0a1030'); g.addColorStop(0.45, '#131b46'); g.addColorStop(0.78, '#1b2450'); g.addColorStop(1, '#0d1330');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // 月牙（左上角，主体靠边）
    var mx = w * 0.10, my = h * 0.13, mr = Math.min(w, h) * 0.045;
    var mg = ctx.createRadialGradient(mx, my, 0, mx, my, mr * 4.2);
    mg.addColorStop(0, 'rgba(255,240,200,0.34)'); mg.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = mg; ctx.fillRect(mx - mr * 4.4, my - mr * 4.4, mr * 8.8, mr * 8.8);
    ctx.save(); ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.arc(mx + mr * 0.42, my - mr * 0.38, mr * 0.9, 0, Math.PI * 2, true); ctx.fillStyle = 'rgba(255,243,208,0.92)'; ctx.fill('evenodd'); ctx.restore();
    // 山脊三层（固定轮廓）
    var drawRidge = function (baseY, ampH, f1, f2, seed, fill) {
      ctx.beginPath(); ctx.moveTo(0, h);
      var step = Math.max(8, w / 64);
      for (var x = 0; x <= w; x += step) {
        var u = x / w;
        var y = baseY - ampH * (0.55 * Math.sin(u * f1 + seed) + 0.3 * Math.sin(u * f2 + seed * 1.7) + 0.15 * Math.sin(u * f2 * 2.3 + seed * 0.6));
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h); ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
    };
    drawRidge(h * 0.80, h * 0.055, 4.2, 9.5, 0.7, 'rgba(34,46,92,0.55)');
    drawRidge(h * 0.855, h * 0.045, 5.6, 12.0, 2.1, 'rgba(22,32,68,0.82)');
    drawRidge(h * 0.915, h * 0.035, 7.0, 15.0, 4.4, '#0a0f26');
    // 近山脊上的小松剪影
    ctx.fillStyle = '#070b1c';
    for (var p = 0; p < 7; p++) {
      var px = w * (0.05 + dynWpRand(p * 3.3 + 11) * 0.9);
      var pyb = h * 0.912 + dynWpRand(p * 2.1 + 5) * h * 0.02;
      var phh = h * (0.022 + dynWpRand(p * 1.3 + 2) * 0.02);
      ctx.beginPath(); ctx.moveTo(px, pyb - phh); ctx.lineTo(px + phh * 0.34, pyb); ctx.lineTo(px - phh * 0.34, pyb); ctx.closePath(); ctx.fill();
    }
    // 疏星：上半区稀疏分布，缓慢向右漂移 + 轻微闪烁
    var drift = (t * 2.4 * (0.4 + 0.6 * a)) % (w + 24);
    for (var i = 0; i < 44; i++) {
      var sx = dynWpRand(i * 12.73 + 1) * (w + 24) + drift; if (sx > w + 12) sx -= (w + 24);
      var sy = (0.04 + dynWpRand(i * 7.19 + 2) * 0.52) * h;
      var cx = Math.abs(sx / w - 0.5);
      var sz = 0.7 + dynWpRand(i * 3.91 + 3) * 1.5;
      var tw = 0.5 + 0.5 * Math.sin(t * (0.95 + dynWpRand(i * 2.3) * 0.9) + dynWpRand(i * 9.1) * 6.28);
      var al = (0.35 + 0.55 * dynWpRand(i * 5.5 + 4)) * tw * (cx < 0.22 ? 0.55 : 1) * (0.55 + 0.45 * a);
      ctx.fillStyle = 'rgba(226,236,255,' + Math.max(0, Math.min(1, al)).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(sx, sy, sz, 0, Math.PI * 2); ctx.fill();
    }
    // 远山薄雾
    var mist = ctx.createLinearGradient(0, h * 0.70, 0, h * 0.90);
    mist.addColorStop(0, 'rgba(120,140,210,0)'); mist.addColorStop(0.55, 'rgba(120,140,210,0.10)'); mist.addColorStop(1, 'rgba(120,140,210,0)');
    ctx.fillStyle = mist; ctx.fillRect(0, h * 0.70, w, h * 0.22);
  }

  function dynWpDrawSenyu(ctx, w, h, t, o) {
    var dark = o.dark, a = o.amp;
    var g = ctx.createLinearGradient(0, 0, 0, h);
    if (dark) { g.addColorStop(0, '#10201a'); g.addColorStop(0.5, '#162a21'); g.addColorStop(1, '#0d1a14'); }
    else { g.addColorStop(0, '#eef6ec'); g.addColorStop(0.5, '#dcecdf'); g.addColorStop(1, '#c9dfcf'); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // 远树干（左右边缘，柔焦）
    var trunk = dark ? 'rgba(8,18,14,0.55)' : 'rgba(74,108,86,0.30)';
    for (var i = 0; i < 6; i++) {
      var left = i < 3;
      var tx = left ? w * (0.015 + i * 0.045) : w * (0.985 - (i - 3) * 0.045);
      var tw = w * (0.018 + dynWpRand(i * 4.1 + 2) * 0.018);
      var tg = ctx.createLinearGradient(tx - tw, 0, tx + tw, 0);
      tg.addColorStop(0, 'rgba(0,0,0,0)'); tg.addColorStop(0.5, trunk); tg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = tg; ctx.fillRect(tx - tw, 0, tw * 2, h * 0.86);
    }
    // 林间薄雾
    var mist = ctx.createLinearGradient(0, h * 0.42, 0, h * 0.78);
    mist.addColorStop(0, 'rgba(255,255,255,0)'); mist.addColorStop(0.5, dark ? 'rgba(160,200,180,0.07)' : 'rgba(255,255,255,0.42)'); mist.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = mist; ctx.fillRect(0, h * 0.42, w, h * 0.36);
    // 苔地（底部）
    var gg = ctx.createLinearGradient(0, h * 0.84, 0, h);
    gg.addColorStop(0, dark ? 'rgba(14,34,24,0)' : 'rgba(120,160,126,0)'); gg.addColorStop(1, dark ? 'rgba(10,26,18,0.9)' : 'rgba(96,138,104,0.55)');
    ctx.fillStyle = gg; ctx.fillRect(0, h * 0.80, w, h * 0.20);
    // 叶影簇（近景层，轻摆）：左上、右上、左下
    var leafCluster = function (cx, cy, scale, phase, seed, flip) {
      var swayT = Math.sin(t * 0.85 + phase) * 0.055 * a;
      var swayX = Math.sin(t * 0.55 + phase * 1.3) * 7 * a * (scale / (Math.min(w, h) / 100));
      ctx.save(); ctx.translate(cx + swayX, cy + Math.sin(t * 0.63 + phase) * 2.2 * a * (scale / (Math.min(w, h) / 100))); ctx.rotate(swayT * (flip ? -1 : 1)); ctx.scale(scale, scale);
      ctx.fillStyle = dark ? 'rgba(6,20,13,0.55)' : 'rgba(34,74,48,0.32)';
      for (var l = 0; l < 6; l++) {
        var ang = -0.9 + l * 0.36 + dynWpRand(seed + l * 1.7) * 0.25;
        var len = 1 - Math.abs(l - 2.5) * 0.12;
        ctx.save(); ctx.translate(Math.cos(ang) * 46 * len + 14, Math.sin(ang) * 46 * len + 10); ctx.rotate(ang * 0.75);
        ctx.beginPath(); ctx.ellipse(0, 0, 40 * len, 15 * len, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    };
    var base = Math.min(w, h) / 100 * (w < 600 ? 0.72 : 1);
    leafCluster(w * 0.055, h * 0.07, base * 0.92, 0.4, 1.1, false);
    leafCluster(w * 0.945, h * 0.075, base * 0.86, 2.2, 4.6, true);
    leafCluster(w * 0.05, h * 0.60, base * 0.72, 3.6, 7.3, false);
    // 地面光斑（随叶影轻晃）
    for (var d = 0; d < 5; d++) {
      var dpx = w * (d < 2 ? 0.10 + d * 0.10 : 0.88 - (d - 2) * 0.055);
      var dpy = h * (0.90 + (d % 2) * 0.045);
      var ra = (dark ? 0.10 : 0.30) * (0.6 + 0.4 * Math.sin(t * 0.85 + d * 1.2 + 0.6)) * (0.5 + 0.5 * a) + 0.06;
      var rg = ctx.createRadialGradient(dpx, dpy, 0, dpx, dpy, Math.max(w, h) * 0.075);
      rg.addColorStop(0, dark ? 'rgba(190,230,190,' + ra.toFixed(3) + ')' : 'rgba(255,252,220,' + ra.toFixed(3) + ')');
      rg.addColorStop(1, 'rgba(255,252,220,0)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.ellipse(dpx, dpy, Math.max(w, h) * 0.085, h * 0.035, -0.1, 0, Math.PI * 2); ctx.fill();
    }
    // 中心柔雾，正文安静
    var veil = ctx.createRadialGradient(w * 0.5, h * 0.46, 0, w * 0.5, h * 0.46, Math.max(w, h) * 0.55);
    veil.addColorStop(0, dark ? 'rgba(12,26,19,0.34)' : 'rgba(238,247,238,0.52)');
    veil.addColorStop(1, 'rgba(238,247,238,0)');
    ctx.fillStyle = veil; ctx.fillRect(0, 0, w, h);
  }

  // 雪天：静态冷色景（不随时间参数变化，永远保持静止；用于「随天气」的雪天）
  function dynWpDrawXuejing(ctx, w, h, t, o) {
    var dark = o.dark;
    var g = ctx.createLinearGradient(0, 0, 0, h);
    if (dark) { g.addColorStop(0, '#1b2836'); g.addColorStop(0.55, '#223444'); g.addColorStop(1, '#16222e'); }
    else { g.addColorStop(0, '#e9f2f8'); g.addColorStop(0.55, '#d3e2ee'); g.addColorStop(1, '#bccfdf'); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // 远处冷光（右上角，主体靠边）
    var sx = w * 0.88, sy = h * 0.12, sr = Math.max(w, h) * 0.36;
    var sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
    sg.addColorStop(0, dark ? 'rgba(190,220,245,0.22)' : 'rgba(255,255,255,0.75)');
    sg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    // 远处雪山（两层，静态）
    var snowRidge = function (baseY, ampH, f1, f2, seed, fill) {
      ctx.beginPath(); ctx.moveTo(0, h);
      var step = Math.max(8, w / 60);
      for (var x = 0; x <= w; x += step) {
        var u = x / w;
        var y = baseY - ampH * (0.55 * Math.sin(u * f1 + seed) + 0.3 * Math.sin(u * f2 + seed * 1.6) + 0.15 * Math.sin(u * f2 * 2.1 + seed));
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h); ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
    };
    snowRidge(h * 0.76, h * 0.075, 4.6, 8.8, 1.4, dark ? 'rgba(120,150,180,0.45)' : 'rgba(255,255,255,0.55)');
    snowRidge(h * 0.86, h * 0.06, 6.2, 11.4, 3.3, dark ? 'rgba(150,180,208,0.35)' : 'rgba(236,245,252,0.9)');
    // 左右边缘的雪松剪影（静态，带积雪）
    var pine = function (cx, baseY, hh) {
      ctx.fillStyle = dark ? 'rgba(30,54,72,0.85)' : 'rgba(108,138,164,0.72)';
      for (var k = 0; k < 3; k++) {
        var top = baseY - hh * (0.55 + k * 0.24);
        var half = hh * (0.20 + k * 0.075);
        var bottom = top + hh * 0.36;
        ctx.beginPath(); ctx.moveTo(cx, top); ctx.lineTo(cx + half, bottom); ctx.lineTo(cx - half, bottom); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = dark ? 'rgba(220,236,248,0.55)' : 'rgba(255,255,255,0.92)';
      for (var j = 0; j < 3; j++) {
        var tp = baseY - hh * (0.55 + j * 0.24), hf = hh * (0.105 + j * 0.04);
        ctx.beginPath(); ctx.moveTo(cx, tp); ctx.lineTo(cx + hf, tp + hh * 0.13); ctx.lineTo(cx - hf, tp + hh * 0.13); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = dark ? 'rgba(20,38,52,0.9)' : 'rgba(96,122,146,0.6)';
      ctx.fillRect(cx - hh * 0.025, baseY - hh * 0.06, hh * 0.05, hh * 0.10);
    };
    var unit = Math.min(w, h);
    pine(w * 0.055, h * 0.97, unit * 0.30);
    pine(w * 0.115, h * 0.99, unit * 0.22);
    pine(w * 0.945, h * 0.98, unit * 0.27);
    pine(w * 0.885, h * 1.0, unit * 0.19);
    // 雪地（底部）
    var gg = ctx.createLinearGradient(0, h * 0.87, 0, h);
    gg.addColorStop(0, dark ? 'rgba(200,224,244,0.10)' : 'rgba(255,255,255,0.0)');
    gg.addColorStop(1, dark ? 'rgba(210,228,244,0.20)' : 'rgba(255,255,255,0.85)');
    ctx.fillStyle = gg; ctx.fillRect(0, h * 0.82, w, h * 0.18);
    // 中心柔光，正文安静
    var veil = ctx.createRadialGradient(w * 0.5, h * 0.46, 0, w * 0.5, h * 0.46, Math.max(w, h) * 0.55);
    veil.addColorStop(0, dark ? 'rgba(20,32,44,0.30)' : 'rgba(240,247,252,0.48)');
    veil.addColorStop(1, 'rgba(240,247,252,0)');
    ctx.fillStyle = veil; ctx.fillRect(0, 0, w, h);
  }

  function dynWpDrawScene(ctx, key, w, h, t, opts) {
    var o = { dark: opts && opts.dark != null ? !!opts.dark : dynWpIsDark(), amp: opts && opts.amp != null ? opts.amp : 1, tone: (opts && opts.tone) || '' };
    ctx.save();
    if (key === 'yuchuang') dynWpDrawYuchuang(ctx, w, h, t, o);
    else if (key === 'xingye') dynWpDrawXingye(ctx, w, h, t, o);
    else if (key === 'senyu') dynWpDrawSenyu(ctx, w, h, t, o);
    else if (key === 'xuejing') dynWpDrawXuejing(ctx, w, h, 0, o);
    else dynWpDrawFuguang(ctx, w, h, t, o);
    ctx.restore();
  }

  /* ---------- 模式解析（手动 / 随时段 / 随天气），不新增定位、轮询或第二套偏好 ---------- */
  var DYN_WP_WEATHER_TTL_MS = 3 * 3600 * 1000;
  function dynWpWeatherInfo() {
    try {
      var st = (typeof getStateSafe === 'function' ? getStateSafe() : null) || (D.loadState ? D.loadState() : null) || {};
      var w = st.weather;
      if (!w || typeof w !== 'object') return { ok: false, reason: 'missing' };
      var cond = String(w.condition == null ? '' : w.condition).trim();
      if (!cond) return { ok: false, reason: 'missing' };
      var ts = w.updatedAt || w.fetchedAt || w.syncedAt || w.ts || w.obsTime || '';
      var ms = 0;
      if (typeof ts === 'number' && isFinite(ts)) ms = ts;
      else if (typeof ts === 'string' && ts) { ms = Date.parse(ts); if (ms && ms < 1e12) ms *= 1000; }
      if (ms > 0 && (Date.now() - ms) > DYN_WP_WEATHER_TTL_MS) return { ok: false, reason: 'stale', cond: cond };
      return { ok: true, cond: cond };
    } catch (_) { return { ok: false, reason: 'error' }; }
  }
  function dynWpTimeSlot(h) {
    h = typeof h === 'number' ? h : new Date().getHours();
    if (h >= 5 && h < 9) return { scene: 'fuguang', tone: 'dawn', label: '早晨 · 浮光' };
    if (h >= 9 && h < 17) return { scene: 'senyu', tone: '', label: '白天 · 森屿' };
    if (h >= 17 && h < 20) return { scene: 'fuguang', tone: 'dusk', label: '傍晚 · 暖光' };
    return { scene: 'xingye', tone: '', label: '深夜 · 星夜' };
  }
  // 把配置（已应用偏好或草稿）解析为实际场景；不写任何存储
  function dynWpResolve(cfg) {
    cfg = cfg || {};
    var mode = cfg.mode === 'time' || cfg.mode === 'weather' ? cfg.mode : 'manual';
    if (mode === 'time') {
      var ts = dynWpTimeSlot();
      return { scene: ts.scene, tone: ts.tone, frozen: false, label: ts.label, mode: mode, fallback: false };
    }
    if (mode === 'weather') {
      var w = dynWpWeatherInfo();
      if (w.ok) {
        if (/雪/.test(w.cond)) return { scene: 'xuejing', tone: 'snow', frozen: true, label: '雪天 · 静态冷色景', mode: mode, fallback: false };
        if (/雨|雷/.test(w.cond)) return { scene: 'yuchuang', tone: 'rain', frozen: false, label: '雨天 · 雨窗', mode: mode, fallback: false };
      }
      var ts2 = dynWpTimeSlot();
      var why = w.ok ? ('天气「' + w.cond + '」无对应场景，回退时段') : (w.reason === 'stale' ? '天气已过期，回退时段' : (w.reason === 'missing' ? '天气缺失，回退时段' : '天气不可用，回退时段'));
      return { scene: ts2.scene, tone: ts2.tone, frozen: false, label: why + ' · ' + ts2.label, mode: mode, fallback: true };
    }
    var m = dynWpSceneMeta(dynWpSeed(cfg.scene));
    return { scene: m.key, tone: '', frozen: false, label: m.name, mode: 'manual', fallback: false };
  }

  /* ---------- 渲染控制器（单 canvas / 单 rAF / 可即时停止） ---------- */
  function dynWpCanvas() { return document.getElementById('wr-dynwp-canvas'); }
  function dynWpDraftFromPrefs(p) {
    p = p || dynWpReadPrefs();
    return { scene: dynWpNormalizeScene(p.scene), mode: p.mode || 'manual', intensity: dynWpClamp(p.intensity, 0.2, 1, 0.6), speed: dynWpClamp(p.speed, 0.4, 2.5, 1), opacity: dynWpClamp(p.opacity, 0.2, 1, 0.9), blur: dynWpClamp(p.blur, 0, 6, 0) };
  }
  // 当前生效的配置：预览时用草稿（不写入），否则用已应用偏好；未开启且非预览返回 null
  function dynWpActiveCfg() {
    if (dynWp.preview) return dynWp.draft || dynWpDraftFromPrefs(dynWp.prefs || dynWpReadPrefs());
    var p = dynWp.prefs || dynWpReadPrefs();
    if (!p.enabled) return null;
    // 背景选择由统一外观偏好管理：只有当前排版选择「动态壁纸」时才渲染（不覆盖已保存偏好）
    try {
      if (typeof window.__wrAppearanceDynWallpaperOn === 'function' && !window.__wrAppearanceDynWallpaperOn()) return null;
    } catch (_) {}
    return p;
  }
  function dynWpActiveResolved() {
    var cfg = dynWpActiveCfg();
    if (!cfg) return null;
    return dynWpResolve(cfg);
  }
  function dynWpCurrentScene() {
    var r = dynWpActiveResolved();
    return r ? r.scene : null;
  }
  function dynWpEnsureCanvas() {
    var c = dynWpCanvas();
    if (c) return c;
    c = document.createElement('canvas');
    c.id = 'wr-dynwp-canvas';
    c.setAttribute('aria-hidden', 'true');
    c.setAttribute('role', 'presentation');
    c.tabIndex = -1;
    // 与现有静态背景层同一层级：紧随其后、.app-shell 之前 → 不拦点击、不抢焦点
    var shell = document.querySelector('.app-shell');
    if (shell && shell.parentNode) shell.parentNode.insertBefore(c, shell);
    else document.body.appendChild(c);
    return c;
  }
  function dynWpResizeCanvas() {
    var c = dynWpCanvas(); if (!c) return;
    var w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    var dpr = Math.min(1.5, window.devicePixelRatio || 1);
    var pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
    dynWp.w = w; dynWp.h = h; dynWp.dpr = dpr;
  }
  function dynWpSetPlaying(v) {
    var c = dynWpCanvas(); if (c && c.dataset.playing !== v) c.dataset.playing = v;
  }
  function dynWpAmp() {
    var cfg = dynWpActiveCfg() || {};
    var lv = DYN_WP_LEVEL[dynWp.level] || DYN_WP_LEVEL.home;
    return lv.amp * (0.45 + 0.55 * dynWpClamp(cfg.intensity, 0, 1, 0.6));
  }
  function dynWpDrawAt(t) {
    var c = dynWpCanvas(); if (!c) return;
    var r = dynWpActiveResolved(); if (!r) return;
    var ctx = c.getContext('2d'); if (!ctx) return;
    var w = dynWp.w || window.innerWidth, h = dynWp.h || window.innerHeight, dpr = dynWp.dpr || 1;
    var tt = r.frozen ? 0 : t;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    try { dynWpDrawScene(ctx, r.scene, w, h, tt, { dark: dynWpIsDark(), amp: dynWpAmp(), tone: r.tone }); } catch (_) {}
    c.dataset.scene = r.scene;
    c.dataset.tone = r.tone || '';
    c.dataset.t = String(Math.round(tt * 1000) / 1000);
  }
  function dynWpStop() {
    if (dynWp.raf) { try { cancelAnimationFrame(dynWp.raf); } catch (_) {} dynWp.raf = 0; }
    dynWpSetPlaying('0');
  }
  function dynWpBlocked() {
    try {
      if (document.body.classList.contains('wr-low-power')) return true;
      if (document.body.classList.contains('wr-reduce-motion')) return true;
      if (document.body.classList.contains('wr-wb-concise')) return true; // 简洁模式：只停动画，不擦除偏好
      var p = fxReadPrefs();
      if (p.lowPower === true || p.motion === false) return true;
      if (fxSystemReduceMotion()) return true;
    } catch (_) {}
    return false;
  }
  function dynWpLevel() {
    var ae = document.activeElement;
    if (ae && ae !== document.body) {
      var tag = String(ae.tagName || '').toLowerCase();
      if (tag === 'textarea' || tag === 'select' || ae.isContentEditable) return 'static';
      if (tag === 'input') {
        var tp = String(ae.type || 'text').toLowerCase();
        if (tp !== 'checkbox' && tp !== 'radio' && tp !== 'button' && tp !== 'range' && tp !== 'submit') return 'static';
      }
    }
    // 专注相关浮层：降速
    var zen = document.getElementById('zen-backdrop');
    if (zen && !zen.classList.contains('hidden')) return 'focus';
    if (document.getElementById('wr-focus-mask')) return 'focus';
    var br = document.getElementById('breath-backdrop');
    if (br && !br.classList.contains('hidden')) return 'focus';
    // 表单/普通弹窗：静态
    var mb = document.getElementById('modal-backdrop');
    if (mb && !mb.classList.contains('hidden')) return 'static';
    var cmd = document.getElementById('cmd-backdrop');
    if (cmd && !cmd.classList.contains('hidden')) return 'static';
    if (document.querySelector('.wr-auth-mask, #wr-memory-mask, #wr-sync-mask, #wr-hub-mask, #wr-goals-mask, #wr-evening-mask, #wr-tomorrow-mask, #wb-scene-modal, #wb-pin-modal, #wb-settings-modal, #wb-template-preview, #wr-pick-mask')) return 'static';
    var tab = document.querySelector('.dock-item.active');
    var t = tab ? tab.getAttribute('data-tab') : 'today';
    return t === 'today' ? 'home' : 'weaker';
  }
  function dynWpSync() {
    try {
      dynWp.prefs = dynWpReadPrefs();
      if (!dynWp.draft) dynWp.draft = dynWpDraftFromPrefs(dynWp.prefs);
      var r = dynWpActiveResolved();
      var c = dynWpCanvas();
      if (!r) {
        dynWpStop();
        if (c) c.style.display = 'none';
        return;
      }
      var cfg = dynWpActiveCfg() || {};
      c = dynWpEnsureCanvas();
      dynWpResizeCanvas();
      c.style.display = '';
      c.style.opacity = String(dynWpClamp(cfg.opacity, 0.2, 1, 0.9));
      var bl = dynWpClamp(cfg.blur, 0, 6, 0);
      c.style.filter = bl > 0 ? ('blur(' + bl + 'px)') : '';
      c.style.transform = bl > 0 ? 'scale(1.02)' : '';
      c.dataset.scene = r.scene;
      c.dataset.tone = r.tone || '';
      c.dataset.mode = r.mode;
      c.dataset.label = r.label;
      c.dataset.frozen = r.frozen ? '1' : '0';
      var stillOn = cfg.still === true || r.frozen === true;
      var pausedOn = !stillOn && cfg.paused === true;
      c.dataset.still = stillOn ? '1' : '0';
      c.dataset.paused = pausedOn ? '1' : '0';
      if (document.hidden) { dynWpStop(); return; }
      var blocked = dynWpBlocked();
      dynWp.level = (blocked || stillOn || pausedOn) ? 'static' : dynWpLevel();
      c.dataset.level = dynWp.level;
      if (dynWp.level === 'static') {
        dynWpStop();
        dynWpDrawAt(stillOn ? 0 : dynWp.clock);
        return;
      }
      if (!dynWp.raf) { dynWp.last = 0; dynWp.lastEval = 0; dynWp.raf = requestAnimationFrame(dynWpTick); }
    } catch (_) {}
  }
  function dynWpTick(ts) {
    dynWp.raf = 0;
    var c = dynWpCanvas();
    var r = dynWpActiveResolved();
    if (!r || document.hidden) { dynWpSetPlaying('0'); return; }
    var cfgT = dynWpActiveCfg() || {};
    var modeAnimLevel = '';
    try { modeAnimLevel = window.__wrModeAnimLevel && window.__wrModeAnimLevel() || ''; } catch (_) {}
    if (r.frozen || cfgT.still === true || cfgT.paused === true || dynWpBlocked() || modeAnimLevel === 'reduce' || modeAnimLevel === 'off') {
      dynWp.level = 'static';
      if (c) { c.dataset.level = 'static'; c.dataset.frozen = r.frozen ? '1' : '0'; c.dataset.still = (cfgT.still || r.frozen) ? '1' : '0'; c.dataset.paused = cfgT.paused && !cfgT.still ? '1' : '0'; }
      dynWpDrawAt((r.frozen || cfgT.still === true) ? 0 : dynWp.clock); dynWpSetPlaying('0'); return;
    }
    if (ts - dynWp.lastEval > 450) {
      dynWp.lastEval = ts;
      var lv = dynWpLevel();
      dynWp.level = lv;
      if (c) c.dataset.level = lv;
      if (lv === 'static') { dynWpDrawAt(0); dynWpSetPlaying('0'); return; }
    }
    if (ts - dynWp.last < 32) { dynWp.raf = requestAnimationFrame(dynWpTick); return; }
    var dt = Math.min(0.12, (ts - (dynWp.last || ts)) / 1000);
    dynWp.last = ts;
    var cfg = dynWpActiveCfg() || {};
    var lvl = DYN_WP_LEVEL[dynWp.level] || DYN_WP_LEVEL.home;
    dynWp.clock += dt * lvl.speed * dynWpClamp(cfg.speed, 0.4, 2.5, 1);
    dynWpDrawAt(dynWp.clock);
    dynWpSetPlaying('1');
    dynWp.raf = requestAnimationFrame(dynWpTick);
  }

  /* ---------- 设置入口（外观设置内的「动态壁纸」行） ---------- */
  function dynWpSliderHtml(label, id, min, max, step) {
    return '<label class="wr-dynwp-adv-row" for="' + id + '"><span class="wr-dynwp-adv-label">' + label + '</span>' +
      '<input type="range" id="' + id + '" min="' + min + '" max="' + max + '" step="' + step + '" value="">' +
      '<output for="' + id + '" data-dynwp-out="' + id + '"></output></label>';
  }
  function dynWpFmtAdv(id, v) {
    v = Number(v) || 0;
    if (id === 'wr-dynwp-intensity') return Math.round(v * 100) + '%';
    if (id === 'wr-dynwp-speed') return (Math.round(v * 10) / 10).toFixed(1) + '×';
    if (id === 'wr-dynwp-opacity') return Math.round(v * 100) + '%';
    if (id === 'wr-dynwp-blur') return Math.round(v) + 'px';
    return String(v);
  }
  function dynWpRowHtml() {
    var cards = DYN_WP_SCENES.map(function (s) {
      return '<button type="button" class="wr-dynwp-card" data-dynwp-scene="' + wrEsc(s.key) + '" role="radio" aria-checked="false" aria-label="' + wrEsc(s.name + '：' + s.desc) + '">' +
        '<span class="wr-dynwp-thumb-wrap"><canvas class="wr-dynwp-thumb" width="336" height="208" data-dynwp-thumb="' + wrEsc(s.key) + '" aria-hidden="true"></canvas><span class="wr-dynwp-check" aria-hidden="true">✓</span></span>' +
        '<span class="wr-dynwp-name">' + wrEsc(s.name) + '</span><span class="wr-dynwp-desc">' + wrEsc(s.desc) + '</span></button>';
    }).join('');
    var modes = [['manual', '手动选择'], ['time', '随时间'], ['weather', '随天气']].map(function (m) {
      return '<button type="button" class="wr-dynwp-mode" data-dynwp-mode="' + m[0] + '" role="radio" aria-checked="false">' + m[1] + '</button>';
    }).join('');
    setTimeout(function () { try { dynWpMountPanel(); } catch (_) {} }, 0);
    return '<div class="setting-row wr-dynwp-row" id="wr-dynwp-row" style="flex-wrap:wrap;gap:8px;">' +
      '<div class="setting-text" style="flex:1;min-width:160px;">' +
        '<div class="setting-title">🌌 动态壁纸</div>' +
        '<div class="setting-sub" id="wr-dynwp-sub">默认关闭，保留你原来的主题与本地壁纸 · 不拦点击、不抢焦点</div>' +
      '</div>' +
      '<div class="wr-dynwp-panel">' +
        '<div class="wr-dynwp-modes" role="radiogroup" aria-label="壁纸跟随模式">' + modes + '</div>' +
        '<div class="wr-dynwp-grid" role="radiogroup" aria-label="动态壁纸场景">' + cards + '</div>' +
        '<div class="wr-dynwp-actions">' +
          '<button type="button" class="glass-btn wr-dynwp-btn" id="wr-dynwp-preview" aria-pressed="false">预览</button>' +
          '<button type="button" class="glass-btn accent wr-dynwp-btn" id="wr-dynwp-apply">应用</button>' +
          '<button type="button" class="glass-btn wr-dynwp-btn" id="wr-dynwp-cancel">取消</button>' +
          '<button type="button" class="glass-btn wr-dynwp-btn" id="wr-dynwp-off">关闭动态</button>' +
        '</div>' +
        '<details class="wr-dynwp-adv" id="wr-dynwp-adv">' +
          '<summary>高级设置（强度 / 速度 / 背景透明度 / 模糊）</summary>' +
          '<div class="wr-dynwp-adv-body">' +
            dynWpSliderHtml('强度', 'wr-dynwp-intensity', '0.2', '1', '0.05') +
            dynWpSliderHtml('速度', 'wr-dynwp-speed', '0.4', '2.5', '0.1') +
            dynWpSliderHtml('背景透明度', 'wr-dynwp-opacity', '0.2', '1', '0.05') +
            dynWpSliderHtml('模糊', 'wr-dynwp-blur', '0', '6', '1') +
            '<div class="wr-dynwp-adv-foot"><button type="button" class="glass-btn wr-dynwp-btn" id="wr-dynwp-reset">恢复默认</button>' +
              '<span class="wr-dynwp-adv-note">调整即时预览、不写入；点「应用」才保存，「取消」还原。恢复默认只作用于动态壁纸参数。</span></div>' +
          '</div>' +
        '</details>' +
        '<div class="wr-dynwp-state" id="wr-dynwp-state" aria-live="polite"></div>' +
      '</div>' +
    '</div>';
  }
  function dynWpFillAdv() {
    var d = dynWp.draft || dynWpDraftFromPrefs(dynWp.prefs || dynWpReadPrefs());
    var map = { 'wr-dynwp-intensity': d.intensity, 'wr-dynwp-speed': d.speed, 'wr-dynwp-opacity': d.opacity, 'wr-dynwp-blur': d.blur };
    for (var id in map) {
      if (!Object.prototype.hasOwnProperty.call(map, id)) continue;
      var el = document.getElementById(id);
      if (el && String(el.value) !== String(map[id])) el.value = String(map[id]);
      var out = document.querySelector('[data-dynwp-out="' + id + '"]');
      if (out) out.textContent = dynWpFmtAdv(id, map[id]);
    }
  }
  function dynWpMountPanel() {
    var root = document.getElementById('wr-dynwp-row');
    if (!root) return;
    if (!dynWp.prefs) dynWp.prefs = dynWpReadPrefs();
    if (!dynWp.draft) dynWp.draft = dynWpDraftFromPrefs(dynWp.prefs);
    var thumbs = root.querySelectorAll('canvas[data-dynwp-thumb]');
    var dark = dynWpIsDark();
    for (var i = 0; i < thumbs.length; i++) {
      var key = dynWpNormalizeScene(thumbs[i].getAttribute('data-dynwp-thumb'));
      var ctx = thumbs[i].getContext('2d'); if (!ctx) continue;
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, 168, 104);
      try { dynWpDrawScene(ctx, key, 168, 104, 0.8, { dark: dark, amp: 1 }); } catch (_) {}
      thumbs[i].setAttribute('data-thumb-ready', '1');
    }
    dynWpUpdateUi();
  }
  function dynWpUpdateUi() {
    var root = document.getElementById('wr-dynwp-row');
    var p = dynWp.prefs || dynWpReadPrefs();
    var d = dynWp.draft || dynWpDraftFromPrefs(p);
    if (root) {
      var cards = root.querySelectorAll('[data-dynwp-scene]');
      for (var i = 0; i < cards.length; i++) {
        var on = d.mode === 'manual' && cards[i].getAttribute('data-dynwp-scene') === d.scene;
        cards[i].classList.toggle('selected', on);
        cards[i].setAttribute('aria-checked', on ? 'true' : 'false');
      }
      var modes = root.querySelectorAll('[data-dynwp-mode]');
      for (var m = 0; m < modes.length; m++) {
        var mon = modes[m].getAttribute('data-dynwp-mode') === d.mode;
        modes[m].classList.toggle('selected', mon);
        modes[m].setAttribute('aria-checked', mon ? 'true' : 'false');
      }
    }
    var sub = document.getElementById('wr-dynwp-sub');
    var state = document.getElementById('wr-dynwp-state');
    var cur = p.enabled ? ('已应用「' + dynWpResolve(p).label + '」') : '未开启（保留原外观）';
    var draftR = dynWpResolve(d);
    if (sub) sub.textContent = '当前：' + cur + (dynWp.preview ? (' · 正在预览「' + draftR.label + '」（未应用）') : '') + ' · 不拦点击、不抢焦点';
    if (state) {
      if (dynWp.preview) state.textContent = '预览中：' + draftR.label + '（尚未写入；点「应用」保存，或「取消」还原）';
      else if (p.enabled) state.textContent = '已应用的动态壁纸：' + dynWpResolve(p).label + (((p.mode || 'manual') !== d.mode || p.scene !== d.scene) ? (' · 待应用：' + draftR.label) : '');
      else state.textContent = '未开启动态壁纸（默认保留你的原外观）' + (d.mode !== 'manual' ? (' · 应用后：' + draftR.label) : '');
    }
    var prevBtn = document.getElementById('wr-dynwp-preview');
    if (prevBtn) prevBtn.setAttribute('aria-pressed', dynWp.preview ? 'true' : 'false');
    dynWpFillAdv();
  }
  function dynWpApplyDraft() {
    var p = dynWpReadPrefs();
    var d = dynWp.draft || dynWpDraftFromPrefs(p);
    p.enabled = true;
    p.scene = dynWpNormalizeScene(d.scene);
    p.mode = (d.mode === 'time' || d.mode === 'weather') ? d.mode : 'manual';
    p.intensity = dynWpClamp(d.intensity, 0.2, 1, 0.6);
    p.speed = dynWpClamp(d.speed, 0.4, 2.5, 1);
    p.opacity = dynWpClamp(d.opacity, 0.2, 1, 0.9);
    p.blur = Math.round(dynWpClamp(d.blur, 0, 6, 0));
    dynWpWritePrefs(p);
    dynWp.prefs = p;
    dynWp.draft = dynWpDraftFromPrefs(p);
    dynWp.preview = false;
    dynWp.clock = 0;
    dynWpSync();
    dynWpUpdateUi();
    return p;
  }
  function dynWpBind() {
    if (dynWp.bound) return;
    dynWp.bound = true;
    var kick = function () { setTimeout(function () { try { dynWpSync(); } catch (_) {} }, 60); };
    document.addEventListener('click', kick, true);
    document.addEventListener('focusin', kick, true);
    document.addEventListener('focusout', kick, true);
    document.addEventListener('visibilitychange', function () { try { dynWpSync(); } catch (_) {} });
    window.addEventListener('resize', function () { try { dynWpSync(); } catch (_) {} });
    try {
      var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (mq && mq.addEventListener) mq.addEventListener('change', function () { try { dynWpSync(); } catch (_) {} });
    } catch (_) {}
    document.addEventListener('click', function (e) {
      var t = e.target; if (!t || !t.closest) return;
      var card = t.closest('[data-dynwp-scene]');
      if (card) {
        e.preventDefault(); e.stopPropagation();
        if (!dynWp.draft) dynWp.draft = dynWpDraftFromPrefs(dynWp.prefs || dynWpReadPrefs());
        dynWp.draft.mode = 'manual';
        dynWp.draft.scene = dynWpNormalizeScene(card.getAttribute('data-dynwp-scene'));
        if (dynWp.preview) { dynWp.prefs = dynWpReadPrefs(); dynWpSync(); }
        dynWpUpdateUi();
        return;
      }
      var modeBtn = t.closest('[data-dynwp-mode]');
      if (modeBtn) {
        e.preventDefault(); e.stopPropagation();
        if (!dynWp.draft) dynWp.draft = dynWpDraftFromPrefs(dynWp.prefs || dynWpReadPrefs());
        var mv = modeBtn.getAttribute('data-dynwp-mode');
        dynWp.draft.mode = (mv === 'time' || mv === 'weather') ? mv : 'manual';
        if (dynWp.preview) { dynWp.prefs = dynWpReadPrefs(); dynWpSync(); }
        dynWpUpdateUi();
        return;
      }
      if (t.closest('#wr-dynwp-preview')) {
        e.preventDefault(); e.stopPropagation();
        dynWp.prefs = dynWpReadPrefs();
        if (!dynWp.draft) dynWp.draft = dynWpDraftFromPrefs(dynWp.prefs);
        dynWp.preview = true;
        dynWp.prefs = dynWpReadPrefs();
        dynWpSync(); dynWpUpdateUi();
        return;
      }
      if (t.closest('#wr-dynwp-apply')) {
        e.preventDefault(); e.stopPropagation();
        var ap = dynWpApplyDraft();
        try { if (typeof window.__wrAppearanceOnDynWpChange === 'function') window.__wrAppearanceOnDynWpChange(ap); } catch (_) {}
        wrToast('已应用动态壁纸：' + dynWpResolve(ap).label + '（仅保存在本机，可随时关闭动态）');
        return;
      }
      if (t.closest('#wr-dynwp-cancel')) {
        e.preventDefault(); e.stopPropagation();
        dynWp.prefs = dynWpReadPrefs();
        dynWp.preview = false;
        dynWp.draft = dynWpDraftFromPrefs(dynWp.prefs);
        dynWpSync(); dynWpUpdateUi();
        wrToast('已取消，恢复为' + (dynWp.prefs.enabled ? ('已应用的「' + dynWpResolve(dynWp.prefs).label + '」') : '原外观'));
        return;
      }
      if (t.closest('#wr-dynwp-off')) {
        e.preventDefault(); e.stopPropagation();
        var q = dynWpReadPrefs();
        q.enabled = false;
        dynWpWritePrefs(q); dynWp.prefs = q; dynWp.preview = false;
        dynWp.draft = dynWpDraftFromPrefs(q);
        dynWpSync(); dynWpUpdateUi();
        try { if (typeof window.__wrAppearanceOnDynWpChange === 'function') window.__wrAppearanceOnDynWpChange(q); } catch (_) {}
        wrToast('已关闭动态壁纸，恢复原来的外观');
        return;
      }
      if (t.closest('#wr-dynwp-reset')) {
        e.preventDefault(); e.stopPropagation();
        if (!dynWp.draft) dynWp.draft = dynWpDraftFromPrefs(dynWp.prefs || dynWpReadPrefs());
        dynWp.draft.intensity = 0.6; dynWp.draft.speed = 1; dynWp.draft.opacity = 0.9; dynWp.draft.blur = 0;
        dynWp.prefs = dynWpReadPrefs();
        dynWp.preview = true; // 即时预览，不写入；只重置壁纸参数
        dynWpSync(); dynWpUpdateUi();
        wrToast('已恢复动态壁纸默认参数（只影响壁纸，点「应用」保存）');
        return;
      }
    }, true);
    document.addEventListener('input', function (e) {
      var t = e.target; if (!t || !t.id) return;
      var key = t.id === 'wr-dynwp-intensity' ? 'intensity' : t.id === 'wr-dynwp-speed' ? 'speed' : t.id === 'wr-dynwp-opacity' ? 'opacity' : t.id === 'wr-dynwp-blur' ? 'blur' : '';
      if (!key) return;
      if (!dynWp.draft) dynWp.draft = dynWpDraftFromPrefs(dynWp.prefs || dynWpReadPrefs());
      var v = Number(t.value);
      if (!isFinite(v)) return;
      if (key === 'intensity') v = dynWpClamp(v, 0.2, 1, 0.6);
      else if (key === 'speed') v = dynWpClamp(v, 0.4, 2.5, 1);
      else if (key === 'opacity') v = dynWpClamp(v, 0.2, 1, 0.9);
      else v = Math.round(dynWpClamp(v, 0, 6, 0));
      dynWp.draft[key] = v;
      dynWp.prefs = dynWpReadPrefs();
      dynWp.preview = true; // 即时预览，不写入；点「应用」才保存
      dynWpSync();
      dynWpUpdateUi();
    });
  }
  window.__wrDynWpSync = function () { try { dynWpSync(); dynWpUpdateUi(); } catch (_) {} };
  window.__wrDynWpGetPrefs = function () { try { return dynWpReadPrefs(); } catch (_) { return {}; } };
  window.__wrDynWpEnsureEnabled = function () {
    try {
      var p = dynWpReadPrefs();
      if (!p.enabled) { p.enabled = true; dynWpWritePrefs(p); dynWp.prefs = p; }
      dynWp.preview = false;
      dynWpSync(); dynWpUpdateUi();
      return p;
    } catch (_) { return null; }
  };
  window.__wrDynWpDisable = function () {
    try {
      var p = dynWpReadPrefs(); p.enabled = false; p.still = false; p.paused = false;
      dynWpWritePrefs(p); dynWp.prefs = p; dynWp.preview = false; dynWp.draft = dynWpDraftFromPrefs(p);
      dynWpSync(); dynWpUpdateUi();
      if (typeof window.__wrAppearanceOnDynWpChange === 'function') window.__wrAppearanceOnDynWpChange(p);
    } catch (_) {}
  };
  window.__wrDynWpSetFlag = function (name, val) {
    try {
      if (name !== 'still' && name !== 'paused') return;
      var p = dynWpReadPrefs();
      p[name] = !!val;
      if (name === 'still' && val) p.paused = false;
      if (name === 'paused' && val) p.still = false;
      dynWpWritePrefs(p); dynWp.prefs = p; dynWp.draft = dynWpDraftFromPrefs(p);
      dynWpSync(); dynWpUpdateUi();
    } catch (_) {}
  };
  dynWp.prefs = dynWpReadPrefs();
  dynWp.draft = dynWpDraftFromPrefs(dynWp.prefs);
  dynWp.preview = false;
  dynWpBind();
  try { dynWpSync(); } catch (_) {}

  // 通用键盘体验：Esc 依次关闭增量弹层 / 智能体面板 / 提醒
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' && e.key !== 'Esc') return;
    // 记一笔弹层：Esc 关闭并把焦点还给触发它的「记一笔」入口
    if (closeQuickCaptureSheet()) { e.preventDefault(); return; }
    // 专注空间：Esc 走完整关闭流程（停止轮询与专属雨声），而不是直接移除节点
    if (document.getElementById('wr-focus-mask')) { e.preventDefault(); closeFocusModal(); return; }
    // 回顾相关弹层：走各自的关闭按钮，保留焦点归还与状态刷新
    var softClosers = [['wr-evening-mask', '#wr-evening-x'], ['wr-timeline-mask', '#wr-timeline-x'], ['wr-report-mask', '#wr-report-x'], ['wr-schedule-mask', '#wr-sched-x'], ['wr-tomorrow-mask', '#wr-tomorrow-x']];
    for (var sc = 0; sc < softClosers.length; sc++) {
      var sm = document.getElementById(softClosers[sc][0]);
      if (sm) { var sb = sm.querySelector(softClosers[sc][1]); if (sb) { sb.click(); e.preventDefault(); return; } }
    }
    var overlayIds = ['wr-memory-mask', 'wr-auth-mask', 'wr-sync-mask', 'wr-hub-mask'];
    for (var i = 0; i < overlayIds.length; i++) {
      var m = document.getElementById(overlayIds[i]);
      if (m) { m.remove(); e.preventDefault(); return; }
    }
    var rem = document.getElementById('wr-reminder-mask');
    if (rem) {
      var rc = rem.querySelector('#wr-reminder-close');
      if (rc) rc.click();
      e.preventDefault();
      return;
    }
    var panel = document.getElementById('wr-agent-panel');
    if (panel && !panel.classList.contains('wr-hidden')) {
      closeAgentPanel();
      e.preventDefault();
    }
  });
  if (_wrOccUpgraded) {
    // 旧版职业模块已升级为工作优先模块：保留 pending 防止旧内存 state 覆盖，短暂后刷新渲染
    setTimeout(function () { try { window.location.reload(); } catch (_) {} }, 80);
  } else {
    try { localStorage.removeItem(RESTORE_PENDING_KEY); } catch (_) {}
  }
})();

  
