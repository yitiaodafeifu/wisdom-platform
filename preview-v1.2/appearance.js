/* ==========================================================================
   新阶段外观与排版：背景（清透亮色 / 纯白素色 / 动态壁纸）与界面排版（清透 / 简洁）
   - 外观与日夜主题独立管理；每种排版各自记住上次选择的背景
   - 默认：清透排版 + 清透亮色背景；简洁首次启用默认纯白素色
   - 已有用户选过的主题/本地壁纸/动态壁纸偏好升级后继续生效（不覆盖旧键）
   - 复用现有动态壁纸素材与预览、通知/回顾/续接偏好；提供分类恢复默认
   ========================================================================== */
(function () {
  'use strict';
  var LAYOUT_KEY = 'wisdom_layout_v1';
  var BG_KEY = 'wisdom_bg_v1';
  var REVIEW_FREQ_KEY = 'wisdom_review_freq_v1';
  var DYN_KEY = 'wisdom_dyn_wallpaper_v1';
  var HOME_REVIEW_KEY = 'wisdom_home_review_entry_v1';
  var HOME_CONT_KEY = 'wisdom_home_continue_enabled_v1';
  var REPORT_PREFS_KEY = 'wisdom_report_prefs_v1';
  var NOTIFY_PREFS_KEY = 'wisdom_notify_prefs_v1';
  var FULL_THEME_KEY = 'wisdom_full_theme_v1';
  var WALLPAPER_KEY = 'wisdom_wallpaper_v1';
  var FX_PREFS_KEY = 'wisdom_fx_prefs_v1';
  var BG_VALUES = { clear: 1, white: 1, wallpaper: 1 };
  var appState = { layout: 'clear', bg: { clear: 'clear', simple: 'white' } };
  var modeOverrideBg = '';
  var modeDynSnapshot; // undefined = 未接管；null = 原来没有键；字符串 = 原始动态壁纸偏好

  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }

  function readDynPrefs() {
    try {
      var raw = localStorage.getItem(DYN_KEY);
      var o = raw ? JSON.parse(raw) : null;
      return (o && typeof o === 'object') ? o : null;
    } catch (_) { return null; }
  }
  function isFreshFirstRun() {
    // 仅对从未进入过应用的新访客启用新默认（简洁排版 + 纯白素色）；已有用户/旧偏好保持原样
    try {
      if (localStorage.getItem(LAYOUT_KEY) != null || localStorage.getItem(BG_KEY) != null) return false;
      if (localStorage.getItem('wisdom_guide_v1')) return false;
      if (localStorage.getItem(DYN_KEY) != null || localStorage.getItem(WALLPAPER_KEY) != null) return false;
      var ft = localStorage.getItem(FULL_THEME_KEY);
      if (ft && ft !== 'fuguang') return false;
      var st = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || 'null');
      if (st && typeof st === 'object') {
        if (st.userName && st.userName !== '小黄同学') return false;
        if (Array.isArray(st.tasks) && st.tasks.some(function (t) { return t && !/^(t[1-4])$/.test(String(t.id || '')); })) return false;
        if (Array.isArray(st.memos) && st.memos.some(function (m) { return m && !/^(m[1-2])$/.test(String(m.id || '')); })) return false;
        if (Array.isArray(st.customModules) && st.customModules.some(function (m) { return m && m.id !== 'cm_water'; })) return false;
        if (Array.isArray(st.timelineEvents) && st.timelineEvents.length) return false;
        if (st.moods && Object.keys(st.moods).length) return false;
      }
      return true;
    } catch (_) { return false; }
  }
  function readState() {
    var layout = 'clear';
    var rawLayout = null;
    try { rawLayout = localStorage.getItem(LAYOUT_KEY); } catch (_) {}
    if (rawLayout === 'simple' || rawLayout === 'clear') layout = rawLayout;
    var bg = { clear: 'clear', simple: 'white' };
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(BG_KEY) || 'null'); } catch (_) { raw = null; }
    var hasBg = !!(raw && raw.version === 1 && raw.bg && typeof raw.bg === 'object');
    var fresh = false;
    if (hasBg) {
      if (BG_VALUES[raw.bg.clear]) bg.clear = raw.bg.clear;
      if (BG_VALUES[raw.bg.simple]) bg.simple = raw.bg.simple;
    } else if (!rawLayout && isFreshFirstRun()) {
      // 首次进入默认：简洁排版 + 纯白素色背景（素色简洁面板）
      fresh = true;
      layout = 'simple';
      bg.simple = 'white';
    } else {
      // 升级兼容：旧用户主动开启过动态壁纸 → 清透排版的背景保持为动态壁纸
      var dp = readDynPrefs();
      if (dp && dp.enabled === true) bg.clear = 'wallpaper';
    }
    appState = { layout: layout, bg: bg };
    if (fresh) saveState();
  }
  function saveState() {
    try { localStorage.setItem(LAYOUT_KEY, appState.layout); } catch (_) {}
    try { localStorage.setItem(BG_KEY, JSON.stringify({ version: 1, bg: appState.bg })); } catch (_) {}
  }
  function effectiveBg() {
    if (modeOverrideBg && BG_VALUES[modeOverrideBg]) return modeOverrideBg;
    return appState.bg[appState.layout] || (appState.layout === 'simple' ? 'white' : 'clear');
  }
  function layoutLabel(v) { return v === 'simple' ? '简洁' : '清透'; }
  function bgLabel(v) { return v === 'white' ? '纯白素色' : (v === 'wallpaper' ? '动态壁纸' : '清透亮色'); }
  function themeLabel() {
    var t = document.body.getAttribute('data-theme') || 'light';
    var fw = document.body.getAttribute('data-wr-theme') || 'fuguang';
    var fmap = { fuguang: '浮光', senyu: '森屿', haiyan: '海盐', muxia: '暮霞', xingye: '星夜', jijian: '极简' };
    var base = t === 'dark' ? '深色' : '浅色';
    if (fw && fw !== 'fuguang' && fmap[fw]) base += ' · 视觉主题「' + fmap[fw] + '」';
    return base;
  }
  function applyThemeAttrs() { /* 日夜/完整主题由既有机制管理，这里只读取并显示组合效果 */ }
  function apply(force) {
    var layout = appState.layout;
    var bg = effectiveBg();
    var html = document.documentElement, body = document.body;
    if (html) { html.setAttribute('data-layout', layout); html.setAttribute('data-bg', bg); }
    if (body) {
      body.setAttribute('data-layout', layout);
      body.setAttribute('data-bg', bg);
      body.classList.toggle('wr-layout-simple', layout === 'simple');
      body.classList.toggle('wr-bg-white', bg === 'white');
    }
    // 动态壁纸由统一的背景选择门控；不改写旧有动态壁纸偏好
    window.__wrAppearanceDynWallpaperOn = function () { return effectiveBg() === 'wallpaper'; };
    if (bg === 'wallpaper') {
      try { if (typeof window.__wrDynWpEnsureEnabled === 'function') window.__wrDynWpEnsureEnabled(); } catch (_) {}
    }
    try { if (typeof window.__wrDynWpSync === 'function') window.__wrDynWpSync(); } catch (_) {}
    updateUi();
    if (force) {
      try { window.dispatchEvent(new CustomEvent('wr:layout-changed', { detail: { layout: layout, bg: bg } })); } catch (_) {}
      try { window.dispatchEvent(new CustomEvent('wr:background-changed', { detail: { layout: layout, bg: bg } })); } catch (_) {}
    }
  }
  function setLayout(layout) {
    var next = layout === 'simple' ? 'simple' : 'clear';
    if (next === appState.layout) return;
    appState.layout = next;
    saveState();
    apply(true);
    try { if (typeof window.__wrRefreshPetYield === 'function') setTimeout(window.__wrRefreshPetYield, 40); } catch (_) {}
    toast('已切换为「' + layoutLabel(next) + '」排版（当前背景：' + bgLabel(effectiveBg()) + '，数据与草稿保留）');
  }
  function setBackground(bg) {
    if (!BG_VALUES[bg]) return;
    appState.bg[appState.layout] = bg;
    saveState();
    if (bg === 'wallpaper') {
      try { if (typeof window.__wrDynWpEnsureEnabled === 'function') window.__wrDynWpEnsureEnabled(); } catch (_) {}
    }
    apply(true);
    if (bg === 'wallpaper') {
      var dp = readDynPrefs();
      if (dp && dp.enabled === false) {
        try { if (typeof window.__wrDynWpEnsureEnabled === 'function') window.__wrDynWpEnsureEnabled(); } catch (_) {}
      }
    }
    toast('背景已切换：' + bgLabel(bg) + '（' + layoutLabel(appState.layout) + '排版 · ' + themeLabel() + '）');
  }
  // task-025：情境模式的背景覆盖层（不改写用户个人外观偏好；离开模式自动恢复）
  window.__wrAppearanceSetModeOverride = function (ov) {
    var nextBg = (ov && BG_VALUES[ov.bg]) ? ov.bg : '';
    if (nextBg === modeOverrideBg) {
      if (nextBg === 'wallpaper') { try { if (typeof window.__wrDynWpSync === 'function') window.__wrDynWpSync(); } catch (_) {} }
      return;
    }
    if (!nextBg) {
      modeOverrideBg = '';
      if (modeDynSnapshot !== undefined) {
        try {
          if (modeDynSnapshot === null) localStorage.removeItem(DYN_KEY);
          else localStorage.setItem(DYN_KEY, modeDynSnapshot);
        } catch (_) {}
        modeDynSnapshot = undefined;
      }
      try { if (typeof window.__wrDynWpSync === 'function') window.__wrDynWpSync(); } catch (_) {}
      apply(true);
      return;
    }
    if (modeDynSnapshot === undefined) {
      try { modeDynSnapshot = localStorage.getItem(DYN_KEY); } catch (_) { modeDynSnapshot = null; }
    }
    modeOverrideBg = nextBg;
    if (nextBg === 'wallpaper') {
      try { if (typeof window.__wrDynWpEnsureEnabled === 'function') window.__wrDynWpEnsureEnabled(); } catch (_) {}
    }
    apply(true);
  };
  window.__wrAppearanceModeOverrideBg = function () { return modeOverrideBg || ''; };
  // 现有动态壁纸面板「应用/关闭」与统一背景选择双向同步
  window.__wrAppearanceOnDynWpChange = function (p) {
    try {
      if (p && p.enabled === true) {
        if (effectiveBg() !== 'wallpaper') { appState.bg[appState.layout] = 'wallpaper'; saveState(); apply(false); }
      } else {
        if (effectiveBg() === 'wallpaper') {
          appState.bg[appState.layout] = appState.layout === 'simple' ? 'white' : 'clear';
          saveState(); apply(false);
        }
      }
      updateUi();
    } catch (_) {}
  };

  /* ---------- 智能与提醒偏好（复用已有选项） ---------- */
  function readReviewFreq() {
    try {
      var v = localStorage.getItem(REVIEW_FREQ_KEY);
      if (v === 'daily' || v === 'weekly' || v === 'off') return v;
    } catch (_) {}
    try {
      var rp = JSON.parse(localStorage.getItem(REPORT_PREFS_KEY) || '{}');
      if (rp && rp.autoGenerate === false) return 'off';
      if (localStorage.getItem(HOME_REVIEW_KEY) === '0') return 'weekly';
    } catch (_) {}
    return 'daily';
  }
  function writeReviewFreq(v) {
    if (v !== 'daily' && v !== 'weekly' && v !== 'off') v = 'daily';
    try { localStorage.setItem(REVIEW_FREQ_KEY, v); } catch (_) {}
    try {
      var rp = {};
      try { rp = JSON.parse(localStorage.getItem(REPORT_PREFS_KEY) || '{}') || {}; } catch (_) { rp = {}; }
      if (v === 'daily') { localStorage.setItem(HOME_REVIEW_KEY, '1'); rp.autoGenerate = true; }
      else if (v === 'weekly') { localStorage.setItem(HOME_REVIEW_KEY, '0'); rp.autoGenerate = true; }
      else { localStorage.setItem(HOME_REVIEW_KEY, '0'); rp.autoGenerate = false; }
      localStorage.setItem(REPORT_PREFS_KEY, JSON.stringify(rp));
    } catch (_) {}
  }
  function continueEnabled() { try { return localStorage.getItem(HOME_CONT_KEY) !== '0'; } catch (_) { return true; } }
  function notifyOn() {
    try {
      var p = JSON.parse(localStorage.getItem(NOTIFY_PREFS_KEY) || 'null');
      return !!(p && p.masterEnabled === true);
    } catch (_) { return false; }
  }
  function resetSmartDefaults() {
    try { localStorage.setItem(HOME_CONT_KEY, '1'); } catch (_) {}
    try { localStorage.removeItem('wisdom_home_continue_hidden_v1'); } catch (_) {}
    try { writeReviewFreq('daily'); } catch (_) {}
    try { localStorage.removeItem(NOTIFY_PREFS_KEY); } catch (_) {}
    try { if (typeof window.__wrRefreshHomeContinue === 'function') window.__wrRefreshHomeContinue(true); } catch (_) {}
    try { if (typeof window.__wrAppRefresh === 'function') window.__wrAppRefresh('all'); } catch (_) {}
  }

  /* ---------- 外观区与智能提醒区 HTML ---------- */
  function appearanceHtml() {
    return '' +
      '<div class="section-heading" style="margin-bottom:10px;">外观</div>' +
      '<div class="glass-card setting-list stagger-item wr-appearance-card" id="wr-appearance-section" style="--i:0;margin-bottom:18px;">' +
        '<div class="setting-row wr-appearance-block">' +
          '<div class="setting-text" style="flex:1;min-width:180px;">' +
            '<div class="setting-title">背景</div>' +
            '<div class="setting-sub" id="wr-appearance-combo">背景与日夜主题分别管理</div>' +
          '</div>' +
          '<div class="wr-bg-options" role="radiogroup" aria-label="背景">' +
            '<button type="button" class="wr-bg-option" data-wr-bg="clear" role="radio" aria-checked="false">' +
              '<span class="wr-bg-swatch wr-bg-swatch-clear" aria-hidden="true"></span><span class="wr-bg-name">清透亮色</span><small>明亮玻璃 · 极光</small></button>' +
            '<button type="button" class="wr-bg-option" data-wr-bg="white" role="radio" aria-checked="false">' +
              '<span class="wr-bg-swatch wr-bg-swatch-white" aria-hidden="true"></span><span class="wr-bg-name">纯白素色</span><small>#FFFFFF · 无渐变粒子</small></button>' +
            '<button type="button" class="wr-bg-option" data-wr-bg="wallpaper" role="radio" aria-checked="false">' +
              '<span class="wr-bg-swatch wr-bg-swatch-wallpaper" aria-hidden="true"></span><span class="wr-bg-name">动态壁纸</span><small>现有素材 · 静帧/暂停/关闭</small></button>' +
          '</div>' +
        '</div>' +
        '<div class="setting-row wr-appearance-block">' +
          '<div class="setting-text" style="flex:1;min-width:180px;">' +
            '<div class="setting-title">界面排版</div>' +
            '<div class="setting-sub">清透沿用现有玻璃设计；简洁使用纯色顶栏、细分隔线和列表式入口，切换保留页面、草稿与计时</div>' +
          '</div>' +
          '<div class="wr-layout-options" role="radiogroup" aria-label="界面排版">' +
            '<button type="button" class="wr-layout-card" data-wr-layout="clear" role="radio" aria-checked="false">' +
              '<span class="wr-layout-preview preview-clear" aria-hidden="true"><i class="lp-top"></i><i class="lp-card"></i><i class="lp-card short"></i><i class="lp-dock"><b></b><b></b><b></b><b></b><b></b></i></span>' +
              '<span class="wr-layout-name">清透</span><small>液态玻璃 · 明亮通透</small></button>' +
            '<button type="button" class="wr-layout-card" data-wr-layout="simple" role="radio" aria-checked="false">' +
              '<span class="wr-layout-preview preview-simple" aria-hidden="true"><i class="lp-top"></i><i class="lp-row"></i><i class="lp-row"></i><i class="lp-row"></i><i class="lp-dock"><b></b><b></b><b></b><b></b><b></b></i></span>' +
              '<span class="wr-layout-name">简洁</span><small>纯白列表 · 少模糊装饰</small></button>' +
          '</div>' +
        '</div>' +
        '<div class="setting-row wr-appearance-block wr-appearance-dyn">' +
          '<div class="setting-text" style="flex:1;min-width:180px;">' +
            '<div class="setting-title">动态壁纸</div>' +
            '<div class="setting-sub" id="wr-app-dyn-state">当前背景不是动态壁纸；切换为「动态壁纸」后沿用现有素材与预览</div>' +
          '</div>' +
          '<div class="wr-app-dyn-btns">' +
            '<button type="button" class="glass-btn wr-app-bg-btn" id="wr-app-dyn-still" aria-pressed="false">静帧</button>' +
            '<button type="button" class="glass-btn wr-app-bg-btn" id="wr-app-dyn-pause" aria-pressed="false">暂停</button>' +
            '<button type="button" class="glass-btn wr-app-bg-btn" id="wr-app-dyn-off">关闭动态壁纸</button>' +
            '<button type="button" class="glass-btn wr-app-bg-btn" id="wr-app-dyn-goto">场景与预览</button>' +
          '</div>' +
        '</div>' +
        '<div class="setting-row wr-appearance-reset-row">' +
          '<div class="setting-text"><div class="setting-title">恢复外观默认</div><div class="setting-sub">默认：简洁排版 · 纯白素色背景 · 浮光主题；不影响记录与账号</div></div>' +
          '<button type="button" class="glass-btn" id="wr-appearance-reset">恢复默认</button>' +
        '</div>' +
      '</div>';
  }
  function smartReminderHtml() {
    return '' +
      '<div class="section-heading" style="margin-bottom:10px;">智能与提醒</div>' +
      '<div class="glass-card setting-list stagger-item" id="wr-smart-reminder-section" style="--i:1;margin-bottom:18px;">' +
        '<div class="setting-row clickable" id="wr-smart-continue-row">' +
          '<div class="setting-text"><div class="setting-title">续接建议</div><div class="setting-sub" id="wr-smart-continue-sub">默认开启：首页最多一条仍可继续的真实记录；可随时隐藏单条或关闭</div></div>' +
          '<button type="button" class="glass-btn" id="wr-smart-continue-toggle">已开启</button>' +
        '</div>' +
        '<div class="setting-row">' +
          '<div class="setting-text"><div class="setting-title">回顾频率</div><div class="setting-sub">默认每日：首页保留复盘入口，每周自动生成周报；所有报告只保存在本机</div></div>' +
          '<label class="wr-smart-select-wrap">回顾频率<select id="wr-smart-review-freq" class="wr-auth-input wr-smart-select">' +
            '<option value="daily">每日（首页复盘入口 + 每周报告）</option>' +
            '<option value="weekly">每周（仅每周报告）</option>' +
            '<option value="off">关闭（不自动生成报告）</option>' +
          '</select></label>' +
        '</div>' +
        '<div class="setting-row">' +
          '<div class="setting-text"><div class="setting-title">小智记忆与个性化</div><div class="setting-sub">查看、编辑或删除长期记忆；暂停记忆后不用于小智回答与推荐（本地工具推荐默认关闭）</div></div>' +
          '<button type="button" class="glass-btn" id="wr-smart-memory-open">查看与管理记忆</button>' +
        '</div>' +
        '<div class="setting-row">' +
          '<div class="setting-text"><div class="setting-title">通知与时段</div><div class="setting-sub" id="wr-smart-notify-sub">主动通知默认关闭；可设置通知类型、时间、频率与免打扰时段</div></div>' +
          '<button type="button" class="glass-btn" id="wr-smart-notify-open">打开通知设置</button>' +
        '</div>' +
        '<div class="setting-row">' +
          '<div class="setting-text"><div class="setting-title">恢复智能与提醒默认</div><div class="setting-sub">默认：续接开启 · 每日回顾 · 主动通知关闭；不会删除记忆与记录</div></div>' +
          '<button type="button" class="glass-btn" id="wr-smart-reset">恢复默认</button>' +
        '</div>' +
      '</div>';
  }
  function moveFxIntoAppearance() {
    try {
      var cb = document.getElementById('wr-fx-motion');
      if (!cb) return;
      var row = cb.closest('.setting-row');
      var card = document.getElementById('wr-appearance-section');
      if (!row || !card) return;
      if (row.dataset && row.dataset.pcPage === 'more') return;
      if (row.closest('#pc-page-more')) return;
      if (row.closest('#wr-appearance-section')) return;
      var anchor = card.querySelector('.wr-appearance-dyn');
      if (anchor) anchor.parentNode.insertBefore(row, anchor);
      else card.appendChild(row);
    } catch (_) {}
  }
  function mountSettingsExtras() {
    var a = document.getElementById('wr-appearance-mount');
    if (a && !a.querySelector('#wr-appearance-section')) a.innerHTML = appearanceHtml();
    var s = document.getElementById('wr-smart-reminder-mount');
    if (s && !s.querySelector('#wr-smart-reminder-section')) s.innerHTML = smartReminderHtml();
    moveFxIntoAppearance();
    updateUi();
  }
  window.__wrMountSettingsExtras = mountSettingsExtras;
  window.__wrAppearanceSetLayout = function (v) {
    if (v !== 'simple' && v !== 'clear') return false;
    setLayout(v);
    return appState.layout === v;
  };
  window.__wrAppearanceSetBackground = function (v) {
    if (!BG_VALUES[v]) return false;
    setBackground(v);
    return effectiveBg() === v;
  };
  window.__wrAppearanceGet = function () {
    return { layout: appState.layout, bg: effectiveBg(), bgMap: { clear: appState.bg.clear, simple: appState.bg.simple } };
  };

  function updateUi() {
    try {
      var bg = effectiveBg();
      var layout = appState.layout;
      var dp = readDynPrefs() || {};
      var combo = document.getElementById('wr-appearance-combo');
      if (combo) combo.textContent = '当前组合：' + layoutLabel(layout) + '排版 · ' + bgLabel(bg) + '背景 · ' + themeLabel() + '主题';
      var bgBtns = document.querySelectorAll('[data-wr-bg]');
      for (var i = 0; i < bgBtns.length; i++) {
        var on = bgBtns[i].getAttribute('data-wr-bg') === bg;
        bgBtns[i].classList.toggle('active', on);
        bgBtns[i].setAttribute('aria-checked', on ? 'true' : 'false');
      }
      var layBtns = document.querySelectorAll('[data-wr-layout]');
      for (var j = 0; j < layBtns.length; j++) {
        var lon = layBtns[j].getAttribute('data-wr-layout') === layout;
        layBtns[j].classList.toggle('active', lon);
        layBtns[j].setAttribute('aria-checked', lon ? 'true' : 'false');
      }
      var stEl = document.getElementById('wr-app-dyn-state');
      if (stEl) {
        if (bg === 'wallpaper') {
          var state = !dp.enabled ? '待应用（选择场景后点应用）' : (dp.still === true ? '静帧（静止）' : (dp.paused === true ? '已暂停（保留当前画面）' : '播放中'));
          stEl.textContent = '当前背景为动态壁纸 · 状态：' + state + ' · 场景/预览/参数在下方「动态壁纸」设置中，支持静帧、暂停与关闭';
        } else {
          stEl.textContent = '当前背景不是动态壁纸；切换为「动态壁纸」后沿用现有素材与预览';
        }
      }
      var stillBtn = document.getElementById('wr-app-dyn-still');
      if (stillBtn) {
        var so = bg === 'wallpaper' && dp.still === true;
        stillBtn.classList.toggle('active', so);
        stillBtn.setAttribute('aria-pressed', so ? 'true' : 'false');
        stillBtn.textContent = so ? '静帧：开' : '静帧';
      }
      var pauseBtn = document.getElementById('wr-app-dyn-pause');
      if (pauseBtn) {
        var po = bg === 'wallpaper' && dp.paused === true;
        pauseBtn.classList.toggle('active', po);
        pauseBtn.setAttribute('aria-pressed', po ? 'true' : 'false');
        pauseBtn.textContent = po ? '继续' : '暂停';
      }
      // 智能与提醒
      var csub = document.getElementById('wr-smart-continue-sub');
      var cbtn = document.getElementById('wr-smart-continue-toggle');
      var con = continueEnabled();
      if (csub) csub.textContent = con ? '已开启（默认）：首页最多一条仍可继续的真实记录；可隐藏单条或在此关闭' : '已关闭：首页不显示续接建议，可随时重新开启';
      if (cbtn) { cbtn.textContent = con ? '已开启 · 点击关闭' : '已关闭 · 点击开启'; cbtn.classList.toggle('active', con); }
      var freqSel = document.getElementById('wr-smart-review-freq');
      if (freqSel) freqSel.value = readReviewFreq();
      var nsub = document.getElementById('wr-smart-notify-sub');
      if (nsub) nsub.textContent = (notifyOn() ? '主动通知已开启' : '主动通知默认关闭') + '；可设置通知类型、时间、频率与免打扰时段';
    } catch (_) {}
  }

  /* ---------- 事件 ---------- */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var bgBtn = t.closest('[data-wr-bg]');
    if (bgBtn) {
      e.preventDefault(); e.stopPropagation();
      setBackground(bgBtn.getAttribute('data-wr-bg'));
      return;
    }
    var layBtn = t.closest('[data-wr-layout]');
    if (layBtn) {
      e.preventDefault(); e.stopPropagation();
      setLayout(layBtn.getAttribute('data-wr-layout'));
      return;
    }
    if (t.closest('#wr-app-dyn-still')) {
      e.preventDefault(); e.stopPropagation();
      var p0 = readDynPrefs() || {};
      var nextStill = !(p0.still === true);
      if (effectiveBg() !== 'wallpaper') setBackground('wallpaper');
      if (typeof window.__wrDynWpSetFlag === 'function') window.__wrDynWpSetFlag('still', nextStill);
      updateUi();
      toast(nextStill ? '动态壁纸已设为静帧（画面静止）' : '已取消静帧');
      return;
    }
    if (t.closest('#wr-app-dyn-pause')) {
      e.preventDefault(); e.stopPropagation();
      var p1 = readDynPrefs() || {};
      var nextPause = !(p1.paused === true);
      if (effectiveBg() !== 'wallpaper') setBackground('wallpaper');
      if (typeof window.__wrDynWpSetFlag === 'function') window.__wrDynWpSetFlag('paused', nextPause);
      updateUi();
      toast(nextPause ? '动态壁纸已暂停（保留当前画面）' : '动态壁纸继续播放');
      return;
    }
    if (t.closest('#wr-app-dyn-off')) {
      e.preventDefault(); e.stopPropagation();
      appState.bg[appState.layout] = appState.layout === 'simple' ? 'white' : 'clear';
      saveState();
      apply(false);
      if (typeof window.__wrDynWpDisable === 'function') window.__wrDynWpDisable();
      toast('已关闭动态壁纸背景，恢复为' + bgLabel(effectiveBg()));
      return;
    }
    if (t.closest('#wr-app-dyn-goto')) {
      e.preventDefault(); e.stopPropagation();
      var row = document.getElementById('wr-dynwp-row');
      if (row) { try { row.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {} }
      return;
    }
    if (t.closest('#wr-appearance-reset')) {
      e.preventDefault(); e.stopPropagation();
      appState.layout = 'simple';
      appState.bg = { clear: 'clear', simple: 'white' };
      saveState();
      try { localStorage.setItem(FULL_THEME_KEY, 'fuguang'); } catch (_) {}
      try { localStorage.removeItem(FX_PREFS_KEY); } catch (_) {}
      try { document.body.removeAttribute('data-wr-theme'); } catch (_) {}
      if (typeof window.__wrDynWpDisable === 'function') window.__wrDynWpDisable();
      apply(true);
      try { document.querySelector('.dock-item[data-tab="settings"]').click(); } catch (_) {}
      toast('已恢复外观默认：简洁排版 · 纯白素色背景');
      return;
    }
    if (t.closest('#wr-smart-continue-toggle')) {
      e.preventDefault(); e.stopPropagation();
      if (typeof window.__wrToggleHomeContinueSetting === 'function') window.__wrToggleHomeContinueSetting();
      setTimeout(updateUi, 120);
      return;
    }
    if (t.closest('#wr-smart-memory-open')) {
      e.preventDefault(); e.stopPropagation();
      var mb = document.getElementById('wr-memory-btn');
      if (mb) mb.click();
      else toast('记忆面板正在加载，请稍候再试');
      return;
    }
    if (t.closest('#wr-smart-notify-open')) {
      e.preventDefault(); e.stopPropagation();
      var nb = document.getElementById('wr-notify-settings-btn');
      if (nb) nb.click();
      else toast('通知设置正在加载，请稍候再试');
      return;
    }
    if (t.closest('#wr-smart-reset')) {
      e.preventDefault(); e.stopPropagation();
      resetSmartDefaults();
      try { document.querySelector('.dock-item[data-tab="settings"]').click(); } catch (_) {}
      toast('已恢复智能与提醒默认设置（主动通知关闭、回顾每日、续接开启）');
    }
  }, true);

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || !t.id) return;
    if (t.id === 'wr-smart-review-freq') {
      writeReviewFreq(t.value);
      try { if (typeof window.__wrAppRefresh === 'function') window.__wrAppRefresh('all'); } catch (_) {}
      updateUi();
      toast('回顾频率已设置为：' + (t.value === 'weekly' ? '每周' : (t.value === 'off' ? '关闭' : '每日')));
    }
  });

  // 主题属性变化时及时显示组合效果
  try {
    var mo = new MutationObserver(function () { setTimeout(updateUi, 0); });
    mo.observe(document.body, { attributes: true, attributeFilter: ['data-theme', 'data-wr-theme', 'data-layout', 'data-bg'] });
  } catch (_) {}

  function boot() {
    readState();
    apply(false);
    mountSettingsExtras();
    setTimeout(function () { try { readState(); apply(false); mountSettingsExtras(); } catch (_) {} }, 150);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  // 设置页重绘或同步扩展后补挂
  setInterval(function () {
    if (document.getElementById('view-settings')) {
      try {
        if (!document.querySelector('#wr-appearance-mount #wr-appearance-section') && document.getElementById('wr-appearance-mount')) mountSettingsExtras();
        else if (document.getElementById('wr-appearance-mount')) { moveFxIntoAppearance(); updateUi(); }
      } catch (_) {}
    }
  }, 700);

  window.__wrAppearanceState = function () {
    return { layout: appState.layout, bg: Object.assign({}, appState.bg), effectiveBg: effectiveBg(), dyn: readDynPrefs() || {}, reviewFreq: readReviewFreq(), combo: document.getElementById('wr-appearance-combo') ? document.getElementById('wr-appearance-combo').textContent : '' };
  };
})();
