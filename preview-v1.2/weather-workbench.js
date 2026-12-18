/* ==========================================================================
   天气工作台：
   - 当前实况、来源/更新时间/预报范围、离线缓存与同步失败保留旧数据
   - 日期切换（今天/明天/后天/未来日期）、逐小时横向滑动、当前小时定位
   - 温度折线 / 降水概率柱状 / 风速柱状（复用统一图表组件，空数据不伪造）
   - 逐小时详情行、日出日落、风力变化说明、文字摘要
   - 基于真实字段的天气建议草稿（复用统一草稿，确认才写入，可撤销）
   ========================================================================== */
(function () {
  'use strict';
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function addDays(d, n) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
  function todayKey() { return dateKey(new Date()); }
  function offsetDate(n) { return dateKey(addDays(new Date(), n)); }
  function hourNum(t) { var m = String(t || '').match(/^(\d{1,2})/); return m ? Number(m[1]) : null; }
  function sourceOf(w) {
    if (w && w.sourceLabel) return String(w.sourceLabel);
    if (w && w.source) return String(w.source);
    return '本地示例 / 手动天气数据（非实时）';
  }
  function isRemoteSource(w) { return !!(w && (w.source || w.sourceLabel)); }
  function fmtUpdated(v) {
    if (!v) return '未记录';
    if (typeof v === 'number') { try { return dateKey(new Date(v)) + ' ' + new Date(v).toTimeString().slice(0, 5); } catch (_) { return String(v); } }
    var s = String(v);
    var d = new Date(s);
    if (!isNaN(d.getTime())) return dateKey(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    return s;
  }
  function fmtTimeOfIso(s) {
    if (!s) return '';
    var str = String(s);
    var m = str.match(/T(\d{2}:\d{2})/);
    if (m) return m[1];
    var m2 = str.match(/(\d{2}:\d{2})/);
    return m2 ? m2[1] : str;
  }
  function fmtVisibility(v) {
    if (v == null || v === '' || isNaN(Number(v))) return '暂无数据';
    var n = Number(v);
    return n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + ' km' : Math.round(n) + ' m';
  }
  function fmtNum(v, unit) {
    if (v == null || v === '' || isNaN(Number(v))) return '暂无数据';
    var n = Number(v);
    return (Math.abs(n % 1) > 0.001 ? n.toFixed(1) : String(Math.round(n))) + (unit || '');
  }
  function dirName(deg) {
    if (deg == null || deg === '' || isNaN(Number(deg))) return '';
    var dirs = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
    return dirs[Math.round((((Number(deg) % 360) + 360) % 360) / 45) % 8];
  }
  function iconGlyph(h) {
    var icon = h && h.icon;
    if (icon === 'sun') return '☀';
    if (icon === 'partly') return '⛅';
    if (icon === 'cloudy') return '☁';
    if (icon === 'rain') return '☂';
    if (icon === 'fog') return '≋';
    if (icon === 'night') return '☾';
    if (icon === 'snow') return '❄';
    var c = String((h && h.condition) || '');
    if (c.indexOf('雨') >= 0) return '☂';
    if (c.indexOf('雪') >= 0) return '❄';
    if (c.indexOf('晴') >= 0) return '☀';
    if (c.indexOf('多云') >= 0) return '⛅';
    if (c.indexOf('阴') >= 0) return '☁';
    return '·';
  }
  function iconLabel(icon) {
    return { sun: '晴', partly: '多云', cloudy: '阴', rain: '雨', fog: '雾', night: '夜间', snow: '雪' }[icon] || '';
  }
  function dayLabelFor(w, date) {
    var t = locTodayKey(w);
    if (date === t) return '今天';
    if (date === locOffsetDate(w, 1)) return '明天';
    if (date === locOffsetDate(w, 2)) return '后天';
    var f = getDayFc(w, date);
    if (f && f.day) return f.day;
    return date ? date.slice(5).replace('-', '/') : '';
  }
  function dateShort(date) { return date ? String(date).slice(5).replace('-', '/') : ''; }

  function getDayFc(w, date) {
    var list = (w && Array.isArray(w.forecast)) ? w.forecast : [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].date === date) return list[i];
    return null;
  }
  function validDateKeyWeather(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
  function locTodayKey(w) {
    if (w && w.locationToday && validDateKeyWeather(w.locationToday)) return w.locationToday;
    if (w && w.utcOffsetSeconds != null && isFinite(Number(w.utcOffsetSeconds))) {
      try { return new Date(Date.now() + Number(w.utcOffsetSeconds) * 1000).toISOString().slice(0, 10); } catch (_) {}
    }
    return todayKey();
  }
  function locNowHour(w) {
    if (w && w.utcOffsetSeconds != null && isFinite(Number(w.utcOffsetSeconds))) {
      try { return new Date(Date.now() + Number(w.utcOffsetSeconds) * 1000).getUTCHours(); } catch (_) {}
    }
    return new Date().getHours();
  }
  function locOffsetDate(w, n) {
    var base = locTodayKey(w);
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(base);
    if (!m) return offsetDate(n);
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    d.setDate(d.getDate() + n);
    return dateKey(d);
  }
  function dateList(w) {
    var t = locTodayKey(w);
    var dates = [];
    var fList = (w && Array.isArray(w.forecast)) ? w.forecast : [];
    fList.forEach(function (f) { if (f && f.date && dates.indexOf(f.date) < 0) dates.push(f.date); });
    if (!dates.length && w && w.hourlyByDate) {
      Object.keys(w.hourlyByDate).sort().forEach(function (d) { if (dates.indexOf(d) < 0) dates.push(d); });
    }
    if (w && w.hourlyByDate && w.hourlyByDate[t] && dates.indexOf(t) < 0) dates.unshift(t);
    if (!dates.length) dates = [t];
    return dates;
  }
  function getHourly(w, date) {
    if (!w) return null;
    if (w.hourlyByDate && Array.isArray(w.hourlyByDate[date]) && w.hourlyByDate[date].length) {
      return w.hourlyByDate[date].map(function (h) {
        return {
          date: h.date || date, time: h.time, temp: h.temp != null ? h.temp : null,
          feels: h.feels != null ? h.feels : null,
          icon: h.icon || '', condition: h.condition || iconLabel(h.icon),
          precipProb: h.precipProb != null ? h.precipProb : null,
          precipAmount: h.precipAmount != null ? h.precipAmount : null,
          windSpeed: h.windSpeed != null ? h.windSpeed : null,
          windDir: h.windDir != null ? h.windDir : null,
          humidity: h.humidity != null ? h.humidity : null,
          visibility: h.visibility != null ? h.visibility : null,
          legacy: false
        };
      });
    }
    if (date === locTodayKey(w) && Array.isArray(w.hourly) && w.hourly.length) {
      return w.hourly.map(function (h) {
        return {
          date: date, time: h.time, temp: h.temp != null ? h.temp : null,
          feels: null, icon: h.icon || '', condition: iconLabel(h.icon) || (w.condition || ''),
          precipProb: null, precipAmount: null, windSpeed: null, windDir: null,
          humidity: null, visibility: null, legacy: true
        };
      });
    }
    return null;
  }

  var wbDate = '';
  var wbHour = null;
  var pendingDate = '';
  var ctxW = null;
  var activeChart = 'temp';

  function currentHourValue(w) { return locNowHour(w); }
  function defaultHourIndex(w, date) {
    var h = getHourly(w, date);
    if (!h || !h.length) return 0;
    if (date === locTodayKey(w)) {
      var ch = currentHourValue(w);
      var best = 0, bestDiff = 999;
      h.forEach(function (x, i) {
        var hn = hourNum(x.time);
        if (hn == null) return;
        var diff = Math.abs(hn - ch);
        if (diff < bestDiff) { bestDiff = diff; best = i; }
      });
      return best;
    }
    for (var i = 0; i < h.length; i++) if (hourNum(h[i].time) === 8) return i;
    return 0;
  }
  function isNowHour(item, date, w) {
    if (date !== locTodayKey(w) || !item) return false;
    return hourNum(item.time) === currentHourValue(w);
  }

  function nextChangeText(w) {
    if (!w) return '暂无天气数据，无法判断下一次明显天气变化';
    var today = locTodayKey(w);
    var hourly = getHourly(w, today);
    if (hourly && hourly.length) {
      var nowH = currentHourValue(w);
      var curIdx = 0;
      for (var i = 0; i < hourly.length; i++) {
        var hn = hourNum(hourly[i].time);
        if (hn != null && hn <= nowH) curIdx = i;
      }
      var first = hourly[curIdx] || {};
      for (var j = curIdx + 1; j < hourly.length; j++) {
        var h = hourly[j];
        if (h.precipProb != null && h.precipProb >= 40 && !(first.precipProb != null && first.precipProb >= 40)) {
          return h.time + ' 前后降水概率升至 ' + h.precipProb + '%';
        }
        if (h.temp != null && first.temp != null && Math.abs(h.temp - first.temp) >= 3) {
          return h.time + ' 前后气温' + (h.temp < first.temp ? '下降' : '上升') + '至 ' + h.temp + '°C（当前 ' + first.temp + '°C）';
        }
        var condA = h.condition || iconLabel(h.icon);
        var condB = first.condition || iconLabel(first.icon);
        if (condA && condB && condA !== condB) return h.time + ' 前后转为' + condA;
        if (h.windSpeed != null && first.windSpeed != null && h.windSpeed - first.windSpeed >= 12) {
          return h.time + ' 前后风速升至 ' + h.windSpeed + ' km/h';
        }
      }
    }
    var fc = Array.isArray(w.forecast) ? w.forecast : [];
    for (var k = 0; k < fc.length; k++) {
      var f = fc[k];
      if (!f || !f.date || f.date <= today) continue;
      if (f.precip != null && f.precip >= 50) return (f.day || dayLabelFor(w, f.date)) + ' ' + (f.text || '有降水') + '（降水概率 ' + f.precip + '%）';
      if (f.max != null && w.tempMax != null && w.tempMax - f.max >= 5) return (f.day || dayLabelFor(w, f.date)) + ' ' + (f.text || '降温') + '（最高 ' + f.max + '°C）';
    }
    if (hourly && hourly.length) return '未来数小时天气较平稳（逐小时预报未显示明显变化）';
    return '逐小时数据不足，暂无法判断下一次明显天气变化';
  }
  window.__wrWeatherNextChangeText = nextChangeText;

  function tempDesc(h) {
    var valid = (h || []).filter(function (x) { return x.temp != null; });
    if (valid.length < 2) return '该日期逐小时气温数据不足，暂时无法说明温度趋势。';
    var min = valid[0], max = valid[0];
    valid.forEach(function (x) { if (x.temp < min.temp) min = x; if (x.temp > max.temp) max = x; });
    var trend = valid[valid.length - 1].temp - valid[0].temp;
    var trendText = Math.abs(trend) < 1 ? '整体变化平缓' : (trend > 0 ? '整体呈上升趋势' : '整体呈下降趋势');
    return '文字说明：最低 ' + min.temp + '°C（' + min.time + '），最高 ' + max.temp + '°C（' + max.time + '），' + trendText + '。仅依据所选日期逐小时气温。';
  }
  function precipDesc(h) {
    var valid = (h || []).filter(function (x) { return x.precipProb != null; });
    if (!valid.length) return '该日期暂无逐小时降水概率数据，无法绘制或推断降水趋势。';
    var max = valid[0];
    valid.forEach(function (x) { if (x.precipProb > max.precipProb) max = x; });
    var amounts = valid.map(function (x) { return x.precipAmount; }).filter(function (v) { return v != null; });
    var total = amounts.length ? amounts.reduce(function (a, b) { return a + Number(b); }, 0) : null;
    return '文字说明：最高降水概率 ' + max.precipProb + '% 出现在 ' + max.time + '；' +
      (max.precipProb >= 40 ? '降水可能性较高，外出建议带伞。' : '降水可能性较低。') +
      (total != null ? ' 逐小时累计降水量约 ' + total.toFixed(1) + ' mm。' : ' 数据源未提供逐小时降水量。');
  }
  function windDesc(h) {
    var valid = (h || []).filter(function (x) { return x.windSpeed != null; });
    if (!valid.length) return '该日期暂无逐小时风速数据，无法说明风力变化。';
    var min = valid[0], max = valid[0], sum = 0;
    valid.forEach(function (x) { if (x.windSpeed < min.windSpeed) min = x; if (x.windSpeed > max.windSpeed) max = x; sum += Number(x.windSpeed); });
    var avg = Math.round(sum / valid.length);
    var dirA = valid[0].windDir != null ? dirName(valid[0].windDir) : '';
    var dirB = valid[valid.length - 1].windDir != null ? dirName(valid[valid.length - 1].windDir) : '';
    return '风力变化：最小 ' + min.windSpeed + ' km/h（' + min.time + '），最大 ' + max.windSpeed + ' km/h（' + max.time + '），平均 ' + avg + ' km/h。' +
      (dirA ? ' 风向由' + dirA + (dirB && dirB !== dirA ? '转为' + dirB : '维持') + '。' : '');
  }

  function hourDetailHtml(h, w, date) {
    if (!h) return '<div class="wr-weather-empty">该日期暂无逐小时数据，无法展示小时详情。</div>';
    var windTxt = h.windSpeed != null ? ((dirName(h.windDir) ? dirName(h.windDir) + ' ' : '') + h.windSpeed + ' km/h') : '暂无数据';
    var summary = [
      '温度 ' + (h.temp != null ? h.temp + '°C' : '暂无数据'),
      '体感 ' + (h.feels != null ? h.feels + '°C' : '暂无数据'),
      h.condition || iconLabel(h.icon) || '暂无天气状况',
      '降水 ' + (h.precipProb != null ? h.precipProb + '%' : '暂无数据'),
      '风 ' + windTxt
    ].join(' · ');
    var fields = [
      ['时间', dateLabelForDetail(w, date) + ' ' + h.time],
      ['温度', h.temp != null ? h.temp + '°C' : '暂无数据'],
      ['体感温度', h.feels != null ? h.feels + '°C' : '暂无数据'],
      ['天气状况', h.condition || iconLabel(h.icon) || '暂无数据'],
      ['降水概率', h.precipProb != null ? h.precipProb + '%' : '暂无数据'],
      ['降水量', h.precipAmount != null ? Number(h.precipAmount).toFixed(1) + ' mm' : '暂无数据'],
      ['风向风速', windTxt],
      ['湿度', h.humidity != null ? h.humidity + '%' : '暂无数据'],
      ['能见度', h.visibility != null ? fmtVisibility(h.visibility) : '暂无数据']
    ];
    return '<div class="wr-weather-hour-detail-head">' + esc(h.time) + ' 详细数据</div>' +
      '<div class="wr-wh-detail-line">' + esc(summary) + '</div>' +
      '<details class="wr-wh-detail-more"><summary>完整小时明细</summary>' +
        '<div class="wr-weather-hour-fields">' + fields.map(function (f) {
          return '<div class="wr-wh-field" data-hour-field="' + esc(f[0]) + '"><span>' + esc(f[0]) + '</span><strong>' + esc(f[1]) + '</strong></div>';
        }).join('') + '</div>' +
      '</details>';
  }
  function dateLabelForDetail(w, date) {
    if (date === locTodayKey(w)) return '今天';
    return dayLabelFor(w, date) + ' ' + dateShort(date);
  }

  function daySummaryHtml(w, date, dayFc, hourly) {
    var t = todayKey();
    var label = dayLabelFor(w, date);
    var min = dayFc && dayFc.min != null ? dayFc.min : null;
    var max = dayFc && dayFc.max != null ? dayFc.max : null;
    var precip = dayFc && dayFc.precip != null ? dayFc.precip : null;
    var windMax = dayFc && dayFc.windMax != null ? dayFc.windMax : null;
    var text = dayFc && dayFc.text ? dayFc.text : '';
    var derived = false;
    if ((!dayFc || (min == null && max == null)) && hourly && hourly.length) {
      var temps = hourly.filter(function (x) { return x.temp != null; }).map(function (x) { return x.temp; });
      var ps = hourly.filter(function (x) { return x.precipProb != null; }).map(function (x) { return x.precipProb; });
      var ws = hourly.filter(function (x) { return x.windSpeed != null; }).map(function (x) { return x.windSpeed; });
      if (temps.length) { min = Math.min.apply(null, temps); max = Math.max.apply(null, temps); derived = true; }
      if (ps.length) { precip = Math.max.apply(null, ps); derived = true; }
      if (ws.length) { windMax = Math.max.apply(null, ws); derived = true; }
    }
    if (min == null && max == null && precip == null && !text) {
      return '<div class="wr-weather-day-card"><div class="wr-weather-day-head"><strong>' + esc(label) + '</strong> <span>' + esc(date) + '</span></div><div class="wr-weather-day-line">当日暂无预报摘要。</div></div>';
    }
    var line = [];
    if (text) line.push(esc(text));
    if (min != null || max != null) line.push(esc(fmtNum(min, '°')) + ' ~ ' + esc(fmtNum(max, '°')));
    if (precip != null) line.push('降水概率 ' + esc(precip) + '%');
    if (windMax != null) line.push('最大风速 ' + esc(windMax) + ' km/h');
    var sr = dayFc && dayFc.sunrise ? fmtTimeOfIso(dayFc.sunrise) : '';
    var ss = dayFc && dayFc.sunset ? fmtTimeOfIso(dayFc.sunset) : '';
    var sunLine = (sr || ss) ? ('日出 ' + esc(sr || '暂无数据') + ' · 日落 ' + esc(ss || '暂无数据')) : '当日暂无日出日落数据';
    return '<div class="wr-weather-day-card">' +
      '<div class="wr-weather-day-head"><strong>' + esc(label) + '</strong> <span class="wr-weather-day-date">' + esc(date) + '</span></div>' +
      '<div class="wr-weather-day-line" data-weather-day-summary>' + (derived ? '<span class="wr-weather-derived">由逐小时数据汇总</span> ' : '') + line.join(' · ') + '</div>' +
      '<div class="wr-weather-day-line wr-weather-sun" data-weather-sun>' + sunLine + '</div>' +
      '</div>';
  }

  function suggestionsFor(w, date, hourly, dayFc) {
    var source = sourceOf(w) + (hourly && hourly.length ? ' · 逐小时预报' : ' · 当日预报');
    var label = dayLabelFor(w, date);
    var h = hourly || [];
    var precipVals = h.filter(function (x) { return x.precipProb != null; }).map(function (x) { return x.precipProb; });
    var probMax = precipVals.length ? Math.max.apply(null, precipVals) : (dayFc && dayFc.precip != null ? dayFc.precip : null);
    var amounts = h.filter(function (x) { return x.precipAmount != null; }).map(function (x) { return Number(x.precipAmount); });
    var precipSum = amounts.length ? amounts.reduce(function (a, b) { return a + b; }, 0) : (dayFc && dayFc.precipSum != null ? Number(dayFc.precipSum) : null);
    var temps = h.filter(function (x) { return x.temp != null; }).map(function (x) { return x.temp; });
    var minT = temps.length ? Math.min.apply(null, temps) : (dayFc && dayFc.min != null ? dayFc.min : null);
    var maxT = temps.length ? Math.max.apply(null, temps) : (dayFc && dayFc.max != null ? dayFc.max : null);
    var windVals = h.filter(function (x) { return x.windSpeed != null; }).map(function (x) { return x.windSpeed; });
    var windMax = windVals.length ? Math.max.apply(null, windVals) : (dayFc && dayFc.windMax != null ? dayFc.windMax : null);
    var visVals = h.filter(function (x) { return x.visibility != null; }).map(function (x) { return x.visibility; });
    var visMin = visVals.length ? Math.min.apply(null, visVals) : null;
    var list = [];
    var hasAny = probMax != null || precipSum != null || minT != null || maxT != null || (hourly && hourly.length);
    if (!hasAny) return [];

    // 1. 带伞
    if (probMax == null && precipSum == null) {
      list.push({ key: 'umbrella', label: '带伞判断', status: '数据不足', text: '暂无降水概率或降水量数据，无法判断是否需要带伞。', source: source, draft: null });
    } else if ((probMax != null && probMax >= 40) || (precipSum != null && precipSum >= 0.5)) {
      var pText = probMax != null ? ('最高降水概率 ' + probMax + '%') : ('预计降水量 ' + precipSum.toFixed(1) + ' mm');
      list.push({
        key: 'umbrella', label: '带伞建议', status: '建议带伞',
        text: label + pText + (precipSum != null && probMax != null ? ('，累计降水量约 ' + precipSum.toFixed(1) + ' mm') : '') + '，出门建议携带雨具。',
        source: source, draft: { target: 'reminder', title: label + '出门带伞提醒', time: '07:30' }
      });
    } else {
      list.push({
        key: 'umbrella', label: '带伞建议', status: '暂不需带伞',
        text: label + (probMax != null ? ('降水概率最高 ' + probMax + '%') : '降水量较低') + '，一般无需带伞。',
        source: source, draft: { target: 'reminder', title: label + '出门带伞提醒', time: '07:30', optional: true }
      });
    }

    // 2. 户外运动时间窗口（仅在有逐小时数据时按真实小时计算）
    var windowPick = null;
    if (h.length >= 2) {
      var evalHours = [];
      for (var i = 0; i < h.length - 1; i++) {
        var a = h[i], b = h[i + 1];
        var ha = hourNum(a.time), hb = hourNum(b.time);
        if (ha == null || hb == null || ha < 6 || hb > 21) continue;
        if (a.precipProb == null || b.precipProb == null || a.temp == null || b.temp == null) continue;
        if (a.windSpeed == null && b.windSpeed == null) continue;
        var p = Math.max(a.precipProb, b.precipProb);
        var avgT = (Number(a.temp) + Number(b.temp)) / 2;
        var wmax = Math.max(a.windSpeed || 0, b.windSpeed || 0);
        var score = p + Math.abs(avgT - 20) * 2 + Math.max(0, wmax - 25);
        var slot = { start: a.time, end: b.time, precip: p, temp: Math.round(avgT), wind: wmax, score: score, okTemp: avgT >= 8 && avgT <= 32, okWind: wmax <= 35 };
        if (!windowPick || slot.score < windowPick.score) windowPick = slot;
      }
      if (windowPick) {
        var suitable = windowPick.precip <= 40 && windowPick.okTemp && windowPick.okWind;
        var winText = '逐小时条件相对较好的时段：' + windowPick.start + '–' + windowPick.end + '（降水概率 ' + windowPick.precip + '%，平均气温 ' + windowPick.temp + '°C，最大风速 ' + Math.round(windowPick.wind) + ' km/h）。';
        if (suitable) {
          winText += '适合安排户外运动或跑步；请结合自身状态调整。';
          list.push({
            key: 'outdoor', label: '户外运动时间窗口', status: '可安排',
            text: label + winText, source: source,
            draft: { target: 'schedule', title: '户外运动（' + label + '）', date: date, start: windowPick.start, end: windowPick.end, reminder: '1' }
          });
        } else {
          winText += '降水/气温/风力条件一般，建议改为室内运动或缩短时长。';
          list.push({ key: 'outdoor', label: '户外运动时间窗口', status: '条件一般', text: label + winText, source: source, draft: null });
        }
      } else {
        list.push({ key: 'outdoor', label: '户外运动时间窗口', status: '数据不足', text: '所选日期缺少完整的逐小时降水/气温/风速数据，无法计算运动时间窗口。', source: source, draft: null });
      }
    } else {
      list.push({ key: 'outdoor', label: '户外运动时间窗口', status: '数据不足', text: '所选日期缺少逐小时数据，无法计算具体运动时间窗口。', source: source, draft: null });
    }

    // 3. 穿衣
    if (minT == null && maxT == null) {
      list.push({ key: 'clothing', label: '穿衣建议', status: '数据不足', text: '暂无气温数据，无法给出穿衣建议。', source: source, draft: null });
    } else {
      var clothText;
      if (maxT != null && maxT <= 12) clothText = '气温偏低（最高 ' + maxT + '°C / 最低 ' + fmtNum(minT, '°C') + '），外出注意保暖，建议外套加内搭。';
      else if (minT != null && minT <= 10) clothText = '早晚偏凉（最低 ' + minT + '°C / 最高 ' + fmtNum(maxT, '°C') + '），建议携带薄外套，注意温差。';
      else if (minT != null && minT <= 17) clothText = '气温温和偏凉（' + fmtNum(minT, '°') + '~' + fmtNum(maxT, '°') + '），建议薄外套或长袖。';
      else if (maxT != null && maxT >= 32) clothText = '气温偏高（最高 ' + maxT + '°C），建议轻薄透气衣物并注意补水。';
      else clothText = '气温舒适（' + fmtNum(minT, '°') + '~' + fmtNum(maxT, '°') + '），轻薄舒适衣物即可。';
      list.push({
        key: 'clothing', label: '穿衣建议', status: '参考', text: label + clothText, source: source,
        draft: { target: 'todo', title: label + '穿衣准备（' + fmtNum(minT, '°') + '~' + fmtNum(maxT, '°') + '）', dueDate: date, dueTime: '07:30', category: 'life', priority: 2 }
      });
    }

    // 4. 通勤风险
    var risks = [];
    if (probMax != null && probMax >= 40) risks.push('降水概率 ' + probMax + '%');
    if (windMax != null && windMax >= 30) risks.push('最大风速 ' + windMax + ' km/h');
    if (maxT != null && maxT >= 35) risks.push('高温 ' + maxT + '°C');
    if (minT != null && minT <= 3) risks.push('低温 ' + minT + '°C');
    if (visMin != null && visMin < 2000) risks.push('能见度较低（' + fmtVisibility(visMin) + '）');
    if (risks.length) {
      list.push({
        key: 'commute', label: '通勤风险', status: '需留意', text: label + '通勤需留意：' + risks.join('、') + '，建议预留通勤时间并注意出行安全。', source: source,
        draft: { target: 'reminder', title: label + '通勤天气提醒', time: '07:30' }
      });
    } else if (probMax == null && windMax == null && minT == null && maxT == null) {
      list.push({ key: 'commute', label: '通勤风险', status: '数据不足', text: '暂无降水、风力或气温数据，无法评估通勤风险。', source: source, draft: null });
    } else {
      list.push({ key: 'commute', label: '通勤风险', status: '风险较低', text: label + '未发现明显降水、大风或极端气温信号，通勤风险相对较低。', source: source, draft: null });
    }

    // 5. 晾晒 / 洗车
    if (probMax == null && precipSum == null) {
      list.push({ key: 'dry', label: '晾晒 / 洗车', status: '数据不足', text: '暂无降水数据，无法判断是否适合晾晒或洗车。', source: source, draft: null });
    } else if ((probMax != null && probMax >= 40) || (precipSum != null && precipSum >= 0.5)) {
      list.push({ key: 'dry', label: '晾晒 / 洗车', status: '不建议', text: label + '降水概率或降水量偏高' + (probMax != null ? '（最高 ' + probMax + '%）' : '') + '，不建议露天晾晒或洗车。', source: source, draft: null });
    } else if (windMax != null && windMax >= 30) {
      list.push({ key: 'dry', label: '晾晒 / 洗车', status: '风力偏大', text: label + '降水概率较低，但最大风速约 ' + windMax + ' km/h，晾晒请注意固定衣物。', source: source, draft: { target: 'todo', title: '留意晾晒/洗车时的风力（' + label + '）', dueDate: date, dueTime: '09:00', category: 'life', priority: 3 } });
    } else {
      list.push({
        key: 'dry', label: '晾晒 / 洗车', status: '适合', text: label + '降水概率较低' + (probMax != null ? '（最高 ' + probMax + '%）' : '') + '，适合晾晒或洗车。', source: source,
        draft: { target: 'todo', title: label + '安排晾晒或洗车', dueDate: date, dueTime: '09:00', category: 'life', priority: 3 }
      });
    }
    return list;
  }

  function suggestionsHtml(w, date, hourly, dayFc, skipKey) {
    var list = suggestionsFor(w, date, hourly, dayFc);
    if (skipKey) list = list.filter(function (s) { return s.key !== skipKey; });
    if (!list.length) {
      return '<div class="wr-weather-empty" role="status"><strong>暂无可核验的天气数据，未生成建议</strong><p>不会编造天气建议。可先定位同步实时天气，或切换到有预报的日期。</p></div>';
    }
    return '<div class="wr-weather-suggestions">' + list.map(function (s) {
      return '<article class="wr-weather-suggestion" data-weather-suggestion="' + esc(s.key) + '">' +
        '<div class="wr-weather-sug-head"><strong>' + esc(s.label) + '</strong><span class="mc-tag">' + esc(s.status) + '</span></div>' +
        '<p>' + esc(s.text) + '</p>' +
        '<div class="wr-weather-sug-foot"><span class="wr-weather-sug-source">来源：' + esc(s.source) + ' · 规则仅依据上述天气字段</span>' +
        (s.draft ? '<button type="button" class="mini-chip-btn primary" data-weather-draft="' + esc(s.key) + '">生成' + (s.draft.target === 'schedule' ? '日程' : (s.draft.target === 'todo' ? '待办' : '提醒')) + '草稿</button>' : '') +
        '</div></article>';
    }).join('') + '</div>';
  }

  function overviewHtml(w, dayFcToday) {
    var today = todayKey();
    var src = sourceOf(w);
    var remote = isRemoteSource(w);
    var offline = (typeof navigator !== 'undefined' && navigator.onLine === false);
    var updated = fmtUpdated(w.updatedAt || w.fetchedAt);
    var range = w.forecastRange || '';
    if (!range) {
      var fc = Array.isArray(w.forecast) ? w.forecast.filter(function (f) { return f && f.date; }) : [];
      if (fc.length) range = fc[0].date + ' 至 ' + fc[fc.length - 1].date;
    }
    var cached = (offline && remote) || !!w.lastSyncError;
    var minT = w.tempMin != null ? w.tempMin : (dayFcToday ? dayFcToday.min : null);
    var maxT = w.tempMax != null ? w.tempMax : (dayFcToday ? dayFcToday.max : null);
    var precip = w.precip != null ? w.precip : (dayFcToday ? dayFcToday.precip : null);
    var banner = '';
    if (offline && remote) {
      banner += '<div class="wr-weather-banner cached" role="status">当前离线：显示最近一次缓存的天气数据（更新时间：' + esc(updated) + '），不代表实时天气。</div>';
    }
    if (w.lastSyncError) {
      banner += '<div class="wr-weather-banner error" role="alert">最近一次同步失败：' + esc(w.lastSyncError) + '。已保留上次成功的天气数据（更新时间：' + esc(updated) + '），可稍后重试。</div>';
    }
    var aqiText = w.aqi != null ? (' · AQI ' + esc(w.aqi) + (w.aqiCategory ? ' ' + esc(w.aqiCategory) : '')) : '';
    return '<section class="wr-insight-panel wr-weather-overview" aria-label="当前天气概览">' +
      '<div class="wr-weather-now">' +
        '<div class="wr-weather-now-main"><div class="wr-weather-now-temp">' + (w.temperature != null ? esc(Math.round(Number(w.temperature))) + '°' : '—') + '</div>' +
        '<div class="wr-weather-now-cond">' + esc(w.condition || '暂无天气状况') + '</div></div>' +
        '<div class="wr-weather-now-side">' +
          '<div class="wr-weather-now-line" data-weather-feels>体感 ' + esc(w.apparentTemp != null ? w.apparentTemp + '°C' : '暂无数据') + ' · 今日高低温 ' + esc(fmtNum(minT, '°')) + '~' + esc(fmtNum(maxT, '°')) + '</div>' +
          '<div class="wr-weather-now-line">降水概率 ' + esc(precip != null ? precip + '%' : '暂无数据') + ' · 风 ' + esc(w.windDay != null ? w.windDay + ' km/h' + (w.windDir != null ? ' ' + dirName(w.windDir) : '') : '暂无数据') + '</div>' +
          '<div class="wr-weather-now-line">' + (w.humidity != null ? '湿度 ' + esc(w.humidity) + '%' : '湿度 暂无数据') + (w.visibility != null ? ' · 能见度 ' + esc(fmtVisibility(w.visibility)) : '') + aqiText + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="wr-weather-next"><strong>下一次明显天气变化</strong><span data-weather-next-change>' + esc(nextChangeText(w)) + '</span></div>' +
      '<div class="wr-weather-meta">' +
        '<span class="mc-tag" data-weather-source>来源：' + esc(src) + '</span>' +
        '<span class="mc-tag" data-weather-updated>更新时间：' + esc(updated) + '</span>' +
        '<span class="mc-tag" data-weather-range>预报有效范围：' + esc(range || '未知') + '</span>' +
        (cached ? '<span class="mc-tag mc-tag-source">缓存数据（非实时）</span>' : '') +
      '</div>' + banner +
    '</section>';
  }

  function datesHtml(w, dates, selected) {
    return '<div class="wr-weather-dates" role="tablist" aria-label="选择预报日期">' + dates.map(function (d) {
      var active = d === selected;
      return '<button type="button" role="tab" class="wr-weather-date' + (active ? ' active' : '') + '" data-weather-date="' + esc(d) + '" aria-selected="' + (active ? 'true' : 'false') + '">' +
        '<span class="wr-wd-day">' + esc(dayLabelFor(w, d)) + '</span><span class="wr-wd-date">' + esc(dateShort(d)) + '</span></button>';
    }).join('') + '</div>';
  }
  function hoursHtml(w, date, hourly) {
    return '<div class="wr-weather-hours" role="list" aria-label="逐小时天气，可左右滑动">' + hourly.map(function (h, i) {
      var active = i === wbHour;
      var now = isNowHour(h, date, w);
      var cond = h.condition || iconLabel(h.icon) || '暂无';
      var lab = [h.time, h.temp != null ? h.temp + '°C' : '温度暂无', cond, '降水概率 ' + (h.precipProb != null ? h.precipProb + '%' : '暂无'), '体感 ' + (h.feels != null ? h.feels + '°C' : '暂无'), '风速 ' + (h.windSpeed != null ? h.windSpeed + ' km/h' : '暂无')].join('，');
      return '<button type="button" role="listitem" class="wr-weather-hour' + (active ? ' active' : '') + (now ? ' current' : '') + '" data-weather-hour="' + i + '" aria-pressed="' + (active ? 'true' : 'false') + '" aria-label="' + esc(lab) + '">' +
        '<span class="wr-wh-time">' + esc(h.time) + (now ? '<em>现在</em>' : '') + '</span>' +
        '<span class="wr-wh-icon" aria-hidden="true">' + esc(iconGlyph(h)) + '</span>' +
        '<span class="wr-wh-cond">' + esc(cond) + '</span>' +
        '<span class="wr-wh-temp">' + esc(h.temp != null ? h.temp + '°' : '—') + '</span>' +
        '<span class="wr-wh-meta">降水 ' + esc(h.precipProb != null ? h.precipProb + '%' : '—') + '</span>' +
      '</button>';
    }).join('') + '</div>';
  }

  function innerHtml(w, state) {
    w = w || {};
    var locToday = locTodayKey(w);
    var dates = dateList(w);
    if (!wbDate || dates.indexOf(wbDate) < 0) wbDate = (dates.indexOf(locToday) >= 0 ? locToday : dates[0]);
    var hourly = getHourly(w, wbDate);
    var dayFc = getDayFc(w, wbDate);
    var dayFcToday = getDayFc(w, locToday);
    if (hourly && hourly.length) {
      if (wbHour == null || wbHour < 0 || wbHour >= hourly.length) wbHour = defaultHourIndex(w, wbDate);
    } else {
      wbHour = null;
    }
    if (['temp', 'precip', 'wind'].indexOf(activeChart) < 0) activeChart = 'temp';
    var hasHourly = !!(hourly && hourly.length);
    var descs = { temp: tempDesc(hourly || []), precip: precipDesc(hourly || []), wind: windDesc(hourly || []) };
    var chartTabsHtml = '<div class="wr-weather-chart-tabs" role="tablist" aria-label="切换天气图表">' +
      [['temp', '气温曲线'], ['precip', '降水概率'], ['wind', '风速']].map(function (o) {
        var on = activeChart === o[0];
        return '<button type="button" role="tab" class="wr-weather-chart-tab' + (on ? ' active' : '') + '" data-weather-chart-tab="' + o[0] + '" aria-selected="' + (on ? 'true' : 'false') + '">' + o[1] + '</button>';
      }).join('') + '</div>';
    var chartPanelsHtml = '<div class="wr-weather-chart-panels">' + ['temp', 'precip', 'wind'].map(function (key) {
      return '<div class="wr-weather-chart-panel" data-weather-chart-panel="' + key + '"' + (activeChart === key ? '' : ' hidden') + '>' +
        '<div class="wr-weather-chart-card"><div data-weather-chart="' + key + '"></div>' +
        '<p class="wr-weather-chart-desc" data-weather-chart-desc="' + key + '">' + esc(descs[key]) + '</p></div></div>';
    }).join('') + '</div>';
    var hourBlock = hasHourly
      ? '<section class="wr-weather-section" aria-label="逐小时天气"><div class="wr-weather-section-head"><h4>逐小时天气 · ' + esc(dayLabelFor(w, wbDate)) + ' ' + esc(dateShort(wbDate)) + '</h4><span class="wr-weather-hint">左右滑动小时；点击小时或图表数据点查看数值</span></div>' +
          hoursHtml(w, wbDate, hourly) +
          '<div class="wr-weather-hour-detail" id="wr-weather-hour-detail" data-weather-hour-detail aria-live="polite">' + hourDetailHtml(hourly[wbHour], w, wbDate) + '</div>' +
          '<div class="wr-weather-chart-block">' + chartTabsHtml + chartPanelsHtml + '</div>' +
        '</section>'
      : '<div class="wr-weather-empty" role="status"><strong>该日期暂无逐小时数据</strong><p>仍可查看上方当日预报摘要；可切换到今天，或同步实时天气后获取未来逐小时预报。不会用模拟数据填充真实天气区域。</p></div>';
    var allSug = [];
    try { allSug = suggestionsFor(w, wbDate, hourly, dayFc); } catch (_) { allSug = []; }
    var outdoorPick = allSug.filter(function (x) { return x.key === 'outdoor' && x.draft; })[0] || null;
    var quickAction = outdoorPick
      ? '<div class="wr-weather-next-action" data-weather-next-action><button type="button" class="glass-btn accent" data-weather-draft="outdoor">调整户外安排</button><span class="wr-weather-hint">依据所选日期逐小时时段 · 先草稿后确认</span></div>'
      : '';
    var otherCount = allSug.length - (outdoorPick ? 1 : 0);
    var sugBody = '';
    if (!allSug.length) sugBody = suggestionsHtml(w, wbDate, hourly, dayFc);
    else if (otherCount > 0) {
      sugBody = '<details class="wr-weather-more-suggestions"><summary>更多天气建议与行动草稿（' + otherCount + '）</summary>' +
        '<div class="wr-weather-more-suggestions-body">' + suggestionsHtml(w, wbDate, hourly, dayFc, 'outdoor') + '</div></details>';
    }
    return '<div id="wr-weather-workbench" class="wr-weather-workbench" data-weather-workbench-date="' + esc(wbDate) + '">' +
      overviewHtml(w, dayFcToday) +
      '<section class="wr-weather-section wr-weather-date-section" aria-label="日期选择">' +
        '<div class="wr-weather-section-head"><h4>选择日期</h4><span class="wr-weather-hint">今天 / 明天 / 后天及未来可用日期</span></div>' +
        datesHtml(w, dates, wbDate) +
        daySummaryHtml(w, wbDate, dayFc, hourly) +
        quickAction +
      '</section>' +
      '<div class="wr-weather-toolbar wr-weather-toolbar-inline"><button type="button" class="mini-chip-btn" data-action="sync-real-weather">📍 定位同步真实天气</button><span class="wr-weather-hint">数据来源与更新时间见上方标注；手动修改仅更新当前实况</span></div>' +
      hourBlock +
      (sugBody ? '<section class="wr-weather-section" aria-label="天气建议"><div class="wr-weather-section-head"><h4>天气建议</h4><span class="wr-weather-hint">基于所选日期真实字段，仅供参考</span></div>' + sugBody + '</section>' : '') +
      '<details class="detail-section wr-weather-manual"><summary>手动更新所在城市或实况</summary>' +
        '<p class="wr-weather-note">手动保存后会标记为“手动更新（非实时）”，不会伪造逐小时数据；使用“定位同步真实天气”可恢复实时接口数据。</p>' +
        '<form id="weather-edit-form"><div class="form-grid">' +
          '<div><label class="field-label">城市</label><input class="glass-input" name="city" value="' + esc(w.city || '') + '" /></div>' +
          '<div><label class="field-label">天气状况</label><input class="glass-input" name="condition" value="' + esc(w.condition || '') + '" /></div>' +
          '<div><label class="field-label">当前气温 (°C)</label><input class="glass-input" type="number" name="temp" value="' + esc(w.temperature != null ? w.temperature : '') + '" /></div>' +
          '<div><label class="field-label">降水概率 (%)</label><input class="glass-input" type="number" name="precip" value="' + esc(w.precip != null ? w.precip : '') + '" /></div>' +
        '</div><button type="submit" class="glass-btn accent" style="margin-top:10px;">保存实况并重算穿搭</button></form>' +
      '</details>' +
    '</div>';
  }

  function scrollToActiveHour(root) {
    var strip = $('.wr-weather-hours', root || document);
    if (!strip) return;
    var active = $('.wr-weather-hour.active', strip) || $('.wr-weather-hour.current', strip);
    if (!active) return;
    try {
      var target = active.offsetLeft - Math.max(0, (strip.clientWidth - active.offsetWidth) / 2);
      strip.scrollLeft = Math.max(0, target);
    } catch (_) {}
  }

  function chartConfigs(hourly, root, w) {
    var labels = hourly.map(function (x) { return x.time; });
    function onPoint(i) { selectHour(i, root || document, w, true); }
    return {
      temp: {
        type: 'line', title: '气温变化（°C）', seriesLabel: '气温', labels: labels,
        values: hourly.map(function (x) { return x.temp; }), unit: '°C', color: '#e0653a',
        emptyText: '该日期暂无气温数据，无法绘制温度曲线。',
        summary: '气温折线图：' + labels.map(function (l, i) { return l + ' ' + fmtNum(hourly[i].temp, '°C'); }).join('；'), onPointClick: onPoint
      },
      precip: {
        type: 'bar', title: '降水概率（%）', seriesLabel: '降水概率', labels: labels,
        values: hourly.map(function (x) { return x.precipProb; }), unit: '%', color: '#2563eb',
        emptyText: '该日期暂无降水概率数据，无法绘制降水图。',
        summary: '降水概率柱状图：' + labels.map(function (l, i) { return l + ' ' + fmtNum(hourly[i].precipProb, '%'); }).join('；'), onPointClick: onPoint
      },
      wind: {
        type: 'bar', title: '风速变化（km/h）', seriesLabel: '风速', labels: labels,
        values: hourly.map(function (x) { return x.windSpeed; }), unit: ' km/h', color: '#2f9e72',
        emptyText: '该日期暂无风速数据，无法绘制风力变化。',
        summary: '风速柱状图：' + labels.map(function (l, i) { return l + ' ' + fmtNum(hourly[i].windSpeed, ' km/h'); }).join('；'), onPointClick: onPoint
      }
    };
  }
  function paintCharts(root, w) {
    var insights = window.__wrInsights;
    if (!insights || !insights.renderChart) return;
    var scope = root || document;
    var hourly = getHourly(w, wbDate);
    if (!hourly || !hourly.length) return;
    var active = ['temp', 'precip', 'wind'].indexOf(activeChart) >= 0 ? activeChart : 'temp';
    $$('[data-weather-chart-panel]', scope).forEach(function (p) {
      var k = p.getAttribute('data-weather-chart-panel');
      var on = k === active;
      p.hidden = !on;
      if (!on) { var inner = $('[data-weather-chart]', p); if (inner) inner.innerHTML = ''; }
    });
    $$('[data-weather-chart-tab]', scope).forEach(function (btn) {
      var on = btn.getAttribute('data-weather-chart-tab') === active;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    var el = $('[data-weather-chart="' + active + '"]', scope);
    if (!el) return;
    var cfg = chartConfigs(hourly, root, w)[active];
    insights.renderChart(el, cfg);
  }

  function findRoot(node) {
    var root = node && node.nodeType === 1 ? node : document.getElementById('modal-body');
    if (!root) return null;
    return root.id === 'wr-weather-workbench' ? root : ($('#wr-weather-workbench', root) || root);
  }

  function hydrate(node, state) {
    var w = (state && state.weather) || ctxW || {};
    ctxW = w;
    var root = findRoot(node);
    if (!root) return;
    paintCharts(root, w);
    scrollToActiveHour(root);
  }

  function rerender(node, state, w) {
    var root = findRoot(node);
    if (!root) return;
    var modalBody = document.getElementById('modal-body');
    var scrollTop = modalBody ? modalBody.scrollTop : 0;
    var html = innerHtml(w, state);
    var holder = document.createElement('div');
    holder.innerHTML = html;
    var newRoot = holder.firstElementChild;
    if (!newRoot) return;
    if (root.id === 'wr-weather-workbench' && root.parentNode) {
      root.parentNode.replaceChild(newRoot, root);
      root = newRoot;
    } else {
      root.innerHTML = html;
    }
    if (modalBody) { try { modalBody.scrollTop = scrollTop; } catch (_) {} }
    paintCharts(root, w);
    scrollToActiveHour(root);
    try {
      var activeTab = $('.wr-weather-date.active', root);
      if (activeTab) activeTab.focus({ preventScroll: true });
    } catch (_) {}
  }

  function selectHour(i, node, w, fromChart) {
    var root = findRoot(node);
    var hourly = getHourly(w, wbDate);
    if (!root || !hourly || !hourly[i]) return;
    wbHour = i;
    $$('.wr-weather-hour', root).forEach(function (btn) {
      var active = Number(btn.getAttribute('data-weather-hour')) === i;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    var detail = $('#wr-weather-hour-detail', root);
    if (detail) detail.innerHTML = hourDetailHtml(hourly[i], w, wbDate);
    var strip = $('.wr-weather-hours', root);
    var btn = $('.wr-weather-hour[data-weather-hour="' + i + '"]', root);
    if (strip && btn) {
      try { strip.scrollLeft = Math.max(0, btn.offsetLeft - Math.max(0, (strip.clientWidth - btn.offsetWidth) / 2)); } catch (_) {}
    }
    if (!fromChart) {
      try { if (btn) btn.focus({ preventScroll: true }); } catch (_) {}
    }
  }

  function openWeatherDraft(key) {
    var root = findRoot(document.getElementById('modal-body'));
    var w = ctxW || {};
    var hourly = getHourly(w, wbDate);
    var dayFc = getDayFc(w, wbDate);
    var list = suggestionsFor(w, wbDate, hourly, dayFc);
    var pick = null;
    for (var i = 0; i < list.length; i++) if (list[i].key === key) pick = list[i];
    if (!pick || !pick.draft) {
      if (typeof window.__wrToast === 'function') window.__wrToast('该建议暂无足够数据生成草稿');
      return;
    }
    var insights = window.__wrInsights;
    if (!insights || !insights.openDraft) return;
    var d = pick.draft;
    var label = dayLabelFor(w, wbDate);
    var sourceTag = '天气建议 · ' + sourceOf(w);
    var why = '依据：' + pick.text + ' 数据来源：' + pick.source + '。这是基于天气字段的规则建议，仅供参考，不构成健康或医疗结论。';
    var note = '确认前不会写入任何模块；写入后可在结果中撤销。';
    if (d.target === 'schedule') {
      insights.openDraft({
        title: '生成户外运动日程草稿', source: sourceTag, why: why, note: note,
        target: 'schedule', targetLabel: '日程',
        fields: [
          { name: 'title', label: '日程标题', value: d.title },
          { name: 'date', label: '日期', type: 'date', value: d.date },
          { name: 'start', label: '开始时间', type: 'time', value: d.start },
          { name: 'end', label: '结束时间', type: 'time', value: d.end },
          { name: 'reminder', label: '提前提醒', type: 'select', value: d.reminder || '1', options: [{ value: '1', label: '开启提醒' }, { value: '0', label: '不提醒' }] }
        ]
      });
    } else if (d.target === 'todo') {
      insights.openDraft({
        title: d.title.indexOf('穿衣') >= 0 ? '生成穿衣待办草稿' : '生成待办草稿', source: sourceTag, why: why, note: note,
        target: 'todo', targetLabel: '待办',
        fields: [
          { name: 'title', label: '待办标题', value: d.title },
          { name: 'dueDate', label: '日期', type: 'date', value: d.dueDate },
          { name: 'dueTime', label: '时间', type: 'time', value: d.dueTime },
          { name: 'category', label: '分类', type: 'select', value: d.category || 'life', options: [{ value: 'life', label: '生活' }, { value: 'work', label: '工作' }] },
          { name: 'priority', label: '优先级', type: 'select', value: String(d.priority || 2), options: [{ value: '1', label: '高' }, { value: '2', label: '中' }, { value: '3', label: '低' }] }
        ]
      });
    } else {
      insights.openDraft({
        title: '生成提醒草稿', source: sourceTag, why: why, note: note,
        target: 'reminder', targetLabel: '提醒',
        fields: [
          { name: 'title', label: '提醒标题', value: d.title },
          { name: 'time', label: '提醒时间', type: 'time', value: d.time || '07:30' },
          { name: 'repeat', label: '重复', type: 'select', value: 'daily', options: [{ value: 'daily', label: '每天' }, { value: 'weekdays', label: '工作日' }, { value: 'weekends', label: '周末' }] }
        ]
      });
    }
  }

  function switchDate(date, stateArg) {
    var modalBody = document.getElementById('modal-body');
    var root = findRoot(modalBody);
    var state = stateArg || lastState;
    var w = (state && state.weather) || ctxW || {};
    if (dateList(w).indexOf(date) < 0) date = dateList(w)[0];
    wbDate = date;
    var hourly = getHourly(w, wbDate);
    wbHour = hourly && hourly.length ? defaultHourIndex(w, wbDate) : null;
    rerender(root || modalBody, state, w);
  }

  var lastState = null;
  function mount(node, state) {
    lastState = state || lastState;
    var w = (state && state.weather) || {};
    ctxW = w;
    var dates = dateList(w);
    var locToday = locTodayKey(w);
    var desired = pendingDate ? resolveDateArg(pendingDate, w) : locToday;
    pendingDate = '';
    activeChart = 'temp';
    if (dates.indexOf(desired) < 0) desired = dates.indexOf(locToday) >= 0 ? locToday : dates[0];
    wbDate = desired;
    var hourly = getHourly(w, wbDate);
    wbHour = hourly && hourly.length ? defaultHourIndex(w, wbDate) : null;
    var root = findRoot(node);
    if (!root) return;
    paintCharts(root, w);
    scrollToActiveHour(root);
  }

  function resolveDateArg(arg, w) {
    if (!arg || arg === 'today') return locTodayKey(w);
    if (arg === 'tomorrow') return locOffsetDate(w, 1);
    if (arg === 'dayafter' || arg === 'dayAfter') return locOffsetDate(w, 2);
    return String(arg);
  }

  function openWeatherDate(arg) {
    pendingDate = arg || 'today';
    var card = document.querySelector('[data-open-modal="weather"]');
    if (card) {
      card.click();
      return;
    }
    var modal = document.getElementById('modal-backdrop');
    if (modal && !modal.hidden && modal.style.display !== 'none') {
      var state = lastState;
      var w = (state && state.weather) || {};
      wbDate = resolveDateArg(pendingDate, w);
      pendingDate = '';
      rerender(document.getElementById('modal-body'), state, w);
    }
  }

  window.__wrWeatherWorkbenchHtml = function (w, state) {
    ctxW = w || {};
    wbDate = pendingDate ? resolveDateArg(pendingDate, w) : locTodayKey(w);
    wbHour = null;
    activeChart = 'temp';
    return innerHtml(w || {}, state || {});
  };
  window.__wrWeatherWorkbenchMount = function (node, state) {
    try { mount(node, state); } catch (e) { try { console.error(e); } catch (_) {} }
  };
  window.__wrOpenWeatherDate = openWeatherDate;
  window.__wrWeatherOpenDraft = openWeatherDraft;

  // 捕获阶段处理天气卡片入口按钮，避免被卡片默认的打开今日逻辑抢先
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var homeBtn = t.closest('[data-weather-open-date]');
    if (homeBtn) {
      e.preventDefault();
      e.stopPropagation();
      openWeatherDate(homeBtn.getAttribute('data-weather-open-date'));
      return;
    }
    var root = t.closest('#wr-weather-workbench');
    if (!root) return;
    var chartTab = t.closest('[data-weather-chart-tab]');
    if (chartTab) {
      e.preventDefault();
      var k = chartTab.getAttribute('data-weather-chart-tab') || 'temp';
      if (['temp', 'precip', 'wind'].indexOf(k) >= 0) {
        activeChart = k;
        ctxW = lastState && lastState.weather ? lastState.weather : (ctxW || {});
        paintCharts(root, ctxW);
      }
      return;
    }
    var dateBtn = t.closest('[data-weather-date]');
    if (dateBtn) {
      e.preventDefault();
      switchDate(dateBtn.getAttribute('data-weather-date'));
      return;
    }
    var hourBtn = t.closest('[data-weather-hour]');
    if (hourBtn) {
      e.preventDefault();
      selectHour(Number(hourBtn.getAttribute('data-weather-hour')), root, ctxW || {});
      return;
    }
    var draftBtn = t.closest('[data-weather-draft]');
    if (draftBtn) {
      e.preventDefault();
      openWeatherDraft(draftBtn.getAttribute('data-weather-draft'));
      return;
    }
  }, true);
})();
