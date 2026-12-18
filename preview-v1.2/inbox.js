/* ==========================================================================
   task-023 · 待整理收件箱（按账号隔离的本机原文收纳）
   - 快记弹层与模块页均可进入，不新增底栏
   - 支持暂时保存原文、继续整理、修改分类、合并/拆分、删除、继续上次未完成草稿
   ========================================================================== */
(function () {
  'use strict';
  var INBOX_KEY = 'wisdom_inbox_v1';
  var TOKEN_KEY = 'wisdom_auth_token_v1';
  var EMAIL_KEY = 'wisdom_auth_email_v1';
  var CATS = ['未分类', '待办', '日程', '消费', '备忘', '学习计划', '运动', '饮食', '喝水', '睡眠', '心情', '灵感'];
  var state = { trigger: null };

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
  function readAll() {
    try {
      var raw = localStorage.getItem(INBOX_KEY);
      var o = raw ? JSON.parse(raw) : null;
      if (!o || o.version !== 1 || !o.byOwner || typeof o.byOwner !== 'object') return { version: 1, byOwner: {} };
      return o;
    } catch (_) { return { version: 1, byOwner: {} }; }
  }
  function writeAll(o) {
    try { localStorage.setItem(INBOX_KEY, JSON.stringify(o)); } catch (_) {}
    try { window.dispatchEvent(new CustomEvent('wr:inbox-changed')); } catch (_) {}
  }
  function list() {
    var all = readAll();
    var arr = all.byOwner[ownerKey()];
    return Array.isArray(arr) ? arr.slice() : [];
  }
  function add(text, opts) {
    var t = String(text == null ? '' : text).replace(/\r/g, '').trim().slice(0, 500);
    if (!t) return null;
    opts = opts || {};
    var all = readAll();
    var k = ownerKey();
    var arr = Array.isArray(all.byOwner[k]) ? all.byOwner[k] : [];
    var item = {
      id: 'ib_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      text: t,
      category: CATS.indexOf(opts.category) >= 0 ? opts.category : '未分类',
      reason: String(opts.reason || '').slice(0, 60),
      source: opts.source || 'quick',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    arr.unshift(item);
    all.byOwner[k] = arr.slice(0, 200);
    writeAll(all);
    return item;
  }
  function remove(id) {
    if (!id) return false;
    var all = readAll();
    var k = ownerKey();
    var arr = Array.isArray(all.byOwner[k]) ? all.byOwner[k] : [];
    var n = arr.length;
    all.byOwner[k] = arr.filter(function (x) { return x && x.id !== id; });
    if (all.byOwner[k].length === n) return false;
    writeAll(all);
    return true;
  }
  function update(id, patch) {
    var all = readAll();
    var k = ownerKey();
    var arr = Array.isArray(all.byOwner[k]) ? all.byOwner[k] : [];
    var found = null;
    all.byOwner[k] = arr.map(function (x) {
      if (!x || x.id !== id) return x;
      found = Object.assign({}, x, patch || {}, { updatedAt: new Date().toISOString() });
      return found;
    });
    if (found) writeAll(all);
    return found;
  }

  function fmtTime(iso) {
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      return (d.getMonth() + 1) + '-' + (d.getDate() < 10 ? '0' : '') + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    } catch (_) { return ''; }
  }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }

  function qcDebug() {
    try { return window.__wrQuickCaptureBridge && typeof window.__wrQuickCaptureBridge.debug === 'function' ? window.__wrQuickCaptureBridge.debug() : null; } catch (_) { return null; }
  }
  function hasUnfinishedDraft() {
    var d = qcDebug();
    return !!(d && ((d.draft && d.draft.items && d.draft.items.length) || String(d.text || '').trim()));
  }

  function renderModal() {
    var mask = document.getElementById('wr-inbox-mask');
    if (!mask) return;
    var body = mask.querySelector('#wr-inbox-body');
    if (!body) return;
    var arr = list();
    var resumeHtml = hasUnfinishedDraft()
      ? '<div class="wr-inbox-resume"><span>上次还有未完成的快记草稿</span><button type="button" class="glass-btn wr-loop-small-btn" data-inbox-act="resume-draft">继续上次未完成</button></div>'
      : '';
    if (!arr.length) {
      body.innerHTML = resumeHtml +
        '<div class="wr-inbox-empty" id="wr-inbox-empty"><div class="wr-inbox-empty-title">收件箱是空的</div>' +
        '<div class="wr-inbox-empty-desc">遇到暂时认不出或不急着处理的内容，可以先在「记一笔」里点「暂时保存原文」，或者让小智整理失败时自动收进来。</div></div>' +
        '<div class="wr-inbox-actions"><button type="button" class="glass-btn" data-inbox-act="close">关闭</button></div>';
      return;
    }
    var rows = arr.map(function (it, idx) {
      var options = CATS.map(function (c) { return '<option value="' + esc(c) + '"' + (it.category === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
      return '<div class="wr-inbox-item" data-inbox-id="' + esc(it.id) + '">' +
        '<div class="wr-inbox-text">' + esc(it.text) + '</div>' +
        '<div class="wr-inbox-meta">' + esc(fmtTime(it.createdAt)) + ' · 拖到待整理' + (it.reason ? (' · ' + esc(it.reason)) : '') + '</div>' +
        '<div class="wr-inbox-item-actions">' +
          '<label class="wr-inbox-cat-label">分类<select class="wr-auth-input wr-inbox-cat" data-inbox-cat="' + esc(it.id) + '" aria-label="修改分类">' + options + '</select></label>' +
          '<button type="button" class="glass-btn accent wr-loop-small-btn" data-inbox-act="organize" data-id="' + esc(it.id) + '">继续整理</button>' +
          (idx < arr.length - 1 ? '<button type="button" class="glass-btn wr-loop-small-btn" data-inbox-act="merge" data-id="' + esc(it.id) + '">合并下一条</button>' : '') +
          '<button type="button" class="glass-btn wr-loop-small-btn" data-inbox-act="split" data-id="' + esc(it.id) + '">拆分</button>' +
          '<button type="button" class="glass-btn wr-loop-small-btn wr-loop-danger-btn" data-inbox-act="delete" data-id="' + esc(it.id) + '">删除</button>' +
        '</div>' +
      '</div>';
    }).join('');
    body.innerHTML = resumeHtml +
      '<div class="wr-inbox-list" id="wr-inbox-list">' + rows + '</div>' +
      '<div class="wr-inbox-actions"><button type="button" class="glass-btn" data-inbox-act="close">关闭</button></div>';
  }

  function openInbox(trigger) {
    closeInbox();
    state.trigger = trigger || document.activeElement || null;
    var mask = document.createElement('div');
    mask.id = 'wr-inbox-mask';
    mask.className = 'wr-auth-mask wr-inbox-mask';
    mask.innerHTML =
      '<div class="wr-auth-card glass-card wr-inbox-card" role="dialog" aria-modal="true" aria-label="待整理收件箱">' +
        '<div class="wr-auth-head"><div><div class="wr-auth-title">📥 待整理收件箱</div><div class="wr-auth-sub">先记原文，稍后再整理；这里的内容不会自动写入真实记录</div></div>' +
        '<button type="button" class="wr-auth-close" id="wr-inbox-x" aria-label="关闭待整理收件箱">×</button></div>' +
        '<div class="wr-inbox-body" id="wr-inbox-body"></div>' +
      '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closeInbox(); });
    renderModal();
  }
  function closeInbox() {
    var m = document.getElementById('wr-inbox-mask');
    if (m) m.remove();
    var back = state.trigger;
    state.trigger = null;
    try { if (back && back.isConnected && back.focus) back.focus({ preventScroll: true }); } catch (_) {}
  }

  function organizeItem(id) {
    var arr = list();
    var it = arr.filter(function (x) { return x && x.id === id; })[0];
    if (!it) return;
    closeInbox();
    try {
      if (window.__wrQuickCaptureBridge && typeof window.__wrQuickCaptureBridge.openWithText === 'function') {
        window.__wrQuickCaptureBridge.openWithText(it.text, null, { inboxId: it.id, autoGenerate: true });
      } else {
        toast('记一笔正在加载，请稍候再试');
      }
    } catch (_) {}
  }
  function mergeWithNext(id) {
    var all = readAll();
    var k = ownerKey();
    var arr = Array.isArray(all.byOwner[k]) ? all.byOwner[k].slice() : [];
    var idx = -1;
    for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) { idx = i; break; }
    if (idx < 0 || idx >= arr.length - 1) { toast('没有可合并的下一条'); return; }
    var cur = arr[idx], nxt = arr[idx + 1];
    arr[idx] = Object.assign({}, cur, { text: (cur.text.replace(/[，,。；;\s]+$/, '') + '，' + nxt.text).slice(0, 500), updatedAt: new Date().toISOString() });
    arr.splice(idx + 1, 1);
    all.byOwner[k] = arr;
    writeAll(all);
    renderModal();
    toast('已合并下一条原文');
  }
  function splitItem(id) {
    var all = readAll();
    var k = ownerKey();
    var arr = Array.isArray(all.byOwner[k]) ? all.byOwner[k].slice() : [];
    var idx = -1;
    for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) { idx = i; break; }
    if (idx < 0) return;
    var it = arr[idx];
    var parts = String(it.text || '').split(/[，,；;。\n]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (parts.length <= 1) { toast('这条内容没有可拆分的分隔符'); return; }
    var nowIso = new Date().toISOString();
    var newItems = parts.map(function (p, i) {
      return { id: 'ib_' + Date.now().toString(36) + '_' + i + '_' + Math.random().toString(36).slice(2, 5), text: p.slice(0, 500), category: it.category || '未分类', reason: '由拆分生成', source: it.source || 'quick', createdAt: it.createdAt || nowIso, updatedAt: nowIso };
    });
    arr.splice.apply(arr, [idx, 1].concat(newItems));
    all.byOwner[k] = arr;
    writeAll(all);
    renderModal();
    toast('已拆分为 ' + newItems.length + ' 条');
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    // 快记弹层按钮：待整理入口 / 暂时保存原文
    if (t.closest('#wr-qc-inbox-open')) {
      e.preventDefault(); e.stopPropagation();
      openInbox(t.closest('#wr-qc-inbox-open'));
      return;
    }
    if (t.closest('#wr-qc-save-later')) {
      e.preventDefault(); e.stopPropagation();
      var ta = document.getElementById('wr-qc-input');
      var text = ta ? String(ta.value || '').trim() : '';
      var d = qcDebug();
      if (!text && d) text = String(d.text || '').trim();
      if (!text) { toast('先写点内容，再暂时保存原文'); if (ta) ta.focus(); return; }
      var rec = add(text, { category: '未分类', source: 'quick' });
      if (!rec) { toast('保存失败，请重试'); return; }
      try {
        if (ta) { ta.value = ''; ta.dispatchEvent(new Event('input', { bubbles: true })); }
        if (window.__wrQuickCaptureBridge && typeof window.__wrQuickCaptureBridge.close === 'function') window.__wrQuickCaptureBridge.close();
      } catch (_) {}
      toast('已把原文存到待整理收件箱');
      return;
    }
    var mask = document.getElementById('wr-inbox-mask');
    if (!mask || !mask.contains(t)) return;
    if (t.closest('#wr-inbox-x') || t.closest('[data-inbox-act="close"]')) {
      e.preventDefault(); closeInbox(); return;
    }
    var actBtn = t.closest('[data-inbox-act]');
    if (!actBtn) return;
    var act = actBtn.getAttribute('data-inbox-act');
    var id = actBtn.getAttribute('data-id') || '';
    if (act === 'organize') { e.preventDefault(); organizeItem(id); return; }
    if (act === 'delete') {
      e.preventDefault();
      if (remove(id)) { renderModal(); toast('已删除这条待整理'); }
      return;
    }
    if (act === 'merge') { e.preventDefault(); mergeWithNext(id); return; }
    if (act === 'split') { e.preventDefault(); splitItem(id); return; }
    if (act === 'resume-draft') {
      e.preventDefault(); closeInbox();
      try {
        if (window.__wrQuickCaptureBridge && typeof window.__wrQuickCaptureBridge.open === 'function') window.__wrQuickCaptureBridge.open(null);
      } catch (_) {}
    }
  }, true);

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    var id = t.getAttribute('data-inbox-cat');
    if (!id) return;
    if (CATS.indexOf(t.value) < 0) return;
    update(id, { category: t.value });
    toast('分类已改为：' + t.value);
  });

  document.addEventListener('keydown', function (e) {
    if ((e.key === 'Escape' || e.key === 'Esc') && document.getElementById('wr-inbox-mask')) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      closeInbox();
    }
  }, true);

  function refreshQuickButtons() {
    try {
      var countEl = document.getElementById('wr-qc-inbox-count');
      if (countEl) {
        var n = String(list().length);
        if (countEl.textContent !== n) countEl.textContent = n;
      }
    } catch (_) {}
  }
  try {
    var mo = new MutationObserver(function () { refreshQuickButtons(); });
    mo.observe(document.body, { childList: true, subtree: true });
  } catch (_) {}
  window.addEventListener('wr:inbox-changed', refreshQuickButtons);
  window.addEventListener('storage', refreshQuickButtons);
  refreshQuickButtons();

  window.__wrOpenInbox = openInbox;
  window.__wrInboxBridge = {
    list: list, add: add, remove: remove, update: update,
    open: openInbox, close: closeInbox,
    selectors: { open: '#wr-qc-inbox-open', saveLater: '#wr-qc-save-later' }
  };
  window.__wrInboxDebug = function () { return { owner: ownerKey(), items: list(), allOwners: Object.keys(readAll().byOwner || {}) }; };
})();
