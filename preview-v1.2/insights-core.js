/* ==========================================================================
   统一可视化与行动草稿组件：
   - 时间范围切换、折线/柱状/环形/进度图、点击/悬停提示、空/不足/加载/错误状态
   - 图表文本摘要与无障碍标签；移动端横向滚动、44px 触控点
   - 统一“建议草稿”机制：展示来源/原因，可编辑，确认才写入，可撤销
   ========================================================================== */
(function () {
  'use strict';
  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function toast(m) { try { if (typeof window.__wrToast === 'function') window.__wrToast(m); } catch (_) {} }
  function elOf(target) { return typeof target === 'string' ? document.querySelector(target) : target; }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function addDays(d, n) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
  function fmtValue(v, unit) { return (v == null || v === '' || Number.isNaN(Number(v))) ? '—' : (Number(v).toFixed(Math.abs(Number(v) % 1) > 0.001 ? 1 : 0).replace(/\.0$/, '') + (unit || '')); }

  var COLORS = ['#0e7490', '#6b57d6', '#e0653a', '#2f9e72', '#c77bc4', '#d97706', '#2563eb', '#db2777'];

  function renderChart(target, cfg) {
    var box = elOf(target);
    if (!box) return;
    cfg = cfg || {};
    var type = cfg.type || 'bar';
    var labels = Array.isArray(cfg.labels) ? cfg.labels : [];
    var values = (Array.isArray(cfg.values) ? cfg.values : []).map(function (v) { return (v == null || v === '' || isNaN(Number(v))) ? null : Number(v); });
    var unit = cfg.unit || '';
    var chartId = cfg.chartId || ('wr-chart-' + Math.random().toString(36).slice(2, 7));
    if (cfg.loading) {
      box.innerHTML = '<div class="wr-chart-state loading" role="status">正在加载图表数据…</div>';
      return;
    }
    if (cfg.error) {
      box.innerHTML = '<div class="wr-chart-state error" role="alert">' + esc(cfg.error) + (cfg.onRetry ? ' <button type="button" class="mini-chip-btn" data-wr-chart-retry>重试</button>' : '') + '</div>';
      if (cfg.onRetry) { var rb = box.querySelector('[data-wr-chart-retry]'); if (rb) rb.addEventListener('click', function () { cfg.onRetry(); }); }
      return;
    }
    var valid = values.filter(function (v) { return v != null; });
    var minPoints = cfg.minPoints != null ? cfg.minPoints : (type === 'progress' || type === 'donut' ? 1 : 2);
    if (!values.length || !valid.length) {
      box.innerHTML = '<div class="wr-chart-empty" role="status">' + esc(cfg.emptyText || '暂无数据，记录几次后会在这里显示趋势。') + '</div>';
      return;
    }
    if (valid.length < minPoints) {
      box.innerHTML = '<div class="wr-chart-insufficient" role="status">还需要 ' + (minPoints - valid.length) + ' 个数据点才能形成趋势。' +
        '<div class="wr-chart-insufficient-data">' + labels.map(function (l, i) { return '<span>' + esc(l) + '：' + esc(fmtValue(values[i], unit)) + '</span>'; }).join('') + '</div></div>';
      return;
    }
    var color = cfg.color || COLORS[0];
    var summary = cfg.summary || (cfg.title ? cfg.title + '：' : '') + labels.map(function (l, i) { return l + ' ' + fmtValue(values[i], unit); }).join('；');
    var titleHtml = (cfg.title ? '<div class="wr-chart-head"><div class="wr-chart-title">' + esc(cfg.title) + '</div><div class="wr-chart-legend"><span class="wr-chart-legend-dot" style="background:' + esc(color) + '"></span>' + esc(cfg.seriesLabel || '数值') + '</div></div>' : '');
    var html = '<div class="wr-chart" id="' + esc(chartId) + '" data-chart-type="' + esc(type) + '">' + titleHtml +
      '<p class="wr-chart-summary" id="' + esc(chartId) + '-summary">' + esc(summary) + '</p>';
    if (type === 'progress') {
      var val = Math.max(0, Math.min(100, Number(valid[0]) || 0));
      html += '<div class="wr-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(val) + '" aria-label="' + esc(cfg.title || '进度') + '">' +
        '<div class="wr-progress-track"><i style="width:' + val.toFixed(1) + '%;background:' + esc(color) + '"></i></div>' +
        '<div class="wr-progress-label"><strong>' + esc(fmtValue(val, unit)) + '</strong><span>' + esc(labels[0] || '完成度') + '</span></div></div>';
    } else if (type === 'donut') {
      var total = valid.reduce(function (a, b) { return a + Math.max(0, b); }, 0) || 1;
      var acc = 0, stops = [];
      values.forEach(function (v, i) {
        var c = COLORS[i % COLORS.length];
        var pct = Math.max(0, Number(v) || 0) / total * 100;
        stops.push(c + ' ' + acc.toFixed(1) + '% ' + (acc + pct).toFixed(1) + '%');
        acc += pct;
      });
      html += '<div class="wr-donut-wrap"><div class="wr-donut" style="background:conic-gradient(' + stops.join(',') + ')" role="img" aria-label="' + esc(summary) + '"><span>' + esc(cfg.centerLabel || fmtValue(total, unit)) + '</span></div>' +
        '<ul class="wr-donut-legend">' + labels.map(function (l, i) {
          var v = values[i];
          var pct = v == null ? 0 : Math.round((Number(v) / total) * 100);
          return '<li><button type="button" class="wr-donut-item" data-point="' + i + '" aria-label="' + esc(l + ' ' + fmtValue(v, unit) + ' 占 ' + pct + '%') + '"><span class="wr-chart-legend-dot" style="background:' + COLORS[i % COLORS.length] + '"></span><span>' + esc(l) + '</span><b>' + esc(fmtValue(v, unit)) + ' · ' + pct + '%</b></button></li>';
        }).join('') + '</ul></div>';
    } else {
      var nums = valid.filter(function (v) { return v != null; });
      var maxV = Math.max.apply(null, nums.concat([0]));
      if (type === 'bar') {
        html += '<div class="wr-chart-scroll"><div class="wr-bars" role="img" aria-label="' + esc(summary) + '" style="min-width:' + Math.max(100, labels.length * 46) + 'px;--wr-chart-cols:' + labels.length + '">' +
          labels.map(function (l, i) {
            var v = values[i];
            var h = v == null ? 0 : (maxV > 0 ? Math.max(3, Math.round(Math.abs(v) / maxV * 100)) : 0);
            return '<button type="button" class="wr-bar-col" data-point="' + i + '" aria-label="' + esc(l + '：' + fmtValue(v, unit)) + '">' +
              '<span class="wr-bar-value">' + esc(fmtValue(v, unit)) + '</span>' +
              '<span class="wr-bar-track"><i style="height:' + h + '%;background:' + esc(color) + '"></i></span>' +
              '<span class="wr-bar-label">' + esc(l) + '</span></button>';
          }).join('') + '</div></div>';
      } else {
        var w = Math.max(labels.length * 48, 280), h = 170, padX = 24, padTop = 24, padBottom = 38;
        var plotW = w - padX * 2, plotH = h - padTop - padBottom;
        var span = Math.max(maxV, 1e-6);
        var pts = values.map(function (v, i) {
          var x = padX + (labels.length === 1 ? plotW / 2 : i * plotW / (labels.length - 1));
          var y = padTop + plotH - ((v == null ? 0 : v) / span) * plotH;
          return { x: x, y: y, v: v, i: i };
        });
        var path = pts.map(function (p, i) { return (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
        html += '<div class="wr-chart-scroll"><div class="wr-line-wrap" style="min-width:' + w + 'px">' +
          '<svg class="wr-line-svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + esc(summary) + '">' +
          '<path d="' + path + '" fill="none" stroke="' + esc(color) + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' +
          pts.map(function (p) { return '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="4" fill="' + esc(color) + '"/>'; }).join('') +
          '</svg>' +
          pts.map(function (p) {
            return '<button type="button" class="wr-line-point" data-point="' + p.i + '" style="left:' + (p.x / w * 100).toFixed(2) + '%;top:' + (p.y / h * 100).toFixed(2) + '%" aria-label="' + esc(labels[p.i] + '：' + fmtValue(p.v, unit)) + '"></button>';
          }).join('') +
          '<div class="wr-line-labels">' + labels.map(function (l) { return '<span>' + esc(l) + '</span>'; }).join('') + '</div>' +
          '</div></div>';
      }
    }
    html += '<div class="wr-chart-tip" role="status" aria-live="polite" hidden></div></div>';
    box.innerHTML = html;
    var root = box.querySelector('.wr-chart');
    if (!root) return;
    var tip = root.querySelector('.wr-chart-tip');
    function showPoint(i, ev) {
      var label = labels[i] || '';
      var val = values[i];
      if (tip) {
        tip.hidden = false;
        tip.innerHTML = '<strong>' + esc(label) + '</strong><span>' + esc(fmtValue(val, unit)) + '</span>';
        tip.setAttribute('data-point', String(i));
      }
      root.querySelectorAll('[data-point]').forEach(function (b) { b.classList.toggle('active', Number(b.getAttribute('data-point')) === i); });
      if (typeof cfg.onPointClick === 'function') { try { cfg.onPointClick(i, { label: label, value: val }, ev); } catch (_) {} }
    }
    root.querySelectorAll('[data-point]').forEach(function (b) {
      var i = Number(b.getAttribute('data-point'));
      b.addEventListener('click', function (ev) { ev.preventDefault(); showPoint(i, ev); });
      b.addEventListener('focus', function () { if (tip) { tip.hidden = false; tip.innerHTML = '<strong>' + esc(labels[i] || '') + '</strong><span>' + esc(fmtValue(values[i], unit)) + '</span>'; } });
      b.addEventListener('mouseenter', function () { if (tip) { tip.hidden = false; tip.innerHTML = '<strong>' + esc(labels[i] || '') + '</strong><span>' + esc(fmtValue(values[i], unit)) + '</span>'; } });
    });
  }

  function renderTrend(target, cfg) {
    var box = elOf(target);
    if (!box) return;
    cfg = cfg || {};
    var ranges = Array.isArray(cfg.ranges) && cfg.ranges.length ? cfg.ranges : [
      { key: 'day', label: '日' }, { key: 'week', label: '周' }, { key: 'month', label: '月' }, { key: 'quarter', label: '季度' }
    ];
    var active = cfg.activeRange || ranges[0].key;
    box.innerHTML =
      '<div class="wr-insight-trend">' +
        '<div class="wr-trend-bar">' +
          '<div class="wr-range-tabs" role="tablist" aria-label="时间范围">' + ranges.map(function (r) {
            return '<button type="button" role="tab" class="wr-range-tab' + (r.key === active ? ' active' : '') + '" data-wr-range="' + esc(r.key) + '" aria-selected="' + (r.key === active ? 'true' : 'false') + '">' + esc(r.label) + '</button>';
          }).join('') + '</div>' +
          (cfg.dateLabel ? '<div class="wr-date-nav"><button type="button" class="wr-date-btn" data-wr-trend-prev aria-label="前一段"' + (cfg.canPrev === false ? ' disabled' : '') + '>‹</button><span class="wr-date-label" data-wr-trend-date>' + esc(cfg.dateLabel) + '</span><button type="button" class="wr-date-btn" data-wr-trend-next aria-label="后一段"' + (cfg.canNext === false ? ' disabled' : '') + '>›</button></div>' : '') +
        '</div>' +
        '<div class="wr-trend-chart" data-wr-trend-chart></div>' +
      '</div>';
    box.querySelectorAll('[data-wr-range]').forEach(function (b) {
      b.addEventListener('click', function () { if (typeof cfg.onRange === 'function') cfg.onRange(b.getAttribute('data-wr-range')); });
    });
    var prev = box.querySelector('[data-wr-trend-prev]'); if (prev) prev.addEventListener('click', function () { if (cfg.canPrev !== false && typeof cfg.onPrev === 'function') cfg.onPrev(); });
    var next = box.querySelector('[data-wr-trend-next]'); if (next) next.addEventListener('click', function () { if (cfg.canNext !== false && typeof cfg.onNext === 'function') cfg.onNext(); });
    renderChart(box.querySelector('[data-wr-trend-chart]'), cfg);
  }

  /* ---------------- 统一建议草稿（确认才写入，可撤销） ---------------- */
  var draftState = null;
  function removeDraftMask() { var old = document.getElementById('wr-draft-mask'); if (old && old.parentNode) old.parentNode.removeChild(old); }
  function closeDraft() { draftState = null; removeDraftMask(); }
  function draftFieldHtml(f) {
    if (f.type === 'textarea') return '<label class="wr-draft-field"><span>' + esc(f.label) + '</span><textarea class="glass-input" data-draft-field="' + esc(f.name) + '" rows="2" maxlength="200">' + esc(f.value || '') + '</textarea></label>';
    if (f.type === 'select') return '<label class="wr-draft-field"><span>' + esc(f.label) + '</span><select class="glass-input" data-draft-field="' + esc(f.name) + '">' + (f.options || []).map(function (o) { return '<option value="' + esc(o.value) + '"' + (String(o.value) === String(f.value) ? ' selected' : '') + '>' + esc(o.label) + '</option>'; }).join('') + '</select></label>';
    return '<label class="wr-draft-field"><span>' + esc(f.label) + '</span><input class="glass-input" type="' + esc(f.type || 'text') + '" data-draft-field="' + esc(f.name) + '" value="' + esc(f.value == null ? '' : f.value) + '" maxlength="120" /></label>';
  }
  function renderDraft() {
    if (!draftState) return;
    var d = draftState;
    removeDraftMask();
    var mask = document.createElement('div');
    mask.id = 'wr-draft-mask';
    mask.className = 'wr-auth-mask wr-draft-mask';
    var fields = d.fields || [];
    var body = '';
    if (d.status === 'written') {
      body = '<div class="wr-draft-done" role="status"><strong>已写入：' + esc(d.resultText || d.title) + '</strong><p>写入来源：' + esc(d.source || '用户确认') + '</p>' +
        (d.undoId ? '<button type="button" class="glass-btn" data-wr-draft-undo>撤销本次写入</button>' : '') +
        '<button type="button" class="glass-btn accent" data-wr-draft-close>完成</button></div>';
    } else if (d.status === 'undone') {
      body = '<div class="wr-draft-done" role="status"><strong>已撤销写入</strong><p>刚才由草稿创建的记录已移除，原数据未被修改。</p><button type="button" class="glass-btn accent" data-wr-draft-close>完成</button></div>';
    } else {
      body = '<div class="wr-draft-source"><span class="mc-tag mc-tag-source">来源：' + esc(d.source || '本地数据') + '</span>' +
        (d.target ? '<span class="mc-tag">写入：' + esc(d.targetLabel || d.target) + '</span>' : '') + '</div>' +
        '<p class="wr-draft-why">' + esc(d.why || '请核对草稿内容，确认后才会写入。') + '</p>' +
        '<div class="wr-draft-fields">' + fields.map(draftFieldHtml).join('') + '</div>' +
        (d.note ? '<p class="wr-draft-note">' + esc(d.note) + '</p>' : '') +
        '<div class="wr-draft-actions"><button type="button" class="glass-btn accent" data-wr-draft-confirm>确认写入</button><button type="button" class="glass-btn" data-wr-draft-close>取消</button></div>';
    }
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-draft-card" role="dialog" aria-modal="true" aria-labelledby="wr-draft-title">' +
      '<div class="wr-auth-head"><div><div class="wr-auth-title" id="wr-draft-title">' + esc(d.title || '建议草稿') + '</div><div class="wr-auth-sub">先确认草稿，再写入；不会自动修改记录</div></div><button type="button" class="wr-auth-close" data-wr-draft-close aria-label="关闭草稿">×</button></div>' +
      '<div class="wr-draft-body">' + body + '</div></div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', function (e) { if (e.target === mask) closeDraft(); });
    mask.querySelectorAll('[data-wr-draft-close]').forEach(function (b) { b.addEventListener('click', function (e) { e.preventDefault(); closeDraft(); }); });
    mask.querySelectorAll('[data-draft-field]').forEach(function (inp) {
      inp.addEventListener('input', function () { d.values = d.values || {}; d.values[inp.getAttribute('data-draft-field')] = inp.value; });
      inp.addEventListener('change', function () { d.values = d.values || {}; d.values[inp.getAttribute('data-draft-field')] = inp.value; });
    });
    var conf = mask.querySelector('[data-wr-draft-confirm]');
    if (conf) conf.addEventListener('click', function (e) { e.preventDefault(); confirmDraft(); });
    var undo = mask.querySelector('[data-wr-draft-undo]');
    if (undo) undo.addEventListener('click', function (e) { e.preventDefault(); undoDraft(); });
    setTimeout(function () { try { var f = mask.querySelector('input,select,textarea,button'); if (f) f.focus(); } catch (_) {} }, 20);
  }
  function collectDraftValues(d) {
    var vals = Object.assign({}, d.values || {});
    var mask = document.getElementById('wr-draft-mask');
    if (mask) mask.querySelectorAll('[data-draft-field]').forEach(function (inp) { vals[inp.getAttribute('data-draft-field')] = inp.value; });
    return vals;
  }
  function confirmDraft() {
    var d = draftState;
    if (!d) return;
    var vals = collectDraftValues(d);
    var target = d.target;
    try {
      if (target === 'todo') {
        var title = String(vals.title || d.title || '').trim();
        if (!title) { toast('请填写待办标题'); return; }
        var added = (window.__wrTasksApi && window.__wrTasksApi.addMany) ? window.__wrTasksApi.addMany([{ title: title, priority: Number(vals.priority) || 2, category: vals.category === 'life' ? 'life' : 'work', dueAt: vals.dueDate ? new Date(vals.dueDate + 'T' + (vals.dueTime || '18:00') + ':00').toISOString() : null }]) : [];
        if (!added || !added.length) { toast('待办写入失败'); return; }
        d.undoId = added.map(function (x) { return x.id; });
        d.resultText = '待办「' + title + '」';
        d.status = 'written';
        renderDraft();
        return;
      }
      if (target === 'schedule') {
        var stitle = String(vals.title || d.title || '').trim();
        if (!stitle || !vals.date || !vals.start || !vals.end) { toast('请补全标题、日期与时间'); return; }
        var created = (window.__wrScheduleApi && window.__wrScheduleApi.addMany) ? window.__wrScheduleApi.addMany([{ title: stitle, date: vals.date, start: vals.start, end: vals.end, reminder: vals.reminder === '1' || vals.reminder === true }]) : [];
        if (!created || !created.length) { toast('日程写入失败'); return; }
        d.undoId = created.map(function (x) { return x.id; });
        d.resultText = '日程「' + stitle + '」' + vals.date + ' ' + vals.start + '-' + vals.end;
        d.status = 'written';
        renderDraft();
        return;
      }
      if (target === 'reminder') {
        var rtitle = String(vals.title || d.title || '').trim();
        var time = String(vals.time || '09:00').trim();
        if (!rtitle) { toast('请填写提醒标题'); return; }
        var h = (window.__wrReminderBridge && window.__wrReminderBridge.addHabit) ? window.__wrReminderBridge.addHabit({ title: rtitle, time: time, repeat: vals.repeat || 'daily', enabled: true }) : null;
        if (!h) { toast('提醒写入失败'); return; }
        d.undoId = h.id;
        d.resultText = '提醒「' + rtitle + '」' + time;
        d.status = 'written';
        renderDraft();
        return;
      }
      if (typeof d.onConfirm === 'function') {
        var r = d.onConfirm(vals);
        if (r === false) return;
        d.resultText = d.resultText || d.title;
        d.undoId = d.undoId || (d.undo ? 'custom' : '');
        d.status = 'written';
        renderDraft();
        return;
      }
      toast('草稿类型不可用');
    } catch (err) { toast('写入失败：' + (err && err.message ? err.message : '请重试')); }
  }
  function undoDraft() {
    var d = draftState;
    if (!d || d.status !== 'written') return;
    try {
      if (d.target === 'todo' && window.__wrTasksApi && window.__wrTasksApi.remove) window.__wrTasksApi.remove(d.undoId);
      else if (d.target === 'schedule' && window.__wrScheduleApi && window.__wrScheduleApi.remove) window.__wrScheduleApi.remove(d.undoId);
      else if (d.target === 'reminder' && window.__wrReminderBridge && window.__wrReminderBridge.removeHabit) window.__wrReminderBridge.removeHabit(d.undoId);
      else if (typeof d.undo === 'function') d.undo();
      d.status = 'undone';
      renderDraft();
      toast('已撤销本次写入');
    } catch (_) { toast('撤销失败，请手动检查记录'); }
  }
  function openDraft(draft) {
    if (!draft) return;
    draftState = Object.assign({ status: 'pending', values: {} }, draft);
    (draft.fields || []).forEach(function (f) { draftState.values[f.name] = f.value; });
    renderDraft();
  }

  window.__wrInsights = {
    renderChart: renderChart,
    renderTrend: renderTrend,
    openDraft: openDraft,
    closeDraft: closeDraft,
    getDraft: function () { return draftState; },
    colors: COLORS,
    dateKey: dateKey,
    addDays: addDays
  };
})();
