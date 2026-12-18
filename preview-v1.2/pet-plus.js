/* ==========================================================================
   task-030 · 小黑陪伴系统升级
   - 四档陪伴：安静 / 正常 / 活跃 / 完全隐藏（模式覆盖优先，其次个人设置）
   - 个人设置：大小、位置、出现频率、气泡频率、动画强度、显示时间、晚间提示授权
   - 情境反馈：专注安静学习、完成任务短庆祝（节流）、晚间轻提示、久未打开自然欢迎
   - 首页重点 / 小智气泡读取同一个当前重点对象；输入/弹层/关键按钮附近自动避让（沿用）
   - 小黑小屋：个人纪念物、可选背景、完成目标解锁装饰、陪伴动作（不影响核心功能）
   ========================================================================== */
(function () {
  'use strict';
  var SET_KEY = 'wisdom_pet_settings_v1';
  var ACTIVE_KEY = 'wisdom_pet_last_active_v1';
  var TOKEN_KEY = 'wisdom_auth_token_v1';
  var EMAIL_KEY = 'wisdom_auth_email_v1';
  var POS = { br: [0.92, 0.76], bl: [0.06, 0.76], tr: [0.92, 0.22], tl: [0.06, 0.22] };
  var POS_LABEL = { br: '右下', bl: '左下', tr: '右上', tl: '左上' };
  var BG_OPTS = [['default', '默认暖白'], ['sunny', '暖阳'], ['starry', '星夜'], ['forest', '森林'], ['white', '纯白']];
  var MODE_LABEL = { quiet: '安静陪伴', normal: '正常陪伴', active: '活跃陪伴', hidden: '完全隐藏' };
  var ANIM_OPTS = [['off', '关闭'], ['low', '低'], ['normal', '标准'], ['high', '活跃']];
  var state = { lastBubbleAt: 0, lastCelebrateAt: 0, lastCelebrateKey: '', settings: null, timer: null };

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function readJSON(k, fb) { try { var r = localStorage.getItem(k); return r == null ? fb : JSON.parse(r); } catch (_) { return fb; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }
  function ownerKey() {
    try {
      if (!localStorage.getItem(TOKEN_KEY)) return '__local__';
      return String(localStorage.getItem(EMAIL_KEY) || 'account').trim().toLowerCase() || 'account';
    } catch (_) { return '__local__'; }
  }
  function defaultSettings() {
    var legacyMode = 'normal';
    try { if (localStorage.getItem('wisdom_xh_quiet_v1') === '0') legacyMode = 'quiet'; } catch (_) {}
    return { mode: legacyMode, size: 'md', position: 'br', appearFrequency: 'normal', bubbleFrequency: 'normal', animation: 'normal',
      displayTime: 'always', timeFrom: '08:00', timeTo: '22:00', eveningPrompt: false, lastEveningDate: '',
      house: { mementos: [], background: 'default', equipped: [] } };
  }
  function normalizeSettings(s) {
    var d = defaultSettings();
    s = s && typeof s === 'object' ? s : {};
    var out = Object.assign({}, d, s);
    if (['quiet', 'normal', 'active', 'hidden'].indexOf(out.mode) < 0) out.mode = 'normal';
    if (['sm', 'md', 'lg'].indexOf(out.size) < 0) out.size = 'md';
    if (!POS[out.position]) out.position = 'br';
    if (['normal', 'often', 'rare'].indexOf(out.appearFrequency) < 0) out.appearFrequency = 'normal';
    if (['low', 'normal', 'high'].indexOf(out.bubbleFrequency) < 0) out.bubbleFrequency = 'normal';
    if (['off', 'low', 'normal', 'high'].indexOf(out.animation) < 0) out.animation = 'normal';
    if (['always', 'day', 'evening', 'custom'].indexOf(out.displayTime) < 0) out.displayTime = 'always';
    if (!/^\d{2}:\d{2}$/.test(out.timeFrom || '')) out.timeFrom = '08:00';
    if (!/^\d{2}:\d{2}$/.test(out.timeTo || '')) out.timeTo = '22:00';
    var h = s.house && typeof s.house === 'object' ? s.house : {};
    out.house = {
      mementos: Array.isArray(h.mementos) ? h.mementos.filter(function (m) { return m && typeof m === 'object' && m.title; }).slice(0, 30) : [],
      background: BG_OPTS.some(function (b) { return b[0] === h.background; }) ? h.background : 'default',
      equipped: Array.isArray(h.equipped) ? h.equipped.filter(function (x) { return typeof x === 'string'; }).slice(0, 10) : []
    };
    return out;
  }
  function readSettings() {
    var all = readJSON(SET_KEY, null);
    if (!all || all.version !== 1 || !all.byOwner || typeof all.byOwner !== 'object') all = { version: 1, byOwner: {} };
    var k = ownerKey();
    var s = normalizeSettings(all.byOwner[k]);
    state.settings = s;
    return s;
  }
  function saveSettings(s) {
    var all = readJSON(SET_KEY, null);
    if (!all || all.version !== 1 || !all.byOwner || typeof all.byOwner !== 'object') all = { version: 1, byOwner: {} };
    all.byOwner[ownerKey()] = normalizeSettings(s);
    writeJSON(SET_KEY, all);
    state.settings = normalizeSettings(s);
    // 兼容既有「安静陪伴」偏好键，保持旧菜单/旧逻辑一致
    try {
      if (state.settings.mode === 'quiet' || state.settings.mode === 'hidden') localStorage.setItem('wisdom_xh_quiet_v1', '0');
      else localStorage.removeItem('wisdom_xh_quiet_v1');
    } catch (_) {}
    applyPetPlus();
  }
  function patchSettings(patch) {
    var s = Object.assign({}, readSettings(), patch || {});
    saveSettings(s);
    return s;
  }
  function modeOverride() {
    try { if (typeof window.__wrModePetMode === 'function') { var ov = window.__wrModePetMode(); if (ov) return ov; } } catch (_) {}
    return '';
  }
  function effectiveMode() {
    var ov = modeOverride();
    if (ov) return ov;
    var s = readSettings();
    return s.mode || 'normal';
  }
  function parseHM(str) { var m = /^(\d{2}):(\d{2})$/.exec(String(str || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; }
  function inDisplayTime(s, now) {
    if (s.displayTime === 'always') return true;
    var mins = now.getHours() * 60 + now.getMinutes();
    if (s.displayTime === 'day') return mins >= 6 * 60 && mins < 18 * 60;
    if (s.displayTime === 'evening') return mins >= 18 * 60 || mins < 6 * 60;
    var from = parseHM(s.timeFrom), to = parseHM(s.timeTo);
    if (from <= to) return mins >= from && mins <= to;
    return mins >= from || mins <= to;
  }

  /* ---------------- 当前重点对象（首页重点 / 小智气泡同源） ---------------- */
  function currentFocus() {
    var root = document.getElementById('wr-today-focus');
    if (!root) return null;
    var titleEl = root.querySelector('.home-focus-title') || root.querySelector('#wr-today-focus-title');
    var metaEl = root.querySelector('.home-focus-meta');
    var srcEl = root.querySelector('.home-focus-source');
    var title = titleEl ? String(titleEl.textContent || '').trim() : '';
    if (!title) return null;
    return {
      title: title, meta: metaEl ? String(metaEl.textContent || '').trim() : '',
      source: srcEl ? String(srcEl.textContent || '').trim() : '',
      kind: root.getAttribute('data-focus-kind') || '', id: root.getAttribute('data-focus-id') || '',
      action: root.getAttribute('data-home-focus-act') || '', empty: root.getAttribute('data-home-empty') === '1'
    };
  }
  function focusBubbleText() {
    var f = currentFocus();
    if (!f || f.empty || /还没有安排/.test(f.title)) return '今天先做一件小事就好，我会安静陪着你 ✨';
    return '今天先做：「' + f.title.slice(0, 34) + '」。' + (f.kind === 'event' ? '需要我陪你一起看日程吗？' : (f.kind === 'focus' ? '专注进行中，我在旁边安静等你 🎧' : '先从这件小事开始吧 ✨'));
  }
  window.__wrCurrentFocusObject = currentFocus;
  function wrapPetThought() {
    try {
      var wd = window.WisdomData || window.D;
      if (!wd || typeof wd.pickPetThought !== 'function' || wd.pickPetThought.__wrFocusWrapped) return;
      var orig = wd.pickPetThought;
      var wrapped = function (st) {
        var f = currentFocus();
        if (f && !f.empty && f.title && !/还没有安排/.test(f.title)) return focusBubbleText();
        return orig.apply(this, arguments);
      };
      wrapped.__wrFocusWrapped = true;
      wd.pickPetThought = wrapped;
    } catch (_) {}
  }
  wrapPetThought();

  /* ---------------- 气泡/庆祝节流与情境 ---------------- */
  function bubbleIntervalMs() {
    var s = readSettings();
    var base = s.bubbleFrequency === 'high' ? 8000 : (s.bubbleFrequency === 'low' ? 60000 : 25000);
    if (s.appearFrequency === 'rare') base = Math.round(base * 1.8);
    else if (s.appearFrequency === 'often') base = Math.round(base * 0.7);
    if (s.mode === 'active') base = Math.round(base * 0.7);
    return base;
  }
  window.__wrPetBubbleGate = function () {
    try {
      var mode = effectiveMode();
      if (mode === 'quiet' || mode === 'hidden') return false;
      var s = readSettings();
      if (!inDisplayTime(s, new Date())) return false;
      if (state.lastBubbleAt && Date.now() - state.lastBubbleAt < bubbleIntervalMs()) return false;
      return true;
    } catch (_) { return true; }
  };
  window.__wrPetBubbleMark = function () { state.lastBubbleAt = Date.now(); };
  window.__wrPetCelebrateGate = function (key) {
    try {
      var mode = effectiveMode();
      if (mode === 'quiet' || mode === 'hidden') return false;
      var now = Date.now();
      if (state.lastCelebrateAt && now - state.lastCelebrateAt < 3000) return false;
      state.lastCelebrateAt = now; state.lastCelebrateKey = key || '';
      return true;
    } catch (_) { return true; }
  };
  window.__wrPetEffectiveMode = effectiveMode;
  window.__wrPetModeOverride = modeOverride;

  /* ---------------- 显示/尺寸/动效/时间覆盖 ---------------- */
  function applyPetPlus() {
    var s = readSettings();
    var mode = effectiveMode();
    var body = document.body;
    if (!body) return;
    var hiddenByTime = !inDisplayTime(s, new Date());
    body.classList.toggle('wr-pet-mode-hidden', mode === 'hidden');
    body.classList.toggle('wr-pet-time-hidden', hiddenByTime);
    body.setAttribute('data-pet-size', s.size);
    body.setAttribute('data-pet-anim', s.animation);
    body.setAttribute('data-pet-appear', s.appearFrequency);
    body.setAttribute('data-pet-bubble-freq', s.bubbleFrequency);
    var root = document.getElementById('pet-root');
    if (root) root.setAttribute('data-pet-mode', mode);
    try { if (typeof window.__wrPetModeOverrideState !== 'undefined') {} } catch (_) {}
    if (mode === 'quiet' || mode === 'hidden') {
      try { if (typeof window.__wrPetClearBubble === 'function') window.__wrPetClearBubble(); } catch (_) {}
    }
    syncDecorOverlay();
    updatePetSwitchUi();
    renderSettingsModalIfOpen();
  }
  window.__wrPetPlusApply = applyPetPlus;

  function computeDecorations() {
    var st = readJSON('wisdom_platform_web_v1', {}) || {};
    var goals = readJSON('wisdom_goal_plans_v1', []) || [];
    var focus = readJSON('wisdom_focus_records_v1', []) || [];
    var tl = readJSON('wisdom_timeline_events_v1', []) || [];
    var owner = ownerKey();
    var firstPlan = false, firstGoal = false, totalMin = 0;
    goals.forEach(function (p) {
      if (!p) return;
      var steps = [];
      (Array.isArray(p.phases) ? p.phases : []).forEach(function (ph) { (ph && Array.isArray(ph.steps) ? ph.steps : []).forEach(function (s) { if (s) steps.push(s); }); });
      if ((p.first_action && p.first_action.done) || steps.some(function (s) { return s.done; })) firstPlan = true;
      if (p.status === 'completed' || p.status === 'done' || p.completed === true || (steps.length > 0 && steps.every(function (s) { return s.done; }))) firstGoal = true;
    });
    focus.forEach(function (r) { if (!r) return; if (r.taskOwner && r.taskOwner !== owner) return; totalMin += Number(r.actualMinutes || r.minutes || 0) || 0; });
    var hasReview = tl.some(function (e) { return e && (e.type === 'review' || /回顾|复盘/.test(String(e.title || '') + String(e.content || ''))); });
    var s = readSettings();
    return [
      { id: 'decor_sprout', emoji: '🌱', title: '小绿芽', desc: '完成第一次学习计划步骤', unlocked: firstPlan },
      { id: 'decor_focus', emoji: '🎧', title: '专注耳机', desc: '累计专注 10 小时（当前 ' + Math.round(totalMin) + '/600 分钟）', unlocked: totalMin >= 600 },
      { id: 'decor_trophy', emoji: '🏆', title: '小奖杯', desc: '完成第一个长期目标', unlocked: firstGoal },
      { id: 'decor_moon', emoji: '🌙', title: '月光挂饰', desc: '写下一份个人回顾', unlocked: hasReview },
      { id: 'decor_plant', emoji: '🪴', title: '纪念盆栽', desc: '在小屋添加一条个人纪念物', unlocked: (s.house.mementos || []).length > 0 }
    ];
  }
  function syncDecorOverlay() {
    try {
      var root = document.getElementById('pet-root');
      if (!root) return;
      var s = readSettings();
      var decos = computeDecorations().filter(function (x) { return x.unlocked && s.house.equipped.indexOf(x.id) >= 0; });
      var existing = root.querySelector('#wr-pet-decor-overlay');
      if (!decos.length) { if (existing) existing.remove(); return; }
      if (!existing) {
        existing = document.createElement('span');
        existing.id = 'wr-pet-decor-overlay'; existing.className = 'wr-pet-decor-overlay'; existing.setAttribute('aria-hidden', 'true');
        root.appendChild(existing);
      }
      var txt = decos.map(function (d) { return d.emoji; }).join('');
      if (existing.textContent !== txt) existing.textContent = txt;
    } catch (_) {}
  }

  /* ---------------- 晚间轻提示 & 欢迎回来 ---------------- */
  function maybeEveningPrompt(force) {
    var s = readSettings();
    var now = new Date();
    var h = now.getHours();
    if (!s.eveningPrompt && !force) return null;
    if (!force && (h < 20 || h >= 23)) return null;
    var today = dateKey(now);
    if (!force && s.lastEveningDate === today) return null;
    var mode = effectiveMode();
    if (mode === 'quiet' || mode === 'hidden') return { shown: false, text: '晚上好，今天辛苦了。可以花一分钟回顾一下今天 🌙' };
    var text = '晚上好，今天辛苦了。可以花一分钟看看今天的回顾，然后早点休息 🌙';
    try { if (typeof window.__wrPetSay === 'function') window.__wrPetSay(text, 4200); } catch (_) {}
    if (!force) { s.lastEveningDate = today; saveSettingsSilent(s); }
    return { shown: true, text: text };
  }
  function saveSettingsSilent(s) {
    var all = readJSON(SET_KEY, null);
    if (!all || all.version !== 1 || !all.byOwner || typeof all.byOwner !== 'object') all = { version: 1, byOwner: {} };
    all.byOwner[ownerKey()] = normalizeSettings(s);
    writeJSON(SET_KEY, all);
  }
  function checkWelcome() {
    var all = readJSON(ACTIVE_KEY, null);
    if (!all || all.version !== 1 || !all.byOwner || typeof all.byOwner !== 'object') all = { version: 1, byOwner: {} };
    var k = ownerKey();
    var last = all.byOwner[k] || '';
    var today = dateKey(new Date());
    var welcome = '';
    if (last) {
      var d1 = new Date(last + 'T00:00:00'), d2 = new Date(today + 'T00:00:00');
      var days = Math.round((d2 - d1) / 86400000);
      if (days >= 3) welcome = '好久不见，欢迎回来。今天想从哪件小事开始？';
    }
    all.byOwner[k] = today;
    writeJSON(ACTIVE_KEY, all);
    if (welcome) {
      var mode = effectiveMode();
      if (mode !== 'quiet' && mode !== 'hidden') {
        setTimeout(function () { try { if (typeof window.__wrPetSay === 'function') window.__wrPetSay(welcome, 4600); } catch (_) {} }, 1500);
      }
    }
    return welcome;
  }

  /* ---------------- 小黑菜单 / 设置页入口 ---------------- */
  function ensureMenuExtras() {
    try {
      var menu = document.querySelector('#pet-root .pet-menu');
      if (!menu) return;
      if (menu.querySelector('[data-pet-plus-act]')) return;
      var houseBtn = document.createElement('button');
      houseBtn.type = 'button'; houseBtn.className = 'pet-menu-btn'; houseBtn.setAttribute('data-pet-plus-act', 'house');
      houseBtn.textContent = '🏠 小黑小屋';
      var setBtn = document.createElement('button');
      setBtn.type = 'button'; setBtn.className = 'pet-menu-btn'; setBtn.setAttribute('data-pet-plus-act', 'settings');
      setBtn.textContent = '🐾 陪伴设置';
      menu.appendChild(houseBtn); menu.appendChild(setBtn);
    } catch (_) {}
  }
  function ensureSettingsEntry() {
    try {
      var view = document.getElementById('view-settings');
      if (!view || !view.querySelector('#wr-appearance-mount')) return;
      if (view.querySelector('#wr-pet-plus-entry')) return;
      var card = document.createElement('div');
      card.id = 'wr-pet-plus-entry'; card.className = 'glass-card setting-list stagger-item';
      card.style.marginBottom = '18px';
      card.innerHTML = '<div class="setting-row wr-pet-switch-row"><div class="setting-text"><div class="setting-title">小黑开关</div><div class="setting-sub">开启时桌面显示小黑（默认开启）；关闭后隐藏，可随时重新打开</div></div>' +
        '<label class="wr-pet-show-toggle"><input type="checkbox" id="wr-pet-show-switch" checked><span>显示小黑</span></label></div>' +
        '<div class="setting-row"><div class="setting-text"><div class="setting-title">小黑陪伴</div><div class="setting-sub">安静/正常/活跃/完全隐藏、大小位置、显示时间与小黑小屋</div></div>' +
        '<div class="wr-pet-entry-btns"><button type="button" class="glass-btn wr-loop-small-btn" data-pet-plus-act="house">🏠 小黑小屋</button><button type="button" class="glass-btn wr-loop-small-btn" data-pet-plus-act="settings">🐾 陪伴设置</button></div></div>';
      var anchor = view.querySelector('#wr-smart-reminder-mount');
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(card, anchor.nextSibling);
      else view.appendChild(card);
      updatePetSwitchUi();
    } catch (_) {}
  }
  function petSwitchHiddenNow() {
    try { if (localStorage.getItem('wisdom_pet_hidden_v1') === '1') return true; } catch (_) {}
    try {
      var st = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}');
      if (st && st.pet && st.pet.hidden === true) return true;
    } catch (_) {}
    try { if (readSettings().mode === 'hidden') return true; } catch (_) {}
    try { if (modeOverride() === 'hidden') return true; } catch (_) {}
    try {
      var b = document.body;
      if (b && (b.classList.contains('wr-pet-hidden') || b.classList.contains('wr-pet-mode-hidden') || b.classList.contains('wr-mode-pet-hidden') || b.classList.contains('wr-pet-time-hidden'))) return true;
    } catch (_) {}
    return false;
  }
  function updatePetSwitchUi() {
    try {
      var cb = document.getElementById('wr-pet-show-switch');
      if (!cb) return;
      var on = !petSwitchHiddenNow();
      if (cb.checked !== on) cb.checked = on;
      cb.setAttribute('aria-checked', on ? 'true' : 'false');
    } catch (_) {}
  }
  function setPetVisible(visible) {
    var on = !!visible;
    if (on) {
      try { localStorage.removeItem('wisdom_pet_hidden_v1'); } catch (_) {}
      try { if (typeof window.__wrXiaoheiSetHidden === 'function') window.__wrXiaoheiSetHidden(false); } catch (_) {}
      try {
        var s = readSettings();
        var patch = {};
        if (s.mode === 'hidden') patch.mode = 'normal';
        if (document.body.classList.contains('wr-pet-time-hidden') || !inDisplayTime(s, new Date())) patch.displayTime = 'always';
        if (Object.keys(patch).length) patchSettings(patch);
      } catch (_) {}
      try {
        if (window.__wrModesBridge) {
          var ms = window.__wrModesBridge.state();
          if (ms && ms.settings && ms.settings.pet === 'hidden') window.__wrModesBridge.saveSettings(ms.active, { pet: 'inherit' });
        }
      } catch (_) {}
      try {
        ['wr-pet-hidden', 'wr-pet-mode-hidden', 'wr-pet-time-hidden', 'wr-mode-pet-hidden'].forEach(function (c) {
          document.body.classList.remove(c);
        });
      } catch (_) {}
      try { var root = document.getElementById('pet-root'); if (root) root.setAttribute('data-pet-hidden', '0'); } catch (_) {}
      try { if (typeof window.__wrPetCtl !== 'undefined' && window.__wrPetCtl && typeof window.__wrPetCtl.setHidden === 'function') window.__wrPetCtl.setHidden(false); } catch (_) {}
      try { if (typeof window.__wrRefreshPetMode === 'function') window.__wrRefreshPetMode(); } catch (_) {}
      try { document.dispatchEvent(new CustomEvent('wr:pet-state')); } catch (_) {}
    } else {
      try { if (typeof window.__wrXiaoheiSetHidden === 'function') window.__wrXiaoheiSetHidden(true); else { localStorage.setItem('wisdom_pet_hidden_v1', '1'); } } catch (_) {}
      try { document.body.classList.add('wr-pet-hidden'); } catch (_) {}
      try { var r = document.getElementById('pet-root'); if (r) r.setAttribute('data-pet-hidden', '1'); } catch (_) {}
      try { document.dispatchEvent(new CustomEvent('wr:pet-state')); } catch (_) {}
    }
    updatePetSwitchUi();
    try { document.dispatchEvent(new CustomEvent('wr:pet-visibility-changed', { detail: { visible: on } })); } catch (_) {}
    return on;
  }
  function ensureAll() { ensureMenuExtras(); ensureSettingsEntry(); syncDecorOverlay(); updatePetSwitchUi(); }
  try {
    var mo = new MutationObserver(function () { ensureAll(); });
    mo.observe(document.body, { childList: true, subtree: true });
  } catch (_) {}
  ensureAll();

  /* ---------------- 陪伴设置弹层 ---------------- */
  function closeSettings() { var m = document.getElementById('wr-pet-settings-mask'); if (m) m.remove(); }
  function renderSettingsModalIfOpen() {
    var mask = document.getElementById('wr-pet-settings-mask');
    if (!mask) return;
    renderSettingsModal(mask);
  }
  function renderSettingsModal(mask) {
    var s = readSettings();
    var mode = effectiveMode();
    var ov = modeOverride();
    var card = mask.querySelector('.wr-pet-settings-card');
    if (!card) return;
    var sel = function (id, opts, val) { return '<select class="glass-input" id="' + id + '">' + opts.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === val ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'; };
    card.innerHTML =
      '<div class="wr-auth-head"><div><div class="wr-auth-title">🐾 小黑陪伴设置</div><div class="wr-auth-sub">陪伴模式与显示参数只影响小黑，不影响你的记录；输入/弹层/关键按钮附近会自动避让。</div></div><button type="button" class="wr-auth-close" id="wr-pet-settings-close" aria-label="关闭陪伴设置">×</button></div>' +
      '<div class="wr-pet-plus-body">' +
        '<div class="wr-pet-plus-field"><div class="wr-pet-plus-label">陪伴模式' + (ov ? ('（当前受情境模式覆盖：' + MODE_LABEL[ov] + '）') : '') + '</div>' +
          '<div class="wr-pet-mode-btns" role="group" aria-label="陪伴模式">' + ['quiet', 'normal', 'active', 'hidden'].map(function (k) {
            return '<button type="button" class="wr-pet-mode-btn' + (s.mode === k ? ' active' : '') + '" data-pet-mode="' + k + '" aria-pressed="' + (s.mode === k ? 'true' : 'false') + '">' + MODE_LABEL[k] + '</button>';
          }).join('') + '</div>' +
          '<div class="wr-pet-plus-note">当前生效：' + esc(MODE_LABEL[mode] || mode) + ' · 安静陪伴不主动气泡；完全隐藏会收起小黑及光球入口。</div></div>' +
        '<div class="wr-pet-plus-grid">' +
          '<label class="wr-pet-plus-field">大小' + sel('wr-pet-size-select', [['sm', '小'], ['md', '标准'], ['lg', '大']], s.size) + '</label>' +
          '<label class="wr-pet-plus-field">位置' + sel('wr-pet-position', [['br', '右下'], ['bl', '左下'], ['tr', '右上'], ['tl', '左上']], s.position) + '</label>' +
          '<label class="wr-pet-plus-field">出现频率' + sel('wr-pet-appear', [['rare', '偶尔'], ['normal', '正常'], ['often', '经常']], s.appearFrequency) + '</label>' +
          '<label class="wr-pet-plus-field">气泡频率' + sel('wr-pet-bubble', [['low', '低'], ['normal', '正常'], ['high', '高']], s.bubbleFrequency) + '</label>' +
          '<label class="wr-pet-plus-field">动画强度' + sel('wr-pet-anim-select', ANIM_OPTS, s.animation) + '</label>' +
          '<label class="wr-pet-plus-field">显示时间' + sel('wr-pet-display', [['always', '全天'], ['day', '白天 6–18 点'], ['evening', '晚间 18–6 点'], ['custom', '自定义时段']], s.displayTime) + '</label>' +
        '</div>' +
        '<div class="wr-pet-plus-time-row' + (s.displayTime === 'custom' ? '' : ' hidden') + '" id="wr-pet-time-row">' +
          '<label>从 <input type="time" class="glass-input" id="wr-pet-time-from" value="' + esc(s.timeFrom) + '"></label>' +
          '<label>到 <input type="time" class="glass-input" id="wr-pet-time-to" value="' + esc(s.timeTo) + '"></label>' +
          '<span class="wr-pet-plus-note">时段外小黑隐藏，时段恢复后自动回来。</span>' +
        '</div>' +
        '<label class="wr-pet-plus-check"><input type="checkbox" id="wr-pet-evening-auth"' + (s.eveningPrompt ? ' checked' : '') + '> <span><b>允许晚间轻量提示</b><span class="wr-pet-plus-note">默认关闭。授权后仅在 20–23 点最多一次，提醒看看今天的回顾，不催促。</span></span></label>' +
        '<div class="wr-pet-plus-actions">' +
          '<button type="button" class="glass-btn wr-loop-small-btn" id="wr-pet-open-house">🏠 打开小黑小屋</button>' +
          '<button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-pet-settings-ok">完成</button>' +
        '</div>' +
      '</div>';
  }
  function openSettings(trigger) {
    closeSettings();
    var mask = document.createElement('div');
    mask.id = 'wr-pet-settings-mask'; mask.className = 'wr-auth-mask';
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-pet-settings-card" role="dialog" aria-modal="true" aria-label="小黑陪伴设置"></div>';
    document.body.appendChild(mask);
    renderSettingsModal(mask);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closeSettings(); });
  }

  /* ---------------- 小黑小屋 ---------------- */
  function closeHouse() { var m = document.getElementById('wr-pet-house-mask'); if (m) m.remove(); }
  function renderHouseModal() {
    var mask = document.getElementById('wr-pet-house-mask');
    if (!mask) return;
    var card = mask.querySelector('.wr-pet-house-card');
    if (!card) return;
    var s = readSettings();
    var decos = computeDecorations();
    var equipped = s.house.equipped || [];
    var bgLabel = (BG_OPTS.filter(function (b) { return b[0] === s.house.background; })[0] || BG_OPTS[0])[1];
    var memHtml = s.house.mementos.length ? s.house.mementos.map(function (m) {
      return '<div class="wr-pet-memento" data-memento-id="' + esc(m.id) + '"><span>🪙 ' + esc(m.title) + '</span><button type="button" class="wr-qc-link-btn danger" data-pet-memento-del="' + esc(m.id) + '" aria-label="删除纪念物 ' + esc(m.title) + '">删除</button></div>';
    }).join('') : '<div class="wr-pet-house-empty">还没有纪念物。可以把完成的小目标、想记住的话放进小屋，例如「第一次完成学习计划」。</div>';
    var decoHtml = decos.map(function (d) {
      var on = equipped.indexOf(d.id) >= 0;
      return '<div class="wr-pet-deco' + (d.unlocked ? ' unlocked' : '') + '" data-deco-id="' + esc(d.id) + '">' +
        '<span class="wr-pet-deco-emoji" aria-hidden="true">' + (d.unlocked ? d.emoji : '🔒') + '</span>' +
        '<span class="wr-pet-deco-main"><b>' + esc(d.title) + '</b><span>' + esc(d.desc) + '</span></span>' +
        (d.unlocked ? '<button type="button" class="glass-btn wr-loop-small-btn' + (on ? ' accent' : '') + '" data-pet-deco-toggle="' + esc(d.id) + '">' + (on ? '已佩戴' : '佩戴') + '</button>' : '<span class="wr-pet-deco-lock">未解锁</span>') +
      '</div>';
    }).join('');
    card.innerHTML =
      '<div class="wr-auth-head"><div><div class="wr-auth-title">🏠 小黑小屋</div><div class="wr-auth-sub">收藏个人纪念物、换可选背景、佩戴完成目标获得的装饰，也可以和小黑做个小动作；装饰不会挡住任何操作。</div></div><button type="button" class="wr-auth-close" id="wr-pet-house-close" aria-label="关闭小黑小屋">×</button></div>' +
      '<div class="wr-pet-house-preview" id="wr-pet-house-preview" data-house-bg="' + esc(s.house.background) + '">' +
        '<div class="wr-pet-house-pet">🐈‍⬛' + (equipped.length ? (' <span class="wr-pet-house-equipped">' + decos.filter(function (d) { return d.unlocked && equipped.indexOf(d.id) >= 0; }).map(function (d) { return d.emoji; }).join('') + '</span>') : '') + '</div>' +
        '<div class="wr-pet-house-bg-label">小屋背景：' + esc(bgLabel) + ' · 已在房间里的纪念物：' + s.house.mementos.length + ' 件</div>' +
      '</div>' +
      '<div class="wr-pet-house-section"><div class="wr-pet-plus-label">可选背景</div><div class="wr-pet-house-bgs">' +
        BG_OPTS.map(function (b) { return '<button type="button" class="wr-pet-bg-btn' + (b[0] === s.house.background ? ' active' : '') + '" data-pet-house-bg-opt="' + b[0] + '">' + esc(b[1]) + '</button>'; }).join('') +
      '</div></div>' +
      '<div class="wr-pet-house-section"><div class="wr-pet-plus-label">个人纪念物</div>' +
        '<div class="wr-pet-memento-add"><input type="text" class="glass-input" id="wr-pet-memento-input" maxlength="60" placeholder="例如：第一次完成学习计划"><button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-pet-memento-add">添加纪念物</button></div>' +
        '<div id="wr-pet-memento-list">' + memHtml + '</div></div>' +
      '<div class="wr-pet-house-section"><div class="wr-pet-plus-label">完成目标获得的装饰 <span class="wr-pet-plus-note">（仅完成真实目标/记录后解锁）</span></div><div id="wr-pet-deco-list">' + decoHtml + '</div></div>' +
      '<div class="wr-pet-house-section"><div class="wr-pet-plus-label">陪伴动作</div><div class="wr-pet-house-actions">' +
        '<button type="button" class="glass-btn wr-loop-small-btn" data-pet-house-action="pat">摸摸头</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" data-pet-house-action="cheer">给我打气</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" data-pet-house-action="rest">一起休息</button>' +
        '<button type="button" class="glass-btn wr-loop-small-btn" data-pet-house-action="celebrate">小庆祝</button>' +
      '</div><div class="wr-pet-plus-note">动作只是陪伴反馈，不会写入任何健康、学习或消费记录。</div></div>' +
      '<div class="wr-pet-plus-actions"><button type="button" class="glass-btn accent wr-loop-small-btn" id="wr-pet-house-ok">完成</button></div>';
  }
  function openHouse(trigger) {
    closeHouse();
    var mask = document.createElement('div');
    mask.id = 'wr-pet-house-mask'; mask.className = 'wr-auth-mask';
    mask.innerHTML = '<div class="wr-auth-card glass-card wr-pet-house-card" role="dialog" aria-modal="true" aria-label="小黑小屋"></div>';
    document.body.appendChild(mask);
    renderHouseModal();
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) closeHouse(); });
  }
  function houseAction(act) {
    var map = {
      pat: '摸摸头，小黑眯起眼睛蹭了蹭你 🐾',
      cheer: '慢慢来，你已经做得很好啦，我陪着你 ✨',
      rest: '一起歇一会儿吧，喝口水，看看远处 ☕',
      celebrate: '为今天的一点点进展鼓掌 🎉'
    };
    var text = map[act] || '我在呢 ✨';
    var mode = effectiveMode();
    if (mode === 'hidden') { toast('小黑已完全隐藏，可在陪伴设置里切换模式'); return text; }
    if (act === 'celebrate') { try { if (typeof window.__wrPetCelebrate === 'function') window.__wrPetCelebrate(text, 'house:' + Date.now()); } catch (_) {} }
    else { try { if (typeof window.__wrPetSay === 'function') window.__wrPetSay(text, 3600, { force: mode === 'active' }); } catch (_) {} }
    return text;
  }

  /* ---------------- 事件 ---------------- */
  window.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var openBtn = t.closest('[data-pet-plus-act]');
    if (openBtn) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      if (openBtn.getAttribute('data-pet-plus-act') === 'house') openHouse(); else openSettings();
      try { var root = document.getElementById('pet-root'); if (root) { var mb = document.getElementById('pet-menu-btn'); if (mb && root.querySelector('.pet-menu')) mb.click(); } } catch (_) {}
      return;
    }
  }, true);
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var sm = document.getElementById('wr-pet-settings-mask');
    if (sm && sm.contains(t)) {
      if (t.closest('#wr-pet-settings-close') || t.closest('#wr-pet-settings-ok')) { e.preventDefault(); closeSettings(); return; }
      var mb = t.closest('[data-pet-mode]');
      if (mb) {
        e.preventDefault();
        patchSettings({ mode: mb.getAttribute('data-pet-mode') });
        renderSettingsModal(sm);
        toast('已切换为「' + MODE_LABEL[mb.getAttribute('data-pet-mode')] + '」');
        return;
      }
      if (t.closest('#wr-pet-open-house')) { e.preventDefault(); closeSettings(); openHouse(); return; }
      return;
    }
    var hm = document.getElementById('wr-pet-house-mask');
    if (hm && hm.contains(t)) {
      if (t.closest('#wr-pet-house-close') || t.closest('#wr-pet-house-ok')) { e.preventDefault(); closeHouse(); return; }
      var bg = t.closest('[data-pet-house-bg-opt]');
      if (bg) {
        e.preventDefault();
        var s = readSettings(); s.house.background = bg.getAttribute('data-pet-house-bg-opt'); saveSettings(s); renderHouseModal(); return;
      }
      if (t.closest('#wr-pet-memento-add')) {
        e.preventDefault();
        var inp = document.getElementById('wr-pet-memento-input');
        var val = inp ? String(inp.value || '').trim().slice(0, 60) : '';
        if (!val) { toast('写一句想留作纪念的话'); if (inp) inp.focus(); return; }
        var s2 = readSettings();
        s2.house.mementos.unshift({ id: 'memo_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5), title: val, at: new Date().toISOString() });
        saveSettings(s2); renderHouseModal(); toast('已放进小黑小屋'); return;
      }
      var del = t.closest('[data-pet-memento-del]');
      if (del) {
        e.preventDefault();
        var s3 = readSettings(); var id = del.getAttribute('data-pet-memento-del');
        s3.house.mementos = s3.house.mementos.filter(function (m) { return m.id !== id; }); saveSettings(s3); renderHouseModal(); return;
      }
      var dt = t.closest('[data-pet-deco-toggle]');
      if (dt) {
        e.preventDefault();
        var s4 = readSettings(); var did = dt.getAttribute('data-pet-deco-toggle');
        var decos = computeDecorations(); var dec = decos.filter(function (d) { return d.id === did; })[0];
        if (!dec || !dec.unlocked) { toast('完成对应目标后解锁'); return; }
        var eq = s4.house.equipped || [];
        if (eq.indexOf(did) >= 0) eq = eq.filter(function (x) { return x !== did; }); else eq.push(did);
        s4.house.equipped = eq; saveSettings(s4); renderHouseModal(); return;
      }
      var ha = t.closest('[data-pet-house-action]');
      if (ha) { e.preventDefault(); houseAction(ha.getAttribute('data-pet-house-action')); return; }
    }
  });
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t) return;
    if (t.id === 'wr-pet-show-switch') {
      var on = setPetVisible(!!t.checked);
      toast(on ? '已开启小黑：桌面重新显示小黑' : '已关闭小黑：桌面隐藏小黑，可随时在此重新打开');
      return;
    }
    if (t.id === 'wr-pet-size-select') { patchSettings({ size: t.value }); return; }
    if (t.id === 'wr-pet-position') {
      var pos = t.value; var coords = POS[pos] || POS.br; patchSettings({ position: pos });
      try { if (typeof window.__wrPetSetPosition === 'function') window.__wrPetSetPosition(coords[0], coords[1]); } catch (_) {}
      return;
    }
    if (t.id === 'wr-pet-appear') { patchSettings({ appearFrequency: t.value }); return; }
    if (t.id === 'wr-pet-bubble') { patchSettings({ bubbleFrequency: t.value }); return; }
    if (t.id === 'wr-pet-anim-select') { patchSettings({ animation: t.value }); return; }
    if (t.id === 'wr-pet-display') {
      patchSettings({ displayTime: t.value });
      var row = document.getElementById('wr-pet-time-row'); if (row) row.classList.toggle('hidden', t.value !== 'custom');
      return;
    }
    if (t.id === 'wr-pet-time-from') { patchSettings({ timeFrom: t.value || '08:00' }); return; }
    if (t.id === 'wr-pet-time-to') { patchSettings({ timeTo: t.value || '22:00' }); return; }
    if (t.id === 'wr-pet-evening-auth') {
      patchSettings({ eveningPrompt: !!t.checked });
      toast(t.checked ? '已允许晚间轻量提示（20–23 点最多一次）' : '已关闭晚间轻量提示');
      return;
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' && e.key !== 'Esc') return;
    var sm = document.getElementById('wr-pet-settings-mask');
    if (sm) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); closeSettings(); return; }
    var hm = document.getElementById('wr-pet-house-mask');
    if (hm) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); closeHouse(); }
  }, true);

  /* ---------------- 启动 ---------------- */
  function bootPetPlus() {
    readSettings();
    applyPetPlus();
    wrapPetThought();
    ensureAll();
    state.welcomeText = checkWelcome();
    try { maybeEveningPrompt(false); } catch (_) {}
    if (state.timer) clearInterval(state.timer);
    state.timer = setInterval(function () {
      try { applyPetPlus(); maybeEveningPrompt(false); } catch (_) {}
    }, 60000);
    setTimeout(function () { try { applyPetPlus(); } catch (_) {} }, 800);
    try { setInterval(function () { if (document.hidden) return; try { updatePetSwitchUi(); } catch (_) {} }, 700); } catch (_) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootPetPlus);
  else bootPetPlus();

  window.__wrPetPlusBridge = {
    openSettings: openSettings, closeSettings: closeSettings,
    openHouse: openHouse, closeHouse: closeHouse,
    settings: function () { return JSON.parse(JSON.stringify(readSettings())); },
    isVisible: function () { return !petSwitchHiddenNow(); },
    setVisible: function (on) { return setPetVisible(!!on); },
    setSettings: function (o) { return patchSettings(o || {}); },
    effectiveMode: effectiveMode,
    modeOverride: modeOverride,
    currentFocus: currentFocus,
    bubbleText: focusBubbleText,
    house: function () { return { settings: readSettings().house, decorations: computeDecorations() }; },
    addMemento: function (title) { var s = readSettings(); s.house.mementos.unshift({ id: 'memo_' + Date.now().toString(36), title: String(title || '').slice(0, 60), at: new Date().toISOString() }); saveSettings(s); return s.house.mementos; },
    removeMemento: function (id) { var s = readSettings(); s.house.mementos = s.house.mementos.filter(function (m) { return m.id !== id; }); saveSettings(s); },
    action: houseAction,
    eveningPrompt: maybeEveningPrompt,
    welcomeText: function () { return state.welcomeText || ''; },
    inDisplayTime: function () { return inDisplayTime(readSettings(), new Date()); },
    debug: function () { return { owner: ownerKey(), settings: readSettings(), effectiveMode: effectiveMode(), modeOverride: modeOverride(), petVisible: !petSwitchHiddenNow(), focus: currentFocus(), welcomeText: state.welcomeText || '', bubbleInterval: bubbleIntervalMs() }; }
  };
  window.__wrPetSwitch = { isVisible: function () { return !petSwitchHiddenNow(); }, setVisible: setPetVisible };
})();
