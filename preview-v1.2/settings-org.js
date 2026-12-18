/* ==========================================================================
   个人中心架构（我的）：
   - 一级：轻量搜索 + 三组九个入口
   - 二级：独立页面，带返回、标题、当前状态与设置列表；浏览器/手机返回可回到上一级
   - 复用原页面已有控件、事件与存储，只重新归类和移动 DOM，不创建第二套设置状态
   ========================================================================== */
(function () {
  'use strict';
  var PAGES = [
    { key: 'profile', group: 'personal', title: '个人资料与账号', sub: '称呼、职业与账号', icon: 'user' },
    { key: 'appearance', group: 'personal', title: '个性化装扮', sub: '排版、背景与显示', icon: 'palette' },
    { key: 'modules', group: 'personal', title: '我的模块', sub: '打开模块管理', icon: 'grid' },
    { key: 'pet', group: 'personal', title: '小黑小屋', sub: '小屋与陪伴偏好', icon: 'paw' },
    { key: 'reminders', group: 'system', title: '通知与提醒', sub: '提醒、时段与免打扰', icon: 'bell' },
    { key: 'privacy', group: 'system', title: '隐私与数据', sub: '记忆、隐私与备份', icon: 'shield' },
    { key: 'more', group: 'system', title: '更多设置', sub: '声音、动效与 AI', icon: 'sliders' },
    { key: 'help', group: 'support', title: '帮助与反馈', sub: '引导与反馈建议', icon: 'help' },
    { key: 'about', group: 'support', title: '关于我们', sub: '版本与隐私说明', icon: 'info' }
  ];
  var GROUPS = [
    { key: 'personal', title: '个人与个性化', pages: ['profile', 'appearance', 'modules', 'pet'] },
    { key: 'system', title: '系统与数据', pages: ['reminders', 'privacy', 'more'] },
    { key: 'support', title: '帮助与支持', pages: ['help', 'about'] }
  ];
  var activePage = null;
  var lastOpenedKey = null;
  var searchQuery = '';
  var hubScrollY = 0;
  var searchMatchRows = [];
  var organizing = false;
  var scheduled = false;
  var advancedOpen = false;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function scrollInstant(y) {
    try { window.scrollTo({ top: Math.max(0, y || 0), left: 0, behavior: 'instant' }); }
    catch (_) { try { window.scrollTo(0, y || 0); } catch (__) {} }
  }
  function viewRoot() { return document.getElementById('view-settings'); }
  function shell() { return document.getElementById('settings-org-shell'); }
  function pageByKey(key) { return PAGES.find(function (p) { return p.key === key; }) || null; }
  function pageEl(key) { return document.getElementById('pc-page-' + key); }
  function pageBody(key) { return document.getElementById('pc-page-body-' + key); }
  function pageRows(key) {
    var body = pageBody(key);
    if (!body) return null;
    var rows = body.querySelector(':scope > .pc-rows');
    if (!rows) {
      rows = document.createElement('div');
      rows.className = 'pc-rows glass-card setting-list';
      var adv = body.querySelector(':scope > .pc-advanced');
      if (adv) body.insertBefore(rows, adv);
      else body.appendChild(rows);
    }
    return rows;
  }
  function iconSvg(name) {
    var common = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
    var paths = {
      user: '<circle cx="12" cy="8" r="3.4"/><path d="M5 20c.7-3.5 3.4-5.4 7-5.4s6.3 1.9 7 5.4"/>',
      palette: '<path d="M12 3a9 9 0 1 0 0 18h1.5a1.8 1.8 0 0 0 1-3.3 1.8 1.8 0 0 1 1-3.3H17a4 4 0 0 0 4-4c0-4.2-4-7.4-9-7.4Z"/><circle cx="7.6" cy="11" r="1"/><circle cx="10.4" cy="7.4" r="1"/><circle cx="14.8" cy="7.8" r="1"/>',
      grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
      paw: '<circle cx="7" cy="9" r="1.8"/><circle cx="12" cy="6.8" r="1.8"/><circle cx="17" cy="9" r="1.8"/><path d="M12 11.5c-3 0-5.2 2.4-5.2 4.8 0 1.5 1.2 2.4 2.7 2.4 1 0 1.7-.4 2.5-.4s1.5.4 2.5.4c1.5 0 2.7-.9 2.7-2.4 0-2.4-2.2-4.8-5.2-4.8Z"/>',
      bell: '<path d="M6.5 17.5h11l-.8-1.7a6 6 0 0 0-.7-6.8 4 4 0 0 0-7 0 6 6 0 0 0-.7 6.8l-.8 1.7Z"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>',
      shield: '<path d="M12 3.5 19 6v5.2c0 4.4-2.8 7.4-7 9.3-4.2-1.9-7-4.9-7-9.3V6l7-2.5Z"/><path d="m9 12 2.1 2.1L15 10.2"/>',
      sliders: '<path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h7M15 17h5"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="13" cy="17" r="2"/>',
      help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.8 9.5a2.5 2.5 0 1 1 3.6 2.2c-.9.5-1.4 1-1.4 2"/><circle cx="12" cy="16.8" r=".7" fill="currentColor" stroke="none"/>',
      info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 10.5V16"/><circle cx="12" cy="7.8" r=".8" fill="currentColor" stroke="none"/>'
    };
    return '<svg class="pc-svg" ' + common + ' aria-hidden="true">' + (paths[name] || paths.info) + '</svg>';
  }
  function readPlatformState() {
    try { return JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}') || {}; } catch (_) { return {}; }
  }
  function occName() {
    try {
      var st = readPlatformState();
      if (window.WisdomData && window.WisdomData.getOccupationPreset) {
        var o = window.WisdomData.getOccupationPreset(st.occupationId || 'office');
        if (o && o.name) return o.name;
      }
    } catch (_) {}
    return '上班族';
  }
  function profileName() {
    try { return String(readPlatformState().userName || '朋友').trim() || '朋友'; } catch (_) { return '朋友'; }
  }
  function appearanceValue() {
    try {
      if (typeof window.__wrAppearanceGet === 'function') {
        var a = window.__wrAppearanceGet();
        return (a.layout === 'simple' ? '简洁' : '清透') + ' · ' + (a.bg === 'white' ? '纯白' : (a.bg === 'wallpaper' ? '壁纸' : '亮色'));
      }
    } catch (_) {}
    return '清透 · 清透亮色';
  }
  function appearanceSummary() {
    try {
      var a = typeof window.__wrAppearanceGet === 'function' ? window.__wrAppearanceGet() : null;
      var layout = a ? (a.layout === 'simple' ? '简洁排版' : '清透排版') : '清透排版';
      var bg = a ? (a.bg === 'white' ? '纯白背景' : (a.bg === 'wallpaper' ? '动态壁纸' : '清透亮色背景')) : '';
      var pz = window.__wrPersonalizeBridge && window.__wrPersonalizeBridge.state ? window.__wrPersonalizeBridge.state() : {};
      var fontMap = { standard: '标准', large: '较大', xlarge: '大字', system: '跟随系统' };
      return '当前：' + layout + ' · ' + bg + ' · 字号' + (fontMap[pz.font] || '标准');
    } catch (_) { return '当前：' + appearanceValue(); }
  }
  function modulesSummary() {
    try {
      var st = readPlatformState();
      var custom = Array.isArray(st.customModules) ? st.customModules.length : 0;
      var en = st.enabledModules || {};
      var builtin = Object.keys(en).filter(function (k) { return !!en[k]; }).length;
      return '我的自定义 ' + custom + ' 个 · 已启用内置 ' + builtin + ' 个';
    } catch (_) { return '打开模块管理'; }
  }
  function petSummary() {
    try {
      var visible = window.__wrPetSwitch && window.__wrPetSwitch.isVisible ? window.__wrPetSwitch.isVisible() : true;
      var mode = window.__wrPetPlusBridge && window.__wrPetPlusBridge.settings ? window.__wrPetPlusBridge.settings().mode : 'normal';
      var map = { quiet: '安静陪伴', normal: '正常陪伴', active: '活跃陪伴', hidden: '隐藏' };
      return '小黑：' + (visible ? '显示' : '隐藏') + ' · ' + (map[mode] || '正常陪伴');
    } catch (_) { return '陪伴偏好'; }
  }
  function remindersSummary() {
    try {
      var c = window.__wrReminderBridge && window.__wrReminderBridge.config ? window.__wrReminderBridge.config() : null;
      if (c && c.types) {
        var n = ['morning', 'task', 'study', 'evening'].filter(function (k) { return c.types[k] && c.types[k].enabled; }).length;
        return n > 0 ? '已开启 ' + n + ' 项' : '均已关闭';
      }
    } catch (_) {}
    return '提醒中心';
  }
  function privacySummary() {
    var logged = false;
    try { logged = !!localStorage.getItem('wisdom_auth_token_v1'); } catch (_) {}
    return logged ? '已登录 · 可同步' : '本机保存';
  }
  function moreSummary() {
    try {
      var st = readPlatformState();
      var cfg = st.aiConfig || {};
      return (cfg.mode === 'cloud' && cfg.apiKey) ? 'AI 云端' : 'AI 本地';
    } catch (_) { return '低频设置'; }
  }
  function aboutSummary() { return 'v1.2'; }
  function entryValue(key) {
    if (key === 'profile') return occName();
    if (key === 'appearance') return appearanceValue();
    if (key === 'modules') { try { var st = readPlatformState(); return '自定义 ' + (Array.isArray(st.customModules) ? st.customModules.length : 0) + ' 个'; } catch (_) { return ''; } }
    if (key === 'pet') return petSummary().replace('小黑：', '');
    if (key === 'reminders') return remindersSummary();
    if (key === 'privacy') return privacySummary();
    if (key === 'more') return moreSummary();
    if (key === 'about') return aboutSummary();
    return '';
  }
  function pageSummaryText(key) {
    if (key === 'profile') return '当前称呼：' + profileName() + ' · 职业：' + occName();
    if (key === 'appearance') return appearanceSummary();
    if (key === 'modules') return modulesSummary();
    if (key === 'pet') return petSummary();
    if (key === 'reminders') return remindersSummary();
    if (key === 'privacy') return '数据默认只保存在本机' + (privacySummary().indexOf('已登录') >= 0 ? ' · 已登录可同步' : '');
    if (key === 'more') return '当前：' + moreSummary();
    if (key === 'help') return '遇到问题可以先看新手引导，或直接反馈';
    if (key === 'about') return '个人智慧平台 · 本地优先（v1.2）';
    return '';
  }
  function updateSummaries() {
    var sh = shell();
    if (!sh) return;
    PAGES.forEach(function (p) {
      var val = sh.querySelector('[data-pc-value="' + p.key + '"]');
      if (val) {
        var nv = entryValue(p.key);
        if (val.textContent !== nv) val.textContent = nv;
      }
      var sum = document.getElementById('pc-page-summary-' + p.key);
      if (sum) {
        var ns = pageSummaryText(p.key);
        if (sum.textContent !== ns) sum.textContent = ns;
      }
    });
  }

  function ensureShell(root) {
    var existing = shell();
    if (existing && root.contains(existing)) return existing;
    var title = root.querySelector('.page-title-block');
    if (!title) return null;
    var wrap = document.createElement('div');
    wrap.id = 'settings-org-shell';
    wrap.className = 'pc-shell';
    var groupsHtml = GROUPS.map(function (g) {
      return '<section class="pc-group" aria-labelledby="pc-group-' + g.key + '">' +
        '<h2 class="pc-group-title" id="pc-group-' + g.key + '">' + esc(g.title) + '</h2>' +
        '<div class="pc-list">' +
          g.pages.map(function (key) {
            var p = pageByKey(key);
            return '<button type="button" class="pc-entry" data-pc-open="' + p.key + '" aria-label="' + esc(p.title + '，' + p.sub) + '">' +
              '<span class="pc-entry-icon" aria-hidden="true">' + iconSvg(p.icon) + '</span>' +
              '<span class="pc-entry-main"><span class="pc-entry-title">' + esc(p.title) + '</span><span class="pc-entry-sub">' + esc(p.sub) + '</span></span>' +
              '<span class="pc-entry-value" data-pc-value="' + p.key + '">' + esc(entryValue(p.key)) + '</span>' +
              '<span class="pc-entry-arrow" aria-hidden="true">›</span>' +
            '</button>';
          }).join('') +
        '</div>' +
      '</section>';
    }).join('');
    var pagesHtml = PAGES.map(function (p) {
      var extra = '';
      if (p.key === 'about') {
        extra = '<div class="pc-about-card glass-card" id="pc-about-card">' +
          '<div class="pc-about-head"><span class="pc-entry-icon" aria-hidden="true">' + iconSvg('info') + '</span><div><div class="pc-about-name">个人智慧平台</div><div class="pc-about-ver">本地优先版 · v1.2</div></div></div>' +
          '<ul class="pc-about-list">' +
            '<li><span>版本信息</span><b>v1.2（V1.2 内测版）</b></li>' +
            '<li><span>数据存储</span><b>默认只保存在当前浏览器本机</b></li>' +
            '<li><span>云端能力</span><b>仅在主动配置或登录后使用</b></li>' +
          '</ul>' +
          '<div class="pc-about-actions"><button type="button" class="glass-btn" id="pc-about-privacy-btn">查看隐私与数据说明</button>' +
          '<button type="button" class="glass-btn" id="pc-about-guide-btn">重新查看新手引导</button></div>' +
          '<p class="pc-about-note">仅展示当前版本已有的本地信息与说明。</p>' +
        '</div>';
      }
      return '<section class="pc-page" id="pc-page-' + p.key + '" data-pc-page="' + p.key + '" aria-labelledby="pc-page-title-' + p.key + '" hidden>' +
        '<div class="pc-page-bar">' +
          '<button type="button" class="pc-back-btn" data-pc-back aria-label="返回个人中心"><span aria-hidden="true">‹</span> 返回</button>' +
          '<span class="pc-page-bar-title">我的</span>' +
        '</div>' +
        '<h2 class="pc-page-title" id="pc-page-title-' + p.key + '" tabindex="-1">' + esc(p.title) + '</h2>' +
        '<p class="pc-page-sub">' + esc(p.sub) + '</p>' +
        '<div class="pc-page-summary" id="pc-page-summary-' + p.key + '">' + esc(pageSummaryText(p.key)) + '</div>' +
        '<div class="pc-page-body" id="pc-page-body-' + p.key + '">' + extra + '</div>' +
      '</section>';
    }).join('');
    wrap.innerHTML =
      '<section class="pc-hub" id="pc-hub" aria-label="个人中心">' +
        '<div class="pc-search-wrap">' +
          '<label class="pc-sr-only" for="settings-search-input">搜索设置</label>' +
          '<div class="pc-search-box">' +
            '<span class="pc-search-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></span>' +
            '<input id="settings-search-input" class="glass-input pc-search-input" type="search" autocomplete="off" enterkeyhint="search" placeholder="搜索设置，例如：字体、壁纸、提醒" aria-label="搜索设置" />' +
            '<button type="button" class="pc-search-clear" id="settings-search-clear" aria-label="清空搜索" hidden>×</button>' +
          '</div>' +
          '<div class="pc-search-status" id="settings-search-status" role="status" aria-live="polite"></div>' +
        '</div>' +
        '<div id="settings-search-results" class="pc-results" aria-label="搜索结果" hidden></div>' +
        '<div id="settings-search-empty" class="pc-empty" hidden>没有找到匹配的设置，试试「字体」「壁纸」「提醒」「备份」等关键词。</div>' +
        '<div id="pc-groups">' + groupsHtml + '</div>' +
      '</section>' +
      pagesHtml +
      '<div id="sorg-holders" class="pc-holders" hidden></div>';
    title.insertAdjacentElement('afterend', wrap);
    var privacyBody = pageBody('privacy');
    if (privacyBody && !document.getElementById('sorg-ai-scope')) {
      var scope = document.createElement('div');
      scope.id = 'sorg-ai-scope';
      scope.className = 'pc-scope';
      scope.setAttribute('aria-label', '小智可协助修改的设置范围与隐私边界');
      scope.innerHTML = '<strong>小智可协助修改：</strong>布局、背景、字体、密度、强调色、主题、首页入口、模块开关与常用、提醒偏好、小黑陪伴偏好。' +
        '<br/><strong>隐私边界：</strong>密码、API Key、账号凭证与备份口令只走对应专用表单，不在聊天中处理或保存，也不会发送给模型。';
      privacyBody.insertBefore(scope, privacyBody.firstChild);
    }
    var privacyBody2 = pageBody('privacy');
    if (privacyBody2 && !privacyBody2.querySelector('#sorg-advanced')) {
      var adv = document.createElement('details');
      adv.id = 'sorg-advanced';
      adv.className = 'pc-advanced';
      adv.innerHTML = '<summary class="pc-advanced-summary">高级与数据操作</summary>' +
        '<p class="pc-adv-note">低频或危险操作放在这里，原有确认流程与数据都会保留。</p>' +
        '<div class="pc-adv-body" id="sorg-advanced-body"></div>';
      privacyBody2.appendChild(adv);
      adv.addEventListener('toggle', function () { advancedOpen = adv.open; });
    }
    bindShellEvents(wrap);
    return wrap;
  }

  function bindShellEvents(wrap) {
    var input = $('#settings-search-input', wrap);
    if (input) {
      input.addEventListener('input', function () {
        searchQuery = input.value.trim();
        renderSearchResults();
      });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && input.value) { e.preventDefault(); clearSearch(true); return; }
        if (e.key === 'Enter' && searchMatchRows.length) {
          e.preventDefault();
          var first = searchMatchRows[0];
          if (first) openSearchResult(first);
        }
      });
    }
    var clearBtn = $('#settings-search-clear', wrap);
    if (clearBtn) clearBtn.addEventListener('click', function () { clearSearch(true); });
    wrap.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var openBtn = t.closest('[data-pc-open]');
      if (openBtn) {
        e.preventDefault();
        openPage(openBtn.getAttribute('data-pc-open'));
        return;
      }
      if (t.closest('[data-pc-back]')) {
        e.preventDefault();
        goBackFromPage();
        return;
      }
      var res = t.closest('[data-pc-result]');
      if (res) {
        e.preventDefault();
        var idx = Number(res.getAttribute('data-pc-result'));
        var item = searchMatchRows[idx];
        if (item) openSearchResult(item);
        return;
      }
      if (t.closest('#pc-about-privacy-btn')) {
        e.preventDefault();
        try {
          if (window.__wrWorkbenchBridge && typeof window.__wrWorkbenchBridge.openPrivacy === 'function') window.__wrWorkbenchBridge.openPrivacy();
          else { var pb = document.getElementById('wr-privacy-open-btn'); if (pb) pb.click(); }
        } catch (_) {}
        return;
      }
      if (t.closest('#pc-about-guide-btn')) {
        e.preventDefault();
        try { if (typeof window.__wrOpenGuide === 'function') window.__wrOpenGuide({ start: 'welcome' }); } catch (_) {}
        return;
      }
    });
  }

  function clearSearchState() {
    searchQuery = '';
    searchMatchRows = [];
    var input = $('#settings-search-input');
    if (input) input.value = '';
    var clearBtn = $('#settings-search-clear');
    if (clearBtn) clearBtn.hidden = true;
    var resBox = $('#settings-search-results');
    if (resBox) { resBox.hidden = true; resBox.innerHTML = ''; }
    var empty = $('#settings-search-empty');
    if (empty) empty.hidden = true;
    var status = $('#settings-search-status');
    if (status) status.textContent = '';
  }
  function clearSearch(focus) {
    clearSearchState();
    if (focus) { var input = $('#settings-search-input'); if (input) { try { input.focus(); } catch (_) {} } }
  }
  function rowDisplayTitle(row) {
    var el = row.querySelector('.setting-title');
    var t = el ? String(el.textContent || '').replace(/主入口|与主入口联动/g, '').trim() : '';
    if (!t) t = String(row.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 26);
    return t || '设置项';
  }
  function rowDisplaySub(row) {
    var el = row.querySelector('.setting-sub');
    return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 68) : '';
  }
  function rowText(row) {
    var s = row.textContent || '';
    $$('input, select, textarea, button', row).forEach(function (el) {
      if (el.getAttribute('aria-label')) s += ' ' + el.getAttribute('aria-label');
      if (el.getAttribute('placeholder')) s += ' ' + el.getAttribute('placeholder');
      if (el.getAttribute('title')) s += ' ' + el.getAttribute('title');
      if (el.id) s += ' ' + el.id;
    });
    return s.replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function renderSearchResults() {
    var q = searchQuery.trim().toLowerCase();
    var clearBtn = $('#settings-search-clear');
    if (clearBtn) clearBtn.hidden = !q;
    var resBox = $('#settings-search-results');
    var empty = $('#settings-search-empty');
    var status = $('#settings-search-status');
    if (!q) {
      searchMatchRows = [];
      if (resBox) { resBox.hidden = true; resBox.innerHTML = ''; }
      if (empty) empty.hidden = true;
      if (status) status.textContent = '';
      return;
    }
    var matches = [];
    var seenPage = {};
    PAGES.forEach(function (p) {
      if (p.title.toLowerCase().indexOf(q) >= 0 || p.sub.toLowerCase().indexOf(q) >= 0) {
        if (!seenPage[p.key]) { seenPage[p.key] = true; matches.push({ kind: 'page', pageKey: p.key, title: p.title, sub: p.sub, row: null }); }
      }
    });
    var seen = {};
    $$('.pc-page .setting-row').forEach(function (row) {
      if (row.dataset.sorgRouted !== '1') return;
      var pgKey = row.dataset.pcPage || '';
      var pg = pageByKey(pgKey);
      if (!pg) return;
      if (rowText(row).indexOf(q) >= 0) {
        if (seen[row] === true) return;
        seen[row] = true;
        matches.push({ kind: 'row', pageKey: pgKey, title: rowDisplayTitle(row), sub: rowDisplaySub(row), cat: pg.title, row: row });
      }
    });
    searchMatchRows = matches.slice(0, 50);
    if (status) status.textContent = searchMatchRows.length ? '找到 ' + searchMatchRows.length + ' 项（可直接进入对应页面）' : '没有找到匹配的设置';
    if (empty) empty.hidden = searchMatchRows.length > 0;
    if (resBox) {
      if (!searchMatchRows.length) { resBox.hidden = true; resBox.innerHTML = ''; return; }
      resBox.hidden = false;
      resBox.innerHTML = searchMatchRows.map(function (it, i) {
        if (it.kind === 'page') {
          return '<button type="button" class="pc-result-btn" data-pc-result="' + i + '" aria-label="' + esc(it.title + '，进入页面') + '">' +
            '<span class="pc-result-main"><span class="pc-result-title">' + esc(it.title) + '</span><span class="pc-result-sub">' + esc(it.sub || '') + '</span></span>' +
            '<span class="pc-result-cat">进入页面</span></button>';
        }
        return '<button type="button" class="pc-result-btn" data-pc-result="' + i + '" aria-label="' + esc(it.title + '，' + it.cat) + '">' +
          '<span class="pc-result-main"><span class="pc-result-title">' + esc(it.title) + '</span>' +
            (it.sub ? '<span class="pc-result-sub">' + esc(it.sub) + '</span>' : '') + '</span>' +
          '<span class="pc-result-cat">' + esc(it.cat) + '</span></button>';
      }).join('');
    }
  }
  function openSearchResult(item) {
    if (!item) return;
    clearSearchState();
    if (item.kind === 'page') { openPage(item.pageKey, { focusPage: true }); return; }
    openPage(item.pageKey, { targetRow: item.row });
  }

  function setPageVisibility(key) {
    var sh = shell();
    if (!sh) return;
    var hub = $('#pc-hub', sh);
    if (hub) hub.hidden = !!key;
    $$('.pc-page', sh).forEach(function (pg) { pg.hidden = (pg.getAttribute('data-pc-page') !== key); });
  }
  function openPage(key, opts) {
    opts = opts || {};
    if (!pageByKey(key)) return false;
    if (!shell()) organize();
    if (!shell()) return false;
    if (!activePage && !opts.fromPop) {
      try { hubScrollY = window.scrollY || 0; } catch (_) { hubScrollY = 0; }
    }
    activePage = key;
    lastOpenedKey = key;
    if (searchQuery || searchMatchRows.length) clearSearchState();
    setPageVisibility(key);
    updateSummaries();
    var pgEl = pageEl(key);
    if (pgEl) {
      var titleEl = pgEl.querySelector('.pc-page-title');
      if (titleEl && !opts.fromPop && !opts.keepScroll) { try { titleEl.focus({ preventScroll: true }); } catch (_) {} }
    }
    if (!opts.fromPop) {
      try { history.pushState({ pcPage: key }, '', '#pc-' + key); } catch (_) {}
    }
    try { if (typeof window.__wrEnhanceAppearanceVisual === 'function') window.__wrEnhanceAppearanceVisual(); } catch (_) {}
    if (opts.targetRow) {
      var row = opts.targetRow;
      var adv = row.closest('.pc-advanced');
      if (adv) { adv.open = true; advancedOpen = true; }
      setTimeout(function () {
        try { row.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
        var focusEl = row.querySelector('button:not([disabled]), input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])') || row;
        if (focusEl === row && !row.hasAttribute('tabindex')) row.setAttribute('tabindex', '-1');
        try { focusEl.focus({ preventScroll: true }); } catch (_) {}
        row.classList.add('pc-target-flash');
        setTimeout(function () { try { row.classList.remove('pc-target-flash'); } catch (_) {} }, 1600);
      }, 60);
    } else if (!opts.keepScroll) {
      scrollInstant(0);
    }
    return true;
  }
  function showHubOnly(opts) {
    opts = opts || {};
    activePage = null;
    setPageVisibility(null);
    updateSummaries();
    scrollInstant(hubScrollY || 0);
    if (opts.restoreFocus !== false && lastOpenedKey) {
      try {
        var btn = shell() && shell().querySelector('[data-pc-open="' + lastOpenedKey + '"]');
        if (btn) btn.focus({ preventScroll: true });
      } catch (_) {}
    }
  }
  function closePageForTab() {
    if (!activePage) return;
    activePage = null;
    setPageVisibility(null);
    try { if (history.state && history.state.pcPage) history.replaceState(null, '', location.pathname + location.search); } catch (_) {}
  }
  function goBackFromPage() {
    if (!activePage) return;
    if (history.state && history.state.pcPage) {
      try { history.back(); return; } catch (_) {}
    }
    showHubOnly();
  }
  function handlePopState(e) {
    var st = e && e.state;
    if (st && st.pcPage && pageByKey(st.pcPage)) {
      activePage = st.pcPage;
      setPageVisibility(st.pcPage);
      updateSummaries();
      return;
    }
    if (activePage) showHubOnly();
  }

  /* ---------------- 归类与 DOM 迁移 ---------------- */
  function appendRow(pageKey, row) {
    var rows = pageRows(pageKey);
    if (!rows) return;
    rows.appendChild(row);
    row.dataset.sorgRouted = '1';
    row.dataset.pcPage = pageKey;
  }
  function addTag(row, text, cls) {
    if (!row || row.querySelector('.pc-tag.' + (cls || 'tag'))) return;
    var title = row.querySelector('.setting-title') || row.querySelector('.setting-text');
    if (!title) return;
    var tag = document.createElement('span');
    tag.className = 'pc-tag ' + (cls || 'tag');
    tag.textContent = text;
    title.appendChild(document.createTextNode(' '));
    title.appendChild(tag);
  }
  function addJumpLink(row, targetId) {
    if (!row || row.querySelector('[data-pc-jump]')) return;
    var holder = row.querySelector('.setting-text') || row;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'pc-jump-btn';
    b.setAttribute('data-pc-jump', targetId);
    b.textContent = '跳到主入口';
    holder.appendChild(b);
  }
  function routeRow(row, fallbackPage) {
    if (!row || row.dataset.sorgRouted === '1') return;
    var id = row.id || '';
    var has = function (sel) { try { return row.matches(sel) || !!row.querySelector(sel); } catch (_) { return false; } };
    var text = (row.textContent || '').replace(/\s+/g, ' ');
    var pg = '';
    if (has('#wr-pz-motion') || has('#wr-pz-sound') || has('#wr-pz-vibrate') || has('#wr-pz-contrast') ||
        has('#wr-fx-motion') || has('[data-open-modal="ai-settings"]') || has('#wr-style-setting-sub') ||
        has('#wr-style-reset') || has('[data-wr-style]') || has('#wr-style-length') || has('#wr-style-pref') ||
        has('#wr-settings-advice-toggle') || has('#wr-settings-advice-reset') ||
        /AI 助手|AI助手|表达风格|表达细化|每日轻建议|高对比度|动效等级|声音|震动反馈|低功耗/.test(text)) {
      pg = 'more';
    } else if (has('#wr-pz-privacy') || has('#wr-privacy-open-btn') || has('#wr-smart-memory-open') ||
        /隐私与数据说明|数字与金额隐私遮挡|隐私遮挡|小智记忆|记忆与个性化/.test(text)) {
      pg = 'privacy';
    } else if (has('#wr-pz-pet') || has('#wr-pz-pet-more') || has('#wr-xh-quiet') || has('#wr-xiaohei-cabin-btn') ||
        has('#wr-xh-settings-show') || has('#wr-pet-show-switch') || /小黑|安静陪伴|陪伴设置/.test(text)) {
      pg = 'pet';
    } else if (has('#wr-pz-module-manage') || /模块隐藏与排序/.test(text)) {
      pg = 'modules';
    } else if (id === 'wr-setting-home-review' || id === 'wr-setting-home-continue' || id === 'wr-smart-continue-row' ||
        has('#wr-pz-greeting') || has('#wr-pz-continue') || has('#wr-smart-continue-toggle') ||
        has('[data-action="toggle-home-review-entry"]') || has('[data-action="toggle-home-continue"]')) {
      pg = 'appearance';
    } else if (has('#wr-pz-font') || has('#wr-pz-density') || has('[data-pz-accent]') ||
        has('.theme-swatches') || has('[data-set-theme]') || has('[data-wr-full-theme]') ||
        id === 'wr-dynwp-row' || has('#wr-dynwp-apply') || has('#wr-dynwp-preview') ||
        has('#wr-pz-undo') || has('#wr-pz-reset-display') || has('#wr-pz-reset-color') || has('#wr-pz-reset-pet') ||
        /视觉主题|主题点缀|动态壁纸|恢复外观默认|首页问候|首页续接|首页回顾入口/.test(text)) {
      pg = 'appearance';
    } else if (has('#wr-settings-auth-btn') || has('#wr-settings-password-btn') || has('#wr-settings-delete-account-btn') ||
        /小智云端账号/.test(text)) {
      pg = 'profile';
    } else if (has('#wr-settings-upload-btn') || has('#wr-settings-restore-btn') || has('#wr-rel-entry') ||
        has('[data-open-modal="export-backup"]') || has('[data-action="trigger-import"]') || has('[data-open-modal="demo-options"]') ||
        /个性化数据同步|数据与同步|导出备份|从备份文件恢复|演示数据与重置/.test(text)) {
      pg = 'privacy';
    } else if (has('#wr-smart-notify-open') || has('#wr-notify-settings-btn') || has('[data-action="toggle-notify"]') ||
        has('#wr-reminder-perm-btn') || has('#wr-reminder-test-btn') || has('#wr-smart-review-freq') ||
        /定时提醒|通知与时段|通知偏好|浏览器桌面系统提醒|回顾频率|恢复智能与提醒默认/.test(text)) {
      pg = 'reminders';
    } else if (has('[data-set-gender]') || has('[data-action="edit-name"]') || /首页称呼/.test(text)) {
      pg = 'profile';
    } else if (has('[data-action="open-guide"]') || has('#wr-setting-feedback') || has('[data-action="open-feedback"]')) {
      pg = 'help';
    } else if (fallbackPage) {
      pg = fallbackPage;
    } else {
      if (/通知|提醒|免打扰/.test(text)) pg = 'reminders';
      else if (/隐私|记忆|备份|同步|数据/.test(text)) pg = 'privacy';
      else if (/小黑|宠物/.test(text)) pg = 'pet';
      else if (/外观|背景|字体|主题|动效|密度|强调色|排版|首页/.test(text)) pg = 'appearance';
      else if (/称呼|职业|性别|个人|账号/.test(text)) pg = 'profile';
      else if (/帮助|引导|反馈/.test(text)) pg = 'help';
      else pg = 'more';
    }
    var advancedRow = has('[data-open-modal="demo-options"]') || /演示数据与重置/.test(text);
    if (advancedRow) {
      var advBody = $('#sorg-advanced-body');
      if (advBody && !advBody.contains(row)) {
        advBody.appendChild(row);
        row.dataset.sorgRouted = '1';
        row.dataset.pcPage = 'privacy';
        return;
      }
    }
    appendRow(pg, row);
    if (id === 'wr-setting-home-continue') addTag(row, '主入口', 'primary');
    if (id === 'wr-smart-continue-row' || has('#wr-pz-continue')) {
      addTag(row, '与主入口联动', 'linked');
      if (document.getElementById('wr-setting-home-continue')) addJumpLink(row, 'wr-setting-home-continue');
    }
    if (has('#wr-smart-notify-open')) {
      if (!row.id) row.id = 'pc-row-smart-notify';
      addTag(row, '主入口', 'primary');
    }
    if (has('#wr-notify-settings-btn')) {
      addTag(row, '与主入口联动', 'linked');
      var tn = document.getElementById('pc-row-smart-notify');
      if (tn) addJumpLink(row, tn.id);
    }
  }
  function moveBlock(pageKey, el, beforeRows) {
    if (!el) return;
    var body = pageBody(pageKey);
    if (!body) return;
    if (body.contains(el) && el.dataset.sorgMoved === '1') return;
    var rows = pageRows(pageKey);
    if (beforeRows && rows && rows.parentNode === body) body.insertBefore(el, rows);
    else body.appendChild(el);
    el.dataset.sorgMoved = '1';
  }
  function ensureProfileInfoRow() {
    if (document.getElementById('sorg-profile-info')) return;
    var rows = pageRows('profile');
    if (!rows) return;
    var row = document.createElement('div');
    row.className = 'setting-row';
    row.id = 'sorg-profile-info';
    row.dataset.sorgRouted = '1';
    row.dataset.pcPage = 'profile';
    row.innerHTML = '<div class="setting-text"><div class="setting-title">个人信息</div>' +
      '<div class="setting-sub">称呼、身份、城市、生活目标与习惯（用于职业推荐和生活推荐）</div></div>' +
      '<button type="button" class="glass-btn glass-loop-small-btn" data-pc-open-hub>编辑个人信息</button>';
    var btn = row.querySelector('[data-pc-open-hub]');
    if (btn) btn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      try {
        if (window.__wrWorkbenchBridge && typeof window.__wrWorkbenchBridge.openHubProfile === 'function') window.__wrWorkbenchBridge.openHubProfile();
      } catch (_) {}
    });
    rows.insertBefore(row, rows.firstChild);
  }
  function organize() {
    var root = viewRoot();
    if (!root || !root.querySelector('.page-title-block')) return;
    var wrap = ensureShell(root);
    if (!wrap) return;
    organizing = true;
    try {
      var holders = $('#sorg-holders', wrap);
      var appMount = root.querySelector('#wr-appearance-mount') || document.getElementById('wr-appearance-mount');
      if (appMount) {
        $$(':scope > .section-heading', appMount).forEach(function (h) { h.hidden = true; });
        var appSec = appMount.querySelector('#wr-appearance-section');
        if (appSec) {
          $$('.section-heading', appSec).forEach(function (h) { h.hidden = true; });
          $$('.setting-row', appSec).forEach(function (r) {
            if (r.querySelector('#wr-fx-motion')) {
              if (r.dataset.pcPage !== 'more' || !document.getElementById('pc-page-more').contains(r)) {
                r.dataset.sorgRouted = '1';
                appendRow('more', r);
              }
            }
          });
        }
        moveBlock('appearance', appMount, true);
        $$('#wr-pz-section .setting-row', appMount).forEach(function (r) { routeRow(r, 'appearance'); });
        $$('.section-heading', appMount).forEach(function (h) { h.hidden = true; });
      }
      var smartMount = root.querySelector('#wr-smart-reminder-mount') || document.getElementById('wr-smart-reminder-mount');
      if (smartMount) {
        $$('#wr-smart-reminder-section .setting-row', smartMount).forEach(function (r) { routeRow(r, 'reminders'); });
        $$(':scope > .section-heading', smartMount).forEach(function (h) { h.hidden = true; });
        var mtSec = smartMount.querySelector('#wr-smart-reminder-section');
        if (mtSec) mtSec.hidden = true;
        if (holders && !holders.contains(smartMount)) holders.appendChild(smartMount);
      }
      var acct = root.querySelector('#wr-settings-account') || document.getElementById('wr-settings-account');
      if (acct) {
        $$(':scope > .glass-card > .setting-row, :scope > .setting-row', acct).forEach(function (r) { routeRow(r, 'more'); });
        $$('.section-heading', acct).forEach(function (h) { h.hidden = true; });
        if (holders && !holders.contains(acct)) holders.appendChild(acct);
      }
      var petCard = root.querySelector('#wr-pet-plus-entry') || document.getElementById('wr-pet-plus-entry');
      if (petCard) moveBlock('pet', petCard, false);
      var relCard = root.querySelector('#wr-rel-entry') || document.getElementById('wr-rel-entry');
      if (relCard) moveBlock('privacy', relCard, true);
      var children = Array.prototype.slice.call(root.children);
      children.forEach(function (el) {
        if (el === wrap || el.classList.contains('page-title-block')) return;
        if (el.id === 'settings-org-shell') return;
        if (el.id === 'wr-settings-account' || el.id === 'wr-smart-reminder-mount') return;
        if (el.id === 'wr-pet-plus-entry' || el.id === 'wr-rel-entry' || el.id === 'wr-appearance-mount') return;
        if (el.classList.contains('section-heading')) { el.hidden = true; return; }
        if (el.classList.contains('glass-card')) {
          if (el.querySelector('[data-set-occupation]')) {
            var occRows = $$('.setting-row', el);
            if (occRows.length === 1 && occRows[0].querySelector('[data-set-occupation]')) {
              var bodyP = pageBody('profile');
              var existingOcc = bodyP && bodyP.querySelector('.pc-occ-card');
              if (bodyP && !existingOcc) {
                el.classList.add('pc-occ-card');
                moveBlock('profile', el, true);
              }
            } else {
              $$('.setting-row', el).forEach(function (r) { routeRow(r, 'profile'); });
            }
            return;
          }
          if (el.querySelector('[data-action="open-guide"]') || el.querySelector('#wr-setting-feedback') || el.querySelector('[data-action="open-feedback"]')) {
            var helpBody = pageBody('help');
            if (helpBody && !helpBody.contains(el)) {
              el.classList.add('pc-help-card');
              moveBlock('help', el, false);
            }
            return;
          }
          if (/关于备份加密与隐私边界|关于备份加密/.test(el.textContent || '')) {
            el.classList.add('pc-privacy-note-card');
            moveBlock('privacy', el, false);
            return;
          }
          var rowsIn = $$('.setting-row', el);
          if (rowsIn.length) {
            rowsIn.forEach(function (r) { routeRow(r, 'more'); });
            if (!el.querySelector('.setting-row') && !el.querySelector('input, select, textarea, button')) {
              if (el.parentNode) el.parentNode.removeChild(el);
            } else if (!el.querySelector('.setting-row')) {
              moveBlock('more', el, false);
            }
            return;
          }
          if ((el.textContent || '').trim()) moveBlock('privacy', el, false);
        }
      });
      ensureProfileInfoRow();
      $$('#view-settings > .section-heading').forEach(function (h) { h.hidden = true; });
      if (activePage) {
        setPageVisibility(activePage);
        updateSummaries();
      } else {
        setPageVisibility(null);
        updateSummaries();
      }
      if (searchQuery) renderSearchResults();
      try { if (typeof window.__wrEnhanceAppearanceVisual === 'function') window.__wrEnhanceAppearanceVisual(); } catch (_) {}
    } finally {
      organizing = false;
    }
  }
  function schedule() {
    if (scheduled || organizing) return;
    scheduled = true;
    setTimeout(function () {
      scheduled = false;
      if (organizing) { schedule(); return; }
      organize();
    }, 70);
  }
  function initObserver() {
    var root = viewRoot();
    if (!root || !window.MutationObserver) return;
    var mo = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === 'childList') {
          for (var j = 0; j < m.addedNodes.length; j++) {
            var n = m.addedNodes[j];
            if (n && n.nodeType === 1 && !n.closest('#settings-org-shell')) { schedule(); return; }
          }
        }
      }
      var sh = shell();
      if (!sh || !root.contains(sh)) schedule();
      else if (root.querySelector('#wr-pet-plus-entry:not([data-sorg-moved]), #wr-rel-entry:not([data-sorg-moved]), #wr-settings-account .setting-row:not([data-sorg-routed])')) schedule();
    });
    mo.observe(root, { childList: true, subtree: true });
  }
  function boot() {
    var root = viewRoot();
    if (!root) return;
    initObserver();
    window.addEventListener('popstate', handlePopState);
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var dock = t.closest('.dock-item[data-tab]');
      if (dock && dock.getAttribute('data-tab') !== 'settings' && activePage) closePageForTab();
    }, true);
    window.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !activePage) return;
      if (document.querySelector('.wr-auth-mask, #modal-backdrop:not(.hidden), .mc-mask, #wr-guide-mask, .wr-hub-mask')) return;
      e.preventDefault();
      goBackFromPage();
    });
    setInterval(function () {
      if (shell() && viewRoot() && viewRoot().classList.contains('active')) updateSummaries();
    }, 900);
    schedule();
  }
  function mapLegacyCat(cat) {
    if (!cat) return '';
    var map = { profile: 'profile', appearance: 'appearance', home: 'appearance', ai: 'more', reminder: 'reminders', data: 'privacy', modules: 'modules', pet: 'pet', more: 'more', privacy: 'privacy', help: 'help', about: 'about' };
    return map[cat] || (pageByKey(cat) ? cat : '');
  }
  function jumpToCategory(cat) {
    if (!shell()) organize();
    if (!shell()) return false;
    var key = mapLegacyCat(cat);
    if (key) return openPage(key, { focusPage: true });
    showHubOnly();
    return true;
  }
  function jumpToSetting(id) {
    var target = document.getElementById(id);
    if (!target) return false;
    var row = target.closest('.setting-row');
    if (row) {
      var pgKey = row.dataset.pcPage;
      if (pgKey) { openPage(pgKey, { targetRow: row }); return true; }
    }
    openPage('more');
    return false;
  }
  window.__wrSettingsOrg = {
    organize: function () { organize(); },
    applySearch: function () { renderSearchResults(); },
    getCatOpen: function () { return {}; },
    getSearchQuery: function () { return searchQuery; },
    expandAll: function () {},
    clearSearch: clearSearch,
    jumpToCategory: jumpToCategory,
    jumpToSetting: jumpToSetting,
    openPage: function (key) { return openPage(key); },
    getActivePage: function () { return activePage; },
    back: goBackFromPage,
    getPageSummary: function (key) { return pageSummaryText(key); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
