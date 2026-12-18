/* ==========================================================================
   task-031 · 全局个性化与无障碍
   - 我的 → 外观与个性化：字号、信息密度、强调色、首页问候/续接、模块隐藏排序入口
   - 动效等级、声音/震动、小黑显示偏好、数字金额隐私遮挡、高对比度、分类恢复默认、撤销上次修改
   - 复用现有设计变量与 fx/声音/小黑/模块管理能力；兼容清透/简洁、浅色/深色、纯白
   ========================================================================== */
(function () {
  'use strict';
  var FONT_KEY = 'wisdom_font_size_v1';
  var DENSITY_KEY = 'wisdom_density_v1';
  var ACCENT_KEY = 'wisdom_accent_v1';
  var GREETING_KEY = 'wisdom_home_greeting_v1';
  var CONT_KEY = 'wisdom_home_continue_enabled_v1';
  var MOTION_KEY = 'wisdom_motion_level_v1';
  var PRIVACY_KEY = 'wisdom_privacy_mask_v1';
  var CONTRAST_KEY = 'wisdom_high_contrast_v1';
  var ACCENTS = {
    default: { label: '主题默认', accent: '', soft: '', grad: '' },
    ocean: { label: '海盐青', accent: '#0e7490', soft: 'rgba(14,116,144,.14)', grad: 'linear-gradient(135deg,#0e7490 0%,#38bdf8 100%)' },
    violet: { label: '靛紫', accent: '#6b57d6', soft: 'rgba(107,87,214,.14)', grad: 'linear-gradient(135deg,#6b57d6 0%,#8b5cf6 100%)' },
    green: { label: '青翠', accent: '#059669', soft: 'rgba(5,150,105,.14)', grad: 'linear-gradient(135deg,#059669 0%,#34d399 100%)' },
    amber: { label: '暖阳', accent: '#d97706', soft: 'rgba(217,119,6,.14)', grad: 'linear-gradient(135deg,#d97706 0%,#f59e0b 100%)' },
    rose: { label: '莓果', accent: '#db2777', soft: 'rgba(219,39,119,.14)', grad: 'linear-gradient(135deg,#db2777 0%,#f472b6 100%)' },
    blue: { label: '晴空', accent: '#2563eb', soft: 'rgba(37,99,235,.14)', grad: 'linear-gradient(135deg,#2563eb 0%,#38bdf8 100%)' }
  };
  var FONT_LABEL = { standard: '标准', large: '较大', xlarge: '大字', system: '跟随系统' };
  var DENSITY_LABEL = { compact: '紧凑', standard: '标准', cozy: '宽松' };
  var MOTION_LABEL = { standard: '标准', reduce: '减弱', off: '关闭' };
  var state = { maskedNodes: [], maskObserver: null, maskTimer: null, observer: null, lastBackup: null, undoReady: false };

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function get(k, fb) { try { var v = localStorage.getItem(k); return v == null ? fb : v; } catch (_) { return fb; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }
  function isPrivacyOn() { return get(PRIVACY_KEY, '0') === '1'; }
  function isGreetingHidden() { return get(GREETING_KEY, '1') === '0'; }
  function continueEnabled() { return get(CONT_KEY, '1') !== '0'; }
  function getAccent() { var a = get(ACCENT_KEY, 'default'); return ACCENTS[a] ? a : 'default'; }
  function getFont() { var v = get(FONT_KEY, 'standard'); return ['standard', 'large', 'xlarge', 'system'].indexOf(v) >= 0 ? v : 'standard'; }
  function getDensity() { var v = get(DENSITY_KEY, 'standard'); return ['compact', 'standard', 'cozy'].indexOf(v) >= 0 ? v : 'standard'; }
  function getMotionFromFx() {
    var lv = get(MOTION_KEY, '');
    if (['standard', 'reduce', 'off'].indexOf(lv) >= 0) return lv;
    try {
      var p = window.__wrFxBridge && window.__wrFxBridge.get ? window.__wrFxBridge.get() : { motion: true, lowPower: false };
      if (p.lowPower) return 'off';
      if (p.motion === false) return 'reduce';
    } catch (_) {}
    return 'standard';
  }

  /* ---------------- 撤销快照 ---------------- */
  function snapshot() {
    var b = {
      font: get(FONT_KEY, 'standard'), density: get(DENSITY_KEY, 'standard'), accent: get(ACCENT_KEY, 'default'),
      greeting: get(GREETING_KEY, '1'), cont: get(CONT_KEY, '1'), motion: getMotionFromFx(),
      privacy: get(PRIVACY_KEY, '0'), contrast: get(CONTRAST_KEY, '0'),
      fx: null, sound: null, petMode: 'normal'
    };
    try { b.fx = localStorage.getItem('wisdom_fx_prefs_v1'); } catch (_) {}
    try { b.sound = window.__wrSoundBridge ? window.__wrSoundBridge.get() : null; } catch (_) {}
    try { b.petMode = window.__wrPetPlusBridge ? window.__wrPetPlusBridge.settings().mode : 'normal'; } catch (_) {}
    return b;
  }
  function rememberUndo() { state.lastBackup = snapshot(); state.undoReady = true; updateUndoBtn(); }
  function restoreBackup(b) {
    if (!b) return;
    set(FONT_KEY, b.font); set(DENSITY_KEY, b.density); set(ACCENT_KEY, b.accent);
    set(GREETING_KEY, b.greeting); set(CONT_KEY, b.cont); set(MOTION_KEY, b.motion);
    set(PRIVACY_KEY, b.privacy); set(CONTRAST_KEY, b.contrast);
    try { if (b.fx === null) localStorage.removeItem('wisdom_fx_prefs_v1'); else localStorage.setItem('wisdom_fx_prefs_v1', b.fx); } catch (_) {}
    try { if (window.__wrFxBridge) { var p = JSON.parse(b.fx || 'null') || { motion: true, vibration: true, lowPower: false, scene: true, festival: true }; window.__wrFxBridge.set(p); } } catch (_) {}
    try { if (window.__wrSoundBridge && b.sound != null) window.__wrSoundBridge.set(b.sound); } catch (_) {}
    try { if (window.__wrPetPlusBridge) window.__wrPetPlusBridge.setSettings({ mode: b.petMode || 'normal' }); } catch (_) {}
    applyAll();
    try { window.__wrAppRefresh && window.__wrAppRefresh('today'); } catch (_) {}
    toast('已取消上次外观修改，恢复修改前设置');
  }
  function updateUndoBtn() {
    var b = document.getElementById('wr-pz-undo');
    if (!b) return;
    var txt = state.undoReady ? '↩ 取消上次修改' : '↩ 取消上次修改（暂无可撤销）';
    if (b.disabled !== !state.undoReady) b.disabled = !state.undoReady;
    if (b.textContent !== txt) b.textContent = txt;
  }

  /* ---------------- 应用设置 ---------------- */
  function applyAccent() {
    var key = getAccent(), a = ACCENTS[key] || ACCENTS.default;
    var body = document.body;
    if (!body) return;
    if (key === 'default') {
      ['--accent', '--accent-soft', '--accent-grad'].forEach(function (p) { body.style.removeProperty(p); });
    } else {
      body.style.setProperty('--accent', a.accent);
      body.style.setProperty('--accent-soft', a.soft);
      body.style.setProperty('--accent-grad', a.grad);
    }
    body.setAttribute('data-accent', key);
  }
  function applyMotion() {
    var lv = getMotionFromFx();
    var body = document.body;
    if (!body) return;
    body.setAttribute('data-motion-level', lv);
    body.classList.toggle('wr-pz-motion-off', lv === 'off');
    body.classList.toggle('wr-pz-motion-reduce', lv === 'reduce');
  }
  function applyAll() {
    var html = document.documentElement, body = document.body;
    if (!html || !body) return;
    var font = getFont(), density = getDensity(), accent = getAccent();
    html.setAttribute('data-font-size', font);
    body.setAttribute('data-font-size', font);
    html.setAttribute('data-density', density);
    body.setAttribute('data-density', density);
    body.classList.toggle('wr-hide-greeting', isGreetingHidden());
    body.classList.toggle('wr-high-contrast', get(CONTRAST_KEY, '0') === '1');
    body.classList.toggle('wr-privacy-mask', isPrivacyOn());
    applyAccent();
    applyMotion();
    if (isPrivacyOn()) applyMaskSoon(); else restoreMask();
    updateControls();
  }

  /* ---------------- 数字与金额隐私遮挡 ---------------- */
  var MASK_AMOUNT_RE = /([¥￥]\s*)\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*(元|块|CNY|分钟)/g;
  function maskString(s) {
    return String(s)
      .replace(/([¥￥]\s*)\d+(?:\.\d+)?/g, '$1***')
      .replace(/\d+(?:\.\d+)?\s*(元|块|CNY|分钟)/g, '*** $1')
      .replace(/\d{2,}/g, '***');
  }
  function shouldSkipNode(node) {
    var el = node.parentElement;
    if (!el) return true;
    if (el.closest('input, textarea, select, option, script, style, noscript, .wr-pz-section, #wr-pz-section, #wr-pet-settings-mask, #wr-pet-house-mask')) return true;
    // 避免遮挡日期/时间导航等纯数字时间标签造成不可读
    if (el.closest('.home-date-line, .wr-lt-range, .wr-lt-calendar, #wr-lt-edit-mask, #wr-lt-detail-mask')) return true;
    return false;
  }
  function maskRoot(root) {
    if (!root || !document.body.contains(root)) return;
    try {
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: function (n) {
          if (!n.nodeValue || !/\d/.test(n.nodeValue)) return NodeFilter.FILTER_REJECT;
          if (n.nodeValue.indexOf('***') >= 0) return NodeFilter.FILTER_REJECT;
          if (shouldSkipNode(n)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      var nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach(function (n) {
        var masked = maskString(n.nodeValue);
        if (masked !== n.nodeValue) {
          if (n.__wrOrig == null) n.__wrOrig = n.nodeValue;
          if (state.maskedNodes.indexOf(n) < 0) state.maskedNodes.push(n);
          n.nodeValue = masked;
        }
      });
    } catch (_) {}
  }
  function applyMaskNow() {
    if (!isPrivacyOn()) return;
    $$('#main-stage, #modal-backdrop:not(.hidden), .wr-auth-mask, #cmd-backdrop:not(.hidden), .home-head, #wr-today-focus').forEach(maskRoot);
  }
  function applyMaskSoon() {
    if (!isPrivacyOn()) return;
    if (state.maskTimer) return;
    state.maskTimer = setTimeout(function () { state.maskTimer = null; applyMaskNow(); }, 40);
  }
  function restoreMask() {
    state.maskedNodes.forEach(function (n) {
      try { if (n && n.__wrOrig != null) { n.nodeValue = n.__wrOrig; delete n.__wrOrig; } } catch (_) {}
    });
    state.maskedNodes = [];
  }
  function startMaskObserver() {
    if (state.maskObserver) return;
    try {
      state.maskObserver = new MutationObserver(function () {
        if (isPrivacyOn()) applyMaskSoon();
      });
      state.maskObserver.observe(document.body, { childList: true, subtree: true });
    } catch (_) {}
  }
  startMaskObserver();

  /* ---------------- 控件值同步 ---------------- */
  function updateControls() {
    var font = document.getElementById('wr-pz-font'); if (font && font.value !== getFont()) font.value = getFont();
    var den = document.getElementById('wr-pz-density'); if (den && den.value !== getDensity()) den.value = getDensity();
    $$('[data-pz-accent]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-pz-accent') === getAccent()); b.setAttribute('aria-pressed', b.getAttribute('data-pz-accent') === getAccent() ? 'true' : 'false'); });
    var g = document.getElementById('wr-pz-greeting'); if (g) g.checked = !isGreetingHidden();
    var c = document.getElementById('wr-pz-continue'); if (c) c.checked = continueEnabled();
    var m = document.getElementById('wr-pz-motion'); if (m && m.value !== getMotionFromFx()) m.value = getMotionFromFx();
    var s = document.getElementById('wr-pz-sound'); if (s) { var on = true; try { on = window.__wrSoundBridge ? window.__wrSoundBridge.get() : s.checked; } catch (_) {} s.checked = !!on; }
    var v = document.getElementById('wr-pz-vibrate'); if (v) { var vv = true; try { vv = window.__wrFxBridge && window.__wrFxBridge.get ? window.__wrFxBridge.get().vibration !== false : v.checked; } catch (_) {} v.checked = !!vv; }
    var p = document.getElementById('wr-pz-pet'); if (p) { var pm = 'normal'; try { pm = window.__wrPetPlusBridge ? window.__wrPetPlusBridge.settings().mode : 'normal'; } catch (_) {} if (p.value !== pm) p.value = pm; }
    var pr = document.getElementById('wr-pz-privacy'); if (pr) pr.checked = isPrivacyOn();
    var hc = document.getElementById('wr-pz-contrast'); if (hc) hc.checked = get(CONTRAST_KEY, '0') === '1';
    var sb = document.getElementById('wr-smart-continue-toggle');
    if (sb) { var stxt = continueEnabled() ? '已开启' : '已关闭'; if (sb.textContent !== stxt) sb.textContent = stxt; }
    updateUndoBtn();
  }

  /* ---------------- 面板 ---------------- */
  function panelHtml() {
    var accentBtns = Object.keys(ACCENTS).map(function (k) {
      var a = ACCENTS[k];
      return '<button type="button" class="wr-pz-accent-btn' + (k === getAccent() ? ' active' : '') + '" data-pz-accent="' + k + '" aria-pressed="' + (k === getAccent() ? 'true' : 'false') + '" title="' + esc(a.label) + '">' +
        (k === 'default' ? '<span class="wr-pz-accent-def">默认</span>' : '<span class="wr-pz-accent-dot" style="background:' + a.accent + '"></span>') + '<span>' + esc(a.label) + '</span></button>';
    }).join('');
    return '<div class="section-heading" style="margin-bottom:10px;">外观与个性化</div>' +
      '<div class="glass-card setting-list stagger-item wr-pz-section" id="wr-pz-section" style="--i:1;margin-bottom:18px;">' +
        '<div class="setting-row"><div class="setting-text"><div class="setting-title">字体大小</div><div class="setting-sub">标准 / 较大 / 大字 / 跟随系统；两套排版与深浅主题保持一致</div></div>' +
          '<select id="wr-pz-font" class="wr-auth-input wr-smart-select" aria-label="字体大小">' + Object.keys(FONT_LABEL).map(function (k) { return '<option value="' + k + '">' + FONT_LABEL[k] + '</option>'; }).join('') + '</select></div>' +
        '<div class="setting-row"><div class="setting-text"><div class="setting-title">信息密度</div><div class="setting-sub">紧凑 / 标准 / 宽松；只调整间距与卡片留白，不改变功能</div></div>' +
          '<select id="wr-pz-density" class="wr-auth-input wr-smart-select" aria-label="信息密度">' + Object.keys(DENSITY_LABEL).map(function (k) { return '<option value="' + k + '">' + DENSITY_LABEL[k] + '</option>'; }).join('') + '</select></div>' +
        '<div class="setting-row" style="flex-wrap:wrap;gap:8px;"><div class="setting-text"><div class="setting-title">强调色</div><div class="setting-sub">优先使用现有主题变量，深浅主题与两套排版实时生效</div></div>' +
          '<div class="wr-pz-accents" role="group" aria-label="强调色">' + accentBtns + '</div></div>' +
        '<div class="setting-row"><div class="setting-text"><div class="setting-title">首页问候显示</div><div class="setting-sub">关闭后保留日期与页面结构，只隐藏称呼问候</div></div>' +
          '<label class="wr-pz-switch"><input type="checkbox" id="wr-pz-greeting"> 显示</label></div>' +
        '<div class="setting-row"><div class="setting-text"><div class="setting-title">首页续接显示</div><div class="setting-sub">与「智能与提醒 → 续接建议」使用同一个开关</div></div>' +
          '<label class="wr-pz-switch"><input type="checkbox" id="wr-pz-continue"> 显示</label></div>' +
        '<div class="setting-row"><div class="setting-text"><div class="setting-title">动效等级</div><div class="setting-sub">标准 / 减弱 / 关闭；复用现有动效与低功耗开关，关闭后停止不必要渲染</div></div>' +
          '<select id="wr-pz-motion" class="wr-auth-input wr-smart-select" aria-label="动效等级">' + Object.keys(MOTION_LABEL).map(function (k) { return '<option value="' + k + '">' + MOTION_LABEL[k] + '</option>'; }).join('') + '</select></div>' +
        '<div class="setting-row"><div class="setting-text"><div class="setting-title">声音</div><div class="setting-sub">与顶部声音按钮同步</div></div>' +
          '<label class="wr-pz-switch"><input type="checkbox" id="wr-pz-sound"> 开启</label></div>' +
        '<div class="setting-row"><div class="setting-text"><div class="setting-title">震动反馈</div><div class="setting-sub">与外观区的震动开关同步</div></div>' +
          '<label class="wr-pz-switch"><input type="checkbox" id="wr-pz-vibrate"> 允许</label></div>' +
        '<div class="setting-row"><div class="setting-text"><div class="setting-title">小黑显示偏好</div><div class="setting-sub">安静 / 正常 / 活跃 / 完全隐藏；更多参数可在小黑陪伴设置中调整</div></div>' +
          '<div class="wr-pz-inline"><select id="wr-pz-pet" class="wr-auth-input wr-smart-select" aria-label="小黑显示偏好"><option value="quiet">安静陪伴</option><option value="normal">正常陪伴</option><option value="active">活跃陪伴</option><option value="hidden">完全隐藏</option></select>' +
          '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-pz-pet-more">更多小黑设置</button></div></div>' +
        '<div class="setting-row"><div class="setting-text"><div class="setting-title">模块隐藏与排序</div><div class="setting-sub">复用模块页的排序、隐藏与显示管理；隐藏只隐藏入口，不删除记录</div></div>' +
          '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-pz-module-manage">打开模块管理</button></div>' +
        '<div class="setting-row"><div class="setting-text"><div class="setting-title">数字与金额隐私遮挡</div><div class="setting-sub">在页面与弹层中用 *** 遮挡金额与较长数字，便于在公共场合查看</div></div>' +
          '<label class="wr-pz-switch"><input type="checkbox" id="wr-pz-privacy"> 遮挡</label></div>' +
        '<div class="setting-row"><div class="setting-text"><div class="setting-title">高对比度</div><div class="setting-sub">增强文字与边框对比度，适合强光或视力辅助场景</div></div>' +
          '<label class="wr-pz-switch"><input type="checkbox" id="wr-pz-contrast"> 开启</label></div>' +
        '<div class="setting-row" style="flex-wrap:wrap;gap:8px;"><div class="setting-text"><div class="setting-title">恢复默认与取消修改</div><div class="setting-sub">各类别可单独恢复默认；所有修改实时预览，也可取消上次修改</div></div>' +
          '<div class="wr-pz-reset-btns">' +
            '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-pz-undo">↩ 取消上次修改</button>' +
            '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-pz-reset-display">恢复显示默认</button>' +
            '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-pz-reset-color">恢复颜色与动效默认</button>' +
            '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-pz-reset-pet">恢复小黑默认</button>' +
          '</div></div>' +
      '</div>';
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function ensurePanel() {
    try {
      var mount = document.getElementById('wr-appearance-mount');
      if (!mount) return;
      if (mount.querySelector('#wr-pz-section')) { updateControls(); return; }
      var section = mount.querySelector('#wr-appearance-section');
      if (!section) {
        // 若外观区尚未挂载，先放一个容器等待下一次观察
        if (mount.children.length === 0) return;
      }
      var wrap = document.createElement('div');
      wrap.id = 'wr-pz-wrap';
      wrap.innerHTML = panelHtml();
      var node = wrap.firstElementChild;
      if (section && section.parentNode) {
        if (section.nextElementSibling && section.nextElementSibling.id === 'wr-pz-extra-wrap') section.parentNode.insertBefore(wrap, section.nextElementSibling);
        else section.parentNode.insertBefore(wrap, section.nextSibling);
      } else mount.appendChild(wrap);
      updateControls();
    } catch (_) {}
  }
  try {
    state.observer = new MutationObserver(function () { ensurePanel(); });
    state.observer.observe(document.body, { childList: true, subtree: true });
  } catch (_) {}
  ensurePanel();
  applyAll();

  /* ---------------- 事件 ---------------- */
  function bindChange(id, fn) {
    // 用委托在 document change 中处理，避免面板重挂丢监听
  }
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t) return;
    if (t.id === 'wr-pz-font') { rememberUndo(); set(FONT_KEY, t.value); applyAll(); toast('字体大小：' + (FONT_LABEL[t.value] || t.value)); return; }
    if (t.id === 'wr-pz-density') { rememberUndo(); set(DENSITY_KEY, t.value); applyAll(); toast('信息密度：' + (DENSITY_LABEL[t.value] || t.value)); return; }
    if (t.id === 'wr-pz-greeting') { rememberUndo(); set(GREETING_KEY, t.checked ? '1' : '0'); applyAll(); toast(t.checked ? '已显示首页问候' : '已隐藏首页问候'); return; }
    if (t.id === 'wr-pz-continue') { rememberUndo(); set(CONT_KEY, t.checked ? '1' : '0'); applyAll(); try { window.__wrAppRefresh && window.__wrAppRefresh('today'); } catch (_) {} toast(t.checked ? '已开启首页续接显示' : '已关闭首页续接显示'); return; }
    if (t.id === 'wr-pz-motion') {
      rememberUndo(); var lv = t.value; set(MOTION_KEY, lv);
      try { if (window.__wrFxBridge) window.__wrFxBridge.set({ motion: lv === 'standard', lowPower: lv === 'off' }); } catch (_) {}
      applyAll(); toast('动效等级：' + (MOTION_LABEL[lv] || lv)); return;
    }
    if (t.id === 'wr-pz-sound') { rememberUndo(); try { if (window.__wrSoundBridge) window.__wrSoundBridge.set(!!t.checked); } catch (_) {} updateControls(); toast(t.checked ? '已开启声音' : '已关闭声音'); return; }
    if (t.id === 'wr-pz-vibrate') { rememberUndo(); try { if (window.__wrFxBridge) window.__wrFxBridge.set({ vibration: !!t.checked }); } catch (_) {} updateControls(); toast(t.checked ? '已开启震动反馈' : '已关闭震动反馈'); return; }
    if (t.id === 'wr-pz-pet') {
      rememberUndo();
      try { if (window.__wrPetPlusBridge) window.__wrPetPlusBridge.setSettings({ mode: t.value }); if (window.__wrRefreshPetMode) window.__wrRefreshPetMode(); } catch (_) {}
      updateControls(); toast('小黑显示偏好已更新'); return;
    }
    if (t.id === 'wr-pz-privacy') { rememberUndo(); set(PRIVACY_KEY, t.checked ? '1' : '0'); applyAll(); if (t.checked) applyMaskNow(); toast(t.checked ? '已开启数字与金额隐私遮挡' : '已关闭隐私遮挡'); return; }
    if (t.id === 'wr-pz-contrast') { rememberUndo(); set(CONTRAST_KEY, t.checked ? '1' : '0'); applyAll(); toast(t.checked ? '已开启高对比度' : '已关闭高对比度'); return; }
  });
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var acc = t.closest('[data-pz-accent]');
    if (acc) {
      e.preventDefault(); rememberUndo(); set(ACCENT_KEY, acc.getAttribute('data-pz-accent')); applyAll();
      toast('强调色：' + (ACCENTS[getAccent()] || ACCENTS.default).label); return;
    }
    if (t.closest('#wr-pz-undo')) {
      e.preventDefault();
      if (!state.lastBackup) { toast('还没有可取消的外观修改'); return; }
      var b = state.lastBackup; state.lastBackup = null; state.undoReady = false; updateUndoBtn();
      restoreBackup(b); return;
    }
    if (t.closest('#wr-pz-pet-more')) { e.preventDefault(); try { if (window.__wrPetPlusBridge) window.__wrPetPlusBridge.openSettings(); } catch (_) {} return; }
    if (t.closest('#wr-pz-module-manage')) {
      e.preventDefault();
      try {
        var dock = document.querySelector('.dock-item[data-tab="modules"]');
        if (dock) dock.click();
        setTimeout(function () {
          try {
            var btn = document.getElementById('wb-manage-btn') || document.querySelector('[data-wb-simple-manage]');
            if (btn) btn.click();
          } catch (_) {}
        }, 420);
      } catch (_) {}
      return;
    }
    if (t.closest('#wr-pz-reset-display')) {
      e.preventDefault(); rememberUndo();
      set(FONT_KEY, 'standard'); set(DENSITY_KEY, 'standard'); set(GREETING_KEY, '1'); set(CONT_KEY, '1');
      applyAll(); try { window.__wrAppRefresh && window.__wrAppRefresh('today'); } catch (_) {}
      toast('已恢复显示默认（字号/密度/问候/续接）'); return;
    }
    if (t.closest('#wr-pz-reset-color')) {
      e.preventDefault(); rememberUndo();
      set(ACCENT_KEY, 'default'); set(MOTION_KEY, 'standard'); set(CONTRAST_KEY, '0'); set(PRIVACY_KEY, '0');
      try { if (window.__wrFxBridge) window.__wrFxBridge.set({ motion: true, lowPower: false, vibration: true }); } catch (_) {}
      try { if (window.__wrSoundBridge) window.__wrSoundBridge.set(true); } catch (_) {}
      applyAll(); toast('已恢复颜色、动效、声音与对比度默认'); return;
    }
    if (t.closest('#wr-pz-reset-pet')) {
      e.preventDefault(); rememberUndo();
      try { if (window.__wrPetPlusBridge) window.__wrPetPlusBridge.setSettings({ mode: 'normal', size: 'md', animation: 'normal', displayTime: 'always' }); } catch (_) {}
      updateControls(); toast('已恢复小黑显示默认'); return;
    }
  });

  setInterval(function () { try { if (document.getElementById('wr-pz-section')) updateControls(); } catch (_) {} }, 900);
  window.addEventListener('wr:memory-changed', function () {});

  window.__wrPersonalizeBridge = {
    apply: applyAll,
    state: function () {
      return {
        font: getFont(), density: getDensity(), accent: getAccent(), greetingHidden: isGreetingHidden(), continueEnabled: continueEnabled(),
        motion: getMotionFromFx(), privacy: isPrivacyOn(), contrast: get(CONTRAST_KEY, '0') === '1',
        fx: window.__wrFxBridge ? window.__wrFxBridge.get() : null,
        sound: window.__wrSoundBridge ? window.__wrSoundBridge.get() : null,
        petMode: window.__wrPetPlusBridge ? window.__wrPetPlusBridge.settings().mode : 'normal',
        undoReady: state.undoReady, maskedCount: state.maskedNodes.length
      };
    },
    set: function (key, val) {
      rememberUndo();
      if (key === 'font') set(FONT_KEY, val);
      else if (key === 'density') set(DENSITY_KEY, val);
      else if (key === 'accent') set(ACCENT_KEY, val);
      else if (key === 'greeting') set(GREETING_KEY, val ? '1' : '0');
      else if (key === 'continue') set(CONT_KEY, val ? '1' : '0');
      else if (key === 'motion') { set(MOTION_KEY, val); try { window.__wrFxBridge.set({ motion: val === 'standard', lowPower: val === 'off' }); } catch (_) {} }
      else if (key === 'privacy') set(PRIVACY_KEY, val ? '1' : '0');
      else if (key === 'contrast') set(CONTRAST_KEY, val ? '1' : '0');
      applyAll(); if (key === 'privacy' && val) applyMaskNow();
      return this.state();
    },
    undo: function () { var b = state.lastBackup; if (!b) return false; state.lastBackup = null; state.undoReady = false; restoreBackup(b); return true; },
    resetDisplay: function () { var b = document.getElementById('wr-pz-reset-display'); if (b) b.click(); },
    resetColor: function () { var b = document.getElementById('wr-pz-reset-color'); if (b) b.click(); },
    resetPet: function () { var b = document.getElementById('wr-pz-reset-pet'); if (b) b.click(); },
    mask: applyMaskNow, accents: Object.keys(ACCENTS).map(function (k) { return { key: k, label: ACCENTS[k].label, accent: ACCENTS[k].accent }; })
  };
})();
