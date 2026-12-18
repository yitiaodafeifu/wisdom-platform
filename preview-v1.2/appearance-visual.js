/* 个性化装扮可视化增强：字体实时预览、排版/背景预览应用取消、色块与动态壁纸入口复用 */
(function () {
  'use strict';
  var FONT_OPTS = [
    { value: 'standard', label: '标准' },
    { value: 'large', label: '较大' },
    { value: 'xlarge', label: '大字' },
    { value: 'system', label: '跟随系统' }
  ];
  var previewBaseline = null;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }
  function appearanceNow() {
    try { return typeof window.__wrAppearanceGet === 'function' ? window.__wrAppearanceGet() : null; } catch (_) { return null; }
  }
  function layoutLabel(v) { return v === 'simple' ? '简洁' : '清透'; }
  function bgLabel(v) { return v === 'white' ? '纯白' : (v === 'wallpaper' ? '动态壁纸' : '清亮'); }

  function syncFontChoice() {
    var sel = document.getElementById('wr-pz-font');
    if (!sel) return;
    var row = sel.closest('.setting-row');
    if (!row) return;
    var group = row.querySelector('.wr-font-preview-group');
    if (!group) return;
    var val = sel.value || 'standard';
    group.querySelectorAll('[data-pz-font-choice]').forEach(function (b) {
      var on = b.getAttribute('data-pz-font-choice') === val;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
  }
  function ensureFontPreview() {
    var sel = document.getElementById('wr-pz-font');
    if (!sel) return;
    var row = sel.closest('.setting-row');
    if (!row) return;
    row.classList.add('wr-pz-font-row');
    var group = row.querySelector('.wr-font-preview-group');
    if (!group) {
      // 保留原 select 可操作，仅收起为视觉隐藏的精确控件
      sel.classList.add('wr-pz-native-select');
      sel.setAttribute('aria-label', '字体大小（精确选项）');
      group = document.createElement('div');
      group.className = 'wr-font-preview-group';
      group.setAttribute('role', 'radiogroup');
      group.setAttribute('aria-label', '字体大小实时预览');
      group.innerHTML = FONT_OPTS.map(function (o) {
        return '<button type="button" class="wr-font-choice" data-pz-font-choice="' + o.value + '" role="radio" aria-checked="false" aria-label="字体' + o.label + '">' +
          '<span class="wr-font-sample wr-font-sample-' + o.value + '" aria-hidden="true">你好 Aa</span>' +
          '<span class="wr-font-choice-label">' + o.label + '</span></button>';
      }).join('');
      group.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('[data-pz-font-choice]') : null;
        if (!btn) return;
        e.preventDefault();
        var v = btn.getAttribute('data-pz-font-choice');
        sel.value = v;
        try { sel.dispatchEvent(new Event('change', { bubbles: true })); } catch (_) {}
        syncFontChoice();
      });
      group.addEventListener('keydown', function (e) {
        if (!e.target || !e.target.closest) return;
        var btn = e.target.closest('[data-pz-font-choice]');
        if (!btn) return;
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
        e.preventDefault();
        var keys = FONT_OPTS.map(function (o) { return o.value; });
        var idx = keys.indexOf(btn.getAttribute('data-pz-font-choice'));
        if (e.key === 'ArrowLeft') idx = (idx + keys.length - 1) % keys.length;
        else if (e.key === 'ArrowRight') idx = (idx + 1) % keys.length;
        else if (e.key === 'Home') idx = 0;
        else idx = keys.length - 1;
        var next = group.querySelector('[data-pz-font-choice="' + keys[idx] + '"]');
        if (next) { next.click(); next.focus(); }
      });
      row.insertBefore(group, sel);
      sel.addEventListener('change', function () { syncFontChoice(); });
    }
    syncFontChoice();
  }

  function ensurePreviewBar() {
    var card = document.getElementById('wr-appearance-section');
    if (!card) return null;
    var bar = card.querySelector('#wr-appearance-preview-bar');
    if (bar) return bar;
    bar = document.createElement('div');
    bar.id = 'wr-appearance-preview-bar';
    bar.className = 'wr-appearance-preview-bar';
    bar.hidden = true;
    bar.innerHTML = '<div class="wr-app-preview-info"><span class="wr-app-preview-dot" aria-hidden="true"></span>' +
      '<span id="wr-app-preview-text">预览中</span></div>' +
      '<div class="wr-app-preview-actions">' +
        '<button type="button" class="glass-btn accent wr-app-bg-btn" id="wr-appearance-apply-btn">应用</button>' +
        '<button type="button" class="glass-btn wr-app-bg-btn" id="wr-appearance-cancel-btn">取消</button>' +
        '<button type="button" class="glass-btn wr-app-bg-btn" id="wr-appearance-default-btn">恢复默认</button>' +
      '</div>';
    card.appendChild(bar);
    var applyBtn = bar.querySelector('#wr-appearance-apply-btn');
    var cancelBtn = bar.querySelector('#wr-appearance-cancel-btn');
    var defBtn = bar.querySelector('#wr-appearance-default-btn');
    applyBtn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      previewBaseline = null;
      bar.hidden = true;
      toast('已应用当前外观设置');
    });
    cancelBtn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      if (previewBaseline) {
        var base = previewBaseline;
        previewBaseline = null;
        try { if (typeof window.__wrAppearanceSetLayout === 'function') window.__wrAppearanceSetLayout(base.layout); } catch (_) {}
        try { if (typeof window.__wrAppearanceSetBackground === 'function') window.__wrAppearanceSetBackground(base.bg); } catch (_) {}
        toast('已取消预览，恢复原来的排版与背景');
      }
      bar.hidden = true;
    });
    defBtn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      previewBaseline = null;
      bar.hidden = true;
      var reset = document.getElementById('wr-appearance-reset');
      if (reset) { try { reset.click(); } catch (_) {} }
    });
    return bar;
  }
  function updatePreviewBar() {
    var bar = document.getElementById('wr-appearance-preview-bar');
    if (!bar) return;
    if (!previewBaseline) { bar.hidden = true; return; }
    var a = appearanceNow() || {};
    var txt = document.getElementById('wr-app-preview-text');
    if (txt) {
      var msg = '预览中：' + layoutLabel(a.layout || 'clear') + '排版 · ' + bgLabel(a.bg || 'clear') + '背景';
      if (txt.textContent !== msg) txt.textContent = msg;
    }
    bar.hidden = false;
  }
  function recordBaseline() {
    if (previewBaseline) return;
    var a = appearanceNow();
    if (!a) return;
    previewBaseline = { layout: a.layout || 'clear', bg: a.bg || 'clear' };
  }

  // 必须在 window 捕获阶段记录旧配置：appearance.js 在 document 捕获阶段就会应用新外观
  window.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('#wr-appearance-preview-bar')) return;
    var opt = t.closest('[data-wr-layout], [data-wr-bg]');
    if (!opt) return;
    var card = document.getElementById('wr-appearance-section');
    if (!card || !card.contains(opt)) return;
    recordBaseline();
    ensurePreviewBar();
    setTimeout(updatePreviewBar, 0);
    setTimeout(updatePreviewBar, 160);
  }, true);
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('#wr-appearance-reset')) {
      previewBaseline = null;
      var bar = document.getElementById('wr-appearance-preview-bar');
      if (bar) bar.hidden = true;
    }
  }, true);
  window.addEventListener('wr:layout-changed', function () { try { updatePreviewBar(); } catch (_) {} });
  window.addEventListener('wr:background-changed', function () { try { updatePreviewBar(); } catch (_) {} });

  window.__wrEnhanceAppearanceVisual = function () {
    try { ensureFontPreview(); ensurePreviewBar(); updatePreviewBar(); } catch (_) {}
  };
  setInterval(function () {
    try {
      if (document.hidden) return;
      if (!document.getElementById('settings-org-shell')) return;
      if (document.getElementById('wr-pz-font') && !document.querySelector('.wr-font-preview-group')) ensureFontPreview();
      syncFontChoice();
      updatePreviewBar();
    } catch (_) {}
  }, 700);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { window.__wrEnhanceAppearanceVisual(); });
  else window.__wrEnhanceAppearanceVisual();
})();
