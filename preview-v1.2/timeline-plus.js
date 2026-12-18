/* ==========================================================================
   task-028 · 个人生活时间线（升级现有时间轴弹层）
   - 复用 #wr-timeline-mask 与旧时间轴记录增删改/导出能力，在上方注入生活时间线
   - 日/周/月/日历视图、分类筛选、关键词搜索、分页按需加载
   - 聚合真实记录（待办完成/日程/消费/备忘/学习计划/专注/回顾/健康生活/自定义记录）
   - 同活动关联记录合并展示并可展开明细；查看/编辑/返回来源/关联待办日程/导出选定日期
   ========================================================================== */
(function () {
  'use strict';
  var TOKEN_KEY = 'wisdom_auth_token_v1';
  var EMAIL_KEY = 'wisdom_auth_email_v1';
  var VIEW_LABEL = { day: '日视图', week: '周视图', month: '月视图', calendar: '日历视图' };
  var CATS = [
    ['all', '全部分类'], ['task', '待办'], ['schedule', '日程'], ['focus', '专注'], ['expense', '消费'],
    ['memo', '备忘'], ['goal', '学习计划'], ['review', '回顾'], ['health', '健康与生活'], ['other', '其他记录']
  ];
  var CAT_LABEL = {}; CATS.forEach(function (c) { CAT_LABEL[c[0]] = c[1]; });
  var MODULE_LABEL = { task: '待办', schedule: '日程', focus: '专注记录', expense: '消费记录', memo: '备忘录', goal: '学习计划', review: '回顾', health: '健康与生活记录', other: '自定义模块' };
  var state = {
    view: 'day', anchor: '', cat: 'all', q: '', limit: 30, editingId: '', detailId: '',
    injectedFor: null, observer: null
  };

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayKey() { return dateKey(new Date()); }
  function parseDateKey(k) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(k || ''));
    if (!m) return new Date();
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  function addDaysKey(k, n) { var d = parseDateKey(k); d.setDate(d.getDate() + n); return dateKey(d); }
  function addMonthsKey(k, n) { var d = parseDateKey(k); d.setDate(1); d.setMonth(d.getMonth() + n); return dateKey(d); }
  function fmtHM(d) { return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function toDateKey(v) {
    if (!v) return '';
    var s = String(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var d = new Date(s);
    return isNaN(d.getTime()) ? '' : dateKey(d);
  }
  function toTime(v) {
    if (!v) return '';
    var m = /T(\d{2}):(\d{2})/.exec(String(v));
    if (m) {
      // 带 Z 或时区偏移按本地时间
      if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(String(v))) { var d = new Date(v); if (!isNaN(d.getTime())) return fmtHM(d); }
      return m[1] + ':' + m[2];
    }
    var d = new Date(v);
    return isNaN(d.getTime()) ? '' : fmtHM(d);
  }
  function ownerKey() {
    try {
      if (!localStorage.getItem(TOKEN_KEY)) return '__local__';
      return String(localStorage.getItem(EMAIL_KEY) || 'account').trim().toLowerCase() || 'account';
    } catch (_) { return '__local__'; }
  }
  function readJSON(k, fb) { try { var r = localStorage.getItem(k); return r == null ? fb : JSON.parse(r); } catch (_) { return fb; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }

  /* ---------------- 聚合真实记录 ---------------- */
  function collectEntries() {
    var out = [];
    var owner = ownerKey();
    var st = readJSON('wisdom_platform_web_v1', {}) || {};
    function add(e) {
      if (!e || !e.date) return;
      e.time = e.time || '';
      e.categories = Array.isArray(e.categories) ? e.categories : [e.category];
      e.refs = e.refs || {};
      e.searchText = (e.title + ' ' + (e.detail || '') + ' ' + (e.source || '') + ' ' + (e.goal || '')).toLowerCase();
      out.push(e);
    }
    // 已完成待办
    (Array.isArray(st.tasks) ? st.tasks : []).forEach(function (t) {
      if (!t || !t.done) return;
      var when = t.doneAt || t.updatedAt || t.dueAt || t.createdAt || '';
      var dk = toDateKey(when);
      if (!dk) return;
      var tm = toTime(t.doneAt || t.updatedAt || '');
      add({ id: 'task:' + t.id, sourceKey: 'task', sourceId: String(t.id), category: 'task', title: String(t.title || '已完成待办'), time: tm, date: dk,
        detail: '已完成待办' + (t.category ? ' · ' + (t.category === 'work' ? '工作' : (t.category === 'life' ? '生活' : '其他')) : ''),
        source: '待办', goal: t.goalTitle || '', raw: t, refs: { taskId: String(t.id) }, editable: true });
    });
    // 日程
    (readJSON('wisdom_schedule_events_v1', []) || []).forEach(function (e) {
      if (!e || !e.title || e.cancelledAt) return;
      var dk = toDateKey(e.startAt);
      if (!dk) return;
      var start = toTime(e.startAt), end = toTime(e.endAt);
      add({ id: 'event:' + e.id, sourceKey: 'schedule', sourceId: String(e.id), category: 'schedule', title: String(e.title),
        time: start, date: dk, detail: '日程 ' + (start || '') + (end ? ('–' + end) : '') + (e.reminder && e.reminder.enabled ? ' · 有提醒' : ''),
        source: '日程', goal: e.goalTitle || '', raw: e, refs: { eventId: String(e.id), taskId: e.taskId ? String(e.taskId) : '' }, editable: false });
    });
    // 专注记录
    (readJSON('wisdom_focus_records_v1', []) || []).forEach(function (r) {
      if (!r) return;
      if (r.taskOwner && r.taskOwner !== owner) return;
      var when = r.startAt || r.createdAt || r.date || '';
      var dk = toDateKey(r.date || when);
      if (!dk) return;
      var mins = Number(r.actualMinutes || r.minutes || 0);
      add({ id: 'focus:' + r.id, sourceKey: 'focus', sourceId: String(r.id), category: 'focus',
        title: String(r.label || r.taskTitle || '专注') + (mins ? (' · ' + mins + ' 分钟') : ''),
        time: toTime(r.startAt || r.createdAt || ''), date: dk,
        detail: '专注' + (mins ? (' ' + mins + ' 分钟') : '') + (r.taskTitle ? (' · 关联待办：' + r.taskTitle) : '') + (r.note ? (' · ' + r.note) : ''),
        source: '专注记录', goal: r.goalTitle || '', raw: r,
        refs: { taskId: r.taskId ? String(r.taskId) : '', focusId: String(r.id) }, editable: true, taskTitle: r.taskTitle || '' });
    });
    // 消费
    (readJSON('wisdom_expense_records_v1', []) || []).forEach(function (x) {
      if (!x) return;
      var dk = toDateKey(x.date);
      if (!dk) return;
      var amt = Number(x.amount);
      add({ id: 'expense:' + x.id, sourceKey: 'expense', sourceId: String(x.id), category: 'expense',
        title: String(x.title || x.category || '消费') + (isFinite(amt) ? (' · ' + amt + ' ' + (x.currency || 'CNY')) : ''),
        time: toTime(x.createdAt || ''), date: dk, detail: [x.category, x.note].filter(Boolean).join(' · '),
        source: '消费记录', goal: '', raw: x, refs: {}, editable: true });
    });
    // 备忘
    (Array.isArray(st.memos) ? st.memos : []).forEach(function (m) {
      if (!m) return;
      var dk = toDateKey(m.updatedAt || m.createdAt);
      if (!dk) return;
      add({ id: 'memo:' + m.id, sourceKey: 'memo', sourceId: String(m.id), category: 'memo',
        title: String(m.title || String(m.content || '').slice(0, 30) || '备忘'), time: toTime(m.updatedAt || m.createdAt || ''), date: dk,
        detail: String(m.content || ''), source: '备忘录', goal: '', raw: m, refs: {}, editable: true });
    });
    // 学习计划 / 目标
    (readJSON('wisdom_goal_plans_v1', []) || []).forEach(function (p) {
      if (!p) return;
      var dk = toDateKey(p.updatedAt || p.createdAt || p.targetDate);
      if (!dk) return;
      var bodyParts = [p.summary, p.currentStatus];
      (Array.isArray(p.phases) ? p.phases : []).forEach(function (ph) {
        if (!ph) return;
        (Array.isArray(ph.steps) ? ph.steps : []).forEach(function (s) { if (s) bodyParts.push((s.done ? '[已完成] ' : '[未完成] ') + s.title); });
      });
      add({ id: 'goal:' + p.id, sourceKey: 'goal', sourceId: String(p.id), category: 'goal', title: String(p.title || '学习计划'),
        time: toTime(p.updatedAt || p.createdAt || ''), date: dk, detail: bodyParts.filter(Boolean).join(' · '),
        source: '学习计划', goal: String(p.title || ''), raw: p, refs: { goalId: String(p.id) }, editable: true });
    });
    // 晚间回顾 / 时间轴
    (readJSON('wisdom_timeline_events_v1', []) || []).forEach(function (e) {
      if (!e || !e.title) return;
      var dk = toDateKey(e.date);
      if (!dk) return;
      var isReview = e.type === 'review' || e.source === 'evening_review' || /回顾|复盘/.test(String(e.title || '') + String(e.content || ''));
      add({ id: 'timeline:' + e.id, sourceKey: 'timeline', sourceId: String(e.id), category: 'review', title: String(e.title),
        time: toTime(e.created_at || e.updated_at || ''), date: dk, detail: String(e.content || ''),
        source: isReview ? '晚间回顾 / 历史回顾' : '人生时间轴', goal: '', raw: e, refs: { timelineId: String(e.id) }, editable: true });
    });
    // 健康与生活记录：睡眠 / 饮食 / 运动 / 心情 / 喝水
    var sleepLogs = st.sleep && st.sleep.logs ? st.sleep.logs : {};
    Object.keys(sleepLogs).forEach(function (dk) {
      var lg = sleepLogs[dk]; if (!lg) return;
      add({ id: 'sleep:' + dk, sourceKey: 'sleep', sourceId: dk, category: 'health', title: '睡眠记录 · ' + (lg.hours != null ? (lg.hours + ' 小时') : '已记录'),
        time: lg.at ? toTime(lg.at) : '07:30', date: dk, detail: lg.note || '', source: '睡眠', goal: '', raw: lg, refs: {}, editable: true, logKind: 'sleep' });
    });
    var mealLogs = st.meals && st.meals.logs ? st.meals.logs : {};
    Object.keys(mealLogs).forEach(function (dk) {
      var lg = mealLogs[dk]; if (!lg || (!lg.note && !lg.breakfast && !lg.lunch && !lg.dinner)) return;
      var tags = [lg.breakfast ? '早餐' : '', lg.lunch ? '午餐' : '', lg.dinner ? '晚餐' : ''].filter(Boolean).join(' / ');
      add({ id: 'meal:' + dk, sourceKey: 'meals', sourceId: dk, category: 'health', title: '饮食记录' + (tags ? ' · ' + tags : ''),
        time: lg.at ? toTime(lg.at) : '12:30', date: dk, detail: lg.note || '', source: '饮食', goal: '', raw: lg, refs: {}, editable: true, logKind: 'meal' });
    });
    var sportLogs = st.sports && st.sports.logs ? st.sports.logs : {};
    Object.keys(sportLogs).forEach(function (dk) {
      var lg = sportLogs[dk]; if (!lg) return;
      add({ id: 'sport:' + dk, sourceKey: 'sports', sourceId: dk, category: 'health', title: '运动 · ' + (lg.activity || '运动'),
        time: lg.at ? toTime(lg.at) : '19:00', date: dk, detail: [lg.minutes ? lg.minutes + ' 分钟' : '', lg.note || ''].filter(Boolean).join(' · '), source: '运动', goal: '', raw: lg, refs: {}, editable: true, logKind: 'sport' });
    });
    Object.keys(st.moods && typeof st.moods === 'object' ? st.moods : {}).forEach(function (dk) {
      var mk = st.moods[dk];
      add({ id: 'mood:' + dk, sourceKey: 'mood', sourceId: dk, category: 'health', title: '心情 · ' + ({ calm: '平静', energy: '元气', focus: '专注', sleepy: '犯困', low: '低落' }[mk] || mk),
        time: '', date: dk, detail: '', source: '心情', goal: '', raw: { mood: mk }, refs: {}, editable: false });
    });
    // 自定义模块记录（含喝水）
    (Array.isArray(st.customModules) ? st.customModules : []).forEach(function (cm) {
      if (!cm || !cm.records) return;
      Object.keys(cm.records).forEach(function (dk) {
        var rec = cm.records[dk]; if (!rec) return;
        var txt = typeof rec === 'string' ? rec : (rec.text || rec.note || '');
        var isWater = cm.id === 'cm_water' || /喝水|饮水/.test(String(cm.name || ''));
        add({ id: 'cm:' + cm.id + ':' + dk, sourceKey: 'custom', sourceId: String(cm.id) + ':' + dk, category: isWater ? 'health' : 'other',
          title: (cm.name || '自定义模块') + ' · ' + (txt || '已记录').toString().slice(0, 28),
          time: rec && rec.at ? toTime(rec.at) : '', date: dk, detail: txt, source: cm.name || '自定义模块', goal: '', raw: { cmId: cm.id, dk: dk, rec: rec }, refs: { moduleId: String(cm.id) }, editable: true, logKind: isWater ? 'water' : 'custom' });
      });
    });
    // 同一活动合并：专注记录 + 同一天完成/关联的同名待办
    var used = {};
    var merged = [];
    out.forEach(function (e) {
      if (e.sourceKey !== 'focus' || used[e.id]) return;
      var linkedTask = out.filter(function (t) {
        if (t.sourceKey !== 'task' || used[t.id]) return false;
        if (e.refs.taskId && t.refs.taskId === e.refs.taskId) return true;
        if (e.taskTitle && t.title && t.title === e.taskTitle && t.date === e.date) return true;
        return false;
      })[0];
      if (linkedTask) {
        used[e.id] = true; used[linkedTask.id] = true;
        var children = [linkedTask, e].sort(function (a, b) { return (a.time || '').localeCompare(b.time || ''); });
        var mergedEntry = Object.assign({}, linkedTask, {
          id: 'activity:' + linkedTask.id + ':' + e.id,
          title: linkedTask.title,
          time: children[0].time || '',
          detail: '关联活动：' + linkedTask.title + '（待办 + 专注 ' + ((e.raw && (e.raw.actualMinutes || e.raw.minutes)) || '') + ' 分钟）',
          source: '关联活动 · 待办 + 专注',
          categories: ['task', 'focus'],
          children: children,
          refs: Object.assign({}, linkedTask.refs, e.refs),
          editable: false
        });
        delete mergedEntry.raw;
        merged.push(mergedEntry);
      }
    });
    var final = out.filter(function (e) { return !used[e.id]; }).concat(merged);
    final.sort(function (a, b) {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      var ta = a.time || '99:99', tb = b.time || '99:99';
      if (ta !== tb) return ta.localeCompare(tb);
      return String(a.title).localeCompare(String(b.title));
    });
    return final;
  }

  /* ---------------- 视图范围与筛选 ---------------- */
  function rangeFor(view, anchor) {
    var d = parseDateKey(anchor);
    if (view === 'day' || view === 'calendar') return { from: anchor, to: anchor };
    if (view === 'week') {
      var dow = (d.getDay() + 6) % 7;
      var from = addDaysKey(anchor, -dow), to = addDaysKey(anchor, 6 - dow);
      return { from: from, to: to };
    }
    var first = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-01';
    var lastD = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    return { from: first, to: dateKey(lastD) };
  }
  function rangeLabel(view, anchor) {
    var d = parseDateKey(anchor);
    var wk = ['日', '一', '二', '三', '四', '五', '六'];
    if (view === 'day') return anchor + ' 周' + wk[d.getDay()];
    if (view === 'week') { var r = rangeFor('week', anchor); return r.from + ' ~ ' + r.to; }
    if (view === 'month' || view === 'calendar') return d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月';
    return anchor;
  }
  function filteredAll(entries) {
    var r = rangeFor(state.view, state.anchor);
    var q = state.q.trim().toLowerCase();
    return entries.filter(function (e) {
      if (state.view !== 'calendar' && (e.date < r.from || e.date > r.to)) return false;
      if (state.view === 'calendar' && e.date !== state.anchor) return false;
      if (state.cat !== 'all' && !(e.categories || []).includes(state.cat)) return false;
      if (q && e.searchText.indexOf(q) < 0) return false;
      return true;
    });
  }

  /* ---------------- 渲染 ---------------- */
  function groupByDate(list) {
    var map = {};
    list.forEach(function (e) { if (!map[e.date]) map[e.date] = []; map[e.date].push(e); });
    return Object.keys(map).sort().map(function (dk) { return { date: dk, items: map[dk] }; });
  }
  var CAT_ICON = { task: '✅', schedule: '📅', focus: '🎧', expense: '💰', memo: '📝', goal: '🎯', review: '🌙', health: '🌿', other: '📌' };
  function entryHtml(e) {
    var cat = e.category || 'other';
    var icon = CAT_ICON[cat] || '📌';
    var isMerged = Array.isArray(e.children) && e.children.length;
    var actions = '<button type="button" class="glass-btn wr-loop-small-btn" data-lt-act="view" data-id="' + esc(e.id) + '">查看原始记录</button>';
    if (e.editable) actions += '<button type="button" class="glass-btn wr-loop-small-btn" data-lt-act="edit" data-id="' + esc(e.id) + '">编辑</button>';
    actions += '<button type="button" class="glass-btn wr-loop-small-btn" data-lt-act="source" data-id="' + esc(e.id) + '">返回来源模块</button>';
    if (e.refs && e.refs.taskId) actions += '<button type="button" class="glass-btn wr-loop-small-btn" data-lt-act="rel-task" data-id="' + esc(e.id) + '">查看关联待办</button>';
    if (e.refs && e.refs.eventId) actions += '<button type="button" class="glass-btn wr-loop-small-btn" data-lt-act="rel-event" data-id="' + esc(e.id) + '">查看关联日程</button>';
    if (isMerged) actions += '<button type="button" class="glass-btn wr-loop-small-btn" data-lt-expand="' + esc(e.id) + '" aria-expanded="false">展开明细（' + e.children.length + ' 条）</button>';
    var childrenHtml = '';
    if (isMerged) {
      childrenHtml = '<div class="wr-lt-children hidden" id="wr-lt-children-' + esc(e.id) + '">' +
        e.children.map(function (c) {
          return '<div class="wr-lt-child"><div class="wr-lt-child-head">' + (CAT_ICON[c.category] || '📌') + ' ' + esc(c.title) + '<span class="wr-lt-child-meta">' + esc(c.time || '') + ' · 来源：' + esc(c.source || '') + '</span></div>' +
            (c.detail ? '<div class="wr-lt-child-detail">' + esc(c.detail) + '</div>' : '') +
            '<div class="wr-lt-child-actions"><button type="button" class="wr-qc-link-btn" data-lt-act="view-child" data-entry="' + esc(e.id) + '" data-child="' + esc(c.id) + '">查看原始记录</button>' +
            '<button type="button" class="wr-qc-link-btn" data-lt-act="source-child" data-entry="' + esc(e.id) + '" data-child="' + esc(c.id) + '">返回来源模块</button>' +
            (c.refs && c.refs.taskId ? '<button type="button" class="wr-qc-link-btn" data-lt-act="rel-task-child" data-entry="' + esc(e.id) + '" data-child="' + esc(c.id) + '">查看关联待办</button>' : '') +
            '</div></div>';
        }).join('') + '</div>';
    }
    return '<article class="wr-lt-entry" data-lt-entry="' + esc(e.id) + '" data-lt-cat="' + esc(cat) + '">' +
      '<div class="wr-lt-entry-head"><span class="wr-lt-time">' + esc(e.time || '—') + '</span>' +
      '<span class="wr-lt-badge wr-lt-badge-' + esc(cat) + '">' + icon + ' ' + esc(CAT_LABEL[cat] || cat) + '</span>' +
      (isMerged ? '<span class="wr-lt-merged-tag">关联 ' + e.children.length + ' 条</span>' : '') +
      '<span class="wr-lt-source-tag">' + esc(e.source || MODULE_LABEL[cat] || '') + '</span></div>' +
      '<div class="wr-lt-entry-title">' + esc(e.title) + '</div>' +
      (e.detail ? '<div class="wr-lt-entry-detail">' + esc(e.detail) + '</div>' : '') +
      '<div class="wr-lt-entry-meta">日期：' + esc(e.date) + ' · 来源：' + esc(e.source || '') + (e.goal ? (' · 关联目标：' + esc(e.goal)) : '') + '</div>' +
      '<div class="wr-lt-entry-actions">' + actions + '</div>' + childrenHtml + '</article>';
  }
  function renderCalendar(entries) {
    var d = parseDateKey(state.anchor);
    var y = d.getFullYear(), m = d.getMonth();
    var firstDow = (new Date(y, m, 1).getDay() + 6) % 7;
    var daysInMonth = new Date(y, m + 1, 0).getDate();
    var counts = {};
    entries.forEach(function (e) { if (e.date.slice(0, 7) === (y + '-' + pad2(m + 1))) counts[e.date] = (counts[e.date] || 0) + 1; });
    var cells = '';
    for (var i = 0; i < firstDow; i++) cells += '<div class="wr-lt-cal-cell wr-lt-cal-empty" aria-hidden="true"></div>';
    for (var day = 1; day <= daysInMonth; day++) {
      var dk = y + '-' + pad2(m + 1) + '-' + pad2(day);
      var cnt = counts[dk] || 0;
      cells += '<button type="button" class="wr-lt-cal-cell' + (dk === state.anchor ? ' active' : '') + (dk === todayKey() ? ' today' : '') + '" data-lt-day="' + dk + '" aria-label="' + dk + (cnt ? ('，' + cnt + ' 条记录') : '，无记录') + '">' +
        '<span class="wr-lt-cal-num">' + day + '</span>' + (cnt ? '<span class="wr-lt-cal-dot" aria-hidden="true"></span>' : '') + '</button>';
    }
    return '<div class="wr-lt-calendar" id="wr-lt-calendar" role="grid" aria-label="' + y + '年' + (m + 1) + '月日历">' +
      ['一', '二', '三', '四', '五', '六', '日'].map(function (w) { return '<div class="wr-lt-cal-head" role="columnheader">' + w + '</div>'; }).join('') +
      cells + '</div>' +
      '<div class="wr-lt-cal-selected">选中日期：' + esc(state.anchor) + ' 的记录</div>';
  }
  function renderPanel() {
    var root = document.getElementById('wr-lt-panel');
    if (!root) return;
    var all = collectEntries();
    var filtered = filteredAll(all);
    var monthEntries = all.filter(function (e) {
      var d = parseDateKey(state.anchor);
      return e.date.slice(0, 7) === (d.getFullYear() + '-' + pad2(d.getMonth() + 1));
    });
    var shown = filtered.slice(0, state.limit);
    var groups = groupByDate(shown);
    var groupsHtml = groups.map(function (g) {
      var dk = parseDateKey(g.date);
      var wk = ['日', '一', '二', '三', '四', '五', '六'][dk.getDay()];
      return '<div class="wr-lt-day-group" data-lt-day-group="' + g.date + '">' +
        '<div class="wr-lt-day-head"><span class="wr-lt-day-title">' + g.date + ' 周' + wk + '</span><span class="wr-lt-day-count">' + g.items.length + ' 条</span></div>' +
        g.items.map(entryHtml).join('') + '</div>';
    }).join('');
    if (!filtered.length) {
      groupsHtml = '<div class="wr-lt-empty" id="wr-lt-empty">' + (state.view === 'calendar' ? ('这一天（' + state.anchor + '）还没有真实记录') : '这个时间范围内还没有符合条件的真实记录') + '。' +
        '<div class="wr-lt-empty-sub">可以通过顶部「记一笔」、完成待办、记录专注/消费/心情/睡眠，或在上方添加时间轴记录。</div></div>';
    }
    var loadedNote = filtered.length > shown.length ? ('已显示 ' + shown.length + ' / ' + filtered.length + ' 条') : ('共 ' + filtered.length + ' 条');
    root.innerHTML =
      '<div class="wr-lt-head"><div><div class="wr-lt-title">📅 生活时间线</div><div class="wr-lt-sub">把本机真实记录按时间排在一起；同一天按时间顺序展示，同一活动的关联记录会合并并保留明细。</div></div></div>' +
      '<div class="wr-lt-controls">' +
        '<div class="wr-lt-views" role="tablist" aria-label="时间线视图">' + ['day', 'week', 'month', 'calendar'].map(function (v) {
          return '<button type="button" class="wr-lt-view-btn' + (state.view === v ? ' active' : '') + '" role="tab" aria-selected="' + (state.view === v ? 'true' : 'false') + '" data-lt-view="' + v + '">' + VIEW_LABEL[v] + '</button>';
        }).join('') + '</div>' +
        '<div class="wr-lt-nav"><button type="button" class="glass-btn wr-loop-small-btn" id="wr-lt-prev" aria-label="上一个时间段">‹</button>' +
        '<span class="wr-lt-range" id="wr-lt-range">' + esc(rangeLabel(state.view, state.anchor)) + '</span>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-lt-next" aria-label="下一个时间段">›</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-lt-today">今天</button></div>' +
      '</div>' +
      '<div class="wr-lt-filters">' +
        '<label class="wr-lt-select-label">分类<select id="wr-lt-cat" class="wr-auth-input" aria-label="按分类筛选">' + CATS.map(function (c) { return '<option value="' + c[0] + '"' + (state.cat === c[0] ? ' selected' : '') + '>' + esc(c[1]) + '</option>'; }).join('') + '</select></label>' +
        '<input type="search" id="wr-lt-search" class="wr-auth-input wr-lt-search" placeholder="搜索标题、来源或目标…" aria-label="搜索生活时间线" value="' + esc(state.q) + '">' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-lt-export-selected">导出选定日期记录</button>' +
        '<span class="wr-lt-count" id="wr-lt-count">' + loadedNote + '</span>' +
      '</div>' +
      (state.view === 'calendar' ? renderCalendar(monthEntries) : '') +
      '<div class="wr-lt-list" id="wr-lt-list">' + groupsHtml + '</div>' +
      (filtered.length > shown.length ? '<div class="wr-lt-more-row"><button type="button" class="glass-btn wr-loop-small-btn" id="wr-lt-more">加载更多（还有 ' + (filtered.length - shown.length) + ' 条）</button></div>' : '');
  }

  /* ---------------- 查找与操作 ---------------- */
  function findEntry(id) { return collectEntries().filter(function (e) { return e.id === id; })[0] || null; }
  function findChild(entryId, childId) {
    var e = findEntry(entryId);
    if (!e || !Array.isArray(e.children)) return null;
    return e.children.filter(function (c) { return c.id === childId; })[0] || null;
  }
  function closeDetail() { var m = document.getElementById('wr-lt-detail-mask'); if (m) m.remove(); state.detailId = ''; }
  function openDetail(entry) {
    closeDetail();
    if (!entry) return;
    var mask = document.createElement('div');
    mask.id = 'wr-lt-detail-mask'; mask.className = 'wr-auth-mask';
    var rows = '';
    rows += '<div class="wr-lt-detail-row"><span>标题</span><b>' + esc(entry.title) + '</b></div>';
    rows += '<div class="wr-lt-detail-row"><span>日期与时间</span><b>' + esc(entry.date + (entry.time ? (' ' + entry.time) : '')) + '</b></div>';
    rows += '<div class="wr-lt-detail-row"><span>来源</span><b>' + esc(entry.source || '') + '</b></div>';
    if (entry.goal) rows += '<div class="wr-lt-detail-row"><span>关联目标</span><b>' + esc(entry.goal) + '</b></div>';
    if (entry.detail) rows += '<div class="wr-lt-detail-row"><span>内容</span><b class="wr-lt-detail-pre">' + esc(entry.detail) + '</b></div>';
    if (entry.raw) {
      Object.keys(entry.raw).forEach(function (k) {
        if (['title', 'content', 'label', 'note', 'raw'].indexOf(k) >= 0) return;
        var v = entry.raw[k];
        if (v == null || typeof v === 'object' || v === '') return;
        rows += '<div class="wr-lt-detail-row"><span>' + esc(k) + '</span><b>' + esc(String(v)) + '</b></div>';
      });
    }
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-lt-detail-card" role="dialog" aria-modal="true" aria-label="原始记录详情">' +
      '<div class="wr-auth-head"><div><div class="wr-auth-title">' + esc(entry.title) + '</div><div class="wr-auth-sub">' + esc(entry.source || '') + ' · 原始记录</div></div><button type="button" class="wr-auth-close" id="wr-lt-detail-x" aria-label="关闭">×</button></div>' +
      '<div class="wr-lt-detail-body">' + rows + '</div>' +
      '<div class="wr-lt-detail-actions"><button type="button" class="glass-btn" id="wr-lt-detail-edit">编辑</button><button type="button" class="glass-btn accent" id="wr-lt-detail-ok">知道了</button></div>' +
    '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', function (e) {
      var t = e.target; if (!t || !t.closest) return;
      if (t === mask || t.closest('#wr-lt-detail-x') || t.closest('#wr-lt-detail-ok')) { closeDetail(); return; }
      if (t.closest('#wr-lt-detail-edit')) { closeDetail(); openEditor(entry); }
    });
  }
  function editableEntry(entry) {
    if (!entry) return false;
    if (entry.editable) return true;
    if (entry.sourceKey === 'sleep' || entry.sourceKey === 'meals' || entry.sourceKey === 'sports' || entry.sourceKey === 'custom') return true;
    return false;
  }
  function openEditor(entry) {
    if (!entry || !editableEntry(entry)) { toast('这条记录请在来源模块中编辑'); return; }
    var old = document.getElementById('wr-lt-edit-mask'); if (old) old.remove();
    var titleLabel = '标题 / 内容';
    var mask = document.createElement('div');
    mask.id = 'wr-lt-edit-mask'; mask.className = 'wr-auth-mask';
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-lt-detail-card" role="dialog" aria-modal="true" aria-label="编辑时间线记录">' +
      '<div class="wr-auth-head"><div><div class="wr-auth-title">编辑记录</div><div class="wr-auth-sub">' + esc(entry.source || '') + ' · 修改会写回对应模块的本机记录</div></div><button type="button" class="wr-auth-close" id="wr-lt-edit-x" aria-label="关闭">×</button></div>' +
      '<div class="wr-lt-detail-body">' +
        '<label class="wr-lt-edit-label">' + titleLabel + '<input type="text" class="glass-input" id="wr-lt-edit-title" maxlength="80" value="' + esc(entry.raw && entry.raw.label ? entry.raw.label : entry.title) + '"></label>' +
        '<label class="wr-lt-edit-label">详情 / 备注<textarea class="glass-input" id="wr-lt-edit-detail" rows="3" maxlength="500">' + esc(entry.raw && entry.raw.note ? entry.raw.note : (entry.sourceKey === 'memo' || entry.sourceKey === 'timeline' ? (entry.raw && entry.raw.content) || '' : (entry.raw && entry.raw.summary ? entry.raw.summary : entry.detail || ''))) + '</textarea></label>' +
      '</div>' +
      '<div class="wr-lt-detail-actions"><button type="button" class="glass-btn accent" id="wr-lt-edit-save">保存修改</button><button type="button" class="glass-btn" id="wr-lt-edit-cancel">取消</button></div>' +
    '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', function (e) {
      var t = e.target; if (!t || !t.closest) return;
      if (t === mask || t.closest('#wr-lt-edit-x') || t.closest('#wr-lt-edit-cancel')) { mask.remove(); return; }
      if (t.closest('#wr-lt-edit-save')) {
        var ti = String((mask.querySelector('#wr-lt-edit-title') || {}).value || '').trim();
        var de = String((mask.querySelector('#wr-lt-edit-detail') || {}).value || '').trim();
        if (!ti) { toast('标题不能为空'); return; }
        if (saveEntryEdit(entry, ti, de)) { mask.remove(); renderPanel(); }
      }
    });
  }
  function saveEntryEdit(entry, title, detail) {
    var st = readJSON('wisdom_platform_web_v1', {}) || {};
    var k = entry.sourceKey, id = entry.sourceId, ok = false;
    try {
      if (k === 'timeline') {
        var tl = readJSON('wisdom_timeline_events_v1', []) || [];
        var t = tl.filter(function (x) { return x && String(x.id) === id; })[0];
        if (t) { t.title = title; t.content = detail; t.updated_at = new Date().toISOString(); ok = true; }
        if (ok) writeJSON('wisdom_timeline_events_v1', tl);
      } else if (k === 'memo') {
        if (!Array.isArray(st.memos)) st.memos = [];
        var m = st.memos.filter(function (x) { return x && String(x.id) === id; })[0];
        if (m) { m.title = title; m.content = detail; m.updatedAt = new Date().toISOString(); ok = true; }
        if (ok) writeJSON('wisdom_platform_web_v1', st);
      } else if (k === 'task') {
        var tk = (Array.isArray(st.tasks) ? st.tasks : []).filter(function (x) { return x && String(x.id) === id; })[0];
        if (tk) { tk.title = title; tk.updatedAt = new Date().toISOString(); ok = true; }
        if (ok) writeJSON('wisdom_platform_web_v1', st);
      } else if (k === 'expense') {
        var ex = readJSON('wisdom_expense_records_v1', []) || [];
        var xe = ex.filter(function (x) { return x && String(x.id) === id; })[0];
        if (xe) { xe.title = title; xe.note = detail; xe.updatedAt = new Date().toISOString(); ok = true; }
        if (ok) writeJSON('wisdom_expense_records_v1', ex);
      } else if (k === 'focus') {
        var fr = readJSON('wisdom_focus_records_v1', []) || [];
        var rf = fr.filter(function (x) { return x && String(x.id) === id; })[0];
        if (rf) { rf.label = title; rf.note = detail; ok = true; }
        if (ok) writeJSON('wisdom_focus_records_v1', fr);
      } else if (k === 'goal') {
        var gp = readJSON('wisdom_goal_plans_v1', []) || [];
        var pg = gp.filter(function (x) { return x && String(x.id) === id; })[0];
        if (pg) { pg.title = title; pg.summary = detail; pg.updatedAt = new Date().toISOString(); ok = true; }
        if (ok) writeJSON('wisdom_goal_plans_v1', gp);
      } else if (k === 'sleep' && st.sleep && st.sleep.logs && st.sleep.logs[id]) {
        st.sleep.logs[id].note = detail; ok = true; writeJSON('wisdom_platform_web_v1', st);
      } else if (k === 'meals' && st.meals && st.meals.logs && st.meals.logs[id]) {
        st.meals.logs[id].note = detail; ok = true; writeJSON('wisdom_platform_web_v1', st);
      } else if (k === 'sports' && st.sports && st.sports.logs && st.sports.logs[id]) {
        st.sports.logs[id].activity = title; st.sports.logs[id].note = detail; ok = true; writeJSON('wisdom_platform_web_v1', st);
      } else if (k === 'custom') {
        var parts = id.split(':'); var cmId = parts[0], dk = parts[1];
        var cm = (Array.isArray(st.customModules) ? st.customModules : []).filter(function (x) { return x && String(x.id) === cmId; })[0];
        if (cm && cm.records && cm.records[dk]) {
          if (typeof cm.records[dk] === 'string') cm.records[dk] = detail || title;
          else { cm.records[dk].text = detail || title; }
          ok = true; writeJSON('wisdom_platform_web_v1', st);
        }
      }
    } catch (_) {}
    if (ok) {
      try { if (typeof window.__wrAppReloadFromStorage === 'function') window.__wrAppReloadFromStorage(); } catch (_) {}
      toast('已保存修改');
    } else toast('保存失败，请在来源模块中修改');
    return ok;
  }
  function openRelatedTask(id) {
    if (!id) return;
    if (window.__wrTasksApi && window.__wrTasksApi.openTask) { window.__wrTasksApi.openTask(id); return; }
    toast('待办入口尚未准备好');
  }
  function openRelatedEvent(id) {
    if (!id) return;
    if (window.__wrScheduleApi && window.__wrScheduleApi.open) { window.__wrScheduleApi.open(id); return; }
    toast('日程入口尚未准备好');
  }
  function closeTimelineModal() {
    var x = document.getElementById('wr-timeline-x');
    if (x) { try { x.click(); return; } catch (_) {} }
    var m = document.getElementById('wr-timeline-mask'); if (m) m.remove();
  }
  function returnToSource(entry) {
    if (!entry) return;
    var k = entry.sourceKey, id = entry.sourceId;
    closeTimelineModal();
    setTimeout(function () {
      try {
        if (k === 'task') { openRelatedTask(id); return; }
        if (k === 'schedule') { openRelatedEvent(id); return; }
        if (k === 'focus') {
          var dock = document.querySelector('.dock-item[data-tab="review"]');
          if (dock) dock.click();
          setTimeout(function () { try { if (window.__wrReviewBridge && window.__wrReviewBridge.locateRecord) window.__wrReviewBridge.locateRecord('focus', id, null); } catch (_) {} }, 420);
          return;
        }
        if (k === 'memo') { if (window.__wrOpenModule) window.__wrOpenModule('memo'); return; }
        if (k === 'goal') { if (window.__wrWorkbenchBridge && window.__wrWorkbenchBridge.openGoals) window.__wrWorkbenchBridge.openGoals(); return; }
        if (k === 'expense') { if (window.__wrWorkbenchBridge && window.__wrWorkbenchBridge.openReport) window.__wrWorkbenchBridge.openReport(); return; }
        if (k === 'timeline') { var dock2 = document.querySelector('.dock-item[data-tab="review"]'); if (dock2) dock2.click(); return; }
        if (k === 'sleep') { if (window.__wrOpenModule) window.__wrOpenModule('sleep'); return; }
        if (k === 'meals') { if (window.__wrOpenModule) window.__wrOpenModule('meals'); return; }
        if (k === 'sports') { if (window.__wrOpenModule) window.__wrOpenModule('sports'); return; }
        if (k === 'mood' || k === 'custom' || k === 'health') {
          if (window.__wrOpenModule && entry.refs.moduleId) { window.__wrOpenModule(entry.refs.moduleId); return; }
          if (window.__wrOpenQuickCapture) { window.__wrOpenQuickCapture(); return; }
        }
        toast('已回到来源：' + (entry.source || '模块'));
      } catch (_) {}
    }, 60);
  }
  function exportSelectedDate() {
    var all = collectEntries();
    var list = all.filter(function (e) {
      if (e.date !== state.anchor) return false;
      var q = state.q.trim().toLowerCase();
      if (state.cat !== 'all' && !(e.categories || []).includes(state.cat)) return false;
      if (q && e.searchText.indexOf(q) < 0) return false;
      return true;
    });
    var data = {
      exportedAt: new Date().toISOString(), date: state.anchor,
      records: list.map(function (e) { return { id: e.id, date: e.date, time: e.time, category: e.category, title: e.title, detail: e.detail || '', source: e.source || '', goal: e.goal || '' }; })
    };
    try {
      var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = '生活时间线-' + state.anchor + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 800);
      toast('已导出 ' + state.anchor + ' 的 ' + list.length + ' 条记录');
    } catch (_) { toast('导出失败'); }
  }

  /* ---------------- 注入现有时间轴弹层 ---------------- */
  function injectPanel() {
    var mask = document.getElementById('wr-timeline-mask');
    if (!mask) return;
    if (mask.querySelector('#wr-lt-panel')) return;
    var content = mask.querySelector('.wr-timeline-content');
    if (!content) return;
    if (!state.anchor) state.anchor = todayKey();
    var panel = document.createElement('section');
    panel.id = 'wr-lt-panel';
    panel.className = 'wr-lt-panel';
    panel.setAttribute('aria-label', '生活时间线');
    content.insertBefore(panel, content.firstChild);
    state.limit = 30;
    renderPanel();
    try { window.dispatchEvent(new CustomEvent('wr:timeline-plus-mounted')); } catch (_) {}
  }
  function injectEditBtn() {
    // 保留旧时间轴表单/列表的无障碍标签；移除多余的旧搜索重复感由用户在页面上直接看到新面板
  }
  try {
    state.observer = new MutationObserver(function () {
      if (document.getElementById('wr-timeline-mask')) injectPanel();
      else if (state.injectedFor) state.injectedFor = null;
    });
    state.observer.observe(document.body, { childList: true, subtree: true });
  } catch (_) {}
  if (document.getElementById('wr-timeline-mask')) injectPanel();

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var panel = document.getElementById('wr-lt-panel');
    if (!panel || !panel.contains(t)) return;
    var viewBtn = t.closest('[data-lt-view]');
    if (viewBtn) {
      e.preventDefault(); state.view = viewBtn.getAttribute('data-lt-view') || 'day'; state.limit = 30;
      if (state.view === 'calendar') state.anchor = state.anchor || todayKey();
      renderPanel(); return;
    }
    if (t.closest('#wr-lt-prev') || t.closest('#wr-lt-next')) {
      e.preventDefault();
      var dir = t.closest('#wr-lt-next') ? 1 : -1;
      if (state.view === 'day' || state.view === 'calendar') state.anchor = addDaysKey(state.anchor, dir);
      else if (state.view === 'week') state.anchor = addDaysKey(state.anchor, dir * 7);
      else state.anchor = addMonthsKey(state.anchor, dir);
      state.limit = 30; renderPanel(); return;
    }
    if (t.closest('#wr-lt-today')) { e.preventDefault(); state.anchor = todayKey(); state.limit = 30; renderPanel(); return; }
    var dayBtn = t.closest('[data-lt-day]');
    if (dayBtn) { e.preventDefault(); state.anchor = dayBtn.getAttribute('data-lt-day'); state.limit = 30; renderPanel(); return; }
    if (t.closest('#wr-lt-more')) { e.preventDefault(); state.limit += 30; renderPanel(); return; }
    if (t.closest('#wr-lt-export-selected')) { e.preventDefault(); exportSelectedDate(); return; }
    var exp = t.closest('[data-lt-expand]');
    if (exp) {
      e.preventDefault();
      var cid = exp.getAttribute('data-lt-expand');
      var box = document.getElementById('wr-lt-children-' + cid);
      if (box) { var hide = !box.classList.contains('hidden'); box.classList.toggle('hidden', hide); exp.setAttribute('aria-expanded', hide ? 'false' : 'true'); }
      return;
    }
    var actBtn = t.closest('[data-lt-act]');
    if (actBtn) {
      e.preventDefault();
      var act = actBtn.getAttribute('data-lt-act'), id = actBtn.getAttribute('data-id') || '';
      var entry = null;
      if (act === 'view-child' || act === 'source-child' || act === 'rel-task-child') entry = findChild(actBtn.getAttribute('data-entry'), actBtn.getAttribute('data-child'));
      else entry = findEntry(id);
      if (!entry) { toast('这条记录已不存在'); renderPanel(); return; }
      if (act === 'view' || act === 'view-child') openDetail(entry);
      else if (act === 'edit') openEditor(entry);
      else if (act === 'source' || act === 'source-child') returnToSource(entry);
      else if (act === 'rel-task' || act === 'rel-task-child') openRelatedTask(entry.refs && entry.refs.taskId);
      else if (act === 'rel-event') openRelatedEvent(entry.refs && entry.refs.eventId);
      return;
    }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'wr-lt-cat') { state.cat = t.value; state.limit = 30; renderPanel(); }
  });
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t && t.id === 'wr-lt-search') { state.q = t.value; state.limit = 30; renderPanel(); var inp = document.getElementById('wr-lt-search'); if (inp && document.activeElement !== inp) { try { inp.focus(); } catch (_) {} } }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' && e.key !== 'Esc') return;
    var ed = document.getElementById('wr-lt-edit-mask'); if (ed) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); ed.remove(); return; }
    var de = document.getElementById('wr-lt-detail-mask'); if (de) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); de.remove(); }
  }, true);

  window.__wrLifeTimeline = {
    render: renderPanel,
    state: function () { return { view: state.view, anchor: state.anchor, cat: state.cat, q: state.q, limit: state.limit, count: filteredAll(collectEntries()).length }; },
    setView: function (v) { if (VIEW_LABEL[v]) { state.view = v; state.limit = 30; renderPanel(); } },
    setAnchor: function (a) { if (/^\d{4}-\d{2}-\d{2}$/.test(a || '')) { state.anchor = a; state.limit = 30; renderPanel(); } },
    setCat: function (c) { state.cat = c || 'all'; state.limit = 30; renderPanel(); },
    setSearch: function (q) { state.q = q || ''; state.limit = 30; renderPanel(); },
    entries: collectEntries,
    filtered: function () { return filteredAll(collectEntries()); },
    exportSelectedDate: exportSelectedDate
  };
})();
