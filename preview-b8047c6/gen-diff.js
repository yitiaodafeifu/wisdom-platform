/* ==========================================================================
   task-013 · 模块生成差异化
   三个代表入口共用一套“输入 → 加载/校验/取消/确认 → 保存”交互：
   - tasks    (待办)：可勾选、可编辑标题与可选截止时间的清单 → 保存 N 项待办
   - schedule (日程)：按日期分组、起止时间/时长、时间待确认、重叠冲突 → 添加到日程
   - study    (学习计划)：可立即开始的第一步 + 有序里程碑/目标/可检查成果 → 保存学习计划
   生成优先走现有接口（登录时）；离线 / 未登录使用本地规则；失败可重试、改用本地规则或手动填写。
   草稿只在内存中编辑，用户点击保存才写入既有记录结构。
   ========================================================================== */
(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function isValidDateStr(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return false;
    var dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return dt.getFullYear() === Number(m[1]) && dt.getMonth() === Number(m[2]) - 1 && dt.getDate() === Number(m[3]);
  }
  function isValidTimeStr(s) {
    var m = /^(\d{2}):(\d{2})$/.exec(String(s || ''));
    if (!m) return false;
    return Number(m[1]) >= 0 && Number(m[1]) <= 23 && Number(m[2]) >= 0 && Number(m[2]) <= 59;
  }
  function addMinToTime(hhmm, mins) {
    var m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ''));
    if (!m) return '';
    var total = Number(m[1]) * 60 + Number(m[2]) + (Number(mins) || 0);
    total = ((total % 1440) + 1440) % 1440;
    return pad2(Math.floor(total / 60)) + ':' + pad2(total % 60);
  }
  function diffMin(start, end) {
    var a = /^(\d{2}):(\d{2})$/.exec(String(start || ''));
    var b = /^(\d{2}):(\d{2})$/.exec(String(end || ''));
    if (!a || !b) return 0;
    var s = Number(a[1]) * 60 + Number(a[2]), e = Number(b[1]) * 60 + Number(b[2]);
    if (e <= s) e += 1440;
    return e - s;
  }
  function localDateTime(dateStr, timeStr) {
    var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
    if (!dm) return null;
    var tm = /^(\d{2}):(\d{2})$/.exec(String(timeStr || ''));
    var hh = tm ? Number(tm[1]) : 23, mm = tm ? Number(tm[2]) : 59;
    if (!tm && !timeStr) { hh = 23; mm = 59; }
    return new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), hh, mm, 0, 0);
  }
  function genNow() {
    try {
      var inj = window.__wrGenNow;
      if (typeof inj === 'function') { var r = inj(); if (r) return new Date(r); }
      else if (inj) return new Date(inj);
    } catch (_) {}
    return new Date();
  }
  function weekdayLabel(dateStr) {
    var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || '');
    if (!dm) return '';
    var d = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]));
    return '周' + ['日', '一', '二', '三', '四', '五', '六'][d.getDay()].replace('周日', '日');
  }

  /* ---------- 中文数字 / 日期 / 时间 / 时长解析（本地规则） ---------- */
  var CN = { '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
  function cnNum(s) {
    s = String(s || '').trim();
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    if (s === '十') return 10;
    if (s.charAt(0) === '十') return 10 + (CN[s.charAt(1)] || 0);
    if (s.charAt(1) === '十') return (CN[s.charAt(0)] || 0) * 10 + (s.charAt(2) ? (CN[s.charAt(2)] || 0) : 0);
    if (s.length === 1) return CN[s];
    return NaN;
  }
  function parseDateExpr(text, now) {
    var t = String(text || '');
    var base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    function keyAdd(days) { var d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days); return dateKey(d); }
    var m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) {
      var k = m[1] + '-' + pad2(Number(m[2])) + '-' + pad2(Number(m[3]));
      if (isValidDateStr(k)) return { date: k, matched: m[0], basis: m[0] + '=' + k };
    }
    m = t.match(/(\d{1,2})月(\d{1,2})[日号]/);
    if (m) {
      var k2 = base.getFullYear() + '-' + pad2(Number(m[1])) + '-' + pad2(Number(m[2]));
      if (isValidDateStr(k2)) return { date: k2, matched: m[0], basis: m[0] + '=' + k2 };
    }
    m = t.match(/(大后天|后天|明天|明日|今天|今日)/);
    if (m) {
      var off = m[1] === '今天' || m[1] === '今日' ? 0 : (m[1] === '明天' || m[1] === '明日' ? 1 : 2);
      var k3 = keyAdd(off);
      return { date: k3, matched: m[0], basis: m[0] + '=' + k3 };
    }
    m = t.match(/(下+周|下+星期|本周|这周|这个星期|周|星期)([一二三四五六日天])/);
    if (m) {
      var map = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7 };
      var target = map[m[2]];
      var dow = base.getDay() === 0 ? 7 : base.getDay();
      var diff = (target - dow + 7) % 7;
      if (/^下/.test(m[1])) {
        var toNextMon = (8 - dow) % 7;
        if (toNextMon === 0) toNextMon = 7;
        diff = toNextMon + (target - 1);
      } else if (/本周|这周|这个星期/.test(m[1])) {
        // 本周：若已过则仍指向本周当天（可能已过去），保持直接差值
        diff = (target - dow + 7) % 7;
      }
      var k4 = keyAdd(diff);
      return { date: k4, matched: m[0], basis: m[0] + '=' + k4 + '（' + weekdayLabel(k4) + '）' };
    }
    return null;
  }
  function parseClockExpr(text) {
    var t = String(text || '');
    var m = t.match(/(凌晨|清晨|早上|早晨|上午|中午|午后|下午|傍晚|晚上|夜里|今晚|明晚|明早)?\s*(\d{1,2}|[一二两三四五六七八九十]{1,3})\s*(?::|：|点|时)\s*(半|[0-5]?\d\s*分?)?/);
    if (!m) return null;
    var period = m[1] || '';
    var h = cnNum(m[2]);
    if (!isFinite(h)) return null;
    var minStr = (m[3] || '').trim();
    var mi = 0;
    if (minStr === '半') mi = 30;
    else if (minStr) mi = parseInt(minStr, 10) || 0;
    if (period.indexOf('下午') >= 0 || period.indexOf('傍晚') >= 0 || period.indexOf('晚上') >= 0 || period.indexOf('夜里') >= 0 || period.indexOf('今晚') >= 0 || period.indexOf('明晚') >= 0) {
      if (h < 12) h += 12;
    } else if (period.indexOf('中午') >= 0 || period.indexOf('午后') >= 0) {
      if (h >= 1 && h <= 5) h += 12;
    } else if (period.indexOf('凌晨') >= 0) {
      if (h === 12) h = 0;
    }
    if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
    return { time: pad2(h) + ':' + pad2(mi), matched: m[0], period: period };
  }
  function parseDuration(text) {
    var t = String(text || '');
    var m = t.match(/半个?小时/);
    if (m) return { min: 30, matched: m[0] };
    m = t.match(/(\d+|[一二两三四五六七八九十]+)\s*个?半\s*(?:小时|钟头)/);
    if (m) { var n0 = cnNum(m[1]); if (isFinite(n0)) return { min: n0 * 60 + 30, matched: m[0] }; }
    m = t.match(/(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*个?\s*(?:小时|钟头)/);
    if (m) { var n1 = cnNum(m[1]); if (isFinite(n1)) return { min: Math.round(n1 * 60), matched: m[0] }; }
    m = t.match(/(\d+|[一二两三四五六七八九十]+)\s*分钟/);
    if (m) { var n2 = cnNum(m[1]); if (isFinite(n2)) return { min: n2, matched: m[0] }; }
    return null;
  }
  function stripTokens(text, tokens) {
    var s = String(text || '');
    tokens.forEach(function (tok) { if (tok) s = s.split(tok).join(' '); });
    return s;
  }
  function tidyTitle(s) {
    s = String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    s = s.replace(/^[，,。；;：:\s]+|[，,。；;：:\s]+$/g, '');
    s = s.replace(/^(?:再|然后|并且|并|还要|另外|还有|顺便|以及|而且要|同时)\s*/, '');
    s = s.replace(/^(?:安排|组织|去|参加|开个|开|有个|有|做一个|做|要|需要|得)\s*/, '');
    s = s.replace(/\s*(?:的|吧|呀|哦)$/g, '');
    s = s.replace(/\s+/g, ' ').trim();
    return s;
  }
  function uid(prefix) { return prefix + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6); }

  /* ======================= 本地规则生成 ======================= */
  function localTodos(text, now) {
    var raw = String(text || '').replace(/\r/g, '').trim();
    var segs = raw.split(/[；;。\n]+|[，,]\s*(?=(?:再|然后|并且|并|另外|还有|顺便|以及))|[，,]/).map(function (x) { return x.trim(); }).filter(Boolean);
    segs = segs.filter(function (seg) { return !/^(具体几点|具体时间|时间)[^，,]*?(没定|未定|待定)/.test(seg); });
    var items = [];
    var lastDate = '';
    var lastDateBasis = '';
    segs.slice(0, 10).forEach(function (seg) {
      var d = parseDateExpr(seg, now);
      var c = parseClockExpr(seg);
      var date = d ? d.date : lastDate;
      var basis = d ? d.basis : (lastDate ? '沿用前一项日期 ' + lastDate : '根据你的描述整理');
      if (d) { lastDate = d.date; lastDateBasis = d.basis; }
      var clean = stripTokens(seg, [d && d.matched, c && c.matched]);
      clean = clean.replace(/(凌晨|清晨|早上|早晨|上午|中午|午后|下午|傍晚|晚上|夜里|今晚|明晚|明早)/g, ' ');
      var title = tidyTitle(clean);
      if (!title) title = tidyTitle(seg) || '新待办';
      items.push({
        id: uid('g_'), include: true, title: title.slice(0, 80),
        date: date || '', time: c ? c.time : '',
        confidence: d && /周|星期/.test(d.matched) ? 'medium' : 'high',
        basis: basis, uncertainties: c && !date ? ['未说明具体日期，请补充截止日期'] : [],
      });
    });
    return { items: items, source: 'local' };
  }

  function localSchedule(text, now) {
    var raw = String(text || '').replace(/\r/g, '').trim();
    var segs = raw.split(/[；;\n]+|[，,]\s*(?=(?:然后|再|另外|还有|接着))/).map(function (x) { return x.trim(); }).filter(Boolean);
    var items = [];
    segs.slice(0, 8).forEach(function (seg) {
      var t = seg;
      var clarify = t.match(/[，,]?\s*(?:具体)?(?:时间|几点)[^，,。；;]*?(?:没定|未定|待定|不确定|还没定)[^，,。；;]*/g);
      var tokens = [];
      if (clarify) { clarify.forEach(function (x) { tokens.push(x); }); t = t.split(clarify.join('|')).join(' '); }
      var d = parseDateExpr(t, now);
      var c = parseClockExpr(t);
      var dur = parseDuration(t);
      var periodMatch = t.match(/(凌晨|清晨|早上|早晨|上午|中午|午后|下午|傍晚|晚上|夜里|今晚|明晚|明早)/);
      tokens.push(d && d.matched, c && c.matched, dur && dur.matched, periodMatch && periodMatch[0]);
      t = stripTokens(t, tokens);
      t = t.replace(/具体几点.*|时间待定.*/g, ' ');
      var title = tidyTitle(t);
      if (!title) title = tidyTitle(seg) || '新日程';
      var durationMin = dur ? dur.min : 60;
      var start = c ? c.time : '';
      var end = '';
      if (start) end = addMinToTime(start, durationMin);
      var date = d ? d.date : '';
      items.push({
        id: uid('g_'), include: true, title: title.slice(0, 80),
        date: date, start: start, end: end, durationMin: durationMin,
        timeUnknown: !start, dateUnknown: !date,
        basis: (d ? d.basis : '未说明日期') + (c ? '；' + c.matched + '=' + start : (periodMatch ? '；只说了「' + periodMatch[0] + '」，时间待确认' : '；未说明具体时间')),
        uncertainties: (!start ? ['时间待确认'] : []).concat(!date ? ['日期待确认'] : []),
        conflicts: [], conflictAck: false,
      });
      if (!date && !start) {
        items[items.length - 1].basis = '未说明日期与具体时间，请补充';
      }
    });
    return { items: items, source: 'local' };
  }

  function localStudy(text, now) {
    var raw = String(text || '').trim();
    var today = dateKey(now);
    function addDays(n) { var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n); return dateKey(d); }
    var weeks = 2;
    var wm = raw.match(/(\d+|[一二两三四五六七八])\s*(?:周|个星期|星期)/);
    if (wm) { var wn = cnNum(wm[1]); if (isFinite(wn) && wn >= 1 && wn <= 52) weeks = wn; }
    var dm = raw.match(/(\d+|[一二两三四五六七八九十]+)\s*天/);
    if (dm) { var dn = cnNum(dm[1]); if (isFinite(dn) && dn >= 1) weeks = Math.max(1, Math.round(dn / 7)); }
    var chapters = 3;
    var cm = raw.match(/(\d+|[一二两三四五六七八九十]+)\s*章/);
    if (cm) { var cn = cnNum(cm[1]); if (isFinite(cn) && cn >= 1 && cn <= 8) chapters = cn; }
    // 科目/课程名
    var work = raw.replace(/^.*?(?:复习|学习|学|备考|准备)/, '');
    work = work.replace(/(\d+|[一二两三四五六七八九十]+)\s*(?:章|节|单元|课)/g, ' ');
    work = work.replace(/[，,。；;].*$/, '').trim();
    var subject = work && work.length <= 20 ? work : '学习内容';
    if (!work || /^\s*$/.test(work)) subject = '学习内容';
    var hasMock = /(模拟题|真题|测试|模考|考试|试卷)/.test(raw);
    var mockName = '模拟题';
    if (/真题/.test(raw)) mockName = '真题';
    else if (/模考/.test(raw)) mockName = '模考';
    else if (/试卷/.test(raw)) mockName = '试卷';
    var title = weeks + ' 周复习' + subject + '（' + chapters + ' 章）';
    var firstAction = {
      title: '今天先用 10 分钟浏览《' + subject + '》' + chapters + ' 章目录，标出最不熟悉的一章',
      effort: '10 分钟', reason: '降低启动成本，先知道从哪里开始'
    };
    var milestones = [];
    for (var i = 1; i <= chapters; i++) {
      var chName = (chapters > 1 ? '第 ' + i + ' 章 ' : '') + subject;
      milestones.push({
        id: uid('ms_'), order: i,
        title: chName + ' · 梳理与练习',
        goal: '复习并掌握' + chName + '的核心知识点',
        deliverable: '完成' + chName + '要点梳理 + 10 道自测题并订正错题',
        reason: '按章节顺序推进，前一章是后一章的基础',
        effort: '约 ' + Math.max(1, Math.round((weeks * 7 / chapters) * 2) / 2) + ' 天',
        stepTitle: '复习' + chName + '并完成自测题'
      });
    }
    if (hasMock) {
      milestones.push({
        id: uid('ms_'), order: milestones.length + 1,
        title: mockName + '验收',
        goal: '用一套' + mockName + '检验' + chapters + '章复习成效',
        deliverable: '独立完成一套' + mockName + '，订正全部错题并记录薄弱点',
        reason: '以可检查的成果收尾，验证是否真正掌握',
        effort: '1 次完整模拟',
        stepTitle: '完成一套' + mockName + '并订正错题'
      });
    } else {
      milestones.push({
        id: uid('ms_'), order: milestones.length + 1,
        title: '总复习与自测',
        goal: '串联' + chapters + '章内容，查漏补缺',
        deliverable: '完成一次综合自测并整理错题清单',
        reason: '用自测验证整体掌握情况', effort: '1 次自测', stepTitle: '完成综合自测并整理错题'
      });
    }
    return {
      result: {
        title: title, targetDate: addDays(weeks * 7), weeklyFrequency: '每周 3 次，每次 30 分钟',
        summary: '共 ' + weeks + ' 周：先完成可立即开始的第一步，再按 ' + chapters + ' 章顺序推进' + (hasMock ? '，最后用' + mockName + '验收' : '') + '。',
        firstAction: firstAction, milestones: milestones
      },
      source: 'local'
    };
  }

  /* ======================= 在线结果适配（字段级校验） ======================= */
  function makeTodoItem(o) {
    var date = isValidDateStr(o.date) ? o.date : '';
    var time = isValidTimeStr(o.time) ? o.time : '';
    if (!date) time = '';
    var unc = Array.isArray(o.uncertainties) ? o.uncertainties.slice(0, 4).map(function (x) { return String(x).slice(0, 100); }) : [];
    if (!date && o.date && !isValidDateStr(o.date)) unc.push('日期格式无法确认，请手动选择');
    return { id: uid('g_'), include: true, title: String(o.title || '').trim().slice(0, 80), date: date, time: time, confidence: o.confidence === 'low' ? 'low' : (o.confidence === 'medium' ? 'medium' : 'high'), basis: String(o.basis || '').slice(0, 160), uncertainties: unc };
  }
  function adaptTodoApi(data) {
    if (!data || data.supported === false) return { emptyReason: data && data.unsupported_reason ? ('暂不支持：' + data.unsupported_reason) : '' };
    var items = [];
    (Array.isArray(data.items) ? data.items : []).forEach(function (it) {
      if (!it || !String(it.title || '').trim()) return;
      items.push(makeTodoItem({ title: it.title, date: it.date || '', time: it.time || '', confidence: it.date_confidence || 'high', basis: it.basis || '在线生成', uncertainties: it.uncertainties || [] }));
    });
    return { items: items.slice(0, 10) };
  }
  function makeScheduleItem(o) {
    var date = isValidDateStr(o.date) ? o.date : '';
    var start = isValidTimeStr(o.start) ? o.start : '';
    var end = isValidTimeStr(o.end) ? o.end : '';
    var dur = Number(o.durationMin);
    if (!isFinite(dur) || dur <= 0) dur = (start && end) ? diffMin(start, end) : 60;
    dur = Math.max(5, Math.min(720, Math.round(dur)));
    if (start && !end) end = addMinToTime(start, dur);
    if (start && end) dur = diffMin(start, end);
    return {
      id: uid('g_'), include: true, title: String(o.title || '').trim().slice(0, 80),
      date: date, start: start, end: end, durationMin: dur,
      timeUnknown: !start, dateUnknown: !date,
      basis: String(o.basis || '').slice(0, 160),
      uncertainties: Array.isArray(o.uncertainties) ? o.uncertainties.slice(0, 4).map(function (x) { return String(x).slice(0, 100); }) : [],
      conflicts: [], conflictAck: false,
    };
  }
  function adaptScheduleApi(data, now) {
    if (!data || data.supported === false) return { emptyReason: data && data.unsupported_reason ? ('暂不支持：' + data.unsupported_reason) : '' };
    var items = [];
    (Array.isArray(data.items) ? data.items : []).forEach(function (it) {
      if (!it || it.type !== 'event') return;
      if (!String(it.title || '').trim()) return;
      var dur = 60;
      if (it.start_at && it.end_at) {
        var ms = Date.parse(it.end_at) - Date.parse(it.start_at);
        if (isFinite(ms) && ms > 0) dur = Math.round(ms / 60000);
      }
      items.push(makeScheduleItem({
        title: it.title, date: it.date || '', start: it.start_time || it.time || '', end: it.end_time || '',
        durationMin: dur, basis: it.basis || '在线生成', uncertainties: it.uncertainties || []
      }));
    });
    return { items: items.slice(0, 8) };
  }
  function adaptStudyApi(data, text, now) {
    if (!data || data.needs_more_info) return { emptyReason: '信息不足，暂时无法生成完整学习计划' };
    var phases = Array.isArray(data.phases) ? data.phases : [];
    var fa = data.first_action || null;
    if (!phases.length || !fa || !String(fa.title || '').trim()) return { emptyReason: '' };
    var local = localStudy(text, now).result;
    var milestones = phases.slice(0, 8).map(function (ph, i) {
      var steps = Array.isArray(ph.steps) ? ph.steps : [];
      var firstStep = steps[0] ? String(steps[0].title || '').trim() : '';
      return {
        id: uid('ms_'), order: i + 1,
        title: String(ph.title || ('阶段 ' + (i + 1))).trim().slice(0, 80),
        goal: String(ph.reason || '').trim().slice(0, 120) || ('完成「' + String(ph.title || ('阶段 ' + (i + 1))).slice(0, 40) + '」'),
        deliverable: String(ph.milestone || firstStep || '').trim().slice(0, 120),
        reason: String(ph.reason || '').trim().slice(0, 160),
        effort: String(ph.effort || '').trim().slice(0, 60),
        stepTitle: (firstStep || ('完成「' + String(ph.title || ('阶段 ' + (i + 1))).slice(0, 40) + '」')).slice(0, 80)
      };
    });
    return {
      result: {
        title: String(text || local.title).trim().slice(0, 80),
        targetDate: local.targetDate,
        weeklyFrequency: local.weeklyFrequency,
        summary: String(data.summary || '').slice(0, 200),
        firstAction: { title: String(fa.title || '').trim().slice(0, 100), effort: String(fa.effort || '').slice(0, 40), reason: String(fa.reason || '').slice(0, 160) },
        milestones: milestones
      }
    };
  }

  /* ======================= 状态与渲染 ======================= */
  var STATES = {};
  var ENTRIES = {
    tasks: {
      key: 'tasks', label: '待办', title: '生成待办草案', primary: '生成待办',
      hint: '一句话描述要做的事，小智拆成可勾选的待办清单（可改标题与截止时间）',
      placeholder: '例如：明天准备会议材料，再把链接发给同事', maxlength: 300, endpoint: '/v1/agent/todo-draft'
    },
    schedule: {
      key: 'schedule', label: '日程', title: '生成日程草案', primary: '生成日程',
      hint: '描述要安排的事；时间不明确会标为「待确认」，并检查与已有日程/课表的重叠',
      placeholder: '例如：周四下午安排一小时项目对齐，具体几点还没定', maxlength: 300, endpoint: '/v1/agent/capture-draft'
    },
    study: {
      key: 'study', label: '学习计划', title: '生成学习计划', primary: '生成学习计划',
      hint: '描述学习目标与周期，小智拆出可立即开始的第一步、里程碑与可检查成果',
      placeholder: '例如：两周复习三章英语语法，最后做一套模拟题', maxlength: 200, endpoint: '/v1/agent/goal-plan-draft'
    }
  };
  function stateFor(k) {
    if (!STATES[k]) STATES[k] = { entryId: k, text: '', status: 'idle', source: '', error: '', notice: '', warning: '', seq: 0, controller: null, items: [], result: null, mount: null, savedSummary: '' };
    return STATES[k];
  }

  function shellHtml(k, st) {
    var cfg = ENTRIES[k];
    var loading = st.status === 'loading';
    var sourceText = st.status === 'ready' ? (st.source === 'api' ? '在线生成' : '本地规则') : '';
    var btnLabel = loading ? '生成中…' : (st.status === 'ready' ? '重新生成' : cfg.primary);
    var bodyHtml = '';
    if (loading) {
      bodyHtml = '<div class="wr-gen-loading" role="status"><span class="wr-gen-spinner" aria-hidden="true"></span>正在生成' + esc(cfg.label) + '草案…（不会写入任何记录）</div>' +
        '<div class="wr-gen-row"><button type="button" class="glass-btn wr-gen-btn" data-gen-act="cancel-run">取消</button></div>';
    } else if (st.status === 'error') {
      bodyHtml = '<div class="wr-gen-error-box" role="alert"><strong>生成失败：</strong>' + esc(st.error || '请稍后重试') + '<div class="wr-gen-hint">原文已保留，没有写入任何数据。</div></div>' +
        '<div class="wr-gen-row">' +
          '<button type="button" class="glass-btn accent wr-gen-btn" data-gen-act="retry">重试</button>' +
          '<button type="button" class="glass-btn wr-gen-btn" data-gen-act="local">改用本地规则</button>' +
          '<button type="button" class="glass-btn wr-gen-btn" data-gen-act="manual">手动填写</button>' +
          '<button type="button" class="glass-btn wr-gen-btn" data-gen-act="discard">取消</button>' +
        '</div>';
    } else if (st.status === 'empty') {
      bodyHtml = '<div class="wr-gen-empty-box" role="status"><strong>没有生成出可用的' + esc(cfg.label) + '草案。</strong><div>' + esc(st.warning || '可以调整描述后重试，或直接手动填写。原文已保留。') + '</div></div>' +
        '<div class="wr-gen-row">' +
          '<button type="button" class="glass-btn accent wr-gen-btn" data-gen-act="retry">重试</button>' +
          '<button type="button" class="glass-btn wr-gen-btn" data-gen-act="local">改用本地规则</button>' +
          '<button type="button" class="glass-btn wr-gen-btn" data-gen-act="manual">手动填写</button>' +
          '<button type="button" class="glass-btn wr-gen-btn" data-gen-act="discard">取消</button>' +
        '</div>';
    } else if (st.status === 'ready') {
      if (k === 'tasks') bodyHtml = tasksPreviewHtml(st);
      else if (k === 'schedule') bodyHtml = schedulePreviewHtml(st);
      else bodyHtml = studyPreviewHtml(st);
    }
    var readyWarn = st.status === 'ready' && st.warning ? '<div class="wr-gen-warning" role="status">' + esc(st.warning) + '</div>' : '';
    return '' +
      '<section class="wr-gen-box" aria-label="' + esc(cfg.title) + '" data-gen-box="' + k + '">' +
        '<div class="wr-gen-head">' +
          '<div class="wr-gen-title">✨ ' + esc(cfg.title) + '</div>' +
          (sourceText ? '<span class="wr-gen-source-tag" data-gen-source>' + esc(sourceText) + '</span>' : '') +
        '</div>' +
        '<div class="wr-gen-hint">' + esc(cfg.hint) + '</div>' +
        '<label class="wr-gen-input-label" for="wr-gen-input-' + k + '">一句话描述</label>' +
        '<textarea id="wr-gen-input-' + k + '" class="wr-gen-textarea" data-gen-act="input" rows="2" maxlength="' + cfg.maxlength + '" placeholder="' + esc(cfg.placeholder) + '"' + (loading ? ' disabled' : '') + '>' + esc(st.text) + '</textarea>' +
        (loading ? '' : '<div class="wr-gen-row wr-gen-run-row">' +
          (st.status === 'ready' ? '' : '<button type="button" class="glass-btn accent wr-gen-btn" data-gen-act="run"' + (String(st.text || '').trim() ? '' : ' disabled') + '>' + esc(btnLabel) + '</button>') +
          (st.status === 'ready' ? '<button type="button" class="glass-btn wr-gen-btn" data-gen-act="run">重新生成</button>' : '') +
        '</div>') +
        readyWarn +
        '<div class="wr-gen-result" data-gen-result>' + bodyHtml + '</div>' +
        '<div class="wr-gen-status" role="status" aria-live="polite">' + esc(st.notice || '') + '</div>' +
        '<div class="wr-gen-form-error" role="alert" data-gen-form-error></div>' +
      '</section>';
  }

  function tasksPreviewHtml(st) {
    var rows = st.items.map(function (it) {
      return '' +
        '<div class="wr-gen-item" data-gen-id="' + esc(it.id) + '">' +
          '<label class="wr-gen-check"><input type="checkbox" data-gen-field="include" data-gen-id="' + esc(it.id) + '"' + (it.include ? ' checked' : '') + ' aria-label="选择待办：' + esc(it.title || '未命名') + '"></label>' +
          '<div class="wr-gen-item-main">' +
            '<input class="wr-gen-title-input" type="text" data-gen-field="title" data-gen-id="' + esc(it.id) + '" maxlength="80" value="' + esc(it.title) + '" placeholder="动作标题（必填）" aria-label="动作标题">' +
            '<div class="wr-gen-item-meta">' +
              '<label>截止日期<input type="date" data-gen-field="date" data-gen-id="' + esc(it.id) + '" value="' + esc(it.date) + '" aria-label="截止日期（可选）"></label>' +
              '<label>截止时间<input type="time" data-gen-field="time" data-gen-id="' + esc(it.id) + '" value="' + esc(it.time) + '" aria-label="截止时间（可选）"></label>' +
              '<button type="button" class="wr-gen-remove" data-gen-act="remove" data-gen-id="' + esc(it.id) + '">移除</button>' +
            '</div>' +
            '<div class="wr-gen-item-note" data-gen-note="' + esc(it.id) + '"></div>' +
          '</div>' +
        '</div>';
    }).join('');
    return '' +
      '<div class="wr-gen-preview-head"><span>待办草案</span><span class="wr-gen-count" data-gen-count></span></div>' +
      '<div class="wr-gen-list">' + (rows || '<div class="wr-gen-empty-inline">没有条目，请重新生成或手动填写。</div>') + '</div>' +
      '<div class="wr-gen-tip">每行一条动作：可以勾选要保存的项、修改标题，按需填写截止时间。</div>' +
      '<div class="wr-gen-row wr-gen-actions">' +
        '<button type="button" class="glass-btn accent wr-gen-btn" data-gen-act="save"></button>' +
        '<button type="button" class="glass-btn wr-gen-btn" data-gen-act="discard">取消</button>' +
      '</div>';
  }

  function schedulePreviewHtml(st) {
    var groups = {};
    var order = [];
    st.items.forEach(function (it) {
      var g = it.date || '';
      if (!groups[g]) { groups[g] = []; order.push(g); }
      groups[g].push(it);
    });
    order.sort(function (a, b) { if (!a) return 1; if (!b) return -1; return a.localeCompare(b); });
    var html = order.map(function (g) {
      var label = g ? (g + ' ' + weekdayLabel(g)) : '日期待确认';
      var rows = groups[g].map(function (it) {
        return '' +
          '<div class="wr-gen-item wr-gen-sched-item" data-gen-id="' + esc(it.id) + '">' +
            '<label class="wr-gen-check"><input type="checkbox" data-gen-field="include" data-gen-id="' + esc(it.id) + '"' + (it.include ? ' checked' : '') + ' aria-label="选择日程：' + esc(it.title || '未命名') + '"></label>' +
            '<div class="wr-gen-item-main">' +
              '<input class="wr-gen-title-input" type="text" data-gen-field="title" data-gen-id="' + esc(it.id) + '" maxlength="80" value="' + esc(it.title) + '" placeholder="日程标题（必填）" aria-label="日程标题">' +
              '<div class="wr-gen-item-meta wr-gen-time-meta">' +
                '<label>日期<input type="date" data-gen-field="date" data-gen-id="' + esc(it.id) + '" value="' + esc(it.date) + '" aria-label="日程日期"></label>' +
                '<label>开始<input type="time" data-gen-field="start" data-gen-id="' + esc(it.id) + '" value="' + esc(it.start) + '" aria-label="开始时间"></label>' +
                '<label>结束<input type="time" data-gen-field="end" data-gen-id="' + esc(it.id) + '" value="' + esc(it.end) + '" aria-label="结束时间"></label>' +
                '<label>时长(分)<input type="number" data-gen-field="duration" data-gen-id="' + esc(it.id) + '" min="5" max="720" step="5" value="' + esc(it.durationMin) + '" aria-label="时长（分钟）"></label>' +
                '<button type="button" class="wr-gen-remove" data-gen-act="remove" data-gen-id="' + esc(it.id) + '">移除</button>' +
              '</div>' +
              '<div class="wr-gen-item-note" data-gen-note="' + esc(it.id) + '"></div>' +
              '<div class="wr-gen-conflicts" data-gen-conflicts="' + esc(it.id) + '"></div>' +
            '</div>' +
          '</div>';
      }).join('');
      return '<div class="wr-gen-group"><div class="wr-gen-group-head">' + esc(label) + '</div>' + rows + '</div>';
    }).join('');
    return '' +
      '<div class="wr-gen-preview-head"><span>日程草案</span><span class="wr-gen-count" data-gen-count></span></div>' +
      '<div class="wr-gen-groups">' + (html || '<div class="wr-gen-empty-inline">没有条目，请重新生成或手动填写。</div>') + '</div>' +
      '<div class="wr-gen-tip">时间不明确的条目标为「待确认」；存在重叠时会显示冲突来源，可调整时间或勾选确认后仍然添加。</div>' +
      '<div class="wr-gen-row wr-gen-actions">' +
        '<button type="button" class="glass-btn accent wr-gen-btn" data-gen-act="save"></button>' +
        '<button type="button" class="glass-btn wr-gen-btn" data-gen-act="discard">取消</button>' +
      '</div>';
  }

  function studyPreviewHtml(st) {
    var r = st.result || {};
    var fa = r.firstAction || {};
    var rows = (r.milestones || []).map(function (m, i) {
      return '' +
        '<div class="wr-gen-mile" data-gen-id="' + esc(m.id) + '">' +
          '<div class="wr-gen-mile-no" aria-hidden="true">' + (i + 1) + '</div>' +
          '<div class="wr-gen-mile-main">' +
            '<input class="wr-gen-title-input" type="text" data-gen-field="m-title" data-gen-id="' + esc(m.id) + '" maxlength="80" value="' + esc(m.title) + '" placeholder="里程碑名称（必填）" aria-label="里程碑 ' + (i + 1) + ' 名称">' +
            '<label class="wr-gen-sub">阶段目标<input type="text" data-gen-field="m-goal" data-gen-id="' + esc(m.id) + '" maxlength="120" value="' + esc(m.goal) + '" placeholder="这一阶段要达成的目标" aria-label="里程碑 ' + (i + 1) + ' 目标"></label>' +
            '<label class="wr-gen-sub">可检查的成果<input type="text" data-gen-field="m-deliverable" data-gen-id="' + esc(m.id) + '" maxlength="120" value="' + esc(m.deliverable) + '" placeholder="完成后可检查的交付物" aria-label="里程碑 ' + (i + 1) + ' 成果"></label>' +
            '<div class="wr-gen-item-note" data-gen-note="' + esc(m.id) + '"></div>' +
            '<button type="button" class="wr-gen-remove" data-gen-act="remove-mile" data-gen-id="' + esc(m.id) + '">移除这个里程碑</button>' +
          '</div>' +
        '</div>';
    }).join('');
    return '' +
      '<div class="wr-gen-preview-head"><span>学习计划草案</span><span class="wr-gen-count" data-gen-count></span></div>' +
      '<div class="wr-gen-study-meta">' +
        '<label class="wr-gen-sub">计划名称<input type="text" data-gen-field="s-title" maxlength="80" value="' + esc(r.title || '') + '" aria-label="计划名称"></label>' +
        '<div class="wr-gen-item-meta">' +
          '<label>目标日期<input type="date" data-gen-field="s-date" value="' + esc(r.targetDate || '') + '" aria-label="目标日期"></label>' +
          '<label>每周投入<input type="text" data-gen-field="s-freq" maxlength="80" value="' + esc(r.weeklyFrequency || '') + '" aria-label="每周可投入频率"></label>' +
        '</div>' +
      '</div>' +
      '<div class="wr-gen-first-block">' +
        '<div class="wr-gen-subhead">可立即开始的第一步</div>' +
        '<input class="wr-gen-title-input" type="text" data-gen-field="fa-title" maxlength="100" value="' + esc(fa.title || '') + '" placeholder="第一步行动（必填）" aria-label="可立即开始的第一步">' +
        '<label class="wr-gen-sub">预计用时<input type="text" data-gen-field="fa-effort" maxlength="40" value="' + esc(fa.effort || '') + '" placeholder="例如：10 分钟" aria-label="第一步预计用时"></label>' +
        '<div class="wr-gen-item-note" data-gen-note="fa"></div>' +
      '</div>' +
      '<div class="wr-gen-subhead">里程碑（按顺序）</div>' +
      '<div class="wr-gen-miles">' + (rows || '<div class="wr-gen-empty-inline">没有里程碑，请重新生成。</div>') + '</div>' +
      '<div class="wr-gen-tip">每个里程碑包含目标与可检查的成果；保存后可在「目标拆解与计划」中继续查看与勾选进度。</div>' +
      '<div class="wr-gen-row wr-gen-actions">' +
        '<button type="button" class="glass-btn accent wr-gen-btn" data-gen-act="save"></button>' +
        '<button type="button" class="glass-btn wr-gen-btn" data-gen-act="discard">取消</button>' +
      '</div>';
  }

  function fullRender(entryId) {
    var st = stateFor(entryId);
    if (!st.mount || !st.mount.isConnected) return;
    st.mount.innerHTML = shellHtml(entryId, st);
    var ta = st.mount.querySelector('[data-gen-act="input"]');
    if (ta) ta.value = st.text;
    var fe = st.mount.querySelector('[data-gen-form-error]');
    if (fe && st.formError) fe.textContent = st.formError;
    updateDerived(entryId);
  }

  function itemById(st, id) {
    for (var i = 0; i < st.items.length; i++) if (st.items[i].id === id) return st.items[i];
    return null;
  }

  function conflictsFor(entryId, st, item) {
    if (entryId !== 'schedule') return [];
    if (!item || !item.date || !item.start || !item.end || !isValidDateStr(item.date) || !isValidTimeStr(item.start) || !isValidTimeStr(item.end)) return [];
    if (diffMin(item.start, item.end) <= 0) return [];
    var s = localDateTime(item.date, item.start).getTime();
    var e = localDateTime(item.date, item.end).getTime();
    if (e <= s) e += 24 * 3600 * 1000;
    var out = [];
    var existing = [];
    try { existing = window.__wrScheduleApi && typeof window.__wrScheduleApi.conflicts === 'function' ? window.__wrScheduleApi.conflicts() : []; } catch (_) { existing = []; }
    existing.forEach(function (ex) {
      var xs = Date.parse(ex.startAt), xe = Date.parse(ex.endAt);
      if (!isFinite(xs) || !isFinite(xe)) return;
      var os = Math.max(s, xs), oe = Math.min(e, xe);
      if (os < oe) out.push({ source: ex.source || '日程', title: ex.title || '已有安排', start: xs, end: xe, overlapMin: Math.max(1, Math.round((oe - os) / 60000)) });
    });
    st.items.forEach(function (other) {
      if (!other || other === item || !other.include || !other.date || !other.start || !other.end) return;
      if (!isValidDateStr(other.date) || !isValidTimeStr(other.start) || !isValidTimeStr(other.end)) return;
      var os2 = localDateTime(other.date, other.start).getTime();
      var oe2 = localDateTime(other.date, other.end).getTime();
      if (oe2 <= os2) oe2 += 24 * 3600 * 1000;
      var a = Math.max(s, os2), b = Math.min(e, oe2);
      if (a < b) out.push({ source: '本草案', title: other.title || '草案条目', start: os2, end: oe2, overlapMin: Math.max(1, Math.round((b - a) / 60000)), draftId: other.id });
    });
    return out;
  }
  function fmtHM(ms) { var d = new Date(ms); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }

  function updateDerived(entryId) {
    var st = stateFor(entryId);
    var mount = st.mount;
    if (!mount || !mount.isConnected) return;
    if (st.status !== 'ready') return;
    var includeCount = 0;
    st.items.forEach(function (it) { if (it && it.include) includeCount++; });
    var countEl = mount.querySelector('[data-gen-count]');
    var saveBtn = mount.querySelector('[data-gen-act="save"]');
    if (entryId === 'tasks') {
      if (countEl) countEl.textContent = '已选 ' + includeCount + ' 项';
      if (saveBtn) { saveBtn.textContent = '保存 ' + includeCount + ' 项待办'; saveBtn.disabled = includeCount === 0; }
      st.items.forEach(function (it) {
        var note = mount.querySelector('[data-gen-note="' + it.id + '"]');
        if (!note) return;
        var html = '';
        if (!String(it.title || '').trim()) html += '<span class="wr-gen-tag danger">待填写：动作标题</span>';
        if (it.time && !it.date) html += '<span class="wr-gen-tag danger">待填写：有截止时间但缺日期</span>';
        if (it.date) html += '<span class="wr-gen-tag">截止 ' + esc(it.date) + (it.time ? ' ' + esc(it.time) : '（当天内）') + '</span>';
        else if (!it.time) html += '<span class="wr-gen-tag muted">未设置截止时间（可选）</span>';
        if (it.basis) html += '<span class="wr-gen-basis">' + esc(it.basis) + '</span>';
        (it.uncertainties || []).forEach(function (u) { html += '<span class="wr-gen-tag warn">' + esc(u) + '</span>'; });
        note.innerHTML = html;
      });
    } else if (entryId === 'schedule') {
      if (countEl) countEl.textContent = '已选 ' + includeCount + ' 项';
      if (saveBtn) { saveBtn.textContent = '添加到日程（' + includeCount + '）'; saveBtn.disabled = includeCount === 0; }
      st.items.forEach(function (it) {
        var note = mount.querySelector('[data-gen-note="' + it.id + '"]');
        var confEl = mount.querySelector('[data-gen-conflicts="' + it.id + '"]');
        var conflicts = conflictsFor(entryId, st, it);
        it.conflicts = conflicts;
        if (note) {
          var html = '';
          if (!it.date) html += '<span class="wr-gen-tag danger">待确认：日期</span>';
          if (!it.start) html += '<span class="wr-gen-tag warn">待确认：时间</span>';
          if (it.start && it.end) html += '<span class="wr-gen-tag">' + esc(it.start) + '–' + esc(it.end) + ' · ' + diffMin(it.start, it.end) + ' 分钟</span>';
          if (!String(it.title || '').trim()) html += '<span class="wr-gen-tag danger">待填写：日程标题</span>';
          if (it.start && it.end && diffMin(it.start, it.end) <= 0) html += '<span class="wr-gen-tag danger">结束时间需晚于开始时间</span>';
          if (it.basis) html += '<span class="wr-gen-basis">' + esc(it.basis) + '</span>';
          note.innerHTML = html;
        }
        if (confEl) {
          if (!conflicts.length) { confEl.innerHTML = ''; }
          else {
            var lines = conflicts.map(function (c) {
              return '<li>与「' + esc(c.title) + '」（' + esc(c.source) + ' ' + fmtHM(c.start) + '–' + fmtHM(c.end) + '）重叠 ' + c.overlapMin + ' 分钟</li>';
            }).join('');
            confEl.innerHTML = '<div class="wr-gen-conflict-box" role="alert"><div class="wr-gen-conflict-title">存在时间重叠</div><ul>' + lines + '</ul>' +
              '<label class="wr-gen-ack"><input type="checkbox" data-gen-field="ack" data-gen-id="' + esc(it.id) + '"' + (it.conflictAck ? ' checked' : '') + '> 我已知晓以上重叠，仍然添加</label></div>';
          }
        }
      });
    } else if (entryId === 'study') {
      var r = st.result || {};
      var msCount = (r.milestones || []).length;
      if (countEl) countEl.textContent = msCount + ' 个里程碑';
      if (saveBtn) { saveBtn.textContent = '保存学习计划'; saveBtn.disabled = msCount === 0; }
      var faNote = mount.querySelector('[data-gen-note="fa"]');
      if (faNote) faNote.innerHTML = String((r.firstAction && r.firstAction.title) || '').trim() ? '<span class="wr-gen-tag">可立即开始</span>' : '<span class="wr-gen-tag danger">待填写：第一步行动</span>';
      (r.milestones || []).forEach(function (m, i) {
        var note = mount.querySelector('[data-gen-note="' + m.id + '"]');
        if (!note) return;
        var html = '';
        if (!String(m.title || '').trim()) html += '<span class="wr-gen-tag danger">待填写：里程碑名称</span>';
        if (!String(m.goal || '').trim()) html += '<span class="wr-gen-tag danger">待填写：阶段目标</span>';
        if (!String(m.deliverable || '').trim()) html += '<span class="wr-gen-tag danger">待填写：可检查的成果</span>';
        if (String(m.title || '').trim() && String(m.goal || '').trim() && String(m.deliverable || '').trim()) html += '<span class="wr-gen-tag">顺序 ' + (i + 1) + '</span>';
        note.innerHTML = html;
      });
      var titleMissing = !String(r.title || '').trim();
      var metaNote = mount.querySelector('.wr-gen-study-meta .wr-gen-item-note');
      if (!metaNote) {
        // 若计划名称为空，在首个 meta 后提示
      }
      if (titleMissing) {
        var en = mount.querySelector('[data-gen-form-error]');
        // 不主动覆盖提交错误；校验时再展示
      }
    }
  }

  /* ======================= 事件：输入 / 勾选 / 删除 ======================= */
  function readPreviewFromDom(entryId, root) {
    var st = stateFor(entryId);
    if (st.status !== 'ready') return;
    if (entryId === 'tasks' || entryId === 'schedule') {
      st.items.forEach(function (it) {
        var box = root.querySelector('input[data-gen-id="' + it.id + '"]');
        // 通过字段精确查找
        var inc = root.querySelector('input[data-gen-field="include"][data-gen-id="' + it.id + '"]');
        if (inc) it.include = !!inc.checked;
        var title = root.querySelector('[data-gen-field="title"][data-gen-id="' + it.id + '"]');
        if (title) it.title = String(title.value || '');
        var date = root.querySelector('[data-gen-field="date"][data-gen-id="' + it.id + '"]');
        if (date) it.date = String(date.value || '');
        if (entryId === 'tasks') {
          var time = root.querySelector('[data-gen-field="time"][data-gen-id="' + it.id + '"]');
          if (time) it.time = String(time.value || '');
        } else {
          var start = root.querySelector('[data-gen-field="start"][data-gen-id="' + it.id + '"]');
          var end = root.querySelector('[data-gen-field="end"][data-gen-id="' + it.id + '"]');
          var dur = root.querySelector('[data-gen-field="duration"][data-gen-id="' + it.id + '"]');
          if (start) it.start = String(start.value || '');
          if (end) it.end = String(end.value || '');
          if (dur) { var dv = Number(dur.value); if (isFinite(dv) && dv > 0) it.durationMin = Math.max(5, Math.min(720, Math.round(dv))); }
          it.timeUnknown = !it.start;
          it.dateUnknown = !it.date;
          var ack = root.querySelector('input[data-gen-field="ack"][data-gen-id="' + it.id + '"]');
          if (ack) it.conflictAck = !!ack.checked;
        }
      });
    } else if (entryId === 'study') {
      var r = st.result || {};
      function val(field) { var el = root.querySelector('[data-gen-field="' + field + '"]'); return el ? String(el.value || '') : null; }
      var t = val('s-title'); if (t != null) r.title = t;
      var dt = val('s-date'); if (dt != null) r.targetDate = dt;
      var fq = val('s-freq'); if (fq != null) r.weeklyFrequency = fq;
      var fat = val('fa-title'); if (fat != null) { r.firstAction = r.firstAction || {}; r.firstAction.title = fat; }
      var fae = val('fa-effort'); if (fae != null) { r.firstAction = r.firstAction || {}; r.firstAction.effort = fae; }
      (r.milestones || []).forEach(function (m) {
        var a = root.querySelector('[data-gen-field="m-title"][data-gen-id="' + m.id + '"]'); if (a) m.title = String(a.value || '');
        var b = root.querySelector('[data-gen-field="m-goal"][data-gen-id="' + m.id + '"]'); if (b) m.goal = String(b.value || '');
        var c = root.querySelector('[data-gen-field="m-deliverable"][data-gen-id="' + m.id + '"]'); if (c) m.deliverable = String(c.value || '');
      });
    }
  }

  function onRootInput(entryId, root, e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    var st = stateFor(entryId);
    if (t.getAttribute('data-gen-act') === 'input') {
      st.text = String(t.value || '').slice(0, ENTRIES[entryId].maxlength);
      var runBtn = root.querySelector('[data-gen-act="run"]');
      if (runBtn && !runBtn.disabled === false) runBtn.disabled = !String(st.text || '').trim();
      if (runBtn && st.status === 'idle') runBtn.disabled = !String(st.text || '').trim();
      return;
    }
    var field = t.getAttribute('data-gen-field');
    if (!field) return;
    if (field === 'include' || field === 'ack') return; // change 事件统一处理
    readPreviewFromDom(entryId, root);
    if (entryId === 'schedule' && field === 'start') {
      // 填写开始时间时按已有时长自动补结束时间
      var id = t.getAttribute('data-gen-id');
      var it = itemById(st, id);
      if (it) {
        if (!isFinite(Number(it.durationMin)) || it.durationMin <= 0) it.durationMin = 60;
        it.end = it.start ? addMinToTime(it.start, it.durationMin) : '';
        var endEl = root.querySelector('[data-gen-field="end"][data-gen-id="' + id + '"]');
        if (endEl && it.end) endEl.value = it.end;
      }
    } else if (entryId === 'schedule' && field === 'end') {
      var id2 = t.getAttribute('data-gen-id');
      var it2 = itemById(st, id2);
      if (it2 && it2.start && it2.end) {
        it2.durationMin = diffMin(it2.start, it2.end);
        var durEl = root.querySelector('[data-gen-field="duration"][data-gen-id="' + id2 + '"]');
        if (durEl) durEl.value = it2.durationMin;
      }
    } else if (entryId === 'schedule' && field === 'duration') {
      var id3 = t.getAttribute('data-gen-id');
      var it3 = itemById(st, id3);
      if (it3 && it3.start) {
        it3.end = addMinToTime(it3.start, it3.durationMin);
        var endEl3 = root.querySelector('[data-gen-field="end"][data-gen-id="' + id3 + '"]');
        if (endEl3) endEl3.value = it3.end;
      }
    }
    st.formError = '';
    var fe = root.querySelector('[data-gen-form-error]'); if (fe) fe.textContent = '';
    updateDerived(entryId);
  }

  function onRootChange(entryId, root, e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    var field = t.getAttribute('data-gen-field');
    if (!field) return;
    if (field === 'include' || field === 'ack') {
      readPreviewFromDom(entryId, root);
      stateFor(entryId).formError = '';
      var fe = root.querySelector('[data-gen-form-error]'); if (fe) fe.textContent = '';
      updateDerived(entryId);
      return;
    }
    readPreviewFromDom(entryId, root);
    updateDerived(entryId);
  }

  function onRootClick(entryId, root, e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var actEl = t.closest('[data-gen-act]');
    if (!actEl) return;
    var act = actEl.getAttribute('data-gen-act');
    if (act === 'input') return;
    e.preventDefault(); e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    var st = stateFor(entryId);
    if (act === 'run') {
      var ta = root.querySelector('[data-gen-act="input"]');
      var text = String(ta ? ta.value : st.text || '').trim();
      st.text = text;
      if (!text) { st.formError = '请先输入一句话描述'; fullRender(entryId); var f0 = root.querySelector('[data-gen-form-error]'); if (f0) f0.textContent = st.formError; return; }
      runGenerate(entryId);
    } else if (act === 'cancel-run') {
      st.seq++;
      if (st.controller) { try { st.controller.abort(); } catch (_) {} st.controller = null; }
      st.status = 'idle'; st.items = []; st.result = null; st.error = ''; st.warning = ''; st.notice = '已取消生成，未写入任何记录'; st.formError = '';
      fullRender(entryId);
    } else if (act === 'discard') {
      st.seq++;
      if (st.controller) { try { st.controller.abort(); } catch (_) {} st.controller = null; }
      st.status = 'idle'; st.items = []; st.result = null; st.error = ''; st.warning = ''; st.formError = ''; st.notice = '已取消，未写入任何记录';
      fullRender(entryId);
    } else if (act === 'retry') {
      runGenerate(entryId);
    } else if (act === 'local') {
      runLocal(entryId);
    } else if (act === 'manual') {
      focusManual(entryId, st.text);
    } else if (act === 'remove') {
      var id = actEl.getAttribute('data-gen-id');
      st.items = st.items.filter(function (x) { return x.id !== id; });
      readPreviewFromDom(entryId, root);
      st.formError = '';
      fullRender(entryId);
    } else if (act === 'remove-mile') {
      var idm = actEl.getAttribute('data-gen-id');
      if (st.result && Array.isArray(st.result.milestones)) {
        readPreviewFromDom(entryId, root);
        st.result.milestones = st.result.milestones.filter(function (x) { return x.id !== idm; });
        st.formError = '';
        fullRender(entryId);
      }
    } else if (act === 'save') {
      saveDraft(entryId);
    }
  }

  /* ======================= 生成流程 ======================= */
  function applyResult(entryId, res, source, warning) {
    var st = stateFor(entryId);
    if (entryId === 'study') {
      if (!res || !res.result || !Array.isArray(res.result.milestones) || !res.result.milestones.length) {
        st.status = 'empty';
        st.warning = (res && res.emptyReason) || '没有生成出可用的学习计划，请调整描述后重试，或直接手动填写。';
        st.items = []; st.result = null;
        fullRender(entryId); return;
      }
      st.result = res.result;
      st.items = [];
    } else {
      if (!res || !Array.isArray(res.items) || !res.items.length) {
        st.status = 'empty';
        st.warning = (res && res.emptyReason) || '没有生成出可用的' + ENTRIES[entryId].label + '草案，请调整描述后重试，或直接手动填写。';
        st.items = []; st.result = null;
        fullRender(entryId); return;
      }
      st.items = res.items;
      st.result = null;
    }
    st.status = 'ready'; st.source = source; st.warning = warning || ''; st.error = ''; st.formError = ''; st.notice = '';
    fullRender(entryId);
  }

  function runLocal(entryId) {
    var st = stateFor(entryId);
    st.seq++;
    if (st.controller) { try { st.controller.abort(); } catch (_) {} st.controller = null; }
    if (!String(st.text || '').trim()) { st.formError = '请先输入一句话描述'; fullRender(entryId); var fe = st.mount && st.mount.querySelector('[data-gen-form-error]'); if (fe) fe.textContent = st.formError; return; }
    var now = genNow();
    var res;
    if (entryId === 'tasks') res = localTodos(st.text, now);
    else if (entryId === 'schedule') res = localSchedule(st.text, now);
    else res = localStudy(st.text, now);
    applyResult(entryId, res, 'local');
  }

  async function runGenerate(entryId) {
    var st = stateFor(entryId);
    if (st.status === 'loading') return;
    var text = String(st.text || '').trim();
    if (!text) { st.formError = '请先输入一句话描述'; fullRender(entryId); return; }
    var seq = ++st.seq;
    if (st.controller) { try { st.controller.abort(); } catch (_) {} }
    var forceLocal = false;
    try { forceLocal = window.__wrGenForceLocal === true || navigator.onLine === false; } catch (_) {}
    var loggedIn = false;
    try { loggedIn = !!(window.__wrHasAuth && window.__wrHasAuth()); } catch (_) {}
    if (forceLocal || !loggedIn || typeof window.__wrApiFetch !== 'function') {
      // 离线 / 未登录：直接本地规则（同时给出 loading 反馈）
      st.status = 'loading'; st.items = []; st.result = null; st.error = ''; st.warning = ''; st.notice = ''; st.formError = ''; st.source = '';
      fullRender(entryId);
      setTimeout(function () {
        if (seq !== st.seq) return;
        var st2 = stateFor(entryId);
        if (st2.status !== 'loading') return;
        var now = genNow();
        var res = entryId === 'tasks' ? localTodos(text, now) : (entryId === 'schedule' ? localSchedule(text, now) : localStudy(text, now));
        applyResult(entryId, res, 'local');
      }, 60);
      return;
    }
    st.status = 'loading'; st.items = []; st.result = null; st.error = ''; st.warning = ''; st.notice = ''; st.formError = ''; st.source = '';
    fullRender(entryId);
    var controller = null, timer = null;
    try { controller = new AbortController(); st.controller = controller; } catch (_) {}
    var timeoutMs = Number(window.__wrGenTimeoutMs) > 0 ? Number(window.__wrGenTimeoutMs) : 15000;
    timer = setTimeout(function () { try { if (controller) controller.abort(); } catch (_) {} }, timeoutMs);
    var now = genNow();
    var path = ENTRIES[entryId].endpoint;
    var body;
    if (entryId === 'tasks') {
      body = { text: text, now: now.toISOString(), timezoneOffsetMinutes: now.getTimezoneOffset() };
    } else if (entryId === 'schedule') {
      var existingEvents = [], existingCourses = [];
      try {
        var ex = (window.__wrScheduleApi && window.__wrScheduleApi.conflicts()) || [];
        ex.forEach(function (x) {
          if (x.source === '课表') existingCourses.push({ id: x.id, title: x.title, source: x.source, startAt: x.startAt, endAt: x.endAt });
          else existingEvents.push({ id: x.id, title: x.title, source: x.source, startAt: x.startAt, endAt: x.endAt });
        });
      } catch (_) {}
      body = { text: text, now: now.toISOString(), timezoneOffsetMinutes: now.getTimezoneOffset(), existingEvents: existingEvents.slice(0, 60), existingCourses: existingCourses.slice(0, 120) };
    } else {
      var inferred = localStudy(text, now).result || {};
      body = { goal: text.slice(0, 120), targetDate: inferred.targetDate || '', weeklyFrequency: inferred.weeklyFrequency || '', currentStatus: '', now: now.toISOString(), timezoneOffsetMinutes: now.getTimezoneOffset() };
    }
    var data = null, err = null;
    try {
      data = await window.__wrApiFetch(path, { method: 'POST', body: body, signal: controller ? controller.signal : undefined });
    } catch (e) { err = e || new Error('request failed'); }
    if (timer) clearTimeout(timer);
    if (seq !== st.seq) return; // 取消 / 重新生成 / 关闭 / 切换模块后的晚到响应忽略
    if (!st.mount || !isMountVisible(st.mount)) return;
    st.controller = null;
    if (err) {
      var isAbort = err && err.name === 'AbortError';
      st.status = 'error';
      st.error = isAbort ? '生成超时，请重试' : ((err && err.message && err.status) ? err.message : '接口暂不可用或网络异常');
      st.items = []; st.result = null;
      fullRender(entryId);
      return;
    }
    var res = null;
    if (entryId === 'tasks') res = adaptTodoApi(data);
    else if (entryId === 'schedule') res = adaptScheduleApi(data, now);
    else res = adaptStudyApi(data, text, now);
    if (!res || (!res.emptyReason && ((entryId === 'study' && (!res.result || !res.result.milestones || !res.result.milestones.length)) || (entryId !== 'study' && (!res.items || !res.items.length))))) {
      res = res || {};
      res.emptyReason = res.emptyReason || '';
    }
    applyResult(entryId, res, 'api');
  }

  function focusManual(entryId, text) {
    if (entryId === 'tasks') {
      var el = document.querySelector('#task-add-form input[name="title"]');
      if (el) { if (!el.value) el.value = text || ''; try { el.focus(); } catch (_) {} }
      return;
    }
    if (entryId === 'schedule') {
      var el2 = document.querySelector('#wr-sched-title');
      if (el2) { if (!el2.value) el2.value = text || ''; try { el2.focus(); } catch (_) {} }
      return;
    }
    // study：打开目标拆解的新建表单并预填目标
    var newBtn = document.querySelector('#wr-goal-new-btn');
    if (newBtn) newBtn.click();
    setTimeout(function () {
      var el3 = document.querySelector('#wr-goal-input');
      if (el3) { if (!el3.value) { el3.value = text || ''; try { el3.dispatchEvent(new Event('input', { bubbles: true })); } catch (_) {} } try { el3.focus(); } catch (_) {} }
    }, 60);
  }

  /* ======================= 保存（用户确认后才写入） ======================= */
  function setFormError(entryId, msg, focusSel) {
    var st = stateFor(entryId);
    st.formError = msg || '';
    var root = st.mount;
    if (root) {
      var fe = root.querySelector('[data-gen-form-error]');
      if (fe) fe.textContent = msg || '';
      if (focusSel) { var el = root.querySelector(focusSel); if (el) { try { el.focus(); } catch (_) {} } }
    }
  }

  function saveDraft(entryId) {
    var st = stateFor(entryId);
    if (st.status !== 'ready' || !st.mount) return;
    readPreviewFromDom(entryId, st.mount);
    if (entryId === 'tasks') {
      var picked = st.items.filter(function (x) { return x.include; });
      if (!picked.length) { setFormError(entryId, '请至少勾选一项待办'); return; }
      for (var i = 0; i < picked.length; i++) {
        var it = picked[i];
        if (!String(it.title || '').trim()) { setFormError(entryId, '第 ' + (i + 1) + ' 项缺少动作标题', '[data-gen-field="title"][data-gen-id="' + picked[i].id + '"]'); return; }
        if (it.date && !isValidDateStr(it.date)) { setFormError(entryId, '第 ' + (i + 1) + ' 项截止日期格式不正确', '[data-gen-field="date"][data-gen-id="' + it.id + '"]'); return; }
        if (it.time && !isValidTimeStr(it.time)) { setFormError(entryId, '第 ' + (i + 1) + ' 项截止时间格式不正确', '[data-gen-field="time"][data-gen-id="' + it.id + '"]'); return; }
        if (it.time && !it.date) { setFormError(entryId, '第 ' + (i + 1) + ' 项填写了时间但缺少日期', '[data-gen-field="date"][data-gen-id="' + it.id + '"]'); return; }
      }
      if (!window.__wrTasksApi || typeof window.__wrTasksApi.addMany !== 'function') { setFormError(entryId, '待办模块暂不可用，请稍后重试'); return; }
      var payload = picked.map(function (it) {
        var dueAt = null;
        if (it.date) {
          var dt = localDateTime(it.date, it.time || '');
          if (dt) dueAt = dt.toISOString();
        }
        return { title: String(it.title).trim(), category: 'work', priority: 2, dueAt: dueAt };
      });
      var added = [];
      try { added = window.__wrTasksApi.addMany(payload) || []; } catch (_) { added = []; }
      if (!added.length) { setFormError(entryId, '保存失败，请重试'); return; }
      st.status = 'idle'; st.items = []; st.result = null; st.text = ''; st.source = ''; st.warning = ''; st.formError = '';
      st.notice = '已保存 ' + added.length + ' 项待办';
      try { if (window.__wrToast) window.__wrToast('已保存 ' + added.length + ' 项待办'); } catch (_) {}
      setTimeout(function () { fullRender(entryId); }, 0);
      return;
    }
    if (entryId === 'schedule') {
      var pickedS = st.items.filter(function (x) { return x.include; });
      if (!pickedS.length) { setFormError(entryId, '请至少勾选一项日程'); return; }
      for (var j = 0; j < pickedS.length; j++) {
        var its = pickedS[j];
        if (!String(its.title || '').trim()) { setFormError(entryId, '第 ' + (j + 1) + ' 项缺少日程标题', '[data-gen-field="title"][data-gen-id="' + its.id + '"]'); return; }
        if (!its.date || !isValidDateStr(its.date)) { setFormError(entryId, '「' + its.title + '」缺少日期，请填写具体日期或取消选择', '[data-gen-field="date"][data-gen-id="' + its.id + '"]'); return; }
        if (!its.start || !isValidTimeStr(its.start)) { setFormError(entryId, '「' + its.title + '」时间待确认：请填写开始时间，或取消选择该项', '[data-gen-field="start"][data-gen-id="' + its.id + '"]'); return; }
        if (!its.end || !isValidTimeStr(its.end)) { setFormError(entryId, '「' + its.title + '」缺少结束时间，请填写或设置时长', '[data-gen-field="end"][data-gen-id="' + its.id + '"]'); return; }
        if (diffMin(its.start, its.end) <= 0) { setFormError(entryId, '「' + its.title + '」结束时间需晚于开始时间', '[data-gen-field="end"][data-gen-id="' + its.id + '"]'); return; }
        var cs = conflictsFor(entryId, st, its);
        its.conflicts = cs;
        if (cs.length && !its.conflictAck) {
          updateDerived(entryId);
          setFormError(entryId, '「' + its.title + '」与已有安排时间重叠：请调整时间，或勾选「我已知晓以上重叠，仍然添加」');
          var ackEl = st.mount.querySelector('input[data-gen-field="ack"][data-gen-id="' + its.id + '"]');
          if (ackEl) { try { ackEl.focus(); } catch (_) {} }
          return;
        }
      }
      if (!window.__wrScheduleApi || typeof window.__wrScheduleApi.addMany !== 'function') { setFormError(entryId, '日程模块暂不可用，请稍后重试'); return; }
      var created = [];
      try {
        created = window.__wrScheduleApi.addMany(pickedS.map(function (x) {
          return { title: String(x.title).trim(), date: x.date, start: x.start, end: x.end, reminder: false };
        })) || [];
      } catch (_) { created = []; }
      if (!created.length) { setFormError(entryId, '保存失败，请重试'); return; }
      var firstC = created[0];
      var sDt = new Date(firstC.startAt), eDt = new Date(firstC.endAt);
      var when = dateKey(sDt) + ' ' + pad2(sDt.getHours()) + ':' + pad2(sDt.getMinutes()) + '–' + pad2(eDt.getHours()) + ':' + pad2(eDt.getMinutes());
      st.status = 'idle'; st.items = []; st.result = null; st.text = ''; st.source = ''; st.warning = ''; st.formError = '';
      st.notice = '已添加到日程：' + (created.length > 1 ? (created.length + ' 项，首项 ') : '') + when;
      try { if (window.__wrToast) window.__wrToast('已添加到日程：' + when); } catch (_) {}
      setTimeout(function () { fullRender(entryId); }, 60);
      return;
    }
    if (entryId === 'study') {
      var r = st.result;
      if (!r) return;
      if (!String(r.title || '').trim()) { setFormError(entryId, '请填写计划名称', '[data-gen-field="s-title"]'); return; }
      if (!isValidDateStr(r.targetDate)) { setFormError(entryId, '请填写有效的目标日期', '[data-gen-field="s-date"]'); return; }
      if (!String(r.weeklyFrequency || '').trim()) { setFormError(entryId, '请填写每周可投入频率', '[data-gen-field="s-freq"]'); return; }
      var fa = r.firstAction || {};
      if (!String(fa.title || '').trim()) { setFormError(entryId, '请填写可立即开始的第一步', '[data-gen-field="fa-title"]'); return; }
      if (!Array.isArray(r.milestones) || !r.milestones.length) { setFormError(entryId, '至少保留一个里程碑'); return; }
      for (var k = 0; k < r.milestones.length; k++) {
        var m = r.milestones[k];
        if (!String(m.title || '').trim()) { setFormError(entryId, '第 ' + (k + 1) + ' 个里程碑缺少名称', '[data-gen-field="m-title"][data-gen-id="' + m.id + '"]'); return; }
        if (!String(m.goal || '').trim()) { setFormError(entryId, '第 ' + (k + 1) + ' 个里程碑缺少阶段目标', '[data-gen-field="m-goal"][data-gen-id="' + m.id + '"]'); return; }
        if (!String(m.deliverable || '').trim()) { setFormError(entryId, '第 ' + (k + 1) + ' 个里程碑缺少可检查的成果', '[data-gen-field="m-deliverable"][data-gen-id="' + m.id + '"]'); return; }
      }
      if (!window.__wrGoalsApi || typeof window.__wrGoalsApi.saveLearningPlan !== 'function') { setFormError(entryId, '学习计划模块暂不可用，请稍后重试'); return; }
      var draft = {
        title: String(r.title).trim(), targetDate: r.targetDate, weeklyFrequency: String(r.weeklyFrequency).trim(),
        summary: String(r.summary || '').trim(),
        first_action: { title: String(fa.title).trim(), reason: String(fa.reason || '').trim(), effort: String(fa.effort || '').trim() },
        phases: r.milestones.map(function (mm, idx) {
          return {
            title: String(mm.title).trim(),
            milestone: String(mm.title).trim(),
            deliverable: String(mm.deliverable).trim(),
            reason: String(mm.goal).trim(),
            effort: String(mm.effort || '').trim(),
            steps: [{ title: String(mm.stepTitle || ('完成：' + String(mm.deliverable).trim())).slice(0, 80), reason: String(mm.goal).trim(), effort: String(mm.effort || '').trim() }]
          };
        })
      };
      var plan = null;
      try { plan = window.__wrGoalsApi.saveLearningPlan(draft); } catch (_) { plan = null; }
      if (!plan) { setFormError(entryId, '保存失败，请重试'); return; }
      st.status = 'idle'; st.items = []; st.result = null; st.text = ''; st.source = ''; st.warning = ''; st.formError = '';
      st.notice = '已保存学习计划：' + plan.title;
      try { if (window.__wrToast) window.__wrToast('学习计划已保存'); } catch (_) {}
      setTimeout(function () { fullRender(entryId); }, 80);
      return;
    }
  }

  /* ======================= 挂载扫描 ======================= */
  function bindRoot(root, entryId) {
    if (root.__wrGenBound) return;
    root.__wrGenBound = true;
    root.addEventListener('click', function (e) { onRootClick(entryId, root, e); });
    root.addEventListener('input', function (e) { onRootInput(entryId, root, e); });
    root.addEventListener('change', function (e) { onRootChange(entryId, root, e); });
    root.addEventListener('keydown', function (e) {
      var t = e.target;
      if (t && t.getAttribute && t.getAttribute('data-gen-act') === 'input' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        var st = stateFor(entryId);
        if (st.text.trim() && st.status !== 'loading') runGenerate(entryId);
      }
    });
  }

  function isMountVisible(el) {
    if (!el || !el.isConnected) return false;
    try {
      if (el.closest && el.closest('.hidden')) return false;
      if (el.getClientRects().length === 0) return false;
    } catch (_) { return false; }
    return true;
  }

  var scanTimer = null;
  function scan() {
    scanTimer = null;
    var roots = document.querySelectorAll('.wr-gen-root[data-gen-entry]');
    var seen = {};
    for (var i = 0; i < roots.length; i++) {
      var root = roots[i];
      var entryId = root.getAttribute('data-gen-entry');
      if (!ENTRIES[entryId]) continue;
      if (!isMountVisible(root)) continue;
      var st = stateFor(entryId);
      if (st.mount !== root) {
        st.mount = root;
        bindRoot(root, entryId);
        fullRender(entryId);
      }
      seen[entryId] = true;
    }
    Object.keys(STATES).forEach(function (k) {
      var st = STATES[k];
      if (st.mount && (!st.mount.isConnected || !isMountVisible(st.mount))) {
        // 关闭弹层（隐藏或移除）：作废进行中的请求，保留输入，并清理隐藏容器中的旧控件
        var oldMount = st.mount;
        st.mount = null;
        if (!seen[k] && st.status === 'loading') {
          st.seq++;
          if (st.controller) { try { st.controller.abort(); } catch (_) {} st.controller = null; }
          st.status = 'idle';
        }
        try { if (oldMount && oldMount.isConnected) oldMount.innerHTML = ''; } catch (_) {}
      }
    });
  }
  function scheduleScan() {
    if (scanTimer) return;
    scanTimer = setTimeout(scan, 40);
  }
  try {
    var mo = new MutationObserver(scheduleScan);
    mo.observe(document.body, { childList: true, subtree: true });
  } catch (_) {}
  setTimeout(scan, 60);
  setInterval(scan, 600);

  window.__wrGenDebug = function (entryId) {
    var st = stateFor(entryId);
    return { entryId: entryId, status: st.status, source: st.source, text: st.text, error: st.error, warning: st.warning, notice: st.notice, formError: st.formError || '', items: st.items, result: st.result, savedSummary: st.savedSummary || '' };
  };
  window.__wrGenReset = function (entryId) {
    if (entryId && STATES[entryId]) { STATES[entryId].seq++; STATES[entryId].status = 'idle'; STATES[entryId].items = []; STATES[entryId].result = null; STATES[entryId].text = ''; STATES[entryId].error = ''; STATES[entryId].warning = ''; STATES[entryId].notice = ''; STATES[entryId].formError = ''; if (STATES[entryId].mount) fullRender(entryId); }
  };
})();
