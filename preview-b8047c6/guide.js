/* ==========================================================================
   task-010 · 登录前新手引导
   - 首次欢迎提示（先试着记一笔）+ 四步可操作试玩（今天 / 小智 / 模块 / 回顾）
   - 演示记录只存在于本实例内存；不写真实记录、不调模型、不请求账号或权限
   - 独立版本化本机标记 wisdom_guide_v1；仅保存完成/跳过等展示状态
   ========================================================================== */
(function () {
  'use strict';

  var KEY = 'wisdom_guide_v1';
  var VERSION = 1;
  var TOKEN_KEY = 'wisdom_auth_token_v1';
  var DEMO_TASK_IDS = { t1: 1, t2: 1, t3: 1, t4: 1 };
  var DEMO_TASK_TITLES = {
    '整理本周工作复盘 PPT': 1,
    '取快递 & 买蓝莓酸奶': 1,
    '回复导师项目邮件': 1,
    '预约周末口腔常规检查': 1
  };
  var DEMO_MEMO_IDS = { m1: 1, m2: 1 };
  var DEMO_MED_IDS = { med1: 1, med2: 1 };
  var DEMO_CM_IDS = { cm_water: 1 };

  var storageOk = true;
  var stored = null;           // { version, shown, status, shownAt, completedAt, skippedAt }
  var sessionPrompted = false; // 存储不可用时，当前会话只提示一次
  var holdOnboarding = false;  // 占位：引导展示前先挂起职业选择弹层

  var guide = {
    open: false,
    flow: 'closed', // welcome | step1 | step2 | step3 | step4 | closed
    manual: false,
    openerFocus: null,
    status: '',
    noteShown: false,
    noteDraft: '今天完成了第一笔试玩记录',
    noteCaptured: false,
    aiGenerated: false,
    aiConfirmed: false,
    modSearched: false,
    modPinned: false,
    skippedFrom: ''
  };

  // 演示数据：仅在实例内存中，退出/刷新即清空
  var demo = resetDemo();
  function resetDemo() {
    return { note: null, schedule: null, pinned: false };
  }

  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }

  function guideNow() {
    // 演示可注入固定时间便于测试：window.__wrGuideNow = '2026-12-17T10:00:00' 或函数
    try {
      var inj = window.__wrGuideNow;
      if (typeof inj === 'function') { var r = inj(); if (r) return new Date(r); }
      else if (inj) return new Date(inj);
    } catch (_) {}
    return new Date();
  }
  function tomorrowKey() {
    var d = guideNow();
    var t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    t.setDate(t.getDate() + 1);
    return dateKey(t);
  }
  function tomorrowLabel() {
    var k = tomorrowKey();
    var parts = k.split('-');
    return '明天（' + Number(parts[1]) + ' 月 ' + Number(parts[2]) + ' 日）19:00';
  }

  function isLoggedIn() {
    try { return !!localStorage.getItem(TOKEN_KEY); } catch (_) { return false; }
  }
  function readStored() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (o && o.version === VERSION) return o;
      return null;
    } catch (_) {
      storageOk = false;
      return null;
    }
  }
  function writeStored(patch) {
    stored = Object.assign({ version: VERSION, shown: false, status: '' }, stored || {}, patch || {});
    if (!storageOk) return;
    try { localStorage.setItem(KEY, JSON.stringify(stored)); } catch (_) { storageOk = false; }
  }

  // 识别老用户：已有有效用户记录或显式设置；预置默认值与演示数据不算使用记录
  function isExistingUser() {
    try {
      var raw = localStorage.getItem('wisdom_platform_web_v1');
      if (raw) {
        var st = JSON.parse(raw);
        if (st && typeof st === 'object') {
          // 说明：cloud-pre.js 会把 occupationChosen 强制视为 true，不能作为使用信号
          if (st.userName && st.userName !== '小黄同学') return true;
          if (Array.isArray(st.tasks) && st.tasks.some(function (t) {
            if (!t) return false;
            return !DEMO_TASK_IDS[String(t.id || '')] || (t.title && !DEMO_TASK_TITLES[t.title]);
          })) return true;
          if (Array.isArray(st.memos) && st.memos.some(function (m) { return m && !DEMO_MEMO_IDS[String(m.id || '')]; })) return true;
          if (Array.isArray(st.medicines) && st.medicines.some(function (m) { return m && !DEMO_MED_IDS[String(m.id || '')]; })) return true;
          if (Array.isArray(st.customModules) && st.customModules.some(function (m) { return m && !DEMO_CM_IDS[String(m.id || '')]; })) return true;
          if (Array.isArray(st.timelineEvents) && st.timelineEvents.length) return true;
          if (Array.isArray(st.goalPlans) && st.goalPlans.length) return true;
          if (st.aiMessages && st.aiMessages.length > 1) return true;
          if (st.moods && Object.keys(st.moods).length) return true;
        }
      }
      // 其他用户数据 / 显式设置键（存在即视为用过）
      var keys = ['wisdom_timeline_v1', 'wisdom_schedule_events_v1', 'wisdom_focus_records_v1', 'wisdom_focus_active_v1',
        'wisdom_goal_plans_v1', 'wisdom_profile_v1', 'wisdom_home_review_entry_v1', 'wisdom_auth_email_v1',
        'wisdom_qc_undo_v1', 'wisdom_external_ledger_v1'];
      for (var i = 0; i < keys.length; i++) {
        var v = null;
        try { v = localStorage.getItem(keys[i]); } catch (_) {}
        if (!v || v === '[]' || v === '{}' || v === 'null') continue;
        if (keys[i] === 'wisdom_profile_v1') {
          try {
            var p = JSON.parse(v);
            if (p && (p.name || p.occupation || (Array.isArray(p.occupations) && p.occupations.length) || (Array.isArray(p.goals) && p.goals.length))) return true;
          } catch (_) {}
          continue;
        }
        return true;
      }
    } catch (_) {}
    return false;
  }

  function shouldAutoShow() {
    if (isLoggedIn()) return false;
    if (stored && stored.shown) return false;
    if (!storageOk) { if (sessionPrompted) return false; }
    if (isExistingUser()) return false;
    return true;
  }

  function releaseHold(triggerOnboarding) {
    var was = holdOnboarding;
    holdOnboarding = false;
    if (triggerOnboarding && was) {
      try { if (typeof window.__wrOpenOccupationOnboarding === 'function') window.__wrOpenOccupationOnboarding(); } catch (_) {}
    }
  }

  function setStatus(msg) {
    guide.status = msg || '';
    var el = document.getElementById('wr-guide-status');
    if (!el) return;
    el.textContent = guide.status;
    if (guide.status) {
      el.classList.remove('wr-guide-status-pop');
      // 重新触发一次简短反馈（减少动态时仅更新文字）
      void el.offsetWidth;
      el.classList.add('wr-guide-status-pop');
    }
  }

  function stepTab(flow) {
    if (flow === 'step1') return 'today';
    if (flow === 'step2') return 'ai';
    if (flow === 'step3') return 'modules';
    if (flow === 'step4') return 'review';
    return '';
  }
  function switchTab(tab) {
    try {
      var btn = document.querySelector('.dock-item[data-tab="' + tab + '"]');
      if (btn) btn.click();
    } catch (_) {}
  }

  function spotlightSelector(flow) {
    if (flow === 'step1') return '#wr-home-quick-btn';
    if (flow === 'step2') return '#ai-chat-input';
    if (flow === 'step3') return '#wb-search-input';
    return '';
  }

  function clearSpotlight() {
    var ring = document.getElementById('wr-guide-ring');
    if (ring) ring.remove();
    var prev = document.querySelectorAll('.wr-guide-target');
    for (var i = 0; i < prev.length; i++) prev[i].classList.remove('wr-guide-target');
  }
  function updateSpotlight() {
    var ring = document.getElementById('wr-guide-ring');
    var sel = guide.open ? spotlightSelector(guide.flow) : '';
    if (!sel) { clearSpotlight(); return null; }
    var el = document.querySelector(sel);
    if (!el) { clearSpotlight(); return null; }
    var prev = document.querySelectorAll('.wr-guide-target');
    for (var i = 0; i < prev.length; i++) if (prev[i] !== el) prev[i].classList.remove('wr-guide-target');
    el.classList.add('wr-guide-target');
    var r = el.getBoundingClientRect();
    if (!r || (r.width === 0 && r.height === 0)) return null;
    if (!ring) {
      ring = document.createElement('div');
      ring.id = 'wr-guide-ring';
      ring.className = 'wr-guide-ring';
      ring.setAttribute('aria-hidden', 'true');
      document.body.appendChild(ring);
    }
    var pad = 5;
    ring.style.left = Math.max(2, r.left - pad) + 'px';
    ring.style.top = Math.max(2, r.top - pad) + 'px';
    ring.style.width = Math.max(0, r.width + pad * 2) + 'px';
    ring.style.height = Math.max(0, r.height + pad * 2) + 'px';
    return el;
  }

  function markState(patch) {
    writeStored(patch);
  }

  function openGuide(opts) {
    opts = opts || {};
    if (guide.open) return;
    if (storageOk && !(stored && stored.shown)) markState({ shown: true, shownAt: new Date().toISOString() });
    if (!storageOk && !sessionPrompted) sessionPrompted = true;
    if (guide.manual === false && !opts.manual && shouldAutoShowWasHold()) {
      // 自动提示：打开即标记已展示
    }
    guide.open = true;
    guide.manual = !!opts.manual;
    guide.skippedFrom = '';
    guide.status = '';
    guide.noteShown = false;
    guide.noteCaptured = false;
    guide.aiGenerated = false;
    guide.aiConfirmed = false;
    guide.modSearched = false;
    guide.modPinned = false;
    guide.noteDraft = '今天完成了第一笔试玩记录';
    demo = resetDemo();
    try {
      var ae = document.activeElement;
      guide.openerFocus = (ae && ae !== document.body) ? ae : null;
    } catch (_) { guide.openerFocus = null; }
    ensureMask();
    setFlow(opts.start || 'welcome', true);
  }
  function shouldAutoShowWasHold() { return false; }

  function ensureMask() {
    var mask = document.getElementById('wr-guide-mask');
    if (mask) { mask.classList.remove('hidden'); return mask; }
    mask = document.createElement('div');
    mask.id = 'wr-guide-mask';
    mask.className = 'wr-guide-mask';
    document.body.appendChild(mask);
    return mask;
  }

  function closeGuide(status, opts) {
    if (!guide.open) return;
    opts = opts || {};
    var opener = guide.openerFocus;
    var wasAutoFlow = !guide.manual;
    guide.open = false;
    guide.flow = 'closed';
    guide.status = '';
    clearSpotlight();
    var mask = document.getElementById('wr-guide-mask');
    if (mask) mask.remove();
    // 清理演示记录与全部临时状态
    demo = resetDemo();
    guide.noteShown = false;
    guide.noteCaptured = false;
    guide.aiGenerated = false;
    guide.aiConfirmed = false;
    guide.modSearched = false;
    guide.modPinned = false;
    guide.openerFocus = null;
    var nowIso = new Date().toISOString();
    if (status === 'completed') markState({ shown: true, status: 'completed', completedAt: nowIso });
    else if (status === 'skipped') markState({ shown: true, status: 'skipped', skippedAt: nowIso });
    else if (status === 'dismissed') markState({ shown: true, status: 'dismissed', skippedAt: nowIso });
    // 焦点恢复
    try {
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
      else {
        var fallback = document.querySelector('.dock-item[data-tab="today"]') || document.querySelector('.dock-item');
        if (fallback) fallback.focus({ preventScroll: true });
      }
    } catch (_) {}
    // 释放职业选择占位（仅自动提示流程且本地使用的情况下触发延后的职业选择）
    if (wasAutoFlow) releaseHold(!opts.deferOnboarding);
  }

  // 完成流程后打开登录：关闭引导 → 释放占位 → 打开现有登录弹层；登录弹层关闭后再决定是否补职业选择
  function closeAndLogin(status) {
    var wasAutoFlow = !guide.manual;
    closeGuide(status, { deferOnboarding: true });
    if (wasAutoFlow) {
      // 登录弹层关闭后（成功或取消）再让职业选择出现（若仍未选择）
      var tries = 0;
      var timer = setInterval(function () {
        tries++;
        if (!document.querySelector('.wr-auth-mask') || tries > 600) {
          clearInterval(timer);
          try { if (typeof window.__wrOpenOccupationOnboarding === 'function') window.__wrOpenOccupationOnboarding(); } catch (_) {}
        }
      }, 250);
    }
    try { if (typeof window.__wrOpenAuthModal === 'function') window.__wrOpenAuthModal('login'); } catch (_) {}
  }

  function setFlow(flow, first) {
    guide.flow = flow;
    if (flow === 'closed') { closeGuide('skipped'); return; }
    var tab = stepTab(flow);
    if (tab) switchTab(tab);
    render();
    // 切换页面后元素可能异步渲染，重试定位
    setTimeout(updateSpotlight, 0);
    setTimeout(updateSpotlight, 120);
    setTimeout(updateSpotlight, 320);
    if (tab) {
      setTimeout(function () {
        if (!guide.open || guide.flow !== flow) return;
        var sel = spotlightSelector(flow);
        var el = sel ? document.querySelector(sel) : null;
        if (el && el.scrollIntoView && flow !== 'step4') {
          try { el.scrollIntoView({ block: 'center', behavior: prefersReduced() ? 'auto' : 'smooth' }); } catch (_) {}
        }
        // 模块页由工作台异步挂载：若首次渲染时目标尚未出现，目标出现后刷新内嵌/高亮状态
        if (flow === 'step3' && el && guide._renderedMissing) {
          guide._renderedMissing = false;
          render();
        }
        updateSpotlight();
      }, flow === 'step3' ? 220 : 60);
    }
    if (first) setTimeout(function () { focusFirstInCard(); }, 40);
  }

  function prefersReduced() {
    try { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; }
  }

  function focusFirstInCard() {
    var card = document.getElementById('wr-guide-card');
    if (!card) return;
    var target = card.querySelector('[data-guide-autofocus]') || card.querySelector('[data-guide-primary]') || card.querySelector('button');
    if (target) { try { target.focus({ preventScroll: true }); } catch (_) {} }
  }

  function demoRecordList() {
    var out = [];
    if (demo.note) out.push({ type: '快记', title: demo.note, meta: '今天 · 随手记一笔（演示）' });
    if (demo.schedule) out.push({ type: '日程', title: demo.schedule.title, meta: demo.schedule.when + '（演示）' });
    if (demo.pinned) out.push({ type: '模块', title: '专注空间', meta: '已固定到示例模块栏（演示）' });
    return out;
  }

  function renderWelcome() {
    return '' +
      '<div class="wr-guide-head">' +
        '<div class="wr-guide-head-text">' +
          '<div class="wr-guide-kicker">新手试玩 · 可跳过 · 可重看</div>' +
          '<h2 class="wr-guide-title" id="wr-guide-title">先试着记一笔</h2>' +
          '<div class="wr-guide-sub" id="wr-guide-sub">体验一次记录和回顾，约 30 秒</div>' +
        '</div>' +
        '<button type="button" class="wr-guide-close" id="wr-guide-close" aria-label="关闭新手提示">×</button>' +
      '</div>' +
      '<div class="wr-guide-body" id="wr-guide-body">' +
        '<p class="wr-guide-lead">四步走一遍：今天记一笔 → 小智帮你核对 → 在模块里找到工具 → 回顾看到记录。演示只在本页内存里进行，<strong>不会写入你的真实记录</strong>，也不会联网。</p>' +
        '<ul class="wr-guide-entry-list">' +
          '<li><b>今天</b>：看下一件重要的事，随手记一笔</li>' +
          '<li><b>小智</b>：先确认再保存，也可以手动完成</li>' +
          '<li><b>模块</b>：搜索、固定常用工具</li>' +
          '<li><b>回顾</b>：回看今日复盘、时间线与报告</li>' +
          '<li><b>我的</b>：账号、外观，以及「新手引导 / 反馈与建议」</li>' +
        '</ul>' +
        '<div class="wr-guide-actions wr-guide-welcome-actions">' +
          '<button type="button" class="glass-btn accent wr-guide-btn-primary" id="wr-guide-try" data-guide-primary data-guide-autofocus>试一试</button>' +
          '<button type="button" class="glass-btn wr-guide-btn" id="wr-guide-login">直接登录</button>' +
          '<button type="button" class="glass-btn wr-guide-btn" id="wr-guide-local">先用本地版</button>' +
        '</div>' +
        '<div class="wr-guide-note">想注册新账号？点「直接登录」后，在登录弹窗里切换到注册即可。</div>' +
      '</div>' +
      '<div class="wr-guide-status" id="wr-guide-status" role="status" aria-live="polite"></div>';
  }

  function renderStep1() {
    var targetMissing = !document.querySelector('#wr-home-quick-btn');
    var notePanel = guide.noteShown ? (
      '<div class="wr-guide-demo" id="wr-guide-demo-note-panel">' +
        '<label class="wr-guide-label" for="wr-guide-demo-note">示例输入（只在演示中，不会保存）</label>' +
        '<textarea id="wr-guide-demo-note" class="wr-guide-textarea" rows="2" maxlength="80" placeholder="写一句今天想记下的话">' + esc(guide.noteDraft) + '</textarea>' +
        '<div class="wr-guide-demo-actions">' +
          '<button type="button" class="glass-btn accent wr-guide-btn-primary" id="wr-guide-note-save" data-guide-primary>' + (guide.noteCaptured ? '已记下示例 ✓' : '记下示例') + '</button>' +
        '</div>' +
        (guide.noteCaptured ? '<div class="wr-guide-demo-done">示例已记在演示里：「' + esc(demo.note || '') + '」</div>' : '') +
      '</div>'
    ) : '';
    var mirrorBtn = targetMissing
      ? '<button type="button" class="glass-btn accent wr-guide-btn-primary" id="wr-guide-embedded-quick" data-guide-primary>记一笔（内嵌示例）</button>'
      : '';
    return '' +
      '<div class="wr-guide-head">' +
        '<div class="wr-guide-head-text">' +
          '<div class="wr-guide-kicker">第 1 / 4 步 · 今天</div>' +
          '<h2 class="wr-guide-title" id="wr-guide-title">今天：随手记一笔</h2>' +
          '<div class="wr-guide-sub" id="wr-guide-sub">点一下高亮的「记一笔」，看看一句话怎么变成记录</div>' +
        '</div>' +
        '<button type="button" class="wr-guide-close" id="wr-guide-close" aria-label="关闭新手引导">×</button>' +
      '</div>' +
      '<div class="wr-guide-body" id="wr-guide-body">' +
        '<p class="wr-guide-lead">' + (targetMissing ? '当前页面没找到「记一笔」按钮，先用下面的内嵌示例体验：' : '看，页面上带边框的「记一笔」就是入口。点它一下（不会打开真实记录）：') + '</p>' +
        mirrorBtn + notePanel +
        '<div class="wr-guide-tip">真实使用时，写完一句话会先出现草案，点确认才会写入。</div>' +
      '</div>' +
      '<div class="wr-guide-progress" aria-hidden="true"><span class="on"></span><span></span><span></span><span></span></div>' +
      '<div class="wr-guide-status" id="wr-guide-status" role="status" aria-live="polite"></div>' +
      '<div class="wr-guide-foot">' +
        '<button type="button" class="wr-guide-skip" id="wr-guide-skip">跳过</button>' +
        '<div class="wr-guide-nav">' +
          '<button type="button" class="glass-btn wr-guide-btn" id="wr-guide-prev" disabled aria-disabled="true">上一步</button>' +
          '<button type="button" class="glass-btn accent wr-guide-btn" id="wr-guide-next" data-guide-primary>下一步</button>' +
        '</div>' +
      '</div>';
  }

  function renderStep2() {
    var schedule = {
      type: '日程',
      title: '复习英语',
      when: tomorrowLabel()
    };
    var draftCard = '';
    if (guide.aiGenerated) {
      draftCard = '' +
        '<div class="wr-guide-demo wr-guide-draft" id="wr-guide-ai-draft">' +
          '<div class="wr-guide-draft-tag">● 演示草案</div>' +
          '<div class="wr-guide-draft-row"><span>类型</span><b>' + esc(schedule.type) + '</b></div>' +
          '<div class="wr-guide-draft-row"><span>标题</span><b>' + esc(schedule.title) + '</b></div>' +
          '<div class="wr-guide-draft-row"><span>时间</span><b>' + esc(schedule.when) + '</b></div>' +
          '<div class="wr-guide-draft-source">来源：演示（尚未写入真实记录）</div>' +
          '<div class="wr-guide-demo-actions">' +
            '<button type="button" class="glass-btn accent wr-guide-btn-primary" id="wr-guide-ai-confirm" data-guide-primary' + (guide.aiConfirmed ? ' disabled' : '') + '>' + (guide.aiConfirmed ? '已确认演示 ✓' : '确认演示') + '</button>' +
          '</div>' +
        '</div>';
    }
    return '' +
      '<div class="wr-guide-head">' +
        '<div class="wr-guide-head-text">' +
          '<div class="wr-guide-kicker">第 2 / 4 步 · 小智</div>' +
          '<h2 class="wr-guide-title" id="wr-guide-title">小智：先确认，再保存</h2>' +
          '<div class="wr-guide-sub" id="wr-guide-sub">用一句「明晚 7 点复习英语」看看小智怎样起草</div>' +
        '</div>' +
        '<button type="button" class="wr-guide-close" id="wr-guide-close" aria-label="关闭新手引导">×</button>' +
      '</div>' +
      '<div class="wr-guide-body" id="wr-guide-body">' +
        '<p class="wr-guide-lead">小智会先把理解结果给你核对；只有你点确认后才写入。下面是本地演示，不调用模型接口：</p>' +
        '<div class="wr-guide-field">' +
          '<label class="wr-guide-label" for="wr-guide-ai-input">对小智说（演示输入）</label>' +
          '<div class="wr-guide-input-row">' +
            '<input id="wr-guide-ai-input" class="wr-guide-input" type="text" maxlength="60" value="明晚 7 点复习英语" aria-label="演示输入：明晚 7 点复习英语">' +
            '<button type="button" class="glass-btn accent wr-guide-btn" id="wr-guide-ai-gen"' + (guide.aiGenerated ? ' disabled' : '') + '>' + (guide.aiGenerated ? '已生成' : '生成演示') + '</button>' +
          '</div>' +
        '</div>' +
        draftCard +
        '<div class="wr-guide-tip">按当前本地日期，「明晚 7 点」会算作明天 19:00。</div>' +
      '</div>' +
      '<div class="wr-guide-progress" aria-hidden="true"><span class="on"></span><span class="on"></span><span></span><span></span></div>' +
      '<div class="wr-guide-status" id="wr-guide-status" role="status" aria-live="polite"></div>' +
      '<div class="wr-guide-foot">' +
        '<button type="button" class="wr-guide-skip" id="wr-guide-skip">跳过</button>' +
        '<div class="wr-guide-nav">' +
          '<button type="button" class="glass-btn wr-guide-btn" id="wr-guide-prev">上一步</button>' +
          '<button type="button" class="glass-btn accent wr-guide-btn" id="wr-guide-next" data-guide-primary>下一步</button>' +
        '</div>' +
      '</div>';
  }

  function renderStep3() {
    var targetMissing = !document.querySelector('#wb-search-input');
    guide._renderedMissing = targetMissing;
    var resultCard = '';
    if (guide.modSearched) {
      resultCard = '' +
        '<div class="wr-guide-demo wr-guide-draft" id="wr-guide-mod-result">' +
          '<div class="wr-guide-draft-tag">● 演示结果</div>' +
          '<div class="wr-guide-mod-item">' +
            '<div><b>专注空间</b><div class="wr-guide-mod-desc">进入心流专注，记录一段不分心的时间（另有：待办、日程）</div></div>' +
            '<button type="button" class="glass-btn ' + (guide.modPinned ? '' : 'accent') + ' wr-guide-btn" id="wr-guide-mod-pin" data-guide-primary aria-pressed="' + (guide.modPinned ? 'true' : 'false') + '">' + (guide.modPinned ? '已固定 ✓' : '固定示例') + '</button>' +
          '</div>' +
          (guide.modPinned ? '<div class="wr-guide-demo-done">已固定在演示的模块栏，下次打开就能直接找到。</div>' : '') +
        '</div>';
    }
    return '' +
      '<div class="wr-guide-head">' +
        '<div class="wr-guide-head-text">' +
          '<div class="wr-guide-kicker">第 3 / 4 步 · 模块</div>' +
          '<h2 class="wr-guide-title" id="wr-guide-title">模块：搜到后，可以固定</h2>' +
          '<div class="wr-guide-sub" id="wr-guide-sub">在模块页搜「专注」，把常用的工具固定起来</div>' +
        '</div>' +
        '<button type="button" class="wr-guide-close" id="wr-guide-close" aria-label="关闭新手引导">×</button>' +
      '</div>' +
      '<div class="wr-guide-body" id="wr-guide-body">' +
        '<p class="wr-guide-lead">' + (targetMissing ? '当前没找到模块搜索框，先用下面的内嵌示例体验：' : '页面上带边框的搜索框就是模块搜索。先在下面的演示里试一下：') + '</p>' +
        '<div class="wr-guide-field">' +
          '<label class="wr-guide-label" for="wr-guide-mod-mirror">搜索模块（演示输入）</label>' +
          '<div class="wr-guide-input-row">' +
            '<input id="wr-guide-mod-mirror" class="wr-guide-input" type="search" maxlength="40" value="专注" aria-label="演示搜索：专注" autocomplete="off">' +
            '<button type="button" class="glass-btn accent wr-guide-btn" id="wr-guide-mod-search"' + (guide.modSearched ? ' disabled' : '') + '>' + (guide.modSearched ? '已搜索' : '搜索示例') + '</button>' +
          '</div>' +
        '</div>' +
        resultCard +
        '<div class="wr-guide-tip">固定后的模块会排在工作台前面；随时可在「模块」里调整顺序。</div>' +
      '</div>' +
      '<div class="wr-guide-progress" aria-hidden="true"><span class="on"></span><span class="on"></span><span class="on"></span><span></span></div>' +
      '<div class="wr-guide-status" id="wr-guide-status" role="status" aria-live="polite"></div>' +
      '<div class="wr-guide-foot">' +
        '<button type="button" class="wr-guide-skip" id="wr-guide-skip">跳过</button>' +
        '<div class="wr-guide-nav">' +
          '<button type="button" class="glass-btn wr-guide-btn" id="wr-guide-prev">上一步</button>' +
          '<button type="button" class="glass-btn accent wr-guide-btn" id="wr-guide-next" data-guide-primary>下一步</button>' +
        '</div>' +
      '</div>';
  }

  function renderStep4() {
    var recs = demoRecordList();
    var hadSkip = !!guide.skippedFrom;
    var listHtml = recs.length ? recs.map(function (r) {
      return '<li class="wr-guide-rec"><span class="wr-guide-rec-type">' + esc(r.type) + '</span><span class="wr-guide-rec-body"><b>' + esc(r.title) + '</b><span>' + esc(r.meta) + '</span></span><span class="wr-guide-demo-badge">演示</span></li>';
    }).join('') : '';
    var skipExample = '';
    if (!recs.length || hadSkip) {
      skipExample = '' +
        '<div class="wr-guide-demo wr-guide-draft wr-guide-example-card" id="wr-guide-skip-example">' +
          '<div class="wr-guide-draft-tag">● 来源：演示示例' + (hadSkip ? '（你跳过了第 ' + esc(guide.skippedFrom) + ' 步操作）' : '') + '</div>' +
          '<div class="wr-guide-rec-line"><b>日程</b> · 复习英语</div>' +
          '<div class="wr-guide-rec-line">时间：' + esc(tomorrowLabel()) + '</div>' +
          '<div class="wr-guide-draft-source">这是一张标明来源的示例卡，没有写入真实记录。</div>' +
        '</div>';
    }
    var loginBtn = isLoggedIn()
      ? '<div class="wr-guide-note">你已登录，记录会同步到账号。</div>'
      : '<button type="button" class="glass-btn wr-guide-btn" id="wr-guide-login-sync">登录同步</button>';
    return '' +
      '<div class="wr-guide-head">' +
        '<div class="wr-guide-head-text">' +
          '<div class="wr-guide-kicker">第 4 / 4 步 · 回顾与我的</div>' +
          '<h2 class="wr-guide-title" id="wr-guide-title">回顾：找回已完成的记录</h2>' +
          '<div class="wr-guide-sub" id="wr-guide-sub">这次试玩的示例都在这里，真实回顾页只汇总你的真实记录</div>' +
        '</div>' +
        '<button type="button" class="wr-guide-close" id="wr-guide-close" aria-label="关闭新手引导">×</button>' +
      '</div>' +
      '<div class="wr-guide-body" id="wr-guide-body">' +
        '<div class="wr-guide-demo wr-guide-review" id="wr-guide-demo-review">' +
          '<div class="wr-guide-review-head">示例回顾 <span class="wr-guide-demo-badge">仅演示</span></div>' +
          (listHtml ? '<ul class="wr-guide-rec-list">' + listHtml + '</ul>' : '') +
          skipExample +
        '</div>' +
        '<div class="wr-guide-path">' +
          '<div class="wr-guide-path-row"><span>想重看引导</span><b>我的 → 新手引导</b></div>' +
          '<div class="wr-guide-path-row"><span>想说点什么</span><b>我的 → 反馈与建议</b></div>' +
        '</div>' +
        '<div class="wr-guide-actions wr-guide-finish-actions">' +
          '<button type="button" class="glass-btn accent wr-guide-btn-primary" id="wr-guide-start" data-guide-primary>开始使用</button>' +
          loginBtn +
        '</div>' +
      '</div>' +
      '<div class="wr-guide-progress" aria-hidden="true"><span class="on"></span><span class="on"></span><span class="on"></span><span class="on"></span></div>' +
      '<div class="wr-guide-status" id="wr-guide-status" role="status" aria-live="polite"></div>' +
      '<div class="wr-guide-foot">' +
        '<button type="button" class="wr-guide-skip" id="wr-guide-skip">跳过</button>' +
        '<div class="wr-guide-nav">' +
          '<button type="button" class="glass-btn wr-guide-btn" id="wr-guide-prev">上一步</button>' +
        '</div>' +
      '</div>';
  }

  function render() {
    var mask = ensureMask();
    var bodyHtml = '';
    if (guide.flow === 'welcome') bodyHtml = renderWelcome();
    else if (guide.flow === 'step1') bodyHtml = renderStep1();
    else if (guide.flow === 'step2') bodyHtml = renderStep2();
    else if (guide.flow === 'step3') bodyHtml = renderStep3();
    else if (guide.flow === 'step4') bodyHtml = renderStep4();
    mask.className = 'wr-guide-mask' + (prefersReduced() ? ' wr-guide-reduced' : '');
    mask.innerHTML = '<div class="wr-guide-card glass-card' + (prefersReduced() ? ' wr-guide-reduced' : '') + '" id="wr-guide-card" role="document">' + bodyHtml + '</div>';
    var st = document.getElementById('wr-guide-status');
    if (st) st.textContent = guide.status || '';
    bindCardEvents(mask);
    updateSpotlight();
  }

  function bindCardEvents(mask) {
    function on(sel, fn) {
      var el = mask.querySelector(sel);
      if (el) el.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        fn(el, e);
      });
    }
    on('#wr-guide-close', function () { closeGuide(guide.flow === 'welcome' ? 'dismissed' : 'skipped'); });
    on('#wr-guide-try', function () { setStatus(''); setFlow('step1'); });
    on('#wr-guide-login', function () { closeAndLogin('dismissed'); });
    on('#wr-guide-local', function () { closeGuide('skipped'); });
    on('#wr-guide-skip', function () {
      if (guide.flow === 'step2' && !guide.aiConfirmed) guide.skippedFrom = '2';
      else guide.skippedFrom = guide.flow.replace('step', '');
      setStatus('已跳到回顾示例；演示数据不会保存');
      setFlow('step4');
      // 保留跳过标记（setFlow 不清空）
    });
    on('#wr-guide-prev', function () {
      var map = { step2: 'step1', step3: 'step2', step4: 'step3' };
      var prev = map[guide.flow];
      if (prev) { setStatus(''); setFlow(prev); }
    });
    on('#wr-guide-next', function () {
      var map = { step1: 'step2', step2: 'step3', step3: 'step4' };
      var next = map[guide.flow];
      if (next) { setStatus(''); setFlow(next); }
    });
    on('#wr-guide-embedded-quick', function () {
      guide.noteShown = true; guide.status = ''; render(); focusDemoNote();
    });
    on('#wr-guide-note-save', function () {
      var ta = mask.querySelector('#wr-guide-demo-note');
      var val = ta ? String(ta.value || '').trim() : '';
      if (!val) { setStatus('先写一句话，再点「记下示例」'); if (ta) ta.focus(); return; }
      guide.noteDraft = val.slice(0, 80);
      guide.noteCaptured = true;
      demo.note = guide.noteDraft;
      render();
      setStatus('已记下示例（仅演示，不会写入真实记录）');
    });
    on('#wr-guide-ai-gen', function () {
      var inp = mask.querySelector('#wr-guide-ai-input');
      var val = inp ? String(inp.value || '').trim() : '';
      if (!val) { setStatus('先输入一句话，再生成演示'); if (inp) inp.focus(); return; }
      guide.aiGenerated = true;
      guide.aiConfirmed = false;
      render();
      setStatus('已生成本地演示草案，请核对类型、标题和时间');
    });
    on('#wr-guide-ai-confirm', function () {
      if (guide.aiConfirmed) return;
      guide.aiConfirmed = true;
      demo.schedule = { type: '日程', title: '复习英语', when: tomorrowLabel(), date: tomorrowKey(), time: '19:00' };
      render();
      setStatus('已生成一条演示日程（仅示例，不会写入真实记录）');
    });
    on('#wr-guide-mod-search', function () {
      var inp = mask.querySelector('#wr-guide-mod-mirror');
      var val = inp ? String(inp.value || '').trim() : '';
      if (!/专注/.test(val)) {
        guide.modSearched = true;
        guide.modPinned = false;
        render();
        setStatus('演示里试着输入「专注」再搜索');
        return;
      }
      guide.modSearched = true;
      guide.modPinned = false;
      render();
      setStatus('找到「专注空间」，可以固定为常用入口');
    });
    on('#wr-guide-mod-pin', function () {
      guide.modPinned = !guide.modPinned;
      demo.pinned = guide.modPinned;
      render();
      setStatus(guide.modPinned ? '已固定「专注空间」到示例模块栏（仅演示）' : '已取消固定（仅演示）');
    });
    on('#wr-guide-start', function () {
      closeGuide('completed');
      try { if (typeof window.__wrToast === 'function') window.__wrToast('欢迎使用！随时可在「我的 → 新手引导」重看'); } catch (_) {}
    });
    on('#wr-guide-login-sync', function () { closeAndLogin('completed'); });

    var ta = mask.querySelector('#wr-guide-demo-note');
    if (ta) {
      ta.addEventListener('input', function () { guide.noteDraft = String(ta.value || ''); });
      ta.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          var b = mask.querySelector('#wr-guide-note-save');
          if (b) b.click();
        }
      });
    }
    var aiInp = mask.querySelector('#wr-guide-ai-input');
    if (aiInp) {
      aiInp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          var b = mask.querySelector('#wr-guide-ai-gen');
          if (b && !b.disabled) b.click();
        }
      });
    }
    var modInp = mask.querySelector('#wr-guide-mod-mirror');
    if (modInp) {
      modInp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          var b = mask.querySelector('#wr-guide-mod-search');
          if (b && !b.disabled) b.click();
        }
      });
    }
  }

  function focusDemoNote() {
    setTimeout(function () {
      var ta = document.getElementById('wr-guide-demo-note');
      if (ta) { try { ta.focus({ preventScroll: true }); } catch (_) {} }
    }, 30);
  }

  function openNoteDemo() {
    guide.noteShown = true;
    guide.status = '';
    render();
    focusDemoNote();
  }

  /* ---------- 全局事件：高亮目标点击拦截 / 设置入口 / 键盘 ---------- */
  window.addEventListener('mousedown', function (e) {
    if (!guide.open) return;
    var t = e.target;
    if (!t || !t.closest) return;
    if (guide.flow === 'step3' && t.closest('#wb-search-input')) {
      e.preventDefault(); e.stopPropagation();
      var inp = document.getElementById('wr-guide-mod-mirror');
      if (inp) { try { inp.focus(); } catch (_) {} }
    }
  }, true);

  window.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    // 「我的 → 新手引导」主动重看
    if (t.closest('[data-action="open-guide"], #wr-setting-guide')) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      openGuide({ manual: true, start: 'welcome' });
      return;
    }
    if (!guide.open) return;
    if (guide.flow === 'step1' && t.closest('#wr-home-quick-btn')) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      openNoteDemo();
      return;
    }
    if (guide.flow === 'step3' && t.closest('#wb-search-input')) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      var inp = document.getElementById('wr-guide-mod-mirror');
      if (inp) { try { inp.focus(); } catch (_) {} }
      return;
    }
  }, true);

  window.addEventListener('keydown', function (e) {
    if (!guide.open) return;
    var key = e.key;
    if (key === 'Escape' || key === 'Esc') {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      closeGuide(guide.flow === 'welcome' ? 'dismissed' : 'skipped');
      return;
    }
    if (key === 'Tab') {
      var card = document.getElementById('wr-guide-card');
      if (!card) return;
      var nodes = Array.prototype.slice.call(card.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(function (n) {
        return n.offsetParent !== null || n.getClientRects().length;
      });
      if (!nodes.length) { e.preventDefault(); return; }
      var first = nodes[0], last = nodes[nodes.length - 1];
      var active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !card.contains(active)) { e.preventDefault(); last.focus(); }
      } else {
        if (active === last || !card.contains(active)) { e.preventDefault(); first.focus(); }
      }
      return;
    }
    if (key === 'Enter') {
      var ae = document.activeElement;
      if (ae && ae.id === 'wr-guide-demo-note') return; // 由自身 keydown 处理
      if (ae && (ae.tagName === 'INPUT') && cardHas(ae)) {
        var sel = ae.id === 'wr-guide-ai-input' ? '#wr-guide-ai-gen' : (ae.id === 'wr-guide-mod-mirror' ? '#wr-guide-mod-search' : '');
        if (sel) {
          var b = document.querySelector(sel);
          if (b && !b.disabled) { e.preventDefault(); b.click(); }
        }
      }
    }
  }, true);

  function cardHas(el) {
    var card = document.getElementById('wr-guide-card');
    return !!(card && card.contains(el));
  }

  window.addEventListener('resize', function () { if (guide.open) updateSpotlight(); });
  window.addEventListener('scroll', function () { if (guide.open) updateSpotlight(); }, true);

  /* ---------- 启动：仅按条件自动显示一次 ---------- */
  function boot() {
    stored = readStored();
    if (shouldAutoShow()) {
      holdOnboarding = true;
      var tries = 0;
      var attempt = function () {
        tries++;
        if (!shouldAutoShow()) { releaseHold(true); return; }
        if (guide.open) return;
        if (document.querySelector('.wr-auth-mask')) {
          if (tries < 200) setTimeout(attempt, 300);
          return;
        }
        openGuide({ manual: false, start: 'welcome' });
      };
      setTimeout(attempt, 650);
    }
  }

  window.__wrGuideActive = function () { return !!guide.open; };
  window.__wrGuideHoldsOnboarding = function () { return holdOnboarding; };
  window.__wrOpenGuide = function (opts) { openGuide(Object.assign({ manual: true, start: 'welcome' }, opts || {})); };
  window.__wrGuideState = function () {
    return { open: guide.open, flow: guide.flow, status: guide.status, stored: stored, demo: { note: demo.note, schedule: demo.schedule, pinned: demo.pinned } };
  };

  boot();
})();
