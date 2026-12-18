/* ==========================================================================
   阶段3：睡眠 / 运动健身 / 待办 / 学习目标 可视化与智能建议
   - 统一面板：概览（当前状态、今日关键数字、对比、最该关注）→ 主图表 → 数据解读 → 主操作 → 详情
   - 图表复用 insights-core：日/周/月/季度切换、点击数据点、空/数据不足状态
   - 仅使用本机真实记录；缺失数据诚实说明，不补造趋势
   - 建议/改期/计划通过统一草稿确认后才写入，可撤销
   ========================================================================== */
(function () {
  'use strict';
  var INS = window.__wrInsights || {};
  var COLORS = ['#0e7490', '#6b57d6', '#e0653a', '#2f9e72', '#c77bc4', '#d97706', '#2563eb', '#db2777'];
  var RANGE_LABELS = { day: '日', week: '周', month: '月', quarter: '季度' };
  var RANGE_UNIT = { day: '按日（近 7 天）', week: '按周（近 8 周）', month: '按月（近 6 个月）', quarter: '按季度（近 4 个季度）' };
  var panelStates = {};
  var uiMode = 'concise';
  try { uiMode = localStorage.getItem('wisdom_insight_mode_v1') === 'detailed' ? 'detailed' : 'concise'; } catch (_) {}
  var goalMode = 'standard';
  try { if (['conservative', 'standard', 'sprint'].indexOf(localStorage.getItem('wisdom_goal_mode_v1')) >= 0) goalMode = localStorage.getItem('wisdom_goal_mode_v1'); } catch (_) {}
  var goalPlanPick = '';
  var lastOwner = '';
  function checkOwner() {
    var o = '__local__';
    try { o = localStorage.getItem('wisdom_auth_email_v1') || '__local__'; } catch (_) {}
    if (lastOwner && o !== lastOwner) { panelStates = {}; goalPlanPick = ''; }
    lastOwner = o;
  }

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function addDays(d, n) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
  function todayKey() { return dateKey(new Date()); }
  function parseDateKey(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); if (!m) return null; return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])); }
  function validDateKey(s) { var d = parseDateKey(s); return d && dateKey(d) === s; }
  function fmt1(v) { if (v == null || v === '' || isNaN(Number(v))) return '—'; var n = Number(v); return Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : n.toFixed(1); }
  function fmtDate(s) { s = String(s || ''); return s.length >= 10 ? s.slice(5, 10).replace('-', '/') : s; }
  function fmtTime(iso) { if (!iso) return ''; var d = new Date(iso); if (isNaN(d.getTime())) return String(iso).slice(0, 5); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function localDateOf(iso) { if (!iso) return ''; var d = new Date(iso); return isNaN(d.getTime()) ? '' : dateKey(d); }
  function parseMinutes(t) {
    if (t == null) return null;
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(t).trim());
    if (!m) return null;
    var h = Number(m[1]), mi = Number(m[2]);
    return h >= 0 && h < 24 && mi >= 0 && mi < 60 ? h * 60 + mi : null;
  }
  function fmtMinsClock(total) {
    var v = ((Math.round(total) % 1440) + 1440) % 1440;
    return pad2(Math.floor(v / 60)) + ':' + pad2(v % 60);
  }
  function startOfWeek(d) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); var wd = (x.getDay() + 6) % 7; x.setDate(x.getDate() - wd); return x; }
  function startOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
  function startOfQuarter(d) { return new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1); }
  function addMonths(d, n) { return new Date(d.getFullYear(), d.getMonth() + n, 1); }
  function readLocalJson(key, fallback) { try { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (_) { return fallback; } }
  function readFocusRecords() { var a = readLocalJson('wisdom_focus_records_v1', []); return Array.isArray(a) ? a.filter(function (r) { return r && r.date; }) : []; }
  function readGoalPlans(appState) {
    var arr = readLocalJson('wisdom_goal_plans_v1', null);
    if (!Array.isArray(arr) && appState && Array.isArray(appState.goalPlans)) arr = appState.goalPlans;
    return Array.isArray(arr) ? arr.filter(function (p) { return p && typeof p === 'object' && p.id; }) : [];
  }

  function getPanelState(mod) {
    if (!panelStates[mod]) {
      panelStates[mod] = {
        range: 'day', offset: 0, detailOpen: false, filter: '全部', search: '', amountRange: '全部', mealFilter: '全部', showAll: false,
        recordDate: todayKey(), pointDetail: '', selectedTaskId: '', dragTaskId: '',
        planMinutes: null, planDate: todayKey(), planStart: '18:00', planAlt: 0, planSkipped: false,
        selectedGoalId: ''
      };
    }
    return panelStates[mod];
  }

  /* ---------------- 通用趋势聚合 ---------------- */
  function buildTrend(range, offset, map, opts) {
    opts = opts || {};
    var agg = opts.agg || 'avg';
    var now = new Date();
    var buckets = [];
    var periodLabel = '';
    var i, k, d;
    function addBucket(label, key, startKey, endKey) {
      buckets.push({ label: label, keys: [], values: [], startKey: startKey, endKey: endKey });
    }
    if (range === 'week') {
      var monday0 = startOfWeek(now);
      var wStart = addDays(monday0, -49 + offset * 56);
      for (i = 0; i < 8; i++) {
        var bs = addDays(wStart, i * 7), be = addDays(bs, 6);
        addBucket(dateKey(bs).slice(5).replace('-', '/'), 'w' + i, dateKey(bs), dateKey(be));
      }
      var wEndAll = addDays(wStart, 55);
      periodLabel = fmtDate(dateKey(wStart)) + '–' + fmtDate(dateKey(wEndAll));
    } else if (range === 'month') {
      var m0 = startOfMonth(now);
      var mStart = addMonths(m0, -5 + offset * 6);
      for (i = 0; i < 6; i++) {
        var ms = addMonths(mStart, i), me = addDays(addMonths(mStart, i + 1), -1);
        addBucket((ms.getMonth() + 1) + '月', 'm' + i, dateKey(ms), dateKey(me));
      }
      periodLabel = dateKey(mStart).slice(0, 7) + ' 至 ' + dateKey(addDays(addMonths(mStart, 6), -1)).slice(0, 7);
    } else if (range === 'quarter') {
      var q0 = startOfQuarter(now);
      var qStart = addMonths(q0, -9 + offset * 12);
      for (i = 0; i < 4; i++) {
        var qs = addMonths(qStart, i * 3), qe = addDays(addMonths(qStart, (i + 1) * 3), -1);
        var qn = Math.floor(qs.getMonth() / 3) + 1;
        addBucket((String(qs.getFullYear()).slice(2)) + ' Q' + qn, 'q' + i, dateKey(qs), dateKey(qe));
      }
      periodLabel = dateKey(qStart).slice(0, 7) + ' 至 ' + dateKey(addDays(addMonths(qStart, 12), -1)).slice(0, 7);
    } else {
      range = 'day';
      var end = addDays(now, offset * 7);
      var start = addDays(end, -6);
      for (i = 0; i < 7; i++) {
        d = addDays(start, i); k = dateKey(d);
        addBucket(fmtDate(k), k, k, k);
      }
      periodLabel = fmtDate(dateKey(start)) + '–' + fmtDate(dateKey(end));
    }
    var mapKeys = Object.keys(map || {}).filter(function (key) { return map[key] != null; }).sort();
    mapKeys.forEach(function (key) {
      for (var bi = 0; bi < buckets.length; bi++) {
        var b = buckets[bi];
        if (key >= b.startKey && key <= b.endKey) {
          var mval = map[key];
          var val = (mval && typeof mval === 'object') ? Number(mval.v) : Number(mval);
          if (!isFinite(val)) return;
          b.values.push(val);
          b.keys.push(key);
          break;
        }
      }
    });
    var labels = [], values = [];
    buckets.forEach(function (b) {
      if (!b.values.length) return;
      var v;
      if (agg === 'sum') v = b.values.reduce(function (a, x) { return a + x; }, 0);
      else if (agg === 'max') v = Math.max.apply(null, b.values);
      else if (agg === 'last') v = b.values[b.values.length - 1];
      else v = b.values.reduce(function (a, x) { return a + x; }, 0) / b.values.length;
      b.value = Math.round(v * 10) / 10;
      labels.push(b.label);
      values.push(b.value);
    });
    return { labels: labels, values: values, buckets: buckets.filter(function (b) { return b.values.length; }), periodLabel: periodLabel, range: range, offset: offset || 0 };
  }

  function rangeBarHtml(mod, st, periodLabel, canNext) {
    return '<div class="wr-mi-trend-head">' +
      '<div class="wr-range-tabs" role="tablist" aria-label="统计时间范围">' +
        ['day', 'week', 'month', 'quarter'].map(function (r) {
          return '<button type="button" role="tab" class="wr-range-tab' + (st.range === r ? ' active' : '') + '" data-mi-range="' + r + '" aria-selected="' + (st.range === r ? 'true' : 'false') + '">' + RANGE_LABELS[r] + '</button>';
        }).join('') +
      '</div>' +
      '<div class="wr-date-nav">' +
        '<button type="button" class="wr-date-btn" data-mi-prev aria-label="上一周期">‹</button>' +
        '<span class="wr-date-label" data-mi-period>' + esc(periodLabel) + '</span>' +
        '<button type="button" class="wr-date-btn" data-mi-next aria-label="下一周期"' + (canNext ? '' : ' disabled') + '>›</button>' +
      '</div>' +
    '</div>';
  }

  function statHtml(label, value, sub, extra) {
    return '<div class="wr-mi-stat ' + (extra || '') + '"><span class="wr-mi-stat-label">' + esc(label) + '</span><strong class="wr-mi-stat-value">' + value + '</strong>' + (sub ? '<small class="wr-mi-stat-sub">' + esc(sub) + '</small>' : '') + '</div>';
  }
  function modeToggleHtml() {
    return '<div class="wr-mi-mode" role="group" aria-label="显示模式">' +
      '<button type="button" class="' + (uiMode === 'concise' ? 'active' : '') + '" data-mi-mode="concise" aria-pressed="' + (uiMode === 'concise') + '">简洁</button>' +
      '<button type="button" class="' + (uiMode === 'detailed' ? 'active' : '') + '" data-mi-mode="detailed" aria-pressed="' + (uiMode === 'detailed') + '">详细</button>' +
    '</div>';
  }
  function deltaText(cur, prev, unit, label, digits) {
    if (cur == null) return label + '暂无可比数据';
    if (prev == null) return label + '无记录，暂无法对比';
    var diff = Number(cur) - Number(prev);
    if (Math.abs(diff) < 0.05) return '与' + label + '持平';
    return '较' + label + ' ' + (diff > 0 ? '+' : '') + fmt1(diff) + (unit || '');
  }
  function shellHtml(mod, title, subtitle, overviewHtml, mainTitle, explainHtml, actionsHtml, detailsHtml, open) {
    return '<section class="wr-mi-panel" data-wr-mi="' + esc(mod) + '" id="wr-mi-' + esc(mod) + '" aria-label="' + esc(title) + '">' +
      '<div class="wr-mi-head"><div class="wr-mi-head-text"><div class="wr-mi-eyebrow">智能概览</div><div class="wr-mi-title">' + esc(title) + '</div><div class="wr-mi-sub">' + esc(subtitle) + '</div></div>' + modeToggleHtml() + '</div>' +
      '<div class="wr-mi-overview">' + overviewHtml + '</div>' +
      '<div class="wr-mi-actions">' + actionsHtml + '</div>' +
      '<div class="wr-mi-chart-block">' +
        '<div data-mi-trend-bar>' + (mainTitle || '') + '</div>' +
        '<div data-mi-chart="main"></div>' +
        '<p class="wr-mi-chart-caption" data-mi-caption></p>' +
        '<div class="wr-mi-point-detail" data-mi-point-detail role="status" aria-live="polite">点击图表数据点可查看对应日期与记录。</div>' +
      '</div>' +
      explainHtml +
      (detailsHtml ? '<div class="wr-mi-details" data-mi-details' + (open ? '' : ' hidden') + '>' + detailsHtml + '</div>' : '') +
    '</section>';
  }
  function chartEmptyHtml(mod, msg) {
    return '<div class="wr-chart-empty" role="status">' + esc(msg) + '</div>';
  }
  function recordDateNavHtml(st) {
    return '<div class="wr-mi-record-nav"><button type="button" class="mini-chip-btn" data-mi-record-prev aria-label="前一天">‹ 前一天</button>' +
      '<span class="wr-mi-record-date" data-mi-record-date>' + esc(st.recordDate) + '</span>' +
      '<button type="button" class="mini-chip-btn" data-mi-record-next aria-label="后一天">后一天 ›</button></div>';
  }

  /* ======================================================================
     睡眠
     ====================================================================== */
  function sleepModel(state) {
    var sl = (state && state.sleep) || {};
    var logs = sl.logs || {};
    var target = Number(sl.targetHours) || 8;
    var recs = [];
    var map = {};
    Object.keys(logs).forEach(function (dk) {
      if (!validDateKey(dk)) return;
      var l = logs[dk];
      if (!l) return;
      var h = l.hours;
      if (h == null || h === '' || !isFinite(Number(h)) || Number(h) <= 0) return;
      var rec = {
        date: dk, hours: Number(h), bedTime: l.bedTime || '', wakeTime: l.wakeTime || '',
        napMinutes: Number(l.napMinutes) || 0,
        deep: l.deepMinutes != null ? Number(l.deepMinutes) : (l.deep != null ? Number(l.deep) : null),
        light: l.lightMinutes != null ? Number(l.lightMinutes) : (l.light != null ? Number(l.light) : null),
        awake: l.awakeMinutes != null ? Number(l.awakeMinutes) : (l.awake != null ? Number(l.awake) : null),
        source: l.source === 'screen' ? '屏幕自动监测' : (l.source === 'demand' ? '小智需求记录' : (l.source || '本机记录'))
      };
      recs.push(rec);
      map[dk] = { v: rec.hours };
    });
    recs.sort(function (a, b) { return a.date.localeCompare(b.date); });
    return { target: target, recs: recs, map: map, sleep: sl, today: todayKey() };
  }
  function sleepRecordsBetween(m, start, end) {
    return m.recs.filter(function (r) { return r.date >= start && r.date <= end; });
  }
  function sleepAvg(list) {
    if (!list.length) return null;
    return list.reduce(function (a, r) { return a + r.hours; }, 0) / list.length;
  }
  function sleepStats(list, target) {
    if (!list.length) return { n: 0, avg: null, met: 0, rate: null };
    var met = list.filter(function (r) { return r.hours >= target; }).length;
    return { n: list.length, avg: sleepAvg(list), met: met, rate: Math.round(met / list.length * 100) };
  }
  function sleepRegularity(list) {
    function std(field) {
      var mins = [];
      list.forEach(function (r) {
        var t = parseMinutes(r[field]); if (t == null) return;
        if (field === 'bedTime' && t < 12 * 60) t += 24 * 60;
        mins.push(t);
      });
      if (mins.length < 2) return { n: mins.length, sd: null };
      var avg = mins.reduce(function (a, b) { return a + b; }, 0) / mins.length;
      var v = mins.reduce(function (a, b) { return a + Math.pow(b - avg, 2); }, 0) / mins.length;
      return { n: mins.length, sd: Math.round(Math.sqrt(v)) };
    }
    return { bed: std('bedTime'), wake: std('wakeTime') };
  }
  function sleepAnomalies(m) {
    var start = dateKey(addDays(new Date(), -29));
    var out = [];
    m.recs.forEach(function (r) {
      if (r.date < start) return;
      if (r.hours < m.target - 1) out.push({ date: r.date, text: '睡眠 ' + fmt1(r.hours) + ' 小时，低于目标 ' + fmt1(m.target) + ' 小时约 ' + fmt1(m.target - r.hours) + ' 小时' });
      else if (r.hours > m.target + 2) out.push({ date: r.date, text: '睡眠 ' + fmt1(r.hours) + ' 小时，比目标高约 ' + fmt1(r.hours - m.target) + ' 小时' });
    });
    return out.slice(-6).reverse();
  }
  function buildSleep(state) {
    var m = sleepModel(state);
    var st = getPanelState('sleep');
    var today = m.today, yKey = dateKey(addDays(new Date(), -1));
    var todayRec = m.recs.filter(function (r) { return r.date === today; })[0] || null;
    var latest = m.recs.filter(function (r) { return r.date <= today; }).slice(-1)[0] || null;
    var yRec = m.recs.filter(function (r) { return r.date === yKey; })[0] || null;
    var last7Start = dateKey(addDays(new Date(), -6));
    var prev7Start = dateKey(addDays(new Date(), -13));
    var prev7End = dateKey(addDays(new Date(), -7));
    var last7 = sleepRecordsBetween(m, last7Start, today);
    var prev7 = sleepRecordsBetween(m, prev7Start, prev7End);
    var last30Start = dateKey(addDays(new Date(), -29));
    var last30 = sleepRecordsBetween(m, last30Start, today);
    var s7 = sleepStats(last7, m.target), s30 = sleepStats(last30, m.target);
    var avg7 = s7.avg, avgPrev7 = sleepAvg(prev7);
    var reg = sleepRegularity(m.recs.slice(-14));
    var anomalies = sleepAnomalies(m);
    var latestDate = latest ? latest.date : '';
    var subtitle = '来源：本机睡眠记录 · 最近记录 ' + (latestDate || '暂无');
    // 概览
    var latestHours = latest ? latest.hours : null;
    var focusText;
    if (!latest) focusText = '还没有睡眠记录，先记录昨晚睡眠，之后才能计算趋势、目标完成和对比。';
    else if (latest.hours < m.target - 0.5) focusText = '最近一晚（' + latest.date + '）睡眠 ' + fmt1(latest.hours) + ' 小时，低于目标 ' + fmt1(m.target) + ' 小时约 ' + fmt1(m.target - latest.hours) + ' 小时；今晚优先保证入睡时间。';
    else focusText = '最近一晚（' + latest.date + '）睡眠 ' + fmt1(latest.hours) + ' 小时，达到目标 ' + fmt1(m.target) + ' 小时；继续保持相对稳定的作息。';
    var deltaY = todayRec ? deltaText(todayRec.hours, yRec ? yRec.hours : null, ' 小时', '昨日') : '今天暂无睡眠记录，暂无法对比昨日';
    var deltaW = (avg7 != null && avgPrev7 != null) ? deltaText(avg7, avgPrev7, ' 小时', '上周均值') : '上周记录不足，暂无法对比';
    var overview =
      statHtml('最近一晚', latest ? fmt1(latest.hours) + ' 小时' : '—', latest ? latest.date + ' · 目标 ' + fmt1(m.target) + ' 小时' : '暂无记录') +
      statHtml('目标完成（最近一晚）', latest ? Math.min(100, Math.round(latest.hours / m.target * 100)) + '%' : '—', latest ? fmt1(latest.hours) + ' / ' + fmt1(m.target) + ' 小时' : '暂无记录') +
      statHtml('较昨日', todayRec ? fmt1(todayRec.hours) + ' 小时' : '—', deltaY) +
      statHtml('近 7 天均值', avg7 != null ? fmt1(avg7) + ' 小时' : '—', deltaW) +
      '<div class="wr-mi-focus"><span class="wr-mi-focus-label">最该关注</span><span>' + esc(focusText) + '</span></div>';
    // 主图表
    var trend = buildTrend(st.range, st.offset, m.map, { agg: 'avg' });
    var mainConfig = {
      type: 'line', title: '睡眠时长趋势（小时）', seriesLabel: '平均睡眠时长', labels: trend.labels, values: trend.values,
      unit: ' 小时', color: '#7e6fa8', minPoints: 2,
      emptyText: '最近还没有睡眠记录，无法绘制睡眠时长趋势；先记录一晚睡眠再来查看。',
      onPointClick: function (i, p) {
        var b = trend.buckets[i];
        if (!b) return;
        var lines = b.keys.map(function (k) { var r = m.recs.filter(function (x) { return x.date === k; })[0]; return r ? (k + '：' + fmt1(r.hours) + ' 小时' + (r.bedTime ? ' · ' + r.bedTime + '–' + (r.wakeTime || '?') : '') + ' · ' + r.source) : k; });
        setPointDetail(rootOfMod('sleep'), lines.join('；') + (b.keys.length > 1 ? '（该周期平均 ' + fmt1(b.value) + ' 小时）' : ''));
      }
    };
    st._trend = trend;
    // 解读
    var explain = [];
    if (!m.recs.length) {
      explain.push('目前没有睡眠记录，所有趋势与建议均保持为空，不展示模拟数据。');
    } else {
      explain.push('目标完成：近 7 天达标 ' + s7.met + '/' + s7.n + ' 晚' + (s7.rate != null ? '（' + s7.rate + '%）' : '') + '；近 30 天达标 ' + s30.met + '/' + s30.n + ' 晚' + (s30.rate != null ? '（' + s30.rate + '%）' : '') + '。');
      if (avg7 != null && avgPrev7 != null) explain.push('趋势变化：近 7 天平均 ' + fmt1(avg7) + ' 小时，较之前 7 天 ' + fmt1(avgPrev7) + ' 小时' + (avg7 - avgPrev7 > 0.3 ? '有所增加' : (avgPrev7 - avg7 > 0.3 ? '有所减少' : '基本持平')) + '（仅依据本机记录）。');
      explain.push('规律性：' + (reg.bed.n >= 2 && reg.bed.sd != null ? ('近 14 天入睡时间波动约 ±' + reg.bed.sd + ' 分钟' + (reg.wake.sd != null ? '，起床时间波动约 ±' + reg.wake.sd + ' 分钟' : '') + '（' + reg.bed.n + ' 晚有作息记录）') : '作息时间记录不足 2 晚，暂无法评估规律性') + '。');
      if (anomalies.length) explain.push('需要留意的日期：' + anomalies.map(function (a) { return a.date + ' ' + a.text; }).join('；') + '。以上仅按记录与目标差值识别，不是医学判断。');
      else explain.push('异常日期：近 30 天已记录日期中未发现明显偏离目标（超过 1 小时）的记录。');
    }
    // 关联分析
    var corr = [];
    var moods = (state && state.moods) || {};
    var moodDays = m.recs.filter(function (r) { return r.date >= last30Start && moods[r.date]; });
    if (moodDays.length >= 2) {
      var metMood = moodDays.filter(function (r) { return r.hours >= m.target; }).length;
      corr.push('与心情记录：近 30 天同时有睡眠和心情记录的 ' + moodDays.length + ' 天中，睡眠达标 ' + metMood + ' 天、未达标 ' + (moodDays.length - metMood) + ' 天。可能相关，仅供参考，不代表因果。');
    } else corr.push('与心情记录：近 30 天同时具备睡眠与心情记录的天数不足 2 天，暂无法观察关联。');
    var focusRecs = readFocusRecords();
    var focusByDate = {};
    focusRecs.forEach(function (r) { var d = String(r.date || '').slice(0, 10); if (!validDateKey(d)) return; focusByDate[d] = (focusByDate[d] || 0) + (Number(r.actualMinutes) || 0); });
    var bothFocus = m.recs.filter(function (r) { return r.date >= last30Start && focusByDate[r.date] > 0; });
    if (bothFocus.length >= 2) {
      var metF = bothFocus.filter(function (r) { return r.hours >= m.target; }), lowF = bothFocus.filter(function (r) { return r.hours < m.target; });
      var avgFocusOn = metF.length ? Math.round(metF.reduce(function (a, r) { return a + focusByDate[r.date]; }, 0) / metF.length) : null;
      var avgFocusLow = lowF.length ? Math.round(lowF.reduce(function (a, r) { return a + focusByDate[r.date]; }, 0) / lowF.length) : null;
      corr.push('与专注记录：近 30 天同时有睡眠与专注记录的 ' + bothFocus.length + ' 天中，睡眠达标日平均专注 ' + (avgFocusOn != null ? avgFocusOn : '—') + ' 分钟，未达标日平均 ' + (avgFocusLow != null ? avgFocusLow : '—') + ' 分钟。可能相关，仅供参考。');
    } else corr.push('与专注记录：近 30 天同时具备睡眠与专注记录的天数不足 2 天，暂无法观察关联。');
    var exDates = {};
    Object.keys((state.sports && state.sports.logs) || {}).forEach(function (d) { if ((state.sports.logs[d] && (state.sports.logs[d].activity || state.sports.logs[d].minutes))) exDates[d] = true; });
    Object.keys((state.fitness && state.fitness.logs) || {}).forEach(function (d) { var l = state.fitness.logs[d]; if (l && (l.done || Number(l.minutes) > 0)) exDates[d] = true; });
    var exSleep = m.recs.filter(function (r) { return r.date >= last30Start && r.date <= today; });
    var withEx = exSleep.filter(function (r) { return exDates[r.date]; }), withoutEx = exSleep.filter(function (r) { return !exDates[r.date]; });
    if (withEx.length >= 2 || withoutEx.length >= 2) {
      var aEx = sleepAvg(withEx), aNo = sleepAvg(withoutEx);
      corr.push('与运动记录：近 30 天有运动记录的日子平均睡眠 ' + (aEx != null ? fmt1(aEx) + ' 小时（' + withEx.length + ' 天）' : '暂无同时记录') + '，无运动记录日平均 ' + (aNo != null ? fmt1(aNo) + ' 小时（' + withoutEx.length + ' 天）' : '暂无记录') + '。可能相关，仅供参考，不代表因果。');
    } else corr.push('与运动记录：近 30 天同时具备睡眠与运动记录的天数不足 2 天，暂无法观察关联。');
    // 建议
    var advices = [];
    var bedPlan = parseMinutes((m.sleep && m.sleep.bedTime) || '') || (23 * 60 + 15);
    if (latest && latest.hours < m.target - 0.5) {
      advices.push('今晚可尝试把上床时间提前 15–30 分钟（当前计划上床 ' + fmtClock(bedPlan) + '），并减少睡前强刺激；这是基于你最近睡眠低于目标的生活建议，非医疗意见。');
    } else if (reg.bed.n >= 2 && reg.bed.sd != null && reg.bed.sd > 45) {
      advices.push('近 14 天入睡时间波动约 ±' + reg.bed.sd + ' 分钟，可尝试固定一个上床时间，帮助建立稳定节律（仅依据本机作息记录）。');
    } else if (latest) {
      advices.push('最近作息相对接近目标；今晚可继续保持现有上床时间 ' + fmtClock(bedPlan) + '，避免过度补觉打乱节奏。');
    }
    if (latest && latest.hours < 6) advices.push('恢复建议：较短的睡眠后，今天可把高强度任务/训练适当放缓，并优先保证今晚睡眠（生活建议，非医疗意见）。');
    if (!latest) advices.push('记录昨晚睡眠与作息后，这里会给出基于数据的恢复与睡前建议。');

    // 详情
    var stagesRec = latest;
    var hasStages = false;
    for (var si = m.recs.length - 1; si >= 0; si--) {
      var rr = m.recs[si];
      if (rr.deep != null && rr.light != null && rr.awake != null) { stagesRec = rr; hasStages = true; break; }
    }
    var detailListHtml = function () {
      var rec = m.recs.filter(function (r) { return r.date === st.recordDate; })[0];
      var html = recordDateNavHtml(st);
      html += rec
        ? '<div class="wr-mi-record-item"><strong>' + esc(rec.date) + ' · ' + fmt1(rec.hours) + ' 小时</strong><span>' + esc(rec.bedTime || '未记录上床时间') + ' – ' + esc(rec.wakeTime || '未记录起床时间') + (rec.napMinutes ? ' · 午睡 ' + rec.napMinutes + ' 分钟' : '') + ' · ' + esc(rec.source) + ' · 目标 ' + fmt1(m.target) + ' 小时' + (rec.hours >= m.target ? '（达标）' : '（未达标）') + '</span></div>'
        : '<div class="wr-mi-empty">' + esc(st.recordDate) + ' 没有睡眠记录。</div>';
      var recent = m.recs.slice().reverse().slice(0, 6);
      if (recent.length) {
        html += '<div class="wr-mi-sub-title">最近记录（点击日期查看）</div><div class="wr-mi-chip-row">' + recent.map(function (r) {
          return '<button type="button" class="mini-chip-btn' + (st.recordDate === r.date ? ' active' : '') + '" data-mi-pick-date="' + esc(r.date) + '">' + esc(fmtDate(r.date)) + ' · ' + fmt1(r.hours) + 'h</button>';
        }).join('') + '</div>';
      }
      return html;
    };
    var details =
      '<div class="wr-mi-grid-2">' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">7 天 vs 30 天对比</div><div class="wr-mi-kv"><span>近 7 天</span><strong>' + (s7.n ? ('均 ' + fmt1(s7.avg) + 'h · 达标 ' + s7.met + '/' + s7.n + '（' + s7.rate + '%）') : '暂无记录') + '</strong></div><div class="wr-mi-kv"><span>近 30 天</span><strong>' + (s30.n ? ('均 ' + fmt1(s30.avg) + 'h · 达标 ' + s30.met + '/' + s30.n + '（' + s30.rate + '%）') : '暂无记录') + '</strong></div><div class="wr-mi-kv"><span>规律性</span><strong>' + (reg.bed.n >= 2 && reg.bed.sd != null ? ('入睡波动 ±' + reg.bed.sd + ' 分钟 · ' + reg.bed.n + ' 晚') : '记录不足 2 晚') + '</strong></div></div>' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">可能相关（仅供参考）</div>' + corr.map(function (x) { return '<p class="wr-mi-small-p">' + esc(x) + '</p>'; }).join('') + '</div>' +
      '</div>' +
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">睡眠分期（深睡 / 浅睡 / 清醒）</div>' +
        (hasStages
          ? '<div data-mi-chart="stages"></div><p class="wr-mi-small-p">来源：' + esc(stagesRec.date) + ' 记录中的分期字段（分钟），仅展示真实记录；不同设备口径可能不同。</p>'
          : '<div class="wr-mi-empty">现有睡眠记录没有深睡 / 浅睡 / 清醒分期字段，暂不展示分期图，也不会用估算值填充。可在记录中补充分期数据。</div>') +
      '</div>' +
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">异常日期</div>' +
        (anomalies.length ? '<ul class="wr-mi-list">' + anomalies.map(function (a) { return '<li><button type="button" class="wr-mi-link" data-mi-pick-date="' + esc(a.date) + '">' + esc(a.date) + '</button> ' + esc(a.text) + '</li>'; }).join('') + '</ul>' : '<div class="wr-mi-empty">' + (m.recs.length ? '近 30 天未发现明显偏离目标的记录。' : '暂无睡眠记录，无法识别异常日期。') + '</div>') +
      '</div>' +
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">按日期查看与筛选</div><div data-mi-detail-list>' + detailListHtml() + '</div></div>' +
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">作息建议（生活建议，非医疗意见）</div><ul class="wr-mi-list">' + advices.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul></div>';

    var actions =
      '<button type="button" class="glass-btn accent" data-mi-action="scroll" data-mi-target="#sleep-form">记录昨晚睡眠</button>' +
      '<button type="button" class="glass-btn" data-mi-action="bed-reminder">生成睡前提醒草稿</button>' +
      '<button type="button" class="glass-btn" data-mi-toggle-details>' + ((uiMode === 'detailed' || st.detailOpen) ? '收起详情' : '查看详情') + '</button>' +
      '<button type="button" class="glass-btn" data-mi-action="scroll" data-mi-target="#sleep-form input[name=target]">编辑睡眠目标</button>';
    return {
      mod: 'sleep', title: '睡眠概览', subtitle: subtitle, overviewHtml: overview, mainTitle: rangeBarHtml('sleep', st, trend.periodLabel, st.offset < 0),
      mainConfig: mainConfig, explain: explain, actionsHtml: actions, detailsHtml: details, detailListHtml: detailListHtml,
      chartCaption: '口径：' + RANGE_UNIT[st.range] + '，仅统计有睡眠记录的日期并取平均值；共 ' + m.recs.length + ' 条本机记录。当前周期：' + trend.periodLabel + '。',
      drawDetails: function (root) {
        if (hasStages) {
          var el = $('[data-mi-chart="stages"]', root);
          if (el && INS.renderChart) INS.renderChart(el, { type: 'donut', title: '最近分期记录（' + stagesRec.date + '）', labels: ['深睡', '浅睡', '清醒'], values: [stagesRec.deep, stagesRec.light, stagesRec.awake], unit: ' 分钟', centerLabel: fmt1(stagesRec.deep + stagesRec.light + stagesRec.awake) + ' 分', summary: '深睡 ' + stagesRec.deep + ' 分钟、浅睡 ' + stagesRec.light + ' 分钟、清醒 ' + stagesRec.awake + ' 分钟' });
        }
      },
      onAction: function (act, root, txt) {
        if (act === 'bed-reminder') {
          var remind = Math.max(0, bedPlan - 30);
          var why = latest
            ? '最近记录 ' + latest.date + ' 睡眠 ' + fmt1(latest.hours) + ' 小时（目标 ' + fmt1(m.target) + ' 小时）。按你的计划上床时间 ' + fmtClock(bedPlan) + ' 提前 30 分钟提醒进入睡前准备；仅依据本机睡眠记录，仅供参考。'
            : '还没有睡眠记录；按当前计划上床时间 ' + fmtClock(bedPlan) + ' 提前 30 分钟生成提醒草稿（非医疗建议）。';
          if (INS.openDraft) INS.openDraft({
            title: '生成睡前提醒草稿', source: '睡眠记录 · 本机数据', why: why,
            target: 'reminder', targetLabel: '提醒',
            fields: [
              { name: 'title', label: '提醒标题', value: '睡前准备提醒' },
              { name: 'time', label: '提醒时间', type: 'time', value: fmtMinsClock(remind) },
              { name: 'repeat', label: '重复', type: 'select', value: 'daily', options: [{ value: 'daily', label: '每天' }, { value: 'weekdays', label: '工作日' }, { value: 'weekends', label: '周末' }] }
            ], note: '确认前不会写入提醒；写入后可在结果中撤销。'
          });
          return true;
        }
        return false;
      }
    };
  }
  function fmtClock(mins) { return fmtMinsClock(mins); }

  /* ======================================================================
     运动 / 健身
     ====================================================================== */
  function classifyActivity(text) {
    var s = String(text || '');
    if (/跑|慢跑|马拉松/.test(s)) return '跑步';
    if (/骑|单车|自行车/.test(s)) return '骑行';
    if (/游泳/.test(s)) return '游泳';
    if (/瑜伽|拉伸|普拉提|舒缓|恢复|伸展/.test(s)) return '拉伸恢复';
    if (/力量|健身|训练|深蹲|俯卧撑|器械|核心/.test(s)) return '力量健身';
    if (/球|篮球|足球|羽毛球|乒乓|网球/.test(s)) return '球类';
    if (/走|散步|徒步|爬楼/.test(s)) return '步行';
    return s ? '其他' : '其他';
  }
  function exerciseModel(state) {
    var sessions = [];
    var flogs = (state.fitness && state.fitness.logs) || {};
    Object.keys(flogs).forEach(function (dk) {
      if (!validDateKey(dk)) return;
      var l = flogs[dk]; if (!l) return;
      var mins = Number(l.minutes);
      if (!l.done && !(mins > 0)) return;
      sessions.push({
        date: dk, source: '健身记录', kind: l.type ? classifyActivity(l.type) : (l.activity ? classifyActivity(l.activity) : '力量健身'),
        activity: l.activity || l.type || '健身训练', minutes: mins > 0 ? mins : null,
        calories: l.calories != null && l.calories !== '' && isFinite(Number(l.calories)) ? Number(l.calories) : null,
        intensity: l.intensity || '', note: l.note || ''
      });
    });
    var slogs = (state.sports && state.sports.logs) || {};
    Object.keys(slogs).forEach(function (dk) {
      if (!validDateKey(dk)) return;
      var l = slogs[dk]; if (!l) return;
      var mins = Number(l.minutes);
      if (!(mins > 0) && !String(l.activity || '').trim()) return;
      sessions.push({
        date: dk, source: '运动记录', kind: classifyActivity(l.activity || l.type || ''), activity: l.activity || l.type || '运动',
        minutes: mins > 0 ? mins : null, calories: l.calories != null && l.calories !== '' && isFinite(Number(l.calories)) ? Number(l.calories) : null,
        intensity: l.intensity || '', note: l.note || ''
      });
    });
    sessions.sort(function (a, b) { return a.date === b.date ? a.activity.localeCompare(b.activity) : a.date.localeCompare(b.date); });
    var mapMinutes = {}, mapCalories = {};
    sessions.forEach(function (s) {
      if (s.minutes != null) mapMinutes[s.date] = { v: (mapMinutes[s.date] ? mapMinutes[s.date].v : 0) + s.minutes };
      if (s.calories != null) mapCalories[s.date] = { v: (mapCalories[s.date] ? mapCalories[s.date].v : 0) + s.calories };
    });
    return { sessions: sessions, mapMinutes: mapMinutes, mapCalories: mapCalories };
  }
  function exerciseBaseline(mod, state) {
    var DD = window.WisdomData || window.D || {};
    try {
      if (mod === 'sports') {
        var rec = DD.buildSportRecommendation ? DD.buildSportRecommendation((state.sports && state.sports.prefs) || {}, state.weather, state.gender, state) : null;
        if (rec && rec.pick) return { name: rec.pick.name, minutes: rec.pick.min || (state.sports.prefs && state.sports.prefs.minutes) || 30, reasons: rec.reasons || [], alts: (rec.list || []).map(function (x) { return { name: x.name, minutes: x.min }; }) };
      } else {
        var prefs = (state.fitness && state.fitness.prefs) || {};
        var fr = DD.buildFitnessRecommendation ? DD.buildFitnessRecommendation(prefs, state.gender, state) : null;
        if (fr && fr.plan) {
          var alts = (DD.FITNESS_VARIANTS || []).map(function (v) { return { name: v.name, minutes: v.minutes }; });
          return { name: fr.plan.name || '今日训练', minutes: fr.plan.minutes || prefs.minutes || 15, reasons: fr.reasons || [], alts: alts };
        }
      }
    } catch (_) {}
    return { name: mod === 'sports' ? '轻量运动' : '全身激活训练', minutes: mod === 'sports' ? 30 : 20, reasons: [], alts: [] };
  }
  function exerciseSleepHours(state) {
    var logs = (state.sleep && state.sleep.logs) || {};
    var t = todayKey();
    var dates = [t, dateKey(addDays(new Date(), -1))];
    for (var i = 0; i < dates.length; i++) {
      var l = logs[dates[i]];
      if (l && l.hours != null && isFinite(Number(l.hours)) && Number(l.hours) > 0) return { date: dates[i], hours: Number(l.hours) };
    }
    return null;
  }
  function exerciseStreak(sessions) {
    var set = {};
    sessions.forEach(function (s) { set[s.date] = true; });
    var start = new Date();
    var label = '今天';
    if (!set[dateKey(start)]) { start = addDays(start, -1); label = '截至昨天'; }
    var count = 0;
    while (set[dateKey(start)]) { count++; start = addDays(start, -1); }
    return { count: count, label: label };
  }
  function buildExercise(mod, state) {
    var m = exerciseModel(state);
    var st = getPanelState(mod);
    var today = todayKey();
    var sessions = m.sessions;
    var todaySessions = sessions.filter(function (s) { return s.date === today; });
    var todayMinutes = todaySessions.reduce(function (a, s) { return a + (s.minutes || 0); }, 0);
    var weekStart = dateKey(startOfWeek(new Date()));
    var monthStart = dateKey(startOfMonth(new Date()));
    var weekSessions = sessions.filter(function (s) { return s.date >= weekStart && s.date <= today; });
    var monthSessions = sessions.filter(function (s) { return s.date >= monthStart && s.date <= today; });
    var weekMinutes = weekSessions.reduce(function (a, s) { return a + (s.minutes || 0); }, 0);
    var monthMinutes = monthSessions.reduce(function (a, s) { return a + (s.minutes || 0); }, 0);
    var weekCalories = weekSessions.reduce(function (a, s) { return a + (s.calories || 0); }, 0);
    var hasCalories = sessions.some(function (s) { return s.calories != null; });
    var base = exerciseBaseline(mod, state);
    var baseMins = Number(base.minutes) || 20;
    var goalPct = todaySessions.length ? Math.min(100, Math.round((todayMinutes || 0) / baseMins * 100)) : 0;
    if (todaySessions.length && !todayMinutes) goalPct = 100;
    var streak = exerciseStreak(sessions);
    var latestDate = sessions.length ? sessions[sessions.length - 1].date : '';
    var title = mod === 'sports' ? '运动概览' : '健身概览';
    var subtitle = '来源：本机' + (mod === 'sports' ? '运动/跑步记录与健身记录' : '健身记录与运动记录') + ' · 最近记录 ' + (latestDate || '暂无');
    var yesterday = dateKey(addDays(new Date(), -1));
    var yesMinutes = sessions.filter(function (s) { return s.date === yesterday; }).reduce(function (a, s) { return a + (s.minutes || 0); }, 0);
    var ySessions = sessions.filter(function (s) { return s.date === yesterday; });
    var prevWeekStart = dateKey(addDays(startOfWeek(new Date()), -7));
    var prevWeekEnd = dateKey(addDays(startOfWeek(new Date()), -1));
    var prevWeekMinutes = sessions.filter(function (s) { return s.date >= prevWeekStart && s.date <= prevWeekEnd; }).reduce(function (a, s) { return a + (s.minutes || 0); }, 0);
    var anyPrevWeek = sessions.some(function (s) { return s.date >= prevWeekStart && s.date <= prevWeekEnd; });
    var deltaY = deltaText(todayMinutes, ySessions.length ? yesMinutes : null, ' 分钟', '昨日');
    var deltaW = anyPrevWeek ? deltaText(weekMinutes, prevWeekMinutes, ' 分钟', '上周') : '上周无训练记录，暂无法对比';
    var focusText;
    if (!sessions.length) focusText = '还没有训练记录，先完成一次训练或记录一次运动，才能生成趋势与下次训练计划。';
    else if (!todaySessions.length) focusText = '今天还没有训练记录；最近一次在 ' + latestDate + '（' + sessions[sessions.length - 1].activity + '）。可查看下方下次训练建议。';
    else focusText = '今天已训练 ' + fmt1(todayMinutes) + ' 分钟（' + todaySessions.map(function (s) { return s.activity; }).join('、') + '），目标完成度 ' + goalPct + '%。';
    var overview =
      statHtml('今日活动', todayMinutes ? fmt1(todayMinutes) + ' 分钟' : (todaySessions.length ? '已记录' : '0 分钟'), todaySessions.length ? todaySessions.map(function (s) { return s.activity; }).join('、') : '今天暂无训练记录') +
      statHtml('今日目标完成', goalPct + '%', '按今日推荐计划 ' + baseMins + ' 分钟（' + base.name + '）') +
      statHtml('本周 / 本月分钟', fmt1(weekMinutes) + ' / ' + fmt1(monthMinutes) + ' 分钟', deltaW) +
      statHtml('连续训练', streak.count + ' 天', (streak.count ? streak.label + '向前连续有训练记录' : '今天与昨天均无训练记录')) +
      '<div class="wr-mi-focus"><span class="wr-mi-focus-label">最该关注</span><span>' + esc(focusText) + '</span></div>';
    var trend = buildTrend(st.range, st.offset, m.mapMinutes, { agg: 'sum' });
    var mainConfig = {
      type: 'bar', title: '训练时长趋势（分钟）', seriesLabel: '训练分钟合计', labels: trend.labels, values: trend.values,
      unit: ' 分钟', color: '#2f9e72', minPoints: 2,
      emptyText: '最近还没有训练记录，无法绘制训练时长趋势；先记录一次训练或运动。',
      onPointClick: function (i, p) {
        var b = trend.buckets[i]; if (!b) return;
        var lines = [];
        b.keys.forEach(function (k) { sessions.filter(function (s) { return s.date === k; }).forEach(function (s) { lines.push(k + '：' + s.activity + (s.minutes != null ? ' ' + s.minutes + ' 分钟' : '') + ' · ' + s.source); }); });
        setPointDetail(rootOfMod(mod), lines.join('；') + (b.keys.length > 1 ? '（该周期合计 ' + fmt1(b.value) + ' 分钟）' : ''));
      }
    };
    st._trend = trend;
    var explain = [];
    if (!sessions.length) explain.push('目前没有训练记录，趋势、分布与热量均保持为空，不使用模拟数据。');
    else {
      explain.push('训练量：近 7 天 ' + weekSessions.length + ' 次、' + fmt1(weekMinutes) + ' 分钟；本月 ' + monthSessions.length + ' 次、' + fmt1(monthMinutes) + ' 分钟。' + (anyPrevWeek ? '本周较上周 ' + fmt1(weekMinutes - prevWeekMinutes) + ' 分钟。' : '上周无记录，暂无法比较。'));
      if (hasCalories) explain.push('热量：近 7 天有热量字段的训练合计约 ' + Math.round(weekCalories) + ' 千卡（仅统计含热量字段的记录）。');
      else explain.push('热量：现有训练记录未包含热量字段，因此不展示热量趋势，也不推算。');
      if (todaySessions.length && todayMinutes) explain.push('今日完成度：已完成 ' + fmt1(todayMinutes) + ' 分钟，对比今日推荐计划 ' + baseMins + ' 分钟为 ' + goalPct + '%（目标来自当前推荐方案）。');
      explain.push('连续训练：' + (streak.count ? streak.label + '向前连续 ' + streak.count + ' 天有训练记录。' : '今天与昨天没有训练记录，连续天数为 0。'));
    }
    // 下次训练计划调整
    var sleepRec = exerciseSleepHours(state);
    var trainedYesterday = ySessions.length > 0;
    var adjMins = baseMins;
    var adjReasons = [];
    if (sleepRec && sleepRec.hours < 6) {
      adjMins = Math.max(5, Math.round(adjMins * 0.7));
      adjReasons.push('最近睡眠 ' + fmt1(sleepRec.hours) + ' 小时（' + sleepRec.date + '，低于 6 小时记录值）→ 建议缩短到约 ' + adjMins + ' 分钟并采用较轻强度（仅基于本机记录，非医疗建议）。');
    }
    if (trainedYesterday) {
      adjMins = Math.max(5, Math.round(adjMins * 0.75));
      adjReasons.push('昨天（' + yesterday + '）已有训练记录 → 建议减量或安排恢复（基于历史训练记录）。');
    }
    var prefs = (mod === 'sports' ? (state.sports && state.sports.prefs) : (state.fitness && state.fitness.prefs)) || {};
    if (prefs.feel === 'tired' || prefs.feel === 'sore') adjReasons.push('你在偏好中记录今天状态为「' + (prefs.feel === 'tired' ? '疲惫' : '酸痛') + '」→ 优先轻量/恢复。');
    if (!adjReasons.length) adjReasons.push('未发现睡眠不足或昨日连续训练记录，按当前推荐方案保持 ' + baseMins + ' 分钟。');
    if (adjMins > baseMins) adjMins = baseMins;
    var alts = (base.alts || []).filter(function (a) { return a && a.name && a.name !== base.name; });
    var planName = base.name, planMins = st.planMinutes != null && isFinite(Number(st.planMinutes)) ? Math.max(5, Number(st.planMinutes)) : adjMins;
    if (st.planAlt > 0 && alts.length) {
      var alt = alts[(st.planAlt - 1) % alts.length];
      planName = alt.name; planMins = st.planMinutes != null && isFinite(Number(st.planMinutes)) ? Math.max(5, Number(st.planMinutes)) : (Number(alt.minutes) || adjMins);
    }
    var planSkipped = !!st.planSkipped;
    var sleepAlso = (function () {
      var fl = (state.fitness && state.fitness.logs) || {};
      return Object.keys(fl).some(function (d) { return fl[d] && (fl[d].done || Number(fl[d].minutes) > 0); });
    })();
    var planHtml =
      '<div class="wr-mi-sub-card wr-mi-plan-card" data-mi-plan-card>' +
        '<div class="wr-mi-sub-title">下次训练计划' + (planSkipped ? '（已跳过，可恢复）' : '') + '</div>' +
        '<p class="wr-mi-plan-name"><strong>' + esc(planName) + '</strong> · ' + esc(planMins) + ' 分钟' + (base.reasons && base.reasons.length ? ' · <span class="wr-mi-muted">基准来自现有推荐方案</span>' : '') + '</p>' +
        '<ul class="wr-mi-list">' + adjReasons.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>' +
        '<div class="wr-mi-plan-form">' +
          '<label>计划时长(分钟)<input class="glass-input" type="number" min="5" max="180" data-mi-plan-minutes value="' + esc(planMins) + '" aria-label="下次训练计划时长" /></label>' +
          '<label>日期<input class="glass-input" type="date" data-mi-plan-date value="' + esc(st.planDate) + '" aria-label="下次训练日期" /></label>' +
          '<label>开始时间<input class="glass-input" type="time" data-mi-plan-start value="' + esc(st.planStart) + '" aria-label="下次训练开始时间" /></label>' +
        '</div>' +
        '<p class="wr-mi-small-p">调整后的计划只是草稿，不会自动写入日程；点「生成训练日程草稿」后可继续编辑，确认后才写入，并可撤销。</p>' +
        '<div class="wr-mi-actions wr-mi-actions-inline">' +
          '<button type="button" class="glass-btn accent" data-mi-action="plan-draft"' + (planSkipped ? ' disabled' : '') + '>' + (planSkipped ? '已跳过本次' : '生成训练日程草稿') + '</button>' +
          '<button type="button" class="glass-btn" data-mi-action="plan-skip">' + (planSkipped ? '恢复本次计划' : '跳过本次') + '</button>' +
          '<button type="button" class="glass-btn" data-mi-action="plan-alt"' + (alts.length ? '' : ' disabled') + '>替换方案' + (st.planAlt > 0 ? '（' + st.planAlt + '）' : '') + '</button>' +
        '</div>' +
      '</div>';
    // 类型分布 & 过滤
    var kinds = [];
    sessions.forEach(function (s) { if (s.kind && kinds.indexOf(s.kind) < 0) kinds.push(s.kind); });
    if (st.filter !== '全部' && kinds.indexOf(st.filter) < 0) st.filter = '全部';
    function filteredSessions() {
      var q = String(st.search || '').trim().toLowerCase();
      return sessions.slice().reverse().filter(function (s) {
        if (st.filter !== '全部' && s.kind !== st.filter) return false;
        if (q && (s.activity + ' ' + s.note + ' ' + s.kind).toLowerCase().indexOf(q) < 0) return false;
        return true;
      });
    }
    var detailListHtml = function () {
      var list = filteredSessions();
      var html = '<div class="wr-mi-filter-row">' +
        '<label class="wr-mi-filter">类型 <select class="glass-input" data-mi-filter>' + ['全部'].concat(kinds).map(function (k) { return '<option value="' + esc(k) + '"' + (st.filter === k ? ' selected' : '') + '>' + esc(k) + '</option>'; }).join('') + '</select></label>' +
        '<label class="wr-mi-filter wr-mi-filter-grow">搜索 <input class="glass-input" type="search" data-mi-search value="' + esc(st.search) + '" placeholder="搜索项目或备注" /></label>' +
      '</div>';
      html += recordDateNavHtml(st);
      var daySessions = sessions.filter(function (s) { return s.date === st.recordDate; });
      html += daySessions.length
        ? '<div class="wr-mi-record-item"><strong>' + esc(st.recordDate) + ' · ' + fmt1(daySessions.reduce(function (a, s) { return a + (s.minutes || 0); }, 0)) + ' 分钟</strong><span>' + daySessions.map(function (s) { return esc(s.activity + (s.minutes != null ? ' ' + s.minutes + ' 分钟' : '') + (s.calories != null ? ' · ' + s.calories + ' 千卡' : '') + (s.intensity ? ' · ' + s.intensity : '') + (s.note ? ' · ' + s.note : '')); }).join('；') + '</span></div>'
        : '<div class="wr-mi-empty">' + esc(st.recordDate) + ' 没有训练记录。</div>';
      html += '<div class="wr-mi-sub-title">最近训练时间线（' + list.length + ' 条）</div>';
      if (!list.length) html += '<div class="wr-mi-empty">' + (sessions.length ? '没有符合筛选条件的训练记录。' : '还没有训练记录，先在上方计时器或运动记录表单记录一次。') + '</div>';
      else {
        var show = st.showAll ? list : list.slice(0, 5);
        html += show.map(function (s, i) {
          return '<div class="wr-mi-record-item wr-mi-session-item" data-mi-session-index="' + i + '"><strong>' + esc(s.date) + ' · ' + esc(s.activity) + '</strong><span>' + esc(s.kind) + ' · ' + (s.minutes != null ? s.minutes + ' 分钟' : '时长未记录') + (s.calories != null ? ' · ' + s.calories + ' 千卡' : '') + (s.intensity ? ' · ' + s.intensity : '') + ' · ' + esc(s.source) + (s.note ? ' · ' + esc(s.note) : '') + '</span></div>';
        }).join('');
        if (list.length > 5) html += '<button type="button" class="mini-chip-btn" data-mi-show-all>' + (st.showAll ? '收起较早记录' : '显示全部 ' + list.length + ' 条记录') + '</button>';
      }
      return html;
    };
    var details =
      planHtml +
      '<div class="wr-mi-grid-2">' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">类型分布（按训练次数）</div>' +
          (sessions.length ? '<div data-mi-chart="types"></div>' : '<div class="wr-mi-empty">还没有训练记录，暂无类型分布。</div>') +
        '</div>' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">热量趋势</div>' +
          (hasCalories ? '<div data-mi-chart="calories"></div><p class="wr-mi-small-p">仅统计记录中包含热量字段的日期；无热量字段的训练不估算。</p>' : '<div class="wr-mi-empty">现有训练记录未包含热量字段，暂无法绘制热量趋势，也不会估算填充。</div>') +
        '</div>' +
      '</div>' +
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">训练时间线、按日期与筛选</div><div data-mi-detail-list>' + detailListHtml() + '</div></div>';

    var actions =
      '<button type="button" class="glass-btn accent" data-mi-action="scroll" data-mi-target="' + (mod === 'sports' ? '#sport-log-form input[name=activity]' : '[data-action="toggle-fitness-timer"]') + '">' + (mod === 'sports' ? '记录今天运动' : '开始 / 记录训练') + '</button>' +
      '<button type="button" class="glass-btn" data-mi-action="plan-draft"' + (planSkipped ? ' disabled' : '') + '>' + (planSkipped ? '已跳过本次' : '生成训练日程草稿') + '</button>' +
      '<button type="button" class="glass-btn" data-mi-toggle-details>' + ((uiMode === 'detailed' || st.detailOpen) ? '收起详情' : '查看详情') + '</button>';

    return {
      mod: mod, title: title, subtitle: subtitle, overviewHtml: overview, mainTitle: rangeBarHtml(mod, st, trend.periodLabel, st.offset < 0),
      mainConfig: mainConfig, explain: explain, actionsHtml: actions, detailsHtml: details, detailListHtml: detailListHtml,
      chartCaption: '口径：' + RANGE_UNIT[st.range] + '，' + (st.range === 'day' ? '按日合计已记录训练分钟；' : '按周期合计已记录训练分钟；') + '当前周期：' + trend.periodLabel + '。无记录的日期/周期不显示，不模拟训练数据。',
      drawDetails: function (root) {
        if (!sessions.length) return;
        var typeEl = $('[data-mi-chart="types"]', root);
        if (typeEl && INS.renderChart) {
          var counts = {}, kk = [];
          sessions.forEach(function (s) { if (!counts[s.kind]) { counts[s.kind] = 0; kk.push(s.kind); } counts[s.kind]++; });
          INS.renderChart(typeEl, {
            type: 'donut', title: '训练类型分布（次数）', labels: kk, values: kk.map(function (k) { return counts[k]; }), unit: ' 次', centerLabel: sessions.length + ' 次',
            color: COLORS[1], summary: '训练类型分布：' + kk.map(function (k) { return k + ' ' + counts[k] + ' 次'; }).join('；'),
            onPointClick: function (i) { var k = kk[i]; if (k == null) return; var list = sessions.filter(function (s) { return s.kind === k; }); setPointDetail(root.closest('.wr-mi-panel') || root, '类型「' + k + '」共 ' + counts[k] + ' 次，合计 ' + fmt1(list.reduce(function (a, s) { return a + (s.minutes || 0); }, 0)) + ' 分钟：' + list.slice(-5).map(function (s) { return s.date + ' ' + s.activity; }).join('；')); }
          });
        }
        if (hasCalories) {
          var calEl = $('[data-mi-chart="calories"]', root);
          if (calEl && INS.renderChart) {
            var ctrend = buildTrend(st.range, st.offset, m.mapCalories, { agg: 'sum' });
            INS.renderChart(calEl, {
              type: 'line', title: '热量趋势（千卡）', seriesLabel: '热量合计', labels: ctrend.labels, values: ctrend.values, unit: ' 千卡', color: '#e0653a', minPoints: 2,
              emptyText: '当前周期内没有含热量字段的训练记录，无法绘制热量趋势。',
              onPointClick: function (i, p) { setPointDetail(root.closest('.wr-mi-panel') || root, ctrend.buckets[i] ? p.label + '：' + fmt1(p.value) + ' 千卡（仅含热量字段的记录）' : ''); }
            });
          }
        }
      },
      onAction: function (act, root, txt) {
        if (act === 'plan-draft') {
          if (planSkipped) return true;
          var date = validDateKey(st.planDate) ? st.planDate : todayKey();
          var startMin = parseMinutes(st.planStart); if (startMin == null) startMin = 18 * 60;
          var end = fmtMinsClock(startMin + planMins);
          if (startMin + planMins >= 1440) end = '23:59';
          if (INS.openDraft) INS.openDraft({
            title: '生成下次训练日程草稿',
            source: '运动建议 · 本机训练/睡眠记录',
            why: '基准方案：' + base.name + '（约 ' + baseMins + ' 分钟）；结合本机记录调整为 ' + planMins + ' 分钟。' + adjReasons.join(' ') + ' 以上为规则建议，仅供参考。',
            target: 'schedule', targetLabel: '日程',
            fields: [
              { name: 'title', label: '日程标题', value: planName + '（训练）' },
              { name: 'date', label: '日期', type: 'date', value: date },
              { name: 'start', label: '开始时间', type: 'time', value: st.planStart || '18:00' },
              { name: 'end', label: '结束时间', type: 'time', value: end },
              { name: 'reminder', label: '提前提醒', type: 'select', value: '1', options: [{ value: '1', label: '开启提醒' }, { value: '0', label: '不提醒' }] }
            ], note: '确认前不会写入日程；写入后可在结果中撤销。跳过本次不会修改任何记录。'
          });
          return true;
        }
        if (act === 'plan-skip') { st.planSkipped = !st.planSkipped; return 'rerender'; }
        if (act === 'plan-alt') { if (alts.length) { st.planAlt = (st.planAlt + 1) % (alts.length + 1); st.planMinutes = null; return 'rerender'; } return true; }
        return false;
      }
    };
  }

  /* ======================================================================
     待办
     ====================================================================== */
  function tasksModel(state) {
    var tasks = Array.isArray(state && state.tasks) ? state.tasks.filter(function (t) { return t && t.id; }) : [];
    var today = todayKey();
    var items = tasks.map(function (t) {
      var due = null, dueDate = '', dueTime = '';
      if (t.dueAt) {
        due = new Date(t.dueAt);
        if (!isNaN(due.getTime())) { dueDate = dateKey(due); dueTime = pad2(due.getHours()) + ':' + pad2(due.getMinutes()); }
      }
      var doneAt = t.doneAt ? new Date(t.doneAt) : null;
      if (doneAt && isNaN(doneAt.getTime())) doneAt = null;
      return {
        id: String(t.id), title: String(t.title || '未命名待办'), category: t.category || 'work', priority: (t.priority === 1 || t.priority === 3) ? t.priority : 2,
        done: !!t.done, dueAt: t.dueAt || null, dueDate: dueDate, dueTime: dueTime,
        doneAt: doneAt ? doneAt.toISOString() : null, doneAtDate: doneAt ? dateKey(doneAt) : '',
        overdue: !t.done && !!dueDate && dueDate < today,
        dueToday: !!dueDate && dueDate === today
      };
    });
    return { tasks: items, today: today };
  }
  function buildTasks(state) {
    var m = tasksModel(state);
    var st = getPanelState('tasks');
    var items = m.tasks, today = m.today;
    var pending = items.filter(function (t) { return !t.done; });
    var overdue = items.filter(function (t) { return t.overdue; });
    var dueToday = items.filter(function (t) { return t.dueToday; });
    var doneToday = dueToday.filter(function (t) { return t.done; });
    var todayRate = dueToday.length ? Math.round(doneToday.length / dueToday.length * 100) : null;
    var completedWithDoneAt = items.filter(function (t) { return t.done && t.doneAtDate; });
    var doneTodayByAt = completedWithDoneAt.filter(function (t) { return t.doneAtDate === today; });
    var yesterday = dateKey(addDays(new Date(), -1));
    var doneYesterdayByAt = completedWithDoneAt.filter(function (t) { return t.doneAtDate === yesterday; });
    var week7Start = dateKey(addDays(new Date(), -6));
    var prev7Start = dateKey(addDays(new Date(), -13)), prev7End = dateKey(addDays(new Date(), -7));
    var done7 = completedWithDoneAt.filter(function (t) { return t.doneAtDate >= week7Start && t.doneAtDate <= today; }).length;
    var donePrev7 = completedWithDoneAt.filter(function (t) { return t.doneAtDate >= prev7Start && t.doneAtDate <= prev7End; }).length;
    var earliestDue = items.filter(function (t) { return t.dueDate; }).map(function (t) { return t.dueDate; }).sort()[0] || '';
    var conflictGroups = {};
    items.forEach(function (t) {
      if (t.done || !t.dueDate || !t.dueTime) return;
      var k = t.dueDate + ' ' + t.dueTime;
      (conflictGroups[k] = conflictGroups[k] || []).push(t);
    });
    var conflicts = Object.keys(conflictGroups).filter(function (k) { return conflictGroups[k].length > 1; }).map(function (k) { return { key: k, items: conflictGroups[k] }; });
    var overdueCount = overdue.length;
    var overloaded = overdueCount >= 3 || dueToday.length > 4 || conflicts.length > 0;
    var latestDoneDate = completedWithDoneAt.map(function (t) { return t.doneAtDate; }).sort().slice(-1)[0] || '';
    var subtitle = '来源：本机待办数据 · ' + (latestDoneDate ? ('最近完成记录 ' + latestDoneDate) : '暂无完成时间记录');
    var nextTask = pending.slice().sort(function (a, b) {
      if (!!a.overdue !== !!b.overdue) return a.overdue ? -1 : 1;
      if (a.priority !== b.priority) return a.priority - b.priority;
      var da = a.dueDate || '9999-99-99', db = b.dueDate || '9999-99-99';
      if (da !== db) return da.localeCompare(db);
      return String(a.dueTime || '').localeCompare(String(b.dueTime || ''));
    })[0] || null;
    var focusText;
    if (!items.length) focusText = '还没有待办，先记录第一条待办，之后才能统计完成率与趋势。';
    else if (overdue.length) focusText = '当前有 ' + overdue.length + ' 项逾期未完成：先逐项确认是今天完成还是改期；不会自动删除或改期。';
    else if (conflicts.length) focusText = '发现 ' + conflicts.length + ' 组待办截止时间相同（' + conflicts[0].key + '），可能存在时间冲突，可生成顺延草稿并确认。';
    else if (dueToday.length > 4) focusText = '今天有 ' + dueToday.length + ' 项待办集中到期，建议只保留最紧要的 1–3 项，其余拆分或顺延。';
    else if (pending.length) focusText = '当前待办 ' + pending.length + ' 项，建议先推进最高优先级且最近到期的一项。';
    else focusText = '所有待办都已完成；可以记录下一件要推进的事。';
    var overdueDelta = completedWithDoneAt.length ? deltaText(doneTodayByAt.length, doneYesterdayByAt.length, ' 项', '昨日完成数') : '缺少完成时间记录，暂无法对比昨日';
    var weekDelta = completedWithDoneAt.length ? deltaText(done7, donePrev7, ' 项', '前 7 天完成数') : '缺少完成时间记录，暂无法对比上周';
    var overview =
      statHtml('今日完成率', todayRate != null ? todayRate + '%' : '—', todayRate != null ? (doneToday.length + ' / ' + dueToday.length + ' 项今日到期已完成') : '今天没有到期待办') +
      statHtml('待办 / 逾期', pending.length + ' / ' + overdue.length + ' 项', overdue.length ? '有逾期项需处理' : (pending.length ? '暂未发现逾期' : '当前没有待办')) +
      statHtml('今日已完成（按完成时间）', doneTodayByAt.length + ' 项', overdueDelta) +
      statHtml('近 7 天完成', done7 + ' 项', weekDelta) +
      (nextTask ? '<div class="wr-mi-next-task" data-mi-next-task><div class="wr-mi-next-task-text"><span>下一件事</span><strong>' + esc(nextTask.title) + '</strong><span>' + (nextTask.dueDate ? esc('截止 ' + nextTask.dueDate + (nextTask.dueTime ? ' ' + nextTask.dueTime : '') + (nextTask.overdue ? ' · 已逾期' : '')) : '未设置截止时间') + ' · ' + ({ 1: '高优先级', 2: '普通', 3: '低优先级' }[nextTask.priority] || '普通') + '</span></div><button type="button" class="glass-btn accent" data-mi-action="complete-next">完成这件事</button></div>' : '') +
      '<div class="wr-mi-focus"><span class="wr-mi-focus-label">最该关注</span><span>' + esc(focusText) + '</span></div>';
    // 逾期趋势 map
    var overdueMap = {};
    if (earliestDue) {
      var startKey = earliestDue > dateKey(addDays(new Date(), -400)) ? earliestDue : dateKey(addDays(new Date(), -400));
      var cur = parseDateKey(startKey);
      var endD = new Date();
      while (cur && dateKey(cur) <= today) {
        var dk = dateKey(cur);
        (function (dayKey) {
          var cnt = 0;
          items.forEach(function (t) {
            if (!t.dueDate || t.dueDate > dayKey) return;
            if (t.done) {
              if (t.doneAtDate && t.doneAtDate > dayKey) cnt++;
            } else cnt++;
          });
          overdueMap[dayKey] = { v: cnt };
        })(dk);
        cur = addDays(cur, 1);
      }
    }
    var trend = buildTrend(st.range, st.offset, overdueMap, { agg: 'avg' });
    function overdueOn(dayKey) { return overdueMap[dayKey] ? overdueMap[dayKey].v : 0; }
    var mainConfig = {
      type: 'line', title: '逾期未完成趋势（项）', seriesLabel: '平均每日逾期数', labels: trend.labels, values: trend.values,
      unit: ' 项', color: '#4c8c7a', minPoints: 2,
      emptyText: '还没有带截止时间的待办，无法绘制逾期趋势；可给待办设置截止时间后再查看。',
      onPointClick: function (i, p) {
        var b = trend.buckets[i]; if (!b) return;
        var lastKey = b.keys[b.keys.length - 1];
        var list = items.filter(function (t) {
          if (!t.dueDate || t.dueDate > lastKey) return false;
          if (t.done) return t.doneAtDate && t.doneAtDate > lastKey;
          return true;
        });
        var html = '<strong>' + esc(p.label) + '</strong>：' + (b.keys.length > 1 ? '该周期平均每日逾期 ' + fmt1(p.value) + ' 项；' : '') + '按 ' + esc(lastKey) + ' 统计共 ' + list.length + ' 项逾期。';
        if (list.length) html += '<div class="wr-mi-chip-row">' + list.slice(0, 6).map(function (t) { return '<button type="button" class="mini-chip-btn" data-mi-jump-task="' + esc(t.id) + '">' + esc(t.title) + ' · ' + esc(t.dueDate + ' ' + t.dueTime) + '</button>'; }).join('') + '</div>';
        setPointDetail(rootOfMod('tasks'), html);
      }
    };
    st._trend = trend;
    // 解读
    var explain = [];
    if (!items.length) explain.push('目前没有待办记录，完成率、分布与趋势均保持为空，不显示模拟图表。');
    else {
      if (todayRate != null) explain.push('今日完成率：今日到期 ' + dueToday.length + ' 项，已完成 ' + doneToday.length + ' 项（' + todayRate + '%）。');
      else explain.push('今日暂无到期任务，无法计算今日完成率（不把无任务当作 0% 或 100%）。');
      if (overdue.length) explain.push('逾期提醒：' + overdue.length + ' 项已超过截止日期' + (overdueCount >= 3 ? '，数量偏多，建议逐项改期或拆分' : '') + '。');
      if (conflicts.length) explain.push('时间冲突：' + conflicts.length + ' 组待办截止时间相同（' + conflicts.slice(0, 2).map(function (c) { return c.key + ' × ' + c.items.length; }).join('；') + '），建议错开时间。');
      if (!overdue.length && !conflicts.length) explain.push('未发现逾期或截止时间完全相同的待办。');
      explain.push('完成时间记录：' + (completedWithDoneAt.length ? ('有 ' + completedWithDoneAt.length + ' 项已完成待办带完成时间，可统计完成时段。') : '已完成待办没有完成时间字段，暂不展示完成时段分布与历史完成对比。'));
    }
    var extraOne = completedWithDoneAt.slice().sort(function (a, b) { return b.doneAt.localeCompare(a.doneAt); })[0];
    if (extraOne) explain.push('最近完成：' + extraOne.title + '（' + fmtDate(extraOne.doneAtDate) + ' ' + fmtTime(extraOne.doneAt) + '）。');
    // 过滤列表
    function filteredItems() {
      var q = String(st.search || '').trim().toLowerCase();
      return items.slice().sort(function (a, b) {
        var da = a.dueDate || '9999', db = b.dueDate || '9999';
        if (a.done !== b.done) return a.done ? 1 : -1;
        if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
        if (a.priority !== b.priority) return a.priority - b.priority;
        return da.localeCompare(db);
      }).filter(function (t) {
        if (st.filter !== '全部') {
          if (st.filter === '已逾期' && !t.overdue) return false;
          if (st.filter === '待办' && t.done) return false;
          if (st.filter === '已完成' && !t.done) return false;
          if ((st.filter === '工作' || st.filter === '生活' || st.filter === '其他') && ({ work: '工作', life: '生活', other: '其他' }[t.category] || '其他') !== st.filter) return false;
        }
        if (q && (t.title + ' ' + (t.dueDate || '')).toLowerCase().indexOf(q) < 0) return false;
        return true;
      });
    }
    function priorityLabel(p) { return p === 1 ? '高' : (p === 3 ? '低' : '普通'); }
    function categoryLabel(c) { return ({ work: '工作', life: '生活', other: '其他' }[c] || '其他'); }
    var detailListHtml = function () {
      var html = '<div class="wr-mi-filter-row">' +
        '<label class="wr-mi-filter">筛选 <select class="glass-input" data-mi-filter>' + ['全部', '待办', '已逾期', '已完成', '工作', '生活', '其他'].map(function (k) { return '<option value="' + k + '"' + (st.filter === k ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></label>' +
        '<label class="wr-mi-filter wr-mi-filter-grow">搜索 <input class="glass-input" type="search" data-mi-search value="' + esc(st.search) + '" placeholder="搜索待办标题" /></label>' +
      '</div>';
      html += recordDateNavHtml(st);
      var dayItems = items.filter(function (t) { return t.dueDate === st.recordDate; });
      html += dayItems.length
        ? '<div class="wr-mi-record-item"><strong>' + esc(st.recordDate) + ' 到期 ' + dayItems.length + ' 项</strong><span>' + dayItems.map(function (t) { return esc(t.title + '（' + priorityLabel(t.priority) + (t.done ? '·已完成' : (t.overdue ? '·已逾期' : '·待办')) + (t.dueTime ? ' ' + t.dueTime : '') + '）'); }).join('；') + '</span></div>'
        : '<div class="wr-mi-empty">' + esc(st.recordDate) + ' 没有到期任务。</div>';
      // 优先级拖动区
      html += '<div class="wr-mi-sub-title">拖动或点选调整优先级（先出草稿，确认后才写入）</div>';
      var pendingSort = pending.slice().sort(function (a, b) { return a.priority - b.priority; }).slice(0, 12);
      if (!pendingSort.length) html += '<div class="wr-mi-empty">没有待处理的待办可调整。</div>';
      else {
        html += '<div class="wr-mi-drag-board">' + [1, 2, 3].map(function (p) {
          var list = pendingSort.filter(function (t) { return t.priority === p; });
          return '<div class="wr-mi-drag-col" data-mi-drop-priority="' + p + '"><div class="wr-mi-drag-col-head">' + priorityLabel(p) + '优先级 · ' + list.length + '</div>' +
            list.map(function (t) {
              return '<div class="wr-mi-drag-card" draggable="true" data-mi-drag-task="' + esc(t.id) + '" data-mi-priority="' + p + '">' +
                '<strong>' + esc(t.title) + '</strong>' +
                '<span>' + (t.dueDate ? esc(fmtDate(t.dueDate) + (t.dueTime ? ' ' + t.dueTime : '')) : '无截止时间') + (t.overdue ? ' · 已逾期' : '') + '</span>' +
                '<div class="wr-mi-drag-actions">' +
                  [1, 2, 3].filter(function (np) { return np !== p; }).map(function (np) { return '<button type="button" class="mini-chip-btn" data-mi-quick-priority="' + esc(t.id) + '" data-value="' + np + '">移到' + priorityLabel(np) + '</button>'; }).join('') +
                  '<button type="button" class="mini-chip-btn primary" data-mi-reschedule="' + esc(t.id) + '">改期/调整草稿</button>' +
                '</div></div>';
            }).join('') + '</div>';
        }).join('') + '</div>';
      }
      var list = filteredItems();
      html += '<div class="wr-mi-sub-title">筛选结果（' + list.length + ' 项）</div>';
      if (!list.length) html += '<div class="wr-mi-empty">' + (items.length ? '没有符合筛选条件的待办。' : '还没有待办。') + '</div>';
      else {
        var show = st.showAll ? list : list.slice(0, 6);
        html += '<div class="wr-mi-record-list" data-mi-filtered-list>' + show.map(function (t) {
          return '<div class="wr-mi-record-item"><div class="wr-mi-record-main"><strong>' + esc(t.title) + '</strong><span>' + categoryLabel(t.category) + ' · ' + priorityLabel(t.priority) + '优先级 · ' + (t.done ? '已完成' + (t.doneAtDate ? ' ' + fmtDate(t.doneAtDate) + ' ' + fmtTime(t.doneAt) : '') : (t.overdue ? '已逾期' : '待办')) + (t.dueDate ? ' · 截止 ' + esc(t.dueDate + (t.dueTime ? ' ' + t.dueTime : '')) : ' · 无截止时间') + '</span></div>' +
            '<button type="button" class="mini-chip-btn" data-mi-jump-task="' + esc(t.id) + '">定位待办</button></div>';
        }).join('') + '</div>';
        if (list.length > 6) html += '<button type="button" class="mini-chip-btn" data-mi-show-all>' + (st.showAll ? '收起' : '显示全部 ' + list.length + ' 项') + '</button>';
      }
      return html;
    };
    // 完成时段分布
    var hasDoneTimes = completedWithDoneAt.length > 0;
    var timeBuckets = [0, 0, 0, 0];
    completedWithDoneAt.forEach(function (t) { var h = new Date(t.doneAt).getHours(); timeBuckets[Math.floor(h / 6)]++; });
    var priorityCounts = [0, 0, 0];
    items.forEach(function (t) { priorityCounts[t.priority === 1 ? 0 : (t.priority === 3 ? 2 : 1)]++; });
    var categoryCounts = { work: 0, life: 0, other: 0 };
    items.forEach(function (t) { var k = categoryCounts[t.category] != null ? t.category : 'other'; categoryCounts[k]++; });
    var details =
      '<div class="wr-mi-grid-2">' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">优先级分布（全部待办）</div>' + (items.length ? '<div data-mi-chart="priority"></div>' : '<div class="wr-mi-empty">还没有待办，暂无优先级分布。</div>') + '</div>' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">分类分布（全部待办）</div>' + (items.length ? '<div data-mi-chart="category"></div>' : '<div class="wr-mi-empty">还没有待办，暂无分类分布。</div>') + '</div>' +
      '</div>' +
      '<div class="wr-mi-grid-2">' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">完成时段分布</div>' + (hasDoneTimes ? '<div data-mi-chart="doneTime"></div><p class="wr-mi-small-p">来源：已完成待办的 doneAt 完成时间字段。</p>' : '<div class="wr-mi-empty">已完成待办缺少完成时间字段（doneAt），暂无法绘制完成时段分布。</div>') + '</div>' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">工作量趋势（按截止日期）</div>' + (items.some(function (t) { return t.dueDate; }) ? '<div data-mi-chart="workload"></div>' : '<div class="wr-mi-empty">还没有设置截止时间的待办，无法绘制工作量趋势。</div>') + '</div>' +
      '</div>' +
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">待办记录、改期与优先级调整</div><div data-mi-detail-list>' + detailListHtml() + '</div></div>';

    var actions =
      (nextTask ? '<button type="button" class="glass-btn accent" data-mi-action="complete-next">完成下一件事</button>' : '') +
      '<button type="button" class="glass-btn' + (nextTask ? '' : ' accent') + '" data-mi-action="scroll" data-mi-target="#task-add-form input[name=title]">新建待办</button>' +
      '<button type="button" class="glass-btn" data-mi-action="reschedule-overdue">生成顺延草稿</button>' +
      '<button type="button" class="glass-btn" data-mi-action="focus-first"' + (pending.length ? '' : ' disabled') + '>开始专注</button>' +
      '<button type="button" class="glass-btn" data-mi-toggle-details>' + ((uiMode === 'detailed' || st.detailOpen) ? '收起详情' : '查看详情') + '</button>';
    return {
      mod: 'tasks', title: '待办概览', subtitle: subtitle, overviewHtml: overview, mainTitle: rangeBarHtml('tasks', st, trend.periodLabel, st.offset < 0),
      mainConfig: mainConfig, explain: explain, actionsHtml: actions, detailsHtml: details, detailListHtml: detailListHtml,
      chartCaption: '口径：' + RANGE_UNIT[st.range] + '，按截止日期与当前完成状态推算每日逾期数量并取期间平均值；无截止时间的待办不进入趋势。当前周期：' + trend.periodLabel + '。',
      drawDetails: function (root) {
        if (items.length && INS.renderChart) {
          var pe = $('[data-mi-chart="priority"]', root);
          if (pe) INS.renderChart(pe, { type: 'donut', title: '优先级分布', labels: ['高优先级', '普通', '低优先级'], values: priorityCounts, unit: ' 项', centerLabel: items.length + ' 项', color: COLORS[0], summary: '优先级分布：高 ' + priorityCounts[0] + ' 项、普通 ' + priorityCounts[1] + ' 项、低 ' + priorityCounts[2] + ' 项', onPointClick: function (i) { var p = [1, 2, 3][i]; var list = items.filter(function (t) { return t.priority === p; }); setPointDetail(root.closest('.wr-mi-panel') || root, priorityLabel(p) + '优先级 ' + list.length + ' 项：' + list.slice(0, 6).map(function (t) { return t.title; }).join('；')); } });
          var ce = $('[data-mi-chart="category"]', root);
          if (ce) INS.renderChart(ce, { type: 'donut', title: '分类分布', labels: ['工作', '生活', '其他'], values: [categoryCounts.work, categoryCounts.life, categoryCounts.other], unit: ' 项', centerLabel: items.length + ' 项', color: COLORS[3], summary: '分类分布：工作 ' + categoryCounts.work + ' 项、生活 ' + categoryCounts.life + ' 项、其他 ' + categoryCounts.other + ' 项', onPointClick: function (i) { var c = ['work', 'life', 'other'][i]; var list = items.filter(function (t) { return (t.category || 'work') === c; }); setPointDetail(root.closest('.wr-mi-panel') || root, categoryLabel(c) + ' ' + list.length + ' 项：' + list.slice(0, 6).map(function (t) { return t.title; }).join('；')); } });
        }
        if (hasDoneTimes && INS.renderChart) {
          var te = $('[data-mi-chart="doneTime"]', root);
          if (te) INS.renderChart(te, { type: 'bar', title: '完成时段分布（项）', labels: ['0–6 时', '6–12 时', '12–18 时', '18–24 时'], values: timeBuckets, unit: ' 项', color: '#2563eb', minPoints: 1, summary: '完成时段分布：' + timeBuckets.map(function (v, i) { return ['0–6 时', '6–12 时', '12–18 时', '18–24 时'][i] + ' ' + v + ' 项'; }).join('；'), onPointClick: function (i) { setPointDetail(root.closest('.wr-mi-panel') || root, '该时段完成 ' + timeBuckets[i] + ' 项（按 doneAt 统计）。'); } });
        }
        var wmap = {};
        var dueKeys = items.filter(function (t) { return t.dueDate; }).map(function (t) { return t.dueDate; });
        if (dueKeys.length && INS.renderChart) {
          var minD = dueKeys.sort()[0];
          var cur = parseDateKey(minD);
          var endD = new Date();
          if (cur) {
            while (dateKey(cur) <= today) {
              var dk = dateKey(cur);
              var cnt = items.filter(function (t) { return t.dueDate === dk; }).length;
              if (cnt || dk >= dateKey(addDays(new Date(), -60))) wmap[dk] = { v: cnt };
              cur = addDays(cur, 1);
            }
          }
          var wt = buildTrend(st.range, st.offset, wmap, { agg: 'sum' });
          var we = $('[data-mi-chart="workload"]', root);
          if (we) INS.renderChart(we, { type: 'bar', title: '到期负载（项）', labels: wt.labels, values: wt.values, unit: ' 项', color: '#6b57d6', minPoints: 2, emptyText: '当前周期没有带截止时间的待办，无法绘制工作量趋势。', summary: '到期负载：' + wt.labels.map(function (l, i) { return l + ' ' + wt.values[i] + ' 项'; }).join('；'), onPointClick: function (i, p) { setPointDetail(root.closest('.wr-mi-panel') || root, p.label + '：' + fmt1(p.value) + ' 项到期（按截止日期统计）。'); } });
        }
      },
      onAction: function (act, root, txt) {
        if (act === 'complete-next') {
          if (!nextTask) { toast('当前没有待办'); return true; }
          if (window.__wrTasksApi && typeof window.__wrTasksApi.setDone === 'function') {
            var okc = window.__wrTasksApi.setDone(nextTask.id, true);
            if (okc) toast('已完成「' + nextTask.title + '」');
          }
          return true;
        }
        if (act === 'reschedule-overdue') {
          var targetTask = overdue.slice().sort(function (a, b) { return (a.dueDate + a.dueTime).localeCompare(b.dueDate + b.dueTime); })[0] || pending.slice().sort(function (a, b) { return a.priority - b.priority; })[0];
          if (!targetTask) { toast('当前没有待办需要顺延'); return true; }
          openRescheduleDraft(targetTask, { dueDate: dateKey(addDays(new Date(), 1)), why: targetTask.overdue ? '「' + targetTask.title + '」已超过截止时间（' + targetTask.dueDate + '）。建议顺延前先确认日期与优先级；这只是草稿，不会自动修改原待办。' : '按当前待处理项生成可编辑调整草稿；确认前不会修改任何待办。' });
          return true;
        }
        if (act === 'focus-first') {
          var first = pending.slice().sort(function (a, b) { return a.priority - b.priority; })[0];
          if (!first) return true;
          var btn = document.querySelector('#modal-body [data-task-focus="' + (window.CSS && CSS.escape ? CSS.escape(first.id) : first.id) + '"]');
          if (btn) { btn.click(); return true; }
          var b = window.__wrWorkbenchBridge;
          if (b && typeof b.openFocus === 'function') b.openFocus();
          return true;
        }
        return false;
      }
    };
  }
  function openRescheduleDraft(task, overrides) {
    if (!INS.openDraft) return;
    var ov = overrides || {};
    var prevDue = task.dueAt || '';
    var prevPriority = task.priority || 2;
    var prevCategory = task.category || 'work';
    var prevTitle = task.title || '';
    var why = ov.why || '根据当前待办的截止时间与优先级生成调整草稿。';
    INS.openDraft({
      title: '待办改期 / 调整草稿', source: '待办建议 · 本机待办记录',
      why: why + ' 数据来源：本机待办记录；确认前不会删除、改期或修改优先级。',
      target: 'custom', targetLabel: '待办改期',
      fields: [
        { name: 'title', label: '待办标题', value: task.title || '' },
        { name: 'dueDate', label: '新日期', type: 'date', value: ov.dueDate || task.dueDate || todayKey() },
        { name: 'dueTime', label: '新时间', type: 'time', value: ov.dueTime || task.dueTime || '18:00' },
        { name: 'priority', label: '优先级', type: 'select', value: String(ov.priority != null ? ov.priority : prevPriority), options: [{ value: '1', label: '高' }, { value: '2', label: '普通' }, { value: '3', label: '低' }] },
        { name: 'category', label: '分类', type: 'select', value: prevCategory === 'life' ? 'life' : (prevCategory === 'other' ? 'other' : 'work'), options: [{ value: 'work', label: '工作' }, { value: 'life', label: '生活' }, { value: 'other', label: '其他' }] }
      ],
      note: '确认后才会更新原待办；撤销会恢复修改前的标题、日期、时间和优先级。',
      onConfirm: function (vals) {
        var api = window.__wrTasksApi;
        if (!api || typeof api.update !== 'function') { toast('待办更新接口暂不可用'); return false; }
        var title = String(vals.title || '').trim();
        if (!title) { toast('请填写待办标题'); return false; }
        var dueDate = validDateKey(vals.dueDate) ? vals.dueDate : (task.dueDate || todayKey());
        var time = parseMinutes(vals.dueTime) != null ? vals.dueTime : '18:00';
        var dueIso = new Date(dueDate + 'T' + time + ':00').toISOString();
        var ok = api.update(task.id, { title: title, dueAt: dueIso, priority: Number(vals.priority) || 2, category: vals.category === 'life' ? 'life' : (vals.category === 'other' ? 'other' : 'work') });
        if (!ok) { toast('待办更新失败'); return false; }
        return true;
      },
      undo: function () {
        var api = window.__wrTasksApi;
        if (api && typeof api.update === 'function') api.update(task.id, { title: prevTitle, dueAt: prevDue || null, priority: prevPriority, category: prevCategory });
      }
    });
  }

  /* ======================================================================
     学习 / 目标
     ====================================================================== */
  function goalProgressModel(plan, tasks) {
    var taskById = {};
    (tasks || []).forEach(function (t) { if (t && t.id) taskById[String(t.id)] = t; });
    var steps = [], phases = [];
    (Array.isArray(plan && plan.phases) ? plan.phases : []).forEach(function (ph, pi) {
      var phaseSteps = [];
      (Array.isArray(ph && ph.steps) ? ph.steps : []).forEach(function (st, si) {
        if (!st) return;
        var stepId = st.step_id ? String(st.step_id) : '';
        var tid = st.todoTaskId ? String(st.todoTaskId) : (plan && plan.id && stepId ? ('t_gp_' + plan.id + '_' + stepId) : '');
        var linkedTask = tid ? taskById[tid] : null;
        var done = linkedTask ? !!linkedTask.done : !!st.done;
        var doneAt = st.doneAt || (linkedTask && linkedTask.doneAt) || '';
        var rec = { stepId: stepId, title: String(st.title || '未命名步骤'), effort: st.effort || '', done: done, doneAt: doneAt, doneDate: localDateOf(doneAt), pi: pi, si: si, phaseTitle: String(ph.title || ('阶段 ' + (pi + 1))) };
        steps.push(rec); phaseSteps.push(rec);
      });
      var pdone = phaseSteps.filter(function (s) { return s.done; }).length;
      phases.push({ index: pi, title: String(ph.title || ('阶段 ' + (pi + 1))), milestone: ph.milestone || '', deliverable: ph.deliverable || '', reason: ph.reason || '', effort: ph.effort || '', steps: phaseSteps, done: pdone, total: phaseSteps.length, pct: phaseSteps.length ? Math.round(pdone / phaseSteps.length * 100) : 0 });
    });
    var done = steps.filter(function (s) { return s.done; }).length;
    var fa = plan && plan.first_action ? plan.first_action : null;
    var faDone = fa ? (fa.done || (fa.todoTaskId && taskById[String(fa.todoTaskId)] && taskById[String(fa.todoTaskId)].done)) : false;
    return { plan: plan, phases: phases, steps: steps, total: steps.length, done: done, remaining: steps.length - done, pct: steps.length ? Math.round(done / steps.length * 100) : 0, firstAction: fa, faDone: !!faDone, faTitle: fa && fa.title ? String(fa.title) : '' };
  }
  function buildGoals(appState) {
    var st = getPanelState('goals');
    var plans = readGoalPlans(appState);
    var tasks = Array.isArray(appState && appState.tasks) ? appState.tasks : (readLocalJson('wisdom_platform_web_v1', {}).tasks || []);
    if (!st.selectedGoalId || !plans.some(function (p) { return p.id === st.selectedGoalId; })) {
      if (goalPlanPick && plans.some(function (p) { return p.id === goalPlanPick; })) st.selectedGoalId = goalPlanPick;
      else {
        var active = plans.filter(function (p) { return p.status !== 'paused'; });
        var sorted = (active.length ? active : plans).slice().sort(function (a, b) { return String(a.targetDate || '9999').localeCompare(String(b.targetDate || '9999')); });
        st.selectedGoalId = sorted[0] ? sorted[0].id : '';
      }
    }
    var plan = plans.some(function (p) { return p.id === st.selectedGoalId; }) ? plans.filter(function (p) { return p.id === st.selectedGoalId; })[0] : null;
    var model = plan ? goalProgressModel(plan, tasks) : null;
    var today = todayKey();
    var focusRecs = readFocusRecords();
    var studyMap = {};
    focusRecs.forEach(function (r) {
      var dk = String(r.date || r.startAt || '').slice(0, 10);
      if (!validDateKey(dk)) return;
      var mins = Number(r.actualMinutes != null ? r.actualMinutes : r.minutes);
      if (!isFinite(mins) || mins <= 0) return;
      studyMap[dk] = { v: (studyMap[dk] ? studyMap[dk].v : 0) + mins };
    });
    var studyToday = studyMap[today] ? studyMap[today].v : 0;
    var stepDoneMap = {};
    if (model) model.steps.forEach(function (s) { if (s.done && s.doneDate) stepDoneMap[s.doneDate] = { v: (stepDoneMap[s.doneDate] ? stepDoneMap[s.doneDate].v : 0) + 1 }; });
    var hasStudy = Object.keys(studyMap).length > 0;
    var hasStepDone = Object.keys(stepDoneMap).length > 0;
    var metric = hasStudy ? 'study' : (hasStepDone ? 'steps' : 'study');
    var metricMap = metric === 'study' ? studyMap : stepDoneMap;
    var latestRec = focusRecs.map(function (r) { return String(r.date || r.startAt || '').slice(0, 10); }).filter(validDateKey).sort().slice(-1)[0] || '';
    var latestDone = model ? model.steps.filter(function (s) { return s.doneDate; }).map(function (s) { return s.doneDate; }).sort().slice(-1)[0] || '' : '';
    var subtitle = '来源：本机目标计划' + (hasStudy ? ' + 本机专注/学习记录' : '') + ' · 最近更新 ' + (latestDone || latestRec || '暂无记录');
    // 天数 / ETA
    var daysLeft = null, targetRaw = plan ? plan.targetDate : '';
    if (targetRaw && validDateKey(targetRaw)) {
      var td = parseDateKey(targetRaw), td0 = parseDateKey(today);
      daysLeft = Math.round((td - td0) / 86400000);
    }
    var doneDates = model ? model.steps.filter(function (s) { return s.done && s.doneDate; }).map(function (s) { return s.doneDate; }).sort() : [];
    var etaText = '数据不足，暂无法估算';
    if (model) {
      if (model.remaining <= 0 && model.total > 0) etaText = '已完成全部步骤';
      else if (model.total === 0) etaText = '计划还没有步骤，无法估算';
      else {
        var winStart = dateKey(addDays(new Date(), -13));
        var recentDone = doneDates.filter(function (d) { return d >= winStart && d <= today; }).length;
        if (recentDone > 0) {
          var pace = recentDone / 14;
          var etaDays = Math.ceil(model.remaining / pace);
          etaText = dateKey(addDays(new Date(), etaDays)) + '（按近 14 天完成 ' + recentDone + ' 步估算，仅供参考）';
        } else if (doneDates.length > 0) etaText = '近 14 天没有新完成步骤，暂无法估算';
        else etaText = '步骤尚无完成时间，暂无法估算';
      }
    }
    var phasesDone = model ? model.phases.filter(function (p) { return p.total > 0 && p.done === p.total; }).length : 0;
    var weakPhases = model ? model.phases.filter(function (p) { return p.total > 0 && p.done < p.total; }).sort(function (a, b) { return a.pct - b.pct; }) : [];
    var pendingSteps = model ? model.steps.filter(function (s) { return !s.done; }) : [];
    var weakText = !model ? '还没有目标计划，暂无薄弱项统计。' : (!model.total ? '计划里还没有阶段/步骤，暂无法统计薄弱项。' : (pendingSteps.length ? weakPhases.slice(0, 2).map(function (p) { return '阶段「' + p.title + '」完成 ' + p.done + '/' + p.total + '（剩余 ' + (p.total - p.done) + ' 步）'; }).join('；') + '。按未勾选步骤识别，不代表能力评价。' : '所有阶段步骤均已完成，暂无未完成薄弱项。'));
    var minActionStep = pendingSteps[0] || null;
    var minActionText = minActionStep ? minActionStep.title + '（' + minActionStep.phaseTitle + '）' : (model && model.firstAction && !model.faDone ? model.faTitle : (!model ? '先新建一个目标计划' : (model.total && model.remaining === 0 ? '计划步骤已全部完成，可回顾或开启新目标' : '计划里还没有可执行步骤，可修改计划补充')));
    // 模式计算
    var modePlan = (function () {
      if (!model || !model.total) return { text: '缺少阶段与步骤，无法按剩余时间拆分；可先修改计划补充步骤。', step: null, formula: '' };
      if (!model.remaining) return { text: '全部步骤已完成；无需按剩余时间调整。', step: null, formula: '剩余 0 步' };
      var step = minActionStep || { title: minActionText, phaseTitle: '' };
      var txt = '', formula = '';
      if (goalMode === 'conservative') {
        formula = '剩余 ' + model.remaining + ' 步 / 剩余 ' + (daysLeft != null ? Math.max(0, daysLeft) + ' 天' : '天数未知') + ' → 保守模式：今天只安排 1 个最小步骤';
        txt = '保守模式：今天只安排最小 1 步「' + step.title + '」，优先保证完成质量，不压缩节奏；不会自动修改计划。';
      } else if (goalMode === 'standard') {
        if (daysLeft != null && daysLeft > 0) {
          var weeklyNeed = Math.ceil(model.remaining / (daysLeft / 7));
          formula = '剩余 ' + model.remaining + ' 步 / ' + daysLeft + ' 天 → 标准模式：平均每周约需 ' + weeklyNeed + ' 步';
          txt = '标准模式：' + formula + '；今天先完成「' + step.title + '」。';
        } else if (daysLeft != null) {
          formula = '剩余 ' + model.remaining + ' 步 / 目标日期已到或已过 → 标准模式：不自动改计划，建议先完成当前 1 步或手动延期';
          txt = '标准模式：目标日期已到或已过（剩余 ' + model.remaining + ' 步），今天先完成「' + step.title + '」；需要调整日期时请手动修改计划。';
        } else {
          formula = '未设置有效目标日期 → 标准模式：今天先完成 1 步';
          txt = '标准模式：未设置有效目标日期，今天先完成「' + step.title + '」，保持稳定节奏。';
        }
      } else {
        if (daysLeft != null && daysLeft > 0) {
          var dailyNeed = Math.ceil(model.remaining / daysLeft);
          formula = '剩余 ' + model.remaining + ' 步 / ' + daysLeft + ' 天 → 冲刺模式：约每天 ' + dailyNeed + ' 步';
          txt = '冲刺模式：' + formula + '；今天先完成「' + step.title + '」' + (dailyNeed > 1 ? '，精力允许再追加 ' + (Math.min(model.remaining, dailyNeed) - 1) + ' 步' : '') + '。请结合精力与睡眠选择，不自动改计划。';
        } else {
          formula = '剩余 ' + model.remaining + ' 步 / ' + (daysLeft != null ? '目标日期已到或已过' : '天数未知') + ' → 冲刺模式：优先清理未完成步骤';
          txt = '冲刺模式：目标日期已到/已过或未设置，今天先完成「' + step.title + '」并逐项清理剩余步骤；请结合精力选择，不会自动修改计划。';
        }
      }
      if (daysLeft != null && daysLeft <= 0 && model.remaining > 0) txt += ' 目标日期已到/已过，可考虑调整目标日期或切换保守模式（需你手动修改）。';
      return { text: txt, step: step, formula: formula };
    })();
    // 概览
    var overview =
      statHtml('总进度', model && model.total ? model.pct + '%' : '—', model && model.total ? (model.done + ' / ' + model.total + ' 步已完成') : (plan ? '计划暂无步骤' : '还没有目标计划')) +
      statHtml('阶段完成', model && model.phases.length ? phasesDone + ' / ' + model.phases.length : '—', model && model.phases.length ? '全部步骤完成的阶段数' : '暂无阶段') +
      statHtml('目标日期', daysLeft == null ? '—' : (daysLeft >= 0 ? '剩余 ' + daysLeft + ' 天' : '已过 ' + Math.abs(daysLeft) + ' 天'), targetRaw || '未设置目标日期') +
      statHtml('预计完成时间', etaText, '仅按实际步骤完成日期估算，仅供参考') +
      statHtml('今日学习/专注', studyToday ? fmt1(studyToday) + ' 分钟' : '0 分钟', hasStudy ? '来自本机专注记录' : '暂无专注记录') +
      '<div class="wr-mi-focus"><span class="wr-mi-focus-label">今日最小行动</span><span>' + esc(minActionText) + '</span></div>' +
      '<div class="wr-mi-focus wr-mi-focus-mode"><span class="wr-mi-focus-label">' + (goalMode === 'conservative' ? '保守模式' : (goalMode === 'sprint' ? '冲刺模式' : '标准模式')) + '</span><span data-mi-goal-mode-text>' + esc(modePlan.text) + '</span></div>';
    // 主图表
    var trend = buildTrend(st.range, st.offset, metricMap, { agg: metric === 'study' ? 'avg' : 'sum' });
    var mainConfig = {
      type: metric === 'study' ? 'line' : 'bar',
      title: metric === 'study' ? '每日学习时长趋势（分钟）' : '任务完成趋势（完成步骤数）',
      seriesLabel: metric === 'study' ? '平均学习分钟' : '完成步骤数',
      labels: trend.labels, values: trend.values, unit: metric === 'study' ? ' 分钟' : ' 步',
      color: metric === 'study' ? '#2563eb' : '#4c8c7a', minPoints: 2,
      emptyText: metric === 'study' ? '最近还没有学习/专注记录，无法绘制每日学习时长；先开始一次专注。' : '还没有带完成日期的步骤记录，无法绘制任务完成趋势。',
      onPointClick: function (i, p) {
        var b = trend.buckets[i]; if (!b) return;
        var html = '<strong>' + esc(p.label) + '</strong>：' + fmt1(p.value) + (metric === 'study' ? ' 分钟' : ' 步');
        if (metric === 'study') {
          html += '（' + b.keys.map(function (k) { return k + ' ' + fmt1(studyMap[k] ? studyMap[k].v : 0) + ' 分钟'; }).join('；') + '）';
          var recs = focusRecs.filter(function (r) { return b.keys.indexOf(String(r.date || r.startAt || '').slice(0, 10)) >= 0; });
          if (recs.length) html += '<div class="wr-mi-small-p">' + recs.slice(-6).map(function (r) { return esc(String(r.date || '').slice(5) + ' · ' + (r.label || r.title || '专注') + ' · ' + Math.round(Number(r.actualMinutes) || 0) + ' 分钟'); }).join('；') + '</div>';
        } else {
          var sts = (model ? model.steps : []).filter(function (s) { return s.done && b.keys.indexOf(s.doneDate) >= 0; });
          html += '：' + sts.slice(0, 6).map(function (s) { return esc(s.doneDate + ' ' + s.title); }).join('；');
        }
        setPointDetail(rootOfMod('goals'), html);
      }
    };
    st._trend = trend;
    // 解读
    var explain = [];
    if (!plans.length) explain.push('还没有目标计划，总进度、阶段完成、预计完成时间均保持为空，不显示模拟进度。');
    else if (!model) explain.push('未找到选中的目标计划。');
    else {
      explain.push('总进度：已完成 ' + model.done + ' / ' + model.total + ' 步（' + model.pct + '%）；阶段完成 ' + phasesDone + '/' + model.phases.length + '。只按实际勾选/关联待办状态统计。');
      explain.push('剩余时间：' + (daysLeft == null ? '未设置有效目标日期' : (daysLeft >= 0 ? '距目标日期还有 ' + daysLeft + ' 天' : '目标日期已过 ' + Math.abs(daysLeft) + ' 天')) + '；预计完成时间：' + etaText + '（估算仅供参考）。');
      explain.push('薄弱项：' + weakText);
      if (hasStudy) explain.push('每日学习时长：今日 ' + fmt1(studyToday) + ' 分钟；' + (metric === 'study' && trend.labels.length ? ('当前周期有 ' + trend.labels.length + ' 个统计点，数据来自本机专注记录。') : '当前周期有记录时可查看趋势。'));
      else explain.push('每日学习时长：本机还没有专注/学习分钟记录，无法绘制每日学习时长，也不会估算填充。');
      if (hasStepDone) explain.push('任务完成趋势：有 ' + doneDates.length + ' 个带完成日期的已完成步骤可用于趋势统计。');
      else explain.push('任务完成趋势：已完成步骤没有完成日期字段，暂无法绘制完成趋势。');
    }
    // 详情
    var goalOptions = plans.map(function (p) { return '<option value="' + esc(p.id) + '"' + (plan && p.id === plan.id ? ' selected' : '') + '>' + esc(String(p.title || '未命名目标').slice(0, 36)) + (p.status === 'paused' ? '（已暂停）' : '') + '</option>'; }).join('');
    var detailListHtml = function () {
      var q = String(st.search || '').trim().toLowerCase();
      var html = '';
      if (plans.length > 1) html += '<label class="wr-mi-filter wr-mi-filter-grow">目标计划 <select class="glass-input" data-mi-goal-select>' + goalOptions + '</select></label>';
      html += recordDateNavHtml(st);
      if (model) {
        var dayDone = model.steps.filter(function (s) { return s.doneDate === st.recordDate; });
        html += dayDone.length
          ? '<div class="wr-mi-record-item"><strong>' + esc(st.recordDate) + ' 完成 ' + dayDone.length + ' 步</strong><span>' + dayDone.map(function (s) { return esc(s.title + '（' + s.phaseTitle + '）'); }).join('；') + '</span></div>'
          : '<div class="wr-mi-empty">' + esc(st.recordDate) + ' 没有步骤完成记录。</div>';
      }
      var steps = model ? model.steps.slice() : [];
      if (q) steps = steps.filter(function (s) { return (s.title + ' ' + s.phaseTitle).toLowerCase().indexOf(q) >= 0; });
      html += '<label class="wr-mi-filter wr-mi-filter-grow">搜索步骤 <input class="glass-input" type="search" data-mi-search value="' + esc(st.search) + '" placeholder="搜索步骤或阶段" /></label>';
      if (!model || !model.steps.length) html += '<div class="wr-mi-empty">' + (plan ? '当前计划还没有阶段步骤。' : '还没有目标计划。') + '</div>';
      else {
        var pendingList = steps.filter(function (s) { return !s.done; });
        var doneList = steps.filter(function (s) { return s.done; }).sort(function (a, b) { return String(b.doneAt || '').localeCompare(String(a.doneAt || '')); });
        html += '<div class="wr-mi-sub-title">未完成步骤（' + pendingList.length + '）</div>';
        html += pendingList.length ? pendingList.map(function (s) { return '<div class="wr-mi-record-item"><strong>' + esc(s.title) + '</strong><span>' + esc(s.phaseTitle) + (s.effort ? ' · 预估 ' + esc(s.effort) : '') + ' · 未完成</span></div>'; }).join('') : '<div class="wr-mi-empty">没有未完成步骤。</div>';
        html += '<div class="wr-mi-sub-title">已完成步骤记录（' + doneList.length + '）</div>';
        var show = st.showAll ? doneList : doneList.slice(0, 6);
        html += show.length ? show.map(function (s) { return '<div class="wr-mi-record-item"><strong>' + esc(s.title) + '</strong><span>' + esc(s.phaseTitle) + (s.doneDate ? ' · 完成于 ' + esc(s.doneDate + (s.doneAt ? ' ' + fmtTime(s.doneAt) : '')) : ' · 未记录完成时间') + '</span></div>'; }).join('') : '<div class="wr-mi-empty">暂无已完成步骤记录。</div>';
        if (doneList.length > 6) html += '<button type="button" class="mini-chip-btn" data-mi-show-all>' + (st.showAll ? '收起' : '显示全部 ' + doneList.length + ' 条完成记录') + '</button>';
      }
      return html;
    };
    var phaseTimeline = '';
    if (model && model.phases.length) {
      phaseTimeline = '<div class="wr-mi-phase-list">' + model.phases.map(function (p) {
        return '<button type="button" class="wr-mi-phase-item" data-mi-goal-jump="' + esc(p.index) + '">' +
          '<div class="wr-mi-phase-head"><strong>阶段 ' + (p.index + 1) + ' · ' + esc(p.title) + '</strong><span>' + p.done + '/' + p.total + ' 步 · ' + p.pct + '%</span></div>' +
          '<div class="wr-mi-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + p.pct + '"><i style="width:' + p.pct + '%"></i></div>' +
          (p.milestone ? '<span class="wr-mi-muted">里程碑：' + esc(p.milestone) + '</span>' : '') +
          (p.deliverable ? '<span class="wr-mi-muted">成果：' + esc(p.deliverable) + '</span>' : '') +
        '</button>';
      }).join('') + '</div>';
    }
    var details =
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">阶段时间线（点击定位到完整计划对应阶段）</div>' + (phaseTimeline || '<div class="wr-mi-empty">' + (plan ? '当前计划还没有阶段。' : '还没有目标计划，暂无阶段时间线。') + '</div>') + '</div>' +
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">目标进度与调整模式</div>' +
        (model ? '<div data-mi-chart="progress"></div>' : '<div class="wr-mi-empty">还没有目标计划，暂无进度图。</div>') +
        '<div class="wr-mi-mode-row" role="group" aria-label="计划模式">' +
          [['conservative', '保守'], ['standard', '标准'], ['sprint', '冲刺']].map(function (o) { return '<button type="button" class="glass-btn' + (goalMode === o[0] ? ' accent' : '') + '" data-mi-goal-mode="' + o[0] + '" aria-pressed="' + (goalMode === o[0]) + '">' + o[1] + '</button>'; }).join('') +
        '</div>' +
        '<p class="wr-mi-small-p" data-mi-goal-mode-formula>' + esc(modePlan.formula || '缺少步骤与日期数据') + '。仅作节奏建议，不会自动修改目标或日期。</p>' +
        '<div class="wr-mi-actions wr-mi-actions-inline"><button type="button" class="glass-btn accent" data-mi-action="goal-min-action"' + (model && model.remaining > 0 ? '' : ' disabled') + '>生成今日最小行动待办草稿</button><button type="button" class="glass-btn" data-mi-action="goal-edit"' + (plan ? '' : ' disabled') + '>修改目标计划</button></div>' +
      '</div>' +
      '<div class="wr-mi-grid-2">' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">每日学习时长</div>' + (hasStudy ? '<div data-mi-chart="study"></div>' : '<div class="wr-mi-empty">还没有学习/专注分钟记录，暂无法绘制每日学习时长。</div>') + '</div>' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">任务完成趋势（步骤）</div>' + (hasStepDone ? '<div data-mi-chart="steps"></div>' : '<div class="wr-mi-empty">已完成步骤缺少完成日期，暂无法绘制任务完成趋势。</div>') + '</div>' +
      '</div>' +
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">薄弱项与优先步骤</div><p class="wr-mi-small-p">' + esc(weakText) + '</p>' + (pendingSteps.length ? '<ul class="wr-mi-list">' + pendingSteps.slice(0, 5).map(function (s) { return '<li>' + esc(s.phaseTitle + ' · ' + s.title) + '</li>'; }).join('') + '</ul>' : '') + '</div>' +
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">步骤记录与筛选</div><div data-mi-detail-list>' + detailListHtml() + '</div></div>';

    var actions =
      '<button type="button" class="glass-btn accent" data-mi-action="goal-min-action"' + (model && model.remaining > 0 ? '' : ' disabled') + '>继续学习 · 生成今日行动草稿</button>' +
      '<button type="button" class="glass-btn" data-mi-action="goal-new">新建目标计划</button>' +
      '<button type="button" class="glass-btn" data-mi-action="goal-jump-first"' + (model && model.phases.length ? '' : ' disabled') + '>查看完整计划</button>' +
      '<button type="button" class="glass-btn" data-mi-toggle-details>' + ((uiMode === 'detailed' || st.detailOpen) ? '收起详情' : '查看详情') + '</button>';

    return {
      mod: 'goals', title: plan ? ('学习与目标 · ' + String(plan.title || '目标计划').slice(0, 20)) : '学习与目标', subtitle: subtitle,
      overviewHtml: overview, mainTitle: rangeBarHtml('goals', st, trend.periodLabel, st.offset < 0),
      mainConfig: mainConfig, explain: explain, actionsHtml: actions, detailsHtml: details, detailListHtml: detailListHtml,
      chartCaption: '口径：' + RANGE_UNIT[st.range] + '，' + (metric === 'study' ? '按有专注记录的日期计算平均分钟；来源为本机专注记录。' : '按有完成日期的步骤汇总完成数；来源为目标步骤完成记录。') + '当前周期：' + trend.periodLabel + '。',
      drawDetails: function (root) {
        if (model && INS.renderChart) {
          var pe = $('[data-mi-chart="progress"]', root);
          if (pe) INS.renderChart(pe, { type: 'progress', title: '目标总进度', labels: ['已完成 ' + model.done + '/' + model.total + ' 步'], values: [model.pct], unit: '%', color: '#4c8c7a', summary: '目标总进度：' + model.pct + '%（' + model.done + '/' + model.total + ' 步）' });
        }
        if (INS.renderChart) {
          if (hasStudy) {
            var se = $('[data-mi-chart="study"]', root);
            if (se) {
              var trS = buildTrend(st.range, st.offset, studyMap, { agg: 'avg' });
              INS.renderChart(se, { type: 'line', title: '学习/专注分钟（平均）', labels: trS.labels, values: trS.values, unit: ' 分钟', color: '#2563eb', minPoints: 2, emptyText: '当前周期没有学习/专注记录。', summary: '学习分钟：' + trS.labels.map(function (l, i) { return l + ' ' + fmt1(trS.values[i]) + ' 分钟'; }).join('；'), onPointClick: function (i, p) { setPointDetail(root.closest('.wr-mi-panel') || root, p.label + '：' + fmt1(p.value) + ' 分钟（本机专注记录）。'); } });
            }
          }
          if (hasStepDone) {
            var te = $('[data-mi-chart="steps"]', root);
            if (te) {
              var trD = buildTrend(st.range, st.offset, stepDoneMap, { agg: 'sum' });
              INS.renderChart(te, { type: 'bar', title: '完成步骤趋势（步）', labels: trD.labels, values: trD.values, unit: ' 步', color: '#4c8c7a', minPoints: 2, emptyText: '当前周期没有带完成日期的步骤。', summary: '完成步骤：' + trD.labels.map(function (l, i) { return l + ' ' + trD.values[i] + ' 步'; }).join('；'), onPointClick: function (i, p) { setPointDetail(root.closest('.wr-mi-panel') || root, p.label + '：' + fmt1(p.value) + ' 步完成（按步骤完成日期）。'); } });
            }
          }
        }
      },
      onAction: function (act, root, txt) {
        if (act === 'goal-new') {
          var nb = document.getElementById('wr-goal-new-btn');
          if (nb) { nb.click(); return true; }
          return true;
        }
        if (act === 'goal-jump-first') {
          var planEl = document.querySelector('.wr-goal-plan[data-goal-plan="' + (window.CSS && CSS.escape ? CSS.escape(plan ? plan.id : '') : '') + '"]');
          if (planEl) { planEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); try { planEl.classList.add('wr-mi-jump-highlight'); setTimeout(function () { planEl.classList.remove('wr-mi-jump-highlight'); }, 1800); } catch (_) {} }
          return true;
        }
        if (act === 'goal-edit') {
          if (!plan) return true;
          var el = document.querySelector('.wr-goal-plan[data-goal-plan="' + (window.CSS && CSS.escape ? CSS.escape(plan.id) : '') + '"] [data-goal-action="edit"]');
          if (el) el.click();
          return true;
        }
        if (act === 'goal-min-action') {
          if (!model || !modePlan.step) { toast('当前计划没有可执行的未完成步骤'); return true; }
          if (INS.openDraft) INS.openDraft({
            title: '生成今日最小行动待办草稿',
            source: '目标计划 · ' + String(plan.title || '目标').slice(0, 30),
            why: modePlan.text + ' 数据来源：本机目标计划步骤状态与完成日期（估算/规则建议，仅供参考，不自动修改计划）。',
            target: 'todo', targetLabel: '待办',
            fields: [
              { name: 'title', label: '待办标题', value: '今日最小行动：' + (modePlan.step.title || minActionText) },
              { name: 'dueDate', label: '日期', type: 'date', value: todayKey() },
              { name: 'dueTime', label: '时间', type: 'time', value: '20:00' },
              { name: 'category', label: '分类', type: 'select', value: 'work', options: [{ value: 'work', label: '工作/学习' }, { value: 'life', label: '生活' }] },
              { name: 'priority', label: '优先级', type: 'select', value: goalMode === 'sprint' ? '1' : (goalMode === 'conservative' ? '3' : '2'), options: [{ value: '1', label: '高' }, { value: '2', label: '普通' }, { value: '3', label: '低' }] }
            ],
            note: '确认前不会写入待办；写入后可在结果中撤销。模式切换只改变建议，不会自动修改目标计划。'
          });
          return true;
        }
        return false;
      }
    };
  }

  /* ======================================================================
     饮食
     ====================================================================== */
  function buildMeals(state) {
    var st = getPanelState('meals');
    var DD = window.WisdomData || window.D || {};
    var mealsState = (state && state.meals) || {};
    var logs = mealsState.logs || {};
    var prefs = mealsState.prefs || {};
    var today = todayKey();
    var rec = null;
    try { rec = DD.buildMealRecommendation ? DD.buildMealRecommendation(prefs, state) : null; } catch (_) { rec = null; }
    var plan = rec && rec.plan ? rec.plan : null;
    var planDishes = [];
    if (plan) planDishes = ['breakfast', 'lunch', 'dinner'].map(function (k) { return plan[k] && plan[k].dish ? plan[k].dish : ''; }).filter(Boolean);
    else if (rec && Array.isArray(rec.dishes)) planDishes = rec.dishes.slice(0, 4).map(function (d) { return d.name; });
    var goalOption = null;
    try { goalOption = (DD.MEAL_GOALS || []).filter(function (g) { return g.key === prefs.goal; })[0] || null; } catch (_) {}
    var entries = [];
    var rateMap = {};
    Object.keys(logs).forEach(function (dk) {
      if (!validDateKey(dk)) return;
      var l = logs[dk]; if (!l || typeof l !== 'object') return;
      var hasMealFields = ['breakfast', 'lunch', 'dinner'].some(function (k) { return Object.prototype.hasOwnProperty.call(l, k); });
      var checked = ['breakfast', 'lunch', 'dinner'].filter(function (k) { return !!l[k]; });
      var foods = [];
      if (Array.isArray(l.foods)) foods = l.foods.map(function (x) { return String(x || '').trim(); }).filter(Boolean);
      else if (typeof l.foods === 'string') foods = l.foods.split(/[,，、;；]/).map(function (x) { return x.trim(); }).filter(Boolean);
      if (Array.isArray(l.dishes)) foods = foods.concat(l.dishes.map(function (x) { return String(x || '').trim(); }).filter(Boolean));
      entries.push({
        date: dk, raw: l, checked: checked, done: checked.length, hasMealFields: hasMealFields,
        foods: foods, note: String(l.note || ''),
        calories: l.calories != null && isFinite(Number(l.calories)) ? Number(l.calories) : null,
        protein: (l.protein != null ? l.protein : (l.nutrition && l.nutrition.protein)),
        carbs: (l.carbs != null ? l.carbs : (l.nutrition && l.nutrition.carbs)),
        fat: (l.fat != null ? l.fat : (l.nutrition && l.nutrition.fat))
      });
      if (hasMealFields) rateMap[dk] = { v: Math.round(checked.length / 3 * 100) };
    });
    entries.sort(function (a, b) { return a.date.localeCompare(b.date); });
    // 饮水（仅使用明确记录 ml/毫升 或数值字段）
    var waterMap = {};
    var customWater = (state.customModules || []).filter(function (c) { return c && (c.id === 'cm_water' || /喝水|饮水/.test(String(c.name || ''))); });
    customWater.forEach(function (cm) {
      Object.keys(cm.records || {}).forEach(function (dk) {
        if (!validDateKey(dk)) return;
        var r = cm.records[dk]; if (!r) return;
        var ml = null;
        if (r.amountMl != null && isFinite(Number(r.amountMl))) ml = Number(r.amountMl);
        else if (r.waterMl != null && isFinite(Number(r.waterMl))) ml = Number(r.waterMl);
        else {
          var m = String(r.text || r.note || '').match(/(\d+(?:\.\d+)?)\s*(?:ml|毫升)/i);
          if (m) ml = Number(m[1]);
        }
        if (ml != null && ml > 0) waterMap[dk] = { v: (waterMap[dk] ? waterMap[dk].v : 0) + ml, source: '喝水记录' };
      });
    });
    Object.keys(logs).forEach(function (dk) {
      var l = logs[dk]; if (!l || !validDateKey(dk)) return;
      var ml = null;
      if (l.waterMl != null && isFinite(Number(l.waterMl))) ml = Number(l.waterMl);
      else if (l.water != null && isFinite(Number(l.water))) ml = Number(l.water);
      if (ml != null && ml > 0) waterMap[dk] = { v: ml, source: '饮食记录' };
    });
    var waterDates = Object.keys(waterMap).filter(function (d) { return d <= today; }).sort();
    var todayLog = entries.filter(function (e) { return e.date === today; })[0] || null;
    var todayDone = todayLog ? todayLog.done : 0;
    var latestDate = entries.filter(function (e) { return e.date <= today; }).map(function (e) { return e.date; }).sort().slice(-1)[0] || '';
    var subtitle = '来源：本机饮食打卡/记录' + (waterDates.length ? '与饮水记录' : '') + ' · 最近记录 ' + (latestDate || '暂无');
    var weekStart = dateKey(addDays(new Date(), -6));
    var last7 = entries.filter(function (e) { return e.date >= weekStart && e.date <= today && e.hasMealFields; });
    var done7 = last7.reduce(function (a, e) { return a + e.done; }, 0);
    var rate7 = last7.length ? Math.round(done7 / (last7.length * 3) * 100) : null;
    var allergies = Array.isArray(prefs.allergies) ? prefs.allergies.filter(Boolean) : [];
    var focusText;
    if (!entries.length) focusText = '还没有饮食记录，先在下方打卡今天吃了哪几餐，之后就能查看用餐趋势与饮水趋势。';
    else if (todayLog && todayLog.done < 3) focusText = '今天已记录 ' + todayLog.done + '/3 餐（已打卡：' + (todayLog.checked.map(function (k) { return ({ breakfast: '早餐', lunch: '午餐', dinner: '晚餐' })[k]; }).join('、') || '暂无') + '），可按需补记其余餐次。';
    else if (todayLog) focusText = '今天三餐都已打卡；可记录饮水或看看近期饮食规律。';
    else focusText = '今天还没有饮食打卡；最近一次记录在 ' + latestDate + '。';
    var overview =
      statHtml('今日用餐', todayDone + ' / 3 餐', todayLog ? '已打卡：' + (todayLog.checked.map(function (k) { return ({ breakfast: '早餐', lunch: '午餐', dinner: '晚餐' })[k]; }).join('、') || '仅记录未打卡') : '今天暂无记录') +
      statHtml('近 7 天完成率', rate7 != null ? rate7 + '%' : '—', rate7 != null ? ('有记录 ' + last7.length + ' 天，共打卡 ' + done7 + ' 餐') : '近 7 天暂无饮食记录') +
      statHtml('今日参考方案', plan ? (plan.totalCalories + ' 千卡') : (rec && rec.dishes ? '按现有食材推荐' : '暂无方案'), plan ? (plan.name + ' · 仅作推荐参考，非实际摄入') : '当前为按食材推荐模式或无数据') +
      statHtml('今日饮水', waterMap[today] ? fmt1(waterMap[today].v) + ' ml' : '暂无记录', waterMap[today] ? ('来源：' + waterMap[today].source) : '没有明确 ml 记录时不估算') +
      '<div class="wr-mi-focus"><span class="wr-mi-focus-label">最该关注</span><span>' + esc(focusText) + '</span></div>';
    var trend = buildTrend(st.range, st.offset, rateMap, { agg: 'avg' });
    var mainConfig = {
      type: 'line', title: '用餐完成率趋势（%）', seriesLabel: '平均完成率', labels: trend.labels, values: trend.values,
      unit: '%', color: '#c09358', minPoints: 2,
      emptyText: '还没有饮食记录，无法绘制用餐完成率趋势；先记录一餐或打卡。',
      onPointClick: function (i, p) {
        var b = trend.buckets[i]; if (!b) return;
        var lines = b.keys.map(function (k) { var e = entries.filter(function (x) { return x.date === k; })[0]; return e ? (k + '：' + e.done + '/3 餐' + (e.checked.length ? '（' + e.checked.map(function (m) { return ({ breakfast: '早餐', lunch: '午餐', dinner: '晚餐' })[m]; }).join('、') + '）' : '') + (e.note ? ' · ' + e.note : '')) : k; });
        setPointDetail(rootOfMod('meals'), lines.join('；') + (b.keys.length > 1 ? '（该周期平均 ' + fmt1(p.value) + '%）' : ''));
      }
    };
    st._trend = trend;
    var explain = [];
    if (!entries.length) explain.push('目前没有饮食记录，趋势、餐次分布、营养结构与饮水趋势均保持为空，不显示模拟数据。');
    else {
      explain.push('用餐规律：近 7 天有记录 ' + last7.length + ' 天，共完成 ' + done7 + ' 餐，完成率 ' + (rate7 != null ? rate7 + '%' : '—') + '（仅统计已记录日期，未记录日期不当作 0）。');
      var allDone = entries.filter(function (e) { return e.done === 3; }).length;
      explain.push('三餐齐全：累计有 ' + allDone + ' 天三餐均已打卡（基于你主动打卡的记录）。');
      if (allergies.length) explain.push('你明确填写的忌口/过敏：' + allergies.join('、') + '（只读取你在偏好中主动填写的内容，不猜测）。');
      else explain.push('忌口/过敏：你没有在偏好中填写，因此不显示或推测任何过敏原。');
      var customGoal = String(prefs.customMealGoal || '').trim();
      if (customGoal) explain.push('自定义饮食目标：' + customGoal + '（由你自行设置，仅作提醒）。');
    }
    var foodCounts = {};
    entries.forEach(function (e) { e.foods.forEach(function (f) { foodCounts[f] = (foodCounts[f] || 0) + 1; }); });
    var foodList = Object.keys(foodCounts).sort(function (a, b) { return foodCounts[b] - foodCounts[a]; });
    var macroEntries = entries.filter(function (e) { return e.protein != null && e.carbs != null && e.fat != null && isFinite(Number(e.protein)) && isFinite(Number(e.carbs)) && isFinite(Number(e.fat)); });
    var hasMacros = macroEntries.length > 0;
    var macroSums = [0, 0, 0];
    macroEntries.slice(-30).forEach(function (e) { macroSums[0] += Number(e.protein); macroSums[1] += Number(e.carbs); macroSums[2] += Number(e.fat); });
    var expenses = readLocalJson('wisdom_expense_records_v1', []);
    var foodExpenses = (Array.isArray(expenses) ? expenses : []).filter(function (x) {
      if (!x || !validDateKey(String(x.date || '').slice(0, 10))) return false;
      var cur = String(x.currency || 'CNY').toUpperCase();
      if (cur !== 'CNY' && cur !== 'RMB' && cur !== '¥' && cur !== '￥') return false;
      var amt = Number(x.amount); if (!isFinite(amt) || amt <= 0) return false;
      return /餐|饭|食|菜|外卖|咖啡|奶茶|早餐|午餐|晚餐/.test(String((x.category || '') + ' ' + (x.title || '')));
    });
    var foodExpenseMap = {};
    foodExpenses.forEach(function (x) { var dk = String(x.date).slice(0, 10); foodExpenseMap[dk] = { v: (foodExpenseMap[dk] ? foodExpenseMap[dk].v : 0) + Number(x.amount) }; });
    var monthKey = today.slice(0, 7);
    var monthFoodSpend = foodExpenses.filter(function (x) { return String(x.date).slice(0, 7) === monthKey; }).reduce(function (a, x) { return a + Number(x.amount); }, 0);
    var mealBudget = prefs.mealBudget != null && prefs.mealBudget !== '' && isFinite(Number(prefs.mealBudget)) ? Number(prefs.mealBudget) : null;
    var mealNames = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐' };
    if (st.mealFilter && !['全部', 'breakfast', 'lunch', 'dinner'].includes(st.mealFilter)) st.mealFilter = '全部';
    var detailListHtml = function () {
      var html = '<div class="wr-mi-filter-row"><label class="wr-mi-filter">餐次筛选 <select class="glass-input" data-mi-meal-filter>' + [['全部', '全部餐次'], ['breakfast', '早餐'], ['lunch', '午餐'], ['dinner', '晚餐']].map(function (o) { return '<option value="' + o[0] + '"' + (st.mealFilter === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label></div>';
      html += recordDateNavHtml(st);
      var day = entries.filter(function (e) { return e.date === st.recordDate; })[0];
      if (!day) html += '<div class="wr-mi-empty">' + esc(st.recordDate) + ' 没有饮食记录。</div>';
      else {
        var showMeals = st.mealFilter === '全部' ? ['breakfast', 'lunch', 'dinner'] : [st.mealFilter];
        html += '<div class="wr-mi-record-item"><strong>' + esc(day.date) + (st.mealFilter === '全部' ? ' · 完成 ' + day.done + '/3 餐' : ' · ' + mealNames[st.mealFilter] + (day.raw[st.mealFilter] ? '已打卡' : '未打卡')) + '</strong><span>' + showMeals.map(function (m) { return mealNames[m] + '：' + (day.raw[m] ? '已吃' : '未记录'); }).join('；') + (day.note ? ' · 备注：' + esc(day.note) : '') + (day.foods.length ? ' · 食物：' + esc(day.foods.join('、')) : '') + (day.calories != null ? ' · ' + day.calories + ' 千卡' : '') + '</span></div>';
      }
      var recent = entries.slice().reverse().slice(0, 6);
      html += '<div class="wr-mi-sub-title">最近记录</div>';
      html += recent.length ? '<div class="wr-mi-chip-row">' + recent.map(function (e) {
        var okMeal = st.mealFilter === '全部' ? e.done > 0 : !!e.raw[st.mealFilter];
        if (st.mealFilter !== '全部' && !okMeal) return '';
        return '<button type="button" class="mini-chip-btn' + (st.recordDate === e.date ? ' active' : '') + '" data-mi-pick-date="' + esc(e.date) + '">' + esc(fmtDate(e.date)) + ' · ' + (st.mealFilter === '全部' ? (e.done + '/3 餐') : (e.raw[st.mealFilter] ? '已打卡' : '未打卡')) + '</button>';
      }).join('') + '</div>' : '<div class="wr-mi-empty">还没有饮食记录。</div>';
      return html;
    };
    var details =
      '<div class="wr-mi-grid-2">' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">餐次分布（按已打卡次数）</div>' +
          (entries.length ? '<div data-mi-chart="mealDist"></div>' : '<div class="wr-mi-empty">还没有饮食打卡记录，暂无餐次分布。</div>') +
        '</div>' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">饮水趋势</div>' +
          (waterDates.length ? '<div data-mi-chart="water"></div><p class="wr-mi-small-p">仅使用明确记录了 ml/毫升 的数据；没有 ml 记录时不估算。</p>' : '<div class="wr-mi-empty">还没有饮水记录（需要明确 ml/毫升 或饮水量字段），暂无法绘制补水趋势，也不会按杯数猜测。</div>') +
        '</div>' +
      '</div>' +
      '<div class="wr-mi-grid-2">' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">营养结构（蛋白质 / 碳水 / 脂肪）</div>' +
          (hasMacros ? '<div data-mi-chart="macros"></div><p class="wr-mi-small-p">来源：记录中同时包含蛋白质/碳水/脂肪数值的 ' + macroEntries.length + ' 天（最近 30 条汇总，单位克）。</p>' : '<div class="wr-mi-empty">现有饮食记录没有同时包含蛋白质/碳水/脂肪的可靠数值字段，暂不展示营养结构图，也不会用推荐方案估算实际摄入。</div>') +
        '</div>' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">偏好与常吃食物</div>' +
          '<div class="wr-mi-kv"><span>当前目标</span><strong>' + esc(goalOption ? goalOption.label : (prefs.goal || '未设置')) + '</strong></div>' +
          '<div class="wr-mi-kv"><span>忌口/过敏</span><strong>' + (allergies.length ? esc(allergies.join('、')) : '未填写（不推测）') + '</strong></div>' +
          '<div class="wr-mi-kv"><span>现有食材</span><strong>' + esc(prefs.ingredients || '未填写') + '</strong></div>' +
          '<div class="wr-mi-kv"><span>常吃食物</span><strong>' + (foodList.length ? esc(foodList.slice(0, 5).map(function (f) { return f + '×' + foodCounts[f]; }).join('、')) : '记录里没有具体菜品字段') + '</strong></div>' +
          '<div class="wr-mi-plan-form"><label>自定义饮食目标<input class="glass-input" data-mi-meal-custom-goal value="' + esc(prefs.customMealGoal || '') + '" placeholder="如：工作日自己做饭 2 次" /></label><label>月度餐饮预算(元，可选)<input class="glass-input" type="number" min="0" data-mi-meal-budget value="' + esc(mealBudget != null ? mealBudget : '') + '" placeholder="不填则不显示预算" /></label></div>' +
          '<button type="button" class="glass-btn accent" data-mi-action="meal-save-goal">保存自定义目标</button>' +
        '</div>' +
      '</div>' +
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">餐饮支出与预算（若已关联消费记录）</div>' +
        (foodExpenses.length ? '<div data-mi-chart="foodExpense"></div><p class="wr-mi-small-p">' + (mealBudget != null ? ('本月已记录餐饮支出 ' + fmt1(monthFoodSpend) + ' 元 / 预算 ' + fmt1(mealBudget) + ' 元，' + (monthFoodSpend > mealBudget ? ('已超出预算约 ' + fmt1(monthFoodSpend - mealBudget) + ' 元（中性提醒，不评价消费方式）') : ('剩余约 ' + fmt1(mealBudget - monthFoodSpend) + ' 元')) + '。') : '还没有设置月度餐饮预算；只展示已记录的餐饮支出，这里只做中性提醒与记录，不评价消费方式。') + ' 仅统计人民币餐饮类消费记录。</p>' : '<div class="wr-mi-empty">未找到关联的餐饮消费记录，暂不展示预算/支出趋势；可在「记一笔」中记录带餐饮分类或关键词的消费。</div>') +
      '</div>' +
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">按日期 / 餐次查看记录</div><div data-mi-detail-list>' + detailListHtml() + '</div></div>';

    function openMealPlanDraft() {
      if (!plan && !planDishes.length) { toast('暂无可用饮食方案，无法生成草稿'); return; }
      var dishText = plan ? ('早餐：' + (plan.breakfast ? plan.breakfast.dish : '—') + '；午餐：' + (plan.lunch ? plan.lunch.dish : '—') + '；晚餐：' + (plan.dinner ? plan.dinner.dish : '—')) : planDishes.join('、');
      var why = '依据当前本机饮食偏好生成的方案参考：' + (plan ? (plan.name + '（约 ' + plan.totalCalories + ' 千卡）') : '按现有食材推荐') + '。' + dishText + '。' + (allergies.length ? ' 你的忌口/过敏（你主动填写）：' + allergies.join('、') + '。' : ' 未推断任何过敏信息。') + ' 仅为建议草稿，仅供参考。';
      INS.openDraft({
        title: '生成今日饮食安排待办草稿', source: '饮食方案 · 本机规则推荐（参考）', why: why,
        target: 'todo', targetLabel: '待办',
        fields: [
          { name: 'title', label: '待办标题', value: '今日饮食安排：' + (plan ? plan.name : '按现有食材备餐') },
          { name: 'dueDate', label: '日期', type: 'date', value: todayKey() },
          { name: 'dueTime', label: '时间', type: 'time', value: '08:30' },
          { name: 'category', label: '分类', type: 'select', value: 'life', options: [{ value: 'life', label: '生活' }, { value: 'work', label: '工作' }] },
          { name: 'priority', label: '优先级', type: 'select', value: '2', options: [{ value: '1', label: '高' }, { value: '2', label: '普通' }, { value: '3', label: '低' }] }
        ], note: '确认前不会写入待办；写入后可在结果中撤销。'
      });
    }
    function openShoppingDraft() {
      var ingr = String(prefs.ingredients || '').trim();
      if (!ingr) { toast('尚未在偏好中填写现有食材/想采购的内容，无法生成采购清单草稿（不猜测）'); return; }
      INS.openDraft({
        title: '生成采购清单待办草稿', source: '饮食偏好 · 你主动填写的食材/忌口', why: '依据你在饮食偏好中明确填写的内容：「' + ingr + '」' + (allergies.length ? '；忌口/过敏：' + allergies.join('、') : '') + '。不会自动添加未填写的食材。',
        target: 'todo', targetLabel: '待办',
        fields: [
          { name: 'title', label: '待办标题', value: '采购清单：' + ingr.slice(0, 60) },
          { name: 'dueDate', label: '日期', type: 'date', value: todayKey() },
          { name: 'dueTime', label: '时间', type: 'time', value: '18:00' },
          { name: 'category', label: '分类', type: 'select', value: 'life', options: [{ value: 'life', label: '生活' }, { value: 'work', label: '工作' }] },
          { name: 'priority', label: '优先级', type: 'select', value: '2', options: [{ value: '1', label: '高' }, { value: '2', label: '普通' }, { value: '3', label: '低' }] }
        ], note: '确认前不会写入待办；写入后可在结果中撤销。'
      });
    }
    var nextMealKey = todayLog ? ['breakfast', 'lunch', 'dinner'].filter(function (k) { return !todayLog.raw[k]; })[0] || '' : 'breakfast';
    var nextMealLabel = ({ breakfast: '早餐', lunch: '午餐', dinner: '晚餐' })[nextMealKey] || '';
    var actions =
      '<button type="button" class="glass-btn accent" data-mi-action="meal-record-next"' + (nextMealKey ? '' : ' disabled') + '>' + (nextMealKey ? ('记录' + nextMealLabel) : '今日三餐已记录') + '</button>' +
      '<button type="button" class="glass-btn" data-mi-action="meal-plan-draft">生成今日饮食安排草稿</button>' +
      '<button type="button" class="glass-btn" data-mi-action="meal-shopping-draft">生成采购清单草稿</button>' +
      '<button type="button" class="glass-btn" data-mi-toggle-details>' + ((uiMode === 'detailed' || st.detailOpen) ? '收起详情' : '查看详情') + '</button>';

    return {
      mod: 'meals', title: '饮食概览', subtitle: subtitle, overviewHtml: overview, mainTitle: rangeBarHtml('meals', st, trend.periodLabel, st.offset < 0),
      mainConfig: mainConfig, explain: explain, actionsHtml: actions, detailsHtml: details, detailListHtml: detailListHtml,
      chartCaption: '口径：' + RANGE_UNIT[st.range] + '，按有打卡字段的日期计算平均用餐完成率（已打卡餐数 / 3）；未记录的日期不计入。当前周期：' + trend.periodLabel + '。',
      drawDetails: function (root) {
        if (!INS.renderChart) return;
        if (entries.length) {
          var de = $('[data-mi-chart="mealDist"]', root);
          if (de) {
            var counts = [0, 0, 0];
            entries.forEach(function (e) { if (e.raw.breakfast) counts[0]++; if (e.raw.lunch) counts[1]++; if (e.raw.dinner) counts[2]++; });
            INS.renderChart(de, { type: 'donut', title: '餐次分布', labels: ['早餐', '午餐', '晚餐'], values: counts, unit: ' 次', centerLabel: counts[0] + counts[1] + counts[2] + ' 次', color: '#c09358', summary: '餐次分布：早餐 ' + counts[0] + ' 次、午餐 ' + counts[1] + ' 次、晚餐 ' + counts[2] + ' 次', onPointClick: function (i) { setPointDetail(root.closest('.wr-mi-panel') || root, ['早餐', '午餐', '晚餐'][i] + '已打卡 ' + counts[i] + ' 次（基于你的主动打卡记录）。'); } });
          }
        }
        if (waterDates.length) {
          var we = $('[data-mi-chart="water"]', root);
          if (we) {
            var wt = buildTrend(st.range, st.offset, waterMap, { agg: 'avg' });
            INS.renderChart(we, { type: 'bar', title: '饮水趋势（ml）', labels: wt.labels, values: wt.values, unit: ' ml', color: '#2563eb', minPoints: 2, emptyText: '当前周期内没有饮水记录。', summary: '饮水趋势：' + wt.labels.map(function (l, i) { return l + ' ' + fmt1(wt.values[i]) + ' ml'; }).join('；'), onPointClick: function (i, p) { setPointDetail(root.closest('.wr-mi-panel') || root, p.label + '：平均 ' + fmt1(p.value) + ' ml（仅统计有明确 ml 记录的日期）。'); } });
          }
        }
        if (hasMacros) {
          var me = $('[data-mi-chart="macros"]', root);
          if (me) INS.renderChart(me, { type: 'donut', title: '营养结构汇总（克）', labels: ['蛋白质', '碳水', '脂肪'], values: macroSums, unit: ' g', centerLabel: '最近 ' + macroEntries.slice(-30).length + ' 条', color: '#2f9e72', summary: '营养结构（最近最多 30 条汇总）：蛋白质 ' + fmt1(macroSums[0]) + ' 克、碳水 ' + fmt1(macroSums[1]) + ' 克、脂肪 ' + fmt1(macroSums[2]) + ' 克' });
        }
        if (foodExpenses.length) {
          var ee = $('[data-mi-chart="foodExpense"]', root);
          if (ee) {
            var et = buildTrend(st.range, st.offset, foodExpenseMap, { agg: 'sum' });
            INS.renderChart(ee, { type: 'bar', title: '餐饮支出趋势（元）', labels: et.labels, values: et.values, unit: ' 元', color: '#e0653a', minPoints: 2, emptyText: '当前周期内没有餐饮消费记录。', summary: '餐饮支出：' + et.labels.map(function (l, i) { return l + ' ' + fmt1(et.values[i]) + ' 元'; }).join('；'), onPointClick: function (i, p) { setPointDetail(root.closest('.wr-mi-panel') || root, p.label + '：已记录餐饮支出 ' + fmt1(p.value) + ' 元（人民币，仅统计已记录消费）。'); } });
          }
        }
      },
      onAction: function (act, root) {
        if (act === 'meal-record-next') {
          if (!nextMealKey) { toast('今天三餐都已打卡'); return true; }
          var pill = document.querySelector('#modal-body [data-toggle-meal="' + nextMealKey + '"]');
          if (pill) { pill.click(); return true; }
          var targetEl = document.querySelector('#modal-body .meal-pills, #modal-body [data-toggle-meal]');
          if (targetEl) { try { targetEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {} }
          toast('请在下方饮食记录中勾选' + nextMealLabel);
          return true;
        }
        if (act === 'meal-plan-draft') { openMealPlanDraft(); return true; }
        if (act === 'meal-shopping-draft') { openShoppingDraft(); return true; }
        if (act === 'meal-save-goal') {
          var cg = $('[data-mi-meal-custom-goal]', root), mb = $('[data-mi-meal-budget]', root);
          if (!state.meals) state.meals = { prefs: {}, logs: {} };
          state.meals.prefs = state.meals.prefs || {};
          state.meals.prefs.customMealGoal = cg ? String(cg.value || '').trim().slice(0, 80) : '';
          state.meals.prefs.mealBudget = mb && String(mb.value || '').trim() !== '' && isFinite(Number(mb.value)) ? Math.max(0, Number(mb.value)) : null;
          saveStateAndReload(state);
          toast('饮食自定义目标已保存');
          return true;
        }
        return false;
      }
    };
  }

  /* ======================================================================
     心情 / 健康
     ====================================================================== */
  var MOOD_LABELS = { calm: '平静', energy: '元气', focus: '专注', sleepy: '犯困', low: '低落' };
  var MOOD_SCORES = { low: 1, sleepy: 2, calm: 3, focus: 4, energy: 5 };
  var MOOD_ORDER = ['low', 'sleepy', 'calm', 'focus', 'energy'];
  var DEFAULT_MOOD_METRICS = [{ key: 'energy', label: '精力', min: 1, max: 5 }];
  function moodDefs(state) {
    var meta = (state && state.moodMeta) || {};
    var defs = Array.isArray(meta.metricsDefs) ? meta.metricsDefs.filter(function (d) { return d && d.key && d.label; }) : [];
    return defs.length ? defs : DEFAULT_MOOD_METRICS.slice();
  }
  function buildMood(state) {
    var st = getPanelState('mood');
    var today = todayKey();
    var moods = (state && state.moods) || {};
    var moodMeta = (state && state.moodMeta) || {};
    var defs = moodDefs(state);
    var recs = [];
    Object.keys(moods).forEach(function (dk) {
      if (!validDateKey(dk)) return;
      var mk = moods[dk];
      if (!mk) return;
      var meta = moodMeta[dk] && typeof moodMeta[dk] === 'object' ? moodMeta[dk] : {};
      recs.push({
        date: dk, mood: String(mk), label: MOOD_LABELS[mk] || String(mk), score: MOOD_SCORES[mk] != null ? MOOD_SCORES[mk] : null,
        tags: Array.isArray(meta.tags) ? meta.tags.filter(Boolean).map(String) : [],
        note: String(meta.note || ''),
        metrics: meta.metrics && typeof meta.metrics === 'object' ? meta.metrics : {},
        weather: meta.weather && typeof meta.weather === 'object' ? meta.weather : null
      });
    });
    recs.sort(function (a, b) { return a.date.localeCompare(b.date); });
    var scoreMap = {};
    recs.forEach(function (r) { if (r.score != null) scoreMap[r.date] = { v: r.score }; });
    var todayRec = recs.filter(function (r) { return r.date === today; })[0] || null;
    var latest = recs.filter(function (r) { return r.date <= today; }).slice(-1)[0] || null;
    var last7Start = dateKey(addDays(new Date(), -6));
    var last30Start = dateKey(addDays(new Date(), -29));
    var rec7 = recs.filter(function (r) { return r.date >= last7Start && r.date <= today; }).length;
    var rec30 = recs.filter(function (r) { return r.date >= last30Start && r.date <= today; }).length;
    var subtitle = '来源：本机心情记录（你主动记录）· 最近记录 ' + (latest ? latest.date : '暂无') + ' · 不构成医疗诊断';
    var recent3 = recs.filter(function (r) { return r.date >= dateKey(addDays(new Date(), -2)) && r.date <= today; });
    var lowCount = recent3.filter(function (r) { return r.mood === 'low' || r.mood === 'sleepy'; }).length;
    var gentle;
    if (!recs.length) gentle = '还没有心情记录；当你愿意时，可以记下今天的感受与触发事件，这里会帮你回看趋势。没有记录也没关系。';
    else if (lowCount >= 2) gentle = '最近 3 天中有 ' + lowCount + ' 天记录了「低落/犯困」。先允许自己慢一点，保证休息和饮水，做一件很小的事就好。如果这种状态持续两周以上或明显影响生活，可以考虑和信任的人或专业人士聊聊。这只是温和提醒，不构成医疗诊断。';
    else if (todayRec && (todayRec.mood === 'low' || todayRec.mood === 'sleepy')) gentle = '今天记录了「' + todayRec.label + '」。今天不必逼自己完成很多事，先照顾好基本节奏；如持续不适可寻求专业支持（非诊断）。';
    else if (todayRec) gentle = '今天记录了「' + todayRec.label + '」。留意是什么让你有这个感受，也欢迎记下触发标签帮助以后回看（仅作自我观察，不作诊断）。';
    else gentle = '最近一次记录是 ' + (latest ? latest.date + '「' + latest.label + '」' : '暂无') + '。今天想记录时随时可以记一笔；这些记录只保存在本机。';
    var focusText = !recs.length ? '还没有心情记录，先记录今天的心情与触发标签，之后才能查看趋势和关联。' : (todayRec ? ('今天已记录「' + todayRec.label + '」' + (todayRec.tags.length ? '，标签：' + todayRec.tags.join('、') : '') + '；记录频率：近 7 天 ' + rec7 + ' 天。') : ('今天还没有心情记录；最近一次是 ' + latest.date + '「' + latest.label + '」。'));
    var overview =
      statHtml('今日心情', todayRec ? todayRec.label : '未记录', todayRec ? (todayRec.tags.length ? '标签：' + todayRec.tags.join('、') : '未添加触发标签') : '可点击下方按钮记录') +
      statHtml('近 7 天记录', rec7 + ' 天', '记录频率（近 7 天）') +
      statHtml('近 30 天记录', rec30 + ' 天', rec30 ? ('覆盖 ' + Math.round(rec30 / 30 * 100) + '% 的天数') : '暂无记录') +
      statHtml('最近一次', latest ? latest.label : '—', latest ? latest.date : '暂无记录') +
      '<div class="wr-mi-focus"><span class="wr-mi-focus-label">最该关注</span><span>' + esc(focusText) + '</span></div>' +
      '<div class="wr-mi-focus wr-mi-focus-mode"><span class="wr-mi-focus-label">温和提醒</span><span>' + esc(gentle) + '</span></div>';
    var trend = buildTrend(st.range, st.offset, scoreMap, { agg: 'avg' });
    var mainConfig = {
      type: 'line', title: '心情趋势（固定顺序，仅作自我观察）', seriesLabel: '心情顺序值', labels: trend.labels, values: trend.values,
      unit: '', color: '#6b57d6', minPoints: 2,
      emptyText: '最近还没有心情记录，无法绘制心情趋势；记录两天以上后可查看变化。',
      summary: '心情趋势（固定顺序：低落1/犯困2/平静3/专注4/元气5，仅作展示，不是心理量表）：' + trend.labels.map(function (l, i) { return l + ' ' + fmt1(trend.values[i]); }).join('；'),
      onPointClick: function (i, p) {
        var b = trend.buckets[i]; if (!b) return;
        var lines = b.keys.map(function (k) { var r = recs.filter(function (x) { return x.date === k; })[0]; return r ? (k + '：' + r.label + (r.tags.length ? ' · 标签 ' + r.tags.join('、') : '') + (r.note ? ' · ' + r.note : '')) : k; });
        setPointDetail(rootOfMod('mood'), lines.join('；') + (b.keys.length > 1 ? '（该周期平均顺序值 ' + fmt1(p.value) + '）' : ''));
      }
    };
    st._trend = trend;
    var explain = [];
    if (!recs.length) explain.push('目前没有心情记录；趋势、触发标签、关联观察与自定义指标均保持为空，不展示模拟数据。');
    else {
      var dist = {};
      recs.forEach(function (r) { dist[r.mood] = (dist[r.mood] || 0) + 1; });
      explain.push('心情分布：' + MOOD_ORDER.filter(function (k) { return dist[k]; }).map(function (k) { return MOOD_LABELS[k] + ' ' + dist[k] + ' 天'; }).join('、') + '。固定顺序值仅用于展示趋势，不是诊断或心理量表。');
      explain.push('记录频率：近 7 天 ' + rec7 + ' 天，近 30 天 ' + rec30 + ' 天（' + Math.round(rec30 / 30 * 100) + '%）。记录频率仅表示主动记录天数，不代表症状频率。');
      if (!recs.some(function (r) { return r.tags.length; })) explain.push('触发标签：还没有填写触发标签；标签只来自你主动填写，不自动推断原因。');
      else explain.push('触发标签：来自你主动填写，可在下方查看标签分布；不推断因果。');
    }
    var tagCounts = {};
    recs.forEach(function (r) { r.tags.forEach(function (t) { tagCounts[t] = (tagCounts[t] || 0) + 1; }); });
    var tags = Object.keys(tagCounts).sort(function (a, b) { return tagCounts[b] - tagCounts[a]; });
    var sleepLogs = (state && state.sleep && state.sleep.logs) || {};
    var fitnessLogs = (state && state.fitness && state.fitness.logs) || {};
    var sportsLogs = (state && state.sports && state.sports.logs) || {};
    var exDates = {};
    Object.keys(fitnessLogs).forEach(function (d) { var l = fitnessLogs[d]; if (l && (l.done || Number(l.minutes) > 0)) exDates[d] = true; });
    Object.keys(sportsLogs).forEach(function (d) { if (sportsLogs[d] && (sportsLogs[d].activity || sportsLogs[d].minutes)) exDates[d] = true; });
    var relation = [];
    var moodDates = recs.map(function (r) { return r.date; }).filter(function (d) { return d >= last30Start; });
    var withSleep = moodDates.filter(function (d) { var l = sleepLogs[d]; return l && l.hours != null && isFinite(Number(l.hours)); });
    if (withSleep.length >= 2) {
      var lowSleep = withSleep.filter(function (d) { var rr = recs.filter(function (r) { return r.date === d; })[0]; return rr && (rr.mood === 'low' || rr.mood === 'sleepy'); });
      var avgAll = withSleep.reduce(function (a, d) { return a + Number(sleepLogs[d].hours); }, 0) / withSleep.length;
      var avgLow = lowSleep.length ? lowSleep.reduce(function (a, d) { return a + Number(sleepLogs[d].hours); }, 0) / lowSleep.length : null;
      relation.push('与睡眠记录：近 30 天同时有心情和睡眠记录的 ' + withSleep.length + ' 天，平均睡眠 ' + fmt1(avgAll) + ' 小时' + (avgLow != null ? ('；记录低落/犯困的 ' + lowSleep.length + ' 天平均睡眠 ' + fmt1(avgLow) + ' 小时') : '') + '。可能相关，仅供参考，不代表因果或诊断。');
    } else relation.push('与睡眠记录：近 30 天同时具备心情与睡眠记录的天数不足 2 天，暂无法观察关联。');
    var withEx = moodDates.filter(function (d) { return exDates[d]; });
    if (moodDates.length >= 2) {
      relation.push('与运动记录：近 30 天有心情记录的 ' + moodDates.length + ' 天中，' + withEx.length + ' 天同日有运动记录。可能相关，仅供参考，不代表因果。');
    } else relation.push('与运动记录：心情记录不足 2 天，暂无法观察关联。');
    var withWeather = recs.filter(function (r) { return r.weather && r.weather.condition; });
    if (withWeather.length >= 2) {
      var wCounts = {};
      withWeather.forEach(function (r) { var k = String(r.weather.condition); wCounts[k] = (wCounts[k] || 0) + 1; });
      relation.push('与记录时天气：在你记录心情时同时保存了天气的 ' + withWeather.length + ' 天中，' + Object.keys(wCounts).map(function (k) { return k + ' ' + wCounts[k] + ' 天'; }).join('、') + '。可能相关，仅供参考，不代表因果。');
    } else relation.push('与天气记录：当前天气只保留当前快照，历史心情记录也没有保存当天天气，因此暂不展示天气关联（不推测）。');
    var metricCharts = defs.map(function (def, idx) {
      var vals = recs.filter(function (r) { return r.metrics && r.metrics[def.key] != null && r.metrics[def.key] !== '' && isFinite(Number(r.metrics[def.key])); });
      return '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">自定义指标 · ' + esc(def.label) + '（' + esc(def.min) + '–' + esc(def.max) + '）</div>' +
        (vals.length >= 2 ? '<div data-mi-chart="metric-' + idx + '"></div>' : '<div class="wr-mi-empty">指标「' + esc(def.label) + '」只有 ' + vals.length + ' 条记录' + (vals.length === 1 ? '，还需要 1 条才能形成趋势。' : '，记录两次以上后可查看趋势。') + '</div>') +
        '<p class="wr-mi-small-p">来源：你在记录心情时主动填写的自定义指标数值，仅作自我观察。</p></div>';
    }).join('');
    var detailListHtml = function () {
      var html = recordDateNavHtml(st);
      var dayRec = recs.filter(function (r) { return r.date === st.recordDate; })[0];
      if (!dayRec) html += '<div class="wr-mi-empty">' + esc(st.recordDate) + ' 没有心情记录。</div>';
      else {
        html += '<div class="wr-mi-record-item"><strong>' + esc(dayRec.date) + ' · ' + esc(dayRec.label) + '</strong><span>' + (dayRec.tags.length ? '触发标签：' + esc(dayRec.tags.join('、')) : '未填写触发标签') + (dayRec.note ? ' · 备注：' + esc(dayRec.note) : '') + (Object.keys(dayRec.metrics).length ? ' · 指标：' + esc(Object.keys(dayRec.metrics).map(function (k) { var df = defs.filter(function (d) { return d.key === k; })[0]; return (df ? df.label : k) + ' ' + dayRec.metrics[k]; }).join('、')) : '') + '</div>';
      }
      var recent = recs.slice().reverse().slice(0, 8);
      html += '<div class="wr-mi-sub-title">最近记录</div>';
      html += recent.length ? '<div class="wr-mi-chip-row">' + recent.map(function (r) { return '<button type="button" class="mini-chip-btn' + (st.recordDate === r.date ? ' active' : '') + '" data-mi-pick-date="' + esc(r.date) + '">' + esc(fmtDate(r.date)) + ' · ' + esc(r.label) + '</button>'; }).join('') + '</div>' : '<div class="wr-mi-empty">还没有心情记录。</div>';
      return html;
    };
    var details =
      '<div class="wr-mi-grid-2">' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">触发标签分布（仅来自你主动填写）</div>' +
          (tags.length ? '<div data-mi-chart="tags"></div><p class="wr-mi-small-p">标签由你主动选择和填写，系统不推断情绪原因。</p>' : '<div class="wr-mi-empty">还没有填写触发标签，暂无法统计标签分布；下一次记录时可以填写。</div>') +
        '</div>' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">与睡眠 / 运动 / 天气记录关联观察</div><ul class="wr-mi-list">' + relation.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
      '</div>' +
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">自定义指标</div><div class="wr-mi-plan-form"><label>新增指标名称<input class="glass-input" data-mi-mood-metric-name maxlength="12" placeholder="如：压力 / 睡眠感受" /></label><button type="button" class="glass-btn" data-mi-action="mood-add-metric">添加自定义指标</button></div><p class="wr-mi-small-p">自定义指标范围 1–5，由你自行定义含义，仅用于自我观察，不作诊断。</p></div>' +
      '<div class="wr-mi-grid-2">' + metricCharts + '</div>' +
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">心情记录（按日期查看）</div><div data-mi-detail-list>' + detailListHtml() + '</div></div>' +
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">导出与删除</div><p class="wr-mi-small-p">记录只保存在本机；你可以导出全部心情数据（JSON），或仅删除今天的记录。删除与导出都由你主动点击触发。</p><div class="wr-mi-actions wr-mi-actions-inline"><button type="button" class="glass-btn" data-mi-action="mood-export">导出心情记录</button><button type="button" class="glass-btn" data-mi-action="mood-delete"' + ((todayRec || moodMeta[today]) ? '' : ' disabled') + '>删除今日心情记录</button></div></div>';

    var actions =
      '<button type="button" class="glass-btn accent" data-mi-action="mood-record">记录今日心情</button>' +
      '<button type="button" class="glass-btn" data-mi-toggle-details>' + ((uiMode === 'detailed' || st.detailOpen) ? '收起详情' : '查看详情') + '</button>' +
      '<button type="button" class="glass-btn" data-mi-action="mood-export">导出记录</button>' +
      '<button type="button" class="glass-btn" data-mi-action="mood-delete"' + ((todayRec || moodMeta[today]) ? '' : ' disabled') + '>删除今日记录</button>';

    function openMoodDraft() {
      var cur = todayRec || {};
      var fields = [
        { name: 'mood', label: '今天的心情', type: 'select', value: cur.mood || 'calm', options: MOOD_ORDER.map(function (k) { return { value: k, label: MOOD_LABELS[k] }; }) },
        { name: 'tags', label: '触发标签（逗号分隔，可选）', value: (cur.tags || []).join('，') },
        { name: 'note', label: '备注（可选）', type: 'textarea', value: cur.note || '' }
      ];
      defs.forEach(function (d) {
        fields.push({ name: 'metric:' + d.key, label: d.label + '（' + d.min + '–' + d.max + '，可选）', type: 'number', value: cur.metrics && cur.metrics[d.key] != null ? cur.metrics[d.key] : '' });
      });
      var prevMood = Object.prototype.hasOwnProperty.call(moods, today) ? moods[today] : null;
      var prevMeta = moodMeta[today] ? JSON.parse(JSON.stringify(moodMeta[today])) : null;
      INS.openDraft({
        title: '记录今日心情草稿', source: '心情记录 · 本机 / 仅自我观察', why: '记录今天的心情、你主动填写的触发标签与自定义指标。这些内容只保存在本机，不用于诊断；确认前不会写入。',
        target: 'custom', targetLabel: '心情记录',
        fields: fields, note: '确认后才保存今天的心情记录；保存后可在结果中撤销恢复原记录。',
        onConfirm: function (vals) {
          var mk = MOOD_LABELS[vals.mood] ? vals.mood : 'calm';
          var tagsArr = String(vals.tags || '').split(/[,，、;；]/).map(function (x) { return x.trim().slice(0, 12); }).filter(Boolean);
          tagsArr = tagsArr.filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, 10);
          var metrics = {};
          defs.forEach(function (d) {
            var raw = vals['metric:' + d.key];
            if (raw != null && String(raw).trim() !== '' && isFinite(Number(raw))) {
              var v = Number(raw);
              metrics[d.key] = Math.max(d.min != null ? d.min : 1, Math.min(d.max != null ? d.max : 5, v));
            }
          });
          state.moods = state.moods || {};
          state.moodMeta = state.moodMeta || {};
          state.moodMeta.metricsDefs = defs.slice();
          state.moodMeta[today] = {
            tags: tagsArr, note: String(vals.note || '').trim().slice(0, 200), metrics: metrics,
            weather: state.weather ? { condition: state.weather.condition || '', temperature: state.weather.temperature != null ? state.weather.temperature : null } : null,
            updatedAt: new Date().toISOString()
          };
          state.moods[today] = mk;
          saveStateAndReload(state);
          return true;
        },
        undo: function () {
          state.moods = state.moods || {};
          state.moodMeta = state.moodMeta || {};
          if (prevMood != null) state.moods[today] = prevMood; else delete state.moods[today];
          if (prevMeta) state.moodMeta[today] = prevMeta; else delete state.moodMeta[today];
          saveStateAndReload(state);
        }
      });
    }
    function exportMood() {
      var data = { exportedAt: new Date().toISOString(), moods: state.moods || {}, moodMeta: state.moodMeta || {} };
      var json = JSON.stringify(data, null, 2);
      try { window.__wrLastMoodExport = json; } catch (_) {}
      try {
        var blob = new Blob([json], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url; a.download = 'mood-health-export-' + today + '.json';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { try { URL.revokeObjectURL(url); } catch (_) {} }, 1000);
      } catch (_) {}
      toast('已导出心情记录（JSON）');
    }
    function deleteMoodDraft() {
      var prevMood = Object.prototype.hasOwnProperty.call(moods, today) ? moods[today] : null;
      var prevMeta = moodMeta[today] ? JSON.parse(JSON.stringify(moodMeta[today])) : null;
      if (prevMood == null && prevMeta == null) { toast('今天没有心情记录可删除'); return; }
      INS.openDraft({
        title: '删除今日心情记录', source: '心情记录 · 本机', why: '将删除 ' + today + ' 的心情、触发标签、备注与自定义指标记录。只影响今天的记录，其他日期不受影响。确认前不会删除，删除后可在结果中撤销恢复。',
        target: 'custom', targetLabel: '删除今日记录', fields: [], note: '删除记录是敏感操作，请确认后再继续。',
        onConfirm: function () {
          state.moods = state.moods || {};
          state.moodMeta = state.moodMeta || {};
          delete state.moods[today]; delete state.moodMeta[today];
          saveStateAndReload(state);
          return true;
        },
        undo: function () {
          state.moods = state.moods || {};
          state.moodMeta = state.moodMeta || {};
          if (prevMood != null) state.moods[today] = prevMood;
          if (prevMeta) state.moodMeta[today] = prevMeta;
          saveStateAndReload(state);
        }
      });
    }
    return {
      mod: 'mood', title: '心情与健康', subtitle: subtitle, overviewHtml: overview, mainTitle: rangeBarHtml('mood', st, trend.periodLabel, st.offset < 0),
      mainConfig: mainConfig, explain: explain, actionsHtml: actions, detailsHtml: details, detailListHtml: detailListHtml,
      chartCaption: '口径：' + RANGE_UNIT[st.range] + '，按天记录固定顺序值（低落1/犯困2/平静3/专注4/元气5）并在周期内取平均；仅用于自我观察，不是心理量表或诊断。当前周期：' + trend.periodLabel + '。',
      drawDetails: function (root) {
        if (!INS.renderChart) return;
        if (tags.length) {
          var te = $('[data-mi-chart="tags"]', root);
          if (te) INS.renderChart(te, { type: 'donut', title: '触发标签分布（次数）', labels: tags, values: tags.map(function (t) { return tagCounts[t]; }), unit: ' 次', centerLabel: tags.reduce(function (a, t) { return a + tagCounts[t]; }, 0) + ' 次', color: '#6b57d6', summary: '触发标签分布：' + tags.map(function (t) { return t + ' ' + tagCounts[t] + ' 次'; }).join('；'), onPointClick: function (i) { setPointDetail(root.closest('.wr-mi-panel') || root, '标签「' + tags[i] + '」出现 ' + tagCounts[tags[i]] + ' 次（仅来自你主动填写的标签）。'); } });
        }
        defs.forEach(function (def, idx) {
          var vals = recs.filter(function (r) { return r.metrics && r.metrics[def.key] != null && r.metrics[def.key] !== '' && isFinite(Number(r.metrics[def.key])); });
          if (vals.length < 2) return;
          var el = $('[data-mi-chart="metric-' + idx + '"]', root);
          if (!el) return;
          var map = {}; vals.forEach(function (r) { map[r.date] = { v: Number(r.metrics[def.key]) }; });
          var tr = buildTrend(st.range, st.offset, map, { agg: 'avg' });
          INS.renderChart(el, { type: 'line', title: def.label + '趋势（' + def.min + '–' + def.max + '）', labels: tr.labels, values: tr.values, unit: '', color: COLORS[(idx + 1) % COLORS.length], minPoints: 2, emptyText: '当前周期内没有该指标的记录。', summary: def.label + '：' + tr.labels.map(function (l, i) { return l + ' ' + fmt1(tr.values[i]); }).join('；'), onPointClick: function (i, p) { setPointDetail(root.closest('.wr-mi-panel') || root, p.label + '：' + def.label + '平均 ' + fmt1(p.value) + '（由你主动填写）。'); } });
        });
      },
      onAction: function (act, root) {
        if (act === 'mood-record') { openMoodDraft(); return true; }
        if (act === 'mood-export') { exportMood(); return true; }
        if (act === 'mood-delete') { deleteMoodDraft(); return true; }
        if (act === 'mood-add-metric') {
          var inp = $('[data-mi-mood-metric-name]', root);
          var name = inp ? String(inp.value || '').trim().slice(0, 12) : '';
          if (!name) { toast('请先填写指标名称'); return true; }
          var curDefs = defs.slice();
          if (curDefs.some(function (d) { return d.label === name; })) { toast('已有同名指标'); return true; }
          curDefs.push({ key: 'm' + Date.now().toString(36), label: name, min: 1, max: 5 });
          state.moodMeta = state.moodMeta || {};
          state.moodMeta.metricsDefs = curDefs;
          saveStateAndReload(state);
          toast('已添加自定义指标：' + name);
          return true;
        }
        return false;
      }
    };
  }

  /* ======================================================================
     自定义模块（按类型区分图表与统计）
     ====================================================================== */
  var CUSTOM_TYPE_LABELS = { habit: '打卡习惯', goal: '计划目标', record: '日常记录', list: '清单管理', study: '学习/工作', finance: '消费/记账' };
  function inferCustomType(cm) {
    var cfg = (cm && cm.insightsConfig) || {};
    if (cfg.type && CUSTOM_TYPE_LABELS[cfg.type]) return cfg.type;
    var mt = String((cm && cm.moduleType) || '');
    var mtMap = { habit: 'habit', plan: 'goal', goal: 'goal', record: 'record', list: 'list', study: 'study', work: 'study', finance: 'finance', other: 'record' };
    if (mtMap[mt]) return mtMap[mt];
    var text = String((cm && cm.name) || '') + ' ' + String((cm && cm.goalInput) || '') + ' ' + String((cm && (cm.category || (cm.plan && cm.plan.category))) || '');
    if (/记账|消费|财务|预算|支出|存钱|花销|账本/.test(text)) return 'finance';
    if (/学习|复习|阅读|论文|考试|课程|单词|备考|备课|课堂|工作/.test(text)) return 'study';
    if (/清单|待办|整理|收纳|购物/.test(text)) return 'list';
    if (/目标|计划|减脂|备考|面试/.test(text)) return 'goal';
    if (/记录|日记|摄影|心情|饮食|健康|喝水/.test(text)) return 'record';
    return 'habit';
  }
  function customCfg(cm, type) {
    var raw = (cm && cm.insightsConfig) || {};
    var hex = String(raw.color || cm.color || '#0e7490');
    if (!/^#[0-9a-fA-F]{6}$/.test(hex)) hex = /^#[0-9a-fA-F]{3}$/.test(hex) ? ('#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3]) : '#0e7490';
    var linkable = ['sleep', 'fitness', 'tasks', 'weather', 'mood'];
    return {
      type: type,
      unit: String(raw.unit || '').slice(0, 12),
      period: ['day', 'week', 'month', 'quarter'].indexOf(raw.period) >= 0 ? raw.period : 'day',
      chartType: ['auto', 'line', 'bar', 'donut', 'progress'].indexOf(raw.chartType) >= 0 ? raw.chartType : 'auto',
      color: hex,
      fieldsText: String(raw.fieldsText || '').slice(0, 80),
      budget: raw.budget != null && raw.budget !== '' && isFinite(Number(raw.budget)) && Number(raw.budget) >= 0 ? Number(raw.budget) : null,
      targetDate: validDateKey(raw.targetDate) ? raw.targetDate : '',
      showOnHome: raw.showOnHome === true,
      allowXiaoZhi: raw.allowXiaoZhi !== false,
      linkModules: Array.isArray(raw.linkModules) ? raw.linkModules.filter(function (x) { return linkable.indexOf(x) >= 0; }) : []
    };
  }
  function recordNumber(rec, cfg) {
    if (!rec || typeof rec !== 'object') return null;
    var order = ['amount', 'cost', 'value', 'minutes', 'duration'];
    for (var i = 0; i < order.length; i++) {
      var v = rec[order[i]];
      if (v != null && v !== '' && isFinite(Number(v))) return Number(v);
    }
    if (rec.fields && typeof rec.fields === 'object') {
      var names = String(cfg.fieldsText || '').split(/[,，、]/).map(function (x) { return x.trim(); }).filter(Boolean);
      for (var j = 0; j < names.length; j++) {
        if (rec.fields[names[j]] != null && rec.fields[names[j]] !== '' && isFinite(Number(rec.fields[names[j]]))) return Number(rec.fields[names[j]]);
      }
      var keys = Object.keys(rec.fields);
      for (var k = 0; k < keys.length; k++) {
        if (rec.fields[keys[k]] != null && rec.fields[keys[k]] !== '' && isFinite(Number(rec.fields[keys[k]]))) return Number(rec.fields[keys[k]]);
      }
    }
    return null;
  }
  function linkedContextHtml(state, links) {
    if (!links || !links.length) return '<div class="wr-mi-empty">未选择关联模块。勾选后可在这里只读查看相关模块的本机摘要，不会自动修改任何数据。</div>';
    var out = [];
    links.forEach(function (id) {
      if (id === 'sleep') {
        var logs = (state.sleep && state.sleep.logs) || {};
        var dates = Object.keys(logs).filter(validDateKey).sort();
        var last = dates[dates.length - 1];
        if (last && logs[last] && logs[last].hours != null) out.push('睡眠：最近记录 ' + last + ' 睡眠 ' + fmt1(logs[last].hours) + ' 小时（来源：本机睡眠记录）。');
        else out.push('睡眠：暂无可用记录。');
      } else if (id === 'fitness') {
        var fl = (state.fitness && state.fitness.logs) || {};
        var cnt = 0, mins = 0;
        Object.keys(fl).forEach(function (d) { var l = fl[d]; if (l && (l.done || Number(l.minutes) > 0)) { cnt++; mins += Number(l.minutes) || 0; } });
        if (cnt) out.push('运动/健身：共同日记录 ' + cnt + ' 天，累计 ' + fmt1(mins) + ' 分钟（来源：本机健身记录）。');
        else out.push('运动/健身：暂无可用记录。');
      } else if (id === 'tasks') {
        var ts = Array.isArray(state.tasks) ? state.tasks : [];
        var pending = ts.filter(function (t) { return t && !t.done; });
        var overdue = pending.filter(function (t) { if (!t.dueAt) return false; var d = new Date(t.dueAt); return !isNaN(d.getTime()) && dateKey(d) < todayKey(); });
        out.push('待办：当前待处理 ' + pending.length + ' 项，其中逾期 ' + overdue.length + ' 项（来源：本机待办）。');
      } else if (id === 'weather') {
        var w = state.weather || {};
        if (w.condition || w.temperature != null) out.push('天气：' + (w.city || '当前位置') + ' ' + (w.condition || '暂无状况') + ' ' + (w.temperature != null ? w.temperature + '°C' : '') + '（来源：天气模块当前数据）。');
        else out.push('天气：暂无可用记录。');
      } else if (id === 'mood') {
        var moods = state.moods || {};
        var md = Object.keys(moods).filter(validDateKey).sort().slice(-1)[0];
        if (md) out.push('心情：最近记录 ' + md + '「' + (MOOD_LABELS[moods[md]] || moods[md]) + '」（来源：本机心情记录）。');
        else out.push('心情：暂无可用记录。');
      }
    });
    return '<ul class="wr-mi-list">' + out.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul><p class="wr-mi-small-p">以上仅为本机只读摘要，用于你参考；不会自动写入或修改关联模块。</p>';
  }
  function customConfigHtml(cm, cfg, type) {
    var color = cfg.color || '#0e7490';
    return '<div class="wr-mi-sub-card wr-mi-custom-config" data-mi-custom-config>' +
      '<div class="wr-mi-sub-title">自定义模块设置</div>' +
      '<div class="wr-mi-plan-form">' +
        '<label>模块类型<select class="glass-input" data-mi-cfg="type">' + Object.keys(CUSTOM_TYPE_LABELS).map(function (k) { return '<option value="' + k + '"' + (type === k ? ' selected' : '') + '>' + CUSTOM_TYPE_LABELS[k] + '</option>'; }).join('') + '</select></label>' +
        '<label>统计单位<input class="glass-input" data-mi-cfg="unit" maxlength="12" value="' + esc(cfg.unit) + '" placeholder="如：次 / 分钟 / 元 / 页" /></label>' +
        '<label>默认统计周期<select class="glass-input" data-mi-cfg="period">' + [['day', '日（近 7 天）'], ['week', '周（近 8 周）'], ['month', '月（近 6 个月）'], ['quarter', '季度（近 4 季）']].map(function (o) { return '<option value="' + o[0] + '"' + (cfg.period === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
        '<label>图表类型<select class="glass-input" data-mi-cfg="chartType">' + [['auto', '自动（按模块类型）'], ['line', '折线图'], ['bar', '柱状图'], ['donut', '环形图'], ['progress', '进度条']].map(function (o) { return '<option value="' + o[0] + '"' + (cfg.chartType === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
        '<label>图表颜色<input class="glass-input wr-mi-color-input" type="color" data-mi-cfg="color" value="' + esc(color) + '" /></label>' +
        '<label>自定义字段（逗号分隔，用于数值记录）<input class="glass-input" data-mi-cfg="fieldsText" value="' + esc(cfg.fieldsText) + '" placeholder="如：页数 / 金额 / 时长" /></label>' +
        '<label>月度预算（元，仅消费类型可选）<input class="glass-input" type="number" min="0" data-mi-cfg="budget" value="' + esc(cfg.budget != null ? cfg.budget : '') + '" placeholder="不填则不显示预算进度" /></label>' +
        '<label>目标日期（计划/学习类型可选）<input class="glass-input" type="date" data-mi-cfg="targetDate" value="' + esc(cfg.targetDate) + '" /></label>' +
      '</div>' +
      '<label class="wr-mi-check-line"><input type="checkbox" data-mi-cfg="showOnHome"' + (cfg.showOnHome ? ' checked' : '') + ' /> <span>在首页显示该模块卡片（默认关闭，仅你勾选后显示）</span></label>' +
      '<label class="wr-mi-check-line"><input type="checkbox" data-mi-cfg="allowXiaoZhi"' + (cfg.allowXiaoZhi ? ' checked' : '') + ' /> <span>允许小智在生成今日建议时参考该模块摘要（仅本机摘要；取消勾选后不提供）</span></label>' +
      '<div class="wr-mi-sub-title">与其他模块关联（只读参考）</div>' +
      '<div class="wr-mi-link-checks">' + [['sleep', '睡眠'], ['fitness', '运动/健身'], ['tasks', '待办'], ['weather', '天气'], ['mood', '心情']].map(function (o) {
        return '<label class="wr-mi-check-line"><input type="checkbox" data-mi-cfg-link="' + o[0] + '"' + (cfg.linkModules.indexOf(o[0]) >= 0 ? ' checked' : '') + ' /> <span>' + o[1] + '</span></label>';
      }).join('') + '</div>' +
      '<button type="button" class="glass-btn accent" data-mi-action="custom-save-config">保存模块设置</button>' +
      '<p class="wr-mi-small-p">设置仅修改本模块的展示与统计方式，不会删除已有记录。金额隐私遮挡沿用全局「数字与金额隐私遮挡」设置。' + (type === 'finance' ? ' 消费记录使用中性描述，不作道德评价。' : '') + '</p>' +
    '</div>';
  }
  function buildCustomToolPanel(cm, appState, cfg, st) {
    var CT = window.__wrCustomTools;
    var tool = CT.normalizeTool(cm.tool) || cm.tool;
    var entries = Array.isArray(cm.entries) ? cm.entries : [];
    var stats = CT.deriveStats(tool, entries);
    var modKey = 'custom:' + cm.id;
    var color = cfg && /^#[0-9a-fA-F]{6}$/.test(String(cfg.color || '')) ? cfg.color : (cm.color || (CT.KIND_META[tool.kind] && CT.KIND_META[tool.kind].color) || '#0e7490');
    st._trend = null;
    var mainConfig, caption;
    var fmtD = function (dk) { return String(dk || '').slice(5).replace('-', '/'); };
    if (tool.kind === 'words') {
      if (stats.totalWords > 0) {
        mainConfig = {
          type: 'donut', title: '词条掌握状态分布', labels: ['已掌握', '待复习'], values: [stats.mastered, stats.waiting],
          unit: ' 个', centerLabel: stats.totalWords + ' 个词条', color: color,
          summary: '词条总数 ' + stats.totalWords + ' 个：已掌握 ' + stats.mastered + '、待复习 ' + stats.waiting + '；按不重复词条状态统计，重复复习不增加词条数。',
          onPointClick: function (i, p) { setPointDetail(rootOfMod(modKey), (i === 0 ? '已掌握 ' : '待复习 ') + stats[(i === 0 ? 'mastered' : 'waiting')] + ' 个词条（按词条当前掌握状态统计，不把重复复习计成新词）。'); }
        };
      } else {
        mainConfig = { type: 'donut', labels: [], values: [], emptyText: '还没有词条；添加词条后这里会按掌握状态统计，不用示例数据撑满正式页面。' };
      }
      caption = '统计口径：按不重复词条当前掌握状态统计；复习动作只更新复习次数，不会新增词条。';
    } else if (tool.kind === 'practice') {
      if (stats.sessions > 0) {
        if (stats.rule === 'total_minutes') {
          mainConfig = {
            type: 'bar', title: '练习总时长（分钟）', labels: ['全部曲目'], values: [stats.totalMinutes], unit: ' 分钟', color: color,
            summary: '真实练习总时长：' + stats.totalMinutes + ' 分钟（' + stats.sessions + ' 次记录）。',
            onPointClick: function () { setPointDetail(rootOfMod(modKey), '真实练习总时长 ' + stats.totalMinutes + ' 分钟，共 ' + stats.sessions + ' 次记录（按分钟字段汇总）。'); }
          };
        } else {
          mainConfig = {
            type: 'bar', title: '按曲目统计真实练习时长（分钟）', labels: stats.perPiece.map(function (x) { return x.piece; }), values: stats.perPiece.map(function (x) { return x.minutes; }),
            unit: ' 分钟', color: color, minPoints: 1,
            summary: '按曲目统计：' + stats.perPiece.map(function (x) { return x.piece + ' ' + x.minutes + ' 分钟'; }).join('；'),
            onPointClick: function (i, p) {
              var item = stats.perPiece[i]; if (!item) return;
              var ss = entries.filter(function (e) { return String((e.values || {})[CT.roleId(tool, 'pieceFieldId', 'piece')] || '未填写曲目').trim() === item.piece; });
              setPointDetail(rootOfMod(modKey), '曲目「' + item.piece + '」累计 ' + item.minutes + ' 分钟，共 ' + item.sessions + ' 次：' + ss.slice(-4).map(function (e) { return (e.date || '') + ' ' + ((e.values || {})[CT.roleId(tool, 'minutesFieldId', 'minutes')] || 0) + ' 分钟'; }).join('；'));
            }
          };
        }
      } else {
        mainConfig = { type: 'bar', title: '按曲目统计真实练习时长（分钟）', labels: [], values: [], emptyText: '还没有练习记录，无法绘制按曲目统计的真实练习时长；先记录第一次练习。' };
      }
      caption = '统计口径：只汇总本模块练习记录中的分钟字段，按曲目分组；没有记录的曲目不显示，不估算时长。';
    } else if (tool.kind === 'savings') {
      var trend = stats.trendMap || {};
      var dates = Object.keys(trend).sort();
      if (entries.length && dates.length) {
        if (stats.rule === 'total') {
          mainConfig = {
            type: 'bar', title: '累计存入金额（元）', labels: ['累计存入'], values: [stats.saved], unit: ' 元', color: color, minPoints: 1,
            summary: '累计存入 ' + stats.saved + ' 元（' + stats.totalEntries + ' 笔真实存入记录）。',
            onPointClick: function () { setPointDetail(rootOfMod(modKey), '累计存入 ' + stats.saved + ' 元（' + stats.totalEntries + ' 笔记录，仅本模块存入，不读取记账数据）。'); }
          };
        } else {
          mainConfig = {
            type: 'bar', title: '存入记录趋势（元）', labels: dates.map(fmtD), values: dates.map(function (d) { return Math.round(trend[d] * 100) / 100; }), unit: ' 元', color: color, minPoints: 1,
            summary: '存入趋势：' + dates.map(function (d) { return d + ' 存入 ' + (Math.round(trend[d] * 100) / 100) + ' 元'; }).join('；'),
            onPointClick: function (i, p) { setPointDetail(rootOfMod(modKey), dates[i] + ' 存入 ' + (Math.round(trend[dates[i]] * 100) / 100) + ' 元（仅本模块真实存入记录）。'); }
          };
        }
      } else {
        mainConfig = { type: 'bar', title: '存入记录趋势（元）', labels: [], values: [], emptyText: '还没有存入记录，不绘制趋势；也不自动读取记账模块数据。' };
      }
      caption = '统计口径：只使用本模块存入记录汇总；没有存入记录时不绘制趋势。金额文本沿用全局隐私遮挡设置。';
    } else {
      var map = {};
      entries.forEach(function (e) { var dk = e.date || todayKey(); map[dk] = { v: (map[dk] || 0) + 1 }; });
      var labels = Object.keys(map).sort().map(fmtD), values = Object.keys(map).sort().map(function (d) { return map[d]; });
      if (entries.length) {
        mainConfig = { type: 'bar', title: '记录次数趋势（次）', labels: labels, values: values, unit: ' 次', color: color, minPoints: 1, summary: '记录次数：' + labels.map(function (l, i) { return l + ' ' + values[i] + ' 次'; }).join('；'), onPointClick: function (i, p) { setPointDetail(rootOfMod(modKey), p.label + '：' + fmt1(p.value) + ' 条真实记录。'); } };
      } else {
        mainConfig = { type: 'bar', title: '记录次数趋势（次）', labels: [], values: [], emptyText: '还没有记录，无法绘制趋势；先记录第一条。' };
      }
      caption = '统计口径：按本模块 entries 真实记录日期计数，不使用示例数据。';
    }
    var fieldsHtml = (tool.fields || []).map(function (f) {
      var typeLabel = ({ text: '文本', number: '数字', date: '日期', select: '单选', checkbox: '勾选' })[f.type] || f.type;
      return '<div class="wr-mi-tool-field"><b>' + esc(f.label) + '</b>（ID：' + esc(f.id) + ' · ' + typeLabel + (f.unit ? ' · 单位 ' + esc(f.unit) : '') + (f.type === 'select' ? ' · 选项：' + esc((f.options || []).join(' / ')) : '') + (f.hidden ? ' · <span class="wr-mi-muted">已隐藏，历史值仍保留</span>' : '') + '）</div>';
    }).join('');
    var detailsHtml =
      '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">模块结构与统计配置</div>' +
        '<div class="wr-mi-kv"><span>配置版本</span><strong>v' + esc(tool.version || 2) + ' · ' + esc((CT.KIND_META[tool.kind] || {}).label || tool.kind) + '</strong></div>' +
        '<div class="wr-mi-kv"><span>主要操作</span><strong>' + esc(tool.primaryAction.label) + '</strong></div>' +
        '<div class="wr-mi-kv"><span>主要统计</span><strong>' + esc((tool.stats && tool.stats.label) || '—') + '</strong></div>' +
        (tool.kind === 'savings' ? '<div class="wr-mi-kv"><span>目标 / 截止</span><strong>' + esc(tool.target ? (tool.target.amount + ' 元 · ' + tool.target.deadline) : '未设置') + '</strong></div>' : '') +
        '<div class="wr-mi-tool-fields">' + fieldsHtml + '</div>' +
        '<p class="wr-mi-small-p">新字段不会替旧记录补值；字段改名保留稳定 ID；隐藏字段的历史值仍可在记录中查看。旧版打卡与记录仍然保留。</p>' +
        (function () {
          var legacyRec = Object.keys(cm.records || {}).filter(function (d) { return cm.records[d]; }).sort().reverse();
          var legacyChk = Object.keys(cm.checkIns || {}).filter(function (d) { return cm.checkIns[d]; }).sort().reverse();
          if (!legacyRec.length && !legacyChk.length) return '';
          var html = '<div class="wr-mi-sub-title" style="margin-top:6px;">旧版记录（保留可读，未被改写）</div>';
          if (legacyRec.length) html += '<ul class="wr-mi-list">' + legacyRec.slice(0, 8).map(function (d) { var r = cm.records[d] || {}; return '<li>' + esc(d) + '：' + esc(r.text || r.note || '（有记录）') + (r.note && r.text ? ' · ' + esc(r.note) : '') + '</li>'; }).join('') + '</ul>';
          if (legacyChk.length) html += '<p class="wr-mi-small-p">旧版打卡：' + legacyChk.slice(0, 12).map(esc).join('、') + (legacyChk.length > 12 ? ' 等 ' + legacyChk.length + ' 天' : '') + '</p>';
          return html;
        })() +
      '</div>';
    var actions =
      '<button type="button" class="glass-btn" data-mi-action="tool-adjust">调整模块</button>' +
      '<button type="button" class="glass-btn" data-mi-toggle-details>' + ((uiMode === 'detailed' || st.detailOpen) ? '收起详情' : '查看详情') + '</button>';
    return {
      mod: modKey, title: '记录与统计', subtitle: '来源：本模块真实记录（自定义模块 2.0 · 本地配置） · ' + entries.length + ' 条记录',
      overviewHtml: '<div class="ct-official-host" data-ct-host></div>',
      mainTitle: '<div class="wr-mi-trend-head"><span class="wr-mi-muted">核心统计：' + esc((tool.stats && tool.stats.label) || '真实记录') + '</span></div>',
      mainConfig: mainConfig, explain: CT.insightBullets(tool, stats), actionsHtml: actions, detailsHtml: detailsHtml,
      chartCaption: caption,
      afterRender: function (root) {
        var host = $('[data-ct-host]', root);
        if (!host) return;
        CT.mount(host, {
          mode: 'official', tool: tool, entries: entries,
          onChange: function (newEntries, newTool) {
            var prevEntries = cm.entries, prevTool = cm.tool, prevName = cm.name;
            try {
              cm.entries = newEntries;
              if (newTool) {
                var v = CT.validateTool(newTool);
                if (!v.ok) { cm.entries = prevEntries; cm.tool = prevTool; cm.name = prevName; return false; }
                cm.tool = v.tool;
                if (v.tool.name) cm.name = v.tool.name;
              }
              var DD = window.WisdomData || window.D || {};
              var saved = DD.saveState ? DD.saveState(appState) : false;
              if (saved === false) {
                cm.entries = prevEntries; cm.tool = prevTool; cm.name = prevName;
                return false;
              }
              // 原地更新图表、说明与条数，不整页刷新或丢失当前输入状态
              try {
                var cfgNow = Object.assign({}, cfg || {});
                var stNow = getPanelState(modKey);
                var fresh = buildCustomToolPanel(cm, appState, cfgNow, stNow);
                var chartEl = $('[data-mi-chart="main"]', root);
                if (chartEl && INS.renderChart) {
                  var cc = Object.assign({}, fresh.mainConfig);
                  cc.onPointClick = function (i, p, ev) { try { if (fresh.mainConfig && typeof fresh.mainConfig.onPointClick === 'function') fresh.mainConfig.onPointClick(i, p, ev); } catch (_) {} };
                  INS.renderChart(chartEl, cc);
                }
                var capEl = $('[data-mi-caption]', root); if (capEl) capEl.textContent = fresh.chartCaption || '';
                var expEl = $('.wr-mi-explain', root);
                if (expEl) expEl.innerHTML = '<strong>数据解读</strong><ul>' + (fresh.explain || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
                var subEl = $('.wr-mi-sub', root); if (subEl) subEl.textContent = fresh.subtitle || '';
                var trendEl = $('[data-mi-trend-bar]', root); if (trendEl) trendEl.innerHTML = fresh.mainTitle || '';
              } catch (_) {}
              try { if (typeof window.__wrRefreshHomeContinue === 'function') window.__wrRefreshHomeContinue(true); } catch (_) {}
              return true;
            } catch (_) {
              cm.entries = prevEntries; cm.tool = prevTool; cm.name = prevName;
              return false;
            }
          }
        });
      },
      onAction: function (act, root) {
        if (act === 'tool-adjust') {
          try {
            if (window.__wrModuleCenterBridge && typeof window.__wrModuleCenterBridge.openAdjustCustom === 'function') { window.__wrModuleCenterBridge.openAdjustCustom(cm.id); return true; }
          } catch (_) {}
          toast('调整模块入口正在加载');
          return true;
        }
        return false;
      },
      drawDetails: function () {}
    };
  }

  function buildCustom(appState, cmId) {
    var cm = ((appState && appState.customModules) || []).filter(function (c) { return c && String(c.id) === String(cmId); })[0];
    if (!cm) return null;
    var st = getPanelState('custom:' + cmId);
    var cfg = customCfg(cm, '');
    var type = inferCustomType(cm);
    cfg.type = type;
    if (st._customInit !== cmId) {
      st._customInit = cmId;
      st.range = cfg.period;
      st.offset = 0;
      st.filter = '全部';
      st.amountRange = '全部';
      st.search = '';
      st.detailOpen = false;
    }
    if (cm.tool && Number(cm.tool.version) === 2 && window.__wrCustomTools) {
      return buildCustomToolPanel(cm, appState, cfg, st);
    }
    var today = todayKey();
    var plan = cm.plan || {};
    var tasks = Array.isArray(plan.tasks) ? plan.tasks.filter(Boolean) : [];
    var records = [];
    Object.keys(cm.records || {}).forEach(function (dk) {
      if (!validDateKey(dk)) return;
      var r = cm.records[dk]; if (!r || typeof r !== 'object') return;
      records.push({
        date: dk, text: String(r.text || ''), note: String(r.note || ''), category: String(r.category || '').trim(),
        title: String(r.title || r.text || ''), amount: (r.amount != null ? Number(r.amount) : null),
        cost: (r.cost != null ? Number(r.cost) : null), value: (r.value != null ? Number(r.value) : null),
        fields: r.fields && typeof r.fields === 'object' ? r.fields : null, num: recordNumber(r, cfg), raw: r
      });
    });
    records.sort(function (a, b) { return a.date.localeCompare(b.date); });
    var checkDates = Object.keys(cm.checkIns || {}).filter(function (d) { return validDateKey(d) && cm.checkIns[d]; }).sort();
    var taskDoneDates = [];
    var taskDoneMap = {};
    var everDone = {};
    Object.keys(cm.taskDone || {}).forEach(function (dk) {
      if (!validDateKey(dk)) return;
      var map = cm.taskDone[dk] || {};
      var cnt = 0;
      Object.keys(map).forEach(function (i) { if (map[i]) { cnt++; everDone[i] = true; } });
      if (cnt > 0) { taskDoneDates.push(dk); taskDoneMap[dk] = { v: cnt }; }
    });
    var doneTaskCount = tasks.length ? Object.keys(everDone).filter(function (i) { return Number(i) < tasks.length; }).length : Object.keys(everDone).length;
    var progressPct = tasks.length ? Math.round(doneTaskCount / tasks.length * 100) : (checkDates.length ? 100 : 0);
    var activeSet = {};
    checkDates.forEach(function (d) { activeSet[d] = true; });
    if (!checkDates.length) records.forEach(function (r) { activeSet[r.date] = true; });
    var activeDates = Object.keys(activeSet).sort();
    var freqMap = {};
    records.forEach(function (r) { freqMap[r.date] = { v: (freqMap[r.date] ? freqMap[r.date].v : 0) + 1 }; });
    // 连续天数
    function streakOf(set) {
      var start = new Date();
      var label = '今天';
      if (!set[dateKey(start)]) { start = addDays(start, -1); label = '截至昨天'; }
      var n = 0;
      while (set[dateKey(start)]) { n++; start = addDays(start, -1); }
      return { n: n, label: label };
    }
    var streak = streakOf(activeSet);
    var createdKey = localDateOf(cm.createdAt) || '';
    var weekStart = dateKey(addDays(new Date(), -6));
    var last30Start = dateKey(addDays(new Date(), -29));
    var active7 = activeDates.filter(function (d) { return d >= weekStart && d <= today; }).length;
    var active30 = activeDates.filter(function (d) { return d >= last30Start && d <= today; }).length;
    // 各类型的数据模型
    var model = { type: type, title: cm.name || '自定义模块', subtitle: '来源：本机自定义模块记录 · 类型：' + CUSTOM_TYPE_LABELS[type] };
    var mainConfig = null, overviewHtml = '', actions = [], details = '', explain = [], chartCaption = '', pointFn = null;
    var color = cfg.color || '#0e7490';
    var unit = cfg.unit || '';
    function chosenType(defaultType, cfgObj) {
      if (cfgObj.chartType && cfgObj.chartType !== 'auto') return cfgObj.chartType;
      return defaultType;
    }
    function buildTrendMain(map, opts, title, defaultColor, emptyText, extra) {
      var tr = buildTrend(st.range, st.offset, map, { agg: opts.agg || 'sum' });
      st._trend = tr;
      var typeChoice = extra && extra.chartType ? extra.chartType : 'bar';
      var labels = tr.labels, values = tr.values;
      if (typeChoice === 'donut') {
        var cats = extra && extra.categories ? extra.categories() : null;
        if (cats) { labels = cats.labels; values = cats.values; title = extra.donutTitle || '分类分布'; }
      }
      var minPts = typeChoice === 'progress' || typeChoice === 'donut' ? 1 : 2;
      var chartUnit = (extra && extra.unit) || unit;
      if (typeChoice === 'progress') {
        values = [extra && extra.progressValue != null ? extra.progressValue : (tr.values.length ? Math.max(0, Math.min(100, Math.round(tr.values.reduce(function (a, b) { return a + b; }, 0) / tr.values.length))) : 0)];
        labels = [extra && extra.progressLabel ? extra.progressLabel : '进度'];
        title = (extra && extra.progressTitle) || '完成进度';
        chartUnit = '%';
      }
      var cfgChart = {
        type: typeChoice, title: title, seriesLabel: (extra && extra.seriesLabel) || '数值', labels: labels, values: values,
        unit: chartUnit, color: color, minPoints: minPts, emptyText: emptyText,
        summary: (extra && extra.summary) || (title + '：' + labels.map(function (l, i) { return l + ' ' + fmt1(values[i]) + chartUnit; }).join('；')),
        onPointClick: function (i, p) {
          if (extra && typeof extra.onPoint === 'function') { extra.onPoint(i, p, tr); return; }
          if (typeChoice === 'donut' && extra && extra.categories) {
            var cats = extra.categories();
            setPointDetail(rootOfMod('custom:' + cmId), (p.label || '') + '：' + fmt1(p.value) + ((extra && extra.unit) || unit));
            return;
          }
          var b = tr.buckets[i];
          setPointDetail(rootOfMod('custom:' + cmId), p.label + '：' + fmt1(p.value) + ((extra && extra.unit) || unit) + (b && b.keys.length > 1 ? '（周期内 ' + b.keys.length + ' 天有记录）' : ''));
        }
      };
      return { config: cfgChart, trend: tr };
    }
    function activeHistoryHtml() {
      var recent = activeDates.slice().reverse().slice(0, 6);
      if (!recent.length) return '<div class="wr-mi-empty">还没有活跃记录。</div>';
      return '<div class="wr-mi-chip-row">' + recent.map(function (d) { return '<button type="button" class="mini-chip-btn' + (st.recordDate === d ? ' active' : '') + '" data-mi-pick-date="' + esc(d) + '">' + esc(fmtDate(d)) + (type === 'habit' ? ' · 已打卡' : ' · 有记录') + '</button>'; }).join('') + '</div>';
    }
    function recordsOnDate(d) { return records.filter(function (r) { return r.date === d; }); }
    function recordListHtml() {
      var q = String(st.search || '').trim().toLowerCase();
      var list = records.slice().reverse().filter(function (r) { return !q || (r.text + ' ' + r.note + ' ' + r.category + ' ' + r.title).toLowerCase().indexOf(q) >= 0; });
      var show = st.showAll ? list : list.slice(0, 6);
      if (!records.length) return '<div class="wr-mi-empty">还没有记录，先完成一次打卡或记录。</div>';
      var html = '<div class="wr-mi-filter-row"><label class="wr-mi-filter wr-mi-filter-grow">搜索记录 <input class="glass-input" type="search" data-mi-search value="' + esc(st.search) + '" placeholder="搜索内容或备注" /></label></div>';
      html += show.length ? '<div class="wr-mi-record-list">' + show.map(function (r) {
        var num = recordNumber(r.raw, cfg);
        return '<div class="wr-mi-record-item"><strong>' + esc(r.date) + ' · ' + esc(r.text || ('数值记录 ' + fmt1(num) + (unit || ''))) + '</strong><span>' + (r.num != null ? '数值：' + esc(fmt1(r.num) + (unit || '')) + ' · ' : '') + (r.category ? '分类：' + esc(r.category) + ' · ' : '') + (r.note ? '备注：' + esc(r.note) : '来源：本模块记录') + '</span></div>';
      }).join('') + '</div>' : '<div class="wr-mi-empty">没有符合搜索条件的记录。</div>';
      if (list.length > 6) html += '<button type="button" class="mini-chip-btn" data-mi-show-all>' + (st.showAll ? '收起' : '显示全部 ' + list.length + ' 条记录') + '</button>';
      return html;
    }
    // ============ 按类型构建 ============
    if (type === 'finance') {
      var expensesRaw = readLocalJson('wisdom_expense_records_v1', []);
      var finEntries = [];
      var dedupe = {};
      records.forEach(function (r) {
        var amt = (r.amount != null && isFinite(r.amount) ? r.amount : (r.cost != null && isFinite(r.cost) ? r.cost : (r.value != null && isFinite(r.value) ? r.value : null)));
        if (amt == null || amt < 0) return;
        var cat = r.category || '未分类';
        var key = r.date + '|' + amt.toFixed(2) + '|' + (r.text || r.title || '').slice(0, 20);
        if (dedupe[key]) return; dedupe[key] = true;
        finEntries.push({ date: r.date, title: r.text || r.title || cm.name, amount: amt, category: cat, source: '本模块记录', num: amt });
      });
      (Array.isArray(expensesRaw) ? expensesRaw : []).forEach(function (x) {
        if (!x || !validDateKey(String(x.date || '').slice(0, 10))) return;
        var cur = String(x.currency || 'CNY').toUpperCase();
        if (cur !== 'CNY' && cur !== 'RMB' && cur !== '¥' && cur !== '￥') return;
        var amt = Number(x.amount); if (!isFinite(amt) || amt <= 0) return;
        var dk = String(x.date).slice(0, 10);
        var title = String(x.title || x.category || '消费');
        var cat = String(x.category || '未分类').trim() || '未分类';
        var key2 = dk + '|' + amt.toFixed(2) + '|' + title.slice(0, 20);
        if (dedupe[key2]) return; dedupe[key2] = true;
        finEntries.push({ date: dk, title: title, amount: amt, category: cat, source: '消费记录', num: amt });
      });
      finEntries.sort(function (a, b) { return a.date.localeCompare(b.date); });
      var amountMap = {};
      finEntries.forEach(function (e) { amountMap[e.date] = { v: (amountMap[e.date] ? amountMap[e.date].v : 0) + e.amount }; });
      var monthKey = today.slice(0, 7);
      var thisMonth = finEntries.filter(function (e) { return e.date.slice(0, 7) === monthKey; }).reduce(function (a, e) { return a + e.amount; }, 0);
      var prevMonthKey = dateKey(addMonths(startOfMonth(new Date()), -1)).slice(0, 7);
      var prevMonth = finEntries.filter(function (e) { return e.date.slice(0, 7) === prevMonthKey; }).reduce(function (a, e) { return a + e.amount; }, 0);
      var budget = cfg.budget;
      var budgetRemain = budget != null ? budget - thisMonth : null;
      var catTotals = {}, catCounts = {}, catNames = [];
      finEntries.forEach(function (e) {
        var c = e.category || '未分类';
        if (!(c in catTotals)) { catTotals[c] = 0; catCounts[c] = 0; catNames.push(c); }
        catTotals[c] += e.amount; catCounts[c]++;
      });
      catNames.sort(function (a, b) { return catTotals[b] - catTotals[a]; });
      var repeatGroups = {};
      finEntries.forEach(function (e) { var k = (e.title || '').trim().toLowerCase() + '|' + e.amount.toFixed(2); (repeatGroups[k] = repeatGroups[k] || []).push(e); });
      var repeats = Object.keys(repeatGroups).map(function (k) { return repeatGroups[k]; }).filter(function (a) { return a.length >= 2; }).sort(function (a, b) { return b.length - a.length; }).slice(0, 5);
      var deltaPrev = prevMonth > 0 ? (thisMonth - prevMonth) : null;
      var latestFinDate = finEntries.length ? finEntries[finEntries.length - 1].date : '';
      model.subtitle = '来源：本机自定义记录' + ((Array.isArray(expensesRaw) && expensesRaw.length) ? ' + 结构化消费记录' : '') + ' · 最近记录 ' + (latestFinDate || '暂无') + ' · 金额受全局隐私遮挡设置控制';
      var focusFin = !finEntries.length ? '还没有消费记录，先在上方记录一笔，之后才能统计本月支出、分类与预算。' : (budget != null ? ('本月已记录支出 ' + fmt1(thisMonth) + ' 元，预算 ' + fmt1(budget) + ' 元，' + (budgetRemain >= 0 ? ('剩余 ' + fmt1(budgetRemain) + ' 元。') : ('已超出预算约 ' + fmt1(-budgetRemain) + ' 元，可自行决定是否调整后续安排（中性提醒）。'))) : '未设置月度预算；可展开详情在自定义设置中填写预算，系统不会评价你的消费方式。');
      overviewHtml =
        statHtml('本月已记录支出', finEntries.length ? fmt1(thisMonth) + ' 元' : '—', finEntries.length ? ('本月 ' + finEntries.filter(function (e) { return e.date.slice(0, 7) === monthKey; }).length + ' 笔记录') : '暂无消费记录') +
        statHtml('预算剩余', budget != null ? (budgetRemain >= 0 ? fmt1(budgetRemain) + ' 元' : '超出 ' + fmt1(-budgetRemain) + ' 元') : '未设置预算', budget != null ? ('月度预算 ' + fmt1(budget) + ' 元 · 已用 ' + fmt1(thisMonth) + ' 元') : '可在自定义设置中填写月度预算') +
        statHtml('上月对比', deltaPrev != null ? (deltaPrev === 0 ? '持平' : ((deltaPrev > 0 ? '+' : '') + fmt1(deltaPrev) + ' 元')) : '—', prevMonth > 0 ? ('上月已记录 ' + fmt1(prevMonth) + ' 元') : '上月无记录，暂无法对比') +
        statHtml('重复支出', repeats.length + ' 组', repeats.length ? ('如「' + repeats[0][0].title.slice(0, 14) + '」出现 ' + repeats[0].length + ' 次') : '未发现相同项目+金额重复记录') +
        '<div class="wr-mi-focus"><span class="wr-mi-focus-label">最该关注</span><span>' + esc(focusFin) + '</span></div>';
      var finChartType = chosenType('bar', cfg);
      if (finChartType === 'progress') {
        var pctB = budget != null && budget > 0 ? Math.min(100, Math.round(thisMonth / budget * 100)) : null;
        var builtF = buildTrendMain(amountMap, { agg: 'sum' }, '月度预算使用进度', color, '还没有消费金额记录，无法显示进度。', { chartType: 'progress', progressValue: pctB != null ? pctB : 0, progressLabel: budget != null ? ('本月已用 ' + fmt1(thisMonth) + ' / ' + fmt1(budget) + ' 元') : '未设置预算', summary: budget != null ? ('预算进度：已用 ' + fmt1(thisMonth) + ' 元 / 预算 ' + fmt1(budget) + ' 元（' + (budget > 0 ? Math.round(thisMonth / budget * 100) : 0) + '%）') : '未设置月度预算', unit: '' });
        mainConfig = builtF.config;
      } else {
        var builtFin = buildTrendMain(amountMap, { agg: 'sum' }, '支出趋势（元）', color, '最近还没有金额记录，无法绘制支出趋势。', {
          chartType: finChartType === 'line' ? 'line' : (finChartType === 'donut' ? 'donut' : 'bar'), unit: ' 元',
          categories: cfg.chartType === 'donut' && catNames.length ? function () { return { labels: catNames, values: catNames.map(function (c) { return catTotals[c]; }) }; } : null,
          donutTitle: '分类占比（元）',
          onPoint: function (i, p, tr) {
            if (finChartType === 'donut' && catNames[i] != null) {
              var c0 = catNames[i]; setPointDetail(rootOfMod('custom:' + cmId), '分类「' + c0 + '」：' + fmt1(catTotals[c0]) + ' 元，' + catCounts[c0] + ' 笔（本机记录）。');
              return;
            }
            var b = tr.buckets[i]; if (!b) return;
            var keys = b.keys || []; var rows = finEntries.filter(function (e) { return keys.indexOf(e.date) >= 0; }).slice(0, 6);
            setPointDetail(rootOfMod('custom:' + cmId), p.label + '：' + fmt1(p.value) + ' 元' + (rows.length ? '（' + rows.map(function (e) { return e.date.slice(5) + ' ' + e.title + ' ' + fmt1(e.amount) + ' 元'; }).join('；') + '）' : ''));
          }
        });
        mainConfig = builtFin.config;
      }
      explain = !finEntries.length ? ['还没有带金额的消费记录，趋势、分类占比、预算进度与上月对比均保持为空，不显示模拟数据。'] : [
        '本月记录：' + finEntries.filter(function (e) { return e.date.slice(0, 7) === monthKey; }).length + ' 笔，合计 ' + fmt1(thisMonth) + ' 元（仅统计本机已记录的人民币金额；不同币种不混算、不换算）。',
        '分类占比：' + catNames.slice(0, 4).map(function (c) { return c + ' ' + fmt1(catTotals[c]) + ' 元'; }).join('、') + '（按你记录的分类统计，未分类不猜测）。',
        '预算：' + (budget != null ? ('月度预算 ' + fmt1(budget) + ' 元，已用 ' + fmt1(thisMonth) + ' 元' + (budgetRemain >= 0 ? '，剩余 ' + fmt1(budgetRemain) + ' 元。' : '，已超出 ' + fmt1(-budgetRemain) + ' 元。') + (budget > 0 && thisMonth / budget >= 0.8 ? ' 已接近或超过你设置的预算，这里仅作中性提醒，不对消费方式作评价。' : ' 这里只做中性提醒，不评价你的消费方式。')) : '未设置预算，可在自定义设置中填写后查看剩余额度。'),
        '上月对比：' + (prevMonth > 0 ? ('上月已记录 ' + fmt1(prevMonth) + ' 元，本月较上月 ' + (thisMonth - prevMonth >= 0 ? '多 ' : '少 ') + fmt1(Math.abs(thisMonth - prevMonth)) + ' 元。') : '上月没有记录，暂无法对比。'),
        '重复支出：' + (repeats.length ? repeats.map(function (a) { return '「' + a[0].title + '」' + fmt1(a[0].amount) + ' 元 × ' + a.length + ' 次'; }).join('；') + '。如果你希望增加结余，可以自行看看这些重复项是否保留；不评价你的选择。' : '未发现标题与金额完全相同的重复记录。')
      ];
      var finCats = catNames.slice();
      if (st.filter !== '全部' && finCats.indexOf(st.filter) < 0) st.filter = '全部';
      function finFiltered() {
        var q = String(st.search || '').trim().toLowerCase();
        return finEntries.slice().reverse().filter(function (e) {
          if (st.filter !== '全部' && e.category !== st.filter) return false;
          if (st.amountRange === '0-50') { if (!(e.amount < 50)) return false; }
          else if (st.amountRange === '50-200') { if (!(e.amount >= 50 && e.amount < 200)) return false; }
          else if (st.amountRange === '200+') { if (!(e.amount >= 200)) return false; }
          if (q && (e.title + ' ' + e.category + ' ' + e.amount).toLowerCase().indexOf(q) < 0) return false;
          return true;
        });
      }
      var finListHtml = function () {
        var html = '<div class="wr-mi-filter-row">' +
          '<label class="wr-mi-filter">分类 <select class="glass-input" data-mi-filter>' + ['全部'].concat(finCats).map(function (c) { return '<option value="' + esc(c) + '"' + (st.filter === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></label>' +
          '<label class="wr-mi-filter">金额 <select class="glass-input" data-mi-amount-range>' + [['全部', '全部金额'], ['0-50', '0–50 元'], ['50-200', '50–200 元'], ['200+', '200 元以上']].map(function (o) { return '<option value="' + o[0] + '"' + (st.amountRange === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
          '<label class="wr-mi-filter wr-mi-filter-grow">搜索 <input class="glass-input" type="search" data-mi-search value="' + esc(st.search) + '" placeholder="搜索项目或分类" /></label>' +
        '</div>';
        html += recordDateNavHtml(st);
        var day = finEntries.filter(function (e) { return e.date === st.recordDate; });
        html += day.length ? '<div class="wr-mi-record-item"><strong>' + esc(st.recordDate) + ' · 合计 ' + esc(fmt1(day.reduce(function (a, e) { return a + e.amount; }, 0)) + ' 元') + '</strong><span>' + day.map(function (e) { return esc(e.title + ' ' + fmt1(e.amount) + ' 元（' + e.category + '）'); }).join('；') + '</span></div>' : '<div class="wr-mi-empty">' + esc(st.recordDate) + ' 没有消费记录。</div>';
        var list = finFiltered();
        html += '<div class="wr-mi-sub-title">筛选结果（' + list.length + ' 条）</div>';
        if (!list.length) html += '<div class="wr-mi-empty">' + (finEntries.length ? '没有符合筛选条件的记录。' : '还没有消费记录。') + '</div>';
        else {
          var show = st.showAll ? list : list.slice(0, 6);
          html += '<div class="wr-mi-record-list" data-mi-filtered-list>' + show.map(function (e) {
            return '<div class="wr-mi-record-item"><strong>' + esc(e.date) + ' · ' + esc(e.title) + '</strong><span>' + esc(fmt1(e.amount)) + ' 元 · 分类：' + esc(e.category) + ' · 来源：' + esc(e.source) + '</span></div>';
          }).join('') + '</div>';
          if (list.length > 6) html += '<button type="button" class="mini-chip-btn" data-mi-show-all>' + (st.showAll ? '收起' : '显示全部 ' + list.length + ' 条') + '</button>';
        }
        return html;
      };
      actions = [
        '<button type="button" class="glass-btn accent" data-mi-action="scroll" data-mi-target="#custom-record-text">记录一笔</button>',
        '<button type="button" class="glass-btn" data-mi-toggle-details>' + ((uiMode === 'detailed' || st.detailOpen) ? '收起详情' : '查看详情') + '</button>',
        '<button type="button" class="glass-btn" data-mi-action="scroll" data-mi-target="[data-mi-custom-config]">自定义设置</button>'
      ].join('');
      details =
        '<div class="wr-mi-grid-2">' +
          '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">分类占比（金额）</div>' + (finEntries.length ? '<div data-mi-chart="cat"></div>' : '<div class="wr-mi-empty">还没有消费记录，暂无分类占比。</div>') + '</div>' +
          '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">预算进度</div>' + (budget != null ? '<div data-mi-chart="budget"></div><p class="wr-mi-small-p">' + (budget > 0 ? ('已用 ' + fmt1(thisMonth) + ' / ' + fmt1(budget) + ' 元（' + Math.round(thisMonth / budget * 100) + '%），剩余 ' + fmt1(budget - thisMonth) + ' 元。') : '预算为 0 元。') + (budget > 0 && thisMonth / budget >= 0.8 ? ' 仅作中性提醒，不评价消费方式。' : '') + '</p>' : '<div class="wr-mi-empty">未设置月度预算。可在下方自定义设置中填写预算金额后查看剩余额度与预警。</div>') + '</div>' +
        '</div>' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">重复支出与中性建议</div>' + (repeats.length ? '<ul class="wr-mi-list">' + repeats.map(function (a) { return '<li>「' + esc(a[0].title) + '」' + esc(fmt1(a[0].amount)) + ' 元，出现 ' + a.length + ' 次（' + esc(a[0].category) + '）。</li>'; }).join('') + '</ul><p class="wr-mi-small-p">如果你希望增加结余，可以自行决定是否调整其中某一项；这里只陈列你记录的事实，不作道德评价。</p>' : '<div class="wr-mi-empty">未发现标题与金额完全相同的重复记录。</div>') + '<p class="wr-mi-small-p">上月对比：' + (prevMonth > 0 ? ('上月已记录 ' + fmt1(prevMonth) + ' 元，本月 ' + fmt1(thisMonth) + ' 元。') : '上月无记录，暂无法对比。') + '</p></div>' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">消费记录（按日期 / 分类 / 金额筛选）</div><div data-mi-detail-list>' + finListHtml() + '</div></div>' +
        customConfigHtml(cm, cfg, type) +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">关联模块数据（只读）</div>' + linkedContextHtml(appState, cfg.linkModules) + '</div>';
      chartCaption = '口径：' + RANGE_UNIT[st.range] + '，合计本模块人民币消费记录（含结构化消费记录，同日期同金额同标题自动去重）；不同币种不混算不换算。当前周期：' + (st._trend ? st._trend.periodLabel : '' ) + '。';
      model.title = cm.name || '消费/记账';
      model.detailsHtml = details;
      model.detailListHtml = finListHtml;
    } else if (type === 'habit') {
      var habitMap = {};
      activeDates.forEach(function (d) { if (d <= today) habitMap[d] = { v: 1 }; });
      var availStart = createdKey && createdKey > weekStart ? createdKey : weekStart;
      var availDays = Math.max(1, Math.round(((parseDateKey(today) - parseDateKey(availStart)) / 86400000)) + 1);
      var rate7 = Math.round(active7 / availDays * 100);
      var monthKeyH = today.slice(0, 7);
      var monthCount = activeDates.filter(function (d) { return d.slice(0, 7) === monthKeyH; }).length;
      var focusHabit = !activeDates.length ? '还没有打卡或记录，先完成第一次打卡，之后才能查看完成率与连续天数。' : (activeSet[today] ? '今天已打卡；' + (streak.n > 1 ? ('已连续 ' + streak.n + ' 天。') : '继续保持自己的节奏。') : ('今天还没有打卡；' + (streak.n ? (streak.label + '向前连续 ' + streak.n + ' 天。') : '从今天开始记录一次即可。')));
      overviewHtml =
        statHtml('今日打卡', activeSet[today] ? '已打卡' : '未打卡', activeSet[today] ? '来源：本模块打卡记录' : '还没有今日记录') +
        statHtml('近 7 天完成率', activeDates.length ? rate7 + '%' : '—', activeDates.length ? (active7 + ' / ' + availDays + ' 天有打卡') : '暂无打卡记录') +
        statHtml('连续打卡', streak.n + ' 天', streak.n ? (streak.label + '向前连续有记录') : '今天/昨天暂无打卡') +
        statHtml('近 30 天次数', active30 + ' 次', '仅统计有打卡/记录的日期') +
        '<div class="wr-mi-focus"><span class="wr-mi-focus-label">最该关注</span><span>' + esc(focusHabit) + '</span></div>';
      var hType = chosenType('bar', cfg);
      var builtH = buildTrendMain(habitMap, { agg: 'sum' }, '打卡次数趋势', color, '最近还没有打卡记录，无法绘制趋势；先完成一次打卡。', {
        chartType: hType, unit: unit || ' 次', progressValue: activeDates.length ? rate7 : 0, progressLabel: '近 7 天完成率 ' + rate7 + '%', seriesLabel: '打卡次数',
        categories: null
      });
      mainConfig = builtH.config;
      explain = !activeDates.length ? ['还没有打卡记录，趋势、完成率与连续天数均保持为空，不显示模拟数据。'] : [
        '近 7 天完成率 ' + rate7 + '%（' + active7 + ' / ' + availDays + ' 天有打卡；仅从模块创建日或 7 天窗口起算，不把更早未使用日期算作失败）。',
        '连续打卡：' + (streak.n ? (streak.label + '向前连续 ' + streak.n + ' 天。') : '今天与昨天没有打卡，连续天数为 0。'),
        '本月打卡 ' + monthCount + ' 次；近 30 天 ' + active30 + ' 次。' + (unit ? ' 统计单位：' + unit + '。' : '')
      ];
      var habitListHtml = function () {
        var html = recordDateNavHtml(st);
        html += activeSet[st.recordDate] ? '<div class="wr-mi-record-item"><strong>' + esc(st.recordDate) + ' · 已打卡</strong><span>来自本模块打卡/活跃记录</span></div>' : '<div class="wr-mi-empty">' + esc(st.recordDate) + ' 没有打卡记录。</div>';
        html += '<div class="wr-mi-sub-title">最近活跃日期</div>' + activeHistoryHtml();
        if (records.length) html += '<div class="wr-mi-sub-title">文字记录</div>' + recordListHtml();
        return html;
      };
      details =
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">打卡记录（按日期）</div><div data-mi-detail-list>' + habitListHtml() + '</div></div>' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">连续与近期节奏</div><p class="wr-mi-small-p">' + (streak.n ? ('当前' + streak.label + '向前连续 ' + streak.n + ' 天有打卡。') : '当前连续 0 天。') + ' 近 7 天 ' + active7 + ' 天，近 30 天 ' + active30 + ' 天。这里只展示事实记录，不设置惩罚或失败评价。</p></div>' +
        customConfigHtml(cm, cfg, type) +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">关联模块数据（只读）</div>' + linkedContextHtml(appState, cfg.linkModules) + '</div>';
      actions = '<button type="button" class="glass-btn accent" data-mi-action="scroll" data-mi-target="[data-toggle-custom], [data-save-custom-record]">记录 / 打卡</button>' +
        '<button type="button" class="glass-btn" data-mi-toggle-details>' + ((uiMode === 'detailed' || st.detailOpen) ? '收起详情' : '查看详情') + '</button>' +
        '<button type="button" class="glass-btn" data-mi-action="scroll" data-mi-target="[data-mi-custom-config]">自定义设置</button>';
      model.detailsHtml = details;
      model.detailListHtml = habitListHtml;
      chartCaption = '口径：' + RANGE_UNIT[st.range] + '，统计本模块打卡日期；未打卡的日期不显示为 0，避免把未使用日期当作失败。当前周期：' + (builtH.trend ? builtH.trend.periodLabel : '') + '。';
    } else if (type === 'goal' || type === 'list') {
      var isGoal = type === 'goal';
      var targetDate = cfg.targetDate || (validDateKey(cm.targetDate) ? cm.targetDate : (validDateKey(plan.targetDate) ? plan.targetDate : ''));
      var daysLeft = targetDate ? Math.round((parseDateKey(targetDate) - parseDateKey(today)) / 86400000) : null;
      var phases = [];
      if (Array.isArray(plan.phases) && plan.phases.length) {
        plan.phases.forEach(function (ph, pi) {
          var stps = Array.isArray(ph.steps) ? ph.steps : [];
          var sd = 0; stps.forEach(function (x) { if (x && (x.done || everDone[pi + '-' + (x.step_id || '')])) sd++; });
          phases.push({ title: String(ph.title || ('阶段 ' + (pi + 1))), total: stps.length, done: sd, pct: stps.length ? Math.round(sd / stps.length * 100) : 0 });
        });
      } else if (tasks.length) {
        phases.push({ title: isGoal ? '当前步骤' : '清单条目', total: tasks.length, done: doneTaskCount, pct: progressPct });
      }
      var focusGL = !tasks.length && !activeDates.length ? '这个模块还没有步骤或记录，可修改模块内容后生成方案，或先记录一次。' : (doneTaskCount >= tasks.length && tasks.length ? '所有步骤/条目都曾标记完成；可回顾或继续添加新的内容。' : ('还有 ' + Math.max(0, tasks.length - doneTaskCount) + ' 项未完成' + (daysLeft != null ? '，距目标日期' + (daysLeft >= 0 ? '还有 ' + daysLeft + ' 天。' : '已过 ' + Math.abs(daysLeft) + ' 天。') : '。')));
      overviewHtml =
        statHtml(isGoal ? '总进度' : '完成进度', tasks.length ? progressPct + '%' : '—', tasks.length ? (doneTaskCount + ' / ' + tasks.length + ' 项曾完成') : (activeDates.length ? '已打卡 ' + activeDates.length + ' 天' : '暂无步骤')) +
        statHtml(isGoal ? '步骤完成' : '剩余条目', tasks.length ? (doneTaskCount + ' / ' + tasks.length) : '—', isGoal ? '按曾勾选完成的步骤统计' : (tasks.length ? ('剩余 ' + Math.max(0, tasks.length - doneTaskCount) + ' 项') : '暂无清单条目')) +
        statHtml('目标日期', daysLeft == null ? '—' : (daysLeft >= 0 ? '剩余 ' + daysLeft + ' 天' : '已过 ' + Math.abs(daysLeft) + ' 天'), targetDate || '未设置目标日期') +
        statHtml('今日推进', (taskDoneMap[today] ? taskDoneMap[today].v : 0) + ' 项', activeSet[today] ? '今天已有打卡/完成记录' : '今天暂无完成记录') +
        '<div class="wr-mi-focus"><span class="wr-mi-focus-label">最该关注</span><span>' + esc(focusGL) + '</span></div>';
      var glProgressPct = tasks.length ? progressPct : (activeDates.length ? rate7 : 0);
      var glType = chosenType('progress', cfg);
      var builtGL = buildTrendMain(taskDoneMap, { agg: 'sum' }, isGoal ? '步骤推进趋势（项）' : '清单推进趋势（项）', color, '还没有完成记录，无法绘制推进趋势；先完成一个步骤。', {
        chartType: glType, unit: unit || ' 项', progressValue: glProgressPct, progressLabel: (tasks.length ? doneTaskCount + '/' + tasks.length + ' 项曾完成' : '尚无步骤'), progressTitle: isGoal ? '目标总进度' : '清单完成进度', seriesLabel: '完成项数'
      });
      if (!tasks.length && !activeDates.length) {
        mainConfig = { type: 'progress', labels: [], values: [], emptyText: '还没有步骤或完成记录，无法绘制进度；请先完善模块内容或完成一次记录。', unit: '%' };
        st._trend = null;
      } else mainConfig = builtGL.config;
      explain = [
        (isGoal ? '总进度 ' : '完成进度 ') + (tasks.length ? progressPct + '%（' + doneTaskCount + '/' + tasks.length + ' 项曾完成，按你实际勾选/关联待办统计）。' : '尚无步骤，暂无法计算进度。'),
        daysLeft == null ? '剩余时间：未设置目标日期，可在自定义设置中补充。' : (daysLeft >= 0 ? '剩余时间：距目标日期还有 ' + daysLeft + ' 天。' : '剩余时间：已超过目标日期 ' + Math.abs(daysLeft) + ' 天；不会自动修改日期。'),
        activeDates.length ? ('活跃记录：近 7 天 ' + active7 + ' 天，近 30 天 ' + active30 + ' 天。') : '活跃记录：还没有打卡/记录。'
      ];
      function glListHtml() {
        var q = String(st.search || '').trim().toLowerCase();
        var html = recordDateNavHtml(st);
        var doneOn = Object.keys(taskDoneMap).filter(function (d) { return d === st.recordDate; });
        html += doneOn.length ? '<div class="wr-mi-record-item"><strong>' + esc(st.recordDate) + ' 完成 ' + taskDoneMap[st.recordDate].v + ' 项</strong><span>按 taskDone 记录统计</span></div>' : '<div class="wr-mi-empty">' + esc(st.recordDate) + ' 没有完成记录。</div>';
        html += '<label class="wr-mi-filter wr-mi-filter-grow">搜索步骤 <input class="glass-input" type="search" data-mi-search value="' + esc(st.search) + '" placeholder="搜索步骤 / 条目" /></label>';
        if (!tasks.length) return html + '<div class="wr-mi-empty">当前模块没有步骤/条目。</div>';
        var list = tasks.filter(function (t) { return !q || String(t.title || '').toLowerCase().indexOf(q) >= 0; });
        html += list.length ? '<div class="wr-mi-record-list">' + list.map(function (t, idx) {
          var origIndex = tasks.indexOf(t);
          var done = !!everDone[String(origIndex)];
          return '<div class="wr-mi-record-item"><strong>' + esc(t.title || ('条目 ' + (idx + 1))) + '</strong><span>' + (done ? '曾完成' : '未完成') + (t.amountOrDuration ? ' · ' + esc(t.amountOrDuration) : '') + (t.priority ? ' · 优先级 ' + esc(t.priority) : '') + '</span></div>';
        }).join('') + '</div>' : '<div class="wr-mi-empty">没有符合搜索条件的步骤。</div>';
        return html;
      }
      var phaseHtml = phases.length ? '<div class="wr-mi-phase-list">' + phases.map(function (p) {
        return '<div class="wr-mi-phase-item"><div class="wr-mi-phase-head"><strong>' + esc(p.title) + '</strong><span>' + p.done + '/' + p.total + ' 项 · ' + p.pct + '%</span></div><div class="wr-mi-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + p.pct + '"><i style="width:' + p.pct + '%"></i></div></div>';
      }).join('') + '</div>' : '<div class="wr-mi-empty">' + (tasks.length ? '当前模块没有阶段字段，使用步骤/条目列表展示进度。' : '暂无步骤或阶段记录。') + '</div>';
      details =
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">阶段时间线</div>' + phaseHtml + '</div>' +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">步骤 / 条目（按日期与搜索）</div><div data-mi-detail-list>' + glListHtml() + '</div></div>' +
        customConfigHtml(cm, cfg, type) +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">关联模块数据（只读）</div>' + linkedContextHtml(appState, cfg.linkModules) + '</div>';
      actions = '<button type="button" class="glass-btn accent" data-mi-action="scroll" data-mi-target="[data-toggle-custom], [data-save-custom-record]">打卡 / 记录进度</button>' +
        '<button type="button" class="glass-btn" data-mi-toggle-details>' + ((uiMode === 'detailed' || st.detailOpen) ? '收起详情' : '查看详情') + '</button>' +
        '<button type="button" class="glass-btn" data-mi-action="scroll" data-mi-target="[data-mi-custom-config]">自定义设置</button>';
      model.detailsHtml = details;
      model.detailListHtml = glListHtml;
      chartCaption = '口径：' + (st.range ? RANGE_UNIT[st.range] : '') + (tasks.length ? '，总进度按曾勾选完成的步骤统计；' : '；') + '趋势按 taskDone 完成日期汇总，不推测未记录的完成时间。当前周期：' + (builtGL.trend ? builtGL.trend.periodLabel : '') + '。';
      if (glType === 'progress') chartCaption = '口径：总进度 ' + glProgressPct + '%（' + doneTaskCount + '/' + tasks.length + ' 项曾完成）；' + (builtGL.trend ? '下方详情趋势当前周期：' + builtGL.trend.periodLabel + '。' : '');
    } else if (type === 'record' || type === 'study') {
      var isStudy = type === 'study';
      var freqType = chosenType('bar', cfg);
      var targetDateR = cfg.targetDate || (validDateKey(cm.targetDate) ? cm.targetDate : (validDateKey(plan.targetDate) ? plan.targetDate : ''));
      var daysLeftR = targetDateR ? Math.round((parseDateKey(targetDateR) - parseDateKey(today)) / 86400000) : null;
      var numericMap = {};
      records.forEach(function (r) { if (r.num != null && isFinite(r.num)) numericMap[r.date] = { v: (numericMap[r.date] ? numericMap[r.date].v : 0) + r.num }; });
      var hasNumeric = Object.keys(numericMap).length > 0;
      var workMap = {};
      var workUnit = ' 项';
      if (isStudy) {
        if (hasNumeric) { workMap = numericMap; workUnit = unit ? (' ' + unit) : ' 分钟'; }
        else if (Object.keys(taskDoneMap).length) { workMap = taskDoneMap; workUnit = unit ? (' ' + unit) : ' 项'; }
        else { records.forEach(function (r) { workMap[r.date] = { v: (workMap[r.date] ? workMap[r.date].v : 0) + 1 }; }); workUnit = unit ? (' ' + unit) : ' 次'; }
      } else {
        workMap = freqMap;
        workUnit = ' 次';
      }
      var catCountsR = {}, catNamesR = [];
      records.forEach(function (r) { var c = r.category || '未分类'; if (!(c in catCountsR)) { catCountsR[c] = 0; catNamesR.push(c); } catCountsR[c]++; });
      var latestRecR = records.length ? records[records.length - 1] : null;
      var focusR = !records.length && !activeDates.length ? (isStudy ? '还没有学习/工作记录，先记录一次或完成一个步骤，之后才能查看投入趋势。' : '还没有记录，先写下第一条，之后才能查看频率与时间线。') : (latestRecR ? ('最近记录：' + latestRecR.date + ' · ' + (latestRecR.text || (latestRecR.num != null ? fmt1(latestRecR.num) + (unit || '') : '已记录')) + '。') : ('最近活跃：' + (activeDates[activeDates.length - 1] || '暂无') + '。'));
      overviewHtml =
        statHtml(isStudy ? '今日记录' : '今日记录', recordsOnDate(today).length ? (recordsOnDate(today).length + ' 条') : (activeSet[today] ? '已记录' : '未记录'), '来源：本模块记录') +
        statHtml('近 7 天', records.filter(function (r) { return r.date >= weekStart && r.date <= today; }).length + ' 条记录', '近 7 天有效记录数') +
        statHtml('近 30 天', records.filter(function (r) { return r.date >= last30Start && r.date <= today; }).length + ' 条', '仅统计已有记录，不补造缺失日期') +
        statHtml(isStudy ? '剩余目标天数' : '连续记录', isStudy ? (daysLeftR == null ? '—' : (daysLeftR >= 0 ? '剩余 ' + daysLeftR + ' 天' : '已过 ' + Math.abs(daysLeftR) + ' 天')) : streak.n + ' 天', isStudy ? (targetDateR || '未设置目标日期') : (streak.n ? streak.label + '向前连续有记录' : '今天/昨天暂无记录')) +
        '<div class="wr-mi-focus"><span class="wr-mi-focus-label">最该关注</span><span>' + esc(focusR) + '</span></div>';
      var builtR = buildTrendMain(workMap, { agg: 'sum' }, isStudy ? '学习/工作投入趋势' : '记录频率趋势', color, isStudy ? '还没有学习/工作记录，无法绘制投入趋势。' : '还没有记录，无法绘制记录频率趋势。', {
        chartType: freqType, unit: workUnit, seriesLabel: isStudy ? '投入量' : '记录次数',
        categories: catNamesR.length > 1 ? function () { return { labels: catNamesR, values: catNamesR.map(function (c) { return catCountsR[c]; }) }; } : null,
        donutTitle: '记录分类分布', summary: undefined
      });
      mainConfig = builtR.config;
      if (freqType === 'progress') {
        var doneRate = tasks.length ? progressPct : (activeDates.length ? rate7 : 0);
        mainConfig.values = [doneRate]; mainConfig.labels = [isStudy ? '步骤推进 ' + doneRate + '%' : '今日已记录']; mainConfig.summary = (isStudy ? '步骤推进进度：' + doneRate + '%' : '记录活跃率：' + doneRate + '%');
      }
      explain = !records.length && !activeDates.length ? ['还没有记录，趋势、分类分布与数值字段映射均保持为空，不显示模拟数据。'] : [
        '记录次数：近 7 天 ' + records.filter(function (r) { return r.date >= weekStart && r.date <= today; }).length + ' 条，近 30 天 ' + records.filter(function (r) { return r.date >= last30Start && r.date <= today; }).length + ' 条。',
        '分类：' + (catNamesR.length ? catNamesR.slice(0, 4).map(function (c) { return c + ' ' + catCountsR[c] + ' 次'; }).join('、') + '（来自记录中的分类字段；未填写归为未分类）。' : '记录里没有分类字段，暂不展示分类分布。'),
        hasNumeric ? ('数值字段：有 ' + Object.keys(numericMap).length + ' 天包含数值记录' + (unit ? '（单位 ' + unit + '）' : '') + '，可在详情查看数值趋势。') : '数值字段：记录中没有数值字段或自定义字段数值，暂无法绘制数值趋势（不估算）。',
        isStudy && targetDateR ? ('目标日期：剩余 ' + (daysLeftR != null && daysLeftR >= 0 ? daysLeftR + ' 天' : '已过 ' + Math.abs(daysLeftR || 0) + ' 天') + '。') : ''
      ].filter(Boolean);
      details =
        '<div class="wr-mi-grid-2">' +
          '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">分类分布</div>' + (catNamesR.length && records.length ? '<div data-mi-chart="recordCat"></div>' : '<div class="wr-mi-empty">记录里没有分类字段，暂时无法统计分类分布（不根据文字猜测分类）。</div>') + '</div>' +
          '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">自定义数值字段趋势</div>' + (hasNumeric ? '<div data-mi-chart="recordNum"></div><p class="wr-mi-small-p">来源：记录中数值字段（金额/数值/自定义字段等）' + (unit ? '，单位 ' + esc(unit) : '') + '。</p>' : '<div class="wr-mi-empty">记录里没有可用数值字段，暂无法绘制数值趋势（不估算）。</div>') + '</div>' +
        '</div>' +
        (isStudy ? '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">阶段 / 步骤推进</div>' + (tasks.length ? '<div class="wr-mi-phase-list">' + tasks.map(function (t, i) { return '<div class="wr-mi-phase-item"><div class="wr-mi-phase-head"><strong>' + esc(t.title || ('步骤 ' + (i + 1))) + '</strong><span>' + (everDone[String(i)] ? '曾完成' : '未完成') + '</span></div><div class="wr-mi-progress-track"><i style="width:' + (everDone[String(i)] ? '100' : '0') + '%"></i></div></div>'; }).join('') + '</div>' : '<div class="wr-mi-empty">当前模块没有步骤列表。</div>') + '<p class="wr-mi-small-p">' + (targetDateR ? ('目标日期：' + targetDateR + '，' + (daysLeftR >= 0 ? '剩余 ' + daysLeftR + ' 天。' : '已过 ' + Math.abs(daysLeftR) + ' 天。')) : '未设置目标日期。') + '</p></div>' : '') +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">时间线与记录（按日期/搜索）</div><div data-mi-detail-list>' + (function () {
          var html = recordDateNavHtml(st);
          var day = recordsOnDate(st.recordDate);
          html += day.length ? day.map(function (r) { return '<div class="wr-mi-record-item"><strong>' + esc(r.date) + ' · ' + esc(r.text || (r.num != null ? '数值 ' + fmt1(r.num) : '记录')) + '</strong><span>' + (r.num != null ? '数值：' + esc(fmt1(r.num) + (unit || '')) + ' · ' : '') + (r.note ? '备注：' + esc(r.note) : '来源：本模块记录') + '</span></div>'; }).join('') : '<div class="wr-mi-empty">' + esc(st.recordDate) + ' 没有记录。</div>';
          html += recordListHtml();
          return html;
        })() + '</div></div>' +
        customConfigHtml(cm, cfg, type) +
        '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">关联模块数据（只读）</div>' + linkedContextHtml(appState, cfg.linkModules) + '</div>';
      actions = '<button type="button" class="glass-btn accent" data-mi-action="scroll" data-mi-target="#custom-record-text">' + (isStudy ? '记录学习/工作' : '记录一条') + '</button>' +
        '<button type="button" class="glass-btn" data-mi-toggle-details>' + ((uiMode === 'detailed' || st.detailOpen) ? '收起详情' : '查看详情') + '</button>' +
        '<button type="button" class="glass-btn" data-mi-action="scroll" data-mi-target="[data-mi-custom-config]">自定义设置</button>';
      model.detailsHtml = details;
      model.detailListHtml = function () {
        var html = recordDateNavHtml(st);
        var day = recordsOnDate(st.recordDate);
        html += day.length ? day.map(function (r) { return '<div class="wr-mi-record-item"><strong>' + esc(r.date) + ' · ' + esc(r.text || '记录') + '</strong><span>' + (r.note ? '备注：' + esc(r.note) : '来源：本模块记录') + '</span></div>'; }).join('') : '<div class="wr-mi-empty">' + esc(st.recordDate) + ' 没有记录。</div>';
        return html + recordListHtml();
      };
      chartCaption = '口径：' + RANGE_UNIT[st.range] + '，' + (isStudy ? (hasNumeric ? '按记录中的数值字段汇总' : '按完成步骤/记录次数汇总') : '按每日记录条数汇总') + '；无记录的日期不显示，不模拟数据。当前周期：' + (builtR.trend ? builtR.trend.periodLabel : '') + '。';
      model._recordDraw = function (root) {
        if (!INS.renderChart) return;
        if (catNamesR.length && records.length) {
          var ce = $('[data-mi-chart="recordCat"]', root);
          if (ce) INS.renderChart(ce, { type: 'donut', title: '记录分类分布（次）', labels: catNamesR, values: catNamesR.map(function (c) { return catCountsR[c]; }), unit: ' 次', centerLabel: records.length + ' 次', color: color, summary: '分类分布：' + catNamesR.map(function (c) { return c + ' ' + catCountsR[c] + ' 次'; }).join('；'), onPointClick: function (i) { setPointDetail(root.closest('.wr-mi-panel') || root, '分类「' + catNamesR[i] + '」有 ' + catCountsR[catNamesR[i]] + ' 条记录。'); } });
        }
        if (hasNumeric) {
          var ne = $('[data-mi-chart="recordNum"]', root);
          if (ne) {
            var nt = buildTrend(st.range, st.offset, numericMap, { agg: 'sum' });
            INS.renderChart(ne, { type: 'line', title: '自定义字段趋势（' + (unit || '数值') + '）', labels: nt.labels, values: nt.values, unit: unit ? (' ' + unit) : '', color: color, minPoints: 2, emptyText: '当前周期没有数值记录。', summary: '数值趋势：' + nt.labels.map(function (l, i) { return l + ' ' + fmt1(nt.values[i]) + (unit ? ' ' + unit : ''); }).join('；'), onPointClick: function (i, p) { setPointDetail(root.closest('.wr-mi-panel') || root, p.label + '：' + fmt1(p.value) + (unit ? ' ' + unit : '') + '（来自记录中的数值字段）。'); } });
          }
        }
      };
    } else {
      // fallback 按记录处理
      model.title = cm.name || '自定义模块';
      overviewHtml = statHtml('今日', activeSet[today] ? '已记录' : '未记录', '来源：本模块记录') + statHtml('近 7 天', active7 + ' 天', '活跃天数') + '<div class="wr-mi-focus"><span class="wr-mi-focus-label">最该关注</span><span>' + esc(focusHabit || '先记录一次。') + '</span></div>';
      var builtFB = buildTrendMain(freqMap, { agg: 'sum' }, '记录频率趋势', color, '还没有记录。', { chartType: chosenType('bar', cfg), unit: unit || ' 次' });
      mainConfig = builtFB.config;
      explain = ['记录频率：近 7 天 ' + active7 + ' 天。'];
      details = '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">记录（按日期）</div><div data-mi-detail-list>' + (function () { var h = recordDateNavHtml(st); h += activeSet[st.recordDate] ? '<div class="wr-mi-record-item"><strong>' + esc(st.recordDate) + ' · 有记录</strong></div>' : '<div class="wr-mi-empty">' + esc(st.recordDate) + ' 没有记录。</div>'; h += recordListHtml(); return h; })() + '</div></div>' + customConfigHtml(cm, cfg, type) + '<div class="wr-mi-sub-card"><div class="wr-mi-sub-title">关联模块数据（只读）</div>' + linkedContextHtml(appState, cfg.linkModules) + '</div>';
      actions = '<button type="button" class="glass-btn accent" data-mi-action="scroll" data-mi-target="#custom-record-text">记录一条</button><button type="button" class="glass-btn" data-mi-toggle-details>' + ((uiMode === 'detailed' || st.detailOpen) ? '收起详情' : '查看详情') + '</button>';
      chartCaption = '口径：按有记录日期统计。';
      model.detailsHtml = details;
    }
    if (model.detailsHtml == null) model.detailsHtml = details;
    if (!actions) actions = '<button type="button" class="glass-btn accent" data-mi-action="scroll" data-mi-target="#custom-record-text">记录一条</button><button type="button" class="glass-btn" data-mi-toggle-details>' + ((uiMode === 'detailed' || st.detailOpen) ? '收起详情' : '查看详情') + '</button>';
    if (!explain.length) explain = ['暂无足够数据生成解读。'];
    var modKey = 'custom:' + cmId;
    var baseDraw = model._recordDraw || null;
    return {
      mod: modKey, title: model.title, subtitle: model.subtitle,
      overviewHtml: overviewHtml,
      mainTitle: rangeBarHtml(modKey, st, (st._trend ? st._trend.periodLabel : ''), st.offset < 0),
      mainConfig: mainConfig, explain: explain, actionsHtml: actions,
      detailsHtml: details, detailListHtml: model.detailListHtml || null,
      chartCaption: chartCaption,
      drawDetails: function (root) {
        if (baseDraw) { baseDraw(root); return; }
        if (!INS.renderChart) return;
        if (type === 'finance') {
          if (finEntries.length) {
            var ce = $('[data-mi-chart="cat"]', root);
            if (ce) INS.renderChart(ce, { type: 'donut', title: '分类占比（元）', labels: catNames, values: catNames.map(function (c) { return catTotals[c]; }), unit: ' 元', centerLabel: fmt1(finEntries.reduce(function (a, e) { return a + e.amount; }, 0)) + ' 元', color: color, summary: '分类占比：' + catNames.map(function (c) { return c + ' ' + fmt1(catTotals[c]) + ' 元'; }).join('；'), onPointClick: function (i) { setPointDetail(root.closest('.wr-mi-panel') || root, '分类「' + catNames[i] + '」：' + fmt1(catTotals[catNames[i]]) + ' 元，' + catCounts[catNames[i]] + ' 笔（本机记录）。'); } });
          }
          if (budget != null) {
            var be = $('[data-mi-chart="budget"]', root);
            if (be) INS.renderChart(be, { type: 'progress', title: '月度预算进度', labels: ['已用 ' + fmt1(thisMonth) + ' / ' + fmt1(budget) + ' 元'], values: [Math.min(100, budget > 0 ? Math.round(thisMonth / budget * 100) : 0)], unit: '%', color: thisMonth > budget ? '#dc2626' : color, summary: '本月已用 ' + fmt1(thisMonth) + ' 元，预算 ' + fmt1(budget) + ' 元' + (thisMonth > budget ? '，超出 ' + fmt1(thisMonth - budget) + ' 元（中性提醒）' : '，剩余 ' + fmt1(budget - thisMonth) + ' 元') });
          }
        } else if (type === 'record' || type === 'study') {
          if (model._recordDraw) model._recordDraw(root);
        }
      },
      onAction: function (act, root) {
        if (act === 'custom-save-config') {
          var cfgRoot = $('[data-mi-custom-config]', root) || root;
          function val(name) { var el = $('[data-mi-cfg="' + name + '"]', cfgRoot); return el ? (el.type === 'checkbox' ? el.checked : el.value) : null; }
          var next = {
            type: val('type'), unit: String(val('unit') || '').trim().slice(0, 12), period: val('period'), chartType: val('chartType'),
            color: val('color'), fieldsText: String(val('fieldsText') || '').trim().slice(0, 80),
            budget: (function () { var b = val('budget'); return b != null && String(b).trim() !== '' && isFinite(Number(b)) && Number(b) >= 0 ? Number(b) : null; })(),
            targetDate: validDateKey(val('targetDate')) ? val('targetDate') : '',
            showOnHome: !!val('showOnHome'), allowXiaoZhi: !!val('allowXiaoZhi'),
            linkModules: ['sleep', 'fitness', 'tasks', 'weather', 'mood'].filter(function (k) { var el = $('[data-mi-cfg-link="' + k + '"]', cfgRoot); return el && el.checked; })
          };
          if (!CUSTOM_TYPE_LABELS[next.type]) next.type = type;
          cm.insightsConfig = next;
          if (/^#[0-9a-fA-F]{6}$/.test(String(next.color || ''))) cm.color = next.color;
          try { var cst = getPanelState(modKey); cst.range = next.period; cst.offset = 0; cst._customInit = cmId; } catch (_) {}
          try { if (window.WisdomData && window.WisdomData.saveState) window.WisdomData.saveState(appState); } catch (_) {}
          toast('已保存自定义模块设置');
          setTimeout(function () { try { if (typeof window.__wrReloadModal === 'function') window.__wrReloadModal(); } catch (_) {} }, 30);
          return true;
        }
        return false;
      }
    };
  }

  function saveStateAndReload(appState) {
    try { var DD = window.WisdomData || window.D || {}; if (DD.saveState) DD.saveState(appState); } catch (_) {}
    try { if (typeof window.__wrReloadModal === 'function') { window.__wrReloadModal(); return; } } catch (_) {}
    try { if (typeof window.__wrAppReloadFromStorage === 'function') window.__wrAppReloadFromStorage(); } catch (_) {}
  }
  function builderFor(mod, appState) {
    if (mod === 'goals') return buildGoals(appState || readLocalJson('wisdom_platform_web_v1', {}));
    if (mod === 'sleep') return buildSleep(appState);
    if (mod === 'tasks') return buildTasks(appState);
    if (mod === 'meals') return buildMeals(appState);
    if (mod === 'mood') return buildMood(appState);
    if (mod.indexOf('custom:') === 0) return buildCustom(appState, mod.slice(7));
    return buildExercise(mod, appState);
  }

  /* ======================================================================
     DOM 挂载与交互
     ====================================================================== */
  function rootOfMod(mod) { return document.querySelector('[data-wr-mi="' + mod + '"]'); }
  function setPointDetail(root, html) {
    if (!root) return;
    var el = $('[data-mi-point-detail]', root);
    if (el) el.innerHTML = html;
  }

  function renderInto(host, built, st, preserveScroll) {
    var scroller = null, scTop = 0;
    try {
      var oldRoot = $('.wr-mi-panel', host);
      scroller = oldRoot ? (oldRoot.closest('#modal-body, .wr-goals-content, .wr-auth-card') || null) : null;
      if (scroller) scTop = scroller.scrollTop;
    } catch (_) {}
    host.innerHTML = shellHtml(built.mod, built.title, built.subtitle, built.overviewHtml, built.mainTitle, '<div class="wr-mi-explain"><strong>数据解读</strong><ul>' + built.explain.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>', built.actionsHtml, built.detailsHtml, uiMode === 'detailed' || st.detailOpen);
    var root = host.firstElementChild;
    if (!root) return;
    var open = uiMode === 'detailed' || st.detailOpen;
    var caption = $('[data-mi-caption]', root);
    if (caption) caption.textContent = built.chartCaption || '';
    var mainEl = $('[data-mi-chart="main"]', root);
    if (mainEl && INS.renderChart) {
      var cfg = Object.assign({}, built.mainConfig);
      cfg.onPointClick = function (i, p, ev) {
        try { if (built.mainConfig && typeof built.mainConfig.onPointClick === 'function') built.mainConfig.onPointClick(i, p, ev); } catch (_) {}
      };
      INS.renderChart(mainEl, cfg);
    }
    if (open && typeof built.drawDetails === 'function') {
      try { built.drawDetails(root); } catch (e) { try { console.error(e); } catch (_) {} }
    }
    if (typeof built.afterRender === 'function') {
      try { built.afterRender(root); } catch (e) { try { console.error(e); } catch (_) {} }
    }
    if (scroller && preserveScroll) { try { scroller.scrollTop = scTop; } catch (_) {} }
    bindPanel(root, host, built, st);
  }

  function reRender(host, mod, appState, preserveScroll) {
    var st = getPanelState(mod);
    var built = mod === 'goals' ? buildGoals(appState || readLocalJson('wisdom_platform_web_v1', {})) : (mod === 'sleep' ? buildSleep(appState) : (mod === 'tasks' ? buildTasks(appState) : buildExercise(mod, appState)));
    renderInto(host, built, st, preserveScroll !== false);
    return built;
  }

  function refreshDetailList(root, built, st) {
    var box = $('[data-mi-detail-list]', root);
    if (box && typeof built.detailListHtml === 'function') box.innerHTML = built.detailListHtml();
  }

  function bindPanel(root, host, built, st) {
    var mod = built.mod;
    var appStateRef = built._state || null;
    function currentState() {
      if (mod === 'goals') return readLocalJson('wisdom_platform_web_v1', {});
      return (host && host.__wrAppState) || window.__wrLastAppState || null;
    }
    // 通过闭包保存每次 mount 的 state（app.js 传入对象引用）
    var stateRef = host.__wrAppState;
    function rerender() {
      var st2 = getPanelState(mod);
      var b2 = builderFor(mod, stateRef);
      renderInto(host, b2, st2, true);
    }
    function updateList() {
      var st2 = getPanelState(mod);
      var b2 = builderFor(mod, stateRef);
      refreshDetailList(root, b2, st2);
      bindListControls(root, host, b2, st2, rerender);
    }
    root.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var rangeBtn = t.closest('[data-mi-range]');
      if (rangeBtn) { e.preventDefault(); st.range = rangeBtn.getAttribute('data-mi-range'); st.offset = 0; rerender(); return; }
      if (t.closest('[data-mi-prev]')) { e.preventDefault(); if (st.offset > -8) { st.offset--; rerender(); } return; }
      if (t.closest('[data-mi-next]')) { e.preventDefault(); if (st.offset < 0) { st.offset++; rerender(); } return; }
      var modeBtn = t.closest('[data-mi-mode]');
      if (modeBtn) {
        e.preventDefault();
        uiMode = modeBtn.getAttribute('data-mi-mode') === 'detailed' ? 'detailed' : 'concise';
        st.detailOpen = uiMode === 'detailed';
        try { localStorage.setItem('wisdom_insight_mode_v1', uiMode); } catch (_) {}
        rerender(); return;
      }
      if (t.closest('[data-mi-toggle-details]')) { e.preventDefault(); st.detailOpen = !(uiMode === 'detailed' || st.detailOpen); if (uiMode === 'detailed' && !st.detailOpen) uiMode = 'concise'; rerender(); return; }
      var showBtn = t.closest('[data-mi-show-all]');
      if (showBtn) { e.preventDefault(); st.showAll = !st.showAll; updateList(); return; }
      var pickDate = t.closest('[data-mi-pick-date]');
      if (pickDate) { e.preventDefault(); st.recordDate = pickDate.getAttribute('data-mi-pick-date'); updateList(); return; }
      if (t.closest('[data-mi-record-prev]') || t.closest('[data-mi-record-next]')) {
        e.preventDefault();
        var d = parseDateKey(st.recordDate) || new Date();
        d = addDays(d, t.closest('[data-mi-record-prev]') ? -1 : 1);
        st.recordDate = dateKey(d); updateList(); return;
      }
      var jumpTask = t.closest('[data-mi-jump-task]');
      if (jumpTask) {
        e.preventDefault();
        var id = jumpTask.getAttribute('data-mi-jump-task');
        var row = document.querySelector('#modal-body .task-row[data-task-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
        if (row) {
          row.scrollIntoView({ block: 'center', behavior: 'smooth' });
          row.classList.add('wr-mi-jump-highlight');
          setTimeout(function () { row.classList.remove('wr-mi-jump-highlight'); }, 1800);
        } else toast('已在当前待办列表中定位该记录');
        return;
      }
      var quickPri = t.closest('[data-mi-quick-priority]');
      if (quickPri) {
        e.preventDefault();
        var tid = quickPri.getAttribute('data-mi-quick-priority');
        var pnew = Number(quickPri.getAttribute('data-value'));
        var task = (stateRef && stateRef.tasks || []).map(function (x) { return x; }).filter(function (x) { return String(x.id) === String(tid); })[0];
        if (!task) return;
        var due = task.dueAt ? new Date(task.dueAt) : null;
        openRescheduleDraft({ id: String(task.id), title: task.title, dueAt: task.dueAt, dueDate: due && !isNaN(due.getTime()) ? dateKey(due) : '', dueTime: due && !isNaN(due.getTime()) ? pad2(due.getHours()) + ':' + pad2(due.getMinutes()) : '', priority: task.priority, category: task.category, overdue: false }, { priority: pnew, why: '将「' + task.title + '」移动到' + (pnew === 1 ? '高' : (pnew === 3 ? '低' : '普通')) + '优先级。' });
        return;
      }
      var resched = t.closest('[data-mi-reschedule]');
      if (resched) {
        e.preventDefault();
        var rid = resched.getAttribute('data-mi-reschedule');
        var rt = (stateRef && stateRef.tasks || []).filter(function (x) { return String(x.id) === String(rid); })[0];
        if (rt) {
          var rd = rt.dueAt ? new Date(rt.dueAt) : null;
          openRescheduleDraft({ id: String(rt.id), title: rt.title, dueAt: rt.dueAt, dueDate: rd && !isNaN(rd.getTime()) ? dateKey(rd) : '', dueTime: rd && !isNaN(rd.getTime()) ? pad2(rd.getHours()) + ':' + pad2(rd.getMinutes()) : '', priority: rt.priority, category: rt.category, overdue: !!rd && dateKey(rd) < todayKey() }, { dueDate: rd && !isNaN(rd.getTime()) ? dateKey(addDays(rd, 1)) : dateKey(addDays(new Date(), 1)), why: '调整「' + rt.title + '」的日期、时间或优先级；这是草稿，确认前不会修改原待办。' });
        }
        return;
      }
      var goalModeBtn = t.closest('[data-mi-goal-mode]');
      if (goalModeBtn) {
        e.preventDefault();
        goalMode = goalModeBtn.getAttribute('data-mi-goal-mode');
        try { localStorage.setItem('wisdom_goal_mode_v1', goalMode); } catch (_) {}
        rerender(); return;
      }
      var goalJump = t.closest('[data-mi-goal-jump]');
      if (goalJump) {
        e.preventDefault();
        var pi = Number(goalJump.getAttribute('data-mi-goal-jump'));
        var planEl = document.querySelector('.wr-goal-plan[data-goal-plan="' + (window.CSS && CSS.escape ? CSS.escape(st.selectedGoalId) : '') + '"]');
        if (planEl) {
          var views = $$('.wr-goal-phase-view', planEl);
          var target = views[pi];
          if (target) { target.scrollIntoView({ block: 'center', behavior: 'smooth' }); target.classList.add('wr-mi-jump-highlight'); setTimeout(function () { target.classList.remove('wr-mi-jump-highlight'); }, 1800); }
        }
        return;
      }
      var actionBtn = t.closest('[data-mi-action]');
      if (actionBtn) {
        e.preventDefault();
        var act = actionBtn.getAttribute('data-mi-action');
        if (act === 'scroll') {
          var sel = actionBtn.getAttribute('data-mi-target');
          var targetEl = null;
          try { targetEl = sel ? document.querySelector('#modal-body ' + sel) || document.querySelector(sel) : null; } catch (_) {}
          if (targetEl) {
            try { targetEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
            try { targetEl.focus({ preventScroll: true }); } catch (_) {}
          } else toast('对应表单正在下方，请向下查看');
          return;
        }
        if (typeof built.onAction === 'function') {
          var res = built.onAction(act, root);
          if (res === 'rerender') rerender();
        }
        return;
      }
    });
    root.addEventListener('change', function (e) {
      var t = e.target; if (!t) return;
      if (t.matches('[data-mi-filter]')) { st.filter = t.value; updateList(); return; }
      if (t.matches('[data-mi-amount-range]')) { st.amountRange = t.value; updateList(); return; }
      if (t.matches('[data-mi-meal-filter]')) { st.mealFilter = t.value; updateList(); return; }
      if (typeof built.onChange === 'function') { var cr = built.onChange(t, root, rerender, stateRef); if (cr === 'rerender') rerender(); if (cr === 'list') updateList(); if (cr === true) return; }
      if (t.matches('[data-mi-goal-select]')) { st.selectedGoalId = t.value; goalPlanPick = t.value; rerender(); return; }
      if (t.matches('[data-mi-plan-minutes]')) { var v = Number(t.value); st.planMinutes = isFinite(v) && v > 0 ? Math.max(5, Math.min(180, v)) : null; rerender(); return; }
      if (t.matches('[data-mi-plan-date]')) { st.planDate = validDateKey(t.value) ? t.value : todayKey(); return; }
      if (t.matches('[data-mi-plan-start]')) { st.planStart = parseMinutes(t.value) != null ? t.value : '18:00'; return; }
    });
    root.addEventListener('input', function (e) {
      var t = e.target; if (!t) return;
      if (t.matches('[data-mi-search]')) {
        st.search = t.value;
        // 仅更新列表区域，保留输入焦点
        var st2 = getPanelState(mod);
        var b2 = builderFor(mod, stateRef);
        var box = $('[data-mi-detail-list]', root);
        if (box && b2.detailListHtml) {
          var caret = null;
          try { caret = t.selectionStart; } catch (_) {}
          box.innerHTML = b2.detailListHtml();
          var ni = box.querySelector('[data-mi-search]');
          if (ni) { try { ni.focus({ preventScroll: true }); if (caret != null) ni.setSelectionRange(caret, caret); } catch (_) {} }
        }
        bindListControls(root, host, b2, st2, rerender);
      } else if (typeof built.onInput === 'function') {
        built.onInput(t, root, rerender, stateRef);
      }
    });
    // 拖动优先级
    root.addEventListener('dragstart', function (e) {
      var card = e.target && e.target.closest ? e.target.closest('[data-mi-drag-task]') : null;
      if (!card) return;
      st.dragTaskId = card.getAttribute('data-mi-drag-task');
      try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', st.dragTaskId); } catch (_) {}
      card.classList.add('dragging');
    });
    root.addEventListener('dragend', function (e) {
      var card = e.target && e.target.closest ? e.target.closest('[data-mi-drag-task]') : null;
      if (card) card.classList.remove('dragging');
    });
    root.addEventListener('dragover', function (e) {
      var col = e.target && e.target.closest ? e.target.closest('[data-mi-drop-priority]') : null;
      if (!col || !st.dragTaskId) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (_) {}
      col.classList.add('drag-over');
    });
    root.addEventListener('dragleave', function (e) {
      var col = e.target && e.target.closest ? e.target.closest('[data-mi-drop-priority]') : null;
      if (col) col.classList.remove('drag-over');
    });
    root.addEventListener('drop', function (e) {
      var col = e.target && e.target.closest ? e.target.closest('[data-mi-drop-priority]') : null;
      if (!col) return;
      e.preventDefault(); col.classList.remove('drag-over');
      var id = st.dragTaskId; st.dragTaskId = '';
      if (!id) return;
      var newP = Number(col.getAttribute('data-mi-drop-priority'));
      var task = (stateRef && stateRef.tasks || []).filter(function (x) { return String(x.id) === String(id); })[0];
      if (!task) return;
      if (Number(task.priority) === newP) { toast('优先级没有变化'); return; }
      var due = task.dueAt ? new Date(task.dueAt) : null;
      openRescheduleDraft({ id: String(task.id), title: task.title, dueAt: task.dueAt, dueDate: due && !isNaN(due.getTime()) ? dateKey(due) : '', dueTime: due && !isNaN(due.getTime()) ? pad2(due.getHours()) + ':' + pad2(due.getMinutes()) : '', priority: task.priority, category: task.category, overdue: !!due && dateKey(due) < todayKey() }, { priority: newP, why: '通过拖动将「' + task.title + '」移动到' + (newP === 1 ? '高' : (newP === 3 ? '低' : '普通')) + '优先级。' });
    });
    bindListControls(root, host, built, st, rerender);
  }

  function bindListControls(root, host, built, st, rerender) {
    // 动态生成的列表控件依赖 root 委托，无需重复绑定；此函数保留用于未来扩展
  }

  window.__wrModuleInsightsMount = function (body, mod, appState, extra) {
    try {
      checkOwner();
      if (!body) return;
      if (extra) mod = extra;
      if (mod !== 'custom' && ['sleep', 'fitness', 'sports', 'tasks', 'meals', 'mood'].indexOf(mod) < 0 && mod.indexOf('custom:') !== 0) return;
      var key = mod;
      var host = body.querySelector('[data-wr-mi-host="' + key + '"]');
      if (!host) {
        host = document.createElement('div');
        host.className = 'wr-mi-host';
        host.setAttribute('data-wr-mi-host', key);
        body.insertBefore(host, body.firstChild);
      }
      host.__wrAppState = appState;
      window.__wrLastAppState = appState;
      var st = getPanelState(key);
      var freshOpen = false;
      try { if (body.dataset && body.dataset.wrFreshOpen === '1') { freshOpen = true; delete body.dataset.wrFreshOpen; } } catch (_) {}
      if (freshOpen) st.detailOpen = false;
      var built = builderFor(key, appState);
      renderInto(host, built, st, false);
    } catch (e) { try { console.error('module insights mount error', e); } catch (_) {} }
  };

  window.__wrGoalsInsightsMount = function (content) {
    try {
      checkOwner();
      if (!content) return;
      var existing = content.querySelector('.wr-mi-host[data-wr-mi-host="goals"]');
      if (existing) existing.remove();
      if (!content.querySelector('.wr-goal-list')) return;
      var host = document.createElement('div');
      host.className = 'wr-mi-host';
      host.setAttribute('data-wr-mi-host', 'goals');
      content.insertBefore(host, content.firstChild);
      var st = getPanelState('goals');
      var appState = readLocalJson('wisdom_platform_web_v1', {});
      host.__wrAppState = appState;
      var built = buildGoals(appState);
      renderInto(host, built, st, false);
    } catch (e) { try { console.error('goals insights mount error', e); } catch (_) {} }
  };
})();
