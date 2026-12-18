/* ==========================================================================
   task-027 · 个人工作流编辑器（顺序工作流）
   - 预设模板：晨间 / 学习 / 睡前 / 运动；可复制模板、新建、编辑步骤、排序、每步时长、另存个人模板
   - 运行：当前步骤、总进度、暂停/继续/退出/放弃、跳过非必要步骤、返回后继续
   - 每步只调用真实模块已有入口，不自动写记录；流程完成不等于健康/消费/学习记录完成
   ========================================================================== */
(function () {
  'use strict';
  var STORE_KEY = 'wisdom_workflows_v1';
  var RUN_KEY = 'wisdom_workflow_run_v1';
  var TOKEN_KEY = 'wisdom_auth_token_v1';
  var EMAIL_KEY = 'wisdom_auth_email_v1';
  var ACTIONS = [
    { key: 'sleep', label: '记录睡眠（打开睡眠模块）', icon: '😴' },
    { key: 'water', label: '喝水（打开记一笔）', icon: '💧' },
    { key: 'schedule', label: '查看日程', icon: '📅' },
    { key: 'today_focus', label: '选择今日重点（打开待办）', icon: '🎯' },
    { key: 'goals', label: '选择学习目标（打开目标拆解）', icon: '📚' },
    { key: 'focus', label: '开始专注（打开专注空间）', icon: '🎧' },
    { key: 'rest', label: '休息（流程内提示，不写记录）', icon: '☕' },
    { key: 'progress', label: '记录进度（打开记一笔）', icon: '📈' },
    { key: 'mood', label: '记录心情（打开记一笔）', icon: '🌤️' },
    { key: 'today_done', label: '查看今日完成（打开待办）', icon: '✅' },
    { key: 'tomorrow', label: '明日安排（打开看明天安排）', icon: '📆' },
    { key: 'evening_review', label: '晚间回顾', icon: '🌙' },
    { key: 'sport', label: '选择训练（打开运动模块）', icon: '🏃' },
    { key: 'timer', label: '开始计时（打开专注空间）', icon: '⏱️' },
    { key: 'record_done', label: '记录完成（打开记一笔）', icon: '📝' },
    { key: 'water_reminder', label: '补水提醒（打开记一笔）', icon: '🥤' },
    { key: 'memo', label: '写备忘（打开备忘录）', icon: '📒' },
    { key: 'custom', label: '自定义提示步骤', icon: '✨' }
  ];
  var ACTION_LABEL = {}; ACTIONS.forEach(function (a) { ACTION_LABEL[a.key] = a.label; });
  var PRESETS = [
    { id: 'tpl_morning', name: '晨间', icon: '🌅', desc: '慢慢开始新的一天', steps: [
      { title: '记录睡眠', action: 'sleep', durationMin: 2, optional: false },
      { title: '喝水', action: 'water', durationMin: 1, optional: false },
      { title: '查看日程', action: 'schedule', durationMin: 2, optional: false },
      { title: '选择今日重点', action: 'today_focus', durationMin: 3, optional: true }
    ] },
    { id: 'tpl_study', name: '学习', icon: '📚', desc: '从目标到专注再到记录', steps: [
      { title: '选择学习目标', action: 'goals', durationMin: 3, optional: false },
      { title: '开始专注', action: 'focus', durationMin: 45, optional: false },
      { title: '休息', action: 'rest', durationMin: 10, optional: true },
      { title: '记录进度', action: 'progress', durationMin: 3, optional: false }
    ] },
    { id: 'tpl_bedtime', name: '睡前', icon: '🌙', desc: '收尾今天，轻轻看明天', steps: [
      { title: '记录心情', action: 'mood', durationMin: 2, optional: false },
      { title: '查看今日完成', action: 'today_done', durationMin: 2, optional: false },
      { title: '明日安排', action: 'tomorrow', durationMin: 3, optional: true },
      { title: '晚间回顾', action: 'evening_review', durationMin: 5, optional: false }
    ] },
    { id: 'tpl_sport', name: '运动', icon: '🏃', desc: '选择训练、计时与补水', steps: [
      { title: '选择训练', action: 'sport', durationMin: 3, optional: false },
      { title: '开始计时', action: 'timer', durationMin: 30, optional: false },
      { title: '记录完成', action: 'record_done', durationMin: 2, optional: false },
      { title: '补水提醒', action: 'water_reminder', durationMin: 1, optional: true }
    ] }
  ];
  var state = { editingId: '', editingPresetId: '', stepsDraft: [] };

  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }
  function nowIso() { return new Date().toISOString(); }
  function newId(p) { return (p || 'wf_') + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6); }
  function ownerKey() {
    try {
      if (!localStorage.getItem(TOKEN_KEY)) return '__local__';
      return String(localStorage.getItem(EMAIL_KEY) || 'account').trim().toLowerCase() || 'account';
    } catch (_) { return '__local__'; }
  }
  function readStore() {
    try {
      var o = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (!o || o.version !== 1 || !o.byOwner || typeof o.byOwner !== 'object') return { version: 1, byOwner: {} };
      return o;
    } catch (_) { return { version: 1, byOwner: {} }; }
  }
  function ownerWorkflows(all) {
    all = all || readStore();
    var k = ownerKey();
    if (!Array.isArray(all.byOwner[k])) all.byOwner[k] = [];
    return all.byOwner[k];
  }
  function writeStore(all) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(all)); } catch (_) {}
    try { window.dispatchEvent(new CustomEvent('wr:workflows-changed')); } catch (_) {}
  }
  function readRuns() {
    try {
      var o = JSON.parse(localStorage.getItem(RUN_KEY) || 'null');
      if (!o || o.version !== 1 || !o.byOwner || typeof o.byOwner !== 'object') return { version: 1, byOwner: {} };
      return o;
    } catch (_) { return { version: 1, byOwner: {} }; }
  }
  function getRun() {
    var o = readRuns();
    var r = o.byOwner[ownerKey()];
    return (r && typeof r === 'object') ? r : null;
  }
  function saveRun(run) {
    var o = readRuns();
    var k = ownerKey();
    if (run) o.byOwner[k] = run; else delete o.byOwner[k];
    try { localStorage.setItem(RUN_KEY, JSON.stringify(o)); } catch (_) {}
    try { window.dispatchEvent(new CustomEvent('wr:workflow-run-changed')); } catch (_) {}
  }
  function listWorkflows() { return clone(ownerWorkflows()); }
  function workflowById(id) {
    return ownerWorkflows().filter(function (w) { return w && w.id === id; })[0] || null;
  }
  function normalizeStep(raw, idx) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var action = ACTION_LABEL[raw.action] ? raw.action : 'custom';
    var mins = Number(raw.durationMin);
    if (!Number.isFinite(mins) || mins < 1) mins = 5;
    if (mins > 180) mins = 180;
    return {
      id: String(raw.id || newId('st_')), title: String(raw.title || ('步骤 ' + (idx + 1))).trim().slice(0, 40) || ('步骤 ' + (idx + 1)),
      action: action, durationMin: Math.round(mins), optional: raw.optional === true
    };
  }
  function normalizeWorkflow(raw, fallback) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var fb = fallback || {};
    var steps = (Array.isArray(raw.steps) ? raw.steps : []).map(normalizeStep);
    return {
      id: String(raw.id || newId('wf_')),
      name: String(raw.name || fb.name || '我的流程').trim().slice(0, 30) || '我的流程',
      icon: String(raw.icon || fb.icon || '🧭').slice(0, 4),
      desc: String(raw.desc || fb.desc || '').slice(0, 80),
      template: raw.template === true,
      createdAt: raw.createdAt || nowIso(),
      updatedAt: raw.updatedAt || nowIso(),
      steps: steps
    };
  }
  function createFromPreset(preset, opts) {
    opts = opts || {};
    var all = readStore();
    var list = ownerWorkflows(all);
    var p = PRESETS.filter(function (x) { return x.id === preset; })[0];
    if (!p) return null;
    var wf = normalizeWorkflow({
      id: newId('wf_'), name: opts.name || (p.name + '流程'), icon: p.icon, desc: p.desc, template: opts.template === true,
      steps: clone(p.steps).map(function (s, i) { return Object.assign({ id: newId('st_') }, s); })
    }, p);
    wf.createdAt = wf.updatedAt = nowIso();
    list.push(wf);
    writeStore(all);
    return wf;
  }
  function saveWorkflow(wf) {
    var all = readStore();
    var list = ownerWorkflows(all);
    wf = normalizeWorkflow(wf);
    var idx = list.findIndex(function (x) { return x && x.id === wf.id; });
    if (idx >= 0) list[idx] = wf; else list.push(wf);
    writeStore(all);
    return wf;
  }
  function deleteWorkflow(id) {
    var all = readStore(); var list = ownerWorkflows(all);
    var n = list.length;
    all.byOwner[ownerKey()] = list.filter(function (x) { return x && x.id !== id; });
    if (all.byOwner[ownerKey()].length === n) return false;
    writeStore(all);
    return true;
  }
  function copyWorkflow(id, asTemplate) {
    var src = workflowById(id);
    if (!src) return null;
    var wf = normalizeWorkflow(clone(src));
    wf.id = newId('wf_');
    wf.name = (src.name + (asTemplate ? ' · 我的模板' : ' 副本')).slice(0, 30);
    wf.template = asTemplate === true;
    wf.createdAt = wf.updatedAt = nowIso();
    wf.steps.forEach(function (s) { s.id = newId('st_'); });
    var all = readStore(); ownerWorkflows(all).push(wf); writeStore(all);
    return wf;
  }

  /* ---------------- 运行器 ---------------- */
  function startWorkflow(id) {
    var wf = workflowById(id);
    if (!wf) return null;
    var existing = getRun();
    if (existing && !existing.finished) {
      // 已有未完成流程时先保留到历史提示，直接以新流程替换运行槽
      toast('已开始新的流程；之前未完成的流程已收起');
    }
    var run = {
      id: newId('run_'), workflowId: wf.id, name: wf.name, icon: wf.icon,
      steps: clone(wf.steps).map(function (s) { return Object.assign({}, s, { status: 'pending' }); }),
      index: 0, paused: false, finished: false, opened: {}, startedAt: nowIso(), updatedAt: nowIso()
    };
    run.index = firstPendingIndex(run);
    saveRun(run);
    closeList();
    openRunner();
    return run;
  }
  function firstPendingIndex(run) {
    for (var i = 0; i < run.steps.length; i++) if (run.steps[i].status === 'pending') return i;
    return run.steps.length;
  }
  function currentStep(run) { return run && run.steps && run.steps[run.index] ? run.steps[run.index] : null; }
  function persistRun(run) { run.updatedAt = nowIso(); saveRun(run); }
  function stepActionOpen(step) {
    if (!step) return false;
    var b = window.__wrWorkbenchBridge || {};
    var k = step.action;
    try {
      if (k === 'sleep') { if (window.__wrOpenModule) { window.__wrOpenModule('sleep'); return true; } }
      if (k === 'water' || k === 'mood' || k === 'progress' || k === 'record_done' || k === 'water_reminder') {
        if (window.__wrOpenQuickCapture) { window.__wrOpenQuickCapture(); return true; }
      }
      if (k === 'schedule') { if (b.openSchedule) { b.openSchedule(); return true; } }
      if (k === 'today_focus' || k === 'today_done') { if (window.__wrOpenModule) { window.__wrOpenModule('tasks'); return true; } }
      if (k === 'goals') { if (b.openGoals) { b.openGoals(); return true; } }
      if (k === 'focus' || k === 'timer') { if (b.openFocus) { b.openFocus(); return true; } }
      if (k === 'tomorrow') { if (b.openTomorrow) { b.openTomorrow(); return true; } }
      if (k === 'evening_review') { if (b.openEveningReview) { b.openEveningReview(); return true; } }
      if (k === 'sport') { if (window.__wrOpenModule) { window.__wrOpenModule('sports'); return true; } }
      if (k === 'memo') { if (window.__wrOpenModule) { window.__wrOpenModule('memo'); return true; } }
    } catch (_) {}
    return false;
  }
  function executeCurrentStep(opts) {
    var run = getRun();
    if (!run || run.finished) return { ok: false, reason: 'no-run' };
    if (run.paused) { toast('流程已暂停，先点「继续」再执行'); return { ok: false, reason: 'paused' }; }
    var step = currentStep(run);
    if (!step) return { ok: false, reason: 'no-step' };
    if (step.status === 'done' || step.status === 'skipped') { toast('该步骤已完成，不会重复执行或写入'); return { ok: false, reason: 'done' }; }
    if (step.action === 'rest' || step.action === 'custom') {
      run.opened[step.id] = true; persistRun(run);
      toast(step.action === 'rest' ? ('休息 ' + step.durationMin + ' 分钟：流程内提示，不写记录') : ('提示步骤：' + step.title));
      if (!opts || !opts.silent) renderRunner();
      return { ok: true, opened: false, hint: true };
    }
    var ok = stepActionOpen(step);
    run.opened[step.id] = true;
    persistRun(run);
    if (!opts || !opts.silent) renderRunner();
    if (!ok) toast('没有找到该步骤对应的模块入口，可跳过（非必要步骤）或继续');
    return { ok: ok, opened: true };
  }
  function completeCurrentStep() {
    var run = getRun();
    if (!run || run.finished) return false;
    if (run.paused) { toast('流程已暂停，先点「继续」'); return false; }
    var step = currentStep(run);
    if (!step) return false;
    if (step.status !== 'done') { step.status = 'done'; step.doneAt = nowIso(); }
    run.index = firstPendingIndex(run);
    if (run.index >= run.steps.length) {
      run.finished = true; run.finishedAt = nowIso(); run.paused = true;
    }
    persistRun(run);
    renderRunner();
    if (run.finished) toast('流程步骤已走完（真实记录仍以各模块保存为准）');
    return true;
  }
  function skipCurrentStep(force) {
    var run = getRun();
    if (!run || run.finished) return false;
    var step = currentStep(run);
    if (!step) return false;
    if (!step.optional && !force) { toast('必要步骤不可跳过；可以先完成它'); return false; }
    if (step.status === 'done') { toast('该步骤已完成'); return false; }
    step.status = 'skipped'; step.skippedAt = nowIso();
    run.index = firstPendingIndex(run);
    if (run.index >= run.steps.length) { run.finished = true; run.finishedAt = nowIso(); run.paused = true; }
    persistRun(run);
    renderRunner();
    return true;
  }
  function pauseRun(paused) {
    var run = getRun();
    if (!run || run.finished) return false;
    run.paused = paused === undefined ? !run.paused : !!paused;
    persistRun(run);
    renderRunner();
    return true;
  }
  function exitRun() {
    var run = getRun();
    if (run && !run.finished) { run.paused = true; persistRun(run); }
    closeRunner();
    toast(run && !run.finished ? '已暂停并保存进度，可从「个人工作流」继续' : '流程已结束');
  }
  function abandonRun() {
    saveRun(null);
    closeRunner();
    toast('已放弃当前流程（不会删除任何真实记录）');
  }

  function closeRunner() { var m = document.getElementById('wr-wf-run-mask'); if (m) m.remove(); }
  function openRunner() {
    closeRunner();
    var mask = document.createElement('div');
    mask.id = 'wr-wf-run-mask'; mask.className = 'wr-auth-mask wr-wf-run-mask';
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-wf-run-card" role="dialog" aria-modal="true" aria-label="工作流运行"></div>';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) exitRun(); });
    renderRunner();
  }
  function renderRunner() {
    var mask = document.getElementById('wr-wf-run-mask');
    if (!mask) return;
    var card = mask.querySelector('.wr-wf-run-card');
    var run = getRun();
    if (!run) { closeRunner(); return; }
    var total = run.steps.length;
    var doneCount = run.steps.filter(function (s) { return s.status === 'done'; }).length;
    var skippedCount = run.steps.filter(function (s) { return s.status === 'skipped'; }).length;
    var step = currentStep(run);
    var pct = total ? Math.round(((doneCount + skippedCount) / total) * 100) : 0;
    var stepsHtml = run.steps.map(function (s, i) {
      var st = s.status === 'done' ? 'done' : s.status === 'skipped' ? 'skipped' : (i === run.index && !run.finished ? 'current' : 'pending');
      return '<div class="wr-wf-run-step ' + st + '" data-wf-run-step="' + esc(s.id) + '">' +
        '<span class="wr-wf-run-step-ico" aria-hidden="true">' + (st === 'done' ? '✅' : st === 'skipped' ? '⏭️' : st === 'current' ? '▶️' : '○') + '</span>' +
        '<span class="wr-wf-run-step-title">' + esc(s.title) + '</span>' +
        '<span class="wr-wf-run-step-meta">' + s.durationMin + ' 分钟' + (s.optional ? ' · 可选' : '') + '</span></div>';
    }).join('');
    var curHtml = '';
    if (run.finished) {
      curHtml = '<div class="wr-wf-complete" id="wr-wf-run-complete"><div class="wr-wf-complete-title">🎉 流程步骤已全部走完</div>' +
        '<div class="wr-wf-complete-desc">已完成 ' + doneCount + ' 步' + (skippedCount ? ('，跳过 ' + skippedCount + ' 步') : '') + '。工作流完成只代表流程推进，不会把健康、消费或学习记录标记为已完成；真实记录仍以各模块保存为准。' + '</div>' +
        '<button type="button" class="glass-btn accent" id="wr-wf-run-finish">完成并关闭</button></div>';
    } else if (step) {
      curHtml = '<div class="wr-wf-current" id="wr-wf-current" data-wf-current-step="' + esc(step.id) + '">' +
        '<div class="wr-wf-current-head"><span class="wr-wf-current-eyebrow">当前步骤 · 第 ' + (run.index + 1) + ' / ' + total + ' 步</span>' +
        (step.optional ? '<span class="wr-wf-optional-tag">非必要步骤，可跳过</span>' : '<span class="wr-wf-required-tag">必要步骤</span>') + '</div>' +
        '<div class="wr-wf-current-title">' + esc(step.title) + '</div>' +
        '<div class="wr-wf-current-meta">' + esc(ACTION_LABEL[step.action] || step.action) + ' · 建议 ' + step.durationMin + ' 分钟' + (run.opened[step.id] ? ' · 已打开对应模块' : '') + '</div>' +
        '<div class="wr-wf-current-actions">' +
          '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-wf-run-exec"' + (run.paused ? ' disabled' : '') + '>执行这一步</button>' +
          '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-wf-run-done"' + (run.paused ? ' disabled' : '') + '>完成此步</button>' +
          '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-wf-run-skip"' + (!step.optional || run.paused ? ' disabled' : '') + ' title="' + (step.optional ? '跳过这个非必要步骤' : '必要步骤不可跳过') + '">' + (step.optional ? '跳过此步' : '必要步骤不可跳过') + '</button>' +
        '</div>' +
        '<div class="wr-wf-note">调用的是对应模块的真实入口；流程只记录步骤进度，不会自动写入健康、消费或学习记录，也不会重复写入已完成步骤。</div>' +
      '</div>';
    }
    card.innerHTML = '<div class="wr-auth-head"><div><div class="wr-auth-title">' + esc(run.icon || '🧭') + ' ' + esc(run.name) + '</div>' +
      '<div class="wr-auth-sub">' + (run.finished ? '流程已结束' : (run.paused ? '已暂停 · 进度已自动保存' : '进行中 · 进度自动保存')) + '</div></div>' +
      '<button type="button" class="wr-auth-close" id="wr-wf-run-x" aria-label="暂停并退出流程">×</button></div>' +
      '<div class="wr-wf-progress"><div class="wr-wf-progress-text" id="wr-wf-progress-text">第 ' + Math.min(run.index + 1, total) + ' / ' + total + ' 步 · 已完成 ' + doneCount + ' 步' + (skippedCount ? ' · 跳过 ' + skippedCount + ' 步' : '') + '</div>' +
      '<div class="wr-wf-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></div></div>' +
      curHtml +
      '<div class="wr-wf-steps-list">' + stepsHtml + '</div>' +
      '<div class="wr-wf-run-actions">' +
        (run.finished ? '' : '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-wf-run-pause">' + (run.paused ? '继续流程' : '暂停') + '</button>') +
        (run.finished ? '' : '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-wf-run-exit">保存并退出</button>') +
        '<button type="button" class="glass-btn wr-loop-small-btn wr-loop-danger-btn" id="wr-wf-run-abandon">' + (run.finished ? '关闭' : '放弃流程') + '</button>' +
      '</div>';
  }

  /* ---------------- 列表与编辑器 ---------------- */
  function closeList() { var m = document.getElementById('wr-wf-mask'); if (m) m.remove(); }
  function openList(trigger) {
    closeList();
    var mask = document.createElement('div');
    mask.id = 'wr-wf-mask'; mask.className = 'wr-auth-mask wr-wf-mask';
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-wf-card" role="dialog" aria-modal="true" aria-label="个人工作流"></div>';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closeList(); });
    renderList();
  }
  function renderList() {
    var mask = document.getElementById('wr-wf-mask');
    if (!mask) return;
    var card = mask.querySelector('.wr-wf-card');
    var uf = listWorkflows();
    var run = getRun();
    var runHtml = '';
    if (run && !run.finished) {
      var cur = currentStep(run);
      runHtml = '<div class="wr-wf-continue" id="wr-wf-continue"><div><b>继续未完成的流程：' + esc(run.name) + '</b>' +
        '<span class="wr-wf-continue-sub">' + (run.paused ? '已暂停' : '进行中') + ' · 第 ' + Math.min(run.index + 1, run.steps.length) + ' / ' + run.steps.length + ' 步' + (cur ? (' · 下一步：' + esc(cur.title)) : '') + '</span></div>' +
        '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-wf-continue-btn">继续流程</button></div>';
    }
    var myHtml = uf.length ? uf.map(function (w) {
      return '<div class="wr-wf-item" data-wf-id="' + esc(w.id) + '">' +
        '<div class="wr-wf-item-head"><span class="wr-wf-item-icon" aria-hidden="true">' + esc(w.icon || '🧭') + '</span>' +
        '<span class="wr-wf-item-name">' + esc(w.name) + (w.template ? ' <span class="wr-wf-tpl-tag">个人模板</span>' : '') + '</span></div>' +
        '<div class="wr-wf-item-steps">' + w.steps.map(function (s, i) { return (i ? ' → ' : '') + esc(s.title) + '(' + s.durationMin + '′)' + (s.optional ? '*' : ''); }).join('') + '</div>' +
        '<div class="wr-wf-item-actions">' +
          '<button type="button" class="glass-btn accent wr-loop-small-btn" data-wf-act="start" data-id="' + esc(w.id) + '">开始流程</button>' +
          '<button type="button" class="glass-btn wr-loop-small-btn" data-wf-act="edit" data-id="' + esc(w.id) + '">编辑</button>' +
          '<button type="button" class="glass-btn wr-loop-small-btn" data-wf-act="copy" data-id="' + esc(w.id) + '">复制</button>' +
          '<button type="button" class="glass-btn wr-loop-small-btn" data-wf-act="template" data-id="' + esc(w.id) + '">保存为个人模板</button>' +
          '<button type="button" class="glass-btn wr-loop-small-btn wr-loop-danger-btn" data-wf-act="delete" data-id="' + esc(w.id) + '">删除</button>' +
        '</div></div>';
    }).join('') : '<div class="wr-wf-empty">还没有自己的流程。可以从下方预设模板复制模板，或点击「新建流程」。</div>';
    var tplHtml = PRESETS.map(function (p) {
      return '<div class="wr-wf-template" data-wf-preset="' + esc(p.id) + '">' +
        '<div class="wr-wf-item-head"><span class="wr-wf-item-icon" aria-hidden="true">' + esc(p.icon) + '</span><span class="wr-wf-item-name">' + esc(p.name) + '流程</span></div>' +
        '<div class="wr-wf-tpl-desc">' + esc(p.desc) + '</div>' +
        '<div class="wr-wf-item-steps">' + p.steps.map(function (s, i) { return (i ? ' → ' : '') + esc(s.title) + '(' + s.durationMin + '′)' + (s.optional ? '*' : ''); }).join('') + '</div>' +
        '<div class="wr-wf-item-actions">' +
          '<button type="button" class="glass-btn accent wr-loop-small-btn" data-wf-preset-start="' + esc(p.id) + '">用模板开始</button>' +
          '<button type="button" class="glass-btn wr-loop-small-btn" data-wf-preset-copy="' + esc(p.id) + '">复制模板</button>' +
        '</div></div>';
    }).join('');
    card.innerHTML = '<div class="wr-auth-head"><div><div class="wr-auth-title">🧭 个人工作流</div><div class="wr-auth-sub">把常做的事串成顺序步骤；每次只调用模块真实入口，不会自动写记录或把流程完成当作记录完成。</div></div>' +
      '<button type="button" class="wr-auth-close" id="wr-wf-x" aria-label="关闭个人工作流">×</button></div>' +
      runHtml +
      '<div class="wr-wf-toolbar"><button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-wf-new">＋ 新建流程</button>' +
      '<span class="wr-wf-tip">* 标记的为非必要步骤，运行时可跳过</span></div>' +
      '<div class="wr-wf-section-title">我的流程与个人模板 <span class="wr-wf-count">' + uf.length + '</span></div>' +
      '<div id="wr-wf-my-list">' + myHtml + '</div>' +
      '<div class="wr-wf-section-title">预设模板</div>' +
      '<div class="wr-wf-templates">' + tplHtml + '</div>';
  }
  function closeEditor() { var m = document.getElementById('wr-wf-edit-mask'); if (m) m.remove(); state.editingId = ''; state.editingPresetId = ''; state.stepsDraft = []; }
  function openEditor(id, presetId) {
    closeEditor();
    var wf;
    if (presetId) {
      var p = PRESETS.filter(function (x) { return x.id === presetId; })[0];
      if (!p) return;
      wf = normalizeWorkflow({ id: newId('wf_'), name: p.name + '流程', icon: p.icon, desc: p.desc, template: false, steps: clone(p.steps).map(function (s) { return Object.assign({ id: newId('st_') }, s); }) }, p);
      state.editingPresetId = presetId;
      state.editingId = '';
    } else if (id) {
      wf = workflowById(id);
      if (!wf) return;
      state.editingId = id;
    } else {
      wf = normalizeWorkflow({ id: newId('wf_'), name: '我的新流程', icon: '✨', desc: '自定义顺序流程', steps: [
        { id: newId('st_'), title: '选择今天想做的事', action: 'today_focus', durationMin: 3, optional: false }
      ] });
      state.editingId = '';
    }
    state.editingData = clone(wf);
    state.stepsDraft = clone(wf.steps);
    var mask = document.createElement('div');
    mask.id = 'wr-wf-edit-mask'; mask.className = 'wr-auth-mask wr-wf-edit-mask';
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-wf-edit-card" role="dialog" aria-modal="true" aria-label="编辑工作流"></div>';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closeEditor(); });
    renderEditor();
  }
  function syncEditorFields() {
    var mask = document.getElementById('wr-wf-edit-mask');
    if (!mask || !state.editingData) return;
    var nameEl = mask.querySelector('#wr-wf-edit-name'); if (nameEl) state.editingData.name = nameEl.value;
    var rows = mask.querySelectorAll('.wr-wf-step-edit');
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i], idx = Number(row.getAttribute('data-idx'));
      if (!state.stepsDraft[idx]) continue;
      var t = row.querySelector('[data-wf-field="title"]');
      var a = row.querySelector('[data-wf-field="action"]');
      var d = row.querySelector('[data-wf-field="duration"]');
      var o = row.querySelector('[data-wf-field="optional"]');
      if (t) state.stepsDraft[idx].title = t.value;
      if (a) state.stepsDraft[idx].action = a.value;
      if (d) state.stepsDraft[idx].durationMin = Number(d.value) || 5;
      if (o) state.stepsDraft[idx].optional = !!o.checked;
    }
  }
  function renderEditor(skipSync) {
    var mask = document.getElementById('wr-wf-edit-mask');
    if (!mask || !state.editingData) return;
    if (!skipSync) syncEditorFields();
    var card = mask.querySelector('.wr-wf-edit-card');
    var stepsHtml = state.stepsDraft.map(function (s, i) {
      return '<div class="wr-wf-step-edit" data-idx="' + i + '">' +
        '<div class="wr-wf-step-edit-head"><span>步骤 ' + (i + 1) + '</span><span class="wr-wf-order-btns">' +
          '<button type="button" class="wr-qc-link-btn" data-wf-step-up="' + i + '" aria-label="上移步骤"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button type="button" class="wr-qc-link-btn" data-wf-step-down="' + i + '" aria-label="下移步骤"' + (i === state.stepsDraft.length - 1 ? ' disabled' : '') + '>↓</button>' +
          '<button type="button" class="wr-qc-link-btn danger" data-wf-step-del="' + i + '" aria-label="删除步骤">删除</button>' +
        '</span></div>' +
        '<input type="text" class="glass-input" data-wf-field="title" maxlength="40" value="' + esc(s.title) + '" placeholder="步骤名称" aria-label="步骤 ' + (i + 1) + ' 名称">' +
        '<div class="wr-wf-step-edit-row">' +
          '<select class="glass-input" data-wf-field="action" aria-label="步骤动作">' + ACTIONS.map(function (a) { return '<option value="' + esc(a.key) + '"' + (a.key === s.action ? ' selected' : '') + '>' + esc(a.icon + ' ' + a.label) + '</option>'; }).join('') + '</select>' +
          '<label class="wr-wf-step-dur">时长 <input type="number" class="glass-input" data-wf-field="duration" min="1" max="180" value="' + esc(s.durationMin) + '" aria-label="步骤时长（分钟）"> 分钟</label>' +
          '<label class="wr-wf-step-opt"><input type="checkbox" data-wf-field="optional"' + (s.optional ? ' checked' : '') + '> 非必要（可跳过）</label>' +
        '</div></div>';
    }).join('');
    card.innerHTML = '<div class="wr-auth-head"><div><div class="wr-auth-title">编辑工作流</div><div class="wr-auth-sub">支持添加、删除、调整顺序与每步时长；步骤只调用已有模块入口，不直接写入记录。</div></div>' +
      '<button type="button" class="wr-auth-close" id="wr-wf-edit-x" aria-label="关闭编辑">×</button></div>' +
      '<div class="wr-wf-edit-body">' +
        '<label class="wr-wf-field">流程名称<input type="text" class="glass-input" id="wr-wf-edit-name" maxlength="30" value="' + esc(state.editingData.name) + '"></label>' +
        '<div id="wr-wf-edit-steps">' + stepsHtml + '</div>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-wf-add-step">＋ 添加步骤</button>' +
      '</div>' +
      '<div class="wr-wf-edit-actions">' +
        '<button type="button" class="glass-btn accent" id="wr-wf-edit-save">保存流程</button>' +
        '<button type="button" class="glass-btn" id="wr-wf-save-template">保存为个人模板</button>' +
        '<button type="button" class="glass-btn" id="wr-wf-edit-cancel">取消</button>' +
      '</div>';
  }
  function saveEditor(asTemplate) {
    if (!state.editingData) return;
    syncEditorFields();
    var mask = document.getElementById('wr-wf-edit-mask');
    var nameEl = mask && mask.querySelector('#wr-wf-edit-name');
    var name = nameEl ? String(nameEl.value || '').trim().slice(0, 30) : state.editingData.name;
    if (!name) { toast('流程名称不能为空'); if (nameEl) nameEl.focus(); return; }
    if (!state.stepsDraft.length) { toast('至少保留一个步骤'); return; }
    var steps = state.stepsDraft.map(function (s, i) {
      var m = Number(s.durationMin);
      if (!Number.isFinite(m) || m < 1 || m > 180) m = 5;
      return normalizeStep({ id: s.id || newId('st_'), title: String(s.title || '').trim() || ('步骤 ' + (i + 1)), action: s.action, durationMin: Math.round(m), optional: !!s.optional }, i);
    });
    var wf = normalizeWorkflow({
      id: state.editingId || state.editingData.id || newId('wf_'), name: name, icon: state.editingData.icon || '🧭', desc: state.editingData.desc || '',
      template: asTemplate === true || state.editingData.template === true, createdAt: state.editingData.createdAt, updatedAt: nowIso(), steps: steps
    });
    saveWorkflow(wf);
    closeEditor();
    toast(asTemplate ? '已保存为个人模板：' + wf.name : '已保存流程：' + wf.name);
    if (document.getElementById('wr-wf-mask')) renderList();
  }

  /* ---------------- 事件 ---------------- */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    // 列表
    var list = document.getElementById('wr-wf-mask');
    if (list && list.contains(t)) {
      if (t.closest('#wr-wf-x')) { e.preventDefault(); closeList(); return; }
      if (t.closest('#wr-wf-new')) { e.preventDefault(); openEditor('', ''); return; }
      if (t.closest('#wr-wf-continue-btn')) { e.preventDefault(); closeList(); openRunner(); return; }
      var pstart = t.closest('[data-wf-preset-start]');
      if (pstart) {
        e.preventDefault();
        var wfTmp = createFromPreset(pstart.getAttribute('data-wf-preset-start'));
        if (wfTmp) { renderList(); startWorkflow(wfTmp.id); }
        return;
      }
      var pcopy = t.closest('[data-wf-preset-copy]');
      if (pcopy) {
        e.preventDefault();
        var cp = createFromPreset(pcopy.getAttribute('data-wf-preset-copy'), { template: false });
        if (cp) { renderList(); toast('已复制模板为「' + cp.name + '」，可编辑调整'); }
        return;
      }
      var act = t.closest('[data-wf-act]');
      if (act) {
        e.preventDefault();
        var a = act.getAttribute('data-wf-act'), id = act.getAttribute('data-id');
        if (a === 'start') { closeList(); startWorkflow(id); return; }
        if (a === 'edit') { openEditor(id, ''); return; }
        if (a === 'copy') { var c2 = copyWorkflow(id, false); renderList(); toast(c2 ? ('已复制为「' + c2.name + '」') : '复制失败'); return; }
        if (a === 'template') { var w = workflowById(id); if (w) { w.template = true; w.updatedAt = nowIso(); saveWorkflow(w); renderList(); toast('已保存为个人模板'); } return; }
        if (a === 'delete') { if (deleteWorkflow(id)) { renderList(); toast('已删除流程（不影响真实记录）'); } return; }
      }
    }
    // 运行器
    var runMask = document.getElementById('wr-wf-run-mask');
    if (runMask && runMask.contains(t)) {
      if (t.closest('#wr-wf-run-x') || t.closest('#wr-wf-run-exit')) { e.preventDefault(); exitRun(); return; }
      if (t.closest('#wr-wf-run-abandon')) {
        e.preventDefault();
        var r = getRun();
        if (r && r.finished) { saveRun(null); closeRunner(); return; }
        abandonRun();
        return;
      }
      if (t.closest('#wr-wf-run-exec')) { e.preventDefault(); executeCurrentStep(); return; }
      if (t.closest('#wr-wf-run-done')) { e.preventDefault(); completeCurrentStep(); return; }
      if (t.closest('#wr-wf-run-skip')) { e.preventDefault(); skipCurrentStep(); return; }
      if (t.closest('#wr-wf-run-pause')) { e.preventDefault(); var rr = getRun(); if (rr) pauseRun(!rr.paused); return; }
      if (t.closest('#wr-wf-run-finish')) { e.preventDefault(); saveRun(null); closeRunner(); toast('流程已结束'); return; }
    }
    // 编辑器
    var ed = document.getElementById('wr-wf-edit-mask');
    if (ed && ed.contains(t)) {
      if (t.closest('#wr-wf-edit-cancel') || t.closest('#wr-wf-edit-x')) { e.preventDefault(); closeEditor(); return; }
      if (t.closest('#wr-wf-edit-save')) { e.preventDefault(); saveEditor(false); return; }
      if (t.closest('#wr-wf-save-template')) { e.preventDefault(); saveEditor(true); return; }
      if (t.closest('#wr-wf-add-step')) {
        e.preventDefault(); syncEditorFields();
        state.stepsDraft.push({ id: newId('st_'), title: '新步骤', action: 'custom', durationMin: 5, optional: true });
        renderEditor(true); return;
      }
      var up = t.closest('[data-wf-step-up]');
      if (up) { e.preventDefault(); syncEditorFields(); var i = Number(up.getAttribute('data-wf-step-up')); if (i > 0) { var tmp = state.stepsDraft[i]; state.stepsDraft[i] = state.stepsDraft[i - 1]; state.stepsDraft[i - 1] = tmp; renderEditor(true); } return; }
      var dn = t.closest('[data-wf-step-down]');
      if (dn) { e.preventDefault(); syncEditorFields(); var j = Number(dn.getAttribute('data-wf-step-down')); if (j < state.stepsDraft.length - 1) { var tmp2 = state.stepsDraft[j]; state.stepsDraft[j] = state.stepsDraft[j + 1]; state.stepsDraft[j + 1] = tmp2; renderEditor(true); } return; }
      var del = t.closest('[data-wf-step-del]');
      if (del) { e.preventDefault(); syncEditorFields(); var k = Number(del.getAttribute('data-wf-step-del')); state.stepsDraft.splice(k, 1); renderEditor(true); return; }
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' && e.key !== 'Esc') return;
    var ed = document.getElementById('wr-wf-edit-mask'); if (ed) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); closeEditor(); return; }
    var run = document.getElementById('wr-wf-run-mask'); if (run) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); exitRun(); return; }
    var list = document.getElementById('wr-wf-mask'); if (list) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); closeList(); }
  }, true);

  window.__wrOpenWorkflows = openList;
  window.__wrWorkflowBridge = {
    open: openList, close: closeList, openRunner: openRunner, closeRunner: closeRunner,
    list: listWorkflows, presets: function () { return clone(PRESETS); },
    start: startWorkflow, run: function () { return clone(getRun()); },
    executeStep: function () { return executeCurrentStep({ silent: true }); },
    completeStep: completeCurrentStep, skipStep: function (force) { return skipCurrentStep(force === true); },
    pause: function () { return pauseRun(true); }, resume: function () { return pauseRun(false); },
    exit: exitRun, abandon: abandonRun, create: openEditor, openEditor: openEditor,
    save: function (wf) { return saveWorkflow(wf); }, copy: copyWorkflow, remove: deleteWorkflow,
    actions: ACTIONS.map(function (a) { return { key: a.key, label: a.label }; }),
    debug: function () { return { owner: ownerKey(), workflows: listWorkflows(), run: clone(getRun()) }; }
  };
})();
