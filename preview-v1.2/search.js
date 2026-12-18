/* ==========================================================================
   task-024 · 自然语言全局搜索
   - 复用顶部搜索入口 (#open-cmd-btn / Ctrl+K / #cmd-backdrop)，不新增独立页面
   - 本地优先检索模块、待办(含已完成)、日程、备忘、消费、学习计划、专注、回顾与其他本机记录
   - 支持自然语言时间/状态解析、关键词/别名/同义词/拼音首字母与日期筛选
   - 结果按类型分组，点击定位原始记录；返回保留关键词与滚动位置
   ========================================================================== */
(function () {
  'use strict';
  var HIST_KEY = 'wisdom_search_history_v1';
  var HIST_ENABLED_KEY = 'wisdom_search_history_enabled_v1';
  var TOKEN_KEY = 'wisdom_auth_token_v1';
  var EMAIL_KEY = 'wisdom_auth_email_v1';
  var SYN = [
    ['餐饮', ['餐', '饭', '吃', '食', '外卖', '咖啡', '奶茶', '零食', '水果', '买菜', '饮']],
    ['吃饭', ['餐', '饭', '吃', '外卖', '午餐', '晚饭']],
    ['消费', ['花', '付', '买', '支出', '账单', '消费', '费用']],
    ['花费', ['花', '付', '支出', '消费']],
    ['学习英语', ['英语', 'english', '单词', '背单词', 'english learning']],
    ['英语', ['english', '单词', 'english learning']],
    ['旅行计划', ['旅行', '旅游', '行程', '出游', '出行', '旅行计划']],
    ['旅行', ['旅游', '行程', '出游', '出行', '旅行']],
    ['计划', ['目标', 'plan', '规划', '安排']],
    ['学习', ['study', 'learn', '复习', '单词', '课程']],
    ['课表', ['课程', '上课', '课程表', 'class', 'timetable']],
    ['课程', ['课表', '上课', 'class']],
    ['专注', ['focus', '番茄', '专注时长', '自习']],
    ['日程', ['安排', '会议', '日历', 'event', 'schedule']],
    ['安排', ['日程', '会议', '计划', 'event']],
    ['会议', ['开会', '例会', 'meeting']],
    ['待办', ['任务', '事项', 'todo', 'task']],
    ['事项', ['待办', '任务', 'todo']],
    ['任务', ['待办', '事项', 'todo', 'task']],
    ['喝水', ['饮水', '水', '杯水']],
    ['睡眠', ['睡', '作息', 'sleep']],
    ['心情', ['情绪', '心情', 'mood', '开心', '难过']],
    ['备忘', ['笔记', '备忘录', 'memo', '记录']],
    ['灵感', ['想法', '点子', '创意', 'inspiration']],
    ['复盘', ['回顾', '总结', '报告', 'review']],
    ['回顾', ['复盘', '报告', 'review']],
    ['目标', ['计划', 'goal', '规划']],
    ['健身', ['锻炼', '运动', '跑步', 'fitness']],
    ['运动', ['健身', '锻炼', '跑步', 'sport']]
  ];
  var SENSITIVE_RE = /(密码|身份证|银行卡|手机号|工资|薪酬|病历|医院|抑郁|焦虑|隐私|住址|token|password|验证码)|(?:\d[ -]?){6,}/i;
  var MODULE_ALIASES = {
    weather: ['天气', '气温', '温度', 'weather', 'tq'],
    meals: ['吃饭', '饮食', '三餐', '午餐', '晚餐', '菜谱', 'meal'],
    fitness: ['健身', '锻炼', '训练', 'fitness'],
    sports: ['运动', '跑步', '步数', 'sport', 'run'],
    sleep: ['睡眠', '睡觉', '作息', 'sleep'],
    period: ['生理期', '月经', 'period'],
    medicine: ['吃药', '用药', '药品', 'medicine'],
    tasks: ['事项', '待办', '任务', 'todo', 'task', 'sx'],
    memo: ['备忘录', '备忘', '笔记', '灵感', 'memo', 'bwl'],
    work: ['课表', '课程表', '课程', '上课', 'class', 'schedule', 'kb'],
    wardrobe: ['衣品', '穿搭', '衣橱', '衣服', 'wardrobe'],
    entertainment: ['娱乐', '放松', '游戏', '休闲', 'entertainment']
  };
  var EXT_MODULES = [
    { id: 'ext:quick_capture', name: '一句话记录', aliases: ['一句话', '快速记录', '记一笔', '快记', 'capture'] },
    { id: 'ext:inbox', name: '待整理收件箱', aliases: ['待整理', '收件箱', '整理', 'inbox'] },
    { id: 'ext:goals', name: '目标拆解', aliases: ['目标', '目标拆解', '学习计划', '拆解', 'goal'] },
    { id: 'ext:report', name: '回顾与报告', aliases: ['复盘', '报告', '周报', '月报', '年度回顾', 'review'] },
    { id: 'ext:timeline', name: '人生时间轴', aliases: ['时间轴', '人生', '日记', '档案', 'timeline'] },
    { id: 'ext:record', name: '记一笔', aliases: ['记一笔', '随手记', '记账', '消费记录'] },
    { id: 'ext:evening_review', name: '晚间回顾', aliases: ['晚间', '晚间复盘', '回顾今天'] },
    { id: 'ext:events', name: '日程安排', aliases: ['日程', '会议', '日历', '安排', 'schedule'] },
    { id: 'ext:tomorrow', name: '看明天安排', aliases: ['明天', '明日安排', 'tomorrow'] },
    { id: 'ext:simulator', name: '人生模拟规划', aliases: ['模拟', '人生规划', '方案对比'] },
    { id: 'ext:focus', name: '专注空间', aliases: ['专注', '心流', '番茄', '计时', 'focus'] }
  ];
  var GROUP_ORDER = ['module', 'task', 'event', 'memo', 'expense', 'goal', 'focus', 'timeline', 'other'];
  var GROUP_LABEL = { module: '模块', task: '待办', event: '日程', memo: '备忘', expense: '消费', goal: '学习计划', focus: '专注记录', timeline: '历史回顾', other: '其他记录' };
  var GROUP_ICON = { module: '🧩', task: '✅', event: '📅', memo: '📝', expense: '💰', goal: '🎯', focus: '🎧', timeline: '🕰️', other: '📌' };
  var ICON_BOUNDS = [['a', '阿'], ['b', '八'], ['c', '擦'], ['d', '搭'], ['e', '蛾'], ['f', '发'], ['g', '噶'], ['h', '哈'], ['j', '击'], ['k', '喀'], ['l', '拉'], ['m', '妈'], ['n', '拿'], ['o', '哦'], ['p', '啪'], ['q', '期'], ['r', '然'], ['s', '撒'], ['t', '塌'], ['w', '挖'], ['x', '昔'], ['y', '压'], ['z', '匝']];
  var collator = null;
  try { collator = new Intl.Collator('zh-CN-u-co-pinyin'); } catch (_) {}
  var state = {
    opened: false, query: '', filter: 'all', advOpen: false, advFrom: '', advTo: '', advStatus: '',
    results: [], groups: [], parsed: null, resultScroll: 0, pendingScroll: 0, returning: false,
    lastOwner: '', timer: null, lastSearchAt: 0, histPersistTimer: null
  };

  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function ownerKey() {
    try {
      if (!localStorage.getItem(TOKEN_KEY)) return '__local__';
      return String(localStorage.getItem(EMAIL_KEY) || 'account').trim().toLowerCase() || 'account';
    } catch (_) { return '__local__'; }
  }
  function readJSON(key, fb) {
    try { var raw = localStorage.getItem(key); return raw == null ? fb : JSON.parse(raw); } catch (_) { return fb; }
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKeyOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function toDateKey(v) {
    if (!v) return '';
    var s = String(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var m = /^(\d{4}-\d{2}-\d{2})[T ]/.exec(s);
    var d = new Date(s);
    if (!isNaN(d.getTime())) {
      // 纯日期+时间字符串按本地解释；带 Z/时区偏移的按本地日期
      return dateKeyOf(d);
    }
    return m ? m[1] : '';
  }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function initialOfChar(ch) {
    if (!ch) return '';
    if (/[a-z0-9]/i.test(ch)) return ch.toLowerCase();
    if (!/[一-鿿]/.test(ch)) return '';
    if (!collator) return '';
    for (var i = 0; i < ICON_BOUNDS.length; i++) {
      if (collator.compare(ch, ICON_BOUNDS[i][1]) < 0) return i === 0 ? 'a' : ICON_BOUNDS[i - 1][0];
    }
    return 'z';
  }
  function initialsOf(text) {
    var out = '';
    var s = String(text || '');
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (/[a-z0-9]/i.test(c)) out += c.toLowerCase();
      else if (/[一-鿿]/.test(c)) out += initialOfChar(c);
    }
    return out;
  }

  /* ---------------- 日期范围解析 ---------------- */
  function parseDateRange(raw) {
    var t = String(raw || '');
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var pats = [
      { re: /最近七天|最近7天|近七天|近7天|近一周/, fn: function () { return [addDays(today, -6), today, '最近七天']; } },
      { re: /上周|上个星期|上星期/, fn: function () {
          var dow = (today.getDay() + 6) % 7; var mon = addDays(today, -dow);
          return [addDays(mon, -7), addDays(mon, -1), '上周'];
        } },
      { re: /本周|这周|这个星期|本星期/, fn: function () {
          var dow = (today.getDay() + 6) % 7; var mon = addDays(today, -dow);
          return [mon, addDays(mon, 6), '本周'];
        } },
      { re: /下周|下个星期|下星期/, fn: function () {
          var dow = (today.getDay() + 6) % 7; var mon = addDays(today, -dow + 7);
          return [mon, addDays(mon, 6), '下周'];
        } },
      { re: /上个月|上月/, fn: function () { var d = new Date(today.getFullYear(), today.getMonth() - 1, 1); return [d, new Date(today.getFullYear(), today.getMonth(), 0), '上个月']; } },
      { re: /这个月|本月/, fn: function () { return [new Date(today.getFullYear(), today.getMonth(), 1), new Date(today.getFullYear(), today.getMonth() + 1, 0), '这个月']; } },
      { re: /去年/, fn: function () { return [new Date(today.getFullYear() - 1, 0, 1), new Date(today.getFullYear() - 1, 11, 31), '去年']; } },
      { re: /今年|本年/, fn: function () { return [new Date(today.getFullYear(), 0, 1), new Date(today.getFullYear(), 11, 31), '今年']; } },
      { re: /前天/, fn: function () { return [addDays(today, -2), addDays(today, -2), '前天']; } },
      { re: /昨天|昨日/, fn: function () { return [addDays(today, -1), addDays(today, -1), '昨天']; } },
      { re: /明天|明日/, fn: function () { return [addDays(today, 1), addDays(today, 1), '明天']; } },
      { re: /后天/, fn: function () { return [addDays(today, 2), addDays(today, 2), '后天']; } },
      { re: /今天|今日/, fn: function () { return [today, today, '今天']; } }
    ];
    for (var i = 0; i < pats.length; i++) {
      if (pats[i].re.test(t)) {
        var r = pats[i].fn();
        return { from: dateKeyOf(r[0]), to: dateKeyOf(r[1]), label: r[2], matched: (t.match(pats[i].re) || [''])[0] };
      }
    }
    var m = t.match(/(\d{4})年(\d{1,2})月/);
    if (m) {
      var y = Number(m[1]), mo = Number(m[2]);
      if (mo >= 1 && mo <= 12) return { from: y + '-' + pad2(mo) + '-01', to: dateKeyOf(new Date(y, mo, 0)), label: m[0], matched: m[0] };
    }
    return null;
  }

  /* ---------------- 查询解析 ---------------- */
  function tokenVariants(tok) {
    var t = tok.toLowerCase();
    var arr = [t];
    var exact = SYN.filter(function (x) { return x[0] === t; });
    var list = exact.length ? exact : SYN.filter(function (x) { return t.indexOf(x[0]) >= 0 && x[0].length >= 2; });
    list.forEach(function (x) {
      x[1].forEach(function (v) { v = String(v).toLowerCase(); if (arr.indexOf(v) < 0) arr.push(v); });
    });
    return arr;
  }
  function parseQuery(raw) {
    var q = String(raw || '').trim();
    var parsed = { raw: q, kw: '', tokens: [], variantsByToken: [], range: null, status: null, typeKind: '', typeGroup: '', latest: false };
    // 高级条件优先（即使没有关键词也生效）
    if (state.advFrom || state.advTo) {
      parsed.range = { from: state.advFrom || '0000-01-01', to: state.advTo || '9999-12-31', label: '自定义日期' };
    }
    if (state.advStatus === 'pending' || state.advStatus === 'done') parsed.status = state.advStatus;
    if (!q) {
      if (parsed.status && !parsed.typeKind && !parsed.typeGroup) parsed.typeKind = 'task';
      return parsed;
    }
    var range = parseDateRange(q);
    if (!parsed.range) parsed.range = range;
    var work = q;
    if (range && range.matched) work = work.replace(range.matched, ' ');
    if (state.advStatus === 'pending' || state.advStatus === 'done') parsed.status = state.advStatus;
    else if (/(没做完|未完成|没完成|还没做|还没|未办)/.test(q)) parsed.status = 'pending';
    else if (/(已完成|做完了|完成了|已办)/.test(q)) parsed.status = 'done';
    work = work.replace(/没做完的?|未完成的?|没完成的?|还没做的?|还没|未办|已完成的?|做完了?|完成了?|已办/g, ' ');

    if (/(消费|花销|支出|账单|花费|餐饮|吃饭)/.test(q)) { parsed.typeKind = 'record'; parsed.typeGroup = 'expense'; }
    if (/专注/.test(q)) { parsed.typeKind = 'record'; parsed.typeGroup = 'focus'; }
    if (/(日程|安排|会议|日历)/.test(q) && !/(消费|专注|旅行)/.test(q)) { parsed.typeKind = 'event'; parsed.typeGroup = ''; }
    if (/(备忘|笔记|灵感)/.test(q) && !/旅行/.test(q)) { parsed.typeKind = 'record'; parsed.typeGroup = 'memo'; }
    if (/(待办|事项|任务)/.test(q) && !/(餐饮|消费|专注)/.test(q)) { parsed.typeKind = 'task'; parsed.typeGroup = ''; }
    if (/课表|课程表/.test(q)) { parsed.preferModule = true; }
    if (/学习计划|复习计划/.test(q)) { parsed.typeKind = 'record'; parsed.typeGroup = 'goal'; }

    // 去掉疑问/时间/状态/类型填充词，保留检索核心词
    work = work.replace(/有什么|有哪些|是什么时候|什么时候|上次|最近一次|最近|写了什么|哪些|什么|事情|记录/g, ' ');
    if (parsed.typeGroup === 'expense') work = work.replace(/消费|花费|支出|花销|账单/g, ' ');
    if (parsed.typeGroup === 'focus') work = work.replace(/专注/g, ' ');
    if (parsed.typeGroup === 'goal') work = work.replace(/学习计划|复习计划/g, ' ');
    if (parsed.typeKind === 'task') work = work.replace(/待办|事项|任务/g, ' ');
    if (parsed.typeKind === 'event') work = work.replace(/日程|安排|日历/g, ' ');
    if (parsed.typeGroup === 'memo') work = work.replace(/备忘|笔记/g, ' ');
    work = work.replace(/(上周|本周|这周|下周|这个月|本月|上个月|上月|最近七天|最近7天|今天|明天|昨天|今年|去年|事情|记录)/g, ' ');
    work = work.replace(/[的地得了着过]/g, ' ');
    work = work.replace(/[，,。；;：:？?！!「」“”"']/g, ' ').replace(/\s+/g, ' ').trim();
    parsed.kw = work;
    parsed.tokens = work ? work.split(/\s+/).filter(Boolean) : [];
    parsed.variantsByToken = parsed.tokens.map(tokenVariants);
    if (parsed.status && !parsed.tokens.length && !parsed.typeKind) { parsed.typeKind = 'task'; }
    if (!parsed.tokens.length && parsed.range && !parsed.typeKind && !parsed.typeGroup && parsed.status) parsed.typeKind = 'task';
    return parsed;
  }

  /* ---------------- 数据索引（每次按当前本机数据实时构建，避免已删除记录残留） ---------------- */
  function safeState() { return readJSON('wisdom_platform_web_v1', {}) || {}; }
  function pushTimelineItem(out, item) {
    item.searchText = (item.title + ' ' + (item.body || '') + ' ' + (item.source || '') + ' ' + (item.aliases || []).join(' ')).toLowerCase();
    item.initials = initialsOf(item.title + ' ' + (item.aliases || []).join(' '));
    out.push(item);
  }
  function buildIndex() {
    var out = [];
    var owner = ownerKey();
    // 模块
    try {
      ((window.WisdomData || window.D) && Array.isArray((window.WisdomData || window.D).MODULE_REGISTRY) ? (window.WisdomData || window.D).MODULE_REGISTRY : []).forEach(function (m) {
        pushTimelineItem(out, {
          id: m.id, kind: 'module', group: 'module', groupLabel: GROUP_LABEL.module, title: m.name,
          body: '打开「' + m.name + '」模块', date: '', source: '模块', aliases: [m.id].concat(MODULE_ALIASES[m.id] || []),
          openType: 'module', openId: m.id, icon: '🧩', sortName: m.name
        });
      });
    } catch (_) {}
    EXT_MODULES.forEach(function (m) {
      pushTimelineItem(out, {
        id: m.id, kind: 'module', group: 'module', groupLabel: GROUP_LABEL.module, title: m.name,
        body: '打开「' + m.name + '」', date: '', source: '模块', aliases: m.aliases || [],
        openType: 'ext', openId: m.id, icon: '🧩'
      });
    });
    var st = safeState();
    (Array.isArray(st.customModules) ? st.customModules : []).forEach(function (cm) {
      if (!cm || !cm.name) return;
      pushTimelineItem(out, {
        id: 'cm:' + cm.id, kind: 'module', group: 'module', groupLabel: GROUP_LABEL.module, title: cm.name,
        body: '打开自定义模块「' + cm.name + '」', date: '', source: '模块', aliases: [String(cm.id || '')],
        openType: 'customModule', openId: cm.id, icon: '🧩'
      });
    });
    // 待办（含已完成）
    (Array.isArray(st.tasks) ? st.tasks : []).forEach(function (t) {
      if (!t) return;
      var due = toDateKey(t.dueAt);
      var created = toDateKey(t.createdAt || t.updatedAt);
      pushTimelineItem(out, {
        id: String(t.id || ''), kind: 'task', group: 'task', groupLabel: GROUP_LABEL.task, title: String(t.title || '(未命名待办)'),
        body: (t.done ? '已完成' : '未完成') + (due ? (' · 截止 ' + due) : '') + (t.category ? (' · ' + (t.category === 'work' ? '工作' : (t.category === 'life' ? '生活' : '其他'))) : ''),
        date: due || created, done: !!t.done, source: '待办', aliases: [t.done ? '已完成' : '未完成', 'todo', '任务'],
        openType: 'task', openId: t.id, icon: '✅'
      });
    });
    // 日程 / 提醒
    (readJSON('wisdom_schedule_events_v1', []) || []).forEach(function (e) {
      if (!e || !e.title || e.cancelledAt) return;
      var d = toDateKey(e.startAt);
      pushTimelineItem(out, {
        id: String(e.id || ''), kind: 'event', group: 'event', groupLabel: GROUP_LABEL.event, title: String(e.title),
        body: (d || '') + ' ' + (e.startAt ? new Date(e.startAt).toTimeString().slice(0, 5) : '') + ' · 日程' + (e.reminder && e.reminder.enabled ? ' · 有提醒' : ''),
        date: d, source: '日程', aliases: ['日程', '安排', 'event', 'schedule'], openType: 'event', openId: e.id, icon: '📅',
        startsAt: e.startAt || ''
      });
    });
    (readJSON('wisdom_schedule_reminders_v1', []) || []).forEach(function (r) {
      if (!r || !r.title || r.done) return;
      var d = toDateKey(r.remindAt);
      pushTimelineItem(out, {
        id: String(r.id || ''), kind: 'event', group: 'event', groupLabel: GROUP_LABEL.event, title: String(r.title),
        body: '提醒 · ' + (r.remindAt || ''), date: d, source: '日程提醒', aliases: ['提醒', 'reminder'],
        openType: 'detail', openId: r.id, icon: '⏰', raw: r
      });
    });
    // 备忘
    (Array.isArray(st.memos) ? st.memos : []).forEach(function (m) {
      if (!m) return;
      var title = String(m.title || '').trim() || String(m.content || '').slice(0, 30) || '(无标题备忘)';
      pushTimelineItem(out, {
        id: String(m.id || ''), kind: 'record', group: 'memo', groupLabel: GROUP_LABEL.memo, title: title,
        body: String(m.content || ''), date: toDateKey(m.updatedAt || m.createdAt), source: '备忘录',
        aliases: ['备忘', '笔记', 'memo'], openType: 'memo', openId: m.id, icon: '📝', raw: m
      });
    });
    // 消费
    (readJSON('wisdom_expense_records_v1', []) || []).forEach(function (x) {
      if (!x) return;
      var amt = Number(x.amount);
      pushTimelineItem(out, {
        id: String(x.id || ''), kind: 'record', group: 'expense', groupLabel: GROUP_LABEL.expense,
        title: String(x.title || x.category || '消费') + (isFinite(amt) ? (' · ' + amt + ' ' + (x.currency || 'CNY')) : ''),
        body: [x.category, x.note, x.date].filter(Boolean).join(' · '), date: toDateKey(x.date),
        source: '消费记录', aliases: ['消费', '支出', '花销', '账单', x.category || ''].concat(x.category === '餐饮' || /饭|餐|吃/.test(x.title || '') ? ['餐饮', '吃饭', '餐', '饭'] : []),
        openType: 'detail', openId: x.id, icon: '💰', raw: x
      });
    });
    // 学习计划（目标/步骤）
    (readJSON('wisdom_goal_plans_v1', []) || []).forEach(function (p) {
      if (!p) return;
      var bodyParts = [p.summary, p.weeklyFrequency, p.currentStatus];
      (Array.isArray(p.phases) ? p.phases : []).forEach(function (ph) {
        if (!ph) return;
        bodyParts.push(ph.title, ph.milestone, ph.deliverable);
        (Array.isArray(ph.steps) ? ph.steps : []).forEach(function (s) { if (s) bodyParts.push((s.done ? '[已完成] ' : '[未完成] ') + s.title); });
      });
      pushTimelineItem(out, {
        id: String(p.id || ''), kind: 'record', group: 'goal', groupLabel: GROUP_LABEL.goal, title: String(p.title || '学习计划'),
        body: bodyParts.filter(Boolean).join(' · '), date: toDateKey(p.updatedAt || p.createdAt || p.targetDate),
        source: '目标拆解 · 学习计划', aliases: ['学习计划', '目标', '计划', 'goal', 'study', '复习计划'],
        openType: 'goal', openId: p.id, icon: '🎯', raw: p
      });
    });
    // 专注记录
    (readJSON('wisdom_focus_records_v1', []) || []).forEach(function (r) {
      if (!r) return;
      if (r.taskOwner && r.taskOwner !== owner) return; // 不跨账号展示
      var label = r.label || r.taskTitle || '专注';
      var mins = Number(r.actualMinutes || r.minutes || 0);
      var d = toDateKey(r.date || r.startAt || r.createdAt);
      pushTimelineItem(out, {
        id: String(r.id || ''), kind: 'record', group: 'focus', groupLabel: GROUP_LABEL.focus,
        title: String(label) + (mins ? (' · ' + mins + ' 分钟') : ''),
        body: '专注' + (mins ? (' ' + mins + ' 分钟') : '') + (r.taskTitle ? (' · 关联待办：' + r.taskTitle) : '') + (r.note ? (' · ' + r.note) : ''),
        date: d, source: '专注记录', aliases: ['专注', 'focus', '番茄', '自习'], openType: 'focus', openId: r.id, icon: '🎧', raw: r
      });
    });
    // 历史回顾 / 时间轴
    (readJSON('wisdom_timeline_events_v1', []) || []).forEach(function (e) {
      if (!e || !e.title) return;
      var isReview = e.type === 'review' || /回顾|复盘|review/i.test(String(e.source || '') + String(e.type || ''));
      pushTimelineItem(out, {
        id: String(e.id || ''), kind: 'record', group: 'timeline', groupLabel: GROUP_LABEL.timeline, title: String(e.title),
        body: String(e.content || ''), date: toDateKey(e.date), source: isReview ? '晚间回顾 / 历史回顾' : '人生时间轴',
        aliases: ['时间轴', '回顾', '复盘', '历史', 'timeline', 'review'], openType: 'timeline', openId: e.id, icon: '🕰️', raw: e
      });
    });
    // 其他已授权本机记录：运动/饮食/睡眠/心情/自定义模块记录
    try {
      var todayTitle = function (k) { return String(k || ''); };
      Object.keys(st.sports && st.sports.logs ? st.sports.logs : {}).forEach(function (dk) {
        var lg = st.sports.logs[dk]; if (!lg) return;
        pushTimelineItem(out, { id: 'sport:' + dk, kind: 'record', group: 'other', groupLabel: GROUP_LABEL.other, title: '运动 · ' + (lg.activity || '运动'), body: [lg.minutes ? lg.minutes + ' 分钟' : '', lg.note || ''].filter(Boolean).join(' · '), date: dk, source: '运动记录', aliases: ['运动', '健身', '锻炼', 'sport'], openType: 'detail', openId: 'sport:' + dk, icon: '🏃', raw: lg });
      });
      Object.keys(st.meals && st.meals.logs ? st.meals.logs : {}).forEach(function (dk) {
        var lg = st.meals.logs[dk]; if (!lg || (!lg.note && !lg.breakfast && !lg.lunch && !lg.dinner)) return;
        pushTimelineItem(out, { id: 'meal:' + dk, kind: 'record', group: 'other', groupLabel: GROUP_LABEL.other, title: '饮食记录 · ' + dk, body: lg.note || [lg.breakfast ? '早餐' : '', lg.lunch ? '午餐' : '', lg.dinner ? '晚餐' : ''].join(' '), date: dk, source: '饮食记录', aliases: ['饮食', '吃饭', '三餐', 'meal'], openType: 'detail', openId: 'meal:' + dk, icon: '🍱', raw: lg });
      });
      Object.keys(st.sleep && st.sleep.logs ? st.sleep.logs : {}).forEach(function (dk) {
        var lg = st.sleep.logs[dk]; if (!lg) return;
        pushTimelineItem(out, { id: 'sleep:' + dk, kind: 'record', group: 'other', groupLabel: GROUP_LABEL.other, title: '睡眠记录 · ' + (lg.hours != null ? lg.hours + ' 小时' : dk), body: lg.note || '', date: dk, source: '睡眠记录', aliases: ['睡眠', '睡觉', '作息', 'sleep'], openType: 'detail', openId: 'sleep:' + dk, icon: '😴', raw: lg });
      });
      Object.keys(st.moods && typeof st.moods === 'object' ? st.moods : {}).forEach(function (dk) {
        var mk = st.moods[dk];
        pushTimelineItem(out, { id: 'mood:' + dk, kind: 'record', group: 'other', groupLabel: GROUP_LABEL.other, title: '心情 · ' + ({ calm: '平静', energy: '元气', focus: '专注', sleepy: '犯困', low: '低落' }[mk] || mk), body: '', date: dk, source: '心情记录', aliases: ['心情', '情绪', 'mood'], openType: 'detail', openId: 'mood:' + dk, icon: '😊', raw: { mood: mk } });
      });
      (Array.isArray(st.customModules) ? st.customModules : []).forEach(function (cm) {
        if (!cm || !cm.records) return;
        Object.keys(cm.records).forEach(function (dk) {
          var rec = cm.records[dk]; if (!rec) return;
          var txt = typeof rec === 'string' ? rec : (rec.text || rec.note || '');
          pushTimelineItem(out, { id: 'cmrec:' + cm.id + ':' + dk, kind: 'record', group: 'other', groupLabel: GROUP_LABEL.other, title: (cm.name || '模块') + ' · ' + dk, body: txt, date: dk, source: cm.name || '自定义模块', aliases: [cm.name || ''], openType: 'customModule', openId: cm.id, icon: '📌', raw: rec });
        });
      });
    } catch (_) {}
    return out;
  }

  /* ---------------- 匹配与排序 ---------------- */
  function matchToken(item, tok, variants) {
    if (!tok) return true;
    if (item.searchText.indexOf(tok) >= 0) return true;
    for (var i = 0; i < variants.length; i++) {
      if (variants[i] !== tok && item.searchText.indexOf(variants[i]) >= 0) return true;
    }
    if (/^[a-z0-9]{2,12}$/.test(tok) && item.initials && item.initials.indexOf(tok) >= 0) return true;
    return false;
  }
  function itemMatches(item, parsed, filter) {
    if (filter === 'module' && item.kind !== 'module') return false;
    if (filter === 'record' && item.kind !== 'record') return false;
    if (filter === 'task' && item.kind !== 'task') return false;
    if (filter === 'event' && item.kind !== 'event') return false;
    if (parsed.typeKind && item.kind !== parsed.typeKind) return false;
    if (parsed.typeGroup && item.group !== parsed.typeGroup) return false;
    if (parsed.status) {
      if (item.kind !== 'task') return false;
      if (parsed.status === 'pending' && item.done) return false;
      if (parsed.status === 'done' && !item.done) return false;
    }
    if (parsed.range) {
      if (item.kind === 'module') return false;
      if (!item.date) return false;
      if (item.date < parsed.range.from || item.date > parsed.range.to) return false;
    }
    if (!parsed.tokens.length) {
      // 无关键词时：有时间/状态/类型意图才返回；否则全部显示（按最近排序）
      return true;
    }
    for (var i = 0; i < parsed.tokens.length; i++) {
      if (!matchToken(item, parsed.tokens[i], parsed.variantsByToken[i])) return false;
    }
    return true;
  }
  function highlightSnippet(item, parsed) {
    var body = String(item.body || '');
    var title = String(item.title || '');
    var needles = [];
    parsed.tokens.forEach(function (t, i) { needles = needles.concat([t], parsed.variantsByToken[i] || []); });
    needles = needles.filter(Boolean).sort(function (a, b) { return b.length - a.length; });
    var hay = body || title;
    var idx = -1, needle = '';
    for (var i = 0; i < needles.length; i++) {
      var p = hay.toLowerCase().indexOf(needles[i]);
      if (p >= 0) { idx = p; needle = needles[i]; break; }
    }
    if (idx < 0) return esc(body.slice(0, 80));
    var start = Math.max(0, idx - 16);
    var end = Math.min(hay.length, idx + needle.length + 40);
    var before = hay.slice(start, idx);
    var hit = hay.slice(idx, idx + needle.length);
    var after = hay.slice(idx + needle.length, end);
    return (start > 0 ? '…' : '') + esc(before) + '<mark>' + esc(hit) + '</mark>' + esc(after) + (end < hay.length ? '…' : '');
  }
  function runSearch(raw, opts) {
    opts = opts || {};
    var t0 = performance.now();
    var owner = ownerKey();
    if (state.lastOwner && owner !== state.lastOwner) {
      // 账号切换：不保留旧账号的搜索状态/结果
      state.query = ''; state.results = []; state.groups = []; state.resultScroll = 0; state.pendingScroll = 0; state.returning = false;
      var inp0 = document.getElementById('cmd-input');
      if (inp0) inp0.value = '';
    }
    state.lastOwner = owner;
    var parsed = parseQuery(raw);
    var index = buildIndex();
    var filter = opts.filter || state.filter || 'all';
    var hits = index.filter(function (it) { return itemMatches(it, parsed, filter); });
    // 排序：模块优先（尤其搜索课表），其余按日期倒序；同日期保持索引顺序
    hits.sort(function (a, b) {
      if (parsed.preferModule) {
        var am = a.kind === 'module' ? 0 : 1, bm = b.kind === 'module' ? 0 : 1;
        if (am !== bm) return am - bm;
      }
      if (a.kind === 'module' || b.kind === 'module') {
        if (a.kind === 'module' && b.kind !== 'module') return parsed.tokens.length ? -1 : 1;
        if (b.kind === 'module' && a.kind !== 'module') return parsed.tokens.length ? 1 : -1;
        return 0;
      }
      if (a.date && b.date && a.date !== b.date) return b.date.localeCompare(a.date);
      if (a.date && !b.date) return -1;
      if (!a.date && b.date) return 1;
      return 0;
    });
    var groupsMap = {};
    hits.forEach(function (it) {
      if (!groupsMap[it.group]) groupsMap[it.group] = [];
      groupsMap[it.group].push(it);
    });
    var groups = [];
    GROUP_ORDER.forEach(function (g) {
      if (!groupsMap[g] || !groupsMap[g].length) return;
      var list = groupsMap[g];
      var total = list.length;
      groups.push({ group: g, label: GROUP_LABEL[g], icon: GROUP_ICON[g], total: total, items: list.slice(0, 30) });
    });
    var flat = [];
    groups.forEach(function (g) { g.items.forEach(function (it) { flat.push(it); }); });
    state.query = raw;
    state.parsed = parsed;
    state.groups = groups;
    state.results = flat;
    state.totalHits = hits.length;
    state.indexCount = index.length;
    state.lastSearchAt = performance.now() - t0;
    return { parsed: parsed, groups: groups, total: hits.length, flat: flat, ms: state.lastSearchAt, indexCount: index.length, owner: owner };
  }

  /* ---------------- 搜索历史（按账号隔离，过滤敏感内容） ---------------- */
  function histEnabled() { try { return localStorage.getItem(HIST_ENABLED_KEY) !== '0'; } catch (_) { return true; } }
  function readHistAll() {
    var o = readJSON(HIST_KEY, null);
    if (!o || o.version !== 1 || !o.byOwner || typeof o.byOwner !== 'object') return { version: 1, byOwner: {} };
    return o;
  }
  function readHist() {
    var arr = readHistAll().byOwner[ownerKey()];
    return Array.isArray(arr) ? arr.slice() : [];
  }
  function writeHist(arr) {
    var all = readHistAll();
    all.byOwner[ownerKey()] = arr.slice(0, 20);
    try { localStorage.setItem(HIST_KEY, JSON.stringify(all)); } catch (_) {}
  }
  function isSensitive(q) { return SENSITIVE_RE.test(String(q || '')); }
  function addHist(q) {
    q = String(q || '').trim();
    if (!q || q.length < 2 || !histEnabled() || isSensitive(q)) return;
    var arr = readHist().filter(function (x) { return x && x.q !== q && !isSensitive(x.q); });
    arr.unshift({ q: q.slice(0, 80), at: Date.now() });
    writeHist(arr);
  }
  function renderHistoryHtml() {
    var enabled = histEnabled();
    var arr = readHist().filter(function (x) { return x && x.q && !isSensitive(x.q); });
    var chips = arr.map(function (x, i) {
      return '<span class="wr-gs-hist-chip"><button type="button" class="wr-gs-hist-q" data-gs-hist="' + esc(x.q) + '">' + esc(x.q) + '</button>' +
        '<button type="button" class="wr-gs-hist-del" data-gs-hist-del="' + i + '" aria-label="删除这条搜索历史">×</button></span>';
    }).join('');
    return '<div class="wr-gs-history" id="wr-gs-history">' +
      '<div class="wr-gs-history-head"><span>搜索历史</span>' +
        '<span class="wr-gs-history-btns">' +
          '<button type="button" class="wr-qc-link-btn" id="wr-gs-history-toggle">' + (enabled ? '关闭记录' : '开启记录') + '</button>' +
          '<button type="button" class="wr-qc-link-btn danger" id="wr-gs-history-clear"' + (!arr.length ? ' disabled' : '') + '>清空历史</button>' +
        '</span></div>' +
      (enabled
        ? (arr.length ? '<div class="wr-gs-hist-chips">' + chips + '</div>' : '<div class="wr-gs-history-empty">还没有搜索历史；搜索过的关键词会出现在这里（敏感内容不会记录，也不会进入建议）。</div>')
        : '<div class="wr-gs-history-empty">已关闭搜索历史记录；不会保存新的关键词，也不显示建议。</div>') +
      '<div class="wr-gs-examples"><span>试试：</span>' +
        ['上周未完成', '这个月的餐饮消费', '明天有什么安排', '最近七天的专注记录', '课表'].map(function (ex) {
          return '<button type="button" class="wr-gs-example" data-gs-example="' + esc(ex) + '">' + esc(ex) + '</button>';
        }).join('') +
      '</div>' +
    '</div>';
  }

  /* ---------------- UI ---------------- */
  function ensureUi() {
    var box = document.querySelector('#cmd-backdrop .cmd-box');
    if (!box) return null;
    if (box.getAttribute('data-gs-built') === '1') return box;
    box.classList.add('wr-gs-box');
    box.setAttribute('data-gs-built', '1');
    box.innerHTML =
      '<div class="cmd-input-row">' +
        '<svg class="ico cmd-search-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
        '<input type="text" id="cmd-input" placeholder="搜索模块、待办、日程、消费、学习、专注与回顾…" autocomplete="off" aria-label="全局搜索" />' +
        '<kbd class="kbd">ESC</kbd>' +
      '</div>' +
      '<div class="wr-gs-toolbar" role="group" aria-label="搜索类型筛选">' +
        '<button type="button" class="wr-gs-filter active" data-gs-filter="all">全部</button>' +
        '<button type="button" class="wr-gs-filter" data-gs-filter="module">模块</button>' +
        '<button type="button" class="wr-gs-filter" data-gs-filter="record">记录</button>' +
        '<button type="button" class="wr-gs-filter" data-gs-filter="task">待办</button>' +
        '<button type="button" class="wr-gs-filter" data-gs-filter="event">日程</button>' +
        '<button type="button" class="wr-qc-link-btn wr-gs-adv-toggle" id="wr-gs-adv-toggle" aria-expanded="false">高级筛选 ▾</button>' +
      '</div>' +
      '<div class="wr-gs-adv hidden" id="wr-gs-adv">' +
        '<label>日期从 <input type="date" id="wr-gs-date-from" aria-label="开始日期"></label>' +
        '<label>到 <input type="date" id="wr-gs-date-to" aria-label="结束日期"></label>' +
        '<label>状态 <select id="wr-gs-status" aria-label="完成状态"><option value="">全部</option><option value="pending">未完成</option><option value="done">已完成</option></select></label>' +
        '<button type="button" class="wr-qc-link-btn" id="wr-gs-adv-reset">重置条件</button>' +
      '</div>' +
      '<div class="wr-gs-meta" id="wr-gs-meta" aria-live="polite"></div>' +
      '<div class="cmd-list wr-gs-results" id="cmd-list"></div>';
    var input = $('#cmd-input', box);
    input.addEventListener('input', function () {
      state.query = input.value;
      clearTimeout(state.timer);
      state.timer = setTimeout(function () {
        doRender();
        if (String(state.query || '').trim().length >= 2) addHist(state.query);
      }, 110);
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault(); e.stopPropagation();
        if (state.results.length) {
          if (String(state.query || '').trim()) addHist(state.query);
          locateResult(state.results[0]);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation(); closeGlobalSearch();
      }
    });
    box.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var fb = t.closest('[data-gs-filter]');
      if (fb) {
        state.filter = fb.getAttribute('data-gs-filter') || 'all';
        box.querySelectorAll('[data-gs-filter]').forEach(function (b) { b.classList.toggle('active', b === fb); });
        doRender();
        return;
      }
      if (t.closest('#wr-gs-adv-toggle')) {
        state.advOpen = !state.advOpen;
        var adv = $('#wr-gs-adv', box); if (adv) adv.classList.toggle('hidden', !state.advOpen);
        var tg = $('#wr-gs-adv-toggle', box); if (tg) { tg.setAttribute('aria-expanded', state.advOpen ? 'true' : 'false'); tg.textContent = state.advOpen ? '高级筛选 ▴' : '高级筛选 ▾'; }
        return;
      }
      if (t.closest('#wr-gs-adv-reset')) {
        state.advFrom = ''; state.advTo = ''; state.advStatus = '';
        var f = $('#wr-gs-date-from', box), to = $('#wr-gs-date-to', box), st = $('#wr-gs-status', box);
        if (f) f.value = ''; if (to) to.value = ''; if (st) st.value = '';
        doRender(); return;
      }
      if (t.closest('#wr-gs-history-toggle')) {
        try { localStorage.setItem(HIST_ENABLED_KEY, histEnabled() ? '0' : '1'); } catch (_) {}
        doRender(); return;
      }
      if (t.closest('#wr-gs-history-clear')) {
        writeHist([]); doRender(); return;
      }
      var hd = t.closest('[data-gs-hist-del]');
      if (hd) {
        var idx = Number(hd.getAttribute('data-gs-hist-del'));
        var arr = readHist(); arr.splice(idx, 1); writeHist(arr); doRender(); return;
      }
      var hq = t.closest('[data-gs-hist]');
      if (hq) { input.value = hq.getAttribute('data-gs-hist') || ''; state.query = input.value; doRender(); input.focus(); return; }
      var ex = t.closest('[data-gs-example]');
      if (ex) { input.value = ex.getAttribute('data-gs-example') || ''; state.query = input.value; doRender(); input.focus(); return; }
      var res = t.closest('[data-gs-idx]');
      if (res) {
        var item = state.results[Number(res.getAttribute('data-gs-idx'))];
        if (item) { addHist(state.query); locateResult(item); }
        return;
      }
    });
    box.addEventListener('change', function (e) {
      var t = e.target;
      if (!t) return;
      if (t.id === 'wr-gs-date-from') { state.advFrom = t.value; doRender(); }
      else if (t.id === 'wr-gs-date-to') { state.advTo = t.value; doRender(); }
      else if (t.id === 'wr-gs-status') { state.advStatus = t.value; doRender(); }
    });
    return box;
  }
  function doRender() {
    var box = document.querySelector('#cmd-backdrop .cmd-box');
    if (!box) return;
    var input = $('#cmd-input', box);
    var list = $('#cmd-list', box);
    var meta = $('#wr-gs-meta', box);
    var q = input ? input.value : state.query;
    state.query = q;
    if (!String(q || '').trim() && !state.advFrom && !state.advTo && !state.advStatus) {
      if (meta) meta.innerHTML = '';
      if (list) list.innerHTML = renderHistoryHtml();
      state.results = []; state.groups = [];
      return;
    }
    var res = runSearch(q);
    var parsed = res.parsed;
    var bits = [];
    if (parsed.range) bits.push('日期：' + parsed.range.label + (parsed.range.from === parsed.range.to ? '' : (' ' + parsed.range.from + '~' + parsed.range.to)));
    if (parsed.status) bits.push('状态：' + (parsed.status === 'pending' ? '未完成' : '已完成'));
    if (parsed.typeGroup) bits.push('类型：' + (GROUP_LABEL[parsed.typeGroup] || parsed.typeGroup));
    if (parsed.kw) bits.push('关键词：' + parsed.kw + (parsed.variantsByToken.some(function (v) { return v.length > 1; }) ? '' : ''));
    if (meta) meta.innerHTML = '<span>找到 ' + res.total + ' 条' + (res.total > res.flat.length ? ('（显示前 ' + res.flat.length + ' 条）') : '') + '</span>' + (bits.length ? '<span class="wr-gs-parsed">' + esc(bits.join(' · ')) + '</span>' : '') + '<span class="wr-gs-ms" title="本地检索耗时">' + (Math.round(res.ms * 10) / 10) + 'ms</span>';
    if (!res.groups.length) {
      list.innerHTML = '<div class="wr-gs-empty" id="wr-gs-empty"><div>没有找到匹配的记录</div><div class="wr-gs-empty-sub">可以换个关键词、减少筛选条件；本地无结果时不会发起网络请求。</div>' +
        '<button type="button" class="glass-btn accent wr-loop-small-btn" data-gs-open-capture="1">用「记一笔」记录这件事</button></div>';
      return;
    }
    var idx = 0;
    var html = res.groups.map(function (g) {
      var itemsHtml = g.items.map(function (it) {
        var myIdx = idx++;
        var dateTxt = it.date || (it.kind === 'module' ? '模块入口' : '');
        return '<button type="button" class="cmd-item wr-gs-result" data-gs-idx="' + myIdx + '" data-gs-group="' + esc(g.group) + '">' +
          '<span class="wr-gs-ico" aria-hidden="true">' + (it.icon || g.icon || '📌') + '</span>' +
          '<span class="wr-gs-main">' +
            '<span class="wr-gs-title">' + esc(it.title) + '</span>' +
            '<span class="wr-gs-sub">' + esc(dateTxt) + ' · 来源：' + esc(it.source || g.label) + '</span>' +
            '<span class="wr-gs-snippet">' + highlightSnippet(it, parsed) + '</span>' +
          '</span>' +
        '</button>';
      }).join('');
      return '<section class="wr-gs-group" data-group="' + esc(g.group) + '">' +
        '<div class="wr-gs-group-title">' + g.icon + ' ' + esc(g.label) + ' <span class="wr-gs-count">' + g.total + '</span>' + (g.total > g.items.length ? '<span class="wr-gs-more">仅显示前 ' + g.items.length + ' 条</span>' : '') + '</div>' +
        itemsHtml +
      '</section>';
    }).join('');
    list.innerHTML = html;
  }

  function openGlobalSearch(opts) {
    opts = opts || {};
    var bd = document.getElementById('cmd-backdrop');
    if (!bd) return;
    ensureUi();
    bd.classList.remove('hidden');
    state.opened = true;
    hideReturnChip();
    var box = bd.querySelector('.cmd-box');
    var input = box.querySelector('#cmd-input');
    // 账号切换时刷新状态
    if (state.lastOwner && state.lastOwner !== ownerKey()) { state.query = ''; state.resultScroll = 0; state.pendingScroll = 0; state.lastOwner = ownerKey(); }
    if (!opts.fresh) input.value = state.query || '';
    else { input.value = ''; state.query = ''; state.resultScroll = 0; state.pendingScroll = 0; }
    doRender();
    var list = $('#cmd-list', box);
    var y = state.pendingScroll || state.resultScroll || 0;
    state.pendingScroll = 0;
    if (list && y) { try { list.scrollTop = y; } catch (_) {} }
    setTimeout(function () { try { input.focus(); if (state.query) input.setSelectionRange(input.value.length, input.value.length); } catch (_) {} }, 20);
  }
  function closeGlobalSearch() {
    var bd = document.getElementById('cmd-backdrop');
    if (!bd) return;
    var list = document.querySelector('#cmd-list');
    if (list) state.resultScroll = list.scrollTop || 0;
    var input = document.getElementById('cmd-input');
    if (input) state.query = input.value;
    clearTimeout(state.timer);
    bd.classList.add('hidden');
    state.opened = false;
    if (state.returning && state.query) showReturnChip();
  }

  /* ---------------- 定位与返回 ---------------- */
  function showReturnChip() {
    var chip = document.getElementById('wr-gs-return');
    if (!chip) {
      chip = document.createElement('button');
      chip.type = 'button'; chip.id = 'wr-gs-return'; chip.className = 'wr-gs-return';
      chip.addEventListener('click', function () {
        try {
          var mc = document.getElementById('modal-close-btn'); if (mc && document.querySelector('#modal-backdrop:not(.hidden)')) mc.click();
          document.querySelectorAll('.wr-auth-close, .wr-gs-detail-x').forEach(function (b) { var m = b.closest('.wr-auth-mask'); if (m) b.click(); });
          var sm = document.getElementById('wr-schedule-mask'); if (sm) { var sc = sm.querySelector('[data-sched-close], .wr-auth-close'); if (sc) sc.click(); }
        } catch (_) {}
        state.pendingScroll = state.resultScroll || 0;
        openGlobalSearch();
      });
      document.body.appendChild(chip);
    }
    chip.textContent = '↩ 返回搜索：' + String(state.query || '').slice(0, 24);
    chip.classList.remove('hidden');
  }
  function hideReturnChip() { var c = document.getElementById('wr-gs-return'); if (c) c.classList.add('hidden'); }
  function highlightInModal(text) {
    if (!text) return;
    setTimeout(function () {
      try {
        var root = document.getElementById('modal-body') || document.querySelector('.wr-auth-mask');
        if (!root) return;
        var nodes = root.querySelectorAll('div, p, strong, button, li');
        for (var i = 0; i < nodes.length; i++) {
          var el = nodes[i];
          if (el.children.length === 0 && (el.textContent || '').indexOf(String(text).slice(0, 18)) >= 0) {
            el.classList.add('wr-gs-hit'); try { el.scrollIntoView({ block: 'center' }); } catch (_) {}
            break;
          }
        }
      } catch (_) {}
    }, 140);
  }
  function detailModal(item) {
    var old = document.getElementById('wr-gs-detail-mask'); if (old) old.remove();
    var mask = document.createElement('div');
    mask.id = 'wr-gs-detail-mask'; mask.className = 'wr-auth-mask';
    var raw = item.raw || {};
    var extra = '';
    if (raw.amount != null) extra += '<div><b>金额：</b>' + esc(raw.amount) + ' ' + esc(raw.currency || 'CNY') + '</div>';
    if (raw.category) extra += '<div><b>分类：</b>' + esc(raw.category) + '</div>';
    if (raw.remindAt) extra += '<div><b>提醒时间：</b>' + esc(raw.remindAt) + '</div>';
    if (raw.date) extra += '<div><b>日期：</b>' + esc(raw.date) + '</div>';
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-gs-detail-card" role="dialog" aria-modal="true" aria-label="记录详情">' +
      '<div class="wr-auth-head"><div><div class="wr-auth-title">' + esc(item.title) + '</div><div class="wr-auth-sub">来源：' + esc(item.source || '') + (item.date ? (' · ' + esc(item.date)) : '') + '</div></div>' +
      '<button type="button" class="wr-auth-close wr-gs-detail-x" aria-label="关闭记录详情">×</button></div>' +
      '<div class="wr-gs-detail-body">' + (item.body ? '<div class="wr-gs-detail-text">' + esc(item.body) + '</div>' : '') + extra + '</div>' +
      '<div class="wr-gs-detail-actions"><button type="button" class="glass-btn accent" id="wr-gs-detail-ok">知道了</button></div>' +
    '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', function (e) {
      if (e.target === mask || e.target.closest('.wr-gs-detail-x') || e.target.closest('#wr-gs-detail-ok')) { mask.remove(); }
    });
  }
  function locateResult(item) {
    if (!item) return;
    state.returning = true;
    var list = document.querySelector('#cmd-list');
    if (list) state.resultScroll = list.scrollTop || 0;
    state.pendingScroll = state.resultScroll;
    closeGlobalSearch();
    showReturnChip();
    var b = window.__wrWorkbenchBridge || {};
    var ty = item.openType;
    try {
      if (ty === 'module') {
        if (window.__wrOpenModule && window.__wrOpenModule(item.openId)) return;
      } else if (ty === 'ext') {
        var id = item.openId;
        if (id === 'ext:focus' && b.openFocus) { b.openFocus(); return; }
        if (id === 'ext:goals' && b.openGoals) { b.openGoals(); return; }
        if (id === 'ext:timeline' && b.openTimeline) { b.openTimeline(); return; }
        if (id === 'ext:report' && b.openReport) { b.openReport(); return; }
        if (id === 'ext:events' && b.openSchedule) { b.openSchedule(); return; }
        if (id === 'ext:tomorrow' && b.openTomorrow) { b.openTomorrow(); return; }
        if (id === 'ext:evening_review' && b.openEveningReview) { b.openEveningReview(); return; }
        if (id === 'ext:simulator' && b.openSimulator) { b.openSimulator(); return; }
        if (id === 'ext:inbox' && window.__wrOpenInbox) { window.__wrOpenInbox(); return; }
        if (id === 'ext:quick_capture' || id === 'ext:record') { if (window.__wrOpenQuickCapture) { window.__wrOpenQuickCapture(); return; } }
      } else if (ty === 'customModule') {
        if (window.__wrOpenModule && window.__wrOpenModule(item.openId)) return;
      } else if (ty === 'task') {
        if (window.__wrTasksApi && window.__wrTasksApi.openTask) { window.__wrTasksApi.openTask(item.openId); highlightInModal(item.title); return; }
      } else if (ty === 'event') {
        if (window.__wrScheduleApi && window.__wrScheduleApi.open) { window.__wrScheduleApi.open(item.openId); return; }
      } else if (ty === 'memo') {
        if (window.__wrOpenModule && window.__wrOpenModule('memo')) { highlightInModal(item.title); return; }
      } else if (ty === 'goal') {
        if (b.openGoals) { b.openGoals(); highlightInModal(item.title); return; }
      } else if (ty === 'focus') {
        var dock = document.querySelector('.dock-item[data-tab="review"]');
        if (dock) dock.click();
        setTimeout(function () {
          try {
            var ok = window.__wrReviewBridge && window.__wrReviewBridge.locateRecord && window.__wrReviewBridge.locateRecord('focus', item.openId, null);
            if (!ok) detailModal(item);
          } catch (_) { detailModal(item); }
        }, 420);
        return;
      } else if (ty === 'timeline') {
        if (window.__wrReviewBridge && window.__wrReviewBridge.locateRecord) {
          if (window.__wrReviewBridge.locateRecord('timeline', item.openId, null)) return;
        }
        if (b.openTimeline) { b.openTimeline(); return; }
      }
    } catch (_) {}
    detailModal(item);
  }

  /* ---------------- 全局入口与生命周期 ---------------- */
  window.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('#open-cmd-btn')) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      openGlobalSearch();
      return;
    }
    if (t.closest('#wr-gs-open-capture')) {
      e.preventDefault(); closeGlobalSearch();
      try { if (window.__wrOpenQuickCapture) window.__wrOpenQuickCapture(); } catch (_) {}
      return;
    }
    if (t.id === 'cmd-backdrop') { closeGlobalSearch(); return; }
  }, true);
  window.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
      e.preventDefault();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      openGlobalSearch();
      return;
    }
    if ((e.key === 'Escape' || e.key === 'Esc') && state.opened) {
      e.preventDefault();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      closeGlobalSearch();
    }
  }, true);
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.closest && t.closest('[data-gs-open-capture]')) {
      closeGlobalSearch();
      try { if (window.__wrOpenQuickCapture) window.__wrOpenQuickCapture(); } catch (_) {}
    }
  });
  // 监听其他弹层关闭（不侵入）：点击返回搜索按钮由按钮自身处理
  window.addEventListener('wr:search-refresh', function () { if (state.opened) doRender(); });

  window.__wrSearchBridge = {
    open: openGlobalSearch, close: closeGlobalSearch,
    search: function (q, opts) { return runSearch(q, opts || {}); },
    setFilter: function (f) { state.filter = f; if (state.opened) doRender(); },
    setAdvanced: function (o) { o = o || {}; if ('from' in o) state.advFrom = o.from || ''; if ('to' in o) state.advTo = o.to || ''; if ('status' in o) state.advStatus = o.status || ''; if (state.opened) doRender(); },
    state: function () { return { opened: state.opened, query: state.query, filter: state.filter, total: state.totalHits || 0, groups: state.groups.map(function (g) { return { group: g.group, total: g.total }; }), ms: state.lastSearchAt, indexCount: state.indexCount || 0, owner: ownerKey(), returning: state.returning, resultScroll: state.resultScroll }; },
    history: function () { return { enabled: histEnabled(), items: readHist() }; },
    clearHistory: function () { writeHist([]); if (state.opened) doRender(); },
    toggleHistory: function (on) { try { localStorage.setItem(HIST_ENABLED_KEY, on ? '1' : '0'); } catch (_) {} if (state.opened) doRender(); },
    debug: function () { return { owner: ownerKey(), groups: state.groups.map(function (g) { return { group: g.group, items: g.items.map(function (x) { return { title: x.title, date: x.date, source: x.source }; }) }; }), parsed: state.parsed ? { kw: state.parsed.kw, tokens: state.parsed.tokens, range: state.parsed.range, status: state.parsed.status, group: state.parsed.typeGroup } : null, ms: state.lastSearchAt }; }
  };
})();
