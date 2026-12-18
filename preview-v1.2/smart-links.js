/* ==========================================================================
   阶段5：统一跨模块联动与小智建议确认流
   - 只基于本机真实字段按明确规则生成建议，标注来源、依据与确定性范围
   - 每条建议都可解释、可关闭/恢复；写入只能通过统一“建议草稿”确认，确认后可撤销
   - 不自动写入任何其他模块；不删除任何历史记录或推荐状态
   ========================================================================== */
(function () {
  'use strict';
  var INS = window.__wrInsights || {};
  var DISMISS_KEY = 'wisdom_smart_links_dismissed_v1';
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function addDays(d, n) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
  function todayKey() { return dateKey(new Date()); }
  function offsetDate(n) { return dateKey(addDays(new Date(), n)); }
  function validDateKey(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
  function fmt1(v) { if (v == null || v === '' || isNaN(Number(v))) return '—'; var n = Number(v); return Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : n.toFixed(1); }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }
  function readLocalJson(key, fallback) { try { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (_) { return fallback; } }
  function dismissedList() { var a = readLocalJson(DISMISS_KEY, []); return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string'; }) : []; }
  function saveDismissed(arr) { try { localStorage.setItem(DISMISS_KEY, JSON.stringify(arr)); } catch (_) {} }
  function dismissId(id) { var a = dismissedList(); if (a.indexOf(id) < 0) a.push(id); saveDismissed(a); }
  function restoreId(id) { saveDismissed(dismissedList().filter(function (x) { return x !== id; })); }
  function minsToClock(m) { var v = ((Math.round(m) % 1440) + 1440) % 1440; return pad2(Math.floor(v / 60)) + ':' + pad2(v % 60); }
  function parseMinutes(t) { var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); if (!m) return null; return Number(m[1]) * 60 + Number(m[2]); }
  function inferCustomType(cm) {
    var cfg = (cm && cm.insightsConfig) || {};
    if (cfg.type) return cfg.type;
    var mt = String((cm && cm.moduleType) || '');
    var map = { habit: 'habit', plan: 'goal', goal: 'goal', record: 'record', list: 'list', study: 'study', work: 'study', finance: 'finance', other: 'record' };
    if (map[mt]) return map[mt];
    var text = String((cm && cm.name) || '') + ' ' + String((cm && cm.goalInput) || '') + ' ' + String((cm && cm.category) || '');
    if (/记账|消费|财务|预算|支出|存钱|花销|账本/.test(text)) return 'finance';
    if (/学习|复习|阅读|论文|考试|课程|单词|备考|备课|课堂|工作/.test(text)) return 'study';
    if (/清单|待办|整理|收纳|购物/.test(text)) return 'list';
    if (/目标|计划|减脂|备考|面试/.test(text)) return 'goal';
    return 'habit';
  }
  function latestRecordDate(cm) {
    var dates = [];
    Object.keys((cm && cm.records) || {}).forEach(function (d) { if (validDateKey(d) && cm.records[d]) dates.push(d); });
    Object.keys((cm && cm.checkIns) || {}).forEach(function (d) { if (validDateKey(d) && cm.checkIns[d]) dates.push(d); });
    Object.keys((cm && cm.taskDone) || {}).forEach(function (d) { if (validDateKey(d) && cm.taskDone[d]) dates.push(d); });
    return dates.sort().slice(-1)[0] || '';
  }

  function computeSuggestions(state) {
    state = state || {};
    var list = [];
    var today = todayKey();
    var tomorrow = offsetDate(1);
    // 1) 天气：明天下午降水 → 户外运动调整到上午
    try {
      var w = state.weather || {};
      var srcW = (w.sourceLabel || w.source || '本地天气数据（非实时）');
      var updated = w.updatedAt ? String(w.updatedAt).replace('T', ' ').slice(0, 16) : '未记录';
      var fcTomorrow = (Array.isArray(w.forecast) ? w.forecast : []).filter(function (f) { return f && f.date === tomorrow; })[0] || null;
      var hoursT = (w.hourlyByDate && Array.isArray(w.hourlyByDate[tomorrow])) ? w.hourlyByDate[tomorrow] : null;
      var pmMax = null, amMax = null, pmHour = '', amHour = '';
      if (hoursT && hoursT.length) {
        hoursT.forEach(function (h) {
          var hh = parseInt(String(h.time || '0').slice(0, 2), 10);
          if (h.precipProb == null || !isFinite(Number(h.precipProb))) return;
          if (hh >= 12 && hh <= 18) { if (pmMax == null || h.precipProb > pmMax) { pmMax = h.precipProb; pmHour = h.time; } }
          if (hh >= 6 && hh <= 11) { if (amMax == null || h.precipProb > amMax) { amMax = h.precipProb; amHour = h.time; } }
        });
      }
      if (pmMax == null && fcTomorrow && fcTomorrow.precip != null) pmMax = Number(fcTomorrow.precip);
      var afternoonRain = pmMax != null && pmMax >= 40;
      var morningBetter = hoursT && hoursT.length ? (amMax == null || amMax < pmMax) : true;
      if (afternoonRain && morningBetter) {
        var evW = [];
        if (pmMax != null) evW.push('明天下午最高降水概率 ' + pmMax + '%' + (pmHour ? '（' + pmHour + ' 前后）' : ''));
        if (amMax != null) evW.push('明天上午最高降水概率 ' + amMax + '%' + (amHour ? '（' + amHour + ' 前后）' : ''));
        if (fcTomorrow && fcTomorrow.text) evW.push('明日预报：' + fcTomorrow.text);
        list.push({
          id: 'weather-rain-exercise',
          level: '建议', title: '明天下午有雨，户外运动可调整到上午',
          summary: '明天下午降水概率较高，上午条件相对更好；可生成一条明天上午 9:00、约 40 分钟的户外运动日程草稿。',
          why: '依据：明天下午降水概率 ' + (pmMax != null ? pmMax + '%' : '偏高') + (amMax != null ? ('，上午约 ' + amMax + '%') : '') + '，上午更适合户外活动。仅为规则建议，可自行决定是否调整，不会自动改期。',
          evidence: evW, source: '小智建议 · 天气模块（' + srcW + '）', sourceTime: '天气更新时间：' + updated + ' · 规则触发（非预测模型）',
          buildDraft: function () {
            return {
              title: '生成户外运动调整草稿', source: '小智建议 · 天气：明天下午降水概率 ' + (pmMax != null ? pmMax + '%' : '偏高') + '（' + srcW + '）',
              why: '明天下午降水概率 ' + (pmMax != null ? pmMax + '%' : '偏高') + (amMax != null ? '，上午约 ' + amMax + '%' : '') + '，上午条件相对更好。建议将户外运动调整到明天上午 9:00，预计 40 分钟。来源：' + srcW + '（更新于 ' + updated + '），仅为规则建议。',
              target: 'schedule', targetLabel: '日程',
              fields: [
                { name: 'title', label: '日程标题', value: '户外运动（调整到上午）' },
                { name: 'date', label: '日期', type: 'date', value: tomorrow },
                { name: 'start', label: '开始时间', type: 'time', value: '09:00' },
                { name: 'end', label: '结束时间', type: 'time', value: '09:40' },
                { name: 'reminder', label: '提前提醒', type: 'select', value: '1', options: [{ value: '1', label: '开启提醒' }, { value: '0', label: '不提醒' }] }
              ],
              note: '确认前不会写入日程；写入后可在结果中撤销。'
            };
          }
        });
      }
      // 2) 降温/强天气 → 添衣或出行提醒
      var todayFc = (Array.isArray(w.forecast) ? w.forecast : []).filter(function (f) { return f && f.date === today; })[0] || null;
      var tMaxToday = w.tempMax != null ? Number(w.tempMax) : (todayFc && todayFc.max != null ? Number(todayFc.max) : null);
      var tMaxTom = fcTomorrow && fcTomorrow.max != null ? Number(fcTomorrow.max) : null;
      var tMinTom = fcTomorrow && fcTomorrow.min != null ? Number(fcTomorrow.min) : null;
      var cooling = (tMaxToday != null && tMaxTom != null && tMaxToday - tMaxTom >= 5) || (tMinTom != null && tMinTom <= 5) || (fcTomorrow && /降温|寒潮|大风/.test(String(fcTomorrow.text || '')));
      if (cooling) {
        var evC = [];
        if (tMaxToday != null && tMaxTom != null) evC.push('最高温：今天 ' + fmt1(tMaxToday) + '°C → 明天 ' + fmt1(tMaxTom) + '°C');
        if (tMinTom != null) evC.push('明天最低温 ' + fmt1(tMinTom) + '°C');
        if (fcTomorrow && fcTomorrow.text) evC.push('明日预报：' + fcTomorrow.text);
        list.push({
          id: 'weather-cooling-clothing', level: '提醒', title: '明天降温，可提前准备添衣 / 出行提醒',
          summary: '按明天预报温度变化，生成可编辑的添衣提醒草稿（提醒时间 07:30）。',
          why: '依据：' + evC.join('；') + '。仅为天气规则提醒，不构成健康结论；不会自动写入提醒。',
          evidence: evC, source: '小智建议 · 天气模块（' + srcW + '）', sourceTime: '天气更新时间：' + updated + ' · 规则触发（非预测模型）',
          buildDraft: function () {
            return {
              title: '生成添衣提醒草稿', source: '小智建议 · 天气降温（' + srcW + '）',
              why: '依据明天预报：' + evC.join('；') + '。可提前准备外套或调整出行安排。来源 ' + srcW + '（更新于 ' + updated + '），仅为规则建议。',
              target: 'reminder', targetLabel: '提醒',
              fields: [
                { name: 'title', label: '提醒标题', value: '明日降温添衣提醒' },
                { name: 'time', label: '提醒时间', type: 'time', value: '07:30' },
                { name: 'repeat', label: '重复', type: 'select', value: 'daily', options: [{ value: 'daily', label: '每天' }, { value: 'weekdays', label: '工作日' }, { value: 'weekends', label: '周末' }] }
              ], note: '确认前不会写入提醒；写入后可在结果中撤销。'
            };
          }
        });
      }
    } catch (_) {}
    // 3) 睡眠不足 → 调整运动为轻量恢复
    try {
      var sleepLogs = (state.sleep && state.sleep.logs) || {};
      var targetSleep = Number(state.sleep && state.sleep.targetHours) || 8;
      var sleepDates = Object.keys(sleepLogs).filter(validDateKey).sort().slice(-3).reverse();
      var lastSleep = null;
      for (var si = 0; si < sleepDates.length; si++) {
        var sl = sleepLogs[sleepDates[si]];
        if (sl && sl.hours != null && isFinite(Number(sl.hours))) { lastSleep = { date: sleepDates[si], hours: Number(sl.hours) }; break; }
      }
      if (lastSleep && lastSleep.hours < 6) {
        var evS = ['最近睡眠记录 ' + lastSleep.date + '：' + fmt1(lastSleep.hours) + ' 小时', '你的睡眠目标：' + fmt1(targetSleep) + ' 小时'];
        list.push({
          id: 'sleep-exercise-adjust', level: '建议', title: '睡眠偏短，今天训练可改为轻量恢复',
          summary: '最近一晚睡眠低于 6 小时；可生成 15 分钟轻量恢复训练日程草稿（可改时间/时长，也可忽略）。',
          why: '依据：' + lastSleep.date + ' 睡眠 ' + fmt1(lastSleep.hours) + ' 小时（目标 ' + fmt1(targetSleep) + ' 小时）。建议降低训练强度、改为轻量拉伸或恢复；仅基于本机记录，非医疗建议。',
          evidence: evS, source: '小智建议 · 睡眠记录 + 运动偏好', sourceTime: '睡眠记录 ' + lastSleep.date + ' · 规则触发（非医疗建议）',
          buildDraft: function () {
            return {
              title: '生成轻量恢复训练草稿', source: '小智建议 · 睡眠记录（' + lastSleep.date + '）',
              why: '最近一晚（' + lastSleep.date + '）睡眠 ' + fmt1(lastSleep.hours) + ' 小时，低于 6 小时记录值。建议把原训练调整为轻量恢复（约 15 分钟），并可自行修改时间。依据本机睡眠记录，仅供参考，非医疗建议。',
              target: 'schedule', targetLabel: '日程',
              fields: [
                { name: 'title', label: '日程标题', value: '轻量恢复训练（睡眠偏短调整）' },
                { name: 'date', label: '日期', type: 'date', value: today },
                { name: 'start', label: '开始时间', type: 'time', value: '18:00' },
                { name: 'end', label: '结束时间', type: 'time', value: '18:15' },
                { name: 'reminder', label: '提前提醒', type: 'select', value: '1', options: [{ value: '1', label: '开启提醒' }, { value: '0', label: '不提醒' }] }
              ], note: '确认前不会写入日程；写入后可在结果中撤销。'
            };
          }
        });
      }
    } catch (_) {}
    // 4) 目标临近 → 调整待办（今日最小行动）
    try {
      var plans = readLocalJson('wisdom_goal_plans_v1', null);
      if (!Array.isArray(plans) && Array.isArray(state.goalPlans)) plans = state.goalPlans;
      plans = Array.isArray(plans) ? plans.filter(function (p) { return p && p.id; }) : [];
      var tasksState = Array.isArray(state.tasks) ? state.tasks : [];
      var taskById = {}; tasksState.forEach(function (t) { if (t && t.id) taskById[String(t.id)] = t; });
      for (var pi = 0; pi < plans.length; pi++) {
        var plan = plans[pi];
        if (plan.status === 'paused' || !validDateKey(plan.targetDate)) continue;
        var td = new Date(plan.targetDate + 'T00:00:00'), t0 = new Date(today + 'T00:00:00');
        var daysLeft = Math.round((td - t0) / 86400000);
        if (daysLeft < 0 || daysLeft > 7) continue;
        var pending = [];
        (Array.isArray(plan.phases) ? plan.phases : []).forEach(function (ph) {
          (Array.isArray(ph.steps) ? ph.steps : []).forEach(function (st) {
            if (!st) return;
            var tid = st.todoTaskId ? String(st.todoTaskId) : (st.step_id ? ('t_gp_' + plan.id + '_' + st.step_id) : '');
            var linked = tid ? taskById[tid] : null;
            var done = linked ? !!linked.done : !!st.done;
            if (!done) pending.push(st.title || '未命名步骤');
          });
        });
        if (!pending.length) continue;
        var firstStep = pending[0];
        var evG = ['目标「' + (plan.title || '目标计划') + '」目标日期 ' + plan.targetDate + '（' + (daysLeft >= 0 ? '剩余 ' + daysLeft + ' 天' : '已到期') + '）', '未完成步骤 ' + pending.length + ' 个，如「' + firstStep + '」'];
        list.push({
          id: 'goal-approaching-' + plan.id, level: '建议', title: '目标「' + String(plan.title || '目标计划').slice(0, 16) + '」临近，可补充今日待办',
          summary: '距目标日期 ' + Math.max(0, daysLeft) + ' 天，仍有 ' + pending.length + ' 个步骤未完成；可生成今日最小行动待办草稿。',
          why: '依据：目标「' + (plan.title || '') + '」目标日期 ' + plan.targetDate + '，剩余 ' + pending.length + ' 个未完成步骤。建议把第一步「' + firstStep + '」放进今天待办，只为草稿，确认后才写入，不会自动修改目标计划。',
          evidence: evG, source: '小智建议 · 目标计划（本机）', sourceTime: '依据实时步骤完成状态 · 规则触发',
          buildDraft: function () {
            return {
              title: '生成目标推进待办草稿', source: '小智建议 · 目标计划「' + String(plan.title || '').slice(0, 20) + '」',
              why: '目标日期 ' + plan.targetDate + '（' + (daysLeft >= 0 ? '剩余 ' + daysLeft + ' 天' : '已到期') + '），还有 ' + pending.length + ' 个未完成步骤。今天先推进「' + firstStep + '」。依据本机目标步骤状态，仅供参考。',
              target: 'todo', targetLabel: '待办',
              fields: [
                { name: 'title', label: '待办标题', value: '推进目标：' + String(firstStep).slice(0, 40) },
                { name: 'dueDate', label: '日期', type: 'date', value: today },
                { name: 'dueTime', label: '时间', type: 'time', value: '20:00' },
                { name: 'category', label: '分类', type: 'select', value: 'work', options: [{ value: 'work', label: '工作/学习' }, { value: 'life', label: '生活' }] },
                { name: 'priority', label: '优先级', type: 'select', value: daysLeft <= 2 ? '1' : '2', options: [{ value: '1', label: '高' }, { value: '2', label: '普通' }, { value: '3', label: '低' }] }
              ], note: '确认前不会写入待办；写入后可撤销。'
            };
          }
        });
        break;
      }
    } catch (_) {}
    // 5) 任务逾期/过多 → 顺延或拆分草稿
    try {
      var tasks = Array.isArray(state.tasks) ? state.tasks.filter(function (t) { return t && t.id; }) : [];
      var pendingT = tasks.filter(function (t) { return !t.done; });
      var overdue = [];
      var groups = {};
      pendingT.forEach(function (t) {
        var d = t.dueAt ? new Date(t.dueAt) : null;
        if (d && !isNaN(d.getTime())) {
          var dk = dateKey(d);
          if (dk < today) overdue.push({ task: t, due: d, dueDate: dk });
          var key = dk + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
          (groups[key] = groups[key] || []).push(t);
        }
      });
      var conflicts = Object.keys(groups).filter(function (k) { return groups[k].length > 1; });
      if (overdue.length >= 2 || conflicts.length) {
        overdue.sort(function (a, b) { return a.dueDate.localeCompare(b.dueDate); });
        var pick = overdue[0] || { task: pendingT.filter(function (t) { return t.dueAt; })[0] || pendingT[0] };
        if (pick && pick.task) {
          var tsk = pick.task;
          var d0 = tsk.dueAt ? new Date(tsk.dueAt) : null;
          var evT = [];
          if (overdue.length) evT.push('当前逾期未完成 ' + overdue.length + ' 项');
          if (conflicts.length) evT.push('截止时间相同的冲突 ' + conflicts.length + ' 组（如 ' + conflicts[0] + '）');
          evT.push('待处理共 ' + pendingT.length + ' 项；示例「' + (tsk.title || '') + '」');
          var prevDue = tsk.dueAt || null, prevPri = tsk.priority || 2, prevCat = tsk.category || 'work', prevTitle = tsk.title || '';
          var dueDatePrev = d0 && !isNaN(d0.getTime()) ? dateKey(d0) : '';
          var dueTimePrev = d0 && !isNaN(d0.getTime()) ? (pad2(d0.getHours()) + ':' + pad2(d0.getMinutes())) : '18:00';
          list.push({
            id: 'tasks-overdue-reschedule-' + tsk.id, level: '提醒', title: '待办逾期/集中，可检查顺延或拆分',
            summary: '发现逾期或时间冲突；可把「' + String(tsk.title || '').slice(0, 18) + '」顺延到明天，或拆分/逐项完成。不会自动改期或删除。',
            why: '依据：' + evT.join('；') + '。建议先确认哪些确实需要今天完成，再把其他待办顺延或拆分；这里只生成可编辑草稿，确认后才修改原待办。',
            evidence: evT, source: '小智建议 · 本机待办数据', sourceTime: '依据当前待办状态 · 规则触发',
            buildDraft: function () {
              return {
                title: '待办顺延草稿（跨模块建议）', source: '小智建议 · 本机待办（逾期/集中）',
                why: '依据：' + evT.join('；') + '。把「' + (tsk.title || '') + '」调整到明天只是草稿，确认后才更新原待办；撤销会恢复原先标题、截止时间与优先级。',
                target: 'custom', targetLabel: '待办改期',
                fields: [
                  { name: 'title', label: '待办标题', value: tsk.title || '' },
                  { name: 'dueDate', label: '新日期', type: 'date', value: offsetDate(1) },
                  { name: 'dueTime', label: '新时间', type: 'time', value: dueTimePrev || '18:00' },
                  { name: 'priority', label: '优先级', type: 'select', value: String(prevPri), options: [{ value: '1', label: '高' }, { value: '2', label: '普通' }, { value: '3', label: '低' }] },
                  { name: 'category', label: '分类', type: 'select', value: prevCat === 'life' ? 'life' : (prevCat === 'other' ? 'other' : 'work'), options: [{ value: 'work', label: '工作' }, { value: 'life', label: '生活' }, { value: 'other', label: '其他' }] }
                ],
                note: '确认前不会修改待办；删除/拆分同样需要你另行确认。',
                onConfirm: function (vals) {
                  var api = window.__wrTasksApi;
                  if (!api || typeof api.update !== 'function') { toast('待办更新接口不可用'); return false; }
                  var title = String(vals.title || '').trim(); if (!title) { toast('请填写待办标题'); return false; }
                  var ddate = validDateKey(vals.dueDate) ? vals.dueDate : offsetDate(1);
                  var time = parseMinutes(vals.dueTime) != null ? vals.dueTime : '18:00';
                  var iso = new Date(ddate + 'T' + time + ':00').toISOString();
                  var ok = api.update(tsk.id, { title: title, dueAt: iso, priority: Number(vals.priority) || 2, category: vals.category === 'life' ? 'life' : (vals.category === 'other' ? 'other' : 'work') });
                  if (!ok) { toast('待办更新失败'); return false; }
                  return true;
                },
                undo: function () {
                  var api = window.__wrTasksApi;
                  if (api && typeof api.update === 'function') api.update(tsk.id, { title: prevTitle, dueAt: prevDue, priority: prevPri, category: prevCat });
                }
              };
            }
          });
        }
      }
    } catch (_) {}
    // 6) 预算超出 → 中性提醒
    try {
      var expenseRecords = readLocalJson('wisdom_expense_records_v1', []);
      var customMods = Array.isArray(state.customModules) ? state.customModules : [];
      var spend = 0, budget = null, budgetLabel = '';
      var monthKey = today.slice(0, 7);
      customMods.forEach(function (cm) {
        if (!cm) return;
        var cfg = cm.insightsConfig || {};
        if (cfg.budget != null && isFinite(Number(cfg.budget)) && Number(cfg.budget) > 0 && (inferCustomType(cm) === 'finance' || /预算/.test(String(cm.name || '')))) {
          var b = Number(cfg.budget);
          if (budget == null || b > budget) { budget = b; budgetLabel = '自定义模块「' + (cm.name || '消费记账') + '」预算'; }
        }
        if (inferCustomType(cm) === 'finance') {
          Object.keys(cm.records || {}).forEach(function (d) {
            if (String(d).slice(0, 7) !== monthKey) return;
            var r = cm.records[d]; if (!r) return;
            var amt = r.amount != null ? Number(r.amount) : (r.cost != null ? Number(r.cost) : (r.value != null ? Number(r.value) : NaN));
            if (isFinite(amt) && amt > 0) spend += amt;
          });
        }
      });
      (Array.isArray(expenseRecords) ? expenseRecords : []).forEach(function (x) {
        if (!x || String(x.date || '').slice(0, 7) !== monthKey) return;
        var cur = String(x.currency || 'CNY').toUpperCase();
        if (cur !== 'CNY' && cur !== 'RMB' && cur !== '¥' && cur !== '￥') return;
        var a = Number(x.amount);
        if (!isFinite(a) || a <= 0) return;
        // 若同时存在自定义财务记录，结构化消费也属于本月记录；简单合计并在依据里注明两项来源
        spend += a;
      });
      var mealBudget = state.meals && state.meals.prefs && state.meals.prefs.mealBudget != null && isFinite(Number(state.meals.prefs.mealBudget)) ? Number(state.meals.prefs.mealBudget) : null;
      if (mealBudget != null && mealBudget > 0) {
        var foodSpend = 0;
        (Array.isArray(expenseRecords) ? expenseRecords : []).forEach(function (x) {
          if (!x || String(x.date || '').slice(0, 7) !== monthKey) return;
          var cur = String(x.currency || 'CNY').toUpperCase();
          if (cur !== 'CNY' && cur !== 'RMB' && cur !== '¥' && cur !== '￥') return;
          var a = Number(x.amount); if (!isFinite(a) || a <= 0) return;
          if (/餐|饭|食|菜|外卖|咖啡|奶茶|早餐|午餐|晚餐/.test(String((x.category || '') + ' ' + (x.title || '')))) foodSpend += a;
        });
        if (foodSpend > mealBudget && (budget == null || mealBudget < budget)) { budget = mealBudget; budgetLabel = '饮食月度预算'; spend = foodSpend; }
      }
      if (budget != null && spend > budget) {
        var over = spend - budget;
        var evB = ['你设置的预算 ' + fmt1(budget) + ' 元（' + budgetLabel + '）', '本月已记录支出 ' + fmt1(spend) + ' 元', '超出约 ' + fmt1(over) + ' 元'];
        list.push({
          id: 'budget-over-neutral', level: '提醒', title: '本月记录支出已超出预算（中性提醒）',
          summary: '你设置的预算已超出；可生成中性提醒草稿，仅用于提醒自己查看记录，不评价消费方式。',
          why: '依据：' + evB.join('；') + '。这只是中性记录提醒，不对你的消费方式作评价；确认前不会写入提醒。',
          evidence: evB, source: '小智建议 · 预算设置 + 本机消费记录', sourceTime: '统计月份 ' + monthKey + ' · 规则触发',
          buildDraft: function () {
            return {
              title: '生成预算中性提醒草稿', source: '小智建议 · 本机预算与消费记录',
              why: '本月已记录支出 ' + fmt1(spend) + ' 元，对比你设置的 ' + fmt1(budget) + ' 元预算，超出约 ' + fmt1(over) + ' 元。仅作中性提醒，可自行决定是否查看明细或调整后续安排；不评价消费方式。',
              target: 'reminder', targetLabel: '提醒',
              fields: [
                { name: 'title', label: '提醒标题', value: '查看本月预算记录（中性提醒）' },
                { name: 'time', label: '提醒时间', type: 'time', value: '20:00' },
                { name: 'repeat', label: '重复', type: 'select', value: 'daily', options: [{ value: 'daily', label: '每天' }, { value: 'weekdays', label: '工作日' }, { value: 'weekends', label: '周末' }] }
              ], note: '确认前不会写入提醒；写入后可在结果中撤销。'
            };
          }
        });
      }
    } catch (_) {}
    // 7) 自定义模块进度/记录停滞 → 复盘建议草稿
    try {
      (Array.isArray(state.customModules) ? state.customModules : []).forEach(function (cm) {
        if (!cm || !cm.id) return;
        var type = inferCustomType(cm);
        if (['goal', 'study', 'habit', 'plan', 'list'].indexOf(type) < 0) return;
        var created = String(cm.createdAt || '').slice(0, 10);
        if (!validDateKey(created)) return;
        var daysSince = Math.round((new Date(today + 'T00:00:00') - new Date(created + 'T00:00:00')) / 86400000);
        if (daysSince < 5) return;
        var last = latestRecordDate(cm);
        var lastDays = last ? Math.round((new Date(today + 'T00:00:00') - new Date(last + 'T00:00:00')) / 86400000) : daysSince;
        var inactive = last ? lastDays >= 3 : daysSince >= 5;
        var targetDate = (cm.insightsConfig && cm.insightsConfig.targetDate) || cm.targetDate || (cm.plan && cm.plan.targetDate) || '';
        var near = validDateKey(targetDate) && Math.round((new Date(targetDate + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000) <= 5;
        if (!inactive && !near) return;
        var evM = [];
        evM.push('模块「' + (cm.name || '自定义模块') + '」类型：' + type);
        evM.push(last ? ('最近活跃/记录：' + last + '（' + lastDays + ' 天前）') : ('创建于 ' + created + '，尚无活跃/记录'));
        if (validDateKey(targetDate)) evM.push('目标日期：' + targetDate + '（' + (near ? '临近' : '未临近') + '）');
        list.push({
          id: 'custom-review-' + cm.id, level: '建议', title: '自定义模块「' + String(cm.name || '').slice(0, 14) + '」可做一次简短复盘',
          summary: '该模块一段时间没有新记录或目标日期临近；可生成 10 分钟复盘待办草稿，或仅忽略。',
          why: '依据：' + evM.join('；') + '。建议花 10 分钟看看是否需要调整步骤或继续记录；不会自动修改模块进度或目标。',
          evidence: evM, source: '小智建议 · 自定义模块记录（本机）', sourceTime: '规则触发（按创建日期、最近记录与目标日期）',
          buildDraft: function () {
            return {
              title: '生成自定义模块复盘待办草稿', source: '小智建议 · 自定义模块「' + String(cm.name || '').slice(0, 20) + '」',
              why: '依据：' + evM.join('；') + '。花 10 分钟复盘：最近为什么没有记录？下一步最小行动是什么？仅为复盘建议草稿，确认后才写入待办。',
              target: 'todo', targetLabel: '待办',
              fields: [
                { name: 'title', label: '待办标题', value: '花 10 分钟复盘「' + String(cm.name || '自定义模块').slice(0, 18) + '」' },
                { name: 'dueDate', label: '日期', type: 'date', value: today },
                { name: 'dueTime', label: '时间', type: 'time', value: '20:30' },
                { name: 'category', label: '分类', type: 'select', value: 'life', options: [{ value: 'life', label: '生活' }, { value: 'work', label: '工作/学习' }] },
                { name: 'priority', label: '优先级', type: 'select', value: '3', options: [{ value: '1', label: '高' }, { value: '2', label: '普通' }, { value: '3', label: '低' }] }
              ], note: '确认前不会写入待办；写入后可撤销。'
            };
          }
        });
      });
    } catch (_) {}
    return list;
  }

  function cardHtml(s, dismissed) {
    var ev = Array.isArray(s.evidence) ? s.evidence : [];
    return '<article class="sl-card" data-sl-id="' + esc(s.id) + '">' +
      '<div class="sl-card-head"><span class="sl-level">' + esc(s.level || '建议') + '</span><strong>' + esc(s.title) + '</strong></div>' +
      '<p class="sl-summary">' + esc(s.summary) + '</p>' +
      '<p class="sl-why"><b>为什么给这条建议：</b>' + esc(s.why) + '</p>' +
      (ev.length ? '<ul class="sl-evidence">' + ev.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
      '<div class="sl-source"><span>' + esc(s.source) + '</span><span>' + esc(s.sourceTime || '规则触发（非预测模型）') + '</span></div>' +
      '<div class="sl-actions">' +
        '<button type="button" class="glass-btn accent" data-sl-draft="' + esc(s.id) + '">生成草稿</button>' +
        '<button type="button" class="glass-btn" data-sl-close="' + esc(s.id) + '">关闭本条</button>' +
      '</div>' +
    '</article>';
  }

  function renderPanel(host, state) {
    state = state || {};
    var all = computeSuggestions(state);
    var dismissed = dismissedList();
    var active = all.filter(function (s) { return dismissed.indexOf(s.id) < 0; });
    var closed = all.filter(function (s) { return dismissed.indexOf(s.id) >= 0; });
    var html = '<section class="sl-panel" id="wr-smart-links-panel" aria-label="跨模块联动与小智建议">' +
      '<div class="sl-head"><div><div class="sl-eyebrow">小智建议 · 统一草稿确认</div><div class="sl-title">跨模块联动与小智建议</div><div class="sl-sub">只根据本机真实数据按明确规则生成；每条建议标注来源与依据，可关闭/恢复。确认草稿前不会写入任何模块，写入后可撤销。</div></div></div>' +
      '<div class="sl-overview">' +
        '<div class="sl-stat"><span>可确认建议</span><strong>' + active.length + ' 条</strong></div>' +
        '<div class="sl-stat"><span>已关闭（可恢复）</span><strong>' + closed.length + ' 条</strong></div>' +
        '<div class="sl-stat"><span>写入保护</span><strong>先草稿后确认</strong></div>' +
      '</div>' +
      '<div class="sl-note">关闭建议只会从当前列表收起并保存在本机「已关闭」中，不会删除模块或历史记录；可随时恢复。所有草稿确认后才写入待办/日程/提醒或调整待办，且可在结果中撤销。</div>';
    if (!active.length) {
      html += '<div class="sl-empty" role="status"><strong>' + (all.length ? '当前建议都已关闭' : '当前没有需要跨模块联动的建议') + '</strong><p>' + (all.length ? '可在下方恢复已关闭的建议，或关闭后重新打开。' : '只有本机数据满足明确规则（天气变化、睡眠不足、目标临近、待办逾期、预算超出、自定义模块停滞等）时才会生成建议；不会虚构建议。') + '</p></div>';
    } else {
      html += '<div class="sl-list">' + active.map(function (s) { return cardHtml(s, dismissed); }).join('') + '</div>';
    }
    if (closed.length) {
      html += '<div class="sl-closed"><div class="sl-closed-title">已关闭的建议（可恢复）</div><div class="sl-closed-list">' + closed.map(function (s) {
        return '<div class="sl-closed-item"><span>' + esc(s.title) + '</span><button type="button" class="mini-chip-btn" data-sl-restore="' + esc(s.id) + '">恢复</button></div>';
      }).join('') + '</div><button type="button" class="glass-btn" data-sl-restore-all>恢复全部已关闭建议</button></div>';
    }
    html += '<div class="sl-rules"><div class="sl-closed-title">已检查的联动规则（只读）</div><ul>' +
      ['天气：明天下午降水 → 户外运动调整到上午；明天明显降温 → 添衣提醒',
       '睡眠不足（最近记录低于 6 小时）→ 训练改为轻量恢复',
       '目标临近（7 天内）且仍有未完成步骤 → 今日最小行动待办',
       '待办逾期 / 截止时间冲突 → 顺延或拆分草稿',
       '预算超出 → 中性提醒（不评价消费方式）',
       '自定义模块近期无记录或目标临近 → 复盘待办草稿'].map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') +
      '</ul></div></section>';
    host.innerHTML = html;
  }

  function openDraftFor(id, host, state) {
    var all = computeSuggestions(state || {});
    var pick = all.filter(function (s) { return s.id === id; })[0];
    if (!pick) { toast('该建议当前不再适用'); return; }
    if (!INS.openDraft) { toast('草稿组件不可用'); return; }
    var d = pick.buildDraft();
    try { d.fields = (d.fields || []).map(function (f) { return f; }); } catch (_) {}
    INS.openDraft(d);
  }

  function openSmartLinks() {
    try { if (typeof window.__wrOpenModule === 'function') window.__wrOpenModule('smart-links'); } catch (_) {}
  }

  function homeCardHtml(state) {
    try {
      var all = computeSuggestions(state || {});
      var dismissed = dismissedList();
      var active = all.filter(function (s) { return dismissed.indexOf(s.id) < 0; });
      if (!active.length) return '';
      var top = active[0];
      return '<section class="glass-card home-smart-card home-compact-row" data-sl-home-card aria-label="跨模块建议">' +
        '<button type="button" class="home-compact-hit" data-open-modal="smart-links" aria-label="查看跨模块建议草稿：' + esc(top.title) + '">' +
          '<span class="home-compact-icon" aria-hidden="true">✦</span>' +
          '<span class="home-compact-main"><strong>跨模块建议 · ' + active.length + ' 条</strong><span>' + esc(top.title) + '</span></span>' +
          '<span class="home-compact-arrow" aria-hidden="true">›</span>' +
        '</button>' +
      '</section>';
    } catch (_) { return ''; }
  }

  function defaultState(explicit) {
    if (explicit && typeof explicit === 'object') return explicit;
    try { if (window.__wrLastAppState && typeof window.__wrLastAppState === 'object') return window.__wrLastAppState; } catch (_) {}
    try { if (window.WisdomData && typeof window.WisdomData.loadState === 'function') return window.WisdomData.loadState() || {}; } catch (_) {}
    return readLocalJson('wisdom_platform_web_v1', {});
  }
  window.__wrSmartLinkSuggestions = function (state) {
    try { return computeSuggestions(defaultState(state)).map(function (s) { return { id: s.id, level: s.level, title: s.title, summary: s.summary, why: s.why, evidence: s.evidence, source: s.source, sourceTime: s.sourceTime }; }); } catch (_) { return []; }
  };
  window.__wrSmartLinks = {
    suggestions: function (state) {
      try { return computeSuggestions(defaultState(state)); } catch (_) { return []; }
    },
    open: openSmartLinks,
    homeCardHtml: homeCardHtml,
    dismissed: dismissedList,
    restoreAll: function () { saveDismissed([]); },
    resetDismissed: function () { saveDismissed([]); }
  };
  window.__wrSmartLinksMount = function (body, state) {
    try {
      if (!body) return;
      var host = body.querySelector('[data-sl-host]');
      if (!host) {
        host = document.createElement('div');
        host.className = 'sl-host';
        host.setAttribute('data-sl-host', '1');
        body.insertBefore(host, body.firstChild);
      }
      host.__wrAppState = state;
      renderPanel(host, state);
    } catch (e) { try { console.error('smart links mount error', e); } catch (_) {} }
  };
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var host = t.closest('[data-sl-host]');
    if (!host) return;
    var state = host.__wrAppState || {};
    var draftBtn = t.closest('[data-sl-draft]');
    if (draftBtn) {
      e.preventDefault();
      openDraftFor(draftBtn.getAttribute('data-sl-draft'), host, state);
      return;
    }
    var closeBtn = t.closest('[data-sl-close]');
    if (closeBtn) {
      e.preventDefault();
      dismissId(closeBtn.getAttribute('data-sl-close'));
      renderPanel(host, state);
      return;
    }
    var restoreBtn = t.closest('[data-sl-restore]');
    if (restoreBtn) {
      e.preventDefault();
      restoreId(restoreBtn.getAttribute('data-sl-restore'));
      renderPanel(host, state);
      return;
    }
    if (t.closest('[data-sl-restore-all]')) {
      e.preventDefault();
      saveDismissed([]);
      renderPanel(host, state);
    }
  });
})();
