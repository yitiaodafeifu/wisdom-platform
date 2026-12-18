/* ==========================================================================
   task-029 · 智能回顾与个人成长报告（升级现有报告弹层）
   - 在 #wr-report-mask 内注入成长报告：日报/周报/月报/年度
   - 回答 5 个问题，所有结论可查看数据来源；数据不足明确说明，不编造因果
   - 建议操作：加入下周计划 / 调整建议 / 暂时忽略 / 不再推荐此类型
   - 个人成长纪念（可关闭提醒、无断签惩罚）；报告导出图片（可隐藏姓名/金额/私人记录）
   ========================================================================== */
(function () {
  'use strict';
  var PREF_KEY = 'wisdom_growth_prefs_v1';
  var TOKEN_KEY = 'wisdom_auth_token_v1';
  var EMAIL_KEY = 'wisdom_auth_email_v1';
  var RANGE_LABEL = { day: '日报', week: '周报', month: '月报', year: '年度回顾' };
  var MS_LABEL = {
    first_plan: '第一次完成学习计划',
    focus_10h: '累计专注 10 小时',
    first_goal: '完成第一个长期目标',
    review_month: '使用满一个月的个人回顾'
  };
  var state = { range: 'week', prefs: null, exportOpts: { hideName: true, hideAmount: true, hidePrivate: true }, injected: false };

  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }
  function nowIso() { return new Date().toISOString(); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function parseKey(k) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(k || '')); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(); }
  function addDaysKey(k, n) { var d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d); }
  function toDateKey(v) {
    if (!v) return '';
    var s = String(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var d = new Date(s);
    return isNaN(d.getTime()) ? '' : dateKey(d);
  }
  function fmtDate(v) { var k = toDateKey(v); return k || ''; }
  function ownerKey() {
    try {
      if (!localStorage.getItem(TOKEN_KEY)) return '__local__';
      return String(localStorage.getItem(EMAIL_KEY) || 'account').trim().toLowerCase() || 'account';
    } catch (_) { return '__local__'; }
  }
  function readJSON(k, fb) { try { var r = localStorage.getItem(k); return r == null ? fb : JSON.parse(r); } catch (_) { return fb; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }
  function readPrefs() {
    var all = readJSON(PREF_KEY, null);
    if (all && all.all && all.all.version === 1) all = all.all;
    if (!all || all.version !== 1 || !all.byOwner || typeof all.byOwner !== 'object') all = { version: 1, byOwner: {} };
    var k = ownerKey();
    if (!all.byOwner[k]) all.byOwner[k] = { ignored: {}, disabledTypes: [], adjusted: {}, planned: [], milestoneEnabled: true };
    var p = all.byOwner[k];
    if (!p.ignored || typeof p.ignored !== 'object') p.ignored = {};
    if (!Array.isArray(p.disabledTypes)) p.disabledTypes = [];
    if (!p.adjusted || typeof p.adjusted !== 'object') p.adjusted = {};
    if (!Array.isArray(p.planned)) p.planned = [];
    if (typeof p.milestoneEnabled !== 'boolean') p.milestoneEnabled = true;
    state.prefs = p;
    return { all: all, p: p };
  }
  function savePrefs(allOrWrap) {
    var all = allOrWrap && allOrWrap.all ? allOrWrap.all : allOrWrap;
    writeJSON(PREF_KEY, all);
  }

  /* ---------------- 时间范围 ---------------- */
  function rangeFor(range, now) {
    now = now || new Date();
    var today = dateKey(now);
    if (range === 'day') return { from: today, to: today, label: '今日' };
    if (range === 'week') {
      var dow = (now.getDay() + 6) % 7;
      return { from: addDaysKey(today, -dow), to: addDaysKey(today, 6 - dow), label: '本周' };
    }
    if (range === 'month') {
      var first = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-01';
      var last = dateKey(new Date(now.getFullYear(), now.getMonth() + 1, 0));
      return { from: first, to: last, label: '本月' };
    }
    return { from: now.getFullYear() + '-01-01', to: now.getFullYear() + '-12-31', label: '本年' };
  }
  function inRange(dk, r) { return !!dk && dk >= r.from && dk <= r.to; }

  /* ---------------- 数据聚合 ---------------- */
  function collectData(range) {
    var now = new Date();
    var r = rangeFor(range, now);
    var st = readJSON('wisdom_platform_web_v1', {}) || {};
    var owner = ownerKey();
    var data = {
      range: r, rangeKey: range, now: now, userName: String(st.userName || '我'),
      doneTasks: [], deferred: [], goals: [], focus: [], expenses: [], memos: [], reviews: [], life: [], habits: [], allRecordsCount: 0
    };
    // 完成待办
    (Array.isArray(st.tasks) ? st.tasks : []).forEach(function (t) {
      if (!t) return;
      if (t.done) {
        var d = fmtDate(t.doneAt || t.updatedAt || t.dueAt || t.createdAt);
        if (inRange(d, r)) data.doneTasks.push({ title: String(t.title || '未命名待办'), date: d, id: t.id });
      } else {
        var dueDk = fmtDate(t.dueAt);
        if (dueDk && dueDk <= dateKey(now) && dueDk >= r.from && dueDk <= r.to) {
          data.deferred.push({ title: String(t.title || '未命名待办'), date: dueDk, id: t.id, overdueDays: Math.max(0, Math.floor((parseKey(dateKey(now)) - parseKey(dueDk)) / 86400000)) });
        } else if (dueDk && dueDk < r.from) {
          // 以前就逾期仍未完成，也计入本期被延后
          data.deferred.push({ title: String(t.title || '未命名待办'), date: dueDk, id: t.id, overdueDays: Math.max(0, Math.floor((parseKey(dateKey(now)) - parseKey(dueDk)) / 86400000)) });
        }
      }
    });
    // 学习计划/目标
    (readJSON('wisdom_goal_plans_v1', []) || []).forEach(function (p) {
      if (!p) return;
      var steps = [], phases = Array.isArray(p.phases) ? p.phases : [];
      phases.forEach(function (ph) { if (ph && Array.isArray(ph.steps)) ph.steps.forEach(function (s) { if (s) steps.push(s); }); });
      var doneInRange = [];
      var allSteps = steps.slice();
      if (p.first_action && p.first_action.done) {
        var faDate = fmtDate(p.first_action.doneAt || p.updatedAt || p.createdAt);
        if (inRange(faDate, r)) doneInRange.push({ title: String(p.first_action.title || '第一步'), date: faDate });
        if (!allSteps.length) allSteps.push({ title: p.first_action.title || '第一步', done: true, doneAt: p.first_action.doneAt });
      }
      steps.forEach(function (s) {
        if (s.done) {
          var sd = fmtDate(s.doneAt || p.updatedAt);
          if (inRange(sd, r)) doneInRange.push({ title: String(s.title || '步骤'), date: sd });
        }
      });
      var totalSteps = steps.length;
      var doneSteps = steps.filter(function (s) { return s.done; }).length;
      var completed = p.status === 'completed' || p.status === 'done' || p.completed === true || (totalSteps > 0 && doneSteps === totalSteps);
      data.goals.push({
        id: p.id, title: String(p.title || '学习计划'), doneInRange: doneInRange, score: doneInRange.length,
        totalSteps: totalSteps, doneSteps: doneSteps, completed: completed, updatedAt: p.updatedAt || p.createdAt || '',
        firstDoneDate: doneInRange.length ? doneInRange.map(function (x) { return x.date; }).sort()[0] : ''
      });
    });
    // 专注记录
    (readJSON('wisdom_focus_records_v1', []) || []).forEach(function (rec) {
      if (!rec) return;
      if (rec.taskOwner && rec.taskOwner !== owner) return;
      var d = fmtDate(rec.date || rec.startAt || rec.createdAt);
      if (!inRange(d, r)) return;
      var mins = Number(rec.actualMinutes || rec.minutes || 0);
      var when = rec.startAt || rec.createdAt || '';
      var hour = null;
      if (when) { var dt = new Date(when); if (!isNaN(dt.getTime())) hour = dt.getHours(); }
      data.focus.push({ title: String(rec.label || rec.taskTitle || '专注'), date: d, minutes: mins, hour: hour, taskId: rec.taskId || '', note: rec.note || '', completed: rec.completed === true });
    });
    // 消费
    (readJSON('wisdom_expense_records_v1', []) || []).forEach(function (x) {
      if (!x) return;
      var d = fmtDate(x.date);
      if (!inRange(d, r)) return;
      var amt = Number(x.amount);
      if (!isFinite(amt)) amt = 0;
      data.expenses.push({ title: String(x.title || x.category || '消费'), category: String(x.category || '未分类'), amount: amt, currency: String(x.currency || 'CNY').toUpperCase(), date: d, note: x.note || '' });
    });
    // 备忘 / 私人记录
    (Array.isArray(st.memos) ? st.memos : []).forEach(function (m) {
      if (!m) return;
      var d = fmtDate(m.updatedAt || m.createdAt);
      if (!inRange(d, r)) return;
      data.memos.push({ title: String(m.title || String(m.content || '').slice(0, 24) || '备忘'), date: d, content: String(m.content || ''), private: m.private === true || m.isPrivate === true || /私人|隐私|私密/.test(String(m.title || '') + String(m.content || '')) });
    });
    // 时间轴 / 回顾
    (readJSON('wisdom_timeline_events_v1', []) || []).forEach(function (e) {
      if (!e) return;
      var d = fmtDate(e.date || e.created_at);
      if (!inRange(d, r)) return;
      data.reviews.push({ title: String(e.title || '回顾记录'), date: d, content: String(e.content || ''), type: e.type || '', source: e.source || '', private: e.private === true || /私人|隐私|私密/.test(String(e.title || '') + String(e.content || '')) });
    });
    // 健康与生活记录
    var sleepLogs = st.sleep && st.sleep.logs ? st.sleep.logs : {};
    Object.keys(sleepLogs).forEach(function (dk) { if (inRange(dk, r)) data.life.push({ kind: '睡眠', date: dk, detail: sleepLogs[dk] && sleepLogs[dk].hours != null ? (sleepLogs[dk].hours + ' 小时') : '已记录' }); });
    var mealLogs = st.meals && st.meals.logs ? st.meals.logs : {};
    Object.keys(mealLogs).forEach(function (dk) { var lg = mealLogs[dk]; if (inRange(dk, r) && lg && (lg.note || lg.breakfast || lg.lunch || lg.dinner)) data.life.push({ kind: '饮食', date: dk, detail: lg.note || '已记录' }); });
    var sportLogs = st.sports && st.sports.logs ? st.sports.logs : {};
    Object.keys(sportLogs).forEach(function (dk) { var lg = sportLogs[dk]; if (inRange(dk, r) && lg) data.life.push({ kind: '运动', date: dk, detail: (lg.activity || '运动') + (lg.minutes ? (' ' + lg.minutes + ' 分钟') : '') }); });
    Object.keys(st.moods && typeof st.moods === 'object' ? st.moods : {}).forEach(function (dk) { if (inRange(dk, r)) data.life.push({ kind: '心情', date: dk, detail: st.moods[dk] }); });
    (Array.isArray(st.customModules) ? st.customModules : []).forEach(function (cm) {
      if (!cm) return;
      var count = 0;
      var recs = cm.records && typeof cm.records === 'object' ? cm.records : {};
      Object.keys(recs).forEach(function (dk) { if (inRange(dk, r)) { count++; data.life.push({ kind: cm.name || '习惯', date: dk, detail: typeof recs[dk] === 'string' ? recs[dk] : (recs[dk].text || '已记录') }); } });
      var checks = Object.keys(cm.checkIns || {}).filter(function (dk) { return inRange(dk, r) && cm.checkIns[dk]; }).length;
      var doneTasks = 0;
      Object.keys(cm.taskDone || {}).forEach(function (dk) { if (inRange(dk, r)) doneTasks += Object.keys(cm.taskDone[dk] || {}).filter(function (k) { return cm.taskDone[dk][k]; }).length; });
      if (count || checks || doneTasks) data.habits.push({ name: String(cm.name || '主动记录的模块'), count: count + checks + doneTasks });
    });
    data.allRecordsCount = data.doneTasks.length + data.goals.reduce(function (a, g) { return a + g.doneInRange.length; }, 0) + data.focus.length + data.expenses.length + data.memos.length + data.reviews.length + data.life.length;
    return data;
  }

  function focusBuckets(records) {
    var buckets = [
      { key: 'morning', label: '清晨（5–9 点）', min: 5, max: 9, count: 0, minutes: 0, items: [] },
      { key: 'forenoon', label: '上午（9–12 点）', min: 9, max: 12, count: 0, minutes: 0, items: [] },
      { key: 'afternoon', label: '下午（12–18 点）', min: 12, max: 18, count: 0, minutes: 0, items: [] },
      { key: 'evening', label: '晚上（18–22 点）', min: 18, max: 22, count: 0, minutes: 0, items: [] },
      { key: 'night', label: '深夜（22–5 点）', min: 22, max: 29, count: 0, minutes: 0, items: [] },
      { key: 'unknown', label: '未记录时间段', min: -1, max: -1, count: 0, minutes: 0, items: [] }
    ];
    records.forEach(function (rec) {
      var h = rec.hour;
      var b = null;
      if (h == null) b = buckets[5];
      else if (h >= 22 || h < 5) b = buckets[4];
      else b = buckets.filter(function (x) { return x.key !== 'night' && x.key !== 'unknown' && h >= x.min && h < x.max; })[0] || buckets[5];
      b.count++; b.minutes += rec.minutes; b.items.push(rec);
    });
    return buckets.filter(function (b) { return b.count > 0; });
  }
  function expenseSummary(expenses) {
    var map = {};
    expenses.forEach(function (x) { if (!map[x.category]) map[x.category] = { category: x.category, total: 0, count: 0, items: [] }; map[x.category].total += x.amount; map[x.category].count++; map[x.category].items.push(x); });
    var arr = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.total - a.total; });
    return { total: expenses.reduce(function (a, x) { return a + x.amount; }, 0), count: expenses.length, cats: arr, top: arr[0] || null };
  }
  function periodKeyOf(range) { var r = rangeFor(range); return range + ':' + r.from + ':' + r.to; }

  /* ---------------- 结论与建议 ---------------- */
  function buildReport(range) {
    var data = collectData(range);
    var r = data.range;
    var prefsAll = readPrefs();
    var p = prefsAll.p;
    var pk = periodKeyOf(range);
    var fBuckets = focusBuckets(data.focus);
    var focusTotalMin = data.focus.reduce(function (a, x) { return a + x.minutes; }, 0);
    var expSum = expenseSummary(data.expenses);
    var goalRanked = data.goals.slice().sort(function (a, b) { return b.score - a.score || b.doneSteps - a.doneSteps; });
    var topGoal = goalRanked[0] && goalRanked[0].score > 0 ? goalRanked[0] : null;

    // 1 做成了什么
    var doneSource = [];
    var doneParts = [];
    if (data.doneTasks.length) {
      doneParts.push('完成 ' + data.doneTasks.length + ' 项待办');
      data.doneTasks.forEach(function (t) { doneSource.push({ title: t.title, date: t.date, source: '待办' }); });
    }
    var doneSteps = [];
    data.goals.forEach(function (g) { g.doneInRange.forEach(function (s) { doneSteps.push({ title: g.title + ' · ' + s.title, date: s.date, source: '学习计划' }); }); });
    if (doneSteps.length) { doneParts.push('推进 ' + doneSteps.length + ' 个学习步骤'); doneSource = doneSource.concat(doneSteps); }
    if (data.focus.length) { doneParts.push('专注 ' + focusTotalMin + ' 分钟（' + data.focus.length + ' 次）'); data.focus.forEach(function (f) { doneSource.push({ title: f.title + ' · ' + f.minutes + ' 分钟', date: f.date, source: '专注记录' }); }); }
    if (data.life.length) { doneParts.push('记录 ' + data.life.length + ' 条生活记录'); data.life.forEach(function (l) { doneSource.push({ title: l.kind + '：' + l.detail, date: l.date, source: l.kind }); }); }
    if (data.expenses.length) { doneParts.push('记录 ' + data.expenses.length + ' 笔消费（共 ' + expSum.total + ' 元）'); data.expenses.forEach(function (x) { doneSource.push({ title: x.title + ' · ' + x.amount + ' 元', date: x.date, source: '消费 · ' + x.category }); }); }
    var ans1 = { key: 'done', title: '这段时间做成了什么', enough: doneParts.length > 0, text: doneParts.length ? (r.label + doneParts.join('、') + '。') : '这段时间的真实记录不足，暂不生成「做成了什么」的结论。', sources: doneSource };

    // 2 哪个目标推进最多
    var goalSources = topGoal ? topGoal.doneInRange.map(function (s) { return { title: topGoal.title + ' · ' + s.title, date: s.date, source: '学习计划步骤' }; }) : [];
    var ans2 = { key: 'goal', title: '哪个目标推进得最多', enough: !!topGoal,
      text: topGoal ? ('「' + topGoal.title + '」推进最多：本期完成 ' + topGoal.doneInRange.length + ' 个步骤/动作' + (topGoal.totalSteps ? ('（累计 ' + topGoal.doneSteps + '/' + topGoal.totalSteps + ' 步）') : '') + '。') : (data.goals.length ? '本期学习计划还没有完成步骤，暂不判断哪个目标推进最多。' : '还没有学习计划/目标记录，数据不足，暂不生成结论。'),
      sources: goalSources };

    // 3 经常被延后
    var defSorted = data.deferred.slice().sort(function (a, b) { return b.overdueDays - a.overdueDays; });
    var ans3 = { key: 'deferred', title: '哪些事情经常被延后', enough: defSorted.length > 0,
      text: defSorted.length ? ('有 ' + defSorted.length + ' 项未完成且已到期/逾期：' + defSorted.slice(0, 3).map(function (d) { return '「' + d.title + '」' + (d.overdueDays > 0 ? ('（逾期 ' + d.overdueDays + ' 天）') : ''); }).join('、') + (defSorted.length > 3 ? ' 等' : '') + '。') : (data.doneTasks.length || data.allRecordsCount ? '本期没有明显被延后的未完成事项。' : '记录不足，暂不判断哪些事情被延后。'),
      sources: defSorted.map(function (d) { return { title: d.title, date: d.date, source: '未完成待办' }; }) };

    // 4 专注时间段
    var topBucket = fBuckets.slice().sort(function (a, b) { return b.count - a.count || b.minutes - a.minutes; })[0] || null;
    var ans4 = { key: 'focus', title: '哪个时间段的专注记录最多', enough: !!topBucket,
      text: topBucket ? ('「' + topBucket.label + '」专注最多：' + topBucket.count + ' 次，共 ' + topBucket.minutes + ' 分钟' + (focusTotalMin ? ('，占本期专注 ' + Math.round(topBucket.minutes / focusTotalMin * 100) + '%') : '') + '。这只是记录分布，不代表因果。') : '本期没有专注记录，数据不足，暂不生成结论。',
      sources: topBucket ? topBucket.items.map(function (f) { return { title: f.title + ' · ' + f.minutes + ' 分钟', date: f.date, source: '专注记录' }; }) : [] };

    // 5 建议
    var suggestions = [];
    if (!p.disabledTypes.includes('focus_time') && topBucket && topBucket.count >= 2) {
      var linkedDays = {};
      topBucket.items.forEach(function (f) {
        if (f.completed) linkedDays[f.date] = true;
        if (f.taskId && data.doneTasks.some(function (t) { return t.date === f.date; })) linkedDays[f.date] = true;
        if (data.goals.some(function (g) { return g.doneInRange.some(function (s) { return s.date === f.date; }); })) linkedDays[f.date] = true;
      });
      var linked = Object.keys(linkedDays).length;
      var adjKey = 'focus_time:' + pk;
      var text = p.adjusted[adjKey] || ('本期在' + topBucket.label + '记录了 ' + topBucket.count + ' 次专注' + (linked ? ('，其中 ' + linked + ' 天有完成待办或学习步骤') : '') + '。下阶段可以尝试继续固定这个时间段，观察是否适合你。');
      suggestions.push({ id: 'focus_time', type: 'focus_time', text: text, actionPlan: '在下周安排一个「' + topBucket.label + '专注」时段',
        sources: topBucket.items.map(function (f) { return { title: f.title + ' · ' + f.minutes + ' 分钟', date: f.date, source: '专注记录' }; }) });
    }
    if (!p.disabledTypes.includes('deferred') && defSorted.length >= 2) {
      var dk = 'deferred:' + pk;
      var dtext = p.adjusted[dk] || ('本期有 ' + defSorted.length + ' 项未完成且已到期的事项（例如「' + defSorted[0].title + '」）。下阶段可以先挑最小的一件，拆出一个 15 分钟内能开始的下一步。');
      suggestions.push({ id: 'deferred', type: 'deferred', text: dtext, actionPlan: '挑一件逾期事项，拆出下一步：' + defSorted[0].title,
        sources: defSorted.map(function (d) { return { title: d.title, date: d.date, source: '未完成待办' }; }) });
    }
    if (!p.disabledTypes.includes('expense') && expSum.top && expSum.top.count >= 1) {
      var ek = 'expense:' + pk;
      var etext = p.adjusted[ek] || ('本期「' + expSum.top.category + '」消费 ' + expSum.top.total + ' 元（' + expSum.top.count + ' 笔），共记录消费 ' + expSum.total + ' 元。下阶段可以给它设一个更清晰的预算，再观察变化。');
      suggestions.push({ id: 'expense', type: 'expense', text: etext, actionPlan: '给「' + expSum.top.category + '」设一个下周预算并记录',
        sources: expSum.top.items.map(function (x) { return { title: x.title + ' · ' + x.amount + ' 元', date: x.date, source: '消费 · ' + x.category }; }) });
    }
    suggestions = suggestions.filter(function (s) { return !p.ignored[s.type + ':' + pk]; }).map(function (s) {
      return Object.assign({}, s, { planned: p.planned.indexOf(s.type + ':' + pk) >= 0 });
    });
    var ans5 = { key: 'adjust', title: '下阶段可以尝试调整什么', enough: suggestions.length > 0 || data.allRecordsCount > 0,
      text: suggestions.length ? ('根据本期真实记录，有 ' + suggestions.length + ' 条可以尝试的小调整（不是结论或因果判断）：') : (data.allRecordsCount ? '本期记录还不多或建议已被你暂时忽略/关闭，暂时没有新的调整建议。' : '数据不足，暂不生成调整建议；不编造结论，也不做因果推断。'),
      sources: [], suggestions: suggestions };

    // 其它维度
    var lifeByKind = {};
    data.life.forEach(function (l) { lifeByKind[l.kind] = (lifeByKind[l.kind] || 0) + 1; });
    var extra = {
      expenseText: data.expenses.length ? ('消费分类：' + expSum.cats.map(function (c) { return c.category + ' ' + c.total + ' 元（' + c.count + ' 笔）'; }).join('、') + '。') : '本期没有消费记录。',
      expenseSources: data.expenses.map(function (x) { return { title: x.title + ' · ' + x.amount + ' 元 · ' + x.category, date: x.date, source: '消费记录' }; }),
      lifeText: data.life.length ? ('生活记录趋势：本期共 ' + data.life.length + ' 条 — ' + Object.keys(lifeByKind).map(function (k) { return k + ' ' + lifeByKind[k] + ' 条'; }).join('、') + '。') : '本期没有睡眠/饮食/运动/心情等生活记录。',
      lifeSources: data.life.map(function (l) { return { title: l.kind + '：' + l.detail, date: l.date, source: l.kind }; }),
      habitText: data.habits.length ? ('你主动记录的模块变化：' + data.habits.map(function (h) { return h.name + ' ' + h.count + ' 次'; }).join('、') + '。') : (Array.isArray(st_customModules()) && st_customModules().length ? '本期你主动记录的模块暂无新增打卡。' : ''),
      habitSources: data.habits.map(function (h) { return { title: h.name + ' · ' + h.count + ' 次', date: r.to, source: '主动记录的模块' }; })
    };
    return { data: data, answers: [ans1, ans2, ans3, ans4, ans5], extra: extra, focusBuckets: fBuckets, expSum: expSum, prefs: p };
  }
  function st_customModules() { var st = readJSON('wisdom_platform_web_v1', {}) || {}; return Array.isArray(st.customModules) ? st.customModules : []; }

  /* ---------------- 成长纪念 ---------------- */
  function buildMilestones() {
    var st = readJSON('wisdom_platform_web_v1', {}) || {};
    var goals = readJSON('wisdom_goal_plans_v1', []) || [];
    var focus = readJSON('wisdom_focus_records_v1', []) || [];
    var tl = readJSON('wisdom_timeline_events_v1', []) || [];
    var owner = ownerKey();
    // 第一次完成学习计划（任意步骤/第一步完成）
    var firstPlanDate = '';
    goals.forEach(function (p) {
      if (!p) return;
      var dates = [];
      if (p.first_action && p.first_action.done) dates.push(toDateKey(p.first_action.doneAt || p.updatedAt || p.createdAt));
      (Array.isArray(p.phases) ? p.phases : []).forEach(function (ph) { (ph && Array.isArray(ph.steps) ? ph.steps : []).forEach(function (s) { if (s && s.done) dates.push(toDateKey(s.doneAt || p.updatedAt)); }); });
      dates.filter(Boolean).forEach(function (d) { if (!firstPlanDate || d < firstPlanDate) firstPlanDate = d; });
    });
    // 累计专注 10 小时
    var totalMin = 0, lastFocusDate = '';
    focus.forEach(function (r) {
      if (!r) return;
      if (r.taskOwner && r.taskOwner !== owner) return;
      var m = Number(r.actualMinutes || r.minutes || 0);
      if (m > 0) { totalMin += m; var d = toDateKey(r.date || r.startAt || r.createdAt); if (d > lastFocusDate) lastFocusDate = d; }
    });
    // 第一个长期目标完成
    var firstGoalDate = '';
    goals.forEach(function (p) {
      if (!p) return;
      var steps = [];
      (Array.isArray(p.phases) ? p.phases : []).forEach(function (ph) { (ph && Array.isArray(ph.steps) ? ph.steps : []).forEach(function (s) { if (s) steps.push(s); }); });
      var doneSteps = steps.filter(function (s) { return s.done; });
      var isDone = p.status === 'completed' || p.status === 'done' || p.completed === true || (steps.length > 0 && doneSteps.length === steps.length);
      if (isDone) {
        var d = toDateKey(p.completedAt || (doneSteps.length ? doneSteps.map(function (s) { return s.doneAt || p.updatedAt; }).filter(Boolean).sort().slice(-1)[0] : '') || p.updatedAt || p.createdAt);
        if (d && (!firstGoalDate || d < firstGoalDate)) firstGoalDate = d;
      }
    });
    // 使用满一个月的个人回顾
    var firstUseCandidates = [];
    [st.createdAt, st.firstUseAt, st.installDate, st.meta && st.meta.firstUseDate].forEach(function (v) { var d = toDateKey(v); if (d) firstUseCandidates.push(d); });
    tl.forEach(function (e) { if (e && e.date) firstUseCandidates.push(toDateKey(e.date)); });
    (Array.isArray(st.tasks) ? st.tasks : []).forEach(function (t) { if (t) { var d = toDateKey(t.createdAt || t.dueAt || t.updatedAt); if (d) firstUseCandidates.push(d); } });
    firstUseCandidates = firstUseCandidates.filter(Boolean).sort();
    var firstUse = firstUseCandidates[0] || '';
    var today = dateKey(new Date());
    var monthReached = false, monthDate = '';
    if (firstUse) {
      var days = Math.floor((parseKey(today) - parseKey(firstUse)) / 86400000);
      if (days >= 30) {
        var hasReview = tl.some(function (e) { return e && (e.type === 'review' || /回顾|复盘/.test(String(e.title || '') + String(e.content || ''))); });
        if (hasReview || st.createdAt || st.firstUseAt || st.installDate) { monthReached = true; monthDate = addDaysKey(firstUse, 30); }
      }
    }
    return [
      { id: 'first_plan', title: MS_LABEL.first_plan, reached: !!firstPlanDate, date: firstPlanDate, desc: firstPlanDate ? '已完成学习计划的第一步/首个步骤' : '完成任意学习计划的第一个步骤后点亮' },
      { id: 'focus_10h', title: MS_LABEL.focus_10h, reached: totalMin >= 600, date: totalMin >= 600 ? lastFocusDate : '', desc: '累计专注 ' + Math.round(totalMin) + ' / 600 分钟', progress: Math.min(100, Math.round(totalMin / 600 * 100)) },
      { id: 'first_goal', title: MS_LABEL.first_goal, reached: !!firstGoalDate, date: firstGoalDate, desc: firstGoalDate ? '完成了一个长期目标的全部步骤' : '完成一个长期目标的全部步骤后点亮' },
      { id: 'review_month', title: MS_LABEL.review_month, reached: monthReached, date: monthDate, desc: monthReached ? '从首次使用/记录起已满一个月' : (firstUse ? ('已使用 ' + Math.max(0, Math.floor((parseKey(today) - parseKey(firstUse)) / 86400000)) + ' / 30 天') : '数据不足，继续记录即可') }
    ];
  }

  /* ---------------- 渲染面板 ---------------- */
  function injectPanel() {
    var mask = document.getElementById('wr-report-mask');
    if (!mask) return;
    if (mask.querySelector('#wr-growth-panel')) return;
    var card = mask.querySelector('.wr-report-modal') || mask.querySelector('.wr-auth-card');
    if (!card) return;
    var content = card.querySelector('#wr-report-content') || card.querySelector('.wr-report-content');
    var panel = document.createElement('section');
    panel.id = 'wr-growth-panel'; panel.className = 'wr-growth-panel';
    panel.setAttribute('aria-label', '智能成长报告');
    if (content && content.parentNode === card) card.insertBefore(panel, content);
    else card.appendChild(panel);
    renderPanel();
  }
  function sourceBtn(key, label) { return '<button type="button" class="wr-qc-link-btn wr-growth-source-btn" data-growth-source="' + esc(key) + '">' + esc(label || '查看数据来源') + '</button>'; }
  function renderPanel() {
    var root = document.getElementById('wr-growth-panel');
    if (!root) return;
    var rep = buildReport(state.range);
    var p = rep.prefs;
    var ms = buildMilestones();
    var pk = periodKeyOf(state.range);
    var ansHtml = rep.answers.map(function (a) {
      var src = '';
      if (a.sources && a.sources.length) src = sourceBtn(a.key, '查看数据来源（' + a.sources.length + ' 条）');
      if (a.suggestions) {
        src += a.suggestions.length ? a.suggestions.map(function (s, i) {
          return '<div class="wr-growth-suggestion" data-growth-sug="' + esc(s.type) + '">' +
            '<div class="wr-growth-sug-text">' + esc(s.text) + '</div>' +
            '<div class="wr-growth-sug-actions">' +
              '<button type="button" class="glass-btn accent wr-loop-small-btn" data-growth-act="plan" data-type="' + esc(s.type) + '">' + (s.planned ? '已加入下周计划' : '加入下周计划') + '</button>' +
              '<button type="button" class="glass-btn wr-loop-small-btn" data-growth-act="adjust" data-type="' + esc(s.type) + '">调整建议</button>' +
              '<button type="button" class="glass-btn wr-loop-small-btn" data-growth-act="ignore" data-type="' + esc(s.type) + '">暂时忽略</button>' +
              '<button type="button" class="glass-btn wr-loop-small-btn" data-growth-act="never" data-type="' + esc(s.type) + '">不再推荐此类型</button>' +
              sourceBtn('sug:' + s.type, '查看数据来源（' + (s.sources ? s.sources.length : 0) + ' 条）') +
            '</div>' +
            (s.planned ? '<div class="wr-growth-sug-note">已写入下周计划（可在待办中查看，可撤销/修改）</div>' : '') +
          '</div>';
        }).join('') : '';
      }
      return '<div class="wr-growth-answer' + (a.enough ? '' : ' insufficient') + '" data-growth-answer="' + esc(a.key) + '">' +
        '<div class="wr-growth-answer-head"><span class="wr-growth-q">' + esc(a.title) + '</span>' + (a.enough ? '' : '<span class="wr-growth-insufficient-tag">数据不足</span>') + '</div>' +
        '<div class="wr-growth-answer-text">' + esc(a.text) + '</div>' +
        (src ? '<div class="wr-growth-answer-sources">' + src + '</div>' : '') +
        (a.suggestions && a.suggestions.length ? '' : (a.key === 'adjust' && a.enough ? '<div class="wr-growth-adjust-empty">当前没有可执行的建议，可继续记录后再查看。</div>' : '')) +
      '</div>';
    }).join('');
    var extraHtml = '<div class="wr-growth-extra">' +
      '<div class="wr-growth-extra-row"><b>消费分类</b><span>' + esc(rep.extra.expenseText) + '</span>' + sourceBtn('extra:expense') + '</div>' +
      '<div class="wr-growth-extra-row"><b>生活记录趋势</b><span>' + esc(rep.extra.lifeText) + '</span>' + sourceBtn('extra:life') + '</div>' +
      (rep.extra.habitText ? '<div class="wr-growth-extra-row"><b>你主动选择的习惯</b><span>' + esc(rep.extra.habitText) + '</span>' + sourceBtn('extra:habit') + '</div>' : '') +
    '</div>';
    var msHtml = ms.map(function (m) {
      return '<div class="wr-growth-ms' + (m.reached ? ' reached' : '') + '" data-growth-ms="' + esc(m.id) + '">' +
        '<span class="wr-growth-ms-ico" aria-hidden="true">' + (m.reached ? '🏅' : '○') + '</span>' +
        '<span class="wr-growth-ms-main"><span class="wr-growth-ms-title">' + esc(m.title) + (m.reached ? '' : ' <span class="wr-growth-ms-lock">未达成</span>') + '</span>' +
        '<span class="wr-growth-ms-desc">' + esc(m.reached ? ((m.date ? ('达成于 ' + m.date + ' · ') : '') + m.desc) : m.desc) + '</span></span></div>';
    }).join('');
    root.innerHTML =
      '<div class="wr-growth-head"><div><div class="wr-growth-title">🌱 智能成长报告</div><div class="wr-growth-sub">只基于真实数据回答 5 个问题；每条结论可查看来源；数据不足时明确说明，不编造结论或因果。</div></div></div>' +
      '<div class="wr-growth-tabs" role="tablist" aria-label="报告周期">' + Object.keys(RANGE_LABEL).map(function (k) {
        return '<button type="button" class="wr-growth-tab' + (state.range === k ? ' active' : '') + '" role="tab" aria-selected="' + (state.range === k ? 'true' : 'false') + '" data-growth-range="' + k + '">' + RANGE_LABEL[k] + '</button>';
      }).join('') + '<span class="wr-growth-range-label" id="wr-growth-range-label">' + rep.data.range.from + ' ~ ' + rep.data.range.to + '</span></div>' +
      (rep.data.allRecordsCount === 0 ? '<div class="wr-growth-empty-banner" id="wr-growth-empty-banner">这段时间（' + rep.data.range.from + ' ~ ' + rep.data.range.to + '）的真实记录不足，以下明确标注数据不足，不会编造结论或随意推断因果关系。</div>' : '') +
      '<div class="wr-growth-answers" id="wr-growth-answers">' + ansHtml + '</div>' +
      extraHtml +
      '<div class="wr-growth-ms-head"><span>个人成长纪念</span><label class="wr-growth-ms-toggle"><input type="checkbox" id="wr-growth-milestone-toggle"' + (p.milestoneEnabled ? ' checked' : '') + '> 允许纪念提醒（不使用断签惩罚）</label></div>' +
      '<div class="wr-growth-milestones' + (p.milestoneEnabled ? '' : ' no-remind') + '" id="wr-growth-milestones">' + msHtml + '</div>' +
      (p.milestoneEnabled ? '' : '<div class="wr-growth-ms-off-note">纪念提醒已关闭：仍可查看成长纪念，但不会主动提醒。</div>') +
      '<div class="wr-growth-export">' +
        '<div class="wr-growth-export-title">导出报告图片（分享前可隐藏信息）</div>' +
        '<div class="wr-growth-export-opts">' +
          '<label><input type="checkbox" id="wr-growth-hide-name"' + (state.exportOpts.hideName ? ' checked' : '') + '> 隐藏姓名</label>' +
          '<label><input type="checkbox" id="wr-growth-hide-amount"' + (state.exportOpts.hideAmount ? ' checked' : '') + '> 隐藏金额</label>' +
          '<label><input type="checkbox" id="wr-growth-hide-private"' + (state.exportOpts.hidePrivate ? ' checked' : '') + '> 隐藏私人记录</label>' +
          '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-growth-export-img">导出图片</button>' +
        '</div>' +
      '</div>';
    root.setAttribute('data-range', state.range);
    state.lastReport = rep;
    state.periodKey = pk;
  }

  /* ---------------- 数据来源 / 建议操作 ---------------- */
  function sourcesForKey(rep, key) {
    if (!rep) return { title: '数据来源', items: [] };
    if (key.indexOf('sug:') === 0) {
      var tp = key.slice(4);
      var sug = null;
      rep.answers.forEach(function (a) { (a.suggestions || []).forEach(function (s) { if (s.type === tp) sug = s; }); });
      var any = null;
      if (!sug) any = rep.lastSug && rep.lastSug[tp];
      return { title: '建议数据来源', items: (sug && sug.sources) || (any && any.sources) || [] };
    }
    if (key === 'extra:expense') return { title: '消费数据来源', items: rep.extra.expenseSources };
    if (key === 'extra:life') return { title: '生活记录数据来源', items: rep.extra.lifeSources };
    if (key === 'extra:habit') return { title: '主动记录模块数据来源', items: rep.extra.habitSources };
    var ans = rep.answers.filter(function (a) { return a.key === key; })[0];
    return { title: (ans ? ans.title : '数据来源'), items: ans ? ans.sources : [] };
  }
  function openSource(key) {
    var rep = state.lastReport || buildReport(state.range);
    var info = sourcesForKey(rep, key);
    var old = document.getElementById('wr-growth-source-mask'); if (old) old.remove();
    var mask = document.createElement('div');
    mask.id = 'wr-growth-source-mask'; mask.className = 'wr-auth-mask';
    var items = info.items || [];
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-growth-source-card" role="dialog" aria-modal="true" aria-label="数据来源">' +
      '<div class="wr-auth-head"><div><div class="wr-auth-title">🔎 ' + esc(info.title) + '</div><div class="wr-auth-sub">' + esc(rep.data.range.from + ' ~ ' + rep.data.range.to) + ' · 以下是你记录过的真实数据</div></div><button type="button" class="wr-auth-close" id="wr-growth-source-x" aria-label="关闭">×</button></div>' +
      '<div class="wr-growth-source-list" id="wr-growth-source-list">' +
      (items.length ? items.map(function (it) { return '<div class="wr-growth-source-item"><span class="wr-growth-source-date">' + esc(it.date || '') + '</span><span class="wr-growth-source-title">' + esc(it.title) + '</span><span class="wr-growth-source-meta">' + esc(it.source || '') + '</span></div>'; }).join('') : '<div class="wr-growth-source-empty">当前结论没有使用到可展示的真实记录（数据不足或暂无记录）。</div>') +
      '</div><div class="wr-growth-source-actions"><button type="button" class="glass-btn accent" id="wr-growth-source-ok">关闭</button></div></div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', function (e) {
      var t = e.target; if (!t || !t.closest) return;
      if (t === mask || t.closest('#wr-growth-source-x') || t.closest('#wr-growth-source-ok')) mask.remove();
    });
  }
  function doSuggestionAction(act, type, rep) {
    var prefsAll = readPrefs(); var p = prefsAll.p; var pk = state.periodKey || periodKeyOf(state.range);
    var sug = null;
    rep.answers.forEach(function (a) { (a.suggestions || []).forEach(function (s) { if (s.type === type) sug = s; }); });
    if (act === 'plan') {
      if (p.planned.indexOf(type + ':' + pk) >= 0) { toast('这条建议已经加入下周计划'); return; }
      var now = new Date();
      var dow = (now.getDay() + 6) % 7;
      var nextMon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (7 - dow));
      nextMon.setHours(20, 0, 0, 0);
      var title = sug ? (sug.actionPlan || '下周尝试一次新调整') : '下周回顾本期建议';
      try {
        if (window.__wrTasksApi && window.__wrTasksApi.addMany) window.__wrTasksApi.addMany([{ title: '下周计划：' + title.slice(0, 60), dueAt: nextMon.toISOString(), category: 'life', priority: 2 }]);
      } catch (_) {}
      p.planned.push(type + ':' + pk);
      savePrefs(prefsAll);
      toast('已加入下周计划并写入待办');
    } else if (act === 'ignore') {
      p.ignored[type + ':' + pk] = true; savePrefs(prefsAll); toast('本期暂时忽略这类建议');
    } else if (act === 'never') {
      if (p.disabledTypes.indexOf(type) < 0) p.disabledTypes.push(type);
      savePrefs(prefsAll); toast('已关闭这类建议的后续推荐');
    } else if (act === 'adjust') {
      var cur = sug ? sug.text : '';
      var old = document.getElementById('wr-growth-adjust-mask'); if (old) old.remove();
      var mask = document.createElement('div'); mask.id = 'wr-growth-adjust-mask'; mask.className = 'wr-auth-mask';
      mask.innerHTML = '<div class="wr-auth-card glass-card wr-growth-adjust-card" role="dialog" aria-modal="true" aria-label="调整建议">' +
        '<div class="wr-auth-head"><div><div class="wr-auth-title">调整建议</div><div class="wr-auth-sub">建议由你决定是否采用；可改成更适合自己的下一步。</div></div><button type="button" class="wr-auth-close" id="wr-growth-adjust-x" aria-label="关闭">×</button></div>' +
        '<textarea class="glass-input" id="wr-growth-adjust-text" rows="3" maxlength="300">' + esc(cur) + '</textarea>' +
        '<div class="wr-growth-source-actions"><button type="button" class="glass-btn accent" id="wr-growth-adjust-save">保存调整</button><button type="button" class="glass-btn" id="wr-growth-adjust-cancel">取消</button></div></div>';
      document.body.appendChild(mask);
      mask.addEventListener('click', function (e) {
        var t = e.target; if (!t || !t.closest) return;
        if (t === mask || t.closest('#wr-growth-adjust-x') || t.closest('#wr-growth-adjust-cancel')) { mask.remove(); return; }
        if (t.closest('#wr-growth-adjust-save')) {
          var txt = String((mask.querySelector('#wr-growth-adjust-text') || {}).value || '').trim().slice(0, 300);
          if (!txt) { toast('建议内容不能为空'); return; }
          var all = readPrefs(); all.p.adjusted[type + ':' + pk] = txt; savePrefs(all);
          mask.remove(); renderPanel(); toast('已调整这条建议');
        }
      });
      return;
    }
    renderPanel();
  }

  /* ---------------- 导出图片 ---------------- */
  function isPrivateItem(item) {
    if (!item) return false;
    if (item.private === true || item.isPrivate === true) return true;
    if (item.raw && (item.raw.private === true || item.raw.isPrivate === true)) return true;
    return /私人|隐私|私密/.test(String(item.title || '') + String(item.content || ''));
  }
  function maskAmounts(text) {
    return String(text || '').replace(/([¥￥]\s*)\d+(?:\.\d+)?/g, '$1***').replace(/\d+(?:\.\d+)?\s*元/g, '*** 元').replace(/\d+\s*笔/g, '*** 笔');
  }
  function exportReportImage() {
    var rep = state.lastReport || buildReport(state.range);
    var opts = state.exportOpts;
    var data = rep.data;
    var ms = buildMilestones();
    var lines = [];
    var name = opts.hideName ? '我' : data.userName;
    lines.push('个人成长报告 · ' + RANGE_LABEL[state.range]);
    lines.push('周期：' + data.range.from + ' ~ ' + data.range.to + ' · 称呼：' + name);
    lines.push('导出时间：' + dateKey(new Date()) + ' · 仅基于本机真实记录');
    function clean(text) {
      var t = String(text || '');
      if (!opts.hideName && data.userName) t = t.replace(/^我/, data.userName).replace(/称呼：我/, '称呼：' + data.userName);
      if (opts.hideAmount) t = maskAmounts(t);
      if (opts.hidePrivate) {
        // 私人记录标题/正文遮蔽
        var priv = [];
        data.memos.forEach(function (m) { if (m.private) priv.push(m.title, m.content); });
        data.reviews.forEach(function (r) { if (r.private) priv.push(r.title, r.content); });
        priv.filter(Boolean).forEach(function (p) {
          if (p.length >= 2) t = t.split(p).join('（已隐藏私人记录）');
        });
        t = t.replace(/私人[^，。；\n]*/g, '（已隐藏私人记录）');
      }
      if (opts.hideName) t = t.replace(new RegExp(data.userName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '我');
      return t;
    }
    rep.answers.forEach(function (a, i) {
      lines.push('');
      lines.push((i + 1) + '. ' + a.title);
      lines.push('   ' + clean(a.text));
      if (a.suggestions) a.suggestions.forEach(function (s) { lines.push('   · ' + clean(s.text)); });
    });
    if (data.allRecordsCount === 0) lines.push('（本期记录不足，未编造结论）');
    lines.push('');
    lines.push('消费分类：' + clean(rep.extra.expenseText));
    lines.push('生活记录：' + clean(rep.extra.lifeText));
    lines.push('');
    lines.push('个人成长纪念：' + ms.filter(function (m) { return m.reached; }).map(function (m) { return m.title + (m.date ? ('（' + m.date + '）') : ''); }).join('、') || '暂无（继续记录即可）');
    if (opts.hidePrivate) {
      // 如果正文中仍有私人记录的完整标题，替换
      var privTitles = data.memos.filter(function (m) { return m.private; }).map(function (m) { return m.title; }).concat(data.reviews.filter(function (r) { return r.private; }).map(function (r) { return r.title; }));
      lines = lines.map(function (l) { privTitles.forEach(function (pt) { if (pt && pt.length >= 2) l = l.split(pt).join('（已隐藏私人记录）'); }); return l; });
    }
    var canvas = document.createElement('canvas');
    var W = 760, pad = 36, lineH = 26, titleH = 46;
    var wrapped = [];
    function wrapText(text, maxWidth, font) {
      var ctx = canvas.getContext('2d');
      ctx.font = font;
      var res = [], cur = '';
      for (var i = 0; i < text.length; i++) {
        var ch = text[i];
        if (ch === '\n') { res.push(cur); cur = ''; continue; }
        if (ctx.measureText(cur + ch).width > maxWidth && cur) { res.push(cur); cur = ch; }
        else cur += ch;
      }
      if (cur) res.push(cur);
      return res;
    }
    canvas.width = W;
    var ctx = canvas.getContext('2d');
    lines.forEach(function (ln, idx) {
      var big = idx === 0;
      var font = big ? '700 26px "Microsoft YaHei", sans-serif' : '15px "Microsoft YaHei", sans-serif';
      var parts = wrapText(ln || ' ', W - pad * 2, font);
      parts.forEach(function (p) { wrapped.push({ text: p, big: big }); });
    });
    var H = pad * 2 + titleH + wrapped.length * lineH + 20;
    canvas.height = H;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#1f2937';
    var y = pad;
    wrapped.forEach(function (w) {
      if (w.big) { ctx.font = '700 26px "Microsoft YaHei", sans-serif'; y += 30; }
      else ctx.font = '15px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = w.big ? '#1f2937' : '#334155';
      ctx.fillText(w.text, pad, y);
      y += w.big ? lineH + 6 : lineH;
    });
    try {
      canvas.toBlob(function (blob) {
        if (!blob) { toast('导出图片失败'); return; }
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url; a.download = '个人成长报告-' + RANGE_LABEL[state.range] + '-' + dateKey(new Date()) + '.png';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 800);
        toast('已导出报告图片（' + (opts.hideName ? '已隐藏姓名 · ' : '') + (opts.hideAmount ? '已隐藏金额' : '') + (opts.hidePrivate ? '已隐藏私人记录' : '') + '）');
      }, 'image/png');
    } catch (_) { toast('导出图片失败'); }
  }

  /* ---------------- 事件 ---------------- */
  try {
    var mo = new MutationObserver(function () { if (document.getElementById('wr-report-mask')) injectPanel(); });
    mo.observe(document.body, { childList: true, subtree: true });
  } catch (_) {}
  if (document.getElementById('wr-report-mask')) injectPanel();
  window.addEventListener('wr:report-opened', function () { injectPanel(); });

  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var panel = document.getElementById('wr-growth-panel');
    if (panel && panel.contains(t)) {
      var tab = t.closest('[data-growth-range]');
      if (tab) { e.preventDefault(); state.range = tab.getAttribute('data-growth-range') || 'week'; renderPanel(); return; }
      var src = t.closest('[data-growth-source]');
      if (src) { e.preventDefault(); openSource(src.getAttribute('data-growth-source')); return; }
      var act = t.closest('[data-growth-act]');
      if (act) { e.preventDefault(); doSuggestionAction(act.getAttribute('data-growth-act'), act.getAttribute('data-type'), state.lastReport || buildReport(state.range)); return; }
      if (t.closest('#wr-growth-export-img')) { e.preventDefault(); exportReportImage(); return; }
      return;
    }
    var sm = document.getElementById('wr-growth-source-mask');
    if (sm && sm.contains(t)) { if (t.closest('#wr-growth-source-x') || t.closest('#wr-growth-source-ok')) { e.preventDefault(); sm.remove(); } }
  });
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t) return;
    if (t.id === 'wr-growth-hide-name') { state.exportOpts.hideName = !!t.checked; return; }
    if (t.id === 'wr-growth-hide-amount') { state.exportOpts.hideAmount = !!t.checked; return; }
    if (t.id === 'wr-growth-hide-private') { state.exportOpts.hidePrivate = !!t.checked; return; }
    if (t.id === 'wr-growth-milestone-toggle') {
      var all = readPrefs(); all.p.milestoneEnabled = !!t.checked; savePrefs(all);
      toast(t.checked ? '已开启成长纪念提醒（不使用断签惩罚）' : '已关闭成长纪念提醒，仍可在报告里查看纪念');
      renderPanel(); return;
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' && e.key !== 'Esc') return;
    var adj = document.getElementById('wr-growth-adjust-mask');
    if (adj) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); adj.remove(); return; }
    var sm = document.getElementById('wr-growth-source-mask');
    if (sm) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); sm.remove(); }
  }, true);

  window.__wrGrowthBridge = {
    open: function () { if (window.__wrWorkbenchBridge && window.__wrWorkbenchBridge.openReport) window.__wrWorkbenchBridge.openReport(); else if (window.__wrReviewBridge && window.__wrReviewBridge.openReport) window.__wrReviewBridge.openReport(); },
    render: renderPanel,
    setRange: function (r) { if (RANGE_LABEL[r]) { state.range = r; renderPanel(); } },
    report: function () { return clone(buildReport(state.range)); },
    milestones: buildMilestones,
    exportImage: exportReportImage,
    opts: function (o) { if (o) Object.assign(state.exportOpts, o); return clone(state.exportOpts); },
    prefs: function () { return clone(readPrefs().p); },
    sources: function (key) { return sourcesForKey(state.lastReport || buildReport(state.range), key); }
  };
})();
