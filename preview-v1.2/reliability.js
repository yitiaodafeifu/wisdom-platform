/* ==========================================================================
   task-033 · 离线、备份与数据可靠性
   - 明确状态：已保存到本机 / 等待同步 / 同步完成 / 同步失败，可重试（绝不把本机保存冒充云端成功）
   - 按账号隔离的同步队列、自动重试、网络恢复补传、冲突提示（保留本机/使用云端/合并）
   - 本地备份导出（JSON / AES-GCM 加密 .wplat）、导入前预览（新增/重复/冲突/可能覆盖）、覆盖确认
   - 用户可管理本地缓存；后台不输出个人记录正文/令牌；不引入模型密钥
   ========================================================================== */
(function () {
  'use strict';
  var TOKEN_KEY = 'wisdom_auth_token_v1';
  var EMAIL_KEY = 'wisdom_auth_email_v1';
  var QUEUE_KEY = 'wisdom_sync_queue_v1';
  var STATE_KEY = 'wisdom_sync_state_v1';
  var CACHE_KEYS = [
    ['wisdom_search_history_v1', '搜索历史'],
    ['wisdom_agent_chat_v1', '本地对话缓存'],
    ['wisdom_report_cache_v1', '本地报告缓存'],
    ['wisdom_reminder_fired_v1', '提醒触发去重记录'],
    ['wisdom_reminder_snooze_v1', '稍后提醒运行记录']
  ];
  var D = window.WisdomData;
  var origFetch = window.fetch ? window.fetch.bind(window) : null;
  var state = { status: 'local', statusText: '已保存到本机', lastLocalAt: 0, lastSyncAt: 0, lastError: '', retryTimer: null, retrying: false, armedCacheKey: '', pendingBackup: null, passwordMode: '', conflictData: null, suppressAutoUntil: 0 };
  var bootAt = Date.now();
  try {
    var _prevOwner = localStorage.getItem('wisdom_sync_owner_prev_v1');
    var _curOwner = (localStorage.getItem('wisdom_auth_token_v1') ? String(localStorage.getItem('wisdom_auth_email_v1') || 'account').trim().toLowerCase() || 'account' : '__local__');
    if (_prevOwner && _prevOwner !== _curOwner) state.suppressAutoUntil = Date.now() + 4000; // 账号切换后的启动补写不自动进入新账号同步队列
    localStorage.setItem('wisdom_sync_owner_prev_v1', _curOwner);
  } catch (_) {}
  var observer = null;

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }
  function nowIso() { return new Date().toISOString(); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function readJSON(k, fb) { try { var r = localStorage.getItem(k); return r == null ? fb : JSON.parse(r); } catch (_) { return fb; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }
  function getToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (_) { return ''; } }
  function getEmail() { try { return String(localStorage.getItem(EMAIL_KEY) || 'account').trim().toLowerCase() || 'account'; } catch (_) { return 'account'; } }
  function apiBase() {
    try { return String(window.WISDOM_API_BASE || (location.hostname === '127.0.0.1' || location.hostname === 'localhost' ? 'http://127.0.0.1:8787' : 'https://api.wisdomplatform.cn')).replace(/\/+$/, ''); } catch (_) { return ''; }
  }
  function syncPaused() { try { return localStorage.getItem('wisdom_cloud_sync_paused_v1') === '1'; } catch (_) { return false; } }
  function fmtTime(ts) { if (!ts) return '—'; var d = new Date(ts); return isNaN(d.getTime()) ? '—' : (pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds())); }

  /* ---------------- 状态与队列存储（按账号隔离） ---------------- */
  function ownerKey() { return getToken() ? getEmail() : '__local__'; }
  function readQueueAll() {
    var o = readJSON(QUEUE_KEY, null);
    if (!o || o.version !== 1 || !o.byOwner || typeof o.byOwner !== 'object') o = { version: 1, byOwner: {} };
    return o;
  }
  function getQueue(owner) {
    var o = readQueueAll();
    return o.byOwner[owner || ownerKey()] || null;
  }
  function putQueue(owner, entry) {
    var o = readQueueAll();
    if (entry) o.byOwner[owner] = entry; else delete o.byOwner[owner];
    writeJSON(QUEUE_KEY, o);
  }
  function readStateAll() {
    var o = readJSON(STATE_KEY, null);
    if (!o || o.version !== 1 || !o.byOwner || typeof o.byOwner !== 'object') o = { version: 1, byOwner: {} };
    return o;
  }
  function getAccountState(owner) {
    var o = readStateAll();
    return o.byOwner[owner] || null;
  }
  function saveAccountState(owner, patch) {
    var o = readStateAll();
    var cur = o.byOwner[owner] || { cloudBaseUpdatedAt: null, lastSyncAt: 0, lastLocalAt: 0, status: 'local', lastError: '', retries: 0 };
    o.byOwner[owner] = Object.assign(cur, patch || {});
    writeJSON(STATE_KEY, o);
    return o.byOwner[owner];
  }
  function currentStateSnapshot() {
    var raw = readJSON('wisdom_platform_web_v1', null);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    return raw;
  }
  function setStatus(status, error) {
    var map = { local: '已保存到本机', pending: '等待同步', synced: '同步完成', failed: '同步失败，可重试' };
    state.status = status;
    state.statusText = map[status] || status;
    state.lastError = error || '';
    try {
      if (getToken()) saveAccountState(ownerKey(), { status: status, lastError: state.lastError || '' });
    } catch (_) {}
    updateSyncUi();
  }
  function refreshRuntimeFromAccount() {
    var owner = ownerKey();
    var acc = getAccountState(owner);
    var q = getQueue(owner);
    if (!getToken()) { state.status = 'local'; state.statusText = '已保存到本机'; state.lastError = ''; }
    else if (q && q.status === 'failed') { state.status = 'failed'; state.statusText = '同步失败，可重试'; state.lastError = acc ? acc.lastError : ''; }
    else if (q) { state.status = q.status === 'pending' ? 'pending' : 'pending'; state.statusText = '等待同步'; state.lastError = ''; }
    else if (acc && acc.status === 'synced') { state.status = 'synced'; state.statusText = '同步完成'; state.lastError = ''; }
    else { state.status = 'local'; state.statusText = '已保存到本机'; state.lastError = acc ? acc.lastError : ''; }
    state.lastLocalAt = acc ? Number(acc.lastLocalAt || 0) : 0;
    state.lastSyncAt = acc ? Number(acc.lastSyncAt || 0) : 0;
    updateSyncUi();
  }

  /* ---------------- 网络监听与状态更新 ---------------- */
  function handleSyncSuccess(owner, updatedAt, snapshot) {
    if (owner !== ownerKey()) return;
    saveAccountState(owner, { status: 'synced', lastSyncAt: Date.now(), lastError: '', retries: 0, cloudBaseUpdatedAt: updatedAt || (getAccountState(owner) || {}).cloudBaseUpdatedAt || null });
    var q = getQueue(owner);
    if (q) putQueue(owner, null);
    setStatus('synced', '');
  }
  function handleSyncFailure(owner, bodyText, err) {
    if (owner !== ownerKey()) return;
    var snap = null;
    try { var parsed = JSON.parse(bodyText || 'null'); snap = parsed && parsed.state ? parsed.state : (parsed && parsed.tasks ? parsed : null); } catch (_) {}
    if (!snap) snap = currentStateSnapshot();
    if (!snap) return;
    var prev = getQueue(owner);
    var retries = prev ? (Number(prev.retries) || 0) + 1 : 1;
    var accPrev = getAccountState(owner) || {};
    putQueue(owner, { snapshot: snap, savedAt: Date.now(), status: 'failed', retries: retries, baseUpdatedAt: accPrev.cloudBaseUpdatedAt || null });
    saveAccountState(owner, { status: 'failed', lastError: (err && err.message) ? String(err.message).slice(0, 80) : '网络或服务暂不可用', retries: retries });
    setStatus('failed', (err && err.message) || '');
    scheduleRetry(retries);
  }
  function scheduleRetry(retries) {
    if (state.retryTimer) clearTimeout(state.retryTimer);
    if (!getToken() || syncPaused()) return;
    if (!getQueue(ownerKey())) return;
    var delay = retries >= 3 ? 15000 : 5000;
    state.retryTimer = setTimeout(function () { state.retryTimer = null; retrySync({ silent: true }); }, delay);
  }

  if (origFetch) {
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var method = String((init && init.method) || 'GET').toUpperCase();
      var isStateApi = url.indexOf('/v1/me/state') >= 0;
      if (!isStateApi) return origFetch(input, init);
      var token = getToken();
      var owner = getEmail();
      if (!token) return origFetch(input, init);
      if (method === 'PUT') {
        if (state.suppressAutoUntil && Date.now() < state.suppressAutoUntil) return Promise.reject(new Error('切换账号保护中，稍后再同步'));
        var bodyText = init && typeof init.body === 'string' ? init.body : '';
        return origFetch(input, init).then(function (res) {
          if (!res || !res.ok) {
            var err = new Error('HTTP ' + (res ? res.status : 'ERR'));
            handleSyncFailure(owner, bodyText, err);
            throw err;
          }
          var out = res.clone ? res.clone() : res;
          try {
            out.json().then(function (data) { handleSyncSuccess(owner, data && data.updated_at, bodyText); }).catch(function () { handleSyncSuccess(owner, null, bodyText); });
          } catch (_) { handleSyncSuccess(owner, null, bodyText); }
          return res;
        }, function (err) {
          handleSyncFailure(owner, bodyText, err || new Error('网络不可用'));
          throw err;
        });
      }
      if (method === 'GET') {
        return origFetch(input, init).then(function (res) {
          if (res && res.ok && res.clone) {
            try { res.clone().json().then(function (data) { if (data && data.updated_at) saveAccountState(owner, { cloudBaseUpdatedAt: data.updated_at }); }).catch(function () {}); } catch (_) {}
          }
          return res;
        });
      }
      return origFetch(input, init);
    };
  }

  /* ---------------- 本地保存监听（在 cloud-ext 的保存包装之后再包一层） ---------------- */
  function notifyLocalSave() {
    var now = Date.now();
    state.lastLocalAt = now;
    try {
      if (!D) return;
      if (state.suppressAutoUntil && now < state.suppressAutoUntil) {
        if (getToken()) saveAccountState(ownerKey(), { lastLocalAt: now });
        setStatus('local', '');
        return;
      }
      if (now - bootAt < 650) {
        // 启动阶段应用初始化会补写默认/迁移字段：只视为本机保存，不把登录前/其他账号的本地状态直接塞进当前账号同步队列
        if (getToken()) saveAccountState(ownerKey(), { lastLocalAt: now });
        setStatus(getToken() ? 'local' : 'local', '');
        return;
      }
      if (getToken() && !syncPaused()) {
        var owner = ownerKey();
        var acc = getAccountState(owner) || {};
        saveAccountState(owner, { lastLocalAt: now, status: 'pending', lastError: '' });
        var snap = currentStateSnapshot();
        if (snap) {
          var prev = getQueue(owner);
          putQueue(owner, { snapshot: snap, savedAt: now, status: 'pending', retries: prev ? Number(prev.retries) || 0 : 0, baseUpdatedAt: acc.cloudBaseUpdatedAt || null });
        }
        setStatus('pending', '');
      } else if (getToken() && syncPaused()) {
        saveAccountState(ownerKey(), { lastLocalAt: now, status: 'local' });
        setStatus('local', '');
      } else {
        setStatus('local', '');
      }
    } catch (_) { updateSyncUi(); }
  }
  if (D && typeof D.saveState === 'function') {
    var prevSave = D.saveState;
    D.saveState = function (st) {
      var ret = prevSave.apply(this, arguments);
      notifyLocalSave();
      return ret;
    };
  }

  /* ---------------- 同步重试 / 冲突提示 ---------------- */
  async function fetchCloudState(token) {
    if (!origFetch) return null;
    var res = await origFetch(apiBase() + '/v1/me/state', { method: 'GET', headers: { Authorization: 'Bearer ' + token } });
    if (!res || !res.ok) return null;
    var data = null;
    try { data = await res.json(); } catch (_) { data = null; }
    if (!data || data.ok !== true) return null;
    return { state: data.state || null, updated_at: data.updated_at || null };
  }
  async function putState(snapshot, token) {
    if (!origFetch) return false;
    var res = await origFetch(apiBase() + '/v1/me/state', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ state: snapshot }) });
    if (!res || !res.ok) {
      var err = new Error('HTTP ' + (res ? res.status : 'ERR'));
      handleSyncFailure(getEmail(), JSON.stringify({ state: snapshot }), err);
      return false;
    }
    var data = null; try { data = await res.json(); } catch (_) {}
    handleSyncSuccess(getEmail(), data && data.updated_at, JSON.stringify({ state: snapshot }));
    return true;
  }
  async function retrySync(opts) {
    opts = opts || {};
    if (state.retrying) return false;
    if (!getToken()) { if (!opts.silent) toast('当前未登录：数据已保存在本机，登录后可同步到账号'); return false; }
    if (syncPaused()) { if (!opts.silent) toast('云端同步已暂停，可先在账号设置中恢复同步'); return false; }
    var owner = ownerKey();
    var q = getQueue(owner);
    if (!opts.force) {
      try {
        var cloud = await fetchCloudState(getToken());
        var acc = getAccountState(owner) || {};
        if (cloud && cloud.updated_at && acc.cloudBaseUpdatedAt && cloud.updated_at !== acc.cloudBaseUpdatedAt && q) {
          state.conflictData = { owner: owner, local: q.snapshot, cloud: cloud.state, cloudUpdatedAt: cloud.updated_at, baseUpdatedAt: acc.cloudBaseUpdatedAt };
          openConflictModal(state.conflictData);
          return false;
        }
        if (cloud && cloud.updated_at) saveAccountState(owner, { cloudBaseUpdatedAt: cloud.updated_at });
      } catch (_) {}
    }
    var snapshot = q ? q.snapshot : currentStateSnapshot();
    if (!snapshot) return false;
    state.retrying = true;
    setStatus('pending', '');
    putQueue(owner, { snapshot: snapshot, savedAt: q ? q.savedAt : Date.now(), status: 'pending', retries: q ? Number(q.retries) || 0 : 0, baseUpdatedAt: (getAccountState(owner) || {}).cloudBaseUpdatedAt || null });
    var ok = await putState(snapshot, getToken());
    state.retrying = false;
    if (!ok) scheduleRetry((getQueue(owner) || {}).retries || 1);
    return ok;
  }
  function mergeSnapshots(local, cloud) {
    // 以本机为优先合并：云端有而本机没有的记录补进来；冲突保留本机
    if (!cloud || typeof cloud !== 'object') return local || {};
    if (!local || typeof local !== 'object') return cloud || {};
    var out = Object.assign({}, cloud, local);
    ['tasks', 'memos', 'customModules', 'scheduleEvents', 'expenseRecords', 'scheduleReminders', 'focusRecords', 'goalPlans', 'timelineEvents'].forEach(function (k) {
      var a = Array.isArray(local[k]) ? local[k] : [];
      var b = Array.isArray(cloud[k]) ? cloud[k] : [];
      if (!a.length && !b.length) return;
      var map = {};
      b.forEach(function (x) { if (x && (x.id || x.name)) map[x.id || x.name] = x; });
      a.forEach(function (x) { if (x && (x.id || x.name)) map[x.id || x.name] = x; });
      out[k] = Object.keys(map).map(function (id) { return map[id]; });
    });
    return out;
  }
  function openConflictModal(data) {
    var old = document.getElementById('wr-rel-conflict-mask'); if (old) old.remove();
    var mask = document.createElement('div');
    mask.id = 'wr-rel-conflict-mask'; mask.className = 'wr-auth-mask';
    var localCount = (data.local && Array.isArray(data.local.tasks) ? data.local.tasks.length : 0) + (data.local && Array.isArray(data.local.memos) ? data.local.memos.length : 0);
    var cloudCount = (data.cloud && Array.isArray(data.cloud.tasks) ? data.cloud.tasks.length : 0) + (data.cloud && Array.isArray(data.cloud.memos) ? data.cloud.memos.length : 0);
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-rel-card" role="dialog" aria-modal="true" aria-label="数据冲突提示">' +
      '<div class="wr-auth-head"><div><div class="wr-auth-title">⚠️ 发现数据冲突</div><div class="wr-auth-sub">云端数据在你离线/等待同步期间有更新，请选择如何处理，不会静默覆盖。</div></div><button type="button" class="wr-auth-close" id="wr-rel-conflict-x" aria-label="关闭">×</button></div>' +
      '<div class="wr-rel-conflict-body">' +
        '<div class="wr-rel-conflict-col"><b>本机数据</b><span>待同步快照 · 待办/备忘约 ' + localCount + ' 条 · 保存于 ' + fmtTime(data.local && data.local.__savedAt) + '</span></div>' +
        '<div class="wr-rel-conflict-col"><b>云端数据</b><span>云端更新于 ' + esc(String(data.cloudUpdatedAt || '未知')) + ' · 待办/备忘约 ' + cloudCount + ' 条</span></div>' +
        '<div class="wr-rel-note">「合并后上传」会保留本机冲突项并补充云端新增项；「使用云端」会覆盖本机当前记录；「保留本机」会用本机数据覆盖云端。任何覆盖都需要你明确点击。</div>' +
      '</div>' +
      '<div class="wr-rel-actions"><button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-rel-conflict-keep-local">保留本机并上传</button>' +
      '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-rel-conflict-use-cloud">使用云端覆盖本机</button>' +
      '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-rel-conflict-merge">合并后上传</button>' +
      '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-rel-conflict-later">稍后处理</button></div>' +
    '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', function (e) {
      var t = e.target; if (!t || !t.closest) return;
      if (t === mask || t.closest('#wr-rel-conflict-x') || t.closest('#wr-rel-conflict-later')) { mask.remove(); updateSyncUi(); return; }
      if (t.closest('#wr-rel-conflict-keep-local')) {
        e.preventDefault(); mask.remove();
        var keep = state.conflictData.local;
        var tok = getToken();
        putQueue(ownerKey(), { snapshot: keep, savedAt: Date.now(), status: 'pending', retries: 0, baseUpdatedAt: (getAccountState(ownerKey()) || {}).cloudBaseUpdatedAt || null });
        putState(keep, tok).then(function (ok) { if (ok) { putQueue(ownerKey(), null); saveAccountState(ownerKey(), { status: 'synced' }); setStatus('synced', ''); toast('已保留本机并上传云端'); } });
        return;
      }
      if (t.closest('#wr-rel-conflict-use-cloud')) {
        e.preventDefault(); mask.remove();
        var cloud = state.conflictData.cloud;
        if (cloud && D) {
          var cur = currentStateSnapshot() || {};
          D.saveState(Object.assign({}, cur, cloud));
          putQueue(ownerKey(), null);
          saveAccountState(ownerKey(), { status: 'synced', lastSyncAt: Date.now(), cloudBaseUpdatedAt: state.conflictData.cloudUpdatedAt });
          setStatus('synced', '');
          toast('已使用云端数据覆盖本机，正在刷新…');
          setTimeout(function () { location.reload(); }, 300);
        }
        return;
      }
      if (t.closest('#wr-rel-conflict-merge')) {
        e.preventDefault(); mask.remove();
        var merged = mergeSnapshots(state.conflictData.local, state.conflictData.cloud);
        if (D) D.saveState(Object.assign({}, currentStateSnapshot() || {}, merged));
        putQueue(ownerKey(), { snapshot: currentStateSnapshot(), savedAt: Date.now(), status: 'pending', retries: 0, baseUpdatedAt: (getAccountState(ownerKey()) || {}).cloudBaseUpdatedAt || null });
        putState(currentStateSnapshot(), getToken()).then(function (ok) { if (ok) { putQueue(ownerKey(), null); saveAccountState(ownerKey(), { status: 'synced' }); setStatus('synced', ''); toast('已合并并上传云端（本机冲突项保留）'); } });
      }
    });
  }

  /* ---------------- 备份导出与恢复预览 ---------------- */
  var COLLECTIONS = [
    { key: 'tasks', label: '待办', stateField: 'tasks' },
    { key: 'memos', label: '备忘', stateField: 'memos' },
    { key: 'scheduleEvents', label: '日程', stateField: 'scheduleEvents', storageKey: 'wisdom_schedule_events_v1' },
    { key: 'expenseRecords', label: '消费', stateField: 'expenseRecords', storageKey: 'wisdom_expense_records_v1' },
    { key: 'scheduleReminders', label: '提醒', stateField: 'scheduleReminders', storageKey: 'wisdom_schedule_reminders_v1' },
    { key: 'focusRecords', label: '专注记录', stateField: 'focusRecords', storageKey: 'wisdom_focus_records_v1' },
    { key: 'goalPlans', label: '学习计划', stateField: 'goalPlans', storageKey: 'wisdom_goal_plans_v1' },
    { key: 'timelineEvents', label: '时间轴/回顾', stateField: 'timelineEvents', storageKey: 'wisdom_timeline_events_v1' },
    { key: 'customModules', label: '自定义模块', stateField: 'customModules' }
  ];
  function collectCurrentData() {
    var st = currentStateSnapshot() || {};
    var out = Object.assign({}, st);
    COLLECTIONS.forEach(function (c) {
      if (c.storageKey) {
        var arr = readJSON(c.storageKey, null);
        if (Array.isArray(arr)) out[c.key] = arr;
      }
      if (!Array.isArray(out[c.key])) out[c.key] = Array.isArray(st[c.stateField]) ? st[c.stateField] : [];
    });
    return out;
  }
  function buildBackupPayload() {
    return {
      app: 'wisdom_platform', format: 'wisdom-platform-backup-v2', version: 2,
      exportedAt: nowIso(), data: collectCurrentData()
    };
  }
  function getBackupData(parsed) {
    if (!parsed || typeof parsed !== 'object') throw new Error('备份内容无法解析');
    if (parsed.data && typeof parsed.data === 'object') {
      var d = parsed.data;
      if (d.__wrAuxBackup && typeof d.__wrAuxBackup === 'object') {
        d = Object.assign({}, d, d.__wrAuxBackup);
        delete d.__wrAuxBackup;
      }
      return { state: d, format: parsed.format || 'wisdom-platform-backup-v1' };
    }
    if (Array.isArray(parsed.tasks) || Array.isArray(parsed.memos)) return { state: parsed, format: 'state-json' };
    throw new Error('未能识别的备份格式');
  }
  function itemKey(x) { if (!x || typeof x !== 'object') return String(x); return String(x.id || x.name || JSON.stringify(x)); }
  function computeDiff(current, backup) {
    var rows = [];
    var totals = { added: 0, duplicate: 0, conflict: 0, overwrite: 0 };
    COLLECTIONS.forEach(function (c) {
      var cur = Array.isArray(current[c.key]) ? current[c.key] : [];
      var bak = Array.isArray(backup[c.key]) ? backup[c.key] : [];
      var curMap = {}, bakMap = {};
      cur.forEach(function (x) { curMap[itemKey(x)] = x; });
      bak.forEach(function (x) { bakMap[itemKey(x)] = x; });
      var added = 0, dup = 0, conf = 0, over = 0;
      var conflicts = [];
      Object.keys(bakMap).forEach(function (k) {
        if (!(k in curMap)) added++;
        else if (JSON.stringify(curMap[k]) === JSON.stringify(bakMap[k])) dup++;
        else { conf++; over++; conflicts.push(String(bakMap[k].title || bakMap[k].name || bakMap[k].id || k).slice(0, 30)); }
      });
      // 覆盖本机时将影响/替换的当前记录：冲突 + 本机独有（会被完整覆盖删除）
      Object.keys(curMap).forEach(function (k) { if (!(k in bakMap)) over++; });
      if (added || dup || conf || over) {
        rows.push({ key: c.key, label: c.label, added: added, duplicate: dup, conflict: conf, overwrite: over, conflicts: conflicts });
      }
      totals.added += added; totals.duplicate += dup; totals.conflict += conf; totals.overwrite += over;
    });
    return { rows: rows, totals: totals, totalBackup: rows.reduce(function (a, r) { return a + r.added + r.duplicate + r.conflict; }, 0), totalCurrent: COLLECTIONS.reduce(function (a, c) { return a + (Array.isArray(current[c.key]) ? current[c.key].length : 0); }, 0) };
  }
  function applyRestore(backupState, mode) {
    var cur = collectCurrentData();
    var out;
    if (mode === 'overwrite') {
      out = Object.assign({}, cur, backupState);
    } else {
      out = Object.assign({}, cur, backupState);
      COLLECTIONS.forEach(function (c) {
        var curMap = {}, bakArr = Array.isArray(backupState[c.key]) ? backupState[c.key] : [];
        (Array.isArray(cur[c.key]) ? cur[c.key] : []).forEach(function (x) { curMap[itemKey(x)] = x; });
        bakArr.forEach(function (x) { var k = itemKey(x); if (!(k in curMap)) curMap[k] = x; });
        out[c.key] = Object.keys(curMap).map(function (k) { return curMap[k]; });
      });
    }
    // 写回主状态与辅助键
    var mainState = Object.assign({}, out);
    COLLECTIONS.forEach(function (c) { if (c.stateField) mainState[c.stateField] = out[c.key]; });
    try { localStorage.setItem('wisdom_platform_web_v1', JSON.stringify(mainState)); } catch (_) {}
    COLLECTIONS.forEach(function (c) { if (c.storageKey) writeJSON(c.storageKey, Array.isArray(out[c.key]) ? out[c.key] : []); });
    // 同步更新页面内存中的 state，避免页面卸载/定时保存把旧内存状态写回覆盖恢复结果
    try { if (typeof window.__wrAppSetState === 'function') window.__wrAppSetState(mainState); } catch (_) {}
    if (D && typeof D.saveState === 'function') { try { D.saveState(mainState); } catch (_) {} }
  }
  function openRestorePreview(parsedBackup) {
    var old = document.getElementById('wr-rel-restore-mask'); if (old) old.remove();
    var current = collectCurrentData();
    var backup = getBackupData(parsedBackup);
    var diff = computeDiff(current, backup.state);
    var rowsHtml = diff.rows.length ? diff.rows.map(function (r) {
      return '<div class="wr-rel-diff-row"><div class="wr-rel-diff-head">' + esc(r.label) + '</div>' +
        '<div class="wr-rel-diff-nums"><span>新增 ' + r.added + '</span><span>重复 ' + r.duplicate + '</span><span>冲突 ' + r.conflict + '</span><span>可能覆盖 ' + r.overwrite + '</span></div>' +
        (r.conflicts.length ? '<div class="wr-rel-diff-conflicts">冲突项：' + esc(r.conflicts.slice(0, 4).join('、')) + (r.conflicts.length > 4 ? ' 等' : '') + '</div>' : '') + '</div>';
    }).join('') : '<div class="wr-rel-empty">备份与本机当前记录一致，无需变更。</div>';
    var mask = document.createElement('div');
    mask.id = 'wr-rel-restore-mask'; mask.className = 'wr-auth-mask';
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-rel-card" role="dialog" aria-modal="true" aria-label="恢复备份前预览">' +
      '<div class="wr-auth-head"><div><div class="wr-auth-title">恢复前预览</div><div class="wr-auth-sub">备份格式：' + esc(backup.format) + ' · 仅在本机预览，尚未写入任何数据</div></div><button type="button" class="wr-auth-close" id="wr-rel-restore-x" aria-label="关闭">×</button></div>' +
      '<div class="wr-rel-preview-totals" id="wr-rel-preview-totals">' +
        '<span data-preview="added">新增 ' + diff.totals.added + '</span>' +
        '<span data-preview="duplicate">重复 ' + diff.totals.duplicate + '</span>' +
        '<span data-preview="conflict">冲突 ' + diff.totals.conflict + '</span>' +
        '<span data-preview="overwrite">可能覆盖 ' + diff.totals.overwrite + '</span>' +
        '<span>备份记录 ' + diff.totalBackup + ' 条 · 本机 ' + diff.totalCurrent + ' 条</span>' +
      '</div>' +
      '<div class="wr-rel-diff-list">' + rowsHtml + '</div>' +
      '<label class="wr-rel-confirm-check"><input type="checkbox" id="wr-rel-restore-confirm"> 我已知晓：覆盖恢复会替换本机当前记录与设置，且不可自动撤销；合并恢复会保留本机冲突项、只补充缺失项。</label>' +
      '<div class="wr-rel-actions">' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-rel-restore-merge">合并导入（保留本机冲突）</button>' +
        '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-rel-restore-overwrite" disabled>覆盖本机并恢复</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-rel-restore-cancel">取消</button>' +
      '</div>' +
      '<div class="wr-rel-note">说明：恢复前已展示新增/重复/冲突/可能覆盖数量；覆盖与删除操作必须勾选确认后才能执行。恢复完成后页面会重新加载。</div>' +
    '</div>';
    document.body.appendChild(mask);
    var confirmCb = mask.querySelector('#wr-rel-restore-confirm');
    var overBtn = mask.querySelector('#wr-rel-restore-overwrite');
    confirmCb.addEventListener('change', function () { overBtn.disabled = !confirmCb.checked; });
    function finish(mode) {
      mask.remove();
      applyRestore(backup.state, mode);
      toast(mode === 'overwrite' ? '已从备份覆盖恢复，正在刷新…' : '已合并导入备份，正在刷新…');
      setTimeout(function () { location.reload(); }, 350);
    }
    mask.addEventListener('click', function (e) {
      var t = e.target; if (!t || !t.closest) return;
      if (t === mask || t.closest('#wr-rel-restore-x') || t.closest('#wr-rel-restore-cancel')) { mask.remove(); return; }
      if (t.closest('#wr-rel-restore-merge')) { e.preventDefault(); finish('merge'); return; }
      if (t.closest('#wr-rel-restore-overwrite')) { e.preventDefault(); if (confirmCb.checked) finish('overwrite'); }
    });
    return diff;
  }
  function downloadFile(filename, content, mime) {
    var blob = new Blob([content], { type: mime || 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 800);
  }
  function openPasswordModal(mode) {
    state.passwordMode = mode;
    var old = document.getElementById('wr-rel-pwd-mask'); if (old) old.remove();
    var mask = document.createElement('div');
    mask.id = 'wr-rel-pwd-mask'; mask.className = 'wr-auth-mask';
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-rel-card" role="dialog" aria-modal="true" aria-label="备份口令">' +
      '<div class="wr-auth-head"><div><div class="wr-auth-title">' + (mode === 'export' ? '导出加密备份' : '输入备份口令') + '</div><div class="wr-auth-sub">使用现有 AES-GCM 加密实现；口令不会保存或上传，请自行牢记。</div></div><button type="button" class="wr-auth-close" id="wr-rel-pwd-x" aria-label="关闭">×</button></div>' +
      '<label class="wr-rel-field">备份口令<input type="password" class="glass-input" id="wr-rel-pwd-input" autocomplete="new-password" placeholder="至少 6 位"></label>' +
      (mode === 'import' ? '<label class="wr-rel-field">再次输入确认<input type="password" class="glass-input" id="wr-rel-pwd-confirm" placeholder="可选：导入时无需重复"></label>' : '') +
      '<div class="wr-rel-actions"><button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-rel-pwd-ok">' + (mode === 'export' ? '导出加密文件' : '解密并预览') + '</button><button type="button" class="glass-btn wr-loop-small-btn" id="wr-rel-pwd-cancel">取消</button></div>' +
    '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', async function (e) {
      var t = e.target; if (!t || !t.closest) return;
      if (t === mask || t.closest('#wr-rel-pwd-x') || t.closest('#wr-rel-pwd-cancel')) { mask.remove(); return; }
      if (t.closest('#wr-rel-pwd-ok')) {
        e.preventDefault();
        var pwd = String((mask.querySelector('#wr-rel-pwd-input') || {}).value || '');
        if (pwd.length < 6) { toast('口令至少 6 位'); return; }
        if (mode === 'export') {
          try {
            var dataWithAux = Object.assign({}, buildBackupPayload().data, { __wrAuxBackup: buildBackupPayload().data });
            var enc = await D.encryptBackup(dataWithAux, pwd);
            downloadFile('wisdom-backup-' + dateKey(new Date()) + '.wplat', enc, 'application/json;charset=utf-8');
            mask.remove(); toast('已导出加密备份（AES-GCM）');
          } catch (_) { toast('导出加密备份失败'); }
        } else {
          var text = state.pendingBackup || '';
          mask.remove();
          try {
            var dec = await D.decryptBackup(text, pwd);
            openRestorePreview({ app: 'wisdom_platform', format: 'wisdom-platform-encrypted-v1', data: dec });
          } catch (_) { toast('解密失败：口令错误或文件损坏'); }
        }
      }
    });
  }
  async function handleBackupFile(file) {
    if (!file) return;
    var text = '';
    try { text = await file.text(); } catch (_) { toast('读取备份文件失败'); return; }
    var parsed = null;
    try { parsed = JSON.parse(text); } catch (_) { toast('备份文件不是有效 JSON'); return; }
    if (parsed && parsed.format === 'wisdom-platform-encrypted-v1') {
      state.pendingBackup = text;
      openPasswordModal('import');
      return;
    }
    try { openRestorePreview(parsed); } catch (err) { toast('恢复失败：' + (err.message || '格式无法识别')); }
  }

  /* ---------------- 缓存管理 ---------------- */
  function cacheItems() {
    return CACHE_KEYS.map(function (c) {
      var val = null;
      try { val = localStorage.getItem(c[0]); } catch (_) {}
      return { key: c[0], label: c[1], bytes: val ? val.length * 2 : 0, exists: val != null };
    });
  }
  function storageUsage() {
    try { var n = 0; for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); var v = localStorage.getItem(k) || ''; n += (k.length + v.length) * 2; } return n; } catch (_) { return 0; }
  }
  function fmtBytes(n) { if (n < 1024) return n + ' B'; if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'; return (n / 1024 / 1024).toFixed(2) + ' MB'; }

  /* ---------------- UI ---------------- */
  function statusColor(status) {
    return status === 'synced' ? '#15803d' : status === 'failed' ? '#b91c1c' : status === 'pending' ? '#b45309' : '#475569';
  }
  function updateSyncUi() {
    try {
      var chip = document.getElementById('wr-sync-status-chip');
      if (chip) {
        chip.setAttribute('data-sync-status', state.status);
        var ct = document.getElementById('wr-sync-status-chip-text');
        if (ct && ct.textContent !== state.statusText) ct.textContent = state.statusText;
      }
      var es = document.getElementById('wr-rel-entry-status');
      if (es && es.textContent !== state.statusText) es.textContent = state.statusText;
      var modal = document.getElementById('wr-rel-mask');
      if (modal) {
        var stEl = modal.querySelector('#wr-rel-status');
        if (stEl) {
          if (stEl.textContent !== state.statusText) stEl.textContent = state.statusText;
          if (stEl.getAttribute('data-sync-status') !== state.status) stEl.setAttribute('data-sync-status', state.status);
          stEl.style.color = statusColor(state.status);
        }
        var det = modal.querySelector('#wr-rel-status-detail');
        if (det) { var dhtml = statusDetailHtml(); if (det.getAttribute('data-html') !== dhtml) { det.setAttribute('data-html', dhtml); det.innerHTML = dhtml; } }
        var rb = modal.querySelector('#wr-rel-retry');
        if (rb) { var rtxt = getToken() ? (state.status === 'failed' ? '重试同步' : '立即同步') : '登录后可同步（已保存本机）'; if (rb.textContent !== rtxt) rb.textContent = rtxt; }
        renderCacheList(modal);
      }
    } catch (_) {}
  }
  function statusDetailHtml() {
    var q = getQueue(ownerKey());
    var acc = getAccountState(ownerKey()) || {};
    var lines = [];
    lines.push('当前身份：' + (getToken() ? esc(getEmail()) : '未登录（仅本机）'));
    lines.push('最近本机保存：' + fmtTime(state.lastLocalAt || acc.lastLocalAt));
    if (getToken()) lines.push('最近云端同步：' + (state.lastSyncAt || acc.lastSyncAt ? fmtTime(state.lastSyncAt || acc.lastSyncAt) : '尚无'));
    if (q) lines.push('等待同步队列：1 份快照（' + fmtTime(q.savedAt) + ' 保存，重试 ' + (q.retries || 0) + ' 次）');
    else lines.push('等待同步队列：空');
    if (syncPaused()) lines.push('云同步已暂停（可在账号设置中恢复）');
    if (state.lastError) lines.push('上次错误：' + esc(state.lastError));
    lines.push('说明：本机保存只在当前浏览器生效；只有云端返回成功后才显示「同步完成」。');
    return lines.map(function (l) { return '<div class="wr-rel-line">' + l + '</div>'; }).join('');
  }
  function renderCacheList(modal) {
    var box = modal.querySelector('#wr-rel-cache-list');
    if (!box) return;
    var items = cacheItems();
    var usage = storageUsage();
    var ckey = JSON.stringify(items) + '|' + usage + '|' + state.armedCacheKey;
    if (box.getAttribute('data-cache-sig') === ckey) return;
    box.setAttribute('data-cache-sig', ckey);
    var html = '<div class="wr-rel-cache-usage">本机占用约 ' + fmtBytes(usage) + '（仅浏览器本地）</div>' +
      items.map(function (it) {
        var armed = state.armedCacheKey === it.key;
        return '<div class="wr-rel-cache-row" data-cache-key="' + esc(it.key) + '"><span class="wr-rel-cache-label">' + esc(it.label) + '<span class="wr-rel-cache-size">' + (it.exists ? fmtBytes(it.bytes) : '空') + '</span></span>' +
          (it.exists ? '<button type="button" class="glass-btn wr-loop-small-btn' + (armed ? ' wr-loop-danger-btn' : '') + '" data-cache-clear="' + esc(it.key) + '">' + (armed ? '再次点击确认清理' : '清理缓存') + '</button>' : '<span class="wr-rel-cache-none">无需清理</span>') + '</div>';
      }).join('') +
      '<div class="wr-rel-note">仅清理临时缓存（搜索历史/对话缓存/报告缓存/提醒运行记录），不会删除待办、备忘、模块记录、记忆条目等真实数据。</div>';
    box.innerHTML = html;
  }
  function injectEntry() {
    try {
      var view = document.getElementById('view-settings');
      if (view && view.querySelector('#wr-appearance-mount') && !view.querySelector('#wr-rel-entry')) {
        var card = document.createElement('div');
        card.id = 'wr-rel-entry'; card.className = 'glass-card setting-list stagger-item';
        card.style.marginBottom = '18px';
        card.innerHTML = '<div class="setting-row"><div class="setting-text"><div class="setting-title">数据与同步</div><div class="setting-sub">保存状态、等待同步队列与重试、备份导出/恢复预览、本地缓存管理</div></div>' +
          '<div class="wr-rel-entry-btns"><span class="wr-rel-entry-status" id="wr-rel-entry-status">' + esc(state.statusText) + '</span><button type="button" class="glass-btn wr-loop-small-btn" data-rel-open="1">打开数据与同步</button></div></div>';
        var anchor = view.querySelector('#wr-pet-plus-entry') || view.querySelector('#wr-smart-reminder-mount');
        if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(card, anchor.nextSibling);
        else view.appendChild(card);
      }
      var actions = document.querySelector('.topbar-actions');
      if (actions && !document.getElementById('wr-sync-status-chip')) {
        var chip = document.createElement('button');
        chip.type = 'button'; chip.id = 'wr-sync-status-chip'; chip.className = 'wr-sync-chip';
        chip.setAttribute('data-sync-status', state.status);
        chip.title = '查看数据与同步状态';
        chip.innerHTML = '<span class="wr-sync-dot" aria-hidden="true"></span><span id="wr-sync-status-chip-text">' + esc(state.statusText) + '</span>';
        chip.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openReliabilityModal(); });
        actions.insertBefore(chip, actions.firstChild);
      }
      updateSyncUi();
    } catch (_) {}
  }
  function openReliabilityModal() {
    var old = document.getElementById('wr-rel-mask'); if (old) old.remove();
    var mask = document.createElement('div');
    mask.id = 'wr-rel-mask'; mask.className = 'wr-auth-mask';
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-rel-card" role="dialog" aria-modal="true" aria-label="数据与同步">' +
      '<div class="wr-auth-head"><div><div class="wr-auth-title">🛡️ 数据与同步</div><div class="wr-auth-sub">本机保存、云端同步队列、备份恢复与本地缓存；不把本机保存当作云端成功。</div></div><button type="button" class="wr-auth-close" id="wr-rel-x" aria-label="关闭">×</button></div>' +
      '<div class="wr-rel-status-box"><div class="wr-rel-status-row"><span class="wr-rel-status-label">当前状态</span><b class="wr-rel-status" id="wr-rel-status" data-sync-status="local">已保存到本机</b><button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-rel-retry">立即同步</button></div>' +
      '<div class="wr-rel-status-detail" id="wr-rel-status-detail"></div></div>' +
      '<div class="wr-rel-section"><div class="wr-rel-section-title">本地备份与导出</div>' +
        '<div class="wr-rel-actions"><button type="button" class="glass-btn wr-loop-small-btn" id="wr-rel-export-json">导出 JSON 备份</button><button type="button" class="glass-btn wr-loop-small-btn" id="wr-rel-export-enc">导出加密备份 (.wplat)</button><button type="button" class="glass-btn wr-loop-small-btn" id="wr-rel-import-btn">导入备份（先预览）</button></div>' +
        '<input type="file" id="wr-rel-import-file" accept=".json,.wplat,application/json" hidden>' +
        '<div class="wr-rel-note">导入任何备份前都先展示新增/重复/冲突/可能覆盖数量；覆盖需勾选确认。加密备份沿用现有 AES-GCM 实现，口令不保存。</div></div>' +
      '<div class="wr-rel-section"><div class="wr-rel-section-title">本地缓存管理</div><div id="wr-rel-cache-list"></div></div>' +
      '<div class="wr-rel-section"><div class="wr-rel-section-title">隐私与版本</div>' +
        '<div class="wr-rel-note">数据默认仅存本机；日志不输出记录正文与令牌；客户端不包含模型密钥；不同账号的同步队列/草稿/缓存分离；备份兼容旧版格式（wisdom-platform-backup-v1/v2 与 state JSON）。</div></div>' +
      '<div class="wr-rel-actions wr-rel-foot"><button type="button" class="glass-btn accent" id="wr-rel-ok">关闭</button></div>' +
    '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', function (e) {
      var t = e.target; if (!t || !t.closest) return;
      if (t === mask || t.closest('#wr-rel-x') || t.closest('#wr-rel-ok')) { mask.remove(); return; }
      if (t.closest('#wr-rel-retry')) { e.preventDefault(); retrySync({}); return; }
      if (t.closest('#wr-rel-export-json')) {
        e.preventDefault();
        downloadFile('wisdom-backup-' + dateKey(new Date()) + '.json', JSON.stringify(buildBackupPayload(), null, 2));
        toast('已导出本机备份 JSON');
        return;
      }
      if (t.closest('#wr-rel-export-enc')) { e.preventDefault(); openPasswordModal('export'); return; }
      if (t.closest('#wr-rel-import-btn')) { e.preventDefault(); var fi = document.getElementById('wr-rel-import-file'); if (fi) fi.click(); return; }
      var cc = t.closest('[data-cache-clear]');
      if (cc) {
        e.preventDefault();
        var key = cc.getAttribute('data-cache-clear');
        if (state.armedCacheKey !== key) { state.armedCacheKey = key; mask.querySelector('#wr-rel-cache-list').setAttribute('data-cache-sig', ''); renderCacheList(mask); toast('再次点击同一缓存按钮确认清理'); return; }
        try { localStorage.removeItem(key); } catch (_) {}
        state.armedCacheKey = '';
        mask.querySelector('#wr-rel-cache-list').setAttribute('data-cache-sig', '');
        renderCacheList(mask);
        toast('已清理缓存：' + ((CACHE_KEYS.filter(function (c) { return c[0] === key; })[0] || [])[1] || key));
        return;
      }
    });
    mask.addEventListener('change', function (e) {
      if (e.target && e.target.id === 'wr-rel-import-file') {
        var file = e.target.files && e.target.files[0];
        e.target.value = '';
        handleBackupFile(file);
      }
    });
    updateSyncUi();
  }

  /* ---------------- 事件 ---------------- */
  window.addEventListener('online', function () { try { retrySync({ silent: true }); } catch (_) {} });
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    if (t.closest('[data-rel-open]') || t.closest('#wr-rel-entry')) { e.preventDefault(); if (t.closest('[data-rel-open]') || t.closest('.setting-row')) openReliabilityModal(); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' && e.key !== 'Esc') return;
    ['wr-rel-pwd-mask', 'wr-rel-restore-mask', 'wr-rel-conflict-mask', 'wr-rel-mask'].some(function (id) {
      var m = document.getElementById(id);
      if (m) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); m.remove(); return true; }
      return false;
    });
  }, true);
  // 拦截既有备份文件导入：改为先预览再恢复
  window.addEventListener('change', function (e) {
    var t = e.target;
    if (t && t.id === 'backup-file-input') {
      var file = t.files && t.files[0];
      if (file) {
        e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        t.value = '';
        handleBackupFile(file);
      }
    }
  }, true);

  try { observer = new MutationObserver(function () { injectEntry(); }); observer.observe(document.body, { childList: true, subtree: true }); } catch (_) {}
  injectEntry();
  refreshRuntimeFromAccount();
  setTimeout(function () { try { injectEntry(); refreshRuntimeFromAccount(); if (getToken() && getQueue(ownerKey())) scheduleRetry(1); } catch (_) {} }, 600);

  window.__wrReliabilityBridge = {
    status: function () { return { status: state.status, text: state.statusText, error: state.lastError, owner: ownerKey(), lastLocalAt: state.lastLocalAt, lastSyncAt: state.lastSyncAt, queue: getQueue(ownerKey()), paused: syncPaused() }; },
    refresh: refreshRuntimeFromAccount,
    retry: function (force) { return retrySync({ force: !!force }); },
    open: openReliabilityModal,
    exportPayload: buildBackupPayload,
    computeDiff: function (backupState) { return computeDiff(collectCurrentData(), backupState); },
    previewBackup: openRestorePreview,
    applyRestore: applyRestore,
    importText: function (text) { try { var parsed = JSON.parse(text); if (parsed.format === 'wisdom-platform-encrypted-v1') { state.pendingBackup = text; openPasswordModal('import'); return 'need-password'; } var diff = openRestorePreview(parsed); return { preview: true, totals: diff.totals }; } catch (e) { return { error: String(e.message || e) }; } },
    cacheItems: cacheItems,
    clearCache: function (key) { if (CACHE_KEYS.some(function (c) { return c[0] === key; })) { try { localStorage.removeItem(key); return true; } catch (_) {} } return false; },
    setStatusForTest: function (s) { setStatus(s, ''); },
    debug: function () { return { status: state.status, queueAll: readQueueAll(), stateAll: readStateAll(), owner: ownerKey() }; }
  };
})();
