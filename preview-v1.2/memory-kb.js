/* ==========================================================================
   task-026 · 小智长期记忆与个人知识库
   - 在现有记忆/暂停体系上扩展（沿用 wisdom_memory_paused_v1 与 state.memoryPaused）
   - 分类、搜索、筛选、手动新增/编辑/删除/暂停/有效期/清空/导出
   - 对话：记住… / 以后… / 忘掉…；冲突展示更新选择，不静默覆盖
   - 行为推测只作为候选记忆，需用户确认；敏感/健康/心理不做自动推断
   - 记忆按账号严格隔离；删除写入墓碑，不从缓存恢复
   ========================================================================== */
(function () {
  'use strict';
  var KB_KEY = 'wisdom_memory_kb_v1';
  var PAUSED_KEY = 'wisdom_memory_paused_v1';
  var TOKEN_KEY = 'wisdom_auth_token_v1';
  var EMAIL_KEY = 'wisdom_auth_email_v1';
  var CATS = [
    { key: 'basic_info', label: '基础信息' },
    { key: 'interest', label: '兴趣爱好' },
    { key: 'food', label: '饮食偏好' },
    { key: 'study_goal', label: '学习目标' },
    { key: 'work_habit', label: '工作习惯' },
    { key: 'routine', label: '作息偏好' },
    { key: 'long_plan', label: '长期计划' },
    { key: 'style', label: '交流风格' },
    { key: 'important', label: '主动指定的重要信息' }
  ];
  var CAT_LABEL = {};
  CATS.forEach(function (c) { CAT_LABEL[c.key] = c.label; });
  var SENSITIVE_RE = /(疾病|抑郁|焦虑|心理|医院|医生|诊断|服药|用药|药物|过敏|怀孕|生理期|经期|银行卡|密码|身份证|手机号|住址|家庭住址|工资|收入|负债|贷款)/;
  var modalState = { search: '', cat: '', editingId: '', addOpen: false, clearConfirm: false, notice: '' };
  var whyObserver = null;

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }
  function nowIso() { return new Date().toISOString(); }
  function ownerKey() {
    try {
      if (!localStorage.getItem(TOKEN_KEY)) return '__local__';
      return String(localStorage.getItem(EMAIL_KEY) || 'account').trim().toLowerCase() || 'account';
    } catch (_) { return '__local__'; }
  }
  function getLoggedIn() { try { return !!localStorage.getItem(TOKEN_KEY); } catch (_) { return false; } }
  function readAll() {
    try {
      var o = JSON.parse(localStorage.getItem(KB_KEY) || 'null');
      if (!o || o.version !== 1 || !o.byOwner || typeof o.byOwner !== 'object') return { version: 1, byOwner: {} };
      return o;
    } catch (_) { return { version: 1, byOwner: {} }; }
  }
  function writeAll(o) {
    try { localStorage.setItem(KB_KEY, JSON.stringify(o)); } catch (_) {}
    try { window.dispatchEvent(new CustomEvent('wr:memory-changed')); } catch (_) {}
    if (document.getElementById('wr-memory-mask')) renderModal();
  }
  function bucket(o, create) {
    o = o || readAll();
    var k = ownerKey();
    if (!o.byOwner[k]) {
      if (!create) return { items: [], candidates: [], conflicts: [], suppressed: {}, cleared: false };
      o.byOwner[k] = { items: [], candidates: [], conflicts: [], suppressed: {}, cleared: false, updatedAt: nowIso() };
    }
    var b = o.byOwner[k];
    if (!Array.isArray(b.items)) b.items = [];
    if (!Array.isArray(b.candidates)) b.candidates = [];
    if (!Array.isArray(b.conflicts)) b.conflicts = [];
    if (!b.suppressed || typeof b.suppressed !== 'object') b.suppressed = {};
    return b;
  }
  function isPaused() {
    try {
      var v = localStorage.getItem(PAUSED_KEY);
      if (v === '1') return true;
      if (v === '0') return false;
      var st = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}');
      return st && st.memoryPaused === true;
    } catch (_) { return false; }
  }
  function setPaused(paused) {
    paused = !!paused;
    try { localStorage.setItem(PAUSED_KEY, paused ? '1' : '0'); } catch (_) {}
    try {
      var st = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}') || {};
      st.memoryPaused = paused;
      localStorage.setItem('wisdom_platform_web_v1', JSON.stringify(st));
    } catch (_) {}
    try { window.dispatchEvent(new CustomEvent('wr:memory-paused', { detail: { paused: paused } })); } catch (_) {}
    toast(paused ? '已暂停小智记忆：后续模型请求与推荐不再参考长期记忆（已保存条目不会删除）' : '已恢复小智记忆');
    if (document.getElementById('wr-memory-mask')) renderModal();
    return paused;
  }
  function isExpired(it) {
    if (!it || !it.expires_at) return false;
    var t = Date.parse(it.expires_at);
    return Number.isFinite(t) && t <= Date.now();
  }
  function activeItems() {
    var b = bucket(null, false);
    return (b.items || []).filter(function (it) { return it && it.enabled !== false && it.user_confirmed !== false && !isExpired(it); });
  }
  function contextSummary() {
    if (isPaused()) return '';
    var items = activeItems();
    if (!items.length) return '';
    return items.map(function (it) { return '[' + (CAT_LABEL[it.category] || '记忆') + '] ' + it.content; }).join('；').slice(0, 500);
  }

  /* ---------------- 分类与冲突判断 ---------------- */
  function inferCategory(text) {
    var t = String(text || '');
    if (/回答|语气|简短|详细|称呼|叫我|沟通风格|说话/.test(t)) return 'style';
    if (/香菜|吃|喝|饭|菜|口味|饮食|早餐|午餐|晚餐|咖啡|奶茶|零食|水果|忌口|过敏/.test(t)) return 'food';
    if (/学习|复习|单词|课程|考试|作业|刷题|读书|阅读/.test(t)) return 'study_goal';
    if (/工作|会议|汇报|项目|加班|上班|邮件|写周报/.test(t)) return 'work_habit';
    if (/睡|起床|早起|熬夜|作息|午休|晚上|早上|夜里/.test(t)) return 'routine';
    if (/喜欢|爱好|兴趣|爱看|爱听|电影|音乐|运动|旅行/.test(t)) return 'interest';
    if (/计划|目标|长期|打算|将来|未来/.test(t)) return 'long_plan';
    if (/记住|重要|生日|纪念日|证件|地址|电话/.test(t)) return 'important';
    return 'important';
  }
  function normalizeContent(t) {
    return String(t || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  }
  function bigrams(text) {
    var s = String(text || '').replace(/[我你他她的了在以后要请帮记住别不说把被给对和与及]/g, '').replace(/[^一-鿿A-Za-z0-9]/g, '');
    var set = {};
    for (var i = 0; i < s.length - 1; i++) set[s.slice(i, i + 2)] = 1;
    return Object.keys(set);
  }
  function similarContent(a, b) {
    a = normalizeContent(a); b = normalizeContent(b);
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.indexOf(b) >= 0 || b.indexOf(a) >= 0) return true;
    var ga = bigrams(a), gb = bigrams(b);
    for (var i = 0; i < ga.length; i++) if (gb.indexOf(ga[i]) >= 0) return true;
    // 短的英文/单词偏好同样比较单词
    var wa = a.toLowerCase().split(/\s+/), wb = b.toLowerCase().split(/\s+/);
    for (var j = 0; j < wa.length; j++) if (wa[j].length >= 2 && wb.indexOf(wa[j]) >= 0) return true;
    return false;
  }
  function newId(prefix) { return (prefix || 'mem_') + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6); }
  function addMemory(opts) {
    opts = opts || {};
    var content = normalizeContent(opts.content);
    if (!content) return { error: '记忆内容不能为空' };
    if (content.length > 200) content = content.slice(0, 200);
    var cat = CAT_LABEL[opts.category] ? opts.category : inferCategory(content);
    var all = readAll();
    var b = bucket(all, true);
    var existing = b.items.filter(function (it) { return it && it.content === content && it.category === cat && it.enabled !== false; })[0];
    if (existing) {
      existing.updated_at = nowIso();
      if (opts.source && !existing.source) existing.source = opts.source;
      b.cleared = false;
      writeAll(all);
      return { item: existing, updated: true };
    }
    if (opts.checkConflict !== false) {
      var old = b.items.filter(function (it) {
        return it && it.enabled !== false && it.user_confirmed !== false && it.category === cat && similarContent(it.content, content) && it.content !== content;
      })[0];
      if (old) {
        var conflict = {
          id: newId('cf_'), oldId: old.id, oldContent: old.content, newContent: content, category: cat,
          source: opts.source || '对话', source_key: opts.source_key || '', created_at: nowIso()
        };
        b.conflicts = b.conflicts.filter(function (c) { return !(c && c.oldId === old.id && c.newContent === content); });
        b.conflicts.unshift(conflict);
        writeAll(all);
        return { conflict: conflict, old: old };
      }
    }
    var item = {
      id: newId('mem_'), content: content, category: cat,
      source: opts.source || 'user', source_detail: String(opts.source_detail || '').slice(0, 120),
      source_key: String(opts.source_key || ''), created_at: nowIso(), updated_at: nowIso(),
      user_confirmed: opts.confirmed !== false, enabled: opts.enabled !== false,
      expires_at: opts.expires_at || null, sensitive: SENSITIVE_RE.test(content)
    };
    b.items.unshift(item);
    b.items = b.items.slice(0, 200);
    b.cleared = false;
    writeAll(all);
    return { item: item, updated: false };
  }
  function deleteMemory(id) {
    var all = readAll();
    var b = bucket(all, true);
    var it = b.items.filter(function (x) { return x && x.id === id; })[0];
    if (!it) return false;
    b.items = b.items.filter(function (x) { return x && x.id !== id; });
    if (it.source_key) b.suppressed[it.source_key] = { action: 'deleted', at: nowIso() };
    b.conflicts = b.conflicts.filter(function (c) { return c && c.oldId !== id; });
    writeAll(all);
    return true;
  }
  function resolveConflict(id, action) {
    var all = readAll(); var b = bucket(all, true);
    var cf = b.conflicts.filter(function (c) { return c && c.id === id; })[0];
    if (!cf) return false;
    b.conflicts = b.conflicts.filter(function (c) { return c && c.id !== id; });
    if (action === 'replace') {
      var old = b.items.filter(function (x) { return x && x.id === cf.oldId; })[0];
      if (old) {
        old.content = cf.newContent; old.updated_at = nowIso(); old.source = cf.source || old.source; old.user_confirmed = true; old.enabled = true;
        writeAll(all);
      } else {
        writeAll(all);
        addMemory({ content: cf.newContent, category: cf.category, source: cf.source, confirmed: true, checkConflict: false, source_key: cf.source_key });
      }
      toast('已用新内容更新这条记忆');
    } else if (action === 'both') {
      writeAll(all);
      addMemory({ content: cf.newContent, category: cf.category, source: cf.source, confirmed: true, checkConflict: false, source_key: cf.source_key });
      toast('已保留两条记忆');
    } else {
      writeAll(all);
      toast('已保留原记忆，未覆盖');
    }
    return true;
  }
  function setEnabled(id, enabled) {
    var all = readAll(); var b = bucket(all, true);
    var it = b.items.filter(function (x) { return x && x.id === id; })[0];
    if (!it) return false;
    it.enabled = !!enabled; it.updated_at = nowIso();
    writeAll(all); return true;
  }
  function setExpiry(id, expiresAt) {
    var all = readAll(); var b = bucket(all, true);
    var it = b.items.filter(function (x) { return x && x.id === id; })[0];
    if (!it) return false;
    if (expiresAt) {
      var d = /^\d{4}-\d{2}-\d{2}$/.test(expiresAt) ? new Date(expiresAt + 'T23:59:59') : new Date(expiresAt);
      if (isNaN(d.getTime())) return false;
      it.expires_at = d.toISOString();
    } else it.expires_at = null;
    it.updated_at = nowIso();
    writeAll(all); return true;
  }
  function editMemory(id, content) {
    content = normalizeContent(content);
    if (!content) return false;
    var all = readAll(); var b = bucket(all, true);
    var it = b.items.filter(function (x) { return x && x.id === id; })[0];
    if (!it) return false;
    it.content = content; it.updated_at = nowIso(); it.sensitive = SENSITIVE_RE.test(content);
    writeAll(all); return true;
  }
  function clearAllMemories() {
    var all = readAll(); var b = bucket(all, true);
    b.items.forEach(function (it) { if (it && it.source_key) b.suppressed[it.source_key] = { action: 'deleted', at: nowIso() }; });
    b.candidates.forEach(function (c) { if (c && c.key) b.suppressed[c.key] = { action: 'deleted', at: nowIso() }; });
    b.items = []; b.candidates = []; b.conflicts = []; b.cleared = true; b.updatedAt = nowIso();
    writeAll(all);
    // 若已登录，同步清除服务端长期记忆（失败不影响本地清空）
    try {
      if (getLoggedIn() && typeof fetch === 'function') {
        var base = String(window.WISDOM_API_BASE || (location.hostname === '127.0.0.1' || location.hostname === 'localhost' ? 'http://127.0.0.1:8787' : '')).replace(/\/+$/, '');
        fetch(base + '/v1/me/memory', { method: 'DELETE', headers: { Authorization: 'Bearer ' + localStorage.getItem(TOKEN_KEY) } }).catch(function () {});
      }
    } catch (_) {}
  }

  /* ---------------- 行为候选（仅非敏感、可确认） ---------------- */
  function ensureCandidates() {
    var st = {};
    try { st = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}') || {}; } catch (_) { st = {}; }
    var all = readAll(); var b = bucket(all, true);
    var owner = ownerKey();
    var added = false;
    function offer(key, content, category, reason) {
      if (b.suppressed[key]) return;
      if (b.candidates.some(function (c) { return c && c.key === key; })) return;
      if (b.items.some(function (it) { return it && it.source_key === key; })) return;
      b.candidates.unshift({ id: newId('cand_'), key: key, content: content, category: category, reason: reason, status: 'pending', created_at: nowIso() });
      added = true;
    }
    try {
      var fRecs = JSON.parse(localStorage.getItem('wisdom_focus_records_v1') || '[]') || [];
      var eveFocus = fRecs.filter(function (r) {
        if (!r) return false;
        if (r.taskOwner && r.taskOwner !== owner) return false;
        var d = new Date(r.startAt || r.createdAt || r.date || '');
        if (isNaN(d.getTime())) return false;
        var h = d.getHours();
        return h >= 18 && h < 24;
      });
      if (eveFocus.length >= 2) offer('behavior:evening_focus', '你经常在晚上专注学习', 'routine', '依据：近期的晚间专注记录（' + eveFocus.length + ' 次）');
      var exps = JSON.parse(localStorage.getItem('wisdom_expense_records_v1') || '[]') || [];
      var coffee = exps.filter(function (x) { return x && /咖啡|奶茶|茶饮/.test(String(x.title || '') + String(x.note || '')); });
      if (coffee.length >= 2) offer('behavior:coffee_habit', '你常买咖啡或奶茶', 'food', '依据：你的消费记录（咖啡/奶茶 ' + coffee.length + ' 次）');
    } catch (_) {}
    if (added) writeAll(all);
    return b.candidates;
  }
  function acceptCandidate(id) {
    var all = readAll(); var b = bucket(all, true);
    var c = b.candidates.filter(function (x) { return x && x.id === id; })[0];
    if (!c) return false;
    b.candidates = b.candidates.filter(function (x) { return x && x.id !== id; });
    writeAll(all);
    addMemory({ content: c.content, category: c.category, source: 'behavior', source_detail: c.reason || '行为推测（已确认）', source_key: c.key, confirmed: true, checkConflict: false });
    toast('已确认并启用这条候选记忆');
    return true;
  }
  function ignoreCandidate(id) {
    var all = readAll(); var b = bucket(all, true);
    var c = b.candidates.filter(function (x) { return x && x.id === id; })[0];
    if (!c) return false;
    b.candidates = b.candidates.filter(function (x) { return x && x.id !== id; });
    if (c.key) b.suppressed[c.key] = { action: 'dismissed', at: nowIso() };
    writeAll(all);
    return true;
  }

  /* ---------------- 对话能力 ---------------- */
  function extractSubjectForget(t) {
    return String(t || '')
      .replace(/^(请|帮我)?(忘掉|忘记|删除|别再记|不要记)/, '')
      .replace(/(的)?(记忆|内容|那条|这件事)$/, '')
      .replace(/(我之前|之前|以前|刚才|说的|说过的|关于|记的|记住的|那条|这些)/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  function handleChatCommand(raw) {
    var t = normalizeContent(raw);
    if (!t) return null;
    var mRemember = t.match(/^(请|帮我)?(记住|记一下|记得)[，,：:\s]*(.+)$/);
    if (mRemember) {
      var content = normalizeContent(mRemember[3]);
      if (!content) return { handled: true, reply: '想让我记住什么呢？可以直接说「记住我不喜欢香菜」。' };
      var res = addMemory({ content: content, category: inferCategory(content), source: 'chat', source_detail: '对话中你明确要求记住', confirmed: true, checkConflict: true });
      if (res.conflict) return { handled: true, reply: '这条内容与已有记忆「' + res.conflict.oldContent + '」有冲突。我没有直接覆盖，请到「我的 → 小智记忆」选择更新、保留原内容或两条都保留。', conflict: true };
      return { handled: true, reply: '好的，我记住了：' + content + '（可在「我的 → 小智记忆」查看、暂停或删除）' };
    }
    var mFuture = t.match(/^(以后|今后|之后|从现在起)[，,\s]*(.+)$/);
    if (mFuture) {
      var content2 = normalizeContent(mFuture[2]);
      if (!content2) return null;
      var cat = inferCategory(content2);
      var res2 = addMemory({ content: content2, category: cat, source: 'chat', source_detail: '对话中你明确要求以后这样', confirmed: true, checkConflict: true });
      if (res2.conflict) return { handled: true, reply: '「' + content2 + '」与已有记忆「' + res2.conflict.oldContent + '」有冲突。我没有静默覆盖，请到「我的 → 小智记忆」选择要保留哪一条。', conflict: true };
      return { handled: true, reply: '好的，以后我会按这个偏好来：' + content2 + '（可在「我的 → 小智记忆」修改或关闭）' };
    }
    if (/^(请|帮我)?(忘掉|忘记|删除)/.test(t) && /(记忆|记住|之前|以前|那条|说的|安排|偏好)/.test(t)) {
      var subject = extractSubjectForget(t);
      var all = readAll(); var b = bucket(all, true);
      var matched = b.items.filter(function (it) {
        if (!it) return false;
        if (!subject) return true;
        if (it.content.indexOf(subject) >= 0 || subject.indexOf(it.content) >= 0) return true;
        var gs = bigrams(subject);
        for (var i = 0; i < gs.length; i++) if (it.content.indexOf(gs[i]) >= 0) return true;
        return false;
      });
      if (!matched.length) return { handled: true, reply: '没有找到和「' + (subject || '这些') + '」相关的记忆，没有删除任何内容。' };
      var ids = matched.map(function (x) { return x.id; });
      ids.forEach(function (id) { deleteMemory(id); });
      return { handled: true, reply: '已经忘掉 ' + matched.length + ' 条相关记忆：' + matched.map(function (x) { return '「' + x.content + '」'; }).join('、') + '。删除后不会再从小智的上下文或缓存里恢复。' };
    }
    return null;
  }

  /* ---------------- UI：记忆弹层 ---------------- */
  function closeModal() {
    var m = document.getElementById('wr-memory-mask'); if (m) m.remove();
    modalState.search = ''; modalState.cat = ''; modalState.editingId = ''; modalState.clearConfirm = false; modalState.notice = '';
  }
  function openModal(trigger) {
    closeModal();
    var mask = document.createElement('div');
    mask.id = 'wr-memory-mask'; mask.className = 'wr-auth-mask wr-mem-kb-mask';
    mask.innerHTML =
      '<div class="wr-auth-card glass-card wr-mem-kb-card" role="dialog" aria-modal="true" aria-label="小智记忆">' +
        '<div class="wr-auth-head"><div><div class="wr-auth-title">🧠 小智记忆</div><div class="wr-auth-sub">小智长期记住的内容都在这里：可搜索、编辑、暂停、设有效期、清空与导出；记忆按账号隔离。</div></div>' +
        '<button type="button" class="wr-auth-close" id="wr-memory-close" aria-label="关闭小智记忆">×</button></div>' +
        '<div class="wr-mem-kb-pause" id="wr-mem-pause-row">' +
          '<div><div class="wr-mem-kb-pause-title">小智记忆 <span id="wr-mem-pause-status" class="wr-mem-status">已开启</span></div>' +
          '<div class="wr-mem-kb-pause-desc">暂停后，后续模型请求、推荐与「为什么推荐这个」都不再使用这些记忆；已保存内容不会删除，恢复后继续可用。</div></div>' +
          '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-mem-pause-btn">暂停记忆</button>' +
        '</div>' +
        '<div class="wr-mem-kb-toolbar">' +
          '<input type="search" class="glass-input" id="wr-mem-search" placeholder="搜索记忆内容或分类…" aria-label="搜索记忆">' +
          '<select class="glass-input" id="wr-mem-cat-filter" aria-label="按分类筛选"><option value="">全部分类</option>' + CATS.map(function (c) { return '<option value="' + c.key + '">' + esc(c.label) + '</option>'; }).join('') + '</select>' +
          '<button type="button" class="glass-btn wr-loop-small-btn accent" id="wr-mem-add-toggle">＋ 手动新增</button>' +
          '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-mem-export">导出数据</button>' +
        '</div>' +
        '<div class="wr-mem-kb-add hidden" id="wr-mem-add-box">' +
          '<input type="text" class="glass-input" id="wr-mem-add-content" maxlength="200" placeholder="例如：不喜欢香菜 / 以后回答简短一点">' +
          '<select class="glass-input" id="wr-mem-add-cat" aria-label="新记忆分类"><option value="">自动分类</option>' + CATS.map(function (c) { return '<option value="' + c.key + '">' + esc(c.label) + '</option>'; }).join('') + '</select>' +
          '<label class="wr-mem-expire-label">有效期（可选）<input type="date" class="glass-input" id="wr-mem-add-expire"></label>' +
          '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-mem-add-save">保存记忆</button>' +
        '</div>' +
        '<div class="wr-mem-kb-notice hidden" id="wr-mem-kb-notice" role="status"></div>' +
        '<div class="wr-mem-kb-body" id="wr-mem-kb-body"></div>' +
        '<div class="wr-mem-kb-foot">' +
          '<button type="button" class="glass-btn wr-loop-danger-btn wr-loop-small-btn" id="wr-mem-clear-all">一键清空全部记忆</button>' +
          '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-mem-open-cloud">账号同步记忆</button>' +
          '<button type="button" class="glass-btn accent" id="wr-memory-ok">知道了</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closeModal(); });
    ensureCandidates();
    renderModal();
  }
  function setNotice(msg) { modalState.notice = msg || ''; }
  function renderModal() {
    var mask = document.getElementById('wr-memory-mask');
    if (!mask) return;
    var b = bucket(null, true);
    var paused = isPaused();
    var ps = mask.querySelector('#wr-mem-pause-status');
    if (ps) { ps.textContent = paused ? '已暂停' : '已开启'; ps.classList.toggle('paused', paused); }
    var pb = mask.querySelector('#wr-mem-pause-btn');
    if (pb) pb.textContent = paused ? '恢复记忆' : '暂停记忆';
    var noticeEl = mask.querySelector('#wr-mem-kb-notice');
    if (noticeEl) { noticeEl.textContent = modalState.notice || ''; noticeEl.classList.toggle('hidden', !modalState.notice); }
    var addBox0 = mask.querySelector('#wr-mem-add-box');
    if (addBox0) addBox0.classList.toggle('hidden', !modalState.addOpen);
    var body = mask.querySelector('#wr-mem-kb-body');
    if (!body) return;
    var sig = JSON.stringify({ items: b.items, candidates: b.candidates, conflicts: b.conflicts, search: modalState.search, cat: modalState.cat, edit: modalState.editingId, clear: modalState.clearConfirm, paused: paused, notice: modalState.notice });
    if (body.getAttribute('data-sig') === sig) return;
    body.setAttribute('data-sig', sig);
    var html = '';
    // 冲突
    if (b.conflicts.length) {
      html += '<div class="wr-mem-section" id="wr-mem-conflicts"><div class="wr-mem-section-title">记忆冲突，需要你选择 <span class="wr-mem-count">' + b.conflicts.length + '</span></div>' +
        b.conflicts.map(function (c) {
          return '<div class="wr-mem-conflict" data-conflict-id="' + esc(c.id) + '">' +
            '<div class="wr-mem-conflict-row"><span>已有：</span><b>' + esc(c.oldContent) + '</b></div>' +
            '<div class="wr-mem-conflict-row"><span>新内容：</span><b>' + esc(c.newContent) + '</b></div>' +
            '<div class="wr-mem-conflict-actions">' +
              '<button type="button" class="glass-btn accent wr-loop-small-btn" data-conflict-act="replace" data-id="' + esc(c.id) + '">用新内容更新</button>' +
              '<button type="button" class="glass-btn wr-loop-small-btn" data-conflict-act="keep" data-id="' + esc(c.id) + '">保留原内容</button>' +
              '<button type="button" class="glass-btn wr-loop-small-btn" data-conflict-act="both" data-id="' + esc(c.id) + '">两条都保留</button>' +
            '</div></div>';
        }).join('') + '</div>';
    }
    // 候选
    var cands = b.candidates.filter(function (c) { return c && c.status !== 'ignored'; });
    if (cands.length) {
      html += '<div class="wr-mem-section" id="wr-mem-candidates"><div class="wr-mem-section-title">待确认的候选记忆 <span class="wr-mem-count">' + cands.length + '</span></div>' +
        '<div class="wr-mem-section-desc">来自行为记录的推测不会自动生效，只有你确认后才会启用；不会推断疾病或心理状态。</div>' +
        cands.map(function (c) {
          return '<div class="wr-mem-candidate" data-cand-id="' + esc(c.id) + '">' +
            '<div class="wr-mem-item-head"><span class="wr-mem-badge">' + esc(CAT_LABEL[c.category] || '候选') + '</span><span class="wr-mem-tag">待确认</span></div>' +
            '<div class="wr-mem-item-content">' + esc(c.content) + '</div>' +
            '<div class="wr-mem-meta">' + esc(c.reason || '来自行为推测') + '</div>' +
            '<div class="wr-mem-item-actions">' +
              '<button type="button" class="glass-btn accent wr-loop-small-btn" data-cand-act="accept" data-id="' + esc(c.id) + '">确认采纳</button>' +
              '<button type="button" class="glass-btn wr-loop-small-btn" data-cand-act="ignore" data-id="' + esc(c.id) + '">忽略</button>' +
            '</div></div>';
        }).join('') + '</div>';
    }
    // 列表
    var items = b.items.slice();
    var q = modalState.search.trim().toLowerCase();
    if (q) items = items.filter(function (it) { return (String(it.content || '') + ' ' + String(CAT_LABEL[it.category] || '')).toLowerCase().indexOf(q) >= 0; });
    if (modalState.cat) items = items.filter(function (it) { return it.category === modalState.cat; });
    html += '<div class="wr-mem-section" id="wr-mem-list"><div class="wr-mem-section-title">全部记忆 <span class="wr-mem-count">' + items.length + ' / ' + b.items.length + '</span></div>';
    if (!items.length) {
      html += '<div class="wr-mem-empty">' + (b.items.length ? '没有符合搜索/筛选条件的记忆。' : '还没有记忆。你可以在对话里说「记住我不喜欢香菜」，或点击「手动新增」。') + '</div>';
    } else {
      html += items.map(function (it) {
        var expired = isExpired(it);
        var editing = modalState.editingId === it.id;
        var expiredDate = it.expires_at ? String(it.expires_at).slice(0, 10) : '';
        var meta = '<span class="wr-mem-meta">来源：' + esc(({ user: '手动添加', chat: '对话', behavior: '行为推测（已确认）', server: '账号记忆' })[it.source] || it.source || '其他') +
          ' · 创建 ' + esc(String(it.created_at || '').slice(0, 10)) + (it.updated_at && it.updated_at !== it.created_at ? (' · 更新 ' + esc(String(it.updated_at).slice(0, 10))) : '') +
          (it.expires_at ? (' · 有效期至 ' + esc(expiredDate) + (expired ? '（已过期，不生效）' : '')) : '') + '</span>';
        var bodyHtml;
        if (editing) {
          bodyHtml = '<div class="wr-mem-edit-row"><input type="text" class="glass-input" maxlength="200" data-mem-edit-input="' + esc(it.id) + '" value="' + esc(it.content) + '" aria-label="编辑记忆内容">' +
            '<button type="button" class="glass-btn accent wr-loop-small-btn" data-mem-act="save" data-id="' + esc(it.id) + '">保存</button>' +
            '<button type="button" class="glass-btn wr-loop-small-btn" data-mem-act="cancel" data-id="' + esc(it.id) + '">取消</button></div>';
        } else {
          bodyHtml = '<div class="wr-mem-item-content">' + esc(it.content) + '</div>' +
            '<div class="wr-mem-item-actions">' +
              '<button type="button" class="wr-qc-link-btn" data-mem-act="edit" data-id="' + esc(it.id) + '">编辑</button>' +
              '<button type="button" class="wr-qc-link-btn" data-mem-act="toggle" data-id="' + esc(it.id) + '">' + (it.enabled === false ? '启用' : '暂停') + '</button>' +
              '<button type="button" class="wr-qc-link-btn danger" data-mem-act="delete" data-id="' + esc(it.id) + '">删除</button>' +
              '<label class="wr-mem-expire-inline">有效期 <input type="date" class="wr-mem-date" data-mem-expire="' + esc(it.id) + '" value="' + esc(expiredDate) + '" aria-label="设置记忆有效期"></label>' +
            '</div>';
        }
        return '<div class="wr-mem-item' + (it.enabled === false ? ' is-off' : '') + (expired ? ' is-expired' : '') + '" data-mem-id="' + esc(it.id) + '">' +
          '<div class="wr-mem-item-head"><span class="wr-mem-badge wr-mem-badge-' + esc(it.category) + '">' + esc(CAT_LABEL[it.category] || '其他') + '</span>' +
          (it.user_confirmed === false ? '<span class="wr-mem-tag">待确认</span>' : '<span class="wr-mem-tag confirmed">已确认</span>') +
          (it.enabled === false ? '<span class="wr-mem-tag">已暂停</span>' : '') +
          (it.sensitive ? '<span class="wr-mem-tag sensitive">敏感内容</span>' : '') + '</div>' +
          meta + bodyHtml + '</div>';
      }).join('');
    }
    html += '</div>';
    if (modalState.clearConfirm) {
      html += '<div class="wr-mem-clear-confirm" id="wr-mem-clear-confirm"><div>确认清空全部记忆？清空后不会自动从记录重建，也无法恢复。</div>' +
        '<div class="wr-mem-conflict-actions"><button type="button" class="glass-btn wr-loop-danger-btn wr-loop-small-btn" id="wr-mem-clear-yes">确认清空</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-mem-clear-no">取消</button></div></div>';
    }
    body.innerHTML = html;
    if (modalState.editingId) {
      var inp = body.querySelector('[data-mem-edit-input]');
      if (inp) { inp.focus(); try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (_) {} }
    }
    var addBox = document.getElementById('wr-mem-add-box');
    if (addBox) addBox.classList.toggle('hidden', !modalState.addOpen);
  }

  /* ---------------- 为什么推荐这个 ---------------- */
  function openWhyModal(trigger) {
    var old = document.getElementById('wr-why-mask'); if (old) old.remove();
    var focusEl = document.getElementById('wr-today-focus');
    var title = focusEl ? (focusEl.querySelector('.home-focus-title') || focusEl).textContent.trim() : '今天的重点';
    var source = focusEl && focusEl.querySelector('.home-focus-source') ? focusEl.querySelector('.home-focus-source').textContent.trim() : '';
    var meta = focusEl && focusEl.querySelector('.home-focus-meta') ? focusEl.querySelector('.home-focus-meta').textContent.trim() : '';
    var paused = isPaused();
    var mems = paused ? [] : activeItems();
    var modeEl = document.getElementById('wr-mode-chip');
    var modeTxt = modeEl ? modeEl.textContent.replace(/▾/g, '').trim() : '';
    var rows = mems.map(function (it) { return '<li><span class="wr-why-cat">' + esc(CAT_LABEL[it.category] || '记忆') + '</span> ' + esc(it.content) + '</li>'; }).join('');
    var mask = document.createElement('div');
    mask.id = 'wr-why-mask'; mask.className = 'wr-auth-mask wr-why-mask';
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-why-card" role="dialog" aria-modal="true" aria-label="为什么推荐这个">' +
      '<div class="wr-auth-head"><div><div class="wr-auth-title">为什么推荐这个</div><div class="wr-auth-sub">只展示当前建议使用到的真实记录与已启用偏好，不发送全部历史记录给模型。</div></div>' +
      '<button type="button" class="wr-auth-close" id="wr-why-x" aria-label="关闭">×</button></div>' +
      '<div class="wr-why-body">' +
        '<div class="wr-why-block"><div class="wr-why-label">当前建议 / 重点</div><div class="wr-why-focus">' + esc(title || '今天的重点') + '</div>' +
        (meta ? '<div class="wr-why-meta">' + esc(meta) + '</div>' : '') +
        (source ? '<div class="wr-why-meta">来源：' + esc(source) + '</div>' : '') +
        (modeTxt ? '<div class="wr-why-meta">当前情境：' + esc(modeTxt) + '</div>' : '') + '</div>' +
        '<div class="wr-why-block"><div class="wr-why-label">使用的长期记忆（' + mems.length + ' 条生效）</div>' +
        (paused ? '<div class="wr-why-empty">小智记忆已暂停：当前建议没有使用任何长期记忆。</div>' :
          (mems.length ? '<ul class="wr-why-list">' + rows + '</ul>' : '<div class="wr-why-empty">当前没有已启用并确认的长期记忆，只依据今天的真实记录。</div>')) +
        '</div>' +
        '<div class="wr-why-block"><div class="wr-why-label">不包含哪些内容</div><div class="wr-why-meta">不会把全部历史记录发送给模型；不会根据零散记录推断疾病或心理状态；已暂停或已删除的记忆不会用于推荐。</div></div>' +
      '</div>' +
      '<div class="wr-why-actions"><button type="button" class="glass-btn" id="wr-why-open-mem">管理小智记忆</button><button type="button" class="glass-btn accent" id="wr-why-ok">知道了</button></div>' +
    '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t === mask || t.closest('#wr-why-x') || t.closest('#wr-why-ok')) { e.preventDefault(); mask.remove(); return; }
      if (t.closest('#wr-why-open-mem')) { e.preventDefault(); mask.remove(); openModal(); }
    });
  }
  function injectWhyButton() {
    try {
      var focus = document.getElementById('wr-today-focus');
      if (!focus || !focus.parentNode) return;
      if (document.getElementById('wr-why-recommend')) return;
      var btn = document.createElement('button');
      btn.type = 'button'; btn.id = 'wr-why-recommend'; btn.className = 'wr-why-inline-btn';
      btn.textContent = '💡 为什么推荐这个';
      btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openWhyModal(btn); });
      focus.parentNode.insertBefore(btn, focus.nextSibling);
    } catch (_) {}
  }
  try {
    var mo = new MutationObserver(function () { injectWhyButton(); });
    mo.observe(document.body, { childList: true, subtree: true });
  } catch (_) {}
  injectWhyButton();

  /* ---------------- 对话输入拦截（小智页与智能体面板） ---------------- */
  function appendAiReply(container, userText, reply) {
    if (!container) return;
    var wrap = document.createElement('div');
    wrap.className = container.id === 'ai-messages-box' ? 'msg-row user' : 'wr-agent-msg user';
    wrap.innerHTML = '<div class="' + (container.id === 'ai-messages-box' ? 'msg-bubble' : 'wr-agent-msg-bubble') + '">' + esc(userText) + '</div>';
    container.appendChild(wrap);
    var wrap2 = document.createElement('div');
    wrap2.className = container.id === 'ai-messages-box' ? 'msg-row assistant' : 'wr-agent-msg assistant';
    wrap2.innerHTML = '<div class="' + (container.id === 'ai-messages-box' ? 'msg-bubble' : 'wr-agent-msg-bubble') + '">' + esc(reply) + '</div>';
    container.appendChild(wrap2);
    container.scrollTop = container.scrollHeight;
    // 尽量同步到本机 AI 消息记录（若存在）
    try {
      if (container.id === 'ai-messages-box') {
        var st = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}');
        if (st && Array.isArray(st.aiMessages)) {
          st.aiMessages.push({ role: 'user', content: userText }, { role: 'assistant', content: reply });
          st.aiMessages = st.aiMessages.slice(-40);
          localStorage.setItem('wisdom_platform_web_v1', JSON.stringify(st));
        }
      }
    } catch (_) {}
  }
  window.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || !form.id) return;
    if (form.id === 'ai-chat-form') {
      var inp = document.getElementById('ai-chat-input');
      var txt = inp ? String(inp.value || '') : '';
      if (!txt.trim()) return;
      var res = handleChatCommand(txt);
      if (!res || !res.handled) return; // 普通聊天交给原有逻辑
      e.preventDefault();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      if (inp) inp.value = '';
      appendAiReply(document.getElementById('ai-messages-box'), txt.trim(), res.reply);
      return;
    }
    if (form.id === 'wr-agent-form') {
      var inp2 = document.getElementById('wr-agent-input');
      var txt2 = inp2 ? String(inp2.value || '') : '';
      if (!txt2.trim()) return;
      var res2 = handleChatCommand(txt2);
      if (!res2 || !res2.handled) return;
      e.preventDefault();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      if (inp2) inp2.value = '';
      appendAiReply(document.getElementById('wr-agent-messages'), txt2.trim(), res2.reply);
      return;
    }
  }, true);

  /* ---------------- 事件委托 ---------------- */
  window.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (window.__wrAllowCloudMemory) { window.__wrAllowCloudMemory = false; return; }
    if (t.closest('#wr-smart-memory-open') || t.closest('#wr-memory-btn')) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      openModal(t.closest('#wr-smart-memory-open') || t.closest('#wr-memory-btn'));
      return;
    }
  }, true);
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var mask = document.getElementById('wr-memory-mask');
    if (mask && mask.contains(t)) {
      if (t.closest('#wr-memory-close') || t.closest('#wr-memory-ok')) { e.preventDefault(); closeModal(); return; }
      if (t.closest('#wr-mem-open-cloud')) {
        e.preventDefault(); closeModal();
        window.__wrAllowCloudMemory = true;
        var mb = document.getElementById('wr-memory-btn');
        if (mb) { try { mb.click(); } catch (_) {} }
        setTimeout(function () { window.__wrAllowCloudMemory = false; }, 200);
        return;
      }
      if (t.closest('#wr-mem-pause-btn')) { e.preventDefault(); setPaused(!isPaused()); return; }
      if (t.closest('#wr-mem-add-toggle')) { e.preventDefault(); modalState.addOpen = !modalState.addOpen; renderModal(); if (modalState.addOpen) { var ai = document.getElementById('wr-mem-add-content'); if (ai) ai.focus(); } return; }
      if (t.closest('#wr-mem-add-save')) {
        e.preventDefault();
        var cEl = document.getElementById('wr-mem-add-content');
        var catEl = document.getElementById('wr-mem-add-cat');
        var expEl = document.getElementById('wr-mem-add-expire');
        var content = cEl ? String(cEl.value || '').trim() : '';
        if (!content) { toast('请填写记忆内容'); if (cEl) cEl.focus(); return; }
        var expires = '';
        if (expEl && expEl.value) { var d = new Date(expEl.value + 'T23:59:59'); if (!isNaN(d.getTime())) expires = d.toISOString(); }
        var res = addMemory({ content: content, category: catEl && catEl.value ? catEl.value : inferCategory(content), source: 'user', confirmed: true, expires_at: expires || null, checkConflict: true });
        if (res.error) { toast(res.error); return; }
        if (res.conflict) { setNotice('发现与已有记忆冲突，请在上方选择保留哪一条。'); if (cEl) cEl.value = ''; renderModal(); return; }
        if (cEl) cEl.value = '';
        if (expEl) expEl.value = '';
        modalState.notice = res.updated ? '已更新已有记忆的时间。' : '已新增记忆。';
        renderModal(); toast('已保存记忆'); return;
      }
      if (t.closest('#wr-mem-export')) {
        e.preventDefault();
        var b = bucket(null, true);
        var data = {
          exportedAt: nowIso(), format: 'wisdom-memory-kb-v1',
          memories: b.items.map(function (it) { return { id: it.id, content: it.content, category: it.category, categoryLabel: CAT_LABEL[it.category] || '', source: it.source, created_at: it.created_at, updated_at: it.updated_at, user_confirmed: it.user_confirmed, enabled: it.enabled, expires_at: it.expires_at }; }),
          candidates: b.candidates, conflicts: b.conflicts
        };
        try {
          var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url; a.download = '小智记忆-' + new Date().toISOString().slice(0, 10) + '.json';
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 800);
          toast('已导出记忆数据（' + b.items.length + ' 条）');
        } catch (_) { toast('导出失败'); }
        return;
      }
      if (t.closest('#wr-mem-clear-all')) { e.preventDefault(); modalState.clearConfirm = true; renderModal(); return; }
      if (t.closest('#wr-mem-clear-yes')) { e.preventDefault(); clearAllMemories(); modalState.clearConfirm = false; modalState.notice = '已清空全部记忆。'; renderModal(); toast('已清空全部记忆'); return; }
      if (t.closest('#wr-mem-clear-no')) { e.preventDefault(); modalState.clearConfirm = false; renderModal(); return; }
      var ca = t.closest('[data-cand-act]');
      if (ca) {
        e.preventDefault();
        if (ca.getAttribute('data-cand-act') === 'accept') acceptCandidate(ca.getAttribute('data-id'));
        else ignoreCandidate(ca.getAttribute('data-id'));
        renderModal(); return;
      }
      var cf = t.closest('[data-conflict-act]');
      if (cf) { e.preventDefault(); resolveConflict(cf.getAttribute('data-id'), cf.getAttribute('data-conflict-act')); modalState.notice = ''; renderModal(); return; }
      var ma = t.closest('[data-mem-act]');
      if (ma) {
        e.preventDefault();
        var act = ma.getAttribute('data-mem-act'), id = ma.getAttribute('data-id');
        if (act === 'edit') { modalState.editingId = id; renderModal(); return; }
        if (act === 'cancel') { modalState.editingId = ''; renderModal(); return; }
        if (act === 'save') {
          var inp = mask.querySelector('[data-mem-edit-input="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
          if (!inp || !String(inp.value || '').trim()) { toast('记忆内容不能为空'); if (inp) inp.focus(); return; }
          editMemory(id, inp.value); modalState.editingId = ''; modalState.notice = '已保存修改。'; renderModal(); toast('已保存修改'); return;
        }
        if (act === 'toggle') {
          var b2 = bucket(null, true);
          var it = b2.items.filter(function (x) { return x && x.id === id; })[0];
          if (it) { setEnabled(id, it.enabled === false); modalState.notice = it.enabled === false ? '已重新启用这条记忆。' : '已暂停这条记忆，不再参与推荐与模型请求。'; renderModal(); }
          return;
        }
        if (act === 'delete') {
          if (deleteMemory(id)) { modalState.notice = '已删除这条记忆，不会从缓存或自动整理中恢复。'; renderModal(); toast('已删除记忆'); }
          return;
        }
      }
    }
    var why = document.getElementById('wr-why-mask');
    if (why && why.contains(t)) {
      if (t.closest('#wr-why-x') || t.closest('#wr-why-ok')) { e.preventDefault(); why.remove(); return; }
      if (t.closest('#wr-why-open-mem')) { e.preventDefault(); why.remove(); openModal(); return; }
    }
  });
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'wr-mem-search') { modalState.search = t.value; renderModal(); }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'wr-mem-cat-filter') { modalState.cat = t.value; renderModal(); return; }
    var expId = t.getAttribute && t.getAttribute('data-mem-expire');
    if (expId) {
      if (setExpiry(expId, t.value || '')) { modalState.notice = t.value ? ('已设置有效期至 ' + t.value + '。') : '已清除有效期。'; renderModal(); toast(t.value ? '已设置有效期' : '已清除有效期'); }
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' && e.key !== 'Esc') return;
    var why = document.getElementById('wr-why-mask');
    if (why) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); why.remove(); return; }
    var m = document.getElementById('wr-memory-mask');
    if (m) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); closeModal(); }
  }, true);

  window.__wrMemoryBridge = {
    open: openModal, close: closeModal,
    pause: function (v) { return setPaused(v === undefined ? !isPaused() : !!v); },
    isPaused: isPaused,
    list: function () { return clone(bucket(null, false).items || []); },
    candidates: function () { return clone(ensureCandidates()); },
    conflicts: function () { return clone(bucket(null, false).conflicts || []); },
    categories: CATS.map(function (c) { return { key: c.key, label: c.label }; }),
    add: function (content, opts) { var r = addMemory(Object.assign({ content: content, source: 'user', confirmed: true }, opts || {})); if (r.conflict) return { conflict: r.conflict }; return r.item || null; },
    edit: editMemory, remove: deleteMemory, enable: setEnabled, expiry: setExpiry, clearAll: clearAllMemories,
    acceptCandidate: acceptCandidate, ignoreCandidate: ignoreCandidate, resolveConflict: resolveConflict,
    command: handleChatCommand,
    context: function () { return isPaused() ? [] : clone(activeItems()); },
    promptSummary: contextSummary,
    why: openWhyModal,
    exportData: function () { var b = bucket(null, true); return { exportedAt: nowIso(), format: 'wisdom-memory-kb-v1', memories: clone(b.items), candidates: clone(b.candidates), conflicts: clone(b.conflicts) }; },
    debug: function () { var b = bucket(null, false); return { owner: ownerKey(), paused: isPaused(), items: clone(b.items || []), candidates: clone(b.candidates || []), conflicts: clone(b.conflicts || []), activeCount: activeItems().length }; }
  };
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
})();
